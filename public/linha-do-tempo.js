// A linha do tempo da música: partes, compassos e BPM do Reaper, com a luz, o telão e os acentos por cima.
// Parado, o cursor mostra a luz daquele ponto no palco (prévia). Com o Reaper tocando, segue ele.
import { estado, api, salvar, acao, esc, musicaPorId, cenaPorId, toast, digitando, emitir, ouvir } from './base.js';
import { icone } from './icones.js';
import { corDaCena, formatarTempo } from './comum.js';
import { htmlLerDoReaper } from './sincronizar.js';
import { arred, mapaDa, tamanhoDe, textoCompasso } from './mapa.js';
import { apagarNaParte, apagarTroca, ehVago, iguais, irmaos, limparParte, mover, mudar, porAcento, porCena, porTamanho, porVisual, tirar, trechoDaParte, vagoDe } from './editar-luz.js';
import * as T from './linha-telao.js';
import { limparVisual } from './telao.js';
import { comandoShow, podeControlar, semControle, uidDa } from './reaper.js';
import { montarEditorDeCena } from './aba-cenas.js';

const raiz = document.getElementById('linha');
const ZOOM_MAX = 60; // px por semínima

const ACENTOS = {
  flash: { nome: 'Flash', icone: 'sun' },
  blackout: { nome: 'Blackout', icone: 'moon' },
  strobo: { nome: 'Strobo', icone: 'zap' }
};

let aberta = null;      // id da música
let previaAoClicar = false; // programando com o Reaper parado: a luz vai pro ponto clicado
let sel = null;         // null = nada em edição (a tela de show mostra a operação) | { tipo: 'parte', i } | { tipo: 'cues' | 'acentos', id }
let cursor = 0;         // qn
let zoom = 0;           // px por qn; 0 = a música inteira na tela
let juntas = true;      // a mudança vale pras partes de mesmo nome
let pincel = 'flash';   // acento que entra ao clicar na faixa
let unidade = 'compassos'; // do campo Tamanho: 'compassos' | 'batidas'
let ajustesAbertos = false;
let desfazer = [];
let htmlAjustes = () => '';
let arrastando = false;
let minisEm = '';
let ultimoParado = null;
let meuAte = 0;         // logo depois de mexer aqui, a posição que chega do Reaper ainda é a de antes
let movidosVistos = 0;
let alvo = null;        // com o Reaper tocando: o ponto clicado, pro Tocar daqui
let vs = null;          // o VS foi tocado por aqui: { viu, parou }. O Espaço para ele; o show, só pausa

const $ = s => raiz.querySelector(s);
const musica = () => musicaPorId(aberta);
const mapaAtual = () => mapaDa(musica());
const reaperTocando = () => Boolean(estado.vivo?.reaper.tocando);
const noReaper = v => reaperTocando() && v.musicaReaper === aberta;
const tocandoAqui = v => noReaper(v) || (v?.ensaio?.musica === aberta && v.ensaio.tocando);
const itemSel = () => (sel && sel.tipo !== 'parte' ? musica()[sel.tipo].find(x => x.id === sel.id) || null : null);
const parteSel = () => (sel?.tipo === 'parte' ? mapaAtual().partes[sel.i] || null : null);
const px = () => zoom || caber();
const caber = () => Math.max(0.1, (($('.lt-rolo')?.clientWidth || 900) - 2) / mapaAtual().qn);

export const linhaAberta = () => aberta;
export const editando = () => Boolean(aberta && sel);
export const definirAjustes = fn => { htmlAjustes = fn; };

export function abrirLinha(id, opcoes = {}) {
  aberta = id;
  musica().telao ||= [];
  ajustesAbertos = false;
  zoom = 0;
  cursor = estado.vivo?.musicaReaper === id ? estado.vivo.qn || 0 : 0;
  sel = opcoes.editar ? { tipo: 'parte', i: mapaAtual().parteEm(cursor).i } : null;
  previaAoClicar = Boolean(opcoes.editar);
  ultimoParado = null;
  alvo = null;
  if (!reaperTocando()) vs = null; // emendou na próxima: o Espaço continua parando
  desfazer = [];
  if (estado.vivo?.ensaio && estado.vivo.ensaio.musica !== id) acao('ensaio'); // a prévia da outra sai do ar
  document.body.classList.add('linha-aberta');
  raiz.hidden = false;
  render();
  T.abrirPrevia(() => { if (aberta) desenhar(); emitir('previa-pronta'); });
  T.carregarBiblioteca().then(() => { if (aberta) desenhar(); emitir('previa-pronta'); });
}

/** Volta pra operação. Uma prévia parada sai do ar junto; tocando, continua. */
export function fecharEdicao() {
  if (!aberta || !sel) return;
  sel = null;
  alvo = null;
  previaAoClicar = false;
  if (estado.vivo?.ensaio && !estado.vivo.ensaio.tocando) acao('ensaio');
  desenhar();
  emitir('edicao-fechada');
}

/** Guarda o que foi tocado na mão: na troca que vale agora dentro da parte, ou no começo dela. */
export function guardarAqui({ cena, visual }) {
  const mapa = mapaAtual();
  const p = mapa.parteEm(cursor);
  const onde = (lista, campos, por) => m => {
    const item = [...m[lista]].reverse().find(x => x.qn <= cursor + 0.05);
    if (item && item.qn > p.qn + 0.05) mudar(m, lista, item, campos, juntas);
    else por(m, p.qn);
  };
  editar(m => {
    if (cena) onde('cues', { cena }, (x, qn) => porCena(x, qn, cena, juntas))(m);
    if (visual) onde('telao', visual, (x, qn) => porVisual(x, qn, visual, juntas))(m);
  });
  const n = juntas ? iguais(mapa, p).length : 1;
  return n > 1 ? `Guardado nas ${n} partes iguais a ${p.nome}` : `Guardado em ${p.nome}`;
}

export function fecharLinha() {
  if (!aberta) return;
  aberta = null;
  vs = null;
  sel = null;
  fecharCena();
  document.body.classList.remove('linha-aberta', 'show-editando');
  raiz.hidden = true;
  raiz.innerHTML = '';
  T.fecharPrevia();
  if (estado.vivo?.ensaio) acao('ensaio');
}

// ---------- Mudanças ----------
function lembrar(m) {
  desfazer.push(JSON.stringify([m.cues, m.acentos, m.telao]));
  if (desfazer.length > 60) desfazer.shift();
}
function editar(fn) {
  const m = musica();
  lembrar(m);
  const r = fn(m);
  salvar('musicas', 150);
  desenhar();
  return r;
}
function voltarUma() {
  const antes = desfazer.pop();
  if (!antes) { toast('Nada pra desfazer'); return; }
  const m = musica();
  [m.cues, m.acentos, m.telao] = JSON.parse(antes);
  salvar('musicas', 150);
  desenhar();
}

function irPara(qn, extra = {}) {
  if (tocandoAqui(estado.vivo)) { // tocando, o cursor é da música: editar não mexe nele
    if (noReaper(estado.vivo)) { alvo = Math.max(0, Math.min(mapaAtual().qn - 0.01, arred(qn))); moverCursor(estado.vivo); }
    return;
  }
  cursor = Math.max(0, Math.min(mapaAtual().qn - 0.01, arred(qn)));
  meuAte = performance.now() + 700;
  moverCursor(estado.vivo, true);
  if (reaperTocando()) return;
  if (previaAoClicar || estado.vivo?.ensaio) acao('ensaio', { musica: aberta, qn: cursor, ...extra });
  if (podeControlar() && uidDa(aberta)) comandoShow(`ir-${uidDa(aberta)}-${msDe(cursor)}`); // o cursor do Reaper vai junto
}

function aplicarCena(cena) {
  const item = itemSel();
  if (sel?.tipo === 'cues' && item) editar(m => mudar(m, 'cues', item, { cena }, juntas));
  else {
    const p = parteSel() || mapaAtual().parteEm(cursor);
    editar(m => porCena(m, p.qn, cena, juntas));
  }
}

// ---------- Telão ----------
/** A parte selecionada e a troca de telão que começa junto com ela (ou a troca selecionada). */
function telaoAtual() {
  const m = musica();
  const mapa = mapaAtual();
  if (sel?.tipo === 'telao') { const item = itemSel(); if (item) return { item, qn: item.qn, base: item.vazio ? T.visualDaMusica(m) : limparVisual(item) }; }
  const p = parteSel() || mapa.parteEm(itemSel()?.qn ?? cursor);
  return { item: m.telao.find(v => Math.abs(v.qn - p.qn) < 0.05) || null, qn: p.qn, base: T.visualEm(m, mapa, p.qn) };
}
async function aplicarVisual(id) {
  const { item, qn, base } = telaoAtual();
  const visual = T.visualEscolhido(musica(), base, id);
  if (!visual) return;
  editar(m => (item ? mudar(m, 'telao', item, visual, juntas) : porVisual(m, qn, visual, juntas)));
}
function ajustarTelao(campo, valor) {
  const item = itemSel();
  if (sel?.tipo === 'telao' && item) editar(m => mudar(m, 'telao', item, { ...T.comAjuste(item, campo, valor), nome: '' }, juntas));
}

/** Tem luz (ou telão) no começo dessa parte? */
function temNaParte(m, lista, parte) {
  const { fim } = trechoDaParte(m, lista, parte);
  const vale = m[lista].filter(x => x.qn < fim - 0.05).at(-1);
  return Boolean(vale) && !ehVago(vale);
}
function apagarDaParte(lista) {
  const p = parteSel();
  if (!p) return;
  if (!temNaParte(musica(), lista, p)) { toast('Esse trecho já está vazio'); return; }
  editar(m => apagarNaParte(m, lista, p, juntas));
}
function apagarSel() {
  const item = itemSel();
  if (!item) { if (sel?.lista) apagarDaParte(sel.lista); return; }
  const { tipo } = sel;
  if (ehVago(item)) { toast('Esse trecho já está vazio'); return; }
  const i = mapaAtual().parteEm(item.qn).i;
  editar(m => { (tipo === 'acentos' ? tirar : apagarTroca)(m, tipo, item, juntas); sel = { tipo: 'parte', i }; });
}

// ---------- Tamanho ----------
/** Quanto dura em semínimas: o acento tem duração; luz e telão vão até a próxima troca. */
function duracaoDe(m, mapa, lista, item) {
  if (lista === 'acentos') return item.dur;
  return Math.min(mapa.qn, m[lista].find(x => x.qn > item.qn + 0.05)?.qn ?? mapa.qn) - item.qn;
}
function htmlTamanho(m, mapa, lista, item) {
  const n = Math.round(tamanhoDe(mapa, item.qn, duracaoDe(m, mapa, lista, item), unidade) * 100) / 100;
  const dica = lista === 'acentos' ? 'Quanto dura' : lista === 'cues' ? 'Quanto dura. No fim, volta a luz de antes; se crescer, empurra a próxima' : 'Quanto dura. No fim, volta o telão de antes; se crescer, empurra o próximo';
  return `<span class="lt-tamanho" title="${dica}"><input class="campo sm" type="text" inputmode="decimal" maxlength="7" data-tamanho="${lista}" data-id="${esc(item.id)}" value="${String(n).replace('.', ',')}" aria-label="Tamanho em ${unidade}" />
    <span class="alternador">${['compassos', 'batidas'].map(u => `<button data-l="unidade" data-v="${u}" class="${u === unidade ? 'active' : ''}">${u}</button>`).join('')}</span></span>`;
}
function aplicarTamanho(lista, id, texto) {
  const item = aberta && musica()[lista].find(x => x.id === id);
  if (!item) return;
  const n = Number(texto.trim().replace(',', '.'));
  if (!texto.trim() || !(n > 0)) { toast('Digita um número maior que zero'); desenhar(); return; }
  editar(m => porTamanho(m, lista, item, n, unidade, juntas, vagoDe(lista)));
}
// O campo confirma quando o mouse desce noutro botão. Redesenhar ali perderia esse clique: espera ele acabar
// (e, se foi em "batidas", o número digitado já vale em batidas).
let mouseEmbaixo = false;
document.addEventListener('pointerdown', () => { mouseEmbaixo = true; }, true);
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { mouseEmbaixo = false; }, true);
function depoisDoClique(fn) {
  if (!mouseEmbaixo) { fn(); return; }
  const soltou = () => {
    document.removeEventListener('pointerup', soltou, true);
    document.removeEventListener('pointercancel', soltou, true);
    setTimeout(fn);
  };
  document.addEventListener('pointerup', soltou, true);
  document.addEventListener('pointercancel', soltou, true);
}

// Pra cima: um milissegundo antes da troca ainda seria a luz de antes
const msDe = qn => Math.ceil(mapaAtual().segDe(qn) * 1000 - 0.01);

/** Toca o VS no Reaper a partir de qn. */
function tocarDe(qn) {
  const uid = uidDa(aberta);
  const motivo = semControle() || (uid ? null : 'Essa música não está no setlist do MI Playback.');
  if (motivo) { toast(motivo, true); return; }
  alvo = null;
  vs = { viu: false, parou: null };
  comandoShow(`tocar-${uid}-${msDe(qn)}`);
}
/** Espaço no playback: toca do cursor, pausa, continua. O VS tocado pela linha do tempo para (a luz dali fica acesa). */
export function espaco() {
  const v = estado.vivo;
  if (v?.ensaio?.tocando) { tocarOuParar(); return; }
  if (semControle()) {
    if (aberta && sel && !reaperTocando()) tocarOuParar(); // programando sem o Reaper: a prévia
    else toast(semControle(), true);
  } else if (reaperTocando()) comandoShow(vs ? 'parar' : 'pausar');
  else if (aberta && !v.reaper.pausado && uidDa(aberta)) tocarVS();
  else comandoShow('go');
}
function tocarVS() {
  if (noReaper(estado.vivo)) {
    if (vs) comandoShow('parar');
    else toast('É o show que está tocando: usa os botões do alto.');
  } else if (reaperTocando()) toast('O Reaper está tocando outra música.');
  else tocarDe(cursor < mapaAtual().qn - 0.1 ? cursor : 0);
}
/** Parou o VS tocado por aqui, programando: a luz daquele ponto volta pro palco. */
function cuidarDoVs(v) {
  if (!vs) return;
  if (v.reaper.tocando) { vs.viu = true; vs.parou = null; return; }
  if (!vs.viu) return;
  vs.parou ??= performance.now();
  if (performance.now() - vs.parou < 250) return; // o Tocar daqui para e toca de novo
  vs = null;
  if (sel && previaAoClicar && v.musicaReaper === aberta) acao('ensaio', { musica: aberta, qn: cursor });
}

function tocarOuParar() {
  if (reaperTocando()) { toast('O Reaper está tocando: a luz segue ele.'); return; }
  const tocando = estado.vivo?.ensaio?.musica === aberta && estado.vivo.ensaio.tocando;
  if (tocando && !sel) { acao('ensaio'); return; }
  acao('ensaio', { musica: aberta, qn: tocando || cursor < mapaAtual().qn - 0.1 ? (tocando ? undefined : cursor) : 0, tocando: !tocando });
}

// ---------- Desenho ----------
export function render() {
  const m = musica();
  if (!m) { fecharLinha(); return; }
  if (arrastando) return;
  const rolagem = $('.lt-rolo')?.scrollLeft || 0;
  raiz.innerHTML = `
    <div class="lt-topo">
      <button class="btn primario sm" id="volta-no-ar" hidden></button>
      <strong class="lt-nome">${esc(m.nome)}</strong>
      <button class="btn secundario sm" id="tocar-esta" hidden></button>
      <button class="btn primario sm" data-l="vs">${icone('play', 13)} <span>Tocar</span></button>
      <button class="btn secundario sm" data-l="daqui" hidden title="Pula pro ponto clicado (o som corta por um instante)">Tocar daqui</button>
      <button class="btn fantasma sm" data-l="tocar" title="Só a luz e o telão, sem o som">${icone('play', 13)} <span>Prévia</span></button>
      <span class="lt-pos" id="lt-pos"></span>
      <span class="cresce"></span>
      ${htmlLerDoReaper(esc(m.id))}
      <button class="btn secundario sm" data-l="gravar" title="Com o Reaper ou a prévia tocando: cada cena, flash, strobo ou blackout que você tocar entra na linha do tempo">${icone('circle-dot', 13)} Gravar</button>
      <button class="btn fantasma sm icone-so" data-l="desfazer" title="Desfazer (⌘Z)">${icone('undo-2', 14)}</button>
      <button class="btn fantasma sm" data-l="zoom" data-v="0.5" title="Afastar">−</button>
      <button class="btn fantasma sm" data-l="caber" title="A música inteira na tela">Inteira</button>
      <button class="btn fantasma sm" data-l="zoom" data-v="2" title="Aproximar (⌘ + rolagem)">+</button>
      <button class="btn fantasma sm icone-so${ajustesAbertos ? ' ligado' : ''}" data-l="ajustes" title="Nome, região e apagar">${icone('settings', 14)}</button>
    </div>
    <div id="lt-ajustes" class="lt-ajustes"${ajustesAbertos ? '' : ' hidden'}>${ajustesAbertos ? htmlAjustes(m) : ''}</div>
    <div id="lt-aviso"></div>
    <div class="lt-corpo">
      <div class="lt-rotulos"><span>Compasso</span><span>Parte</span><span>Luz</span><span>Telão</span>
        <span class="lt-pincel">Acentos ${Object.entries(ACENTOS).map(([k, a]) => `<button data-l="pincel" data-v="${k}" title="Clicar na faixa põe: ${a.nome}" aria-label="Clicar na faixa põe: ${a.nome}">${icone(a.icone, 12)}</button>`).join('')}</span>
        <span>Letra</span></div>
      <div class="lt-rolo"><div class="lt-dentro">
        <div class="lt-faixa lt-regua" data-faixa="regua"></div>
        <div class="lt-faixa lt-partes" data-faixa="partes"></div>
        <div class="lt-faixa lt-luz" data-faixa="luz" title="Clique duplo numa cena: editar a cena · no vazio: pôr luz"></div>
        <div class="lt-faixa lt-luz lt-telao" data-faixa="telao" title="Clique duplo: trocar o telão nesse ponto"></div>
        <div class="lt-faixa lt-acentos" data-faixa="acentos" title="Clique: põe o acento escolhido ao lado"></div>
        <div class="lt-faixa lt-letra" data-faixa="letra" title="Clique: abrir a letra dessa música"></div>
        <div class="lt-alvo" hidden></div>
        <div class="lt-cursor" hidden></div>
      </div></div>
    </div>
    <div id="lt-inspetor" class="lt-inspetor"></div>`;
  desenhar();
  $('.lt-rolo').scrollLeft = rolagem;
}

function desenhar() {
  const m = musica();
  if (!m || !$('.lt-dentro')) return;
  const mapa = mapaDa(m);
  const p = px();
  $('.lt-dentro').style.width = `${mapa.qn * p}px`;
  const x = qn => (qn * p).toFixed(1);

  $('#lt-aviso').innerHTML = mapa.partes.some(q => q.marker) ? '' : `
    <div class="aviso"><strong>Essa música ainda não tem partes</strong>No Reaper, põe o cursor no começo de cada parte e aperta <em>Shift + M</em> pra criar um marker com o nome (Intro, Verso, Refrão…). Com o MI Playback aberto, elas aparecem aqui sozinhas.${mapa.doReaper ? '' : ' Os compassos e o BPM do Reaper também ainda não chegaram: por enquanto vale 4/4 no BPM da música.'}</div>`;

  // Régua: números de compasso com espaço pra ler, e onde trocam a fórmula ou o BPM
  const menor = Math.min(...mapa.barras.map(b => b.fim - b.qn).filter(t => t > 0.9), 8) * p;
  const passo = [1, 2, 4, 8, 16, 32].find(k => k * menor >= 34) || 64;
  let html = '';
  let livre = -1;
  for (const b of mapa.barras) {
    const num = (b.n - 1) % passo === 0;
    if (num || menor > 7 || b.novo) html += `<i style="left:${x(b.qn)}px"${num ? ' class="forte"' : ''}></i>`;
    if (num && b.qn * p >= livre) { html += `<b style="left:${x(b.qn)}px">${b.n}</b>`; livre = b.qn * p + 26; }
  }
  const trocas = new Map();
  for (const b of mapa.barras) if (b.novo) trocas.set(b.qn, [`${b.num}/${b.den}`]);
  for (const [qn, , bpm] of mapa.tempo) {
    const q = [...trocas.keys()].find(k => Math.abs(k - qn) < 0.1) ?? qn;
    trocas.set(q, [...(trocas.get(q) || []), `${Math.round(bpm * 10) / 10} BPM`]);
  }
  livre = -1;
  for (const [qn, t] of [...trocas].sort((a, b) => a[0] - b[0])) {
    const texto = t.join(' · ');
    const cabe = qn * p >= livre;
    html += `<em${cabe ? '' : ' class="so-traco"'} style="left:${x(Math.max(0, qn))}px" title="${texto} no compasso ${textoCompasso(mapa, Math.max(0, qn))}">${cabe ? texto : ''}</em>`;
    if (cabe) livre = qn * p + texto.length * 6 + 10;
  }
  $('.lt-regua').innerHTML = html;

  $('.lt-partes').innerHTML = mapa.partes.map(q => `
    <button class="lt-parte${q.marker ? '' : ' sem-marker'}${sel?.tipo === 'parte' && sel.i === q.i ? ' sel' : ''}" data-parte="${q.i}" style="left:${x(q.qn)}px;width:${x(q.fim - q.qn)}px" title="${esc(q.nome)}"><span>${esc(q.nome)}</span></button>`).join('');

  const item = itemSel();
  const grupo = new Set(item ? irmaos(m, sel.tipo, item, juntas) : []);
  const primeira = m.cues[0]?.qn ?? mapa.qn;
  $('.lt-luz').innerHTML = (primeira > 0.05 ? `<span class="lt-vazio" style="left:0;width:${x(Math.min(primeira, mapa.qn))}px">Sem luz</span>` : '')
    + m.cues.map((q, i) => {
      const c = cenaPorId(q.cena);
      const fim = Math.min(mapa.qn, m.cues[i + 1]?.qn ?? mapa.qn);
      if (fim <= q.qn) return '';
      const nome = c?.nome || (q.cena === null ? 'Sem luz' : 'Cena apagada');
      return `<button class="lt-bloco${item === q ? ' sel' : grupo.has(q) ? ' irmao' : ''}${q.cena === null ? ' vago' : ''}" data-cue="${esc(q.id)}" style="left:${x(q.qn)}px;width:${x(fim - q.qn)}px;${q.cena === null ? '' : `background:${corDaCena(c)}`}" title="${esc(nome)} · compasso ${textoCompasso(mapa, q.qn)}"><span class="lt-pega" title="Arrastar o começo"></span><span class="lt-etiqueta">${esc(nome)}</span></button>`;
    }).join('');

  const primeiroTelao = m.telao[0]?.qn ?? mapa.qn;
  $('.lt-telao').innerHTML = (primeiroTelao > 0.05 ? `<span class="lt-vazio" style="left:0;width:${x(Math.min(primeiroTelao, mapa.qn))}px">Visual da música: ${esc(T.nomeDe(T.visualDaMusica(m)))}</span>` : '')
    + m.telao.map((v, i) => {
      const fim = Math.min(mapa.qn, m.telao[i + 1]?.qn ?? mapa.qn);
      if (fim <= v.qn) return '';
      const ic = T.iconeDe(v);
      return `<button class="lt-bloco${item === v ? ' sel' : grupo.has(v) ? ' irmao' : ''}${v.vazio ? ' vago' : ''}" data-telao="${esc(v.id)}" style="left:${x(v.qn)}px;width:${x(fim - v.qn)}px;${v.vazio ? '' : esc(T.fundoDoBloco(v))}" title="${esc(T.nomeDe(v))} · compasso ${textoCompasso(mapa, v.qn)}"><span class="lt-pega" title="Arrastar o começo"></span><span class="lt-etiqueta">${ic ? `${icone(ic, 10)} ` : ''}${esc(T.nomeDe(v))}</span></button>`;
    }).join('');

  const linhas = T.linhasDaLetra(m, mapa);
  $('.lt-letra').innerHTML = linhas.length
    ? linhas.map(l => `<button style="left:${x(l.qn)}px;width:${Math.max(2, (l.fim - l.qn) * p - 2).toFixed(1)}px" title="${esc(l.texto)}"><span>${esc(l.texto)}</span></button>`).join('')
    : '<span class="lt-vazio">Sem letra marcada: clica pra abrir a aba Letras</span>';
  raiz.querySelectorAll('.lt-pincel button').forEach(b => b.classList.toggle('active', b.dataset.v === pincel));

  $('.lt-acentos').innerHTML = m.acentos.filter(a => a.qn < mapa.qn).map(a => `
    <button class="lt-acento ${a.tipo}${item === a ? ' sel' : grupo.has(a) ? ' irmao' : ''}" data-acento="${esc(a.id)}" style="left:${x(a.qn)}px;width:${Math.max(16, a.dur * p).toFixed(1)}px" title="${ACENTOS[a.tipo].nome} · compasso ${textoCompasso(mapa, a.qn)}">${icone(ACENTOS[a.tipo].icone, 12)}</button>`).join('');

  inspetor(m, mapa);
  moverCursor(estado.vivo);
}

function inspetor(m, mapa) {
  const item = itemSel();
  if (sel && sel.tipo !== 'parte' && !item) sel = null;
  document.body.classList.toggle('show-editando', Boolean(sel));
  if (!sel) { $('#lt-inspetor').innerHTML = ''; return; }
  const parte = parteSel() || mapa.parteEm(item ? item.qn : cursor);
  const irmas = iguais(mapa, parte).length;
  const onde = item ? ` no compasso ${textoCompasso(mapa, item.qn)}` : '';
  const cueDaParte = !item && m.cues.find(q => Math.abs(q.qn - parte.qn) < 0.05);
  const luzAqui = sel.tipo === 'cues' ? item : cueDaParte;
  const cenaAtual = sel.tipo === 'cues' ? item.cena : cueDaParte?.cena;
  const b0 = mapa.barraEm(parte.qn);
  const titulo = item
    ? (sel.tipo === 'cues' ? `Luz${onde}` : sel.tipo === 'telao' ? `Telão${onde}` : `${ACENTOS[item.tipo].nome}${onde}`)
    : parte.nome;
  const detalhe = item ? parte.nome : `compassos ${b0.n} a ${mapa.barraEm(parte.fim - 0.05).n} · ${b0.num}/${b0.den} · ${Math.round(mapa.bpmEm(parte.qn) * 10) / 10} BPM`;
  const telao = telaoAtual();
  const seguida = !item && !cueDaParte ? (m.cues.some(q => q.qn < parte.qn) ? 'segue a de antes' : 'nenhuma ainda') : '';
  const telaoSeguido = telao.item ? '' : m.telao.some(v => v.qn < parte.qn) ? 'segue o de antes' : 'visual da música';
  const b = item && mapa.barraEm(item.qn);
  const batida = item ? 4 / b.den : 1;
  const duracoes = item ? [[batida / 2, '½ batida'], [batida, '1 batida'], [batida * 2, '2 batidas'], [b.num * batida, '1 compasso']] : [];

  const rolagemMinis = $('.lt-minis')?.scrollLeft || 0;
  $('#lt-inspetor').innerHTML = `
    <div class="row quebra">
      <strong class="lt-titulo">${esc(titulo)}</strong><span class="dica">${esc(detalhe)}</span>
      <span class="cresce"></span>
      <button class="btn fantasma sm" data-l="fechar-edicao" title="Volta pra operação (Esc)">${icone('x', 13)} Fechar edição</button>
      ${irmas > 1 ? `<label class="lt-juntas"><input type="checkbox" data-l="juntas"${juntas ? ' checked' : ''} /> Valer pras ${irmas} partes “${esc(parte.nome.replace(/[\s.#-]*\d+$/, '') || parte.nome)}”</label>` : ''}
      ${item ? `
        <button class="btn fantasma sm icone-so" data-l="empurrar" data-v="-1" title="Uma batida antes">${icone('chevron-left', 14)}</button>
        <button class="btn fantasma sm icone-so" data-l="empurrar" data-v="1" title="Uma batida depois">${icone('chevron-right', 14)}</button>
        ${ehVago(item) ? `<button class="btn fantasma sm" data-l="juntar" title="Tira o espaço vazio: o que vem antes continua até a próxima troca">Continuar ${sel.tipo === 'cues' ? 'a luz' : 'o telão'} de antes</button>`
      : `<button class="btn perigo sm" data-l="apagar" title="Apagar (Delete)${sel.tipo === 'acentos' ? '' : ': fica um espaço vazio'}">${icone('trash', 13)} Apagar</button>`}`
      : `<button class="btn perigo sm" data-l="limpar" title="Deixa essa parte vazia: sem luz, telão nem acentos">${icone('trash', 13)} Limpar</button>`}
    </div>
    ${sel.tipo === 'acentos' ? `
      <div class="chips">
        ${Object.entries(ACENTOS).map(([k, a]) => `<button class="chip-btn${k === item.tipo ? ' active' : ''}" data-l="tipo" data-v="${k}">${a.nome}</button>`).join('')}
        <span class="lt-sep"></span>
        ${duracoes.map(([d, nome]) => `<button class="chip-btn${Math.abs(d - item.dur) < 0.01 ? ' active' : ''}" data-l="dur" data-v="${d}">${nome}</button>`).join('')}
        <span class="lt-sep"></span>${htmlTamanho(m, mapa, 'acentos', item)}
      </div>` : `
      <div class="lt-colunas${item ? ` so-${sel.tipo}` : ''}">
      <div class="lt-col lt-col-luz"><div class="row"><strong>Luz</strong>${luzAqui ? htmlTamanho(m, mapa, 'cues', luzAqui) : `<span class="dica">${seguida}</span>`}<span class="cresce"></span>
        ${!item && temNaParte(m, 'cues', parte) ? `<button class="btn fantasma sm icone-so" data-l="apagar-trecho" data-v="cues" title="Apagar só a luz daqui: fica um espaço vazio" aria-label="Apagar só a luz">${icone('trash', 13)}</button>` : ''}
        <button class="btn fantasma sm" data-l="luz-aqui" title="Trocar no cursor: começa outra luz na batida do cursor">${icone('plus', 13)} <span class="lt-longo">Trocar</span></button></div>
      <div class="chips lt-cenas">
        ${estado.dados.cenas.map((c, i) => `<button class="chip-btn${c.id === cenaAtual ? ' active' : ''}" data-l="cena" data-v="${esc(c.id)}"><span class="bolinha" style="background:${corDaCena(c)}"></span>${esc(c.nome)}${i < 10 ? ` <kbd>${(i + 1) % 10}</kbd>` : ''}</button>`).join('') || '<span class="dica">Cria uma cena na aba Cenas primeiro.</span>'}
      </div></div>
      <div class="lt-col lt-col-telao"><div class="row"><strong>Telão</strong>${T.htmlAbas()}${sel.tipo === 'telao' ? htmlTamanho(m, mapa, 'telao', item) : `<span class="dica">${telaoSeguido}</span>`}<span class="cresce"></span>
        ${!item && temNaParte(m, 'telao', parte) ? `<button class="btn fantasma sm icone-so" data-l="apagar-trecho" data-v="telao" title="Apagar só o telão daqui: fica o visual da música" aria-label="Apagar só o telão">${icone('trash', 13)}</button>` : ''}
        ${item ? '' : `<button class="btn fantasma sm" data-l="telao-aqui" title="Começa outro visual na batida do cursor">${icone('plus', 13)} <span class="lt-longo">Trocar no cursor</span></button>
        ${telao.item && !telao.item.vazio ? `<button class="btn secundario sm" data-l="ajustar" title="Cores, logo, velocidade">${icone('sliders-horizontal', 13)} <span class="lt-longo">Ajustar</span></button>` : ''}`}</div>
        ${T.htmlEscolhas(m, telao.base, telao.item?.vazio ? null : telao.item)}</div>
      ${sel.tipo === 'telao' && !item.vazio ? `<div class="lt-col lt-col-ajustes">${T.htmlAjustar(item)}</div>` : ''}
      </div>`}`;
  const minis = $('.lt-minis');
  if (minis) {
    minis.scrollLeft = rolagemMinis;
    // Outra parte ou outra aba: mostra o que está escolhido
    const ativa = minis.querySelector('.active');
    const onde = `${telao.qn}/${$('.lt-abas .active')?.dataset.v}/${ativa?.dataset.v}`;
    if (onde !== minisEm && ativa) minis.scrollLeft = ativa.offsetLeft - minis.offsetLeft - minis.clientWidth / 2 + 52;
    minisEm = onde;
  }
}

function moverCursor(v, trazer = false) {
  const el = $('.lt-cursor');
  const m = musica();
  if (!el || !m) return;
  const mapa = mapaDa(m);
  const vivo = v && (noReaper(v) || v.ensaio?.musica === aberta);
  const tocando = Boolean(v && tocandoAqui(v));
  if (tocando && v.qn !== null) cursor = Math.max(0, Math.min(mapa.qn - 0.01, v.qn));
  // Reaper parado ou pausado nessa música: o cursor fica onde ele está
  else if (v && !v.ensaio && v.musicaReaper === aberta && v.qn !== null && v.qn !== ultimoParado && performance.now() > meuAte) {
    trazer ||= ultimoParado !== null;
    ultimoParado = v.qn;
    cursor = Math.max(0, Math.min(mapa.qn - 0.01, v.qn));
  }
  // Na prévia parada, mexeram no cursor do Reaper
  if (v?.ensaio && v.ensaio.movidos !== movidosVistos) {
    movidosVistos = v.ensaio.movidos;
    if (v.ensaio.musica === aberta && !v.ensaio.tocando) { cursor = Math.max(0, Math.min(mapa.qn - 0.01, v.qn)); trazer = true; }
  }
  const pos = cursor * px();
  el.hidden = false;
  el.style.transform = `translateX(${pos.toFixed(1)}px)`;
  const rolo = $('.lt-rolo');
  const fora = pos < rolo.scrollLeft || pos > rolo.scrollLeft + rolo.clientWidth - 40;
  if (fora && (tocando || trazer) && !arrastando) rolo.scrollLeft = Math.max(0, pos - rolo.clientWidth * 0.2);

  const c = mapa.compassoEm(cursor);
  $('#lt-pos').textContent = `${formatarTempo(mapa.segDe(cursor))} · ${c.n}.${c.tempo} · ${c.num}/${c.den} · ${Math.round(mapa.bpmEm(cursor) * 10) / 10} BPM · ${mapa.parteEm(cursor).nome}`;
  const botao = $('[data-l="tocar"]');
  const aqui = Boolean(v && noReaper(v));
  if (!aqui) alvo = null;
  $('.lt-alvo').hidden = alvo === null;
  if (alvo !== null) $('.lt-alvo').style.transform = `translateX(${(alvo * px()).toFixed(1)}px)`;
  $('[data-l="daqui"]').hidden = alvo === null || !podeControlar();
  const som = $('[data-l="vs"]');
  const textoSom = aqui ? 'Parar' : 'Tocar';
  som.hidden = reaperTocando() && !(aqui && vs);
  if (som.dataset.texto !== textoSom) {
    som.dataset.texto = textoSom;
    som.title = aqui ? 'Para o Reaper' : 'Toca o VS no Reaper a partir do cursor';
    som.innerHTML = `${icone(aqui ? 'pause' : 'play', 13)} <span>${textoSom}</span>`;
  }
  botao.hidden = reaperTocando();
  const texto = vivo && tocando ? 'Parar prévia' : 'Prévia';
  if (botao.dataset.texto !== texto) {
    botao.dataset.texto = texto;
    botao.innerHTML = `${icone(texto === 'Prévia' ? 'play' : 'pause', 13)} <span>${texto}</span>`;
  }
  $('[data-l="gravar"]').classList.toggle('gravando', Boolean(v?.gravando));
  document.body.classList.toggle('linha-gravando', Boolean(v?.gravando));
}

// ---------- Mouse ----------
const qnDoMouse = e => (e.clientX - $('.lt-dentro').getBoundingClientRect().left) / px();

/**
 * Onde o mouse quis cair: o começo da parte, se estiver ali do lado; senão o do compasso; senão a
 * batida. De longe uma batida tem 2 px, e sem isso o flash do refrão erra o refrão. Shift: livre (1/4).
 */
function ima(qn, e, passo = 1) {
  const mapa = mapaAtual();
  if (e.shiftKey) return mapa.encaixar(qn, 0.25);
  const ate = n => n / px();
  const perto = (lista, n) => lista.filter(q => Math.abs(q - qn) <= ate(n)).sort((a, b) => Math.abs(a - qn) - Math.abs(b - qn))[0];
  const b = mapa.barraEm(qn);
  return perto(mapa.partes.map(p => p.qn), 6) ?? perto([b.qn, b.fim].filter(q => q < mapa.qn - 0.1), 4) ?? mapa.encaixar(qn, passo);
}

/** Arrasta uma cue ou um acento; sem sair do lugar, é só um clique. */
function arrastar(e, lista, item, el) {
  sel = { tipo: lista, id: item.id };
  const de = e.clientX;
  const partida = item.qn;
  let destino = null;
  el.setPointerCapture(e.pointerId);
  const mexer = ev => {
    if (destino === null && Math.abs(ev.clientX - de) < 4) return;
    arrastando = true;
    const mapa = mapaAtual();
    destino = Math.min(mapa.qn - 0.25, ima(Math.max(0, partida + (ev.clientX - de) / px()), ev, lista !== 'acentos' || px() < 14 ? 1 : 0.5));
    el.style.left = `${(destino * px()).toFixed(1)}px`;
    $('#lt-pos').textContent = `compasso ${textoCompasso(mapa, destino)}`;
  };
  const soltar = ev => {
    el.removeEventListener('pointermove', mexer);
    el.removeEventListener('pointerup', soltar);
    el.removeEventListener('pointercancel', soltar);
    arrastando = false;
    if (ev.type === 'pointerup' && destino !== null && destino !== partida) editar(m => mover(m, lista, item, destino, juntas));
    else {
      desenhar();
      if (destino === null) irPara(partida);
    }
  };
  el.addEventListener('pointermove', mexer);
  el.addEventListener('pointerup', soltar);
  el.addEventListener('pointercancel', soltar);
}

raiz.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !aberta) return;
  const faixa = e.target.closest('[data-faixa]')?.dataset.faixa;
  if (!faixa) return;
  if (estado.vivo?.gravando) return;
  const m = musica();
  const acento = e.target.closest('[data-acento]');
  if (acento) { arrastar(e, 'acentos', m.acentos.find(a => a.id === acento.dataset.acento), acento); return; }
  const pega = e.target.closest('.lt-pega');
  if (pega) { const bloco = pega.parentElement; const lista = bloco.dataset.cue ? 'cues' : 'telao'; arrastar(e, lista, m[lista].find(q => q.id === (bloco.dataset.cue || bloco.dataset.telao)), bloco); }
});

// Abrir a edição empurra a linha do tempo pra cima: o segundo clique de um clique duplo cairia noutra
// coisa (até num botão de cena). Ele vale pro lugar do primeiro.
const naMao = () => document.body.classList.contains('na-mao');
let abriu = null; // { x, y, t, faixa, qn, cru }
for (const tipo of ['pointerdown', 'click']) {
  document.addEventListener(tipo, e => {
    if (!abriu || performance.now() - abriu.t > 500 || Math.hypot(e.clientX - abriu.x, e.clientY - abriu.y) > 8) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (tipo === 'pointerdown') return;
    const { faixa, qn, cru } = abriu;
    abriu = null;
    if (faixa === 'luz') duploNaLuz(cru, qn);
    else if (faixa === 'telao') trocarTelaoEm(qn);
  }, true);
}

raiz.addEventListener('click', e => {
  if (!aberta) return;
  const b = e.target.closest('[data-l]');
  if (b) { botao(b); return; }
  const faixa = e.target.closest('[data-faixa]')?.dataset.faixa;
  if (!faixa || e.target.closest('[data-acento], .lt-pega')) return;
  if (estado.vivo?.gravando) { toast('Gravando: desliga o Gravar pra editar'); return; }
  const mapa = mapaAtual();
  const qn = Math.max(0, Math.min(mapa.qn - 0.25, qnDoMouse(e)));
  if (!sel && !naMao() && ['partes', 'luz', 'telao', 'acentos'].includes(faixa)) abriu = { x: e.clientX, y: e.clientY, t: performance.now(), faixa, qn: ima(qn, e), cru: qn };
  if (faixa === 'regua') { if (sel) sel = { tipo: 'parte', i: mapa.parteEm(qn).i }; irPara(ima(qn, e)); desenhar(); return; }
  if (faixa === 'partes') {
    const p = mapa.partes[Number(e.target.closest('[data-parte]')?.dataset.parte)] || mapa.parteEm(qn);
    sel = { tipo: 'parte', i: p.i };
    irPara(p.qn);
    desenhar();
    return;
  }
  if (faixa === 'letra') { document.dispatchEvent(new CustomEvent('abrir-letra', { detail: musica().regiao })); return; }
  if (faixa === 'luz' || faixa === 'telao') {
    // Segundo clique (o evento dblclick se perde, porque o primeiro já redesenhou a faixa)
    if (e.detail === 2) { if (faixa === 'luz') duploNaLuz(qn, ima(qn, e)); else trocarTelaoEm(ima(qn, e)); return; }
    const lista = faixa === 'luz' ? 'cues' : 'telao';
    const bloco = e.target.closest('[data-cue], [data-telao]');
    // O que começa junto com a parte: o que se escolhe é a parte
    const cue = bloco && musica()[lista].find(q => q.id === (bloco.dataset.cue || bloco.dataset.telao));
    const p = mapa.parteEm(qn);
    sel = cue && cue.qn > p.qn + 0.05 ? { tipo: lista, id: cue.id } : { tipo: 'parte', i: p.i, lista };
    irPara(ima(qn, e));
    desenhar();
    return;
  }
  if (faixa === 'acentos') {
    // Fora da edição, o primeiro clique só abre ela: um esbarrão no show não põe acento
    if (!sel) { sel = { tipo: 'parte', i: mapa.parteEm(qn).i }; desenhar(); return; }
    const onde = Math.min(mapa.qn - 0.25, ima(qn, e, px() > 14 ? 0.5 : 1));
    const dur = 4 / mapa.barraEm(onde).den;
    editar(m => { const id = porAcento(m, onde, pincel, dur, juntas); if (id) sel = { tipo: 'acentos', id }; });
    irPara(onde);
  }
});

// ---------- Editar a cena (clique duplo num bloco de luz) ----------
const caixaCena = document.createElement('div');
caixaCena.className = 'modal-backdrop modal-cena';
caixaCena.innerHTML = `
  <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="mc-titulo">
    <div class="modal-head">
      <div class="mc-cabeca"><span class="rotulo" id="mc-onde"></span><strong id="mc-titulo">Editar a cena</strong></div>
      <button class="btn fantasma sm icone-so" data-mc="fechar" title="Fechar (Esc)" aria-label="Fechar">${icone('x', 14)}</button>
    </div>
    <div class="modal-corpo" id="mc-corpo"></div>
    <div class="modal-rodape"><span class="dica cresce">A prévia no palco mostra cada mudança.</span><button class="btn primario sm" data-mc="fechar">Pronto</button></div>
  </div>`;
document.body.append(caixaCena);
let cueDoModal = null;
const cenaAberta = () => caixaCena.classList.contains('active');
const editorCena = montarEditorDeCena(caixaCena.querySelector('#mc-corpo'), {
  aoFechar: () => fecharCena(),
  // "Cópia só pra esse trecho": a cue (e as das partes iguais, se valer pra elas) passa a usar a cópia
  aoCopiar: copia => {
    const item = aberta && cueDoModal && musica().cues.find(q => q.id === cueDoModal);
    if (!item) return '';
    editar(m => mudar(m, 'cues', item, { cena: copia.id }, juntas));
    const n = musica().cues.filter(q => q.cena === copia.id).length;
    return n > 1 ? `Cópia criada: vale nos ${n} trechos iguais a ${mapaAtual().parteEm(item.qn).nome}` : 'Cópia criada: só esse trecho usa ela';
  }
});

/** Clique duplo na faixa da luz: numa cena, abre ela pra editar; no vazio, põe luz ali. */
function duploNaLuz(qn, onde = qn) {
  const m = musica();
  const cue = [...m.cues].reverse().find(q => q.qn <= qn + 0.05);
  if (!cue || cue.cena === null || !cenaPorId(cue.cena)) { trocarEm(onde); return; }
  abrirCena(cue, qn);
}

function abrirCena(cue, qn) {
  const mapa = mapaAtual();
  cueDoModal = cue.id;
  sel = { tipo: 'cues', id: cue.id };
  previaAoClicar = true; // a luz desse ponto vai pro palco, pra ver cada ajuste
  irPara(Math.max(cue.qn, Math.min(qn, mapa.qn - 0.01)));
  desenhar();
  caixaCena.querySelector('#mc-onde').textContent = `Luz · ${mapa.parteEm(cue.qn).nome} · compasso ${textoCompasso(mapa, cue.qn)}`;
  caixaCena.classList.add('active');
  editorCena.abrir(cue.cena);
  caixaCena.querySelector('.modal-corpo').scrollTop = 0;
}

function fecharCena() {
  if (!cenaAberta()) return;
  caixaCena.classList.remove('active');
  caixaCena.querySelector('#mc-corpo').innerHTML = '';
  cueDoModal = null;
}

caixaCena.addEventListener('click', e => {
  if (e.target === caixaCena || e.target.closest('[data-mc="fechar"]')) fecharCena();
});
// Com o modal aberto as teclas são dele: nada de trocar cena com 1–0 nem apagar a cue com Delete
window.addEventListener('keydown', e => {
  if (!cenaAberta()) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); fecharCena(); return; }
  if (e.key === ' ' && !digitando()) return; // o Espaço continua tocando/parando a prévia
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') return;
  e.stopImmediatePropagation();
}, true);
// A cor e o nome da cena aparecem na hora nos blocos
ouvir('mudou-cenas', () => { if (aberta) desenhar(); });
ouvir('dados', () => { if (cenaAberta() && !digitando()) editorCena.render(); });

/** Começa outra luz em qn: entra a cena seguinte da lista, já selecionada pra escolher. */
function trocarEm(qn) {
  const m = musica();
  const { cenas } = estado.dados;
  if (!cenas.length) { toast('Cria uma cena primeiro', true); return; }
  const existe = m.cues.find(q => Math.abs(q.qn - qn) < 0.05);
  if (existe) { sel = { tipo: 'cues', id: existe.id }; desenhar(); return; }
  const antes = [...m.cues].reverse().find(q => q.qn < qn);
  const i = cenas.findIndex(c => c.id === antes?.cena);
  editar(x => { sel = { tipo: 'cues', id: porCena(x, qn, cenas[(i + 1) % cenas.length].id, juntas) }; });
  irPara(qn);
}

function trocarTelaoEm(qn) {
  const m = musica();
  const existe = m.telao.find(v => Math.abs(v.qn - qn) < 0.05);
  if (existe) sel = { tipo: 'telao', id: existe.id };
  else editar(x => { sel = { tipo: 'telao', id: porVisual(x, qn, T.proximaCena(T.visualEm(x, mapaAtual(), qn)), juntas) }; });
  desenhar();
  irPara(qn);
}

// Réguas, listas e arquivo do painel do telão. Arrastando a régua o painel não se redesenha.
let regua = false;
raiz.addEventListener('input', e => {
  const el = e.target.closest('input[type="range"][data-ajuste]');
  const item = itemSel();
  if (!el || sel?.tipo !== 'telao' || !item) return;
  const m = musica();
  if (!regua) { regua = true; lembrar(m); }
  mudar(m, 'telao', item, { ...T.comAjuste(item, el.dataset.ajuste, el.value), nome: '' }, juntas);
  salvar('musicas', 80);
});
raiz.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.tamanho) { const { tamanho, id } = el.dataset; const texto = el.value; depoisDoClique(() => aplicarTamanho(tamanho, id, texto)); return; }
  if (el.dataset.l === 'trazer-midia' && el.files[0]) {
    try { await aplicarVisual(await T.trazerMidia(el.files[0])); } catch (err) { toast(err.message, true); }
    if (aberta) desenhar();
  } else if (el.matches('input[type="range"][data-ajuste]')) { regua = false; desenhar(); }
  else if (el.dataset.ajuste) ajustarTelao(el.dataset.ajuste, el.type === 'checkbox' ? el.checked : el.value);
});

async function guardarPreset() {
  const item = itemSel();
  if (!item) return;
  const campo = $('#lt-nome-preset');
  const nome = campo.value.trim();
  if (!nome) { toast('Dá um nome pro preset'); campo.focus(); return; }
  try { await T.guardarPreset(nome, item.config); toast('Preset guardado'); desenhar(); } catch (err) { toast(err.message, true); }
}

// Voltou das abas Visual ou Letras: pode ter preset, mídia ou letra nova
document.addEventListener('modulo', async e => {
  if (e.detail !== 'luz' || !aberta) return;
  api('POST', '/visual/api/estado', { reaplicar: true }).catch(() => {});
  await T.carregarBiblioteca();
  if (aberta) desenhar();
});

function mudarZoom(fator, centro = null) {
  const rolo = $('.lt-rolo');
  const antes = px();
  const alvo = centro ?? (cursor * antes - rolo.scrollLeft > 0 && cursor * antes - rolo.scrollLeft < rolo.clientWidth ? cursor * antes - rolo.scrollLeft : rolo.clientWidth / 2);
  const qn = (rolo.scrollLeft + alvo) / antes;
  const novo = Math.min(ZOOM_MAX, antes * fator);
  zoom = novo <= caber() * 1.02 ? 0 : novo;
  desenhar();
  rolo.scrollLeft = qn * px() - alvo;
}
raiz.addEventListener('wheel', e => {
  if (!aberta || !(e.metaKey || e.ctrlKey) || !e.target.closest('.lt-rolo')) return;
  e.preventDefault();
  mudarZoom(Math.exp(-e.deltaY * 0.01), e.clientX - $('.lt-rolo').getBoundingClientRect().left);
}, { passive: false });

function botao(b) {
  const v = b.dataset.v;
  const item = itemSel();
  switch (b.dataset.l) {
    case 'fechar-edicao': fecharEdicao(); break;
    case 'tocar': tocarOuParar(); break;
    case 'vs': tocarVS(); break;
    case 'daqui': if (alvo !== null) tocarDe(alvo); break;
    case 'gravar': if (!estado.vivo?.gravando) fecharEdicao(); acao('gravar', { valor: !estado.vivo?.gravando }); break;
    case 'desfazer': voltarUma(); break;
    case 'zoom': mudarZoom(Number(v)); break;
    case 'caber': zoom = 0; desenhar(); break;
    case 'ajustes': ajustesAbertos = !ajustesAbertos; render(); break;
    case 'juntas': juntas = b.checked; desenhar(); break;
    case 'cena': aplicarCena(v); break;
    case 'pincel': pincel = v; desenhar(); break;
    case 'tipo': if (item) editar(m => mudar(m, 'acentos', item, { tipo: v }, juntas)); break;
    case 'dur': if (item) editar(m => mudar(m, 'acentos', item, { dur: Number(v) }, juntas)); break;
    case 'unidade': unidade = v; desenhar(); break;
    case 'apagar': apagarSel(); break;
    case 'apagar-trecho': apagarDaParte(v); break;
    case 'juntar': if (item) { const { tipo } = sel; const { i } = mapaAtual().parteEm(item.qn); editar(m => { tirar(m, tipo, item, juntas); sel = { tipo: 'parte', i }; }); } break;
    case 'empurrar': if (item) { const { tipo } = sel; editar(m => mover(m, tipo, item, item.qn + Number(v) * 4 / mapaAtual().barraEm(item.qn).den, juntas)); } break;
    case 'luz-aqui': trocarEm(mapaAtual().encaixar(cursor)); break;
    case 'telao': aplicarVisual(v); break;
    case 'aba-telao': T.trocarAba(v); desenhar(); break;
    case 'telao-aqui': trocarTelaoEm(mapaAtual().encaixar(cursor)); break;
    case 'ajustar': { const t = telaoAtual(); if (t.item) { sel = { tipo: 'telao', id: t.item.id }; desenhar(); } break; }
    case 'paleta': ajustarTelao('paleta', v); break;
    case 'guardar-preset': guardarPreset(); break;
    case 'limpar': { const p = parteSel(); if (p) editar(m => limparParte(m, p, juntas)); break; }
  }
}

// ---------- Teclado (antes dos atalhos do show) ----------
document.addEventListener('keydown', e => {
  if (!aberta || digitando() || !document.getElementById('modulo-visual').hidden) return;
  const k = e.key;
  const pegar = fn => { e.preventDefault(); e.stopImmediatePropagation(); fn(); };
  if ((e.metaKey || e.ctrlKey) && k.toLowerCase() === 'z' && !e.shiftKey) { pegar(voltarUma); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  // Sem nada em edição as teclas são as do show (cenas, GO…). O Espaço é sempre do app.js
  if (!sel) return;
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    pegar(() => {
      if (reaperTocando()) return;
      const mapa = mapaAtual();
      const dir = k === 'ArrowRight' ? 1 : -1;
      const b = mapa.barraEm(cursor);
      if (!e.shiftKey) irPara(mapa.encaixar(cursor) + dir * 4 / b.den);
      else irPara(dir > 0 ? b.fim : cursor > b.qn + 0.05 ? b.qn : (mapa.barras[b.n - 2] || b).qn);
      if (sel?.tipo === 'parte' && sel.i !== mapa.parteEm(cursor).i) { sel.i = mapa.parteEm(cursor).i; desenhar(); }
    });
    return;
  }
  if (k === 'Delete' || k === 'Backspace') { pegar(apagarSel); return; }
  if (k === 'Escape') { pegar(fecharEdicao); return; }
  // Gravando, as teclas de cena são as do show (viram cues na hora)
  if (/^[0-9]$/.test(k) && !estado.vivo?.gravando) {
    pegar(() => { const c = estado.dados.cenas[k === '0' ? 9 : Number(k) - 1]; if (c && !['acentos', 'telao'].includes(sel?.tipo)) aplicarCena(c.id); });
  }
}, true);

new ResizeObserver(() => { if (aberta && !zoom && !arrastando) desenhar(); }).observe(raiz);
ouvir('dados', () => { desfazer = []; });

let primeira = true;
export function aoVivo(v) {
  if (primeira && v.ensaio) acao('ensaio'); // a tela recarregou no meio de uma prévia
  primeira = false;
  if (!aberta) return;
  cuidarDoVs(v);
  if (!arrastando) moverCursor(v);
}
