// O visual do telão numa parte da música: o que pode ser guardado e como se chama.
// Usado pelo servidor e pela tela.
import { FOLGA_SEG } from './mapa.js';

export const FAIXAS_VISUAL = {
  scene: [0, 33], symmetry: [0, 2], density: [0.1, 4], intensity: [0, 4],
  haloStrength: [0, 2], grain: [0, 2], vignette: [0, 2], logoScale: [0.01, 3],
  loopDuration: [0.1, 600], loopBeats: [1, 128]
};
const TEXTOS = ['paletteId', 'logoMode', 'activeLogoId', 'logoStyle', 'logoMotion', 'textTitle', 'textSub'];
/** Onde fica a logo enquanto a letra está ligada: num canto (o selo), no meio (some quando entra a frase) ou nenhuma. */
export const LOGO_COM_LETRA = [
  ['canto-ie', 'Canto de baixo, à esquerda'], ['canto-id', 'Canto de baixo, à direita'],
  ['canto-se', 'Canto de cima, à esquerda'], ['canto-sd', 'Canto de cima, à direita'],
  ['meio', 'No meio (sai quando entra a frase)'], ['nenhuma', 'Sem logo']
];
export const CORES_VISUAL = ['bg', 'primary', 'secondary', 'accent', 'logo'];

/** Todos os campos: o visual de uma parte não pode depender do que estava na tela antes. */
export const VISUAL_PADRAO = {
  scene: 0, symmetry: 0, density: 1, intensity: 1, haloStrength: 0.75, grain: 0.38, vignette: 0.45, logoScale: 0.56,
  loopDuration: 12, loopBeats: 32, syncBpm: true,
  paletteId: 'funeral', logoMode: 'single', activeLogoId: 'mi-horizontal', logoStyle: 'solid', logoMotion: 'breathe',
  textTitle: '', textSub: '', logoLetra: 'canto-ie',
  colors: { bg: '#111314', primary: '#e8e3d1', secondary: '#6f6c64', accent: '#050606', logo: '#e8e3d1' }
};

export function completarVisual(c) {
  const r = { ...VISUAL_PADRAO, colors: { ...VISUAL_PADRAO.colors } };
  for (const [k, [min, max]] of Object.entries(FAIXAS_VISUAL)) {
    const n = Number(c?.[k]);
    if (c?.[k] !== undefined && c[k] !== null && Number.isFinite(n)) r[k] = Math.max(min, Math.min(max, n));
  }
  for (const k of ['scene', 'symmetry', 'loopBeats']) r[k] = Math.round(r[k]);
  for (const k of TEXTOS) if (typeof c?.[k] === 'string') r[k] = c[k].slice(0, 200);
  if (typeof c?.syncBpm === 'boolean') r.syncBpm = c.syncBpm;
  if (LOGO_COM_LETRA.some(([id]) => id === c?.logoLetra)) r.logoLetra = c.logoLetra;
  for (const k of CORES_VISUAL) if (/^#[0-9a-f]{6}$/i.test(c?.colors?.[k])) r.colors[k] = c.colors[k].toLowerCase();
  return r;
}

const MIDIA = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const EH_VIDEO = /\.(mp4|mov|m4v|webm)$/i;
const EH_IMAGEM = /\.(png|jpe?g|webp|gif|svg)$/i;

/** Como a imagem ou o vídeo se mexe no telão (a capa não fica parada). */
export const MOVIMENTOS = [
  ['parado', 'Parado'], ['deriva', 'Deriva lenta'], ['aproxima', 'Aproximar'], ['afasta', 'Afastar'],
  ['pulso', 'Pulsa na batida'], ['glitch', 'Glitch na batida']
];
const IDS_MOVIMENTO = MOVIMENTOS.map(([id]) => id);

/**
 * `vazio`: nada programado dali em diante (fica o visual da música).
 * { nome, vazio, preto, midia: { nome, tipo, cheia, escuro, movimento, cena }, config }
 * `cena` (0 a 1): a cena da parte desenhada por cima da imagem, clareando (o que é escuro nela some).
 */
export function limparVisual(v) {
  const arquivo = String(v?.midia?.nome || '');
  const midia = MIDIA.test(arquivo) && (EH_VIDEO.test(arquivo) || EH_IMAGEM.test(arquivo));
  const escuro = Number(v?.midia?.escuro);
  return {
    nome: String(v?.nome || '').slice(0, 60),
    vazio: Boolean(v?.vazio),
    preto: Boolean(v?.preto),
    midia: midia ? {
      nome: arquivo, tipo: EH_VIDEO.test(arquivo) ? 'video' : 'imagem', cheia: v.midia.cheia !== false,
      escuro: Number.isFinite(escuro) ? Math.max(0, Math.min(1, escuro)) : 0.3,
      movimento: IDS_MOVIMENTO.includes(v.midia.movimento) ? v.midia.movimento : 'parado',
      cena: Number.isFinite(Number(v.midia.cena)) ? Math.max(0, Math.min(1, Number(v.midia.cena))) : 0,
      // Cortado com a lâmina: o pedaço de depois continua daqui (segundos), não do começo do vídeo/movimento
      ...(Number(v.midia.inicio) > 0 && Number.isFinite(Number(v.midia.inicio)) ? { inicio: Math.min(86400, Number(v.midia.inicio)) } : {})
    } : null,
    config: completarVisual(v?.config)
  };
}

/** Como um trecho do telão entra, vindo do anterior. 'corte' = troca seca (não é guardado). */
export const TRANSICOES = [['corte', 'Corte seco'], ['fade', 'Fade'], ['glitch', 'Glitch'], ['varredura', 'Varredura'], ['flash', 'Flash']];
export const DURACOES_TRANSICAO = [[0.5, '½ batida'], [1, '1 batida'], [2, '2 batidas'], [4, '1 compasso']];
/** { tipo, batidas } ou null (corte seco). */
export function limparTransicao(t) {
  if (!t || !TRANSICOES.some(([id]) => id !== 'corte' && id === t.tipo)) return null;
  const n = Number(t.batidas);
  return { tipo: t.tipo, batidas: Number.isFinite(n) ? Math.max(0.25, Math.min(16, n)) : 1 };
}

/** Loop em batidas que dura perto do que o preset pedia em segundos (pra girar no tempo da música). */
export function batidasDoLoop(segundos, bpm) {
  const alvo = Math.max(1, (segundos || 12) * (bpm || 120) / 60);
  return Math.min(128, 2 ** Math.round(Math.log2(alvo)));
}

export const mesmoVisual = (a, b) => JSON.stringify(limparVisual(a)) === JSON.stringify(limparVisual(b));

export function nomeDoVisual(v, cenas = []) {
  if (v.vazio) return 'Visual da música';
  if (v.preto) return 'Preto';
  if (v.midia) return v.midia.nome.replace(/\.[^.]+$/, '');
  return v.nome || cenas.find(c => c.id === v.config.scene)?.name || 'Visual';
}

/** A troca de telão que vale em t segundos (null = antes da primeira ou num trecho vazio). Vêm em ordem. */
export function telaoEm(musica, t) {
  const achado = trechoEm(musica, t);
  return achado?.vazio ? null : achado;
}
/** O trecho que vale em t, mesmo o vazio (o visual da música). */
export function trechoEm(musica, t) {
  let achado = null;
  for (const v of musica?.telao || []) {
    if (v.tempo > t + FOLGA_SEG) break;
    achado = v;
  }
  return achado;
}
/**
 * Como se entra num trecho: a entrada dele; sem ela, a saída do anterior
 * (é assim que se sai pro preto ou pro vazio, que não costumam ter entrada).
 */
export function transicaoNaEmenda(lista, v) {
  if (v?.transicao) return v.transicao;
  const i = (lista || []).indexOf(v);
  return i > 0 ? lista[i - 1].saida || null : null;
}
