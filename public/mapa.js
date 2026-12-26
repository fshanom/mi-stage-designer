// O mapa de uma música: partes, compassos e andamento, vindos do Reaper pelo MI Playback.
// Usado pelo motor (servidor) e pela linha do tempo (tela), pra contarem sempre igual.
//
// Posições em semínimas (qn) e segundos a partir do começo da região. A luz é guardada em
// semínimas e presa à parte: mudou o BPM ou moveu o marker no Reaper, ela vai junto.

export const arred = v => Math.round(v * 1000) / 1000 || 0;

export const nomeBase = nome => String(nome || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
  .replace(/[\s.#-]*\d+$/, '').replace(/\s+/g, ' ') || '';

/** Região do setlist (posições do projeto) → mapa guardado na música. null = MI Playback antigo. */
export function mapaDaRegiao(r) {
  if (!Array.isArray(r?.tempo) || !r.tempo.length || !Array.isArray(r.qn) || !Array.isArray(r.seg)) return null;
  const [q0, q1] = r.qn;
  const [s0, s1] = r.seg;
  return limparMapa({
    qn: q1 - q0,
    dur: s1 - s0,
    tempo: r.tempo.map(([q, s, bpm]) => [q - q0, s - s0, bpm]),
    compassos: (r.compassos || []).map(([q, n, d]) => [q - q0, n, d]),
    partes: (r.partes || []).map(p => ({ guid: p.guid || null, nome: p.nome, qn: p.qn - q0 }))
  });
}

const finito = v => Number.isFinite(v);

/** Confere um mapa (do disco, da tela ou do Reaper). Devolve null se não der pra usar. */
export function limparMapa(m) {
  if (!finito(m?.qn) || !finito(m?.dur) || m.qn <= 0 || m.dur <= 0 || !Array.isArray(m.tempo)) return null;
  const tempo = [];
  for (const p of m.tempo.slice(0, 500)) {
    if (!Array.isArray(p) || !p.every(finito) || !(p[2] > 0)) continue;
    const ult = tempo[tempo.length - 1];
    if (ult && (p[0] <= ult[0] || p[1] <= ult[1])) continue;
    tempo.push([arred(p[0]), arred(p[1]), arred(p[2])]);
  }
  if (!tempo.length) return null;
  const compassos = [];
  for (const c of (Array.isArray(m.compassos) ? m.compassos : []).slice(0, 2000)) {
    if (!Array.isArray(c) || !c.every(finito) || c[1] < 1 || c[1] > 64 || c[2] < 1 || c[2] > 64) continue;
    if (compassos.length && c[0] <= compassos[compassos.length - 1][0]) continue;
    compassos.push([arred(c[0]), Math.round(c[1]), Math.round(c[2])]);
  }
  if (!compassos.length) compassos.push([0, 4, 4]);
  const partes = (Array.isArray(m.partes) ? m.partes : []).slice(0, 200)
    .filter(p => finito(p?.qn) && p.qn >= -0.1 && p.qn < m.qn)
    .map(p => ({ guid: typeof p.guid === 'string' ? p.guid.slice(0, 64) : null, nome: String(p.nome || '').trim().slice(0, 80), qn: Math.max(0, arred(p.qn)) }))
    .sort((a, b) => a.qn - b.qn);
  return { qn: arred(m.qn), dur: arred(m.dur), tempo, compassos, partes };
}

/** Converte pelos pontos: linha reta entre um e outro, e o BPM do último dali em diante. */
function converter(pontos, v, de, para) {
  let i = pontos.length - 1;
  while (i > 0 && pontos[i][de] > v) i--;
  const a = pontos[i];
  const b = pontos[i + 1];
  if (b && v > a[de]) return a[para] + (v - a[de]) * (b[para] - a[para]) / (b[de] - a[de]);
  const fator = para === 1 ? 60 / a[2] : a[2] / 60;
  return a[para] + (v - a[de]) * fator;
}
export const segDosPontos = (pontos, qn) => converter(pontos, qn, 0, 1);
export const qnDosPontos = (pontos, seg) => converter(pontos, seg, 1, 0);

const prontos = new WeakMap();

/**
 * O mapa pronto pra usar. Sem o do Reaper (música cadastrada à mão), monta um 4/4 com o BPM dela.
 * `dur` só vale nesse caso.
 */
export function mapaDa(musica, dur = null) {
  const base = musica.mapa;
  if (base && prontos.has(base)) return prontos.get(base);
  const tempo = base?.tempo || [[0, musica.offset || 0, musica.bpm || 120]];
  const segDe = qn => segDosPontos(tempo, qn);
  const qnDe = seg => qnDosPontos(tempo, seg);
  const ultima = Math.max(0, ...(musica.cues || []).map(q => q.tempo || 0));
  const total = base ? base.qn : Math.max(16, Math.ceil(qnDe(dur || Math.max(180, ultima + 30)) / 4) * 4);
  const trocas = base?.compassos || [[0, 4, 4]];

  // Todos os compassos, um por um: { n, qn, fim, num, den, novo }
  const barras = [];
  trocas.forEach(([qn, num, den], i) => {
    const fim = Math.min(total, trocas[i + 1]?.[0] ?? total);
    const tam = num * 4 / den;
    for (let q = qn, k = 0; q < fim - 0.01 && barras.length < 4000; q += tam, k++) {
      const antes = barras[barras.length - 1];
      barras.push({
        n: barras.length + 1, qn: arred(q), fim: arred(Math.min(fim, q + tam)), num, den,
        novo: k === 0 && (!antes || antes.num !== num || antes.den !== den)
      });
    }
  });

  // As partes com começo e fim. O que vem antes da primeira também é uma parte (sem marker).
  const marcadas = base?.partes || [];
  const partes = marcadas.map((p, i) => ({ ...p, nome: p.nome || `Parte ${i + 1}`, marker: true }));
  if (!partes.length || partes[0].qn > 0.05) partes.unshift({ guid: null, nome: partes.length ? 'Começo' : 'Música inteira', qn: 0, marker: false });
  const vezes = new Map();
  partes.forEach((p, i) => {
    p.i = i;
    p.fim = partes[i + 1]?.qn ?? total;
    p.base = nomeBase(p.nome);
    p.vez = (vezes.get(p.base) || 0) + 1;
    vezes.set(p.base, p.vez);
  });

  const barraEm = qn => {
    let a = 0;
    let b = barras.length - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (barras[m].qn <= qn + 1e-6) a = m; else b = m - 1; }
    return barras[a];
  };

  const mapa = {
    doReaper: Boolean(base), qn: total, dur: base ? base.dur : segDe(total), tempo, trocas, barras, partes, segDe, qnDe, barraEm,
    bpmEm(qn) {
      let i = tempo.length - 1;
      while (i > 0 && tempo[i][0] > qn + 1e-6) i--;
      return tempo[i][2];
    },
    parteEm(qn) {
      let achada = partes[0];
      for (const p of partes) if (p.qn <= qn + 0.005) achada = p;
      return achada;
    },
    /** { n, tempo, num, den }: compasso e tempo dentro dele, contando do 1. */
    compassoEm(qn) {
      const b = barraEm(qn);
      return { n: b.n, tempo: Math.max(1, Math.floor((qn - b.qn) * b.den / 4 + 1e-3) + 1), num: b.num, den: b.den };
    },
    /** Posição contada em compassos (3.5 = meio do 4º), pros efeitos de 1 compasso ou mais. */
    emCompassos(qn) {
      const b = barraEm(qn);
      return b.n - 1 + (qn - b.qn) / (b.num * 4 / b.den);
    },
    /** A batida mais perto (a grade recomeça em cada compasso). passo: frações da batida. */
    encaixar(qn, passo = 1) {
      const b = barraEm(Math.max(0, qn));
      const grao = 4 / b.den * passo;
      return arred(Math.max(0, Math.min(b.fim, b.qn + Math.round((qn - b.qn) / grao) * grao)));
    }
  };
  if (base) prontos.set(base, mapa);
  return mapa;
}

const tamBarra = (mapa, i) => {
  const b = mapa.barras[Math.min(i, mapa.barras.length - 1)];
  return i < mapa.barras.length - 1 ? b.fim - b.qn : b.num * 4 / b.den; // o último pode estar cortado pelo fim da região
};

/** Onde acaba algo que começa em qn e dura n 'compassos' (cada um com o seu tamanho) ou 'batidas'. */
export function fimDoTamanho(mapa, qn, n, unidade) {
  const b = mapa.barraEm(qn);
  let resta = Math.max(0, Math.min(4000, n));
  if (unidade === 'batidas') return arred(qn + resta * 4 / b.den);
  let fim = qn;
  for (let i = b.n - 1; resta > 1e-6; i++, resta--) fim += Math.min(1, resta) * tamBarra(mapa, i);
  return arred(fim);
}

/** O contrário: quantos compassos ou batidas cabem em `dur` semínimas a partir de qn. */
export function tamanhoDe(mapa, qn, dur, unidade) {
  const b = mapa.barraEm(qn);
  if (unidade === 'batidas') return dur * b.den / 4;
  let n = 0;
  for (let i = b.n - 1; ; i++, n++) {
    const tam = tamBarra(mapa, i);
    if (dur < tam - 1e-3) return n + Math.max(0, dur) / tam;
    dur -= tam;
  }
}

/** O que mudou nas partes entre dois mapas, pra contar na tela depois de ler do Reaper. */
export function textoMudancas(antes, depois) {
  if (!depois) return null;
  const a = antes?.partes || [];
  const d = depois.partes;
  const par = p => a.find(x => (p.guid ? x.guid === p.guid : x.nome === p.nome && x.qn === p.qn));
  const novas = d.filter(p => !par(p)).length;
  const sairam = a.length - (d.length - novas);
  const movidas = d.filter(p => par(p) && Math.abs(par(p).qn - p.qn) > 0.005).length;
  const nomes = d.filter(p => par(p) && par(p).nome !== p.nome).length;
  const n = (q, um, varios) => (q > 0 ? `${q} ${q === 1 ? um : varios}` : '');
  const mudou = [n(novas, 'parte nova', 'partes novas'), n(movidas, 'movida', 'movidas'), n(nomes, 'renomeada', 'renomeadas'), n(sairam, 'apagada', 'apagadas')].filter(Boolean);
  const tempo = antes && JSON.stringify([antes.tempo, antes.compassos, antes.qn]) !== JSON.stringify([depois.tempo, depois.compassos, depois.qn]);
  if (tempo) mudou.push('compassos ou BPM atualizados');
  if (mudou.length) return `Do Reaper: ${mudou.join(', ')}`;
  return d.length ? `Já estava em dia: ${n(d.length, 'parte', 'partes')}` : 'Nenhum marker dentro da região dessa música';
}

/** Segundos de tolerância: os tempos são guardados em milésimos, e o cursor parado no marker tem que pegar a parte dele. */
export const FOLGA_SEG = 0.002;

// Entre as batidas: as frações que a grade usa (colcheia, semicolcheia, fusa e tercinas)
const FRACOES = { '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾', '1/6': '⅙', '5/6': '⅚', '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞' };
/** "12.3" = compasso 12, tempo 3; fora da batida, com a fração dela: "12.3+½". */
export function textoCompasso(mapa, qn) {
  const c = mapa.compassoEm(qn);
  const b = mapa.barraEm(qn);
  const resto = (qn - b.qn) * b.den / 4 - (c.tempo - 1); // 0..1 da batida
  if (resto > 0.01 && resto < 0.99) {
    for (const d of [2, 3, 4, 6, 8]) {
      const k = Math.round(resto * d);
      if (Math.abs(resto * d - k) < 0.03 && FRACOES[`${k}/${d}`]) return `${c.n}.${c.tempo}+${FRACOES[`${k}/${d}`]}`;
    }
  }
  return `${c.n}.${c.tempo}`;
}

/** Prende uma posição à parte em que ela está (null = fora de qualquer marker). */
export function prender(mapa, qn) {
  const p = mapa.parteEm(qn);
  if (!p?.marker) return null;
  return { guid: p.guid, nome: p.base, vez: p.vez, desloc: arred(qn - p.qn) };
}

/** A parte onde algo está preso: pelo GUID do marker e, se não tiver, pelo nome e a vez. */
export function acharParte(mapa, a) {
  return (a.guid && mapa.partes.find(p => p.guid === a.guid))
    || mapa.partes.find(p => p.marker && p.base === a.nome && p.vez === a.vez)
    || null;
}

/**
 * Põe cues, acentos e telão no lugar certo do mapa atual: segue a parte, refaz os segundos e ordena.
 * Parte apagada no Reaper: a luz fica onde estava (e volta a seguir se o marker voltar).
 */
export function posicionar(musica) {
  const mapa = mapaDa(musica);
  const lugar = item => {
    let qn = finito(item.qn) ? item.qn : mapa.qnDe(item.tempo || 0);
    let preso = item.preso || null;
    const parte = preso && acharParte(mapa, preso);
    if (parte) {
      qn = parte.qn + preso.desloc;
      preso = { guid: parte.guid, nome: parte.base, vez: parte.vez, desloc: preso.desloc };
    } else if (!preso) preso = prender(mapa, qn);
    qn = arred(qn);
    return { ...item, qn, tempo: Math.max(0, arred(mapa.segDe(qn))), preso };
  };
  const comFim = item => {
    const x = lugar(item);
    return { ...x, fim: arred(mapa.segDe(x.qn + x.dur)) };
  };
  const ordem = (a, b) => a.qn - b.qn;
  return {
    ...musica,
    cues: (musica.cues || []).map(lugar).sort(ordem),
    acentos: (musica.acentos || []).map(comFim).sort(ordem),
    telao: (musica.telao || []).map(lugar).sort(ordem),
    patches: (musica.patches || []).map(lugar).sort(ordem), // pedaleira
    toques: (musica.toques || []).map(comFim).sort(ordem)
  };
}
