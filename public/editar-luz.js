// As edições da linha do tempo, sem tela: mexem nas cues, nos acentos e no telão de uma música.
// Com `juntas`, a mesma mudança vale pra todas as partes de mesmo nome (Refrão 1, Refrão 2…).
import { arred, fimDoTamanho, mapaDa, posicionar, prender } from './mapa.js';
import { limparVisual, mesmoVisual } from './telao.js';
import { novoId } from './base.js';

const JUNTO = 0.05; // semínimas: até aqui é o mesmo lugar

export const iguais = (mapa, parte) => (parte.marker ? mapa.partes.filter(p => p.marker && p.base === parte.base) : [parte]);

/** Os lugares equivalentes a qn nas partes de mesmo nome (o próprio qn vem primeiro). */
function lugares(mapa, qn, juntas) {
  const aqui = mapa.parteEm(qn);
  const d = qn - aqui.qn;
  if (!juntas) return [qn];
  return [qn, ...iguais(mapa, aqui).filter(p => p !== aqui && d < p.fim - p.qn - JUNTO).map(p => arred(p.qn + d))];
}

function aplicar(m, mudanca) {
  const { cues, acentos, telao, patches, toques } = posicionar({ ...m, ...mudanca });
  Object.assign(m, { cues, acentos, telao, patches, toques });
}

const perto = (a, b) => Math.abs(a - b) < JUNTO;

// Soltos têm duração e podem ficar por cima uns dos outros (acentos, toques da pedaleira).
// As outras listas são trocas: cada uma vale até a próxima (luz, telão, patch da pedaleira).
const solto = lista => lista === 'acentos' || lista === 'toques';
/** Os dois mostram ou fazem a mesma coisa? (cena, visual, preset, tipo do acento, alvo do toque) */
function igualEm(lista, a, b) {
  if (lista === 'telao') return mesmoVisual(a, b);
  if (lista === 'acentos') return a.tipo === b.tipo;
  if (lista === 'toques') return a.tipo === b.tipo && a.alvo === b.alvo;
  return lista === 'patches' ? a.preset === b.preset : a.cena === b.cena;
}

/** O item e os equivalentes dele nas outras partes (mesma distância do começo, mesma cena, tipo ou visual). */
export function irmaos(m, lista, item, juntas) {
  const onde = lugares(mapaDa(m), item.qn, juntas);
  return m[lista].filter(x => x === item || (igualEm(lista, x, item) && onde.some(q => perto(q, x.qn))));
}

/** Põe uma cena a partir de qn (troca a que já começa ali). Devolve o id da cue de qn. */
export const porCena = (m, qn, cena, juntas) => porTroca(m, 'cues', qn, { cena }, juntas);
export const porVisual = (m, qn, visual, juntas) => porTroca(m, 'telao', qn, visual, juntas);
export const porPreset = (m, qn, preset, juntas) => porTroca(m, 'patches', qn, { preset }, juntas);

function porTroca(m, lista, qn, campos, juntas) {
  const mapa = mapaDa(m);
  const itens = (m[lista] || []).map(q => ({ ...q }));
  let id = null;
  for (const q of lugares(mapa, arred(qn), juntas)) {
    let cue = itens.find(c => perto(c.qn, q));
    if (cue) Object.assign(cue, campos);
    else itens.push(cue = { id: novoId(), qn: q, preso: prender(mapa, q), ...campos });
    id ??= cue.id;
  }
  aplicar(m, { [lista]: itens });
  return id;
}

export const porAcento = (m, qn, tipo, dur, juntas) => porSolto(m, 'acentos', qn, { tipo, dur }, juntas);
/** toque: { tipo, alvo, liga } ou { tipo: 'valor', alvo, de, ate }. */
export const porToque = (m, qn, toque, dur, juntas) => porSolto(m, 'toques', qn, { ...toque, dur }, juntas);

function porSolto(m, lista, qn, campos, juntas) {
  const mapa = mapaDa(m);
  const itens = [...(m[lista] || [])];
  let id = null;
  for (const q of lugares(mapa, arred(qn), juntas)) {
    if (itens.some(a => igualEm(lista, a, campos) && perto(a.qn, q))) continue;
    const novo = { id: novoId(), ...campos, qn: q, preso: prender(mapa, q) };
    itens.push(novo);
    id ??= novo.id;
  }
  aplicar(m, { [lista]: itens });
  return id;
}

export function mudar(m, lista, item, campos, juntas) {
  const quem = new Set(irmaos(m, lista, item, juntas));
  aplicar(m, { [lista]: m[lista].map(x => (quem.has(x) ? { ...x, ...campos } : x)) });
}

/**
 * Dá um tamanho (n 'compassos' ou 'batidas') ao item e aos irmãos.
 * Acento: muda a duração. Luz e telão duram até a próxima troca, então o fim vira uma troca: crescendo,
 * a seguinte é empurrada (e as que ficaram no meio saem); encurtando, volta o que valia antes do item.
 * `vazio`: o que entra no fim quando não havia nada antes.
 */
export function porTamanho(m, lista, item, n, unidade, juntas, vazio) {
  const mapa = mapaDa(m);
  const quem = irmaos(m, lista, item, juntas);
  const fimDe = x => Math.min(mapa.qn, fimDoTamanho(mapa, x.qn, n, unidade));
  if (solto(lista)) {
    aplicar(m, { [lista]: m[lista].map(x => (quem.includes(x) ? { ...x, dur: arred(Math.max(0.125, fimDe(x) - x.qn)) } : x)) });
    return;
  }
  const igual = (a, b) => igualEm(lista, a, b);
  let itens = [...m[lista]];
  for (const x of quem) {
    const i = itens.indexOf(x);
    if (i < 0) continue; // ficou debaixo do irmão anterior, que cresceu
    const fim = Math.max(arred(x.qn + 0.125), fimDe(x));
    const meio = itens.filter(y => y.qn > x.qn + JUNTO && y.qn < fim - JUNTO);
    const jaTroca = itens.some(y => perto(y.qn, fim));
    const antes = itens[i - 1];
    const seguinte = itens[i + 1];
    itens = itens.filter(y => !meio.includes(y));
    if (jaTroca || fim > mapa.qn - JUNTO) continue;
    let volta = meio.at(-1);
    if (!volta) {
      volta = { ...(antes || vazio), id: novoId() };
      // Encurtou de novo: a volta de antes não fica sobrando (a do começo de uma parte fica, presa a ela)
      if (seguinte && igual(seguinte, volta) && !quem.includes(seguinte) && !mapa.partes.some(p => perto(p.qn, seguinte.qn))) itens = itens.filter(y => y !== seguinte);
    }
    itens.push({ ...volta, qn: fim, preso: prender(mapa, fim) });
    itens.sort((a, b) => a.qn - b.qn);
  }
  aplicar(m, { [lista]: itens });
}

/**
 * Clique duplo num espaço vazio: põe `campos` só naquele espaço, dentro da parte clicada. Começa onde o
 * vazio começa (ou no começo da parte) e vai até onde ele acaba (ou o fim da parte; dali volta o vazio).
 * Devolve o id do novo, ou null se em qn não há vazio.
 */
export function porNoVazio(m, lista, qn, campos) {
  const mapa = mapaDa(m);
  const parte = mapa.parteEm(qn);
  let itens = [...(m[lista] || [])];
  const valia = itens.filter(x => x.qn <= qn + JUNTO).at(-1);
  if (valia && !ehVago(valia)) return null;
  const depois = itens.find(x => x.qn > qn + JUNTO);
  const inicio = Math.max(valia ? valia.qn : 0, parte.qn);
  const fim = Math.min(depois ? depois.qn : mapa.qn, parte.fim);
  if (valia && perto(valia.qn, inicio)) itens = itens.filter(x => x !== valia);
  const novo = { id: novoId(), qn: arred(inicio), preso: prender(mapa, arred(inicio)), ...campos };
  itens.push(novo);
  if (fim < (depois ? depois.qn : mapa.qn) - JUNTO) itens.push({ id: novoId(), qn: arred(fim), preso: prender(mapa, arred(fim)), ...vagoDe(lista) });
  itens.sort((a, b) => a.qn - b.qn);
  aplicar(m, { [lista]: itens });
  return novo.id;
}

/** O que fica num trecho sem nada: sem luz, o visual da música no telão, ou a pedaleira como estiver. */
export const vagoDe = lista => (lista === 'telao' ? limparVisual({ vazio: true }) : lista === 'patches' ? { preset: null } : { cena: null });
export const ehVago = x => x.vazio === true || x.cena === null || x.preset === null;

/**
 * Deixa vazios os trechos { qn, fim } da luz ou do telão. O que valia no fim continua dali em diante.
 * Patch não tem vazio (a pedaleira fica no último que recebeu): some só o que começa no trecho, e vale o de antes.
 */
function esvaziar(m, lista, trechos) {
  const mapa = mapaDa(m);
  let itens = [...(m[lista] || [])];
  for (const { qn, fim } of trechos) {
    const valia = itens.filter(x => x.qn < fim - JUNTO).at(-1);
    if (!valia) continue; // já não tinha nada
    const patch = lista === 'patches';
    if (patch && valia.qn < qn - JUNTO) continue; // nada começa aqui
    const continua = fim < mapa.qn - JUNTO && !itens.some(x => perto(x.qn, fim));
    itens = itens.filter(x => x.qn < qn - JUNTO || x.qn > fim - JUNTO);
    if (!patch) itens.push({ id: novoId(), qn, preso: prender(mapa, qn), ...vagoDe(lista) });
    if (continua) itens.push({ ...valia, id: novoId(), qn: fim, preso: prender(mapa, fim) });
    itens.sort((a, b) => a.qn - b.qn);
  }
  // Vazio depois de vazio (ou antes de tudo) é um espaço só
  aplicar(m, { [lista]: itens.filter((x, i) => !(ehVago(x) && (!i || ehVago(itens[i - 1])))) });
}

/** Apaga uma luz ou um telão (e os irmãos): o lugar dele fica vazio até a próxima troca. */
export function apagarTroca(m, lista, item, juntas) {
  const { qn } = mapaDa(m);
  esvaziar(m, lista, irmaos(m, lista, item, juntas).map(x => ({ qn: x.qn, fim: Math.min(qn, m[lista].find(y => y.qn > x.qn + JUNTO)?.qn ?? qn) })));
}

const MENOR_PEDACO = 0.125; // semínimas: cortar não deixa pedaço menor que isso

/**
 * Lâmina: corta o trecho de luz ou de telão que passa por qn em dois pedaços iguais, que dali em
 * diante se editam separados. Com `juntas`, corta no mesmo ponto das partes de mesmo nome (só onde
 * está o mesmo trecho). O pedaço novo entra seco (sem a transição do original); vídeo (e o movimento
 * da imagem) continua de onde estava, em vez de recomeçar. Devolve o id do pedaço novo, ou null se ali não há o que cortar.
 */
export function cortar(m, lista, qn, juntas) {
  const mapa = mapaDa(m);
  const q0 = arred(qn);
  const valeEm = (itens, q) => itens.filter(x => x.qn <= q + JUNTO).at(-1);
  const fimDe = (itens, x) => Math.min(mapa.qn, itens.find(y => y.qn > x.qn + JUNTO)?.qn ?? mapa.qn);
  const original = valeEm(m[lista] || [], q0);
  if (!original || ehVago(original)) return null;
  const quem = new Set(irmaos(m, lista, original, juntas));
  const itens = [...m[lista]];
  let id = null;
  for (const q of lugares(mapa, q0, juntas)) {
    const x = valeEm(itens, q);
    if (!x || !quem.has(x)) continue; // nas outras partes, só se for o mesmo trecho
    if (q - x.qn < MENOR_PEDACO - 1e-6 || fimDe(itens, x) - q < MENOR_PEDACO - 1e-6) continue;
    const { transicao: _semEntrada, ...resto } = x;
    const novo = { ...resto, id: novoId(), qn: q, preso: prender(mapa, q) };
    if (x.saida) { const { saida: _sai, ...semSaida } = x; itens[itens.indexOf(x)] = semSaida; quem.add(semSaida); } // sai pelo pedaço de trás
    if (x.midia) { // vídeo e movimento da imagem seguem do ponto, sem recomeçar
      const inicio = (x.midia.inicio || 0) + mapa.segDe(q) - mapa.segDe(x.qn);
      novo.midia = { ...x.midia, inicio: Math.round(inicio * 1000) / 1000 };
    }
    itens.push(novo);
    itens.sort((a, b) => a.qn - b.qn);
    id ??= novo.id;
  }
  if (!id) return null;
  aplicar(m, { [lista]: itens });
  return id;
}

/** O começo de uma parte, até a primeira troca dentro dela. */
export function trechoDaParte(m, lista, parte) {
  const troca = (m[lista] || []).find(x => x.qn > parte.qn + JUNTO && x.qn < parte.fim - JUNTO);
  return { qn: parte.qn, fim: troca?.qn ?? parte.fim };
}
export function apagarNaParte(m, lista, parte, juntas) {
  const partes = juntas ? iguais(mapaDa(m), parte) : [parte];
  esvaziar(m, lista, partes.map(p => trechoDaParte(m, lista, p)));
}

/** Tira o item da lista: no lugar dele continua o que vinha de antes. */
export function tirar(m, lista, item, juntas) {
  const quem = new Set(irmaos(m, lista, item, juntas));
  aplicar(m, { [lista]: m[lista].filter(x => !quem.has(x)) });
}

/** Muda o começo e o fim de um acento ou toque (em semínimas); os irmãos andam e esticam igual. */
export function esticarAcento(m, item, inicio, fim, juntas, lista = 'acentos') {
  const mapa = mapaDa(m);
  const quem = new Set(irmaos(m, lista, item, juntas));
  const anda = arred(inicio) - item.qn;
  const dur = arred(Math.max(0.125, fim - inicio));
  aplicar(m, {
    [lista]: m[lista].map(x => {
      if (!quem.has(x)) return x;
      const q = arred(Math.max(0, Math.min(mapa.qn - 0.125, x.qn + anda)));
      return { ...x, qn: q, dur, preso: prender(mapa, q) };
    })
  });
}

/** Leva o item pra outro lugar; os irmãos andam a mesma distância. Troca em cima de troca: fica a movida. */
export function mover(m, lista, item, qn, juntas) {
  moverVarios(m, lista, [item], arred(qn) - item.qn, juntas);
}

/** Leva vários itens (e os irmãos deles) `anda` semínimas pra frente ou pra trás, juntos. */
export function moverVarios(m, lista, itens, anda, juntas) {
  const mapa = mapaDa(m);
  const quem = new Set(itens.flatMap(item => irmaos(m, lista, item, juntas)));
  const movidos = m[lista].filter(x => quem.has(x)).map(x => {
    const q = arred(Math.max(0, Math.min(mapa.qn - 0.25, x.qn + anda)));
    return { ...x, qn: q, preso: prender(mapa, q) };
  });
  const ocupa = x => movidos.some(n => perto(n.qn, x.qn) && (!solto(lista) || igualEm(lista, n, x)));
  aplicar(m, { [lista]: [...m[lista].filter(x => !quem.has(x) && !ocupa(x)), ...movidos] });
}

/**
 * Leva um bloco de luz ou de telão inteiro pra começar em qn, com o mesmo tamanho, como num editor de
 * vídeo: onde ele estava continua o que vinha antes; onde ele cai, cobre o que havia e, no fim, volta o
 * que valia ali. Os irmãos andam a mesma distância. `vazio`: o que entra no fim quando não havia nada.
 */
export function moverBloco(m, lista, item, qn, juntas, vazio) {
  const mapa = mapaDa(m);
  const anda = arred(qn) - item.qn;
  if (Math.abs(anda) < JUNTO) return;
  const igual = (a, b) => igualEm(lista, a, b);
  const naParte = x => mapa.partes.some(p => perto(p.qn, x.qn));
  const ids = irmaos(m, lista, item, juntas).map(x => x.id);
  let itens = [...m[lista]];
  for (const id of ids) {
    const i = itens.findIndex(y => y.id === id);
    if (i < 0) continue; // ficou debaixo de um irmão que já andou
    const x = itens[i];
    const dur = Math.min(mapa.qn, itens[i + 1]?.qn ?? mapa.qn) - x.qn;
    // Sai de onde estava: a de antes continua (e a volta que sobrou, igual a ela, some)
    itens.splice(i, 1);
    const antes = itens[i - 1];
    const depois = itens[i];
    if (antes && depois && igual(antes, depois) && !naParte(depois)) itens.splice(i, 1);
    else if (!antes && depois && ehVago(depois) && !naParte(depois)) itens.splice(i, 1);
    // Entra no lugar novo, cobrindo o que estava ali
    const q = arred(Math.max(0, Math.min(mapa.qn - 0.25, x.qn + anda)));
    const fim = Math.min(mapa.qn, arred(q + dur));
    const valia = itens.filter(y => y.qn < fim - JUNTO).at(-1);
    const temNoFim = itens.some(y => perto(y.qn, fim));
    itens = itens.filter(y => y.qn < q - JUNTO || y.qn > fim - JUNTO);
    itens.push({ ...x, qn: q, preso: prender(mapa, q) });
    const volta = valia || vazio;
    if (!temNoFim && fim < mapa.qn - JUNTO && volta && !igual(volta, x)) itens.push({ ...volta, id: novoId(), qn: fim, preso: prender(mapa, fim) });
    itens.sort((a, b) => a.qn - b.qn);
  }
  // Vazio antes de tudo não precisa existir
  while (itens.length && ehVago(itens[0])) itens.shift();
  aplicar(m, { [lista]: itens });
}

/** Apaga vários de uma vez (e os irmãos): acentos e toques somem; luz e telão deixam espaço vazio. */
export function apagarVarios(m, lista, itens, juntas) {
  if (solto(lista)) {
    const quem = new Set(itens.flatMap(item => irmaos(m, lista, item, juntas)));
    aplicar(m, { [lista]: m[lista].filter(x => !quem.has(x)) });
    return;
  }
  const { qn } = mapaDa(m);
  const quem = [...new Set(itens.flatMap(item => irmaos(m, lista, item, juntas)))];
  esvaziar(m, lista, quem.map(x => ({ qn: x.qn, fim: Math.min(qn, m[lista].find(y => y.qn > x.qn + JUNTO)?.qn ?? qn) })));
}

/**
 * O que foi copiado, pra colar noutro lugar: cada coisa com a distância `o` do começo da cópia.
 * Luz, telão e patch levam o tamanho (`dur`, até a próxima troca ou até `ate`); acentos e toques, a duração deles.
 */
export function copiar(m, { cues = [], acentos = [], telao = [], patches = [], toques = [] }, ate = Infinity) {
  const mapa = mapaDa(m);
  const todos = [...cues, ...acentos, ...telao, ...patches, ...toques];
  if (!todos.length) return null;
  const base = Math.min(...todos.map(x => x.qn));
  const campos = ({ id, qn, preso, ...resto }) => resto;
  const blocos = (lista, escolhidos) => [...escolhidos].sort((a, b) => a.qn - b.qn).map(x => {
    const fim = Math.min(mapa.qn, ate, m[lista].find(y => y.qn > x.qn + JUNTO)?.qn ?? mapa.qn);
    return { o: arred(x.qn - base), dur: arred(Math.max(0.125, fim - x.qn)), campos: campos(x) };
  });
  const soltos = escolhidos => [...escolhidos].sort((a, b) => a.qn - b.qn).map(a => ({ o: arred(a.qn - base), campos: campos(a) }));
  return { cues: blocos('cues', cues), telao: blocos('telao', telao), acentos: soltos(acentos), patches: blocos('patches', patches), toques: soltos(toques) };
}

/** A luz e os acentos de uma parte, como cópia que começa no começo dela (a luz que vale ali entra em 0). */
export const copiarParte = (m, parte) => trechoComoCopia(m, parte, 'cues', 'acentos');
/** O mesmo com a pedaleira: os patches e os toques da parte. */
export const copiarPedaleira = (m, parte) => trechoComoCopia(m, parte, 'patches', 'toques');

function trechoComoCopia(m, parte, listaTrocas, listaSoltos) {
  const campos = ({ id, qn, preso, ...resto }) => resto;
  const inicio = m[listaTrocas].filter(q => q.qn < parte.qn + JUNTO).at(-1);
  const trocas = [...(inicio ? [{ ...inicio, qn: parte.qn }] : []), ...m[listaTrocas].filter(q => q.qn > parte.qn + JUNTO && q.qn < parte.fim - JUNTO)];
  const soltos = m[listaSoltos].filter(a => a.qn >= parte.qn - 0.005 && a.qn < parte.fim - 0.005);
  if (!trocas.length && !soltos.length) return null;
  return {
    parte: true, // cola só dentro da parte de destino
    cues: [], telao: [], acentos: [], patches: [], toques: [],
    [listaTrocas]: trocas.map((q, i) => ({ o: arred(q.qn - parte.qn), dur: arred((trocas[i + 1]?.qn ?? parte.fim) - q.qn), campos: campos(q) })),
    [listaSoltos]: soltos.map(a => ({ o: arred(a.qn - parte.qn), campos: campos(a) }))
  };
}

/**
 * Cola a cópia a partir de qn (e nas partes iguais, com `juntas`). Luz, telão e patch cobrem o trecho que ocupam
 * e, no fim, volta o que valia ali; acento ou toque em cima de um igual não duplica.
 * Devolve os ids colados em qn, por lista.
 */
export function colar(m, qn, copia, juntas) {
  const mapa = mapaDa(m);
  const onde = lugares(mapa, arred(qn), juntas);
  const ids = { cues: [], acentos: [], telao: [], patches: [], toques: [] };
  for (const lista of ['cues', 'telao', 'patches']) {
    if (!copia[lista]?.length) continue;
    const igual = (a, b) => igualEm(lista, a, b);
    let itens = [...(m[lista] || [])];
    onde.forEach((l, k) => {
      const limite = copia.parte ? mapa.parteEm(l).fim : mapa.qn;
      for (const b of copia[lista]) {
        const q = arred(l + b.o);
        if (q > limite - 0.25) continue;
        const fim = Math.min(limite, arred(q + b.dur));
        const valia = itens.filter(y => y.qn < fim - JUNTO).at(-1);
        const temNoFim = itens.some(y => perto(y.qn, fim));
        itens = itens.filter(y => y.qn < q - JUNTO || y.qn > fim - JUNTO);
        const novo = { ...b.campos, id: novoId(), qn: q, preso: prender(mapa, q) };
        itens.push(novo);
        if (!k) ids[lista].push(novo.id);
        const volta = valia || (lista === 'patches' ? null : vagoDe(lista));
        if (volta && !temNoFim && fim < mapa.qn - JUNTO && !igual(volta, novo)) itens.push({ ...volta, id: novoId(), qn: fim, preso: prender(mapa, fim) });
        itens.sort((a, c) => a.qn - c.qn);
      }
    });
    while (itens.length && ehVago(itens[0])) itens.shift(); // vazio antes de tudo não precisa existir
    aplicar(m, { [lista]: itens });
  }
  for (const lista of ['acentos', 'toques']) {
    if (!copia[lista]?.length) continue;
    const itens = [...m[lista]];
    onde.forEach((l, k) => {
      const limite = copia.parte ? mapa.parteEm(l).fim : mapa.qn;
      for (const a of copia[lista]) {
        const q = arred(l + a.o);
        if (q > limite - 0.125) continue;
        const ja = itens.find(x => igualEm(lista, x, a.campos) && perto(x.qn, q));
        if (ja) { if (!k) ids[lista].push(ja.id); continue; }
        const novo = { ...a.campos, id: novoId(), qn: q, preso: prender(mapa, q) };
        itens.push(novo);
        if (!k) ids[lista].push(novo.id);
      }
    });
    aplicar(m, { [lista]: itens });
  }
  return ids;
}

/** Deixa uma parte (ou todas as iguais) sem luz, acentos nem telão. As outras não mudam. */
export function limparParte(m, parte, juntas) {
  const mapa = mapaDa(m);
  const partes = juntas ? iguais(mapa, parte) : [parte];
  const fora = x => !partes.some(p => x.qn >= p.qn - 0.005 && x.qn < p.fim - 0.005);
  aplicar(m, { acentos: m.acentos.filter(fora) });
  for (const lista of ['cues', 'telao']) esvaziar(m, lista, partes);
}

/** Deixa uma parte (ou todas as iguais) sem trocas nem toques da pedaleira: segue o patch de antes. */
export function limparPedaleiraDaParte(m, parte, juntas) {
  const partes = juntas ? iguais(mapaDa(m), parte) : [parte];
  aplicar(m, { toques: m.toques.filter(x => !partes.some(p => x.qn >= p.qn - 0.005 && x.qn < p.fim - 0.005)) });
  esvaziar(m, 'patches', partes);
}
