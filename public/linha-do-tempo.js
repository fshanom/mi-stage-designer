// A linha do tempo da música: partes, compassos e BPM do Reaper, com a luz e os acentos por cima.
// Parado, o cursor mostra a luz daquele ponto no palco (prévia). Com o Reaper tocando, segue ele.
import { estado, salvar, acao, esc, musicaPorId, cenaPorId, toast, digitando, repertorio, ouvir } from './base.js';
import { icone } from './icones.js';
import { corDaCena, formatarTempo } from './comum.js';
import { htmlLerDoReaper } from './sincronizar.js';
import { arred, mapaDa, textoCompasso } from './mapa.js';
import { iguais, irmaos, limparParte, mover, mudar, porAcento, porCena, tirar } from './editar-luz.js';

const raiz = document.getElementById('linha');
const ZOOM_MAX = 60; // px por semínima

const ACENTOS = {
  flash: { nome: 'Flash', icone: 'sun' },
  blackout: { nome: 'Blackout', icone: 'moon' },
  strobo: { nome: 'Strobo', icone: 'zap' }
};

let aberta = null;      // id da música
let sel = null;         // { tipo: 'parte', i } | { tipo: 'cues' | 'acentos', id }
let cursor = 0;         // qn
let zoom = 0;           // px por qn; 0 = a música inteira na tela
let juntas = true;      // a mudança vale pras partes de mesmo nome
let pincel = 'flash';   // acento que entra ao clicar na faixa
let ajustesAbertos = false;
let desfazer = [];
let htmlAjustes = () => '';
let arrastando = false;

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

export function abrirLinha(id, opcoes = {}) {
  aberta = id;
  if (opcoes.ajustes) htmlAjustes = opcoes.ajustes;
  ajustesAbertos = false;
  zoom = 0;
  cursor = estado.vivo?.musicaReaper === id ? estado.vivo.qn || 0 : 0;
  sel = { tipo: 'parte', i: 0 };
  desfazer = [];
  if (estado.vivo?.ensaio && estado.vivo.ensaio.musica !== id) acao('ensaio'); // a prévia da outra sai do ar
  document.body.classList.add('linha-aberta');
  raiz.hidden = false;
  render();
}

export function fecharLinha() {
  if (!aberta) return;
  aberta = null;
  document.body.classList.remove('linha-aberta');
  raiz.hidden = true;
  raiz.innerHTML = '';
  if (estado.vivo?.ensaio) acao('ensaio');
}

// ---------- Mudanças ----------
function editar(fn) {
  const m = musica();
  desfazer.push(JSON.stringify([m.cues, m.acentos]));
  if (desfazer.length > 60) desfazer.shift();
  const r = fn(m);
  salvar('musicas', 150);
  desenhar();
  return r;
}
function voltarUma() {
  const antes = desfazer.pop();
  if (!antes) { toast('Nada pra desfazer'); return; }
  const m = musica();
  [m.cues, m.acentos] = JSON.parse(antes);
  salvar('musicas', 150);
  desenhar();
}

function irPara(qn, extra = {}) {
  cursor = Math.max(0, Math.min(mapaAtual().qn - 0.01, arred(qn)));
  moverCursor(estado.vivo, true);
  if (!reaperTocando()) acao('ensaio', { musica: aberta, qn: cursor, ...extra });
}

function aplicarCena(cena) {
  const item = itemSel();
  if (sel?.tipo === 'cues' && item) editar(m => mudar(m, 'cues', item, { cena }, juntas));
  else {
    const p = parteSel() || mapaAtual().parteEm(cursor);
    editar(m => porCena(m, p.qn, cena, juntas));
  }
}

function apagarSel() {
  const item = itemSel();
  if (!item) return;
  const { tipo } = sel;
  const i = mapaAtual().parteEm(item.qn).i;
  editar(m => { tirar(m, tipo, item, juntas); sel = { tipo: 'parte', i }; });
}

function tocarOuParar() {
  if (reaperTocando()) { toast('O Reaper está tocando: a luz segue ele.'); return; }
  const tocando = estado.vivo?.ensaio?.musica === aberta && estado.vivo.ensaio.tocando;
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
      <button class="btn fantasma sm" data-l="fechar">${icone('arrow-left', 14)} Músicas</button>
      <button class="btn fantasma sm icone-so" data-l="vizinha" data-v="-1" title="Música anterior">${icone('chevron-left', 14)}</button>
      <button class="btn fantasma sm icone-so" data-l="vizinha" data-v="1" title="Próxima música">${icone('chevron-right', 14)}</button>
      <strong class="lt-nome">${esc(m.nome)}</strong>
      <button class="btn primario sm" data-l="tocar" title="Tocar ou parar a prévia (Espaço)">${icone('play', 13)} <span>Prévia</span></button>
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
      <div class="lt-rotulos"><span>Compasso</span><span>Parte</span><span>Luz</span><span>Acentos</span></div>
      <div class="lt-rolo"><div class="lt-dentro">
        <div class="lt-faixa lt-regua" data-faixa="regua"></div>
        <div class="lt-faixa lt-partes" data-faixa="partes"></div>
        <div class="lt-faixa lt-luz" data-faixa="luz" title="Clique duplo: trocar a luz nesse ponto"></div>
        <div class="lt-faixa lt-acentos" data-faixa="acentos" title="Clique: põe o acento escolhido embaixo"></div>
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
      return `<button class="lt-bloco${item === q ? ' sel' : grupo.has(q) ? ' irmao' : ''}" data-cue="${esc(q.id)}" style="left:${x(q.qn)}px;width:${x(fim - q.qn)}px;background:${corDaCena(c)}" title="${esc(c?.nome || 'Cena apagada')} · compasso ${textoCompasso(mapa, q.qn)}"><span class="lt-pega" title="Arrastar o começo"></span><span class="lt-etiqueta">${esc(c?.nome || 'Cena apagada')}</span></button>`;
    }).join('');

  $('.lt-acentos').innerHTML = m.acentos.filter(a => a.qn < mapa.qn).map(a => `
    <button class="lt-acento ${a.tipo}${item === a ? ' sel' : grupo.has(a) ? ' irmao' : ''}" data-acento="${esc(a.id)}" style="left:${x(a.qn)}px;width:${Math.max(16, a.dur * p).toFixed(1)}px" title="${ACENTOS[a.tipo].nome} · compasso ${textoCompasso(mapa, a.qn)}">${icone(ACENTOS[a.tipo].icone, 12)}</button>`).join('');

  inspetor(m, mapa);
  moverCursor(estado.vivo);
}

function inspetor(m, mapa) {
  const item = itemSel();
  if (sel && sel.tipo !== 'parte' && !item) sel = null;
  if (!sel) sel = { tipo: 'parte', i: mapa.parteEm(cursor).i };
  const parte = parteSel() || mapa.parteEm(item ? item.qn : cursor);
  const irmas = iguais(mapa, parte).length;
  const onde = item ? ` no compasso ${textoCompasso(mapa, item.qn)}` : '';
  const cueDaParte = !item && m.cues.find(q => Math.abs(q.qn - parte.qn) < 0.05);
  const cenaAtual = sel.tipo === 'cues' ? item.cena : cueDaParte?.cena;
  const b0 = mapa.barraEm(parte.qn);
  const titulo = item
    ? (sel.tipo === 'cues' ? `Luz${onde}` : `${ACENTOS[item.tipo].nome}${onde}`)
    : parte.nome;
  const detalhe = item ? parte.nome : `compassos ${b0.n} a ${mapa.barraEm(parte.fim - 0.05).n} · ${b0.num}/${b0.den} · ${Math.round(mapa.bpmEm(parte.qn) * 10) / 10} BPM`;
  const falta = item || cueDaParte ? '' : m.cues.some(q => q.qn < parte.qn) ? 'Segue com a luz de antes: escolhe uma cena pra trocar aqui.' : 'Escolhe a luz dessa parte.';
  const b = item && mapa.barraEm(item.qn);
  const batida = item ? 4 / b.den : 1;
  const duracoes = item ? [[batida / 2, '½ batida'], [batida, '1 batida'], [batida * 2, '2 batidas'], [b.num * batida, '1 compasso']] : [];

  $('#lt-inspetor').innerHTML = `
    <div class="row quebra">
      <strong class="lt-titulo">${esc(titulo)}</strong><span class="dica">${esc(detalhe)}${falta ? ` · <em>${falta}</em>` : ''}</span>
      <span class="cresce"></span>
      ${irmas > 1 ? `<label class="lt-juntas"><input type="checkbox" data-l="juntas"${juntas ? ' checked' : ''} /> Valer pras ${irmas} partes “${esc(parte.nome.replace(/[\s.#-]*\d+$/, '') || parte.nome)}”</label>` : ''}
      ${item ? `
        <button class="btn fantasma sm icone-so" data-l="empurrar" data-v="-1" title="Uma batida antes">${icone('chevron-left', 14)}</button>
        <button class="btn fantasma sm icone-so" data-l="empurrar" data-v="1" title="Uma batida depois">${icone('chevron-right', 14)}</button>
        <button class="btn perigo sm" data-l="apagar" title="Apagar (Delete)">${icone('trash', 13)} Tirar</button>`
      : `<button class="btn fantasma sm" data-l="luz-aqui" title="Começa outra luz na batida do cursor">${icone('plus', 13)} Trocar a luz no cursor</button>
         <button class="btn perigo sm" data-l="limpar" title="Tira a luz e os acentos dessa parte">${icone('trash', 13)} Limpar</button>`}
    </div>
    ${sel.tipo === 'acentos' ? `
      <div class="chips">
        ${Object.entries(ACENTOS).map(([k, a]) => `<button class="chip-btn${k === item.tipo ? ' active' : ''}" data-l="tipo" data-v="${k}">${a.nome}</button>`).join('')}
        <span class="lt-sep"></span>
        ${duracoes.map(([d, nome]) => `<button class="chip-btn${Math.abs(d - item.dur) < 0.01 ? ' active' : ''}" data-l="dur" data-v="${d}">${nome}</button>`).join('')}
      </div>` : `
      <div class="chips lt-cenas">
        ${estado.dados.cenas.map((c, i) => `<button class="chip-btn${c.id === cenaAtual ? ' active' : ''}" data-l="cena" data-v="${esc(c.id)}"><span class="bolinha" style="background:${corDaCena(c)}"></span>${esc(c.nome)}${i < 10 ? ` <kbd>${(i + 1) % 10}</kbd>` : ''}</button>`).join('') || '<span class="dica">Cria uma cena na aba Cenas primeiro.</span>'}
      </div>`}
    <div class="row quebra lt-pincel"><span class="dica">Clicar na faixa Acentos põe um:</span>
      ${Object.entries(ACENTOS).map(([k, a]) => `<button class="chip-btn${k === pincel ? ' active' : ''}" data-l="pincel" data-v="${k}">${icone(a.icone, 12)} ${a.nome}</button>`).join('')}
    </div>`;
}

function moverCursor(v, trazer = false) {
  const el = $('.lt-cursor');
  const m = musica();
  if (!el || !m) return;
  const mapa = mapaDa(m);
  const vivo = v && (noReaper(v) || v.ensaio?.musica === aberta);
  const tocando = Boolean(v && tocandoAqui(v));
  if (tocando && v.qn !== null) cursor = Math.max(0, Math.min(mapa.qn - 0.01, v.qn));
  const pos = cursor * px();
  el.hidden = false;
  el.style.transform = `translateX(${pos.toFixed(1)}px)`;
  const rolo = $('.lt-rolo');
  const fora = pos < rolo.scrollLeft || pos > rolo.scrollLeft + rolo.clientWidth - 40;
  if (fora && (tocando || trazer) && !arrastando) rolo.scrollLeft = Math.max(0, pos - rolo.clientWidth * 0.2);

  const c = mapa.compassoEm(cursor);
  $('#lt-pos').textContent = `${formatarTempo(mapa.segDe(cursor))} · ${c.n}.${c.tempo} · ${c.num}/${c.den} · ${Math.round(mapa.bpmEm(cursor) * 10) / 10} BPM · ${mapa.parteEm(cursor).nome}`;
  const botao = $('[data-l="tocar"]');
  const texto = v && noReaper(v) ? 'No Reaper' : vivo && tocando ? 'Parar' : 'Prévia';
  if (botao.dataset.texto !== texto) {
    botao.dataset.texto = texto;
    botao.innerHTML = `${icone(texto === 'Parar' ? 'pause' : texto === 'Prévia' ? 'play' : 'radio', 13)} <span>${texto}</span>`;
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
    destino = Math.min(mapa.qn - 0.25, ima(Math.max(0, partida + (ev.clientX - de) / px()), ev, lista === 'cues' || px() < 14 ? 1 : 0.5));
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
  const m = musica();
  const acento = e.target.closest('[data-acento]');
  if (acento) { arrastar(e, 'acentos', m.acentos.find(a => a.id === acento.dataset.acento), acento); return; }
  const pega = e.target.closest('.lt-pega');
  if (pega) { const bloco = pega.parentElement; arrastar(e, 'cues', m.cues.find(q => q.id === bloco.dataset.cue), bloco); }
});

raiz.addEventListener('click', e => {
  if (!aberta) return;
  const b = e.target.closest('[data-l]');
  if (b) { botao(b); return; }
  const faixa = e.target.closest('[data-faixa]')?.dataset.faixa;
  if (!faixa || e.target.closest('[data-acento], .lt-pega')) return;
  const mapa = mapaAtual();
  const qn = Math.max(0, Math.min(mapa.qn - 0.25, qnDoMouse(e)));
  if (faixa === 'regua') { sel = { tipo: 'parte', i: mapa.parteEm(qn).i }; irPara(ima(qn, e)); desenhar(); return; }
  if (faixa === 'partes') {
    const p = mapa.partes[Number(e.target.closest('[data-parte]')?.dataset.parte)] || mapa.parteEm(qn);
    sel = { tipo: 'parte', i: p.i };
    irPara(p.qn);
    desenhar();
    return;
  }
  if (faixa === 'luz') {
    const bloco = e.target.closest('[data-cue]');
    // Luz que começa junto com a parte: o que se escolhe é a parte
    const cue = bloco && musica().cues.find(q => q.id === bloco.dataset.cue);
    const p = mapa.parteEm(qn);
    sel = cue && cue.qn > p.qn + 0.05 ? { tipo: 'cues', id: cue.id } : { tipo: 'parte', i: p.i };
    irPara(ima(qn, e));
    desenhar();
    return;
  }
  if (faixa === 'acentos') {
    const onde = Math.min(mapa.qn - 0.25, ima(qn, e, px() > 14 ? 0.5 : 1));
    const dur = 4 / mapa.barraEm(onde).den;
    editar(m => { const id = porAcento(m, onde, pincel, dur, juntas); if (id) sel = { tipo: 'acentos', id }; });
    irPara(onde);
  }
});

raiz.addEventListener('dblclick', e => {
  if (!aberta || !e.target.closest('[data-faixa="luz"]')) return;
  trocarEm(ima(qnDoMouse(e), e));
});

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

function vizinha(dir) {
  const { dentro, fora } = repertorio();
  const ids = [...new Set([...dentro.map(x => x.m.id), ...fora.map(m => m.id)])];
  const id = ids[ids.indexOf(aberta) + dir];
  if (id) abrirLinha(id);
}

function botao(b) {
  const v = b.dataset.v;
  const item = itemSel();
  switch (b.dataset.l) {
    case 'fechar': fecharLinha(); break;
    case 'vizinha': vizinha(Number(v)); break;
    case 'tocar': tocarOuParar(); break;
    case 'gravar': acao('gravar', { valor: !estado.vivo?.gravando }); break;
    case 'desfazer': voltarUma(); break;
    case 'zoom': mudarZoom(Number(v)); break;
    case 'caber': zoom = 0; desenhar(); break;
    case 'ajustes': ajustesAbertos = !ajustesAbertos; render(); break;
    case 'juntas': juntas = b.checked; desenhar(); break;
    case 'cena': aplicarCena(v); break;
    case 'pincel': pincel = v; desenhar(); break;
    case 'tipo': if (item) editar(m => mudar(m, 'acentos', item, { tipo: v }, juntas)); break;
    case 'dur': if (item) editar(m => mudar(m, 'acentos', item, { dur: Number(v) }, juntas)); break;
    case 'apagar': apagarSel(); break;
    case 'empurrar': if (item) { const { tipo } = sel; editar(m => mover(m, tipo, item, item.qn + Number(v) * 4 / mapaAtual().barraEm(item.qn).den, juntas)); } break;
    case 'luz-aqui': trocarEm(mapaAtual().encaixar(cursor)); break;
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
  if (k === ' ') { pegar(() => { if (!e.repeat) tocarOuParar(); }); return; }
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    pegar(() => {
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
  if (k === 'Escape') { pegar(() => { sel = null; desenhar(); }); return; }
  // Gravando, as teclas de cena são as do show (viram cues na hora)
  if (/^[0-9]$/.test(k) && !estado.vivo?.gravando) {
    pegar(() => { const c = estado.dados.cenas[k === '0' ? 9 : Number(k) - 1]; if (c && sel?.tipo !== 'acentos') aplicarCena(c.id); });
  }
}, true);

// Soltar o foco dos botões: o Espaço é da prévia, não do último botão clicado
raiz.addEventListener('keyup', e => { if (e.key === ' ' && e.target.tagName === 'BUTTON') e.preventDefault(); });

new ResizeObserver(() => { if (aberta && !zoom && !arrastando) desenhar(); }).observe(raiz);
ouvir('dados', () => { desfazer = []; });

let primeira = true;
export function aoVivo(v) {
  if (primeira && !aberta && v.ensaio) acao('ensaio'); // a tela recarregou no meio de uma prévia
  primeira = false;
  if (aberta && !arrastando) moverCursor(v);
}
