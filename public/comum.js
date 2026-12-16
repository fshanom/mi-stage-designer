// =====================================================================
// MI Stage Designer: o que o servidor e a interface usam igual.
// Perfis de refletor, cores de luz da identidade, efeitos e a conta que
// transforma uma cena em valores DMX. Sem estado, sem relógio: quem chama
// passa o tempo (em batidas) e recebe a luz.
// =====================================================================

// ---------- Canais ----------
export const TIPOS_CANAL = {
  dimmer: 'Dimmer',
  r: 'Vermelho',
  g: 'Verde',
  b: 'Azul',
  w: 'Branco',
  a: 'Âmbar',
  uv: 'UV',
  strobo: 'Strobo',
  fixo: 'Fixo'
};
const TIPOS_COR = new Set(['r', 'g', 'b', 'w', 'a', 'uv']);

// ---------- Perfis genéricos ----------
// canais: os que valem pro refletor inteiro (dimmer, strobo, modo…; num PAR, as cores também)
// segmentos × canaisSegmento: as células de uma ribalta/barra, logo depois dos canais acima
const fixo = (nome, valor = 0) => ({ tipo: 'fixo', nome, valor });
export const PERFIS_PADRAO = [
  { id: 'par-rgb-3', nome: 'PAR RGB · 3 canais', canais: ['r', 'g', 'b'] },
  { id: 'par-rgbw-4', nome: 'PAR RGBW · 4 canais', canais: ['r', 'g', 'b', 'w'] },
  { id: 'par-d-rgb-4', nome: 'PAR Dimmer + RGB · 4 canais', canais: ['dimmer', 'r', 'g', 'b'] },
  { id: 'par-d-rgbw-s-6', nome: 'PAR Dimmer + RGBW + Strobo · 6 canais', canais: ['dimmer', 'r', 'g', 'b', 'w', 'strobo'] },
  { id: 'par-d-rgbw-8', nome: 'PAR RGBW · 8 canais (Dimmer, RGBW, Strobo, Modo, Velocidade)', canais: ['dimmer', 'r', 'g', 'b', 'w', 'strobo', fixo('Modo'), fixo('Velocidade')] },
  { id: 'par-rgbwauv-6', nome: 'PAR RGBWA+UV · 6 canais', canais: ['r', 'g', 'b', 'w', 'a', 'uv'] },
  { id: 'par-d-rgbwauv-s-8', nome: 'PAR Dimmer + RGBWA+UV + Strobo · 8 canais', canais: ['dimmer', 'r', 'g', 'b', 'w', 'a', 'uv', 'strobo'] },
  { id: 'barra-rgb-3', nome: 'Ribalta RGB · 3 canais (barra inteira)', canais: ['r', 'g', 'b'] },
  { id: 'barra-4x-rgb-12', nome: 'Ribalta 4 segmentos RGB · 12 canais', canais: [], segmentos: 4, canaisSegmento: ['r', 'g', 'b'] },
  { id: 'barra-8x-rgb-24', nome: 'Ribalta 8 segmentos RGB · 24 canais', canais: [], segmentos: 8, canaisSegmento: ['r', 'g', 'b'] },
  { id: 'barra-8x-rgbw-32', nome: 'Ribalta 8 segmentos RGBW · 32 canais', canais: [], segmentos: 8, canaisSegmento: ['r', 'g', 'b', 'w'] },
  { id: 'barra-d-s-8x-rgb-26', nome: 'Ribalta Dimmer + Strobo + 8 seg. RGB · 26 canais', canais: ['dimmer', 'strobo'], segmentos: 8, canaisSegmento: ['r', 'g', 'b'] }
].map(p => ({ ...p, padrao: true }));

/** Deixa um perfil (padrão ou criado no app) no formato que o motor entende. */
export function normalizarPerfil(p) {
  const canal = c => {
    const tipo = typeof c === 'string' ? c : c?.tipo;
    if (!TIPOS_CANAL[tipo]) return null;
    if (tipo === 'fixo') {
      return { tipo, nome: String(c.nome || 'Fixo').slice(0, 30), valor: Math.max(0, Math.min(255, Math.round(Number(c.valor) || 0))) };
    }
    return { tipo };
  };
  const segmentos = Math.max(0, Math.min(64, Math.round(Number(p?.segmentos) || 0)));
  return {
    id: String(p?.id || ''),
    nome: String(p?.nome || 'Perfil sem nome').slice(0, 80),
    canais: (Array.isArray(p?.canais) ? p.canais : []).map(canal).filter(Boolean).slice(0, 64),
    segmentos,
    canaisSegmento: segmentos
      ? (Array.isArray(p?.canaisSegmento) ? p.canaisSegmento : []).map(canal).filter(c => c && TIPOS_COR.has(c.tipo)).slice(0, 8)
      : [],
    padrao: Boolean(p?.padrao)
  };
}

export function contarCanais(perfil) {
  const p = normalizarPerfil(perfil);
  return p.canais.length + p.segmentos * p.canaisSegmento.length;
}

/** Cada canal do refletor, na ordem do endereço: { tipo, celula (null = o refletor todo), valor } */
export function layoutDoPerfil(perfil) {
  const p = normalizarPerfil(perfil);
  const layout = p.canais.map(c => ({ tipo: c.tipo, celula: null, valor: c.valor ?? 0, nome: c.nome }));
  for (let s = 0; s < p.segmentos; s++) {
    for (const c of p.canaisSegmento) layout.push({ tipo: c.tipo, celula: s, valor: 0 });
  }
  return layout;
}

/** Os grupos de um refletor (aceita o formato antigo, de um grupo só). */
export function gruposDo(f) {
  if (Array.isArray(f?.grupos)) return f.grupos;
  return f?.grupo ? [f.grupo] : [];
}

/** Junta o patch com os perfis: o que o motor precisa de cada refletor. */
export function prepararFixtures(fixtures, perfis) {
  const porId = new Map([...PERFIS_PADRAO, ...(perfis || [])].map(p => [p.id, normalizarPerfil(p)]));
  return (fixtures || []).map(f => {
    const perfil = porId.get(f.perfil) || porId.get('par-rgb-3');
    const layout = layoutDoPerfil(perfil);
    const tiposCor = new Set(layout.filter(c => TIPOS_COR.has(c.tipo)).map(c => c.tipo));
    return {
      id: f.id,
      nome: f.nome,
      grupos: gruposDo(f),
      endereco: Math.max(1, Math.min(512, Math.round(Number(f.endereco) || 1))),
      perfil,
      layout,
      canais: layout.length,
      celulas: Math.max(1, perfil.segmentos),
      tiposCor,
      temDimmer: layout.some(c => c.tipo === 'dimmer')
    };
  });
}

/** Endereços que se sobrepõem ou passam do 512. */
export function problemasDoPatch(prontos) {
  const problemas = [];
  const dono = new Array(513).fill(null);
  for (const f of prontos) {
    const fim = f.endereco + f.canais - 1;
    if (fim > 512) problemas.push({ fixture: f.id, texto: `${f.nome} passa do canal 512 (vai até ${fim}).` });
    for (let ch = f.endereco; ch <= Math.min(fim, 512); ch++) {
      if (dono[ch] && dono[ch] !== f.id) {
        const outro = prontos.find(x => x.id === dono[ch]);
        problemas.push({ fixture: f.id, texto: `${f.nome} e ${outro?.nome || 'outro refletor'} usam o canal ${ch}.` });
        break;
      }
      dono[ch] = f.id;
    }
  }
  return problemas;
}

/** Próximo endereço livre depois do último refletor. */
export function proximoEndereco(prontos) {
  return prontos.reduce((max, f) => Math.max(max, f.endereco + f.canais), 1);
}

// ---------- Cores ----------
// Na luz, a cor define o tom e a intensidade define o brilho: cada cor é
// levada ao brilho máximo antes de ir pro refletor. Por isso o navy da
// Omissão vira um azul de palco, e não um quase apagado.

// Do manual (guia de identidade, seção 3)
export const CORES_LUZ = [
  { id: 'diagnostico', nome: 'Diagnóstico', desc: 'creme', hex: '#e8e3d1' },
  { id: 'branco', nome: 'Luz branca', desc: 'branco puro', hex: '#ffffff' },
  { id: 'anedonia', nome: 'Anedonia', desc: 'ardósia', hex: '#5d7093' },
  { id: 'omissao', nome: 'Omissão', desc: 'navy', hex: '#1f3358' },
  { id: 'ouro', nome: 'Ouro na mata', desc: 'ouro', hex: '#e0ad47' },
  { id: 'ocre', nome: 'Ocre', desc: 'ocre', hex: '#ae8039' },
  { id: 'terracota', nome: 'Terracota', desc: 'terracota', hex: '#d27c41' },
  { id: 'mata', nome: 'Mata', desc: 'verde musgo', hex: '#475f44' },
  { id: 'verde-profundo', nome: 'Verde profundo', desc: 'verde petróleo', hex: '#18433c' },
  { id: 'apagado', nome: 'Apagado', desc: 'sem luz', hex: '#000000' }
];

// Cores clássicas de palco, saturadas (pra quando a música pede cor forte)
export const CORES_PALCO = [
  { id: 'vermelho', nome: 'Vermelho', hex: '#ff0000' },
  { id: 'laranja', nome: 'Laranja', hex: '#ff5a00' },
  { id: 'ambar', nome: 'Âmbar', hex: '#ff9a00' },
  { id: 'amarelo', nome: 'Amarelo', hex: '#ffd800' },
  { id: 'verde', nome: 'Verde', hex: '#00ff2a' },
  { id: 'ciano', nome: 'Ciano', hex: '#00e5ff' },
  { id: 'azul', nome: 'Azul', hex: '#0040ff' },
  { id: 'congo', nome: 'Azul congo', hex: '#3a00ff' },
  { id: 'roxo', nome: 'Roxo', hex: '#8a00ff' },
  { id: 'magenta', nome: 'Magenta', hex: '#ff00c8' },
  { id: 'rosa', nome: 'Rosa', hex: '#ff6ea8' },
  { id: 'branco-quente', nome: 'Branco quente', hex: '#ffd9a0' },
  { id: 'branco-frio', nome: 'Branco frio', hex: '#dce8ff' }
];

/**
 * Lê uma cor digitada. Aceita #e8e3d1, e8e3d1, #abc, rgb(232, 227, 209) e 232 227 209.
 * Devolve '#rrggbb' (minúsculo) ou null.
 */
export function lerCor(texto) {
  const s = String(texto ?? '').trim().toLowerCase();
  let m = /^#?([0-9a-f]{6})$/.exec(s);
  if (m) return `#${m[1]}`;
  m = /^#?([0-9a-f]{3})$/.exec(s);
  if (m) return `#${[...m[1]].map(c => c + c).join('')}`;
  m = /^(?:rgb\s*\(\s*)?(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*\)?$/.exec(s);
  if (m) {
    const v = m.slice(1, 4).map(Number);
    if (v.every(x => x <= 255)) return `#${v.map(x => x.toString(16).padStart(2, '0')).join('')}`;
  }
  return null;
}

const cacheCor = new Map();
/** '#rrggbb' → luz linear [r, g, b] com o canal mais forte em 1 (preto = apagado). */
export function hexParaLuz(hex) {
  const chave = String(hex || '').toLowerCase();
  if (cacheCor.has(chave)) return cacheCor.get(chave);
  const m = /^#?([0-9a-f]{6})$/.exec(chave);
  let luz = [0, 0, 0];
  if (m) {
    const n = parseInt(m[1], 16);
    const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => v / 255);
    const max = Math.max(...rgb);
    if (max >= 0.04) luz = rgb.map(v => Math.pow(v / max, 2.2));
  }
  cacheCor.set(chave, luz);
  return luz;
}

/** Luz linear → '#rrggbb' pra mostrar na tela. */
export function luzParaHex(r, g, b) {
  const c = v => Math.round(Math.pow(Math.max(0, Math.min(1, v)), 1 / 2.2) * 255).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** Como uma cor sai no refletor (no brilho máximo). */
export function hexNaLuz(hex) {
  const [r, g, b] = hexParaLuz(hex);
  return luzParaHex(r, g, b);
}

// ---------- Efeitos ----------
export const RITMOS = [
  { v: 0.25, nome: '1/16' },
  { v: 0.5, nome: '1/8' },
  { v: 1, nome: '1 tempo' },
  { v: 2, nome: '2 tempos' },
  { v: 4, nome: '1 compasso' },
  { v: 8, nome: '2 compassos' },
  { v: 16, nome: '4 compassos' },
  { v: 32, nome: '8 compassos' }
];

export const GRUPOS_EFEITO = [
  { id: 'basico', nome: 'Básicos' },
  { id: 'movimento', nome: 'Movimento' },
  { id: 'cores', nome: 'Várias cores' },
  { id: 'textura', nome: 'Textura' }
];

// campos: o que aparece no editor pra cada efeito
// 'cores' = lista de cores · 'parado' = o ritmo tem a opção "Parado"
export const EFEITOS = {
  fixo: { grupo: 'basico', nome: 'Fixo', desc: 'Cor parada', campos: ['corA'] },
  respirar: { grupo: 'basico', nome: 'Respirar', desc: 'Sobe e desce devagar', campos: ['corA', 'ritmo', 'fundo', 'espalhar'] },
  pulso: { grupo: 'basico', nome: 'Pulso', desc: 'Acende na batida e apaga', campos: ['corA', 'corB', 'ritmo', 'fundo', 'espalhar'] },
  strobo: { grupo: 'basico', nome: 'Strobo', desc: 'Pisca no tempo', campos: ['corA', 'ritmo', 'duracao'] },
  perseguir: { grupo: 'movimento', nome: 'Perseguição', desc: 'A luz corre pelas células', campos: ['corA', 'corB', 'ritmo', 'fundo', 'rastro', 'direcao'] },
  encher: { grupo: 'movimento', nome: 'Encher', desc: 'Acende uma célula por vez até encher, depois esvazia', campos: ['corA', 'corB', 'ritmo', 'fundo', 'direcao'] },
  alternar: { grupo: 'movimento', nome: 'Alternar', desc: 'Par e ímpar trocam na batida', campos: ['corA', 'corB', 'ritmo'] },
  onda: { grupo: 'movimento', nome: 'Onda de cor', desc: 'Passa de uma cor pra outra', campos: ['corA', 'corB', 'ritmo', 'espalhar'] },
  ciclo: { grupo: 'cores', nome: 'Ciclo de cores', desc: 'Passa pelas cores da lista, uma de cada vez', campos: ['cores', 'ritmo', 'transicao', 'espalhar'] },
  gradiente: { grupo: 'cores', nome: 'Gradiente', desc: 'As cores da lista espalhadas pelas células, andando', campos: ['cores', 'ritmo', 'parado', 'direcao', 'espalhar'] },
  sorteio: { grupo: 'cores', nome: 'Cores sorteadas', desc: 'Cada célula pega uma cor da lista a cada ciclo', campos: ['cores', 'ritmo', 'transicao'] },
  arcoiris: { grupo: 'cores', nome: 'Arco-íris', desc: 'Todas as cores, girando', campos: ['ritmo', 'parado', 'direcao', 'espalhar', 'saturacao'] },
  faiscas: { grupo: 'textura', nome: 'Faíscas', desc: 'Células aleatórias piscam', campos: ['corA', 'corB', 'ritmo', 'fundo', 'densidade'] },
  tremular: { grupo: 'textura', nome: 'Tremular', desc: 'Oscila sem parar, como vela ou fogo', campos: ['corA', 'corB', 'ritmo', 'fundo'] },
  relampago: { grupo: 'textura', nome: 'Relâmpago', desc: 'Clarões soltos, como raio', campos: ['corA', 'corB', 'ritmo', 'fundo', 'densidade'] }
};

export function camadaPadrao(extra = {}) {
  return {
    alvo: 'todos',        // 'todos', o id de um grupo ou 'fx:<id>' (um refletor só)
    efeito: 'fixo',
    corA: '#e8e3d1',
    corB: '#000000',
    cores: ['#e0ad47', '#d27c41', '#5d7093'], // efeitos de várias cores
    ritmo: 1,             // em batidas (tempos); 0 = parado (gradiente, arco-íris)
    intensidade: 1,
    fundo: 0,             // brilho da cor B onde a A não está
    espalhar: 0.5,        // defasagem entre as células (0 = todas juntas)
    rastro: 1,            // perseguição: células acesas atrás da cabeça
    direcao: 'ida',       // ida | volta | vaivem
    duracao: 0.3,         // strobo: quanto do ciclo fica aceso
    densidade: 0.3,       // faíscas, relâmpago: quanto acontece
    transicao: 0.5,       // ciclo, sorteio: quanto do ciclo é passagem suave (0 = corte seco)
    saturacao: 1,         // arco-íris: 1 = cores puras, 0 = branco
    ordem: 'normal',      // normal | centro (espelhado a partir do meio)
    unidade: 'segmento',  // segmento (cada célula da ribalta) | refletor (o refletor inteiro)
    ...extra
  };
}

const frac = x => x - Math.floor(x);
const mod = (a, n) => ((a % n) + n) % n;
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const suave = t => t * t * (3 - 2 * t);
const num = (v, padrao) => (typeof v === 'number' && Number.isFinite(v) ? v : padrao);
function sorteio(a, b) {
  // Número fixo entre 0 e 1 pra cada (ciclo, célula): os sorteios não tremem entre quadros
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function ruido(t, semente) {
  // Ruído suave (0 a 1): duas camadas de "valores sorteados" ligados por curvas
  const camada = (x, s) => {
    const i = Math.floor(x);
    return sorteio(i, s) + (sorteio(i + 1, s) - sorteio(i, s)) * suave(x - i);
  };
  return 0.65 * camada(t, semente) + 0.35 * camada(t * 2.3 + 7.1, semente + 97);
}
/** Fase de algo que anda: ida (cresce), volta (decresce) ou vai e vem (0 → 1 → 0, suave). */
function andar(fase, direcao) {
  if (direcao === 'volta') return -fase;
  if (direcao === 'vaivem') return 0.5 - 0.5 * Math.cos(Math.PI * fase);
  return fase;
}
function hsvParaLuz(h, s, out) {
  const k = n => {
    const x = mod(n + h * 6, 6);
    return 1 - s * Math.max(0, Math.min(x, 4 - x, 1));
  };
  out[0] = Math.pow(k(5), 2.2);
  out[1] = Math.pow(k(3), 2.2);
  out[2] = Math.pow(k(1), 2.2);
  return out;
}
function misturar(c1, c2, k, nivel, out) {
  const l = nivel * nivel; // brilho percebido → luz
  out[0] = (c1[0] + (c2[0] - c1[0]) * k) * l;
  out[1] = (c1[1] + (c2[1] - c1[1]) * k) * l;
  out[2] = (c1[2] + (c2[2] - c1[2]) * k) * l;
  return out;
}

/**
 * Efeitos de duas cores: quanto de cada cor uma célula recebe agora, [a, b], de 0 a 1 (brilho percebido).
 * pos/tot: posição da célula na fila; idx: índice real (pros sorteios).
 */
function pesosAB(c, fase, bpm, pos, tot, idx) {
  const ritmo = Math.max(0.0625, num(c.ritmo, 1));
  const fundo = clamp01(num(c.fundo, 0));
  const desloc = tot > 1 ? clamp01(num(c.espalhar, 0.5)) * pos / tot : 0;
  switch (c.efeito) {
    case 'respirar': {
      const s = 0.5 - 0.5 * Math.cos(2 * Math.PI * (fase - desloc));
      return [fundo + (1 - fundo) * s, 0];
    }
    case 'pulso': {
      const k = Math.pow(1 - frac(fase - desloc), 3);
      return [k, fundo * (1 - k)];
    }
    case 'perseguir': {
      const n = Math.max(1, Math.round(tot));
      const passo = Math.floor(fase);
      let d;
      if (c.direcao === 'vaivem' && n > 1) {
        const ciclo = 2 * (n - 1);
        const q = mod(passo, ciclo);
        d = Math.abs((q <= n - 1 ? q : ciclo - q) - pos);
      } else {
        const cabeca = mod(passo, n);
        d = c.direcao === 'volta' ? mod(pos - (n - 1 - cabeca), n) : mod(cabeca - pos, n);
      }
      const rastro = Math.max(0, Math.round(num(c.rastro, 1)));
      const k = d === 0 ? 1 : d <= rastro ? 1 - d / (rastro + 1) : 0;
      return [k, fundo * (1 - k)];
    }
    case 'encher': {
      const n = Math.max(1, Math.round(tot));
      const passo = mod(Math.floor(fase), 2 * n);
      const p = c.direcao === 'volta' ? n - 1 - pos : pos;
      let aceso;
      if (passo < n) aceso = p <= passo;                       // enchendo
      else if (c.direcao === 'vaivem') aceso = p <= 2 * n - 1 - passo; // esvazia voltando
      else aceso = p > passo - n;                              // esvazia pelo mesmo lado
      return aceso ? [1, 0] : [0, fundo];
    }
    case 'alternar': {
      const liga = (Math.floor(fase) + pos) % 2 === 0;
      return liga ? [1, 0] : [0, 1];
    }
    case 'onda': {
      const s = 0.5 - 0.5 * Math.cos(2 * Math.PI * (fase - desloc));
      return [Math.sqrt(1 - s), Math.sqrt(s)]; // mistura linear da luz, sem buraco no meio
    }
    case 'strobo': {
      const periodo = ritmo * 60 / Math.max(20, bpm || 120);
      const aceso = Math.max(clamp01(num(c.duracao, 0.3)), 0.035 / periodo); // pelo menos um quadro DMX
      return [frac(fase) < aceso ? 1 : 0, 0];
    }
    case 'faiscas': {
      const ciclo = Math.floor(fase);
      const acende = sorteio(ciclo, idx) < clamp01(num(c.densidade, 0.3));
      const k = acende ? Math.pow(1 - frac(fase), 2) : 0;
      return [k, fundo * (1 - k)];
    }
    case 'relampago': {
      const ciclo = Math.floor(fase);
      if (sorteio(ciclo, 7) >= clamp01(num(c.densidade, 0.3))) return [0, fundo];
      const periodo = ritmo * 60 / Math.max(20, bpm || 120);
      const dt = (frac(fase) - sorteio(ciclo, 13) * 0.5) * periodo; // segundos desde o clarão
      let k = 0;
      if (dt >= 0) {
        if (dt < 0.05) k = 1;            // clarão
        else if (dt < 0.11) k = 0.12;    // respiro
        else if (dt < 0.16) k = 0.85;    // segundo clarão
        else k = 0.85 * Math.exp(-(dt - 0.16) * 7);
      }
      k *= 0.75 + 0.25 * sorteio(ciclo, idx + 31);
      return [k, fundo * (1 - k)];
    }
    default:
      return [1, 0];
  }
}

/** Quantos ciclos já passaram. De 1 compasso pra cima, conta compassos de verdade (5/4, 6/4…). */
const faseDe = (ritmo, x) => (ritmo >= 4 ? x.compassos * 4 : x.beat) / ritmo;

/** A luz de uma célula agora (linear, já com o brilho do efeito; falta só a intensidade da camada). */
function luzDaCelula(c, x, pos, tot, idx, out) {
  const ef = EFEITOS[c.efeito];
  const parado = ef?.campos.includes('parado') && num(c.ritmo, 1) <= 0;
  const ritmo = Math.max(0.0625, num(c.ritmo, 1));
  const fase = parado ? 0 : faseDe(ritmo, x);
  const espalhar = clamp01(num(c.espalhar, 0.5));
  const u = tot > 1 ? pos / tot : 0;
  const lista = x.lista;
  const n = lista.length;

  switch (c.efeito) {
    case 'ciclo': {
      if (!n) break;
      const f = fase + espalhar * u * n;
      const i0 = mod(Math.floor(f), n);
      const tr = clamp01(num(c.transicao, 0.5));
      const k = tr > 0 ? suave(clamp01((frac(f) - (1 - tr)) / tr)) : 0;
      return misturar(lista[i0], lista[(i0 + 1) % n], k, 1, out);
    }
    case 'gradiente': {
      if (!n) break;
      const g = mod((andar(fase, c.direcao) + u * espalhar) * n, n);
      const i0 = Math.floor(g);
      return misturar(lista[i0], lista[(i0 + 1) % n], suave(g - i0), 1, out);
    }
    case 'sorteio': {
      if (!n) break;
      const ciclo = Math.floor(fase);
      const antes = lista[Math.floor(sorteio(ciclo - 1, idx + 101) * n)];
      const agora = lista[Math.floor(sorteio(ciclo, idx + 101) * n)];
      const tr = clamp01(num(c.transicao, 0.5));
      const k = tr > 0 ? suave(clamp01(frac(fase) / tr)) : 1;
      return misturar(antes, agora, k, 1, out);
    }
    case 'arcoiris': {
      const h = mod(andar(fase, c.direcao) + u * espalhar, 1);
      return hsvParaLuz(h, clamp01(num(c.saturacao, 1)), out);
    }
    case 'tremular': {
      const s = ruido(fase * 4, idx * 13 + 5);
      const fundo = clamp01(num(c.fundo, 0));
      const B = x.B[0] + x.B[1] + x.B[2] > 0 ? x.B : x.A; // sem cor 2: só a A tremendo
      return misturar(B, x.A, s, fundo + (1 - fundo) * s, out);
    }
  }

  const [a, b] = pesosAB(c, fase, x.bpm, pos, tot, idx);
  const ka = a * a;
  const kb = b * b;
  out[0] = x.A[0] * ka + x.B[0] * kb;
  out[1] = x.A[1] * ka + x.B[1] * kb;
  out[2] = x.A[2] * ka + x.B[2] * kb;
  return out;
}

/** Os refletores que uma camada acende: 'todos', um grupo (id) ou um refletor só ('fx:<id>'). */
export function refletoresDoAlvo(alvo, fixtures) {
  if (!alvo || alvo === 'todos') return fixtures;
  if (alvo.startsWith('fx:')) return fixtures.filter(f => f.id === alvo.slice(3));
  return fixtures.filter(f => gruposDo(f).includes(alvo));
}

/** Ordem das células de uma camada (refletores do alvo em ordem de patch, e as células de cada um). */
function unidadesDaCamada(c, fixtures) {
  const alvo = refletoresDoAlvo(c.alvo, fixtures);
  const unidades = [];
  for (const f of alvo) {
    if (c.unidade === 'refletor') unidades.push({ f, cel: -1 });
    else for (let k = 0; k < f.celulas; k++) unidades.push({ f, cel: k });
  }
  return unidades;
}

/** Saída vazia (tudo apagado): { [fixtureId]: Float32Array(células × 3) } */
export function luzVazia(fixtures) {
  const saida = {};
  for (const f of fixtures) saida[f.id] = new Float32Array(f.celulas * 3);
  return saida;
}

/**
 * Calcula a luz de uma cena num instante.
 * As camadas são aplicadas na ordem: a de baixo na lista ganha nas células que ela pega.
 * beat: semínimas; compassos: a posição contada em compassos (sem ela, 4/4).
 */
export function renderizarCena(cena, fixtures, beat, bpm, saida = luzVazia(fixtures), compassos = beat / 4) {
  if (!cena) return saida;
  const cor = [0, 0, 0];
  for (const c of cena.camadas || []) {
    const unidades = unidadesDaCamada(c, fixtures);
    const n = unidades.length;
    if (!n) continue;
    const x = {
      beat,
      bpm,
      compassos,
      A: hexParaLuz(c.corA),
      B: hexParaLuz(c.corB),
      lista: (Array.isArray(c.cores) ? c.cores : []).map(hexParaLuz)
    };
    const intens = clamp01(num(c.intensidade, 1));
    const ki = intens * intens;
    const centro = c.ordem === 'centro';
    const tot = centro ? Math.ceil(n / 2) : n;
    for (let i = 0; i < n; i++) {
      const pos = centro ? Math.abs(i - (n - 1) / 2) - (n % 2 === 0 ? 0.5 : 0) : i;
      luzDaCelula(c, x, pos, tot, i, cor);
      let r = cor[0] * ki;
      let g = cor[1] * ki;
      let bl = cor[2] * ki;
      const max = Math.max(r, g, bl);
      if (max > 1) { r /= max; g /= max; bl /= max; }
      const { f, cel } = unidades[i];
      const arr = saida[f.id];
      if (!arr) continue;
      const de = cel < 0 ? 0 : cel;
      const ate = cel < 0 ? f.celulas : cel + 1;
      for (let k = de; k < ate; k++) {
        arr[k * 3] = r;
        arr[k * 3 + 1] = g;
        arr[k * 3 + 2] = bl;
      }
    }
  }
  return saida;
}

// Âmbar do LED (~590 nm) em luz linear, relativo ao vermelho
const AMBAR_VERDE = 0.55;

function corParaCanais(r, g, b, tipos) {
  let w = 0;
  let a = 0;
  if (tipos.has('w') && (tipos.has('r') || tipos.has('g') || tipos.has('b'))) {
    w = Math.min(r, g, b);
    r -= w; g -= w; b -= w;
  } else if (tipos.has('w')) {
    w = 0.2126 * r + 0.7152 * g + 0.0722 * b; // refletor só de branco: usa o brilho
  }
  if (tipos.has('a') && tipos.has('r')) {
    a = Math.min(r, g / AMBAR_VERDE);
    r -= a; g -= a * AMBAR_VERDE;
  }
  return { r, g, b, w, a, uv: 0 };
}

const byte = v => Math.round((v < 0 ? 0 : v > 1 ? 1 : v) * 255);

/** Escreve a luz de todos os refletores no universo DMX (Uint8Array de 512, canal 1 = índice 0). */
export function luzParaDmx(fixtures, luz, dmx) {
  dmx.fill(0);
  for (const f of fixtures) {
    const cel = luz[f.id];
    if (!cel) continue;
    // Refletor de uma célula com dimmer: o dimmer leva o brilho e as cores ficam cheias (mais resolução)
    let brilho = 1;
    let fator = 1;
    if (f.temDimmer && f.celulas === 1) {
      brilho = Math.max(cel[0], cel[1], cel[2]);
      fator = brilho > 0 ? 1 / brilho : 0;
    }
    const canaisCel = [];
    for (let k = 0; k < f.celulas; k++) {
      canaisCel.push(corParaCanais(cel[k * 3] * fator, cel[k * 3 + 1] * fator, cel[k * 3 + 2] * fator, f.tiposCor));
    }
    let media = null; // cor do refletor inteiro numa ribalta com canais de cor gerais
    for (let i = 0; i < f.layout.length; i++) {
      const addr = f.endereco - 1 + i;
      if (addr >= 512) break;
      const ch = f.layout[i];
      let v = 0;
      if (ch.tipo === 'fixo') v = ch.valor;
      else if (ch.tipo === 'strobo') v = 0; // strobo é feito pelo motor, o do refletor fica aberto
      else if (ch.tipo === 'dimmer') v = byte(brilho);
      else if (ch.celula !== null) v = byte(canaisCel[ch.celula][ch.tipo]);
      else {
        if (f.celulas === 1) v = byte(canaisCel[0][ch.tipo]);
        else {
          if (!media) {
            let r = 0, g = 0, b = 0;
            for (let k = 0; k < f.celulas; k++) { r += cel[k * 3]; g += cel[k * 3 + 1]; b += cel[k * 3 + 2]; }
            media = corParaCanais(r / f.celulas, g / f.celulas, b / f.celulas, f.tiposCor);
          }
          v = byte(media[ch.tipo]);
        }
      }
      dmx[addr] = v;
    }
  }
  return dmx;
}

/**
 * Fundo CSS que representa a cena (bolinha do botão, linha do tempo): a cor da primeira
 * camada acesa; nas de várias cores, um degradê com elas; no arco-íris, o círculo de cores.
 */
export function corDaCena(cena) {
  for (const c of cena?.camadas || []) {
    if (c.efeito === 'arcoiris') return 'conic-gradient(#ff0000, #ffd800, #00ff2a, #00e5ff, #0040ff, #ff00c8, #ff0000)';
    if (EFEITOS[c.efeito]?.campos.includes('cores')) {
      const acesas = (c.cores || []).filter(h => hexParaLuz(h).some(v => v > 0));
      if (acesas.length === 1) return acesas[0];
      if (acesas.length) return `linear-gradient(135deg, ${acesas.join(', ')})`;
      continue;
    }
    if (hexParaLuz(c.corA).some(v => v > 0)) return c.corA;
  }
  return '#24282a';
}

/** 'mm:ss.d' */
export function formatarTempo(seg) {
  if (!Number.isFinite(seg)) return '--:--';
  const s = Math.max(0, seg);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
}

/** Quantos tempos tem o compasso agora e em qual deles está (0 = o primeiro). */
export function batidaAtual(v) {
  const tocando = v.reaper.tocando || v.ensaio?.tocando;
  if (tocando && v.compasso) return { tempos: Math.min(16, v.compasso.num), tempo: v.compasso.tempo - 1 };
  return { tempos: 4, tempo: ((Math.floor(v.beat) % 4) + 4) % 4 };
}
