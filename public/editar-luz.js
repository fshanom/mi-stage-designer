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
  const { cues, acentos, telao } = posicionar({ ...m, ...mudanca });
  Object.assign(m, { cues, acentos, telao });
}

const perto = (a, b) => Math.abs(a - b) < JUNTO;

/** O item e os equivalentes dele nas outras partes (mesma distância do começo, mesma cena, tipo ou visual). */
export function irmaos(m, lista, item, juntas) {
  const onde = lugares(mapaDa(m), item.qn, juntas);
  const igual = x => (lista === 'telao' ? mesmoVisual(x, item) : lista === 'acentos' ? x.tipo === item.tipo : x.cena === item.cena);
  return m[lista].filter(x => x === item || (igual(x) && onde.some(q => perto(q, x.qn))));
}

/** Põe uma cena a partir de qn (troca a que já começa ali). Devolve o id da cue de qn. */
export const porCena = (m, qn, cena, juntas) => porTroca(m, 'cues', qn, { cena }, juntas);
export const porVisual = (m, qn, visual, juntas) => porTroca(m, 'telao', qn, visual, juntas);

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

export function porAcento(m, qn, tipo, dur, juntas) {
  const mapa = mapaDa(m);
  const acentos = [...m.acentos];
  let id = null;
  for (const q of lugares(mapa, arred(qn), juntas)) {
    if (acentos.some(a => a.tipo === tipo && perto(a.qn, q))) continue;
    const novo = { id: novoId(), tipo, qn: q, dur, preso: prender(mapa, q) };
    acentos.push(novo);
    id ??= novo.id;
  }
  aplicar(m, { acentos });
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
  if (lista === 'acentos') {
    aplicar(m, { acentos: m.acentos.map(x => (quem.includes(x) ? { ...x, dur: arred(Math.max(0.125, fimDe(x) - x.qn)) } : x)) });
    return;
  }
  const igual = (a, b) => (lista === 'telao' ? mesmoVisual(a, b) : a.cena === b.cena);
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

/** O que fica num trecho sem nada: sem luz, ou o visual da música no telão. */
export const vagoDe = lista => (lista === 'telao' ? limparVisual({ vazio: true }) : { cena: null });
export const ehVago = x => x.vazio === true || x.cena === null;

/** Deixa vazios os trechos { qn, fim } da luz ou do telão. O que valia no fim continua dali em diante. */
function esvaziar(m, lista, trechos) {
  const mapa = mapaDa(m);
  let itens = [...(m[lista] || [])];
  for (const { qn, fim } of trechos) {
    const valia = itens.filter(x => x.qn < fim - JUNTO).at(-1);
    if (!valia) continue; // já não tinha nada
    const continua = fim < mapa.qn - JUNTO && !itens.some(x => perto(x.qn, fim));
    itens = itens.filter(x => x.qn < qn - JUNTO || x.qn > fim - JUNTO);
    itens.push({ id: novoId(), qn, preso: prender(mapa, qn), ...vagoDe(lista) });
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

/** Leva o item pra outro lugar; os irmãos andam a mesma distância. Troca em cima de troca: fica a movida. */
export function mover(m, lista, item, qn, juntas) {
  const mapa = mapaDa(m);
  const anda = arred(qn) - item.qn;
  const quem = new Set(irmaos(m, lista, item, juntas));
  const movidos = m[lista].filter(x => quem.has(x)).map(x => {
    const q = arred(Math.max(0, Math.min(mapa.qn - 0.25, x.qn + anda)));
    return { ...x, qn: q, preso: prender(mapa, q) };
  });
  const ocupa = x => movidos.some(n => perto(n.qn, x.qn) && (lista !== 'acentos' || n.tipo === x.tipo));
  aplicar(m, { [lista]: [...m[lista].filter(x => !quem.has(x) && !ocupa(x)), ...movidos] });
}

/** Deixa uma parte (ou todas as iguais) sem luz, acentos nem telão. As outras não mudam. */
export function limparParte(m, parte, juntas) {
  const mapa = mapaDa(m);
  const partes = juntas ? iguais(mapa, parte) : [parte];
  const fora = x => !partes.some(p => x.qn >= p.qn - 0.005 && x.qn < p.fim - 0.005);
  aplicar(m, { acentos: m.acentos.filter(fora) });
  for (const lista of ['cues', 'telao']) esvaziar(m, lista, partes);
}
