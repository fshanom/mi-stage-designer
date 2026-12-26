// A linha do tempo da música: partes, compassos e BPM do Reaper, com a luz, o telão e os acentos por cima.
// Parado, o cursor mostra a luz daquele ponto no palco (prévia). Com o Reaper tocando, segue ele.
import { estado, api, salvar, acao, esc, musicaPorId, cenaPorId, toast, digitando, emitir, ouvir, novoId } from './base.js';
import { icone } from './icones.js';
import { CORES_LUZ, CORES_PALCO, camadaPadrao, corDaCena, formatarTempo } from './comum.js';
import { htmlLerDoReaper } from './sincronizar.js';
import { arred, mapaDa, tamanhoDe, textoCompasso } from './mapa.js';
import { cortar, esticarAcento, porNoVazio, apagarNaParte, apagarTroca, apagarVarios, colar, copiar, copiarParte, copiarPedaleira, ehVago, iguais, irmaos, limparParte, limparPedaleiraDaParte, mover, moverBloco, moverVarios, mudar, porAcento, porCena, porPreset, porTamanho, porToque, porVisual, tirar, trechoDaParte, vagoDe } from './editar-luz.js';
import * as T from './linha-telao.js';
import { DURACOES_TRANSICAO, TRANSICOES, limparVisual, mesmoVisual, transicaoNaEmenda } from './telao.js';
import { comandoShow, podeControlar, semControle, uidDa } from './reaper.js';
import { montarEditorDeCena } from './aba-cenas.js';
import * as P from './pedaleira.js';

const raiz = document.getElementById('linha');
const ZOOM_MAX = 60; // px por semínima

const ACENTOS = {
  flash: { nome: 'Flash', icone: 'sun' },
  blackout: { nome: 'Blackout', icone: 'moon' },
  strobo: { nome: 'Strobo', icone: 'zap' }
};

let aberta = null;      // id da música
let previaAoClicar = false; // programando com o Reaper parado: a luz vai pro ponto clicado
let sel = null;         // null = nada em edição (a tela de show mostra a operação) | { tipo: 'parte', i, lista? } | { tipo: 'cues' | 'telao' | 'acentos' | 'patches' | 'toques', id }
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
let soltandoEm = null;  // arrastando um arquivo: o qn onde ele vai entrar (null = fora da faixa do telão)
let marcados = null;    // vários selecionados (⌘-clique, Shift-clique ou laço): { lista: 'cues' | 'acentos' | 'patches' | 'toques', ids: Set }
let copiado = null;     // { copia, texto }: o que o ⌘C guardou; serve em qualquer música
let linhaSel = null;    // a frase da letra escolhida (índice): o painel mostra tamanho e posição dela
let frasesJuntas = true; // a mudança vale pras frases com o mesmo texto (o refrão que se repete)
let lamina = false;     // ferramenta de corte: clicar num trecho de luz ou telão corta ali (C liga e desliga)
// Grade: a figura em que arrastar e clicar se prendem. tam em qn (semínima = 1); null = segue a fórmula
const GRADES = [
  { id: 'auto', nome: 'Batida', dica: 'A batida da fórmula de compasso (em 6/8, a colcheia)', tam: null },
  { id: 'compasso', nome: 'Compasso', dica: 'Só no começo dos compassos', tam: 'compasso' },
  { id: '1/2', nome: '1/2', dica: 'Mínima', tam: 2 },
  { id: '1/4', nome: '1/4', dica: 'Semínima', tam: 1 },
  { id: '1/8', nome: '1/8', dica: 'Colcheia', tam: 0.5 },
  { id: '1/16', nome: '1/16', dica: 'Semicolcheia', tam: 0.25 },
  { id: '1/32', nome: '1/32', dica: 'Fusa', tam: 0.125 },
  { id: '1/4t', nome: '1/4 T', dica: 'Tercina de semínima (3 no tempo de 2)', tam: 2 / 3 },
  { id: '1/8t', nome: '1/8 T', dica: 'Tercina de colcheia (3 por semínima)', tam: 1 / 3 },
  { id: '1/16t', nome: '1/16 T', dica: 'Tercina de semicolcheia (6 por semínima)', tam: 1 / 6 },
  { id: 'livre', nome: 'Livre', dica: 'Sem ímã: cai onde soltar', tam: 0 }
];
// A lista da música que cada faixa mostra
const LISTAS = { luz: 'cues', telao: 'telao', acentos: 'acentos', patches: 'patches', toques: 'toques' };
const solto = lista => lista === 'acentos' || lista === 'toques'; // têm duração e se arrastam inteiros
let faixasPedaleira = localStorage.getItem('mi-linha-pedaleira') !== '0'; // aparecem, a não ser que alguém esconda no botão do cabo
let pincelToque = localStorage.getItem('mi-pincel-toque') || 'ctrl:1'; // o toque que entra ao clicar na faixa
let grade = GRADES.find(g => g.id === localStorage.getItem('mi-linha-grade')) || GRADES[0];

const $ = s => raiz.querySelector(s);
const musica = () => musicaPorId(aberta);
const mapaAtual = () => mapaDa(musica());
const reaperTocando = () => Boolean(estado.vivo?.reaper.tocando);
const noReaper = v => reaperTocando() && v.musicaReaper === aberta;
const tocandoAqui = v => noReaper(v) || (v?.ensaio?.musica === aberta && v.ensaio.tocando);
const itemSel = () => (sel && sel.tipo !== 'parte' ? musica()[sel.tipo].find(x => x.id === sel.id) || null : null);
const parteSel = () => (sel?.tipo === 'parte' ? mapaAtual().partes[sel.i] || null : null);
const comPedaleira = () => faixasPedaleira;
/** O que está em edição é da pedaleira? (o painel, as teclas 1–0, copiar e limpar são dela) */
const naPedaleira = () => ['patches', 'toques'].includes(sel?.tipo === 'parte' ? sel.lista : sel?.tipo);
const px = () => zoom || caber();
const caber = () => Math.max(0.1, (($('.lt-rolo')?.clientWidth || 900) - 2) / mapaAtual().qn);

export const linhaAberta = () => aberta;
export const editando = () => Boolean(aberta && sel);
export const definirAjustes = fn => { htmlAjustes = fn; };

export function abrirLinha(id, opcoes = {}) {
  aberta = id;
  linhaSel = null;
  for (const lista of ['telao', 'patches', 'toques']) musica()[lista] ||= [];
  ajustesAbertos = false;
  zoom = 0;
  cursor = estado.vivo?.musicaReaper === id ? estado.vivo.qn || 0 : 0;
  sel = opcoes.editar ? { tipo: 'parte', i: mapaAtual().parteEm(cursor).i } : null;
  previaAoClicar = Boolean(opcoes.editar);
  ultimoParado = null;
  alvo = null;
  if (!reaperTocando()) vs = null; // emendou na próxima: o Espaço continua parando
  desfazer = [];
  marcados = null;
  if (estado.vivo?.ensaio && estado.vivo.ensaio.musica !== id) acao('ensaio'); // a prévia da outra sai do ar
  document.body.classList.add('linha-aberta');
  raiz.hidden = false;
  render();
  T.abrirPrevia(() => { if (aberta) desenhar(); emitir('previa-pronta'); });
  T.carregarBiblioteca().then(() => { if (aberta) desenhar(); emitir('previa-pronta'); });
}

/** Volta pra operação. Uma prévia parada sai do ar junto; tocando, continua. */
export function fecharEdicao() {
  if (!aberta || (!sel && linhaSel === null)) return;
  linhaSel = null;
  sel = null;
  marcados = null;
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
  linhaSel = null;
  fecharCena();
  fecharTelao();
  document.body.classList.remove('linha-aberta', 'show-editando');
  raiz.hidden = true;
  raiz.innerHTML = '';
  T.fecharPrevia();
  if (estado.vivo?.ensaio) acao('ensaio');
}

// ---------- Mudanças ----------
function lembrar(m) {
  desfazer.push(JSON.stringify([m.cues, m.acentos, m.telao, m.patches, m.toques]));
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
  const letra = JSON.parse(antes);
  if (!Array.isArray(letra)) { // uma mudança na letra
    T.reporLetra(letra.letra).then(() => { desenhar(); toast('Letra desfeita'); }).catch(err => toast(`A letra não voltou: ${err.message}`, true));
    return;
  }
  const m = musica();
  [m.cues, m.acentos, m.telao, m.patches, m.toques] = letra;
  marcados = null;
  // O que estava selecionado pode ter sumido (desfez um colar): a edição continua, na parte do cursor
  if (sel && sel.tipo !== 'parte' && !itemSel()) sel = { tipo: 'parte', i: mapaAtual().parteEm(cursor).i, ...(naPedaleira() ? { lista: 'patches' } : {}) };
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
  const varios = marcados?.lista === 'cues' && itensMarcados();
  if (varios) { editar(m => { for (const x of varios) { const y = m.cues.find(q => q.id === x.id); if (y) mudar(m, 'cues', y, { cena }, juntas); } }); return; }
  const item = itemSel();
  if (sel?.tipo === 'cues' && item) editar(m => mudar(m, 'cues', item, { cena }, juntas));
  else {
    const p = parteSel() || mapaAtual().parteEm(cursor);
    editar(m => porCena(m, p.qn, cena, juntas));
  }
}

// ---------- Pedaleira ----------
/** O preset escolhido vai pras trocas marcadas, pra selecionada ou pro começo da parte. */
function aplicarPreset(preset) {
  const varios = marcados?.lista === 'patches' && itensMarcados();
  if (varios) { editar(m => { for (const x of varios) { const y = m.patches.find(q => q.id === x.id); if (y) mudar(m, 'patches', y, { preset }, juntas); } }); return; }
  const item = itemSel();
  if (sel?.tipo === 'patches' && item) { editar(m => mudar(m, 'patches', item, { preset }, juntas)); return; }
  const p = parteSel() || mapaAtual().parteEm(cursor);
  editar(m => { sel = { tipo: 'patches', id: porPreset(m, p.qn, preset, juntas) }; });
}
/** Uma troca de patch em qn, com o próximo preset da lista (como o Trocar da luz). */
function trocarPatchEm(qn) {
  const lista = P.presets();
  if (!lista.length) { toast('Cria um preset em Ajustes → Pedaleira primeiro', true); return; }
  const m = musica();
  const existe = m.patches.find(q => Math.abs(q.qn - qn) < 0.05);
  if (existe) { sel = { tipo: 'patches', id: existe.id }; desenhar(); return; }
  const i = lista.findIndex(p => p.id === P.patchEm(m, qn)?.preset);
  editar(x => { sel = { tipo: 'patches', id: porPreset(x, qn, lista[(i + 1) % lista.length].id, juntas) }; });
  irPara(qn);
}
function mudarToque(campos) {
  const item = itemSel();
  if (sel?.tipo === 'toques' && item) editar(m => mudar(m, 'toques', item, campos, juntas));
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
async function aplicarVisual(id, j = juntas) {
  const { item, qn, base } = telaoAtual();
  const visual = T.visualEscolhido(musica(), base, id);
  if (!visual) return;
  editar(m => (item ? mudar(m, 'telao', item, visual, j) : porVisual(m, qn, visual, j)));
}
function ajustarTelao(campo, valor, j = juntas) {
  const item = itemSel();
  if (sel?.tipo === 'telao' && item) editar(m => mudar(m, 'telao', item, { ...T.comAjuste(item, campo, valor), nome: '' }, j));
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
  if (lista === 'toques') { toast('Clica num toque pra apagar'); return; }
  if (lista === 'patches' && !musica().patches.some(x => Math.abs(x.qn - p.qn) < 0.05)) { toast('Nenhuma troca começa nessa parte'); return; }
  if (!temNaParte(musica(), lista, p)) { toast('Esse trecho já está vazio'); return; }
  editar(m => apagarNaParte(m, lista, p, juntas));
}
function apagarSel() {
  const varios = itensMarcados();
  if (varios) {
    const { lista } = marcados;
    const i = mapaAtual().parteEm(varios[0].qn).i;
    editar(m => { apagarVarios(m, lista, varios, juntas); marcados = null; sel = { tipo: 'parte', i, ...(naPedaleira() ? { lista } : {}) }; });
    return;
  }
  const item = itemSel();
  if (!item) { if (sel?.lista) apagarDaParte(sel.lista); return; }
  const { tipo } = sel;
  if (ehVago(item)) { toast('Esse trecho já está vazio'); return; }
  const i = mapaAtual().parteEm(item.qn).i;
  editar(m => { (solto(tipo) ? tirar : apagarTroca)(m, tipo, item, juntas); sel = { tipo: 'parte', i, ...(naPedaleira() ? { lista: tipo } : {}) }; });
}

// ---------- Vários de uma vez: selecionar, copiar, colar ----------
const NOMES = { cues: ['luz', 'luzes'], acentos: ['acento', 'acentos'], telao: ['telão', 'telões'], patches: ['troca de patch', 'trocas de patch'], toques: ['toque', 'toques'] };
const contar = (n, lista) => `${n} ${NOMES[lista][n === 1 ? 0 : 1]}`;

/** Os itens marcados que ainda existem (2 ou mais), ou null. */
function itensMarcados() {
  if (!marcados || !aberta) return null;
  const itens = musica()[marcados.lista].filter(x => marcados.ids.has(x.id));
  if (itens.length < 2) { marcados = null; return null; }
  return itens;
}
const marcado = (lista, x) => Boolean(marcados?.lista === lista && marcados.ids.has(x.id));

/** ⌘-clique soma ou tira; Shift-clique pega tudo entre o selecionado e esse. */
function marcar(lista, item, faixa = false) {
  const m = musica();
  const mapa = mapaAtual();
  // A âncora: o que está selecionado nessa faixa (a luz do começo de uma parte conta)
  const ancora = sel?.tipo === lista ? itemSel()
    : sel?.tipo === 'parte' && sel.lista === lista ? m[lista].find(x => Math.abs(x.qn - mapa.partes[sel.i]?.qn) < 0.05) : null;
  const ids = marcados?.lista === lista ? new Set(marcados.ids) : new Set(ancora ? [ancora.id] : []);
  if (faixa && ancora) {
    const [de, ate] = [ancora.qn, item.qn].sort((a, b) => a - b);
    for (const x of m[lista]) if (x.qn >= de - 0.01 && x.qn <= ate + 0.01) ids.add(x.id);
  } else if (ids.has(item.id) && ids.size > 1) ids.delete(item.id);
  else ids.add(item.id);
  marcados = ids.size > 1 ? { lista, ids } : null;
  sel = { tipo: lista, id: ids.has(item.id) ? item.id : [...ids][0] };
  desenhar();
}

/** O que o ⌘C pega: os marcados, o item selecionado ou, com uma parte escolhida, a luz e os acentos dela. */
function copiarSel() {
  const m = musica();
  const varios = itensMarcados();
  const item = itemSel();
  const parte = parteSel();
  let copia = null;
  let texto = '';
  if (!sel && linhaSel !== null) return copiarFrase();
  if (varios || item) {
    const lista = varios ? marcados.lista : sel.tipo;
    const itens = varios || [item];
    copia = copiar(m, { [lista]: itens });
    texto = contar(itens.length, lista);
  } else if (parte && naPedaleira()) {
    copia = copiarPedaleira(m, parte);
    texto = `a pedaleira de ${parte.nome}`;
  } else if (parte) {
    copia = copiarParte(m, parte);
    const n = copia?.acentos.length || 0;
    texto = `a luz${n ? ` e ${contar(n, 'acentos')}` : ''} de ${parte.nome}`;
  }
  if (!copia) { toast('Nada pra copiar aqui'); return false; }
  copiado = { copia, texto };
  toast(`Copiado: ${texto}. Clica onde quer e aperta ⌘V`);
  desenhar();
  return true;
}
function recortarSel() {
  if (!sel && linhaSel !== null) { if (copiarFrase()) apagarFrase(); return; }
  const varios = itensMarcados();
  if (!varios && !itemSel()) { toast('Recortar vale pro que estiver selecionado: luz, telão, acentos, pedaleira e frases da letra'); return; }
  if (copiarSel()) apagarSel();
}
/** ⌘C na frase da letra escolhida. */
function copiarFrase() {
  const letra = T.copiarLinha(musica(), linhaSel, mapaAtual().dur);
  if (!letra) { toast('Nada pra copiar aqui'); return false; }
  copiado = { letra, texto: `a frase “${letra.nome}”` };
  toast(`Copiado: ${copiado.texto}. Clica onde quer (na régua) e aperta ⌘V`);
  desenhar();
  return true;
}
/** ⌘V com uma frase copiada: entra na letra começando no cursor (em qualquer música com letra). */
async function colarFrase() {
  const m = musica();
  const mapa = mapaAtual();
  const qn = arred(cursor);
  if (!T.fichaDaLetra(m)) { toast('Essa música ainda não tem letra: cria na aba Letras e depois cola'); return; }
  lembrarLetra();
  try {
    const r = await T.colarLinha(m, copiado.letra, mapa.segDe(qn), mapa.dur);
    if (r.erro) { desfazer.pop(); toast(r.erro); return; }
    sel = null;
    marcados = null;
    linhaSel = r.i;
    toast(`Colado: ${copiado.texto} no compasso ${textoCompasso(mapa, qn)}`);
    desenhar();
  } catch (err) {
    desfazer.pop();
    toast(`A letra não salvou: ${err.message}`, true);
  }
}
/** Cola no cursor (o começo da parte, se uma parte estiver escolhida) e deixa o colado selecionado. */
function colarAqui() {
  if (!copiado) { toast('Nada copiado ainda: seleciona e aperta ⌘C'); return; }
  if (copiado.letra) { colarFrase(); return; }
  const mapa = mapaAtual();
  const qn = parteSel() && copiado.copia.parte ? parteSel().qn : arred(cursor);
  let ids = null;
  editar(m => { ids = colar(m, qn, copiado.copia, juntas); });
  const lista = Object.values(LISTAS).find(l => ids[l].length && !Object.entries(ids).some(([k, v]) => k !== l && v.length));
  if (lista && ids[lista].length > 1) { marcados = { lista, ids: new Set(ids[lista]) }; sel = { tipo: lista, id: ids[lista][0] }; }
  else if (lista) { marcados = null; sel = { tipo: lista, id: ids[lista][0] }; }
  else { marcados = null; sel = { tipo: 'parte', i: mapa.parteEm(qn).i, ...(ids.patches.length ? { lista: 'patches' } : {}) }; }
  if ((ids.patches.length || ids.toques.length) && !comPedaleira()) mostrarPedaleira(true);
  const n = juntas ? iguais(mapa, mapa.parteEm(qn)).length : 1;
  toast(`Colado: ${copiado.texto}${n > 1 ? `, nas ${n} partes ${mapa.parteEm(qn).nome.replace(/[\s.#-]*\d+$/, '')}` : ''}`);
  desenhar();
}

// ---------- Lâmina: cortar trechos de luz e de telão ----------
function ligarLamina(liga = !lamina) {
  lamina = liga;
  raiz.classList.toggle('com-lamina', lamina);
  raiz.querySelector('.lt-lamina-btn')?.classList.toggle('ligado', lamina);
  raiz.querySelector('.lt-lamina-btn')?.setAttribute('aria-pressed', String(lamina));
  if (!lamina) { const c = $('.lt-corte'); if (c) c.hidden = true; }
  toast(lamina ? 'Lâmina: clica num trecho de luz, de telão, de patch ou numa frase da letra pra cortar ali (Shift: sem ímã · Esc sai)' : 'Lâmina desligada');
}
/** Corta a faixa (luz, telão ou patch) em qn; o pedaço de depois fica selecionado. */
function cortarEm(lista, qn) {
  if (estado.vivo?.gravando) { toast('Gravando: desliga o Gravar pra editar'); return; }
  const mapa = mapaAtual();
  let id = null;
  const m = musica();
  lembrar(m);
  id = cortar(m, lista, qn, juntas);
  if (!id) { desfazer.pop(); toast(lista === 'patches' ? 'Nada pra cortar aqui: sem patch, ou bem na emenda' : lista === 'cues' ? 'Nada pra cortar aqui: sem luz, ou bem na emenda' : 'Nada pra cortar aqui: é o visual da música (escolhe um visual pro trecho antes), ou bem na emenda'); return; }
  salvar('musicas', 150);
  marcados = null;
  sel = { tipo: lista, id };
  const n = irmaos(m, lista, m[lista].find(x => x.id === id), juntas).length;
  toast(`${{ cues: 'Luz cortada', telao: 'Telão cortado', patches: 'Patch cortado' }[lista]} no compasso ${textoCompasso(mapa, qn)}${n > 1 ? `, nas ${n} partes iguais` : ''}`);
  irPara(qn);
  desenhar();
}
/** ⌘K: corta a luz e o telão no cursor, de uma vez. */
function cortarNoCursor() {
  if (estado.vivo?.gravando) { toast('Gravando: desliga o Gravar pra editar'); return; }
  const qn = arred(tocandoAqui(estado.vivo) && alvo !== null ? alvo : cursor);
  const m = musica();
  lembrar(m);
  const luz = cortar(m, 'cues', qn, juntas);
  const tel = cortar(m, 'telao', qn, juntas);
  if (!luz && !tel) { desfazer.pop(); toast('Nada pra cortar no cursor'); return; }
  salvar('musicas', 150);
  marcados = null;
  sel = luz ? { tipo: 'cues', id: luz } : { tipo: 'telao', id: tel };
  toast(`Cortado no compasso ${textoCompasso(mapaAtual(), qn)}: ${[luz && 'luz', tel && 'telão'].filter(Boolean).join(' e ')}`);
  desenhar();
}
/** O trecho de antes é igual a esse (um corte da lâmina): dá pra juntar de volta. */
function igualAoDeAntes(m, lista, item) {
  const i = m[lista].indexOf(item);
  const antes = i > 0 ? m[lista][i - 1] : null;
  if (!antes || ehVago(antes) || ehVago(item)) return false;
  if (lista === 'cues') return antes.cena === item.cena;
  const sem = v => { const x = limparVisual(v); if (x.midia) delete x.midia.inicio; return x; };
  return mesmoVisual(sem(antes), sem(item));
}

// ---------- Tamanho ----------
/** Quanto dura em semínimas: o acento tem duração; luz e telão vão até a próxima troca. */
function duracaoDe(m, mapa, lista, item) {
  if (solto(lista)) return item.dur;
  return Math.min(mapa.qn, m[lista].find(x => x.qn > item.qn + 0.05)?.qn ?? mapa.qn) - item.qn;
}
function htmlTamanho(m, mapa, lista, item) {
  const n = Math.round(tamanhoDe(mapa, item.qn, duracaoDe(m, mapa, lista, item), unidade) * 100) / 100;
  const dica = solto(lista) ? 'Quanto dura' : lista === 'cues' ? 'Quanto dura. No fim, volta a luz de antes; se crescer, empurra a próxima' : 'Quanto dura. No fim, volta o telão de antes; se crescer, empurra o próximo';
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
      <button class="btn secundario sm" data-l="gravar" title="Com o Reaper ou a prévia tocando: cada cena, flash, strobo ou blackout que você tocar entra na linha do tempo">${icone('circle-dot', 13)} <span class="lt-longo">Gravar</span></button>
      <label class="lt-grade-escolha" title="Grade: onde as cenas, o telão e os acentos se prendem ao arrastar e clicar (G troca) · Shift solta do ímã">${icone('grid-3x3', 13)}<select data-l="grade" aria-label="Grade">${GRADES.map(g => `<option value="${g.id}"${g.id === grade.id ? ' selected' : ''} title="${esc(g.dica)}">${esc(g.nome)}</option>`).join('')}</select></label>
      <button class="btn fantasma sm icone-so lt-lamina-btn${lamina ? ' ligado' : ''}" data-l="lamina" title="Lâmina (C): clica num trecho de luz, de telão ou numa frase da letra pra cortar em dois ali · ⌘K corta os dois no cursor · Esc sai" aria-pressed="${lamina}">${icone('scissors', 14)}</button>
      <button class="btn fantasma sm icone-so${comPedaleira() ? ' ligado' : ''}" data-l="ver-pedaleira" title="Faixas da pedaleira: Patch e Toques" aria-label="Faixas da pedaleira" aria-pressed="${comPedaleira()}">${P.iconePedaleira(14)}</button>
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
        <button class="lt-rotulo-letra" data-l="abrir-letra" title="Abrir a letra dessa música na aba Letras">Letra</button>
        ${comPedaleira() ? `<span title="Que preset da pedaleira vale em cada trecho">Patch</span>
        <label class="lt-pincel-toque" title="Clicar na faixa põe esse toque">Toques <select data-l="pincel-toque" aria-label="Clicar na faixa Toques põe">${P.htmlAlvos(pincelToque)}</select></label>` : ''}</div>
      <div class="lt-rolo"><div class="lt-dentro">
        <div class="lt-faixa lt-regua" data-faixa="regua"></div>
        <div class="lt-faixa lt-partes" data-faixa="partes"></div>
        <div class="lt-faixa lt-luz" data-faixa="luz" title="Clique duplo numa cena: editar a cena · no vazio: criar uma cena nova ali"></div>
        <div class="lt-faixa lt-luz lt-telao" data-faixa="telao" title="Clique duplo num trecho: editar · no vazio: criar um telão novo ali · solte aqui uma imagem ou um vídeo"></div>
        <div class="lt-faixa lt-acentos" data-faixa="acentos" title="Clique: põe o acento escolhido ao lado"></div>
        <div class="lt-faixa lt-letra" data-faixa="letra" title="Clique duplo no vazio: escrever uma frase ali · clique no nome Letra: abrir a aba Letras"></div>
        ${comPedaleira() ? `<div class="lt-faixa lt-patches" data-faixa="patches" title="Clique duplo: trocar de patch ali"></div>
        <div class="lt-faixa lt-acentos lt-toques" data-faixa="toques" title="Clique: põe o toque escolhido ao lado"></div>` : ''}
        <div class="lt-grade" aria-hidden="true"></div>
        <div class="lt-alvo" hidden></div>
        <div class="lt-corte" hidden></div>
        <div class="lt-soltar" hidden></div>
        <div class="lt-cursor" hidden></div>
      </div></div>
    </div>
    <div id="lt-inspetor" class="lt-inspetor"></div>`;
  raiz.classList.toggle('com-lamina', lamina);
  raiz.classList.toggle('com-pedaleira', comPedaleira());
  desenhar();
  $('.lt-rolo').scrollLeft = rolagem;
}

/** Mostra ou esconde as faixas Patch e Toques (o que está programado nelas continua valendo). */
function mostrarPedaleira(liga = !comPedaleira()) {
  faixasPedaleira = liga;
  localStorage.setItem('mi-linha-pedaleira', liga ? '1' : '0');
  if (!liga && naPedaleira()) { marcados = null; sel = { tipo: 'parte', i: mapaAtual().parteEm(itemSel()?.qn ?? cursor).i }; }
  render();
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
  desenharGrade(mapa, p);

  $('.lt-partes').innerHTML = mapa.partes.map(q => `
    <button class="lt-parte${q.marker ? '' : ' sem-marker'}${sel?.tipo === 'parte' && sel.i === q.i ? ' sel' : ''}" data-parte="${q.i}" style="left:${x(q.qn)}px;width:${x(q.fim - q.qn)}px" title="${esc(q.nome)}"><span>${esc(q.nome)}</span></button>`).join('');

  const item = itemSel();
  const varios = itensMarcados();
  const grupo = new Set((varios || (item ? [item] : [])).flatMap(x => irmaos(m, sel.tipo, x, juntas)));
  const primeira = m.cues[0]?.qn ?? mapa.qn;
  $('.lt-luz').innerHTML = (primeira > 0.05 ? `<span class="lt-vazio" style="left:0;width:${x(Math.min(primeira, mapa.qn))}px">Sem luz</span>` : '')
    + m.cues.map((q, i) => {
      const c = cenaPorId(q.cena);
      const fim = Math.min(mapa.qn, m.cues[i + 1]?.qn ?? mapa.qn);
      if (fim <= q.qn) return '';
      const nome = c?.nome || (q.cena === null ? 'Sem luz' : 'Cena apagada');
      return `<button class="lt-bloco${item === q || marcado('cues', q) ? ' sel' : grupo.has(q) ? ' irmao' : ''}${q.cena === null ? ' vago' : ''}" data-cue="${esc(q.id)}" style="left:${x(q.qn)}px;width:${x(fim - q.qn)}px;${q.cena === null ? '' : `background:${corDaCena(c)}`}" title="${esc(nome)} · compasso ${textoCompasso(mapa, q.qn)}"><span class="lt-pega" title="Arrastar o começo"></span><span class="lt-etiqueta">${esc(nome)}</span></button>`;
    }).join('');

  const primeiroTelao = m.telao[0]?.qn ?? mapa.qn;
  $('.lt-telao').innerHTML = (primeiroTelao > 0.05 ? `<span class="lt-vazio" style="left:0;width:${x(Math.min(primeiroTelao, mapa.qn))}px">Visual da música: ${esc(T.nomeDe(T.visualDaMusica(m)))}</span>` : '')
    + m.telao.map((v, i) => {
      const fim = Math.min(mapa.qn, m.telao[i + 1]?.qn ?? mapa.qn);
      if (fim <= v.qn) return '';
      const ic = T.iconeDe(v);
      const efetiva = transicaoNaEmenda(m.telao, v);
      const entra = efetiva && TRANSICOES.find(([id]) => id === efetiva.tipo)?.[1];
      const sai = v.saida && m.telao[i + 1] && !m.telao[i + 1].transicao && TRANSICOES.find(([id]) => id === v.saida.tipo)?.[1];
      return `<button class="lt-bloco${item === v ? ' sel' : grupo.has(v) ? ' irmao' : ''}${v.vazio ? ' vago' : ''}${entra ? ' com-trans' : ''}${sai ? ' com-saida' : ''}" data-telao="${esc(v.id)}" style="left:${x(v.qn)}px;width:${x(fim - v.qn)}px;${v.vazio ? '' : esc(T.fundoDoBloco(v))}" title="${esc(v.vazio ? 'Visual da música' : T.nomeDe(v))} · compasso ${textoCompasso(mapa, v.qn)}${entra ? ` · entra com ${entra}` : ''}${sai ? ` · sai com ${sai}` : ''}${v.vazio ? '' : ' · arraste pra mover'}"><span class="lt-pega" title="${v.qn < 0.05 ? 'Arrastar o começo' : 'Arrastar o começo · clique duplo: transição'}"></span><span class="lt-etiqueta">${ic ? `${icone(ic, 10)} ` : ''}${esc(T.nomeDe(v))}</span></button>`;
    }).join('');

  const linhas = T.linhasDaLetra(m, mapa);
  $('.lt-letra').innerHTML = linhas.length
    ? linhas.map(l => `<button class="lt-linha${l.midia ? ' midia' : ''}${linhaSel === l.i ? ' sel' : ''}" data-linha="${l.i}" style="left:${x(l.qn)}px;width:${Math.max(2, (l.fim - l.qn) * p - 2).toFixed(1)}px" title="${esc(l.texto)} · ${textoCompasso(mapa, l.qn)}${l.midia ? ' · clique duplo: abrir na aba Letras' : ' · clique duplo: editar o texto'} · arraste pelo meio pra mover · pelas pontas, a duração"><span class="lt-borda ini" data-borda="ini"></span><span class="lt-texto">${esc(l.texto)}</span><span class="lt-borda fim" data-borda="fim"></span></button>`).join('')
    : '<span class="lt-vazio">Sem letra marcada: clique duplo aqui escreve uma frase · ou abre a aba Letras pelo nome Letra</span>';
  raiz.querySelectorAll('.lt-pincel button').forEach(b => b.classList.toggle('active', b.dataset.v === pincel));

  $('.lt-acentos:not(.lt-toques)').innerHTML = m.acentos.filter(a => a.qn < mapa.qn).map(a => {
    const cor = corDoAcento(a);
    const deQue = a.tipo === 'blackout' ? '' : a.cena && cenaPorId(a.cena) ? ` · cena ${cenaPorId(a.cena).nome}` : a.cor ? ' · cor própria' : '';
    return `<button class="lt-acento ${a.tipo}${cor ? ' com-cor' : ''}${item === a || marcado('acentos', a) ? ' sel' : grupo.has(a) ? ' irmao' : ''}" data-acento="${esc(a.id)}" style="left:${x(a.qn)}px;width:${Math.max(16, a.dur * p).toFixed(1)}px${cor ? `;--cor-acento:${cor}` : ''}" title="${ACENTOS[a.tipo].nome}${esc(deQue)} · compasso ${textoCompasso(mapa, a.qn)} · arraste as pontas pra mudar o começo e o fim"><span class="lt-ac-borda ini" data-ac-borda="ini" title="Arrastar o começo"></span>${icone(ACENTOS[a.tipo].icone, 12)}<span class="lt-ac-borda fim" data-ac-borda="fim" title="Arrastar o fim"></span></button>`;
  }).join('');

  if ($('.lt-patches')) {
    const marca = lista => q => (item === q || marcado(lista, q) ? ' sel' : grupo.has(q) ? ' irmao' : '');
    $('.lt-patches').innerHTML = P.htmlPatches(m, mapa, x, marca('patches'));
    $('.lt-toques').innerHTML = P.htmlToques(m, mapa, p, marca('toques'));
  }

  inspetor(m, mapa);
  moverCursor(estado.vivo);
}

function inspetor(m, mapa) {
  const item = itemSel();
  if (sel && sel.tipo !== 'parte' && !item) sel = null;
  if (sel) linhaSel = null; // escolheu outra coisa: a frase sai do painel
  if (linhaSel !== null && inspetorLinha(m, mapa)) { document.body.classList.add('show-editando'); return; }
  linhaSel = null;
  document.body.classList.toggle('show-editando', Boolean(sel));
  if (!sel) { $('#lt-inspetor').innerHTML = ''; return; }
  const varios = itensMarcados();
  if (varios) { inspetorVarios(m, mapa, varios); return; }
  if (naPedaleira()) { inspetorPedaleira(m, mapa, item); return; }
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
      <button class="btn fantasma sm" data-l="fechar-edicao" title="Volta pra operação (Esc)">${icone('x', 13)} Fechar <span class="lt-longo">edição</span></button>
      ${htmlCopiarColar(true)}
      ${sel.tipo !== 'acentos' ? `<button class="btn fantasma sm" data-l="cortar-cursor" title="Corta a luz e o telão no cursor (⌘K). Pra cortar com o mouse, liga a lâmina (C)">${icone('scissors', 13)} <span class="lt-longo">Cortar no cursor</span></button>` : ''}
      ${irmas > 1 ? `<label class="lt-juntas"><input type="checkbox" data-l="juntas"${juntas ? ' checked' : ''} /> Valer pras ${irmas} partes “${esc(parte.nome.replace(/[\s.#-]*\d+$/, '') || parte.nome)}”</label>` : ''}
      ${item ? `
        <button class="btn fantasma sm icone-so" data-l="empurrar" data-v="-1" title="Uma batida antes">${icone('chevron-left', 14)}</button>
        <button class="btn fantasma sm icone-so" data-l="empurrar" data-v="1" title="Uma batida depois">${icone('chevron-right', 14)}</button>
        ${sel.tipo !== 'acentos' && igualAoDeAntes(m, sel.tipo, item) ? `<button class="btn fantasma sm" data-l="juntar" title="Desfaz o corte: o pedaço de antes continua até a próxima troca">Juntar com o de antes</button>` : ''}
        ${ehVago(item) ? `<button class="btn fantasma sm" data-l="juntar" title="Tira o espaço vazio: o que vem antes continua até a próxima troca">Continuar ${sel.tipo === 'cues' ? 'a luz' : 'o telão'} de antes</button>`
      : `<button class="btn perigo sm" data-l="apagar" title="Apagar (Delete)${sel.tipo === 'acentos' ? '' : ': fica um espaço vazio'}">${icone('trash', 13)} <span class="lt-longo">Apagar</span></button>`}`
      : `<button class="btn perigo sm" data-l="limpar" title="Deixa essa parte vazia: sem luz, telão nem acentos">${icone('trash', 13)} <span class="lt-longo">Limpar</span></button>`}
    </div>
    ${sel.tipo === 'acentos' ? `
      <div class="chips">
        ${Object.entries(ACENTOS).map(([k, a]) => `<button class="chip-btn${k === item.tipo ? ' active' : ''}" data-l="tipo" data-v="${k}">${a.nome}</button>`).join('')}
        <span class="lt-sep"></span>
        ${duracoes.map(([d, nome]) => `<button class="chip-btn${Math.abs(d - item.dur) < 0.01 ? ' active' : ''}" data-l="dur" data-v="${d}">${nome}</button>`).join('')}
        <span class="lt-sep"></span>${htmlTamanho(m, mapa, 'acentos', item)}
      </div>
      ${htmlLuzDoAcento([item])}` : `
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
        ${telao.item && !telao.item.vazio && telao.item.qn > 0.05 ? `<button class="btn fantasma sm" data-l="abrir-entrada" title="Como esse trecho entra (abre a transição)">${icone('sparkles', 13)} <span class="lt-longo">${esc(TRANSICOES.find(([id]) => id === (telao.item.transicao?.tipo || 'corte'))?.[1] || 'Transição')}</span></button>` : ''}
        ${telao.item && !telao.item.vazio ? `<button class="btn secundario sm" data-l="ajustar" title="Cores, logo, velocidade">${icone('sliders-horizontal', 13)} <span class="lt-longo">Ajustar</span></button>` : ''}`}</div>
        ${T.htmlEscolhas(m, telao.base, telao.item?.vazio ? null : telao.item)}</div>
      ${sel.tipo === 'telao' && !item.vazio ? `<div class="lt-col lt-col-ajustes"><div class="lt-entrada">${htmlEntrada(item, 'data-l')}${htmlSaida(item, 'data-l')}<p class="dica">Aparecem com a música (ou a prévia) tocando. Corte seco: troca na hora, sem nada no meio.</p></div>${T.htmlAjustar(item)}</div>` : ''}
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

/** O painel da pedaleira: uma troca de patch, um toque, ou a parte (o preset entra no começo dela). */
function inspetorPedaleira(m, mapa, item) {
  const toque = sel.tipo === 'toques' ? item : null;
  const parte = parteSel() || mapa.parteEm(item.qn);
  const irmas = iguais(mapa, parte).length;
  const vale = P.patchEm(m, item ? item.qn : parte.qn);
  const preset = P.presetPorId(vale?.preset);
  const noComeco = !item && m.patches.find(q => Math.abs(q.qn - parte.qn) < 0.05);
  const temAlgo = m.patches.some(q => q.qn > parte.qn - 0.05 && q.qn < parte.fim - 0.05) || m.toques.some(q => q.qn > parte.qn - 0.05 && q.qn < parte.fim - 0.05);
  const atual = item ? item.preset : noComeco?.preset;
  const b = item && mapa.barraEm(item.qn);
  const batida = item ? 4 / b.den : 1;
  const duracoes = toque ? [[batida, '1 batida'], [b.num * batida, '1 compasso'], [b.num * batida * 4, '4 compassos']] : [];
  const titulo = toque ? `Toque no compasso ${textoCompasso(mapa, item.qn)}` : item ? `Patch no compasso ${textoCompasso(mapa, item.qn)}` : `Pedaleira · ${parte.nome}`;
  const detalhe = toque ? `${parte.nome}${preset ? ` · no preset ${preset.nome}` : ''}` : item ? parte.nome : noComeco ? 'o preset escolhido entra no começo' : vale ? `segue ${P.nomeDoPreset(vale.preset)}` : 'nenhuma troca ainda: a pedaleira fica como estiver';
  $('#lt-inspetor').innerHTML = `
    <div class="row quebra">
      <strong class="lt-titulo">${esc(titulo)}</strong><span class="dica">${esc(detalhe)}</span>
      <span class="cresce"></span>
      <button class="btn fantasma sm" data-l="fechar-edicao" title="Volta pra operação (Esc)">${icone('x', 13)} Fechar <span class="lt-longo">edição</span></button>
      ${htmlCopiarColar(true)}
      ${irmas > 1 ? `<label class="lt-juntas"><input type="checkbox" data-l="juntas"${juntas ? ' checked' : ''} /> Valer pras ${irmas} partes “${esc(parte.nome.replace(/[\s.#-]*\d+$/, '') || parte.nome)}”</label>` : ''}
      ${item ? `
        <button class="btn fantasma sm icone-so" data-l="empurrar" data-v="-1" title="Uma batida antes">${icone('chevron-left', 14)}</button>
        <button class="btn fantasma sm icone-so" data-l="empurrar" data-v="1" title="Uma batida depois">${icone('chevron-right', 14)}</button>
        <button class="btn perigo sm" data-l="apagar" title="Apagar (Delete)${toque ? '' : ': continua o patch de antes'}">${icone('trash', 13)} <span class="lt-longo">Apagar</span></button>`
      : temAlgo ? `<button class="btn perigo sm" data-l="limpar-pedaleira" title="Tira as trocas e os toques dessa parte (a luz e o telão ficam)">${icone('trash', 13)} <span class="lt-longo">Limpar</span></button>` : ''}
    </div>
    ${toque ? `<div class="row quebra lt-toque-linha">${P.htmlToque(toque, preset)}<span class="lt-sep"></span>
        ${duracoes.map(([d, nome]) => `<button class="chip-btn${Math.abs(d - toque.dur) < 0.01 ? ' active' : ''}" data-l="dur" data-v="${d}">${nome}</button>`).join('')}${htmlTamanho(m, mapa, 'toques', toque)}</div>`
    : `<div class="chips lt-cenas">${P.htmlPresets(atual)}</div>`}
    <div class="row quebra">
      ${toque ? '' : `<button class="btn fantasma sm" data-l="patch-aqui" title="Começa outro patch na batida do cursor">${icone('plus', 13)} Trocar no cursor</button>`}
      ${preset ? `<button class="btn secundario sm" data-l="testar-preset" data-v="${esc(preset.id)}" title="Manda esse patch pra pedaleira agora">Testar ${esc(preset.nome)}</button>` : ''}
      <label class="lt-juntas" title="Com a prévia tocando, as trocas e os toques também vão pra pedaleira"><input type="checkbox" data-l="ouvir-pedaleira"${estado.vivo?.pedaleira?.ouvir ? ' checked' : ''} /> Mandar na prévia</label>
      <span class="dica lt-ped-situacao">${esc(P.situacao(estado.vivo?.pedaleira).texto)}</span>
    </div>`;
}

// ---------- A luz do acento: flash e strobo com a cor ou a cena de cada um ----------
/** Cor que aparece no bloco do acento (null = a padrão, dos Ajustes). */
function corDoAcento(a) {
  if (a.tipo === 'blackout') return null;
  if (a.cor) return a.cor;
  const c = a.cena && cenaPorId(a.cena);
  return c ? corDaCena(c) : null;
}
function htmlLuzDoAcento(itens) {
  const comLuz = itens.filter(a => a.tipo !== 'blackout');
  if (!comLuz.length) return '<p class="dica">Blackout apaga tudo: não tem cor. Flash e strobo podem ter a cor ou a cena deles.</p>';
  const so = valores => (new Set(valores).size === 1 ? valores[0] : null);
  const cor = so(comLuz.map(a => a.cor || ''));
  const cena = so(comLuz.map(a => a.cena || ''));
  const corFlash = estado.dados.ajustes?.corFlash || '#e8e3d1';
  const paleta = [...CORES_LUZ.filter(c => c.hex !== '#000000'), ...CORES_PALCO, ...(estado.dados.cores || [])];
  const tipos = new Set(comLuz.map(a => a.tipo));
  return `<div class="lt-luz-acento">
    <div class="row quebra"><span class="lt-campo" title="${tipos.has('flash') ? 'Flash: acende nisso e se desfaz na luz que está no ar. ' : ''}${tipos.has('strobo') ? 'Strobo: pisca entre isso e o escuro. ' : ''}Copiar e colar leva junto.">Cor do efeito</span>
      <button class="chip-btn${cor === '' && cena === '' ? ' active' : ''}" data-l="acento-luz" data-v="" title="A cor do flash dos Ajustes"><span class="bolinha" style="background:${corFlash}"></span>Padrão</button>
      <span class="lt-swatches">${paleta.map(c => `<button class="swatch${cor === c.hex ? ' active' : ''}" style="background:${c.hex}" title="${esc(c.nome)}" aria-label="${esc(c.nome)}" data-l="acento-luz" data-v="cor:${c.hex}"></button>`).join('')}</span>
      <label class="lt-cor" title="Qualquer cor"><input type="color" data-l="acento-cor-livre" value="${cor || corFlash}" aria-label="Outra cor" /><span>Outra</span></label>
    </div>
    <div class="row"><span class="lt-campo">Ou uma cena</span>
      <div class="chips lt-cenas lt-cenas-fila">${estado.dados.cenas.map(c => `<button class="chip-btn${cena === c.id ? ' active' : ''}" data-l="acento-luz" data-v="cena:${esc(c.id)}" title="${tipos.has('strobo') ? 'O strobo pisca essa cena' : 'O flash acende nessa cena e se desfaz'}"><span class="bolinha" style="background:${corDaCena(c)}"></span>${esc(c.nome)}</button>`).join('') || '<span class="dica">Nenhuma cena ainda.</span>'}</div>
    </div>
  </div>`;
}
/** v: '' (padrão) | 'cor:#rrggbb' | 'cena:<id>'. Vale pro acento selecionado ou pros marcados (blackout fica de fora). */
function aplicarLuzAcento(v) {
  const campos = { cor: undefined, cena: undefined };
  if (v.startsWith('cor:') && /^#[0-9a-f]{6}$/i.test(v.slice(4))) campos.cor = v.slice(4).toLowerCase();
  else if (v.startsWith('cena:')) campos.cena = v.slice(5);
  const item = itemSel();
  const alvos = (marcados?.lista === 'acentos' && itensMarcados()) || (sel?.tipo === 'acentos' && item ? [item] : []);
  if (!alvos.some(a => a.tipo !== 'blackout')) return;
  editar(m => { for (const x of alvos) { const y = m.acentos.find(a => a.id === x.id); if (y && y.tipo !== 'blackout') mudar(m, 'acentos', y, campos, juntas); } });
}

/** Copiar / Colar no alto do painel. Com nada copiado, só o Copiar. */
function htmlCopiarColar(podeCopiar) {
  return `${podeCopiar ? `<button class="btn fantasma sm" data-l="copiar" title="Copiar (⌘C). Com uma parte escolhida: a luz e os acentos dela. ⌘-clique ou Shift-clique pega vários. Depois clica noutro lugar e aperta ⌘V">${icone('copy', 13)} <span class="lt-longo">Copiar</span></button>` : ''}
    ${copiado ? `<button class="btn secundario sm" data-l="colar" title="Colar no cursor (⌘V): ${esc(copiado.texto)}">${icone('clipboard', 13)} <span class="lt-longo">Colar</span></button>` : ''}`;
}

/** O painel com vários selecionados: copiar, recortar, apagar e mudar todos juntos. */
// ---------- A frase da letra: tamanho e posição no telão ----------
const LUGARES = [[0.2, 0.18, '↖'], [0.5, 0.18, '↑'], [0.8, 0.18, '↗'], [0.2, 0.5, '←'], [0.5, 0.5, '•'], [0.8, 0.5, '→'], [0.2, 0.82, '↙'], [0.5, 0.82, '↓'], [0.8, 0.82, '↘']];
const NOMES_LUGAR = ['em cima à esquerda', 'em cima', 'em cima à direita', 'à esquerda', 'no meio', 'à direita', 'embaixo à esquerda', 'embaixo', 'embaixo à direita'];
function inspetorLinha(m, mapa) {
  const l = T.linhasDaLetra(m, mapa).find(x => x.i === linhaSel);
  if (!l) return false;
  const q = T.quadroDaLinha(m, l.i);
  const tipo = T.tipografiaDaLinha(m, l.i);
  const iguais = T.frasesIguais(m, l.i);
  const fontes = campo => `<select class="campo sm" data-l="frase-fonte" data-campo="${campo}" aria-label="${campo === 'fonte' ? 'Fonte da frase' : campo === 'italica' ? 'Fonte do destaque 1 (*)' : 'Fonte do destaque 2 (**)'}">${globalThis.MI_LETRA.FONTES.map(f => `<option value="${f.id}"${tipo.tp[campo] === f.id ? ' selected' : ''} style="${globalThis.MI_LETRA.fonteCss(f.id)}">${esc(f.nome)}${tipo.musica[campo] === f.id ? ' · da música' : ''}</option>`).join('')}</select>`;
  const pct = v => Math.round(v * 100);
  $('#lt-inspetor').innerHTML = `
    <div class="row quebra">
      <strong class="lt-titulo">Frase “${esc(l.texto)}”</strong>
      <span class="dica">compasso ${textoCompasso(mapa, l.qn)} · ${formatarTempo(mapa.segDe(l.qn))}<span class="lt-longo"> · clique duplo na frase edita o texto</span></span>
      <span class="cresce"></span>
      ${iguais.length > 1 ? `<label class="lt-juntas"><input type="checkbox" data-l="frases-iguais"${frasesJuntas ? ' checked' : ''} /> Valer pras ${iguais.length} frases iguais</label>` : ''}
      <button class="btn fantasma sm" data-l="fechar-edicao" title="Volta pra operação (Esc)">${icone('x', 13)} Fechar</button>
      ${htmlCopiarColar(true)}
      <button class="btn perigo sm" data-l="apagar-frase" title="Tira essa frase da letra (Delete) · ⌘Z volta">${icone('trash', 13)} <span class="lt-longo">Apagar</span></button>
    </div>
    <div class="lt-quadro-frase">
      <div class="lt-qf-col">
        <label class="lt-campo">Tamanho <input type="range" min="40" max="250" step="5" value="${pct(q.tam)}" data-l="frase-tam" aria-label="Tamanho da frase" /> <span class="lt-qf-valor" id="qf-tam">${pct(q.tam)}%</span></label>
        <label class="lt-campo">Lado <input type="range" min="0" max="100" step="1" value="${pct(q.x)}" data-l="frase-x" aria-label="Posição na horizontal" /> <span class="lt-qf-valor" id="qf-x">${pct(q.x)}</span></label>
        <label class="lt-campo">Altura <input type="range" min="0" max="100" step="1" value="${pct(q.y)}" data-l="frase-y" aria-label="Posição na vertical (0 = em cima)" /> <span class="lt-qf-valor" id="qf-y">${pct(q.y)}</span></label>
      </div>
      <div class="lt-qf-lugar" role="group" aria-label="Lugar da frase na tela">
        ${LUGARES.map(([x, y, s], k) => `<button class="${Math.abs(q.x - x) < 0.02 && Math.abs(q.y - y) < 0.02 ? 'active' : ''}" data-l="frase-lugar" data-v="${x},${y}" title="${NOMES_LUGAR[k]}" aria-label="${NOMES_LUGAR[k]}">${s}</button>`).join('')}
      </div>
      <div class="lt-qf-fontes">
        <label class="lt-campo"><span>Fonte</span>${fontes('fonte')}</label>
        <label class="lt-campo" title="As palavras entre *asteriscos*"><span>Destaque *</span>${fontes('italica')}</label>
        <label class="lt-campo" title="As palavras entre **dois asteriscos**"><span>Destaque **</span>${fontes('gotica')}</label>
      </div>
      <div class="lt-qf-caixa" role="group" aria-label="Maiúsculas e minúsculas da frase">${globalThis.MI_LETRA.CAIXAS.map(c => `<button class="chip-btn${tipo.tp.caixa === c.id ? ' active' : ''}" data-l="frase-caixa" data-v="${c.id}">${esc(c.nome)}</button>`).join('')}</div>
    </div>
    <div class="row lt-qf-acoes">
      <button class="btn fantasma sm" data-l="frase-normal" title="Tamanho e lugar de sempre (no meio)">Voltar ao normal</button>
      <button class="btn fantasma sm" data-l="frase-todas" title="Passa esse tamanho e esse lugar pra todas as frases da música">Usar em todas as frases</button>
      ${tipo.propria ? `<button class="btn fantasma sm" data-l="frase-fonte-musica" title="Volta pra fonte e a caixa que a música usa (aba Letras)">Usar a fonte da música</button>` : ''}
      <span class="dica" title="Perto da borda a frase encosta na margem, sem sair da tela; o respiro da cena vai junto.">Fonte e caixa valem só pra essa frase${iguais.length > 1 ? ' (ou pras iguais, se marcado)' : ''} e vão junto no ⌘C.</span>
    </div>`;
  return true;
}
/** Fonte ou caixa da frase escolhida (e das iguais, se marcado); campo null volta à da música. */
async function mudarTipoDaFrase(campo, valor) {
  const m = musica();
  if (linhaSel === null || !lembrarLetra()) return;
  const linhas = frasesJuntas ? T.frasesIguais(m, linhaSel) : [linhaSel];
  try { await T.mudarTipografiaDasLinhas(m, linhas, campo, valor); }
  catch (err) { desfazer.pop(); toast(`A letra não salvou: ${err.message}`, true); }
  desenhar();
}
let fraseTimer = null, fraseLembrada = false;
/** Grava o tamanho/lugar da frase escolhida (e das iguais, se marcado). */
function mudarFrase(campos, { todas = false, depois = desenhar } = {}) {
  const m = musica();
  if (linhaSel === null) return;
  if (!fraseLembrada) { lembrarLetra(); fraseLembrada = true; }
  const linhas = todas ? T.linhasDaLetra(m, mapaAtual()).map(l => l.i) : frasesJuntas ? T.frasesIguais(m, linhaSel) : [linhaSel];
  return T.mudarQuadroDasLinhas(m, linhas, campos)
    .then(() => depois?.())
    .catch(err => toast(`A letra não salvou: ${err.message}`, true));
}
function fraseDoSlider(el, final) {
  const campo = { 'frase-tam': 'tam', 'frase-x': 'x', 'frase-y': 'y' }[el.dataset.l];
  if (!campo) return false;
  const v = Number(el.value) / 100;
  const rotulo = $(`#qf-${campo}`);
  if (rotulo) rotulo.textContent = campo === 'tam' ? `${el.value}%` : el.value;
  clearTimeout(fraseTimer);
  // Arrastando: grava de tempos em tempos sem redesenhar (o controle continua na mão); soltou, redesenha
  if (final) { mudarFrase({ [campo]: v }).then(() => { fraseLembrada = false; }); }
  else fraseTimer = setTimeout(() => mudarFrase({ [campo]: v }, { depois: null }), 200);
  return true;
}

function inspetorVarios(m, mapa, itens) {
  const { lista } = marcados;
  const partes = [...new Set(itens.map(x => mapa.parteEm(x.qn).nome))];
  const p0 = mapa.parteEm(itens[0].qn);
  const irmas = iguais(mapa, p0).length;
  const tipos = new Set(itens.map(x => x.tipo));
  const cenas = new Set(itens.map(x => x.cena));
  $('#lt-inspetor').innerHTML = `
    <div class="row quebra">
      <strong class="lt-titulo">${contar(itens.length, lista)} selecionad${lista === 'cues' || lista === 'patches' ? 'as' : 'os'}</strong>
      <span class="dica">${esc(partes.slice(0, 3).join(', '))}${partes.length > 3 ? '…' : ''} · compassos ${textoCompasso(mapa, itens[0].qn)} a ${textoCompasso(mapa, itens.at(-1).qn)}</span>
      <span class="cresce"></span>
      <button class="btn fantasma sm" data-l="desmarcar" title="Volta a um só (Esc)">${icone('x', 13)} Desmarcar</button>
      ${irmas > 1 ? `<label class="lt-juntas"><input type="checkbox" data-l="juntas"${juntas ? ' checked' : ''} /> Valer pras ${irmas} partes “${esc(p0.nome.replace(/[\s.#-]*\d+$/, '') || p0.nome)}”</label>` : ''}
      <button class="btn secundario sm" data-l="copiar" title="Copiar (⌘C): depois clica noutro lugar e aperta ⌘V">${icone('copy', 13)} Copiar</button>
      <button class="btn fantasma sm" data-l="recortar" title="Recortar (⌘X): copia e tira daqui, pra colar noutro lugar">Recortar</button>
      ${copiado ? `<button class="btn fantasma sm" data-l="colar" title="Colar no cursor (⌘V): ${esc(copiado.texto)}">${icone('clipboard', 13)} Colar</button>` : ''}
      <button class="btn perigo sm" data-l="apagar" title="Apagar todos (Delete)">${icone('trash', 13)} <span class="lt-longo">Apagar</span></button>
    </div>
    ${lista === 'acentos' ? `<div class="chips">${Object.entries(ACENTOS).map(([k, a]) => `<button class="chip-btn${tipos.size === 1 && tipos.has(k) ? ' active' : ''}" data-l="tipo" data-v="${k}">Todos ${a.nome}</button>`).join('')}</div>${htmlLuzDoAcento(itens)}`
    : lista === 'toques' ? '' : lista === 'patches' ? `<div class="chips lt-cenas">${P.htmlPresets(new Set(itens.map(x => x.preset)).size === 1 ? itens[0].preset : null)}</div>`
    : `<div class="chips lt-cenas">${estado.dados.cenas.map(c => `<button class="chip-btn${cenas.size === 1 && cenas.has(c.id) ? ' active' : ''}" data-l="cena" data-v="${esc(c.id)}"><span class="bolinha" style="background:${corDaCena(c)}"></span>${esc(c.nome)}</button>`).join('')}</div>`}
    <p class="dica">⌘-clique soma ou tira · Shift-clique pega o intervalo · arraste no vazio da faixa pra laçar${solto(lista) ? ' · arraste um deles pra mover todos' : ''}</p>`;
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
  if (soltandoEm === null) $('#lt-pos').textContent = `${formatarTempo(mapa.segDe(cursor))} · ${tocando ? `${c.n}.${c.tempo}` : textoCompasso(mapa, cursor)} · ${c.num}/${c.den} · ${Math.round(mapa.bpmEm(cursor) * 10) / 10} BPM · ${mapa.parteEm(cursor).nome}`;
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
  qn = Math.max(0, qn);
  if (e.shiftKey || grade.tam === 0) return arred(qn); // Shift ou grade Livre: sem ímã
  const ate = n => n / px();
  const perto = (lista, n) => lista.filter(q => Math.abs(q - qn) <= ate(n)).sort((a, b) => Math.abs(a - qn) - Math.abs(b - qn))[0];
  const b = mapa.barraEm(qn);
  // Grade fina e de perto: o começo da parte e do compasso não roubam a semicolcheia do lado
  const folga = graoEm(b, passo) * px() >= 14;
  return (folga ? perto(mapa.partes.map(p => p.qn), 6) ?? perto([b.qn, b.fim].filter(q => q < mapa.qn - 0.1), 4) : null) ?? naGrade(qn, passo);
}

/** O tamanho da grade (em qn) dentro do compasso b. passo: o de antes, quando a grade segue a batida. */
function graoEm(b, passo = 1) {
  if (grade.tam === 'compasso') return b.fim - b.qn;
  if (grade.tam === null) return 4 / b.den * passo;
  return grade.tam || 4 / b.den;
}
/** A posição da grade mais perto (ela recomeça em cada compasso, como no Reaper). */
function naGrade(qn, passo = 1) {
  const mapa = mapaAtual();
  if (grade.tam === 0) return arred(Math.max(0, qn));
  const b = mapa.barraEm(Math.max(0, qn));
  const g = graoEm(b, passo);
  return arred(Math.max(0, Math.min(b.fim, b.qn + Math.round((qn - b.qn) / g) * g)));
}
function trocarGrade(id) {
  grade = GRADES.find(g => g.id === id) || GRADES[0];
  localStorage.setItem('mi-linha-grade', grade.id);
  const s = raiz.querySelector('[data-l="grade"]');
  if (s) s.value = grade.id;
  desenhar();
  toast(`Grade: ${grade.nome}${grade.tam === null || grade.tam === 'compasso' || grade.tam === 0 ? '' : ` (${grade.dica.toLowerCase()})`}`);
}
/** Linhas da grade nas faixas, compasso por compasso (cada um começa a grade de novo). */
function desenharGrade(mapa, p) {
  const el = $('.lt-grade');
  if (!el) return;
  let html = '';
  for (const b of mapa.barras) {
    const g = graoEm(b) * p;
    const largura = (Math.min(b.fim, mapa.qn) - b.qn) * p;
    if (largura <= 0) continue;
    // De longe a grade fina vira borrão: mostra um múltiplo dela que caiba (≥ 6 px) e feche o compasso
    // (tercina de colcheia de longe vira a batida). O ímã continua na figura escolhida
    const tam = graoEm(b) , n = (b.fim - b.qn) / tam;
    const k = grade.tam === 0 ? 0 : [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64].find(k => g * k >= 6 && Math.abs(n / k - Math.round(n / k)) < 0.01);
    const passo = k ? g * k : 0;
    const batida = 4 / b.den * p; // grade mais fina que a batida: a batida fica um pouco mais forte
    const marca = passo && passo < batida - 0.5 ? `;--b:${batida.toFixed(2)}px` : '';
    html += `<i${marca ? ' class="com-batida"' : ''} style="left:${(b.qn * p).toFixed(1)}px;width:${largura.toFixed(1)}px${passo && passo < largura - 0.5 ? `;--g:${passo.toFixed(2)}px${marca}` : ';background:none'}"></i>`;
  }
  el.innerHTML = html;
}

/** Arrasta uma cue ou um acento; sem sair do lugar, é só um clique. */
function arrastar(e, lista, item, el) {
  // Pegou um dos marcados: andam todos juntos
  const grupo = solto(lista) && marcado(lista, item) ? itensMarcados() : null;
  const ancora = sel; // pro Shift-clique, o que estava selecionado antes
  if (!grupo) sel = { tipo: lista, id: item.id };
  const outros = (grupo || []).filter(x => x !== item).map(x => ({ x, el: raiz.querySelector(`[data-${lista === 'toques' ? 'toque' : 'acento'}="${CSS.escape(x.id)}"]`) })).filter(o => o.el);
  const de = e.clientX;
  const partida = item.qn;
  let destino = null;
  el.setPointerCapture(e.pointerId);
  const mexer = ev => {
    if (destino === null && Math.abs(ev.clientX - de) < 4) return;
    arrastando = true;
    const mapa = mapaAtual();
    destino = Math.min(mapa.qn - 0.25, ima(Math.max(0, partida + (ev.clientX - de) / px()), ev, !solto(lista) || px() < 14 ? 1 : 0.5));
    el.style.left = `${(destino * px()).toFixed(1)}px`;
    for (const o of outros) o.el.style.left = `${(Math.max(0, o.x.qn + destino - partida) * px()).toFixed(1)}px`;
    $('#lt-pos').textContent = `compasso ${textoCompasso(mapa, destino)}${grupo ? ` · ${contar(grupo.length, lista)}` : ''}`;
  };
  const soltar = ev => {
    el.removeEventListener('pointermove', mexer);
    el.removeEventListener('pointerup', soltar);
    el.removeEventListener('pointercancel', soltar);
    arrastando = false;
    if (ev.type === 'pointerup' && destino !== null && destino !== partida) {
      if (grupo) editar(m => moverVarios(m, lista, grupo.map(x => m[lista].find(y => y.id === x.id)).filter(Boolean), arred(destino) - partida, juntas));
      else { marcados = null; editar(m => mover(m, lista, item, destino, juntas)); }
    } else if (destino === null && ev.shiftKey && ev.type === 'pointerup') {
      sel = ancora;
      marcar(lista, item, true);
    } else {
      if (destino === null) {
        marcados = null;
        sel = { tipo: lista, id: item.id };
        // Clique na emenda de dois trechos do telão: o segundo clique (mesmo que a tela tenha mudado) abre a transição
        if (lista === 'telao' && ev.type === 'pointerup' && item.qn > 0.05) abriu = { x: ev.clientX, y: ev.clientY, t: performance.now(), faixa: 'emenda', id: item.id };
      }
      desenhar();
      if (destino === null) irPara(partida);
    }
  };
  el.addEventListener('pointermove', mexer);
  el.addEventListener('pointerup', soltar);
  el.addEventListener('pointercancel', soltar);
}

/** Arrasta a ponta de um acento ou toque: o começo (o fim fica) ou o fim (o começo fica). */
function arrastarPontaDoAcento(e, lista, item, el, ponta) {
  e.preventDefault();
  e.stopPropagation();
  sel = { tipo: lista, id: item.id };
  marcados = null;
  const ini0 = item.qn, fim0 = item.qn + item.dur;
  const de = e.clientX;
  let ini = ini0, fim = fim0, mexeu = false;
  el.setPointerCapture(e.pointerId);
  const mexer = ev => {
    if (!mexeu && Math.abs(ev.clientX - de) < 3) return;
    mexeu = true;
    arrastando = true;
    const mapa = mapaAtual();
    const p = px();
    const alvo = ima((ponta === 'ini' ? ini0 : fim0) + (ev.clientX - de) / p, ev, p < 14 ? 1 : 0.5);
    if (ponta === 'ini') ini = Math.max(0, Math.min(fim0 - 0.125, alvo));
    else fim = Math.max(ini0 + 0.125, Math.min(mapa.qn, alvo));
    el.style.left = `${(ini * p).toFixed(1)}px`;
    el.style.width = `${Math.max(16, (fim - ini) * p).toFixed(1)}px`;
    const b = mapa.barraEm(ini);
    const batidas = Math.round((fim - ini) / (4 / b.den) * 100) / 100;
    $('#lt-pos').textContent = `${ponta === 'ini' ? 'Começa' : 'Acaba'} no compasso ${textoCompasso(mapa, ponta === 'ini' ? ini : fim)} · dura ${batidas} ${batidas === 1 ? 'batida' : 'batidas'}`;
  };
  const soltar = ev => {
    el.removeEventListener('pointermove', mexer);
    el.removeEventListener('pointerup', soltar);
    el.removeEventListener('pointercancel', soltar);
    arrastando = false;
    if (mexeu) { engolirClique = true; setTimeout(() => { engolirClique = false; }, 0); }
    if (ev.type === 'pointerup' && mexeu && (Math.abs(ini - ini0) > 0.001 || Math.abs(fim - fim0) > 0.001)) {
      editar(m => { const a = m[lista].find(x => x.id === item.id); if (a) esticarAcento(m, a, ini, fim, juntas, lista); });
    } else desenhar();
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
  const borda = faixa === 'letra' && e.target.closest('[data-borda]');
  if (borda) { arrastarBorda(e, borda.closest('[data-linha]'), borda.dataset.borda); return; }
  const frase = faixa === 'letra' && !lamina && e.target.closest('[data-linha]');
  if (frase && e.detail < 2) { arrastarFrase(e, frase); return; }
  const acento = e.target.closest('[data-acento], [data-toque]');
  if (acento) {
    const lista = LISTAS[faixa];
    const a = m[lista].find(x => x.id === (acento.dataset.acento || acento.dataset.toque));
    if (e.metaKey || e.ctrlKey) marcar(lista, a);
    else if (e.target.closest('[data-ac-borda]')) arrastarPontaDoAcento(e, lista, a, acento, e.target.closest('[data-ac-borda]').dataset.acBorda);
    else arrastar(e, lista, a, acento);
    return;
  }
  if (['acentos', 'luz', 'patches', 'toques'].includes(faixa) && !e.target.closest('.lt-pega')) laco(e, faixa);
  const pega = e.target.closest('.lt-pega');
  if (pega) { const bloco = pega.parentElement; const lista = LISTAS[faixa]; arrastar(e, lista, m[lista].find(q => q.id === (bloco.dataset.cue || bloco.dataset.telao || bloco.dataset.patch)), bloco); return; }
  const clip = e.target.closest('[data-telao]');
  const item = clip && m.telao.find(v => v.id === clip.dataset.telao);
  if (item && !item.vazio) arrastarClip(e, item, clip);
});

// ---------- Letra: as pontas da frase arrastam; clique duplo edita o texto ----------
function lembrarLetra() {
  const f = T.fichaDaLetra(musica());
  if (!f) return false;
  desfazer.push(JSON.stringify({ letra: f }));
  if (desfazer.length > 60) desfazer.shift();
  return true;
}
function arrastarBorda(e, bloco, borda) {
  e.preventDefault();
  e.stopImmediatePropagation();
  const m = musica();
  const mapa = mapaAtual();
  const i = Number(bloco.dataset.linha);
  const lim = T.limitesDaLinha(m, i, mapa.dur);
  if (!lim) return;
  const p = px();
  const qIni = mapa.qnDe(lim.inicio), qFim = mapa.qnDe(lim.fim);
  // O começo não passa da frase de antes nem do próprio fim; o fim, da próxima frase (que é onde ela some)
  const minQ = borda === 'ini' ? mapa.qnDe(lim.min) + 0.05 : qIni + 0.125;
  const maxQ = borda === 'ini' ? qFim - 0.125 : mapa.qnDe(lim.max);
  let destino = null;
  bloco.setPointerCapture(e.pointerId);
  const de = e.clientX;
  const mexer = ev => {
    if (destino === null && Math.abs(ev.clientX - de) < 3) return;
    arrastando = true;
    const partida = borda === 'ini' ? qIni : qFim;
    destino = Math.max(minQ, Math.min(maxQ, ima(partida + (ev.clientX - de) / p, ev)));
    const a = borda === 'ini' ? destino : qIni, b = borda === 'ini' ? qFim : destino;
    bloco.style.left = `${(a * p).toFixed(1)}px`;
    bloco.style.width = `${Math.max(2, (b - a) * p - 2).toFixed(1)}px`;
    $('#lt-pos').textContent = `${borda === 'ini' ? 'Começa' : 'Acaba'} no compasso ${textoCompasso(mapa, destino)} · ${formatarTempo(mapa.segDe(destino))} · dura ${(mapa.segDe(b) - mapa.segDe(a)).toFixed(2)} s`;
  };
  const soltar = async ev => {
    bloco.removeEventListener('pointermove', mexer);
    bloco.removeEventListener('pointerup', soltar);
    bloco.removeEventListener('pointercancel', soltar);
    arrastando = false;
    engolirClique = true;
    if (ev.type !== 'pointerup' || destino === null) { engolirClique = false; desenhar(); return; }
    lembrarLetra();
    try {
      const r = await T.mudarTempoDaLinha(m, i, borda === 'ini' ? { inicio: mapa.segDe(destino) } : { fim: mapa.segDe(destino) }, mapa.dur);
      if (!r) { desfazer.pop(); toast('Curta demais: a frase precisa durar um pouco'); }
    } catch (err) { desfazer.pop(); toast(`A letra não salvou: ${err.message}`, true); }
    desenhar();
  };
  bloco.addEventListener('pointermove', mexer);
  bloco.addEventListener('pointerup', soltar);
  bloco.addEventListener('pointercancel', soltar);
}
/** A frase arrastada pelo meio anda inteira (a duração vai junto), como os acentos. */
function arrastarFrase(e, bloco) {
  const m = musica();
  const mapa = mapaAtual();
  const i = Number(bloco.dataset.linha);
  const lim = T.limitesDaLinha(m, i, mapa.dur);
  if (!lim) return;
  const p = px();
  const qIni = mapa.qnDe(lim.inicio), qFim = mapa.qnDe(lim.fim);
  const largura = qFim - qIni;
  let destino = null;
  const de = e.clientX;
  bloco.setPointerCapture(e.pointerId);
  const mexer = ev => {
    if (destino === null && Math.abs(ev.clientX - de) < 4) return;
    arrastando = true;
    bloco.classList.add('arrastando');
    destino = Math.max(0, Math.min(mapa.qn - largura, ima(qIni + (ev.clientX - de) / p, ev)));
    bloco.style.left = `${(destino * p).toFixed(1)}px`;
    $('#lt-pos').textContent = `Frase no compasso ${textoCompasso(mapa, destino)} · ${formatarTempo(mapa.segDe(destino))}`;
  };
  const soltar = async ev => {
    bloco.removeEventListener('pointermove', mexer);
    bloco.removeEventListener('pointerup', soltar);
    bloco.removeEventListener('pointercancel', soltar);
    const mexeu = destino !== null;
    arrastando = false;
    if (!mexeu) return; // foi só um clique: escolhe a frase (no click)
    engolirClique = true;
    if (ev.type !== 'pointerup' || Math.abs(destino - qIni) < 0.001) { desenhar(); return; }
    if (!lembrarLetra()) { desenhar(); return; }
    try {
      const r = await T.moverLinha(m, i, mapa.segDe(destino), mapa.dur);
      if (!r) { desfazer.pop(); toast('Essa frase não dá pra mover'); }
      else { linhaSel = r.i; sel = null; marcados = null; }
    } catch (err) { desfazer.pop(); toast(`A letra não salvou: ${err.message}`, true); }
    desenhar();
  };
  bloco.addEventListener('pointermove', mexer);
  bloco.addEventListener('pointerup', soltar);
  bloco.addEventListener('pointercancel', soltar);
}
/** Clique duplo numa frase: um campo em cima dela. Enter grava, Esc desiste. */
function editarTextoDaLinha(i, bloco) {
  const m = musica();
  const l = T.linhasDaLetra(m, mapaAtual()).find(x => x.i === i);
  if (!l) return;
  if (l.midia) { document.dispatchEvent(new CustomEvent('abrir-letra', { detail: m.regiao })); return; }
  const cru = T.textoCruDaLinha(m, i);
  if (cru === null) return;
  const campo = document.createElement('input');
  campo.type = 'text';
  campo.className = 'lt-editar-linha';
  campo.value = cru;
  campo.setAttribute('aria-label', 'Texto da frase');
  campo.title = 'Enter grava · Esc desiste · *itálico* e **gótico** como na aba Letras';
  const r = bloco.getBoundingClientRect(), dentro = $('.lt-dentro').getBoundingClientRect();
  campo.style.left = `${r.left - dentro.left}px`;
  campo.style.top = `${r.top - dentro.top - 2}px`;
  campo.style.width = `${Math.max(220, r.width)}px`;
  $('.lt-dentro').append(campo);
  campo.focus();
  campo.select();
  let feito = false;
  const fechar = async gravar => {
    if (feito) return;
    feito = true;
    const novo = campo.value.trim();
    campo.remove();
    if (!gravar || !novo || novo === cru) { desenhar(); return; }
    lembrarLetra();
    try {
      if (!(await T.mudarTextoDaLinha(m, i, novo))) { desfazer.pop(); toast('Esse texto não vira uma frase da letra'); }
      else toast('Letra salva');
    } catch (err) { desfazer.pop(); toast(`A letra não salvou: ${err.message}`, true); }
    desenhar();
  };
  campo.addEventListener('keydown', ev => {
    ev.stopPropagation(); // as teclas do show não valem aqui
    if (ev.key === 'Enter') { ev.preventDefault(); fechar(true); }
    if (ev.key === 'Escape') { ev.preventDefault(); fechar(false); }
  });
  campo.addEventListener('blur', () => fechar(true));
}

/** Arrasta um clip do telão inteiro, com o tamanho dele. Sem sair do lugar, é um clique normal. */
let engolirClique = false;
function arrastarClip(e, item, el) {
  const de = e.clientX;
  const partida = item.qn;
  let destino = null;
  el.setPointerCapture(e.pointerId);
  const mexer = ev => {
    if (destino === null && Math.abs(ev.clientX - de) < 5) return;
    if (!arrastando) { arrastando = true; el.classList.add('movendo'); }
    const mapa = mapaAtual();
    destino = Math.min(mapa.qn - 0.25, ima(Math.max(0, partida + (ev.clientX - de) / px()), ev));
    el.style.left = `${(destino * px()).toFixed(1)}px`;
    $('#lt-pos').textContent = `Mover pro compasso ${textoCompasso(mapa, destino)} · ${mapa.parteEm(destino).nome}`;
  };
  const soltar = ev => {
    el.removeEventListener('pointermove', mexer);
    el.removeEventListener('pointerup', soltar);
    el.removeEventListener('pointercancel', soltar);
    if (destino === null) return; // foi só um clique: o click cuida
    arrastando = false;
    engolirClique = true;
    setTimeout(() => { engolirClique = false; }, 0);
    if (ev.type === 'pointerup' && Math.abs(destino - partida) > 0.01) {
      editar(m => moverBloco(m, 'telao', item, destino, juntas, vagoDe('telao')));
      sel = { tipo: 'telao', id: item.id };
      irPara(destino);
    }
    desenhar();
  };
  el.addEventListener('pointermove', mexer);
  el.addEventListener('pointerup', soltar);
  el.addEventListener('pointercancel', soltar);
}
/**
 * Laço: arrastando no vazio dos acentos ou dos toques (ou por cima das luzes e dos patches), pega tudo que o retângulo toca.
 * Sem arrastar, é um clique normal (põe acento, escolhe a luz).
 */
function laco(e, faixa) {
  const lista = LISTAS[faixa];
  const trilho = e.target.closest('[data-faixa]');
  const de = qnDoMouse(e);
  const x0 = e.clientX;
  let caixa = null;
  const mexer = ev => {
    if (!caixa && Math.abs(ev.clientX - x0) < 6) return;
    if (!caixa) {
      arrastando = true;
      caixa = document.createElement('div');
      caixa.className = 'lt-laco';
      caixa.style.top = `${trilho.offsetTop}px`;
      caixa.style.height = `${trilho.offsetHeight}px`;
      $('.lt-dentro').append(caixa);
    }
    const ate = qnDoMouse(ev);
    const [a, b] = [Math.min(de, ate), Math.max(de, ate)];
    caixa.style.left = `${(Math.max(0, a) * px()).toFixed(1)}px`;
    caixa.style.width = `${((b - Math.max(0, a)) * px()).toFixed(1)}px`;
    $('#lt-pos').textContent = `Selecionar de ${textoCompasso(mapaAtual(), Math.max(0, a))} a ${textoCompasso(mapaAtual(), Math.max(0, b))}`;
  };
  const soltar = ev => {
    window.removeEventListener('pointermove', mexer);
    window.removeEventListener('pointerup', soltar);
    window.removeEventListener('pointercancel', soltar);
    if (!caixa) return; // foi só um clique: o click cuida
    caixa.remove();
    arrastando = false;
    engolirClique = true;
    setTimeout(() => { engolirClique = false; }, 0);
    if (ev.type !== 'pointerup' || !aberta) { desenhar(); return; }
    const m = musica();
    const mapa = mapaAtual();
    const ate = qnDoMouse(ev);
    const [a, b] = [Math.min(de, ate), Math.max(de, ate)];
    const toca = solto(lista)
      ? m[lista].filter(x => x.qn < b && x.qn + Math.max(x.dur, 12 / px()) > a)
      : m[lista].filter((x, i) => !ehVago(x) && x.qn < b && Math.min(mapa.qn, m[lista][i + 1]?.qn ?? mapa.qn) > a);
    const somar = ev.metaKey || ev.ctrlKey || ev.shiftKey; // com tecla, soma ao que já estava
    const ids = new Set([...(somar && marcados?.lista === lista ? marcados.ids : []), ...toca.map(x => x.id)]);
    if (!ids.size) { desenhar(); return; }
    marcados = ids.size > 1 ? { lista, ids } : null;
    sel = { tipo: lista, id: [...ids][0] };
    desenhar();
  };
  window.addEventListener('pointermove', mexer);
  window.addEventListener('pointerup', soltar);
  window.addEventListener('pointercancel', soltar);
}

// Lâmina: nas faixas de luz, telão, patch e letra o clique corta (e não seleciona, arrasta nem laça)
const faixaDaLamina = e => (lamina && aberta ? e.target.closest('[data-faixa="luz"], [data-faixa="telao"], [data-faixa="patches"], [data-faixa="letra"]')?.dataset.faixa : null);
raiz.addEventListener('pointerdown', e => {
  const faixa = e.button === 0 && faixaDaLamina(e);
  if (!faixa) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const mapa = mapaAtual();
  const qn = Math.max(0, Math.min(mapa.qn - 0.125, ima(qnDoMouse(e), e)));
  if (faixa === 'letra') cortarFrase(e.target.closest('[data-linha]'), qn);
  else cortarEm(LISTAS[faixa], qn);
}, true);
/** Clique duplo no vazio da faixa Letra: um campo ali; Enter (ou sair dele) grava a frase nova. */
function escreverFraseNova(qn) {
  const m = musica();
  const mapa = mapaAtual();
  $('.lt-editar-linha')?.remove();
  // Vai até a próxima frase, no máximo 2 compassos
  const b = mapa.barraEm(qn);
  const proxima = T.linhasDaLetra(m, mapa).map(l => l.qn).filter(x => x > qn + 0.05).sort((a, c) => a - c)[0] ?? mapa.qn;
  const fimQ = Math.max(qn + 0.25, Math.min(proxima, qn + 2 * b.num * (4 / b.den), mapa.qn));
  const campo = document.createElement('input');
  campo.type = 'text';
  campo.className = 'lt-editar-linha nova';
  campo.placeholder = 'Escreve a frase e aperta Enter';
  campo.style.left = `${(qn * px()).toFixed(1)}px`;
  campo.style.width = `${Math.max(220, (fimQ - qn) * px()).toFixed(1)}px`;
  campo.style.top = `${$('.lt-letra').offsetTop - 1}px`;
  $('.lt-dentro').append(campo);
  campo.focus();
  let feito = false;
  const fechar = async gravar => {
    if (feito) return;
    feito = true;
    const texto = campo.value.trim();
    campo.remove();
    if (!gravar || !texto) return;
    const tinha = lembrarLetra();
    try {
      const r = await T.escreverLinha(m, texto, mapa.segDe(qn), mapa.segDe(fimQ) - mapa.segDe(qn), mapa.dur);
      if (r.erro) { if (tinha) desfazer.pop(); toast(r.erro); return; }
      if (!tinha && r.nova) desfazer.push(JSON.stringify({ letra: r.nova })); // ⌘Z deixa a letra nova vazia
      sel = null;
      marcados = null;
      linhaSel = r.i;
      toast(`Frase “${texto.replace(/\*/g, '')}” no compasso ${textoCompasso(mapa, qn)}${r.nova ? ' · letra nova criada pra essa música' : ''}`);
      desenhar();
    } catch (err) {
      if (tinha) desfazer.pop();
      toast(`A letra não salvou: ${err.message}`, true);
    }
  };
  campo.addEventListener('keydown', ev => {
    ev.stopPropagation();
    if (ev.key === 'Enter') { ev.preventDefault(); fechar(true); }
    else if (ev.key === 'Escape') { ev.preventDefault(); fechar(false); }
  });
  campo.addEventListener('blur', () => fechar(true));
  campo.addEventListener('pointerdown', ev => ev.stopPropagation());
}
/** Delete na frase escolhida: tira a frase da letra (⌘Z volta). */
async function apagarFrase() {
  if (linhaSel === null) return;
  if (!lembrarLetra()) return;
  try {
    const texto = await T.apagarLinha(musica(), linhaSel);
    if (texto === null) { desfazer.pop(); return; }
    linhaSel = null;
    toast(`Frase “${texto}” apagada (⌘Z volta)`);
    desenhar();
  } catch (err) {
    desfazer.pop();
    toast(`A letra não salvou: ${err.message}`, true);
  }
}
/** A lâmina numa frase da letra: corta em duas, entre as palavras cantadas antes e depois do corte. */
async function cortarFrase(botao, qn) {
  if (!botao) { toast('Clica em cima de uma frase pra cortar'); return; }
  const m = musica();
  const mapa = mapaAtual();
  if (!lembrarLetra()) return;
  try {
    const r = await T.cortarLinha(m, Number(botao.dataset.linha), mapa.segDe(qn), mapa.dur);
    if (r.erro) { desfazer.pop(); toast(r.erro); return; }
    linhaSel = null;
    toast(r.repetiu
      ? `Frase cortada no compasso ${textoCompasso(mapa, qn)}: “${r.a}” ficou nos dois pedaços (clique duplo edita)`
      : `Frase cortada no compasso ${textoCompasso(mapa, qn)}: “${r.a}” | “${r.b}”`);
    desenhar();
  } catch (err) {
    desfazer.pop();
    toast(`A letra não salvou: ${err.message}`, true);
  }
}
raiz.addEventListener('click', e => { if (faixaDaLamina(e)) e.stopImmediatePropagation(); }, true);
raiz.addEventListener('dblclick', e => { if (faixaDaLamina(e)) e.stopImmediatePropagation(); }, true);
// A linha de corte acompanha o mouse (com o mesmo ímã do clique)
raiz.addEventListener('pointermove', e => {
  const linha = $('.lt-corte');
  if (!linha) return;
  const faixa = !arrastando && faixaDaLamina(e);
  if (!faixa) { linha.hidden = true; return; }
  const trilho = e.target.closest('[data-faixa]');
  const mapa = mapaAtual();
  const qn = Math.max(0, Math.min(mapa.qn - 0.125, ima(qnDoMouse(e), e)));
  linha.hidden = false;
  linha.style.left = `${(qn * px()).toFixed(1)}px`;
  linha.style.top = `${trilho.offsetTop}px`;
  linha.style.height = `${trilho.offsetHeight}px`;
  $('#lt-pos').textContent = `Cortar ${{ luz: 'a luz', letra: 'a frase', telao: 'o telão', patches: 'o patch' }[faixa]} no compasso ${textoCompasso(mapa, qn)}`;
});
raiz.addEventListener('pointerleave', () => { const linha = $('.lt-corte'); if (linha) linha.hidden = true; });

// O click que vem depois de um arrasto não seleciona nem abre nada
raiz.addEventListener('click', e => { if (engolirClique) { engolirClique = false; e.stopImmediatePropagation(); } }, true);

// Abrir a edição empurra a linha do tempo pra cima: o segundo clique de um clique duplo cairia noutra
// coisa (até num botão de cena). Ele vale pro lugar do primeiro.
const naMao = () => document.body.classList.contains('na-mao');
let abriu = null; // { x, y, t, faixa, qn, cru }
for (const tipo of ['pointerdown', 'click']) {
  document.addEventListener(tipo, e => {
    if (!abriu || performance.now() - abriu.t > 500 || Math.hypot(e.clientX - abriu.x, e.clientY - abriu.y) > 8) return;
    if (abriu.faixa === 'emenda' && tipo === 'click' && !abriu.tocou) return; // o click do primeiro toque
    if (tipo === 'pointerdown') abriu.tocou = true;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (tipo === 'pointerdown') return;
    const { faixa, qn, cru } = abriu;
    const abriu0 = abriu;
    abriu = null;
    if (faixa === 'luz') duploNaLuz(cru, qn);
    else if (faixa === 'telao') duploNoTelao(cru, qn);
    else if (faixa === 'patches') trocarPatchEm(qn);
    else if (faixa === 'emenda') { const v = aberta && musica().telao.find(x => x.id === abriu0.id); if (v) abrirTelao(v, v.qn, { entrada: true }); }
  }, true);
}

raiz.addEventListener('click', e => {
  if (!aberta) return;
  const b = e.target.closest('[data-l]');
  if (b) { botao(b); return; }
  const faixa = e.target.closest('[data-faixa]')?.dataset.faixa;
  if (!faixa || e.target.closest('[data-acento], [data-toque], .lt-pega')) return;
  if (estado.vivo?.gravando) { toast('Gravando: desliga o Gravar pra editar'); return; }
  const mapa = mapaAtual();
  const qn = Math.max(0, Math.min(mapa.qn - 0.25, qnDoMouse(e)));
  // ⌘-clique numa luz soma ou tira ela da seleção; Shift-clique pega o intervalo
  if ((faixa === 'luz' || faixa === 'patches') && (e.metaKey || e.ctrlKey || e.shiftKey)) {
    const bloco = e.target.closest('[data-cue], [data-patch]');
    const lista = LISTAS[faixa];
    const cue = bloco && musica()[lista].find(q => q.id === (bloco.dataset.cue || bloco.dataset.patch));
    if (cue && !ehVago(cue)) { marcar(lista, cue, e.shiftKey && !(e.metaKey || e.ctrlKey)); return; }
  }
  if ((faixa === 'partes' || LISTAS[faixa])) marcados = null;
  if (!sel && !naMao() && (faixa === 'partes' || LISTAS[faixa])) abriu = { x: e.clientX, y: e.clientY, t: performance.now(), faixa, qn: ima(qn, e), cru: qn };
  if (faixa === 'regua') { if (sel) sel = { tipo: 'parte', i: mapa.parteEm(qn).i, ...(naPedaleira() ? { lista: 'patches' } : {}) }; irPara(ima(qn, e)); desenhar(); return; }
  if (faixa === 'partes') {
    const p = mapa.partes[Number(e.target.closest('[data-parte]')?.dataset.parte)] || mapa.parteEm(qn);
    sel = { tipo: 'parte', i: p.i };
    irPara(p.qn);
    desenhar();
    return;
  }
  if (faixa === 'letra') {
    const bloco = e.target.closest('[data-linha]');
    if (!bloco) {
      // No vazio: um clique põe o cursor ali; o segundo abre um campo pra escrever a frase nova
      const onde = ima(qn, e);
      if (e.detail === 2) { escreverFraseNova(onde); return; }
      if (linhaSel !== null) { linhaSel = null; desenhar(); }
      irPara(onde);
      return;
    }
    if (e.target.closest('[data-borda]')) return;
    const i = Number(bloco.dataset.linha);
    if (e.detail === 2) { editarTextoDaLinha(i, bloco); return; }
    const l = T.linhasDaLetra(musica(), mapa).find(x => x.i === i);
    if (!l) return;
    sel = null;
    marcados = null;
    linhaSel = i;
    previaAoClicar = true; // a prévia do telão mostra a frase (no meio dela, já acesa)
    irPara(l.qn + Math.min(2, (l.fim - l.qn) / 2));
    desenhar();
    return;
  }
  if (faixa === 'patches' && e.detail === 2) { trocarPatchEm(ima(qn, e)); return; }
  if (faixa === 'luz' || faixa === 'telao' || faixa === 'patches') {
    // Segundo clique (o evento dblclick se perde, porque o primeiro já redesenhou a faixa)
    if (e.detail === 2) { if (faixa === 'luz') duploNaLuz(qn, ima(qn, e)); else duploNoTelao(qn, ima(qn, e)); return; }
    const lista = LISTAS[faixa];
    const bloco = e.target.closest('[data-cue], [data-telao], [data-patch]');
    // O bloco clicado é ele mesmo, comece onde começar: luz e telão se escolhem separados
    // (a parte inteira, com a luz e o telão juntos, se escolhe na faixa Parte)
    const cue = bloco && musica()[lista].find(q => q.id === (bloco.dataset.cue || bloco.dataset.telao || bloco.dataset.patch));
    const p = mapa.parteEm(qn);
    sel = cue ? { tipo: lista, id: cue.id } : { tipo: 'parte', i: p.i, lista };
    irPara(ima(qn, e));
    desenhar();
    return;
  }
  if (faixa === 'acentos' || faixa === 'toques') {
    // Fora da edição, o primeiro clique só abre ela: um esbarrão no show não põe acento
    if (!sel) { sel = { tipo: 'parte', i: mapa.parteEm(qn).i, ...(faixa === 'toques' ? { lista: 'toques' } : {}) }; desenhar(); return; }
    const onde = Math.min(mapa.qn - 0.25, ima(qn, e, px() > 14 ? 0.5 : 1));
    const dur = 4 / mapa.barraEm(onde).den;
    if (faixa === 'toques') editar(m => { const id = porToque(m, onde, P.toqueNovo(pincelToque), dur, juntas); if (id) sel = { tipo: 'toques', id }; });
    else editar(m => { const id = porAcento(m, onde, pincel, dur, juntas); if (id) sel = { tipo: 'acentos', id }; });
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
    caixaCena.querySelector('#mc-titulo').textContent = 'Nova cena';
    return n > 1 ? `Nova cena “${copia.nome}”: vale nos ${n} trechos iguais a ${mapaAtual().parteEm(item.qn).nome}` : `Nova cena “${copia.nome}” nesse trecho. A de antes continua nos outros`;
  }
});

/** Clique duplo na faixa da luz: numa cena, abre ela pra editar; no vazio, cria uma cena nova ali. */
function duploNaLuz(qn, onde = qn) {
  const m = musica();
  const cue = [...m.cues].reverse().find(q => q.qn <= qn + 0.05);
  if (cue && cue.cena !== null && cenaPorId(cue.cena)) { abrirCena(cue, qn); return; }
  if (cue && cue.cena !== null) { trocarEm(onde); return; } // a cena foi apagada: troca por outra
  criarCenaNoVazio(qn);
}

/** Uma cena nova (uma camada, como o Nova cena da aba Cenas) só naquele espaço vazio, já aberta pra editar. */
function criarCenaNoVazio(qn) {
  const lista = estado.dados.cenas;
  let n = lista.length + 1;
  while (lista.some(c => c.nome === `Cena ${n}`)) n++;
  const cena = { id: novoId(), nome: `Cena ${n}`, fade: 1, camadas: [camadaPadrao()] };
  lista.push(cena); // antes da cue: ela nunca aponta pra uma cena que não existe
  let id = null;
  editar(m => { id = porNoVazio(m, 'cues', qn, { cena: cena.id }); });
  const cue = id && musica().cues.find(q => q.id === id);
  if (!cue) { lista.splice(lista.indexOf(cena), 1); return; }
  salvar('cenas', 120);
  emitir('mudou-cenas');
  desenhar();
  abrirCena(cue, qn);
  caixaCena.querySelector('#mc-titulo').textContent = 'Nova cena';
  caixaCena.querySelector('[data-c="nome"]')?.select();
  toast(`${cena.nome} criada nesse espaço`);
}

function abrirCena(cue, qn) {
  fecharTelao();
  const mapa = mapaAtual();
  cueDoModal = cue.id;
  sel = { tipo: 'cues', id: cue.id };
  previaAoClicar = true; // a luz desse ponto vai pro palco, pra ver cada ajuste
  irPara(Math.max(cue.qn, Math.min(qn, mapa.qn - 0.01)));
  desenhar();
  caixaCena.querySelector('#mc-onde').textContent = `Luz · ${mapa.parteEm(cue.qn).nome} · compasso ${textoCompasso(mapa, cue.qn)}`;
  caixaCena.querySelector('#mc-titulo').textContent = 'Editar a cena';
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
  if (!cenaAberta() && !telaoAberto()) return;
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); fecharCena(); fecharTelao(); return; }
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

// ---------- Editar um trecho do telão (clique duplo num bloco do telão) ----------
// Como o da cena, mas do lado esquerdo: a prévia do telão fica à vista. Por padrão a mudança vale só
// pra esse pedaço; marcando, vale também pras partes iguais.
const caixaTelao = document.createElement('div');
caixaTelao.className = 'modal-backdrop modal-cena modal-telao';
caixaTelao.innerHTML = `
  <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="mt-titulo">
    <div class="modal-head">
      <div class="mc-cabeca"><span class="rotulo" id="mt-onde"></span><strong id="mt-titulo">Editar o telão</strong></div>
      <button class="btn fantasma sm icone-so" data-mt="fechar" title="Fechar (Esc)" aria-label="Fechar">${icone('x', 14)}</button>
    </div>
    <div class="modal-corpo" id="mt-corpo"></div>
    <div class="modal-rodape"><span class="dica cresce">A prévia do telão mostra cada mudança.</span><button class="btn primario sm" data-mt="fechar">Pronto</button></div>
  </div>`;
document.body.append(caixaTelao);
let telaoDoModal = null;   // id do trecho
let juntasTelao = false;   // no modal: só esse pedaço, a não ser que marque
let reguaTelao = false;
let soEntrada = false;      // aberto pela emenda: só a transição (com um botão pro trecho todo)
const telaoAberto = () => caixaTelao.classList.contains('active');
const itemDoModal = () => (aberta && telaoDoModal ? musica().telao.find(v => v.id === telaoDoModal) || null : null);

/** Clique duplo na faixa do telão: num trecho, abre ele pra editar; no vazio, começa um visual ali e abre. */
function duploNoTelao(qn, onde = qn) {
  const m = musica();
  // Na emenda entre dois trechos (uns pixels pra cada lado): a transição de entrada do que começa ali
  const emenda = m.telao.find(x => x.qn > 0.05 && Math.abs(x.qn - qn) * px() <= 8);
  if (emenda) { abrirTelao(emenda, emenda.qn, { entrada: true }); return; }
  const v = [...m.telao].reverse().find(x => x.qn <= qn + 0.05);
  if (v && !v.vazio) { abrirTelao(v, qn); return; }
  // No vazio: um visual novo (a próxima cena, com as cores da música) só naquele espaço
  const visual = T.proximaCena(T.visualEm(m, mapaAtual(), qn));
  let id = null;
  editar(x => { id = porNoVazio(x, 'telao', qn, visual); });
  const novo = id && musica().telao.find(x => x.id === id);
  if (novo) abrirTelao(novo, qn);
  else trocarTelaoEm(onde);
}

function abrirTelao(v, qn, { entrada = false } = {}) {
  fecharCena();
  soEntrada = entrada;
  const mapa = mapaAtual();
  telaoDoModal = v.id;
  juntasTelao = false;
  sel = { tipo: 'telao', id: v.id };
  marcados = null;
  previaAoClicar = true; // o telão desse ponto vai pra prévia, pra ver cada ajuste
  irPara(Math.max(v.qn, Math.min(qn, mapa.qn - 0.01)));
  desenhar();
  caixaTelao.classList.add('active');
  renderTelao();
  caixaTelao.querySelector('.modal-corpo').scrollTop = 0;
}

function fecharTelao() {
  if (!telaoAberto()) return;
  caixaTelao.classList.remove('active');
  caixaTelao.querySelector('#mt-corpo').innerHTML = '';
  telaoDoModal = null;
}

function renderTelao() {
  const v = itemDoModal();
  if (!v || (v.vazio && !soEntrada)) { fecharTelao(); return; }
  sel = { tipo: 'telao', id: v.id }; // a escolha e os ajustes valem pra ele
  const m = musica();
  const mapa = mapaAtual();
  const parte = mapa.parteEm(v.qn);
  const irmas = iguais(mapa, parte).length;
  const fim = Math.min(mapa.qn, m.telao.find(x => x.qn > v.qn + 0.05)?.qn ?? mapa.qn);
  const corpo = caixaTelao.querySelector('#mt-corpo');
  const rolagem = corpo.querySelector('.lt-minis')?.scrollTop || 0;
  if (soEntrada) {
    const antes = [...m.telao].reverse().find(x => x.qn < v.qn - 0.05);
    const daMusica = `visual da música (${T.nomeDe(T.visualDaMusica(m))})`;
    const deOnde = antes && !antes.vazio ? T.nomeDe(antes) : daMusica;
    const praOnde = v.vazio ? daMusica : T.nomeDe(v);
    caixaTelao.querySelector('#mt-onde').textContent = `Telão · emenda no compasso ${textoCompasso(mapa, v.qn)} · ${parte.nome}`;
    caixaTelao.querySelector('#mt-titulo').textContent = 'Transição';
    corpo.innerHTML = `
    <section class="card">
      <p class="mt-de-pra"><span>${esc(deOnde)}</span> ${icone('chevron-right', 14)} <strong>${esc(praOnde)}</strong></p>
      ${antes ? htmlSaida(antes, 'data-mt', `Saída de “${deOnde}”`) : ''}
      ${htmlEntrada(v, 'data-mt', `Entrada de “${praOnde}”`)}
      <p class="dica">${antes ? 'As duas valem pra essa emenda; marcando as duas, quem manda é a entrada.' : ''}</p>
      ${irmas > 1 ? `<label class="lt-juntas"><input type="checkbox" data-mt="juntas"${juntasTelao ? ' checked' : ''} /> Valer também pras ${irmas} partes “${esc(parte.nome.replace(/[\s.#-]*\d+$/, '') || parte.nome)}”</label>` : ''}
    </section>
    ${v.vazio ? '' : `<button class="btn secundario sm" data-mt="trecho">${icone('sliders-horizontal', 13)} Editar o trecho “${esc(T.nomeDe(v))}”</button>`}`;
    return;
  }
  caixaTelao.querySelector('#mt-onde').textContent = `Telão · ${parte.nome} · compassos ${textoCompasso(mapa, v.qn)} a ${textoCompasso(mapa, fim)}`;
  caixaTelao.querySelector('#mt-titulo').textContent = T.nomeDe(v);
  corpo.innerHTML = `
    <section class="card">
      <div class="row quebra">
        ${irmas > 1 ? `<label class="lt-juntas"><input type="checkbox" data-mt="juntas"${juntasTelao ? ' checked' : ''} /> Valer também pras ${irmas} partes “${esc(parte.nome.replace(/[\s.#-]*\d+$/, '') || parte.nome)}”</label>` : '<span class="dica">A mudança vale só pra esse pedaço.</span>'}
        <span class="cresce"></span>
        <button class="btn perigo sm" data-mt="apagar" title="Tira esse pedaço: fica o visual da música">${icone('trash', 13)} <span class="lt-longo">Apagar</span></button>
      </div>
      ${irmas > 1 && !juntasTelao ? '<p class="dica">Desmarcado, só esse pedaço muda: os das outras partes ficam como estão.</p>' : ''}
    </section>
    <section class="card">
      ${htmlEntrada(v, 'data-mt')}
    </section>
    <section class="card">
      <div class="row"><strong>Visual</strong><span class="cresce"></span>${T.htmlAbas()}</div>
      ${T.htmlEscolhas(m, limparVisual(v), v)}
    </section>
    <section class="card mt-ajustes">
      <strong>Ajustes</strong>
      ${T.htmlAjustar(v)}
    </section>`;
  const minis = corpo.querySelector('.lt-minis');
  if (minis) minis.scrollTop = rolagem;
}

caixaTelao.addEventListener('click', e => {
  if (e.target === caixaTelao || e.target.closest('[data-mt="fechar"]')) { fecharTelao(); return; }
  const v = itemDoModal();
  if (!v) return;
  const b = e.target.closest('[data-mt], [data-l]');
  if (!b) return;
  const valor = b.dataset.v;
  switch (b.dataset.mt || b.dataset.l) {
    case 'juntas': juntasTelao = b.checked; renderTelao(); return;
    case 'trecho': soEntrada = false; renderTelao(); caixaTelao.querySelector('.modal-corpo').scrollTop = 0; return;
    case 'apagar': {
      const i = mapaAtual().parteEm(v.qn).i;
      editar(m => { apagarTroca(m, 'telao', v, juntasTelao); sel = { tipo: 'parte', i }; });
      fecharTelao();
      return;
    }
    case 'telao': aplicarVisual(valor, juntasTelao).then(renderTelao); return;
    case 'aba-telao': T.trocarAba(valor); renderTelao(); return;
    case 'transicao':
    case 'trans-dur':
      mudarEntrada(v, b.dataset.mt, valor, juntasTelao);
      renderTelao();
      return;
    case 'saida':
    case 'saida-dur': {
      // A saída é do trecho de antes da emenda
      const antes = [...musica().telao].reverse().find(x => x.qn < v.qn - 0.05);
      if (antes) mudarEntrada(antes, b.dataset.mt, valor, juntasTelao);
      renderTelao();
      return;
    }
    case 'paleta': ajustarTelao('paleta', valor, juntasTelao); renderTelao(); return;
    case 'guardar-preset': {
      const campo = caixaTelao.querySelector('#lt-nome-preset');
      const nome = campo.value.trim();
      if (!nome) { toast('Dá um nome pro preset'); campo.focus(); return; }
      T.guardarPreset(nome, v.config).then(() => { toast('Preset guardado'); renderTelao(); }, err => toast(err.message, true));
    }
  }
});
/** Réguas e cores: mudam enquanto mexe, sem redesenhar o painel (senão soltam da mão). */
const AO_VIVO = 'input[data-ajuste]:is([type="range"], [type="color"])';
// Réguas: mexem ao vivo sem redesenhar o modal (senão a régua solta da mão)
caixaTelao.addEventListener('input', e => {
  const el = e.target.closest(AO_VIVO);
  const v = itemDoModal();
  if (!el || !v) return;
  const m = musica();
  if (!reguaTelao) { reguaTelao = true; lembrar(m); }
  mudar(m, 'telao', v, { ...T.comAjuste(v, el.dataset.ajuste, el.value), nome: '' }, juntasTelao);
  salvar('musicas', 80);
});
caixaTelao.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.l === 'trazer-midia' && el.files[0]) {
    try { await aplicarVisual(await T.trazerMidia(el.files[0]), juntasTelao); } catch (err) { toast(err.message, true); }
    if (telaoAberto()) renderTelao();
  } else if (el.matches(AO_VIVO)) { reguaTelao = false; desenhar(); renderTelao(); }
  else if (el.dataset.ajuste) { ajustarTelao(el.dataset.ajuste, el.type === 'checkbox' ? el.checked : el.value, juntasTelao); renderTelao(); }
});
ouvir('dados', () => { if (telaoAberto() && !digitando() && !reguaTelao) renderTelao(); });

/** As transições de um trecho do telão: no modal (data-mt) e no painel de baixo (data-l). */
function htmlTransicao(t, attr, campo, titulo, dica) {
  return `<div class="row"><strong>${esc(titulo)}</strong><span class="dica">${dica}</span></div>
    <div class="chips">${TRANSICOES.map(([id, nome]) => `<button class="chip-btn${(t?.tipo || 'corte') === id ? ' active' : ''}" ${attr}="${campo}" data-v="${id}">${nome}</button>`).join('')}</div>
    ${t ? `<div class="chips">${DURACOES_TRANSICAO.map(([n, nome]) => `<button class="chip-btn${Math.abs(t.batidas - n) < 0.01 ? ' active' : ''}" ${attr}="${campo === 'transicao' ? 'trans-dur' : 'saida-dur'}" data-v="${n}">${nome}</button>`).join('')}</div>` : ''}`;
}
const htmlEntrada = (v, attr, titulo = 'Transição de entrada') => htmlTransicao(v.transicao, attr, 'transicao', titulo, 'como esse trecho entra, vindo do anterior');
function htmlSaida(v, attr, titulo = 'Transição de saída') {
  const m = musica();
  const prox = m.telao.find(x => x.qn > v.qn + 0.05);
  if (!prox) return `<div class="row"><strong>${esc(titulo)}</strong><span class="dica">é o último trecho da música: depois dele vem a próxima música</span></div>`;
  const [pra, quem] = prox.vazio ? ['pro visual da música', 'o visual da música'] : prox.preto ? ['pro preto', 'o preto'] : [`pra “${T.nomeDe(prox)}”`, `“${T.nomeDe(prox)}”`];
  const manda = prox.transicao ? ` · ${quem} já tem entrada própria, que vale no lugar dessa` : '';
  return htmlTransicao(v.saida, attr, 'saida', titulo, `como esse trecho sai ${esc(pra)}${esc(manda)}`);
}
/** campo: transicao | trans-dur (entrada) · saida | saida-dur. Corte seco = sem transição. */
function mudarEntrada(v, campo, valor, j) {
  const chave = campo === 'transicao' || campo === 'trans-dur' ? 'transicao' : 'saida';
  const atual = v[chave];
  if (campo === 'transicao' || campo === 'saida') editar(m => mudar(m, 'telao', v, { [chave]: valor === 'corte' ? null : { tipo: valor, batidas: atual?.batidas ?? 1 } }, j));
  else if (atual) editar(m => mudar(m, 'telao', v, { [chave]: { ...atual, batidas: Number(valor) } }, j));
}

function trocarTelaoEm(qn) {
  const m = musica();
  const existe = m.telao.find(v => Math.abs(v.qn - qn) < 0.05);
  if (existe) sel = { tipo: 'telao', id: existe.id };
  else editar(x => { sel = { tipo: 'telao', id: porVisual(x, qn, T.proximaCena(T.visualEm(x, mapaAtual(), qn)), juntas) }; });
  desenhar();
  irPara(qn);
}

// ---------- Soltar imagem ou vídeo na faixa do telão ----------
const comArquivos = e => [...(e.dataTransfer?.types || [])].includes('Files');

function mostrarSoltar(qn) {
  soltandoEm = qn;
  const guia = $('.lt-soltar');
  const faixa = $('.lt-telao');
  if (!guia || !faixa) return;
  faixa.classList.toggle('soltando', qn !== null);
  guia.hidden = qn === null;
  if (qn === null) return;
  guia.style.top = `${faixa.offsetTop}px`;
  guia.style.height = `${faixa.offsetHeight}px`;
  guia.style.transform = `translateX(${(qn * px()).toFixed(1)}px)`;
  const mapa = mapaAtual();
  $('#lt-pos').textContent = `Soltar no compasso ${textoCompasso(mapa, qn)} · ${mapa.parteEm(qn).nome}`;
}

document.addEventListener('dragover', e => {
  if (!comArquivos(e)) return;
  e.preventDefault(); // arquivo solto fora da faixa nunca abre na janela do app
  const naFaixa = aberta && !estado.vivo?.gravando && e.target.closest?.('[data-faixa="telao"]');
  e.dataTransfer.dropEffect = naFaixa ? 'copy' : 'none';
  if (!naFaixa) { if (soltandoEm !== null) mostrarSoltar(null); return; }
  const mapa = mapaAtual();
  mostrarSoltar(Math.min(mapa.qn - 0.25, ima(Math.max(0, qnDoMouse(e)), e)));
});
document.addEventListener('dragleave', e => { if (!e.relatedTarget && soltandoEm !== null) mostrarSoltar(null); });
document.addEventListener('drop', e => {
  if (!comArquivos(e)) return;
  e.preventDefault();
  const qn = soltandoEm;
  if (qn !== null) mostrarSoltar(null);
  if (qn === null || !aberta) return;
  soltarArquivos([...e.dataTransfer.files], qn);
});

/** Traz os arquivos pra biblioteca; o primeiro entra no telão em qn. Vídeo: o bloco fica do tamanho dele. */
async function soltarArquivos(arquivos, qn) {
  const bons = arquivos.filter(T.midiaAceita);
  if (!bons.length) { toast('Só imagem ou vídeo (PNG, JPG, WEBP, GIF, SVG, MP4, MOV, WEBM)', true); return; }
  const id = aberta;
  const [primeiro, ...resto] = bons;
  let nome;
  let dur = 0;
  try {
    ({ id: nome, dur } = await T.importarMidia(primeiro));
  } catch (err) { toast(err.message, true); if (aberta) desenhar(); return; }
  if (aberta !== id) { await trazerOsOutros(resto); return; } // fechou a música enquanto enviava
  const m = musica();
  const mapa = mapaAtual();
  const visual = T.visualDaMidia(T.visualEm(m, mapa, qn), nome.slice('midia:'.length));
  const existe = m.telao.find(v => Math.abs(v.qn - qn) < 0.05);
  let novo = existe?.id;
  editar(x => {
    if (existe) mudar(x, 'telao', existe, visual, juntas);
    else novo = porVisual(x, qn, visual, juntas);
    const item = x.telao.find(v => v.id === novo);
    if (!item || !dur) return;
    // O vídeo vai até o fim dele, se não passar por cima da próxima troca (em nenhuma das partes iguais)
    const fimDe = y => Math.min(mapa.qn, mapa.qnDe(mapa.segDe(y.qn) + dur));
    const cabe = y => fimDe(y) < (x.telao.find(v => v.qn > y.qn + 0.05)?.qn ?? mapa.qn) - 0.05;
    const fim = fimDe(item);
    if (irmaos(x, 'telao', item, juntas).every(cabe) && fim - item.qn > 0.125) porTamanho(x, 'telao', item, tamanhoDe(mapa, item.qn, fim - item.qn, 'batidas'), 'batidas', juntas, vagoDe('telao'));
  });
  sel = { tipo: 'telao', id: novo };
  T.trocarAba('midias'); // no painel de baixo, o arquivo aparece marcado
  irPara(qn);
  desenhar();
  const n = juntas ? m.telao.filter(v => v.midia?.nome === visual.midia.nome).length : 1;
  toast(`${primeiro.name} no telão${n > 1 ? `, nas ${n} partes iguais` : ''}`);
  await trazerOsOutros(resto);
}
/** Os outros arquivos soltos junto vão só pra biblioteca (aba Imagem e vídeo). */
async function trazerOsOutros(arquivos) {
  let ok = 0;
  for (const f of arquivos) {
    try { await T.importarMidia(f); ok++; } catch (err) { toast(`${f.name}: ${err.message}`, true); }
  }
  if (ok) toast(`${ok === 1 ? '1 arquivo a mais' : `${ok} arquivos a mais`} na biblioteca (aba Imagem e vídeo)`);
  if (ok && aberta) desenhar();
}

// Réguas, listas e arquivo do painel do telão. Arrastando a régua o painel não se redesenha.
let regua = false;
raiz.addEventListener('input', e => {
  if (fraseDoSlider(e.target, false)) return;
  const el = e.target.closest(AO_VIVO);
  const item = itemSel();
  if (!el || sel?.tipo !== 'telao' || !item) return;
  const m = musica();
  if (!regua) { regua = true; lembrar(m); }
  mudar(m, 'telao', item, { ...T.comAjuste(item, el.dataset.ajuste, el.value), nome: '' }, juntas);
  salvar('musicas', 80);
});
raiz.addEventListener('change', async e => {
  const el = e.target;
  if (el.dataset.l === 'acento-cor-livre') { aplicarLuzAcento(`cor:${el.value}`); return; }
  if (fraseDoSlider(el, true)) return;
  if (el.dataset.l === 'frase-fonte') { mudarTipoDaFrase(el.dataset.campo, el.value); return; }
  if (el.dataset.l === 'pincel-toque') { pincelToque = el.value; localStorage.setItem('mi-pincel-toque', pincelToque); el.blur(); return; }
  if (el.dataset.l === 'toque-alvo') { const item = itemSel(); if (item) mudarToque(P.trocarAlvo(item, el.value)); return; }
  if (el.dataset.l === 'toque-valor') {
    const n = Math.round(Number(el.value));
    const campos = { [el.dataset.campo]: Math.max(0, Math.min(100, Number.isFinite(n) ? n : 0)) };
    const { id } = sel || {};
    depoisDoClique(() => { if (aberta && sel?.tipo === 'toques' && sel.id === id) mudarToque(campos); });
    return;
  }
  if (el.dataset.l === 'ouvir-pedaleira') { P.acaoPedaleira('ouvir', { valor: el.checked }).then(ok => { if (!ok) desenhar(); }); el.blur(); return; }
  if (el.dataset.l === 'grade') { trocarGrade(el.value); el.blur(); return; } // as teclas voltam pra linha
  if (el.dataset.tamanho) { const { tamanho, id } = el.dataset; const texto = el.value; depoisDoClique(() => aplicarTamanho(tamanho, id, texto)); return; }
  if (el.dataset.l === 'trazer-midia' && el.files[0]) {
    try { await aplicarVisual(await T.trazerMidia(el.files[0])); } catch (err) { toast(err.message, true); }
    if (aberta) desenhar();
  } else if (el.matches(AO_VIVO)) { regua = false; desenhar(); }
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
    case 'lamina': ligarLamina(); break;
    case 'cortar-cursor': cortarNoCursor(); break;
    case 'zoom': mudarZoom(Number(v)); break;
    case 'caber': zoom = 0; desenhar(); break;
    case 'ajustes': ajustesAbertos = !ajustesAbertos; render(); break;
    case 'juntas': juntas = b.checked; desenhar(); break;
    case 'frases-iguais': frasesJuntas = b.checked; break;
    case 'apagar-frase': apagarFrase(); break;
    case 'abrir-letra': document.dispatchEvent(new CustomEvent('abrir-letra', { detail: musica().regiao })); break;
    case 'frase-lugar': { const [x, y] = v.split(',').map(Number); fraseLembrada = false; mudarFrase({ x, y }).then(() => { fraseLembrada = false; }); break; }
    case 'frase-caixa': mudarTipoDaFrase('caixa', v); break;
    case 'frase-fonte-musica': mudarTipoDaFrase(null); break;
    case 'frase-normal': fraseLembrada = false; mudarFrase({ tam: null, x: null, y: null }).then(() => { fraseLembrada = false; }); break;
    case 'frase-todas': { const q = T.quadroDaLinha(musica(), linhaSel); fraseLembrada = false; mudarFrase(q, { todas: true }).then(() => { fraseLembrada = false; toast('Todas as frases com esse tamanho e lugar'); }); break; }
    case 'cena': aplicarCena(v); break;
    case 'preset': aplicarPreset(v); break;
    case 'patch-aqui': trocarPatchEm(naGrade(cursor)); break;
    case 'toque-liga': mudarToque({ liga: v === '1' }); break;
    case 'testar-preset':
      if (reaperTocando()) toast('O show está tocando: troca na mão pela tela de show', true);
      else P.mandarPreset(v);
      break;
    case 'limpar-pedaleira': { const p = parteSel(); if (p) editar(m => limparPedaleiraDaParte(m, p, juntas)); break; }
    case 'ver-pedaleira': mostrarPedaleira(); break;
    case 'pincel': pincel = v; desenhar(); break;
    case 'tipo': {
      const alvos = (marcados?.lista === 'acentos' && itensMarcados()) || (item ? [item] : []);
      if (alvos.length) editar(m => { for (const x of alvos) { const y = m.acentos.find(a => a.id === x.id); if (y) mudar(m, 'acentos', y, { tipo: v }, juntas); } });
      break;
    }
    case 'transicao':
    case 'trans-dur':
    case 'saida':
    case 'saida-dur': if (item && sel.tipo === 'telao') mudarEntrada(item, b.dataset.l, v, juntas); break;
    case 'abrir-entrada': { const t = telaoAtual().item; if (t && !t.vazio) abrirTelao(t, t.qn, { entrada: true }); break; }
    case 'copiar': copiarSel(); break;
    case 'recortar': recortarSel(); break;
    case 'colar': colarAqui(); break;
    case 'desmarcar': marcados = null; desenhar(); break;
    case 'acento-luz': aplicarLuzAcento(v); break;
    case 'dur': if (item && solto(sel.tipo)) editar(m => mudar(m, sel.tipo, item, { dur: Number(v) }, juntas)); break;
    case 'unidade': unidade = v; desenhar(); break;
    case 'apagar': apagarSel(); break;
    case 'apagar-trecho': apagarDaParte(v); break;
    case 'juntar': if (item) {
      const { tipo } = sel;
      const { i } = mapaAtual().parteEm(item.qn);
      editar(m => {
        // O de antes fica com o fim desse: e com a saída dele também
        const antes = tipo === 'telao' && item.saida && [...m.telao].reverse().find(x => x.qn < item.qn - 0.05);
        if (antes) mudar(m, 'telao', antes, { saida: item.saida }, juntas);
        tirar(m, tipo, m[tipo].find(x => x.id === item.id), juntas);
        sel = { tipo: 'parte', i };
      });
    } break;
    case 'empurrar': if (item) { const { tipo } = sel; editar(m => mover(m, tipo, item, item.qn + Number(v) * 4 / mapaAtual().barraEm(item.qn).den, juntas)); } break;
    case 'luz-aqui': trocarEm(naGrade(cursor)); break;
    case 'telao': aplicarVisual(v); break;
    case 'aba-telao': T.trocarAba(v); desenhar(); break;
    case 'telao-aqui': trocarTelaoEm(naGrade(cursor)); break;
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
  // Copiar e colar só valem editando (fora da edição a tela é do show)
  // ⌘V vale também sem nada escolhido (copiou numa música, abriu outra e cola no cursor)
  if ((e.metaKey || e.ctrlKey) && (sel || linhaSel !== null || (copiado && k.toLowerCase() === 'v')) && !estado.vivo?.gravando && !e.shiftKey && !e.altKey) {
    const tecla = k.toLowerCase();
    if (tecla === 'c') { pegar(copiarSel); return; }
    if (tecla === 'x') { pegar(recortarSel); return; }
    if (tecla === 'v') { pegar(colarAqui); return; }
    if (tecla === 'k') { pegar(cortarNoCursor); return; }
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (k === 'Escape' && lamina) { pegar(() => ligarLamina(false)); return; }
  if (k === 'Escape' && linhaSel !== null && !sel) { pegar(fecharEdicao); return; }
  if ((k === 'Delete' || k === 'Backspace') && linhaSel !== null && !sel) { pegar(apagarFrase); return; }
  // Sem nada em edição as teclas são as do show (cenas, GO…). O Espaço é sempre do app.js
  if (!sel) return;
  if (k.toLowerCase() === 'c' && !e.shiftKey && !estado.vivo?.gravando) { pegar(() => ligarLamina()); return; }
  if (k.toLowerCase() === 'g') { pegar(() => { const i = GRADES.indexOf(grade); trocarGrade(GRADES[(i + (e.shiftKey ? GRADES.length - 1 : 1)) % GRADES.length].id); }); return; }
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    pegar(() => {
      if (reaperTocando()) return;
      const mapa = mapaAtual();
      const dir = k === 'ArrowRight' ? 1 : -1;
      const b = mapa.barraEm(cursor);
      if (!e.shiftKey) {
        // Anda uma figura da grade, sem pular o começo do compasso
        const g = grade.tam === 0 ? 4 / b.den : graoEm(b);
        if (dir > 0) irPara(cursor + g >= b.fim - 1e-3 ? b.fim : naGrade(cursor + g));
        else irPara(cursor > b.qn + 1e-3 && cursor - g < b.qn - 1e-3 ? b.qn : naGrade(cursor - g));
      }
      else irPara(dir > 0 ? b.fim : cursor > b.qn + 0.05 ? b.qn : (mapa.barras[b.n - 2] || b).qn);
      if (sel?.tipo === 'parte' && sel.i !== mapa.parteEm(cursor).i) { sel.i = mapa.parteEm(cursor).i; desenhar(); }
    });
    return;
  }
  if (k === 'Delete' || k === 'Backspace') { pegar(apagarSel); return; }
  if (k === 'Escape') { pegar(() => { if (itensMarcados()) { marcados = null; desenhar(); } else fecharEdicao(); }); return; }
  // Gravando, as teclas de cena são as do show (viram cues na hora)
  if (/^[0-9]$/.test(k) && !estado.vivo?.gravando) {
    if (naPedaleira()) {
      pegar(() => { const p = P.presets()[k === '0' ? 9 : Number(k) - 1]; if (p && sel.tipo !== 'toques') aplicarPreset(p.id); });
      return;
    }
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
  const situacao = $('.lt-ped-situacao');
  if (situacao) {
    const { texto } = P.situacao(v.pedaleira);
    if (situacao.textContent !== texto) situacao.textContent = texto;
  }
}
