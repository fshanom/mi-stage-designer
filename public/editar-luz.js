// As edições da linha do tempo, sem tela: mexem nas cues e nos acentos de uma música.
// Com `juntas`, a mesma mudança vale pra todas as partes de mesmo nome (Refrão 1, Refrão 2…).
import { arred, mapaDa, posicionar, prender } from './mapa.js';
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
  const { cues, acentos } = posicionar({ ...m, ...mudanca });
  m.cues = cues;
  m.acentos = acentos;
}

const perto = (a, b) => Math.abs(a - b) < JUNTO;

/** O item e os equivalentes dele nas outras partes (mesma distância do começo, mesma cena ou tipo). */
export function irmaos(m, lista, item, juntas) {
  const onde = lugares(mapaDa(m), item.qn, juntas);
  const igual = x => ('tipo' in item ? x.tipo === item.tipo : x.cena === item.cena);
  return m[lista].filter(x => x === item || (igual(x) && onde.some(q => perto(q, x.qn))));
}

/** Põe uma cena a partir de qn (troca a que já começa ali). Devolve o id da cue de qn. */
export function porCena(m, qn, cena, juntas) {
  const mapa = mapaDa(m);
  const cues = m.cues.map(q => ({ ...q }));
  let id = null;
  for (const q of lugares(mapa, arred(qn), juntas)) {
    let cue = cues.find(c => perto(c.qn, q));
    if (cue) cue.cena = cena;
    else cues.push(cue = { id: novoId(), qn: q, preso: prender(mapa, q), cena });
    id ??= cue.id;
  }
  aplicar(m, { cues });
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

export function tirar(m, lista, item, juntas) {
  const quem = new Set(irmaos(m, lista, item, juntas));
  aplicar(m, { [lista]: m[lista].filter(x => !quem.has(x)) });
}

/** Leva o item pra outro lugar; os irmãos andam a mesma distância. Cue em cima de cue: fica a movida. */
export function mover(m, lista, item, qn, juntas) {
  const mapa = mapaDa(m);
  const anda = arred(qn) - item.qn;
  const quem = new Set(irmaos(m, lista, item, juntas));
  const movidos = m[lista].filter(x => quem.has(x)).map(x => {
    const q = arred(Math.max(0, Math.min(mapa.qn - 0.25, x.qn + anda)));
    return { ...x, qn: q, preso: prender(mapa, q) };
  });
  const ocupa = x => movidos.some(n => perto(n.qn, x.qn) && (lista === 'cues' || n.tipo === x.tipo));
  aplicar(m, { [lista]: [...m[lista].filter(x => !quem.has(x) && !ocupa(x)), ...movidos] });
}

/** Apaga a luz e os acentos de uma parte (ou de todas as iguais). */
export function limparParte(m, parte, juntas) {
  const mapa = mapaDa(m);
  const partes = juntas ? iguais(mapa, parte) : [parte];
  const fora = x => !partes.some(p => x.qn >= p.qn - 0.005 && x.qn < p.fim - 0.005);
  aplicar(m, { cues: m.cues.filter(fora), acentos: m.acentos.filter(fora) });
}
