// A pedaleira na interface: nomes, presets, o que está na saída e os blocos das faixas Patch e Toques.
// O app só sabe o que mandou: a GP-200 não confirma. Por isso a tela diz "mandado", nunca "trocou".
import { api, esc, estado, toast } from './base.js';
import { icone } from './icones.js';
import { MODULOS, VALORES } from './gp200.js';
import { textoCompasso } from './mapa.js';

const NOMES_MODULO = {
  PRE: 'Pré', DST: 'Distorção', AMP: 'Amplificador', NR: 'Noise gate', CAB: 'Caixa',
  EQ: 'Equalizador', MOD: 'Modulação', DLY: 'Delay', RVB: 'Reverb', WAH: 'Wah'
};
const NOMES_VALOR = { volume: 'Volume', expressao: 'Expressão', knob1: 'Knob 1', knob2: 'Knob 2', knob3: 'Knob 3' };

export const presets = () => estado.dados?.pedaleira || [];
export const presetPorId = id => presets().find(p => p.id === id) || null;
export const nomeDoPreset = id => (id === null ? 'Sem troca' : presetPorId(id)?.nome || 'Preset apagado');
/** Cada preset tem uma cor fixa, pela ordem da lista. */
export function corDoPreset(id) {
  const i = presets().findIndex(p => p.id === id);
  return i < 0 ? '#3a3f42' : `hsl(${(205 + i * 137.5) % 360} 34% 46%)`;
}

/** A última troca até qn (null = nenhuma ainda). */
export const patchEm = (m, qn) => m.patches.filter(p => p.qn <= qn + 0.05).at(-1) || null;

// ---------- Toques ----------
/** 'ctrl:1' ↔ { tipo: 'ctrl', alvo: 1 } */
export const chaveDoAlvo = t => `${t.tipo}:${t.alvo}`;
function lerAlvo(chave) {
  const [tipo, alvo] = String(chave).split(':');
  return { tipo, alvo: tipo === 'ctrl' ? Number(alvo) : alvo };
}
/** Um toque novo desse alvo. Valor começa parado no meio: nada de volume no zero por engano. */
export function toqueNovo(chave) {
  const alvo = lerAlvo(chave);
  return alvo.tipo === 'valor' ? { ...alvo, de: 50, ate: 50 } : { ...alvo, liga: true };
}
/** O que muda num toque que passa a mexer noutra coisa (o undefined tira o campo que não serve mais). */
export function trocarAlvo(toque, chave) {
  const novo = toqueNovo(chave);
  if (novo.tipo === 'valor') return { ...novo, de: toque.de ?? 50, ate: toque.ate ?? 50, liga: undefined };
  return { ...novo, liga: toque.liga ?? true, de: undefined, ate: undefined };
}
/** O nome que esse preset dá pro CTRL ou knob ('' se nenhum). */
function nomeNoPreset(t, preset) {
  if (!preset) return '';
  if (t.tipo === 'ctrl') return preset.ctrl[t.alvo - 1] || '';
  return t.tipo === 'valor' && /^knob\d$/.test(t.alvo) ? preset.knobs[Number(t.alvo.slice(4)) - 1] || '' : '';
}
const nomeDoAlvo = t => (t.tipo === 'ctrl' ? `CTRL ${t.alvo}` : t.tipo === 'modulo' ? NOMES_MODULO[t.alvo] : NOMES_VALOR[t.alvo]);
/** Curto, pro bloco: o nome que o preset dá, ou o da pedaleira. */
export function nomeDoToque(t, preset) {
  const nome = nomeNoPreset(t, preset) || nomeDoAlvo(t);
  return t.tipo === 'valor' ? `${nome} ${t.de === t.ate ? t.de : `${t.de}→${t.ate}`}` : t.liga ? nome : `${nome} desliga`;
}
export function htmlAlvos(atual, preset = null) {
  const op = t => {
    const proprio = nomeNoPreset(t, preset);
    return `<option value="${chaveDoAlvo(t)}"${chaveDoAlvo(t) === atual ? ' selected' : ''}>${esc(nomeDoAlvo(t))}${proprio ? `: ${esc(proprio)}` : ''}</option>`;
  };
  return `<optgroup label="Botões">${[1, 2, 3, 4].map(alvo => op({ tipo: 'ctrl', alvo })).join('')}</optgroup>
    <optgroup label="Módulos">${MODULOS.map(alvo => op({ tipo: 'modulo', alvo })).join('')}</optgroup>
    <optgroup label="Valores">${VALORES.map(alvo => op({ tipo: 'valor', alvo })).join('')}</optgroup>`;
}

// ---------- As faixas ----------
/** x: qn → px. marca: item → ' sel', ' irmao' ou ''. */
export function htmlPatches(m, mapa, x, marca) {
  const primeiro = m.patches[0]?.qn ?? mapa.qn;
  const vazio = m.patches.length ? '' : presets().length ? 'Clique duplo aqui põe uma troca de patch' : 'Cria os presets em Ajustes → Pedaleira';
  return (primeiro > 0.05 ? `<span class="lt-vazio" style="left:0;width:${x(Math.min(primeiro, mapa.qn))}px">${vazio}</span>` : '')
    + m.patches.map((p, i) => {
      const fim = Math.min(mapa.qn, m.patches[i + 1]?.qn ?? mapa.qn);
      if (fim <= p.qn) return '';
      const preset = presetPorId(p.preset);
      const nome = nomeDoPreset(p.preset);
      const falta = p.preset !== null && !preset?.patch; // apagado ou sem o patch: nada é mandado
      return `<button class="lt-bloco${marca(p)}${p.preset === null ? ' vago' : ''}${falta ? ' falta' : ''}" data-patch="${esc(p.id)}" style="left:${x(p.qn)}px;width:${x(fim - p.qn)}px${p.preset === null ? '' : `;background:${corDoPreset(p.preset)}`}" title="${esc(nome)}${preset?.patch ? ` (${preset.patch})` : falta ? ': sem patch, nada é mandado' : ''} · compasso ${textoCompasso(mapa, p.qn)}"><span class="lt-pega" title="Arrastar a troca"></span><span class="lt-etiqueta">${esc(nome)}</span></button>`;
    }).join('');
}

/** Em que fila cada toque fica, pra um não cobrir o outro: Map id → fila, e quantas são. */
function filasDosToques(toques, larguraMin) {
  const livre = [];
  const filas = new Map();
  for (const t of toques) {
    let k = livre.findIndex(q => q <= t.qn + 0.001);
    if (k < 0) k = livre.length < 3 ? livre.length : livre.indexOf(Math.min(...livre));
    livre[k] = t.qn + Math.max(t.dur, larguraMin);
    filas.set(t.id, k);
  }
  return { filas, n: Math.max(1, livre.length) };
}
export function htmlToques(m, mapa, p, marca) {
  const lista = m.toques.filter(t => t.qn < mapa.qn);
  if (!lista.length) return '<span class="lt-vazio">Clique põe um toque: CTRL, módulo ou valor</span>';
  const { filas, n } = filasDosToques(lista, 16 / p);
  return lista.map(t => {
    const preset = presetPorId(patchEm(m, t.qn)?.preset);
    const nome = nomeDoToque(t, preset);
    const k = filas.get(t.id);
    const lugar = n > 1 ? `top:${(k * 100 / n).toFixed(1)}%;bottom:${(100 - (k + 1) * 100 / n).toFixed(1)}%;` : '';
    return `<button class="lt-acento lt-toque ${t.tipo}${t.liga === false ? ' desliga' : ''}${n > 1 ? ' fino' : ''}${marca(t)}" data-toque="${esc(t.id)}" style="${lugar}left:${(t.qn * p).toFixed(1)}px;width:${Math.max(16, t.dur * p).toFixed(1)}px" title="${esc(nomeDoAlvo(t))}: ${esc(nome)} · compasso ${textoCompasso(mapa, t.qn)} · arraste as pontas pra mudar o começo e o fim"><span class="lt-ac-borda ini" data-ac-borda="ini" title="Arrastar o começo"></span><span class="lt-toque-nome">${esc(nome)}</span><span class="lt-ac-borda fim" data-ac-borda="fim" title="Arrastar o fim"></span></button>`;
  }).join('');
}

// ---------- O painel de baixo ----------
export function htmlPresets(atual, { teclas = true } = {}) {
  return presets().map((p, i) => `<button class="chip-btn${p.id === atual ? ' active' : ''}" data-l="preset" data-v="${esc(p.id)}" title="${p.patch ? `Patch ${p.patch}` : 'Sem o patch da pedaleira: nada é mandado'}"><span class="bolinha" style="background:${corDoPreset(p.id)}"></span>${esc(p.nome)}${teclas && i < 10 ? ` <kbd>${(i + 1) % 10}</kbd>` : ''}</button>`).join('')
    || '<span class="dica">Nenhum preset ainda.</span> <button class="btn secundario sm" data-ir="ajustes">Criar em Ajustes</button>';
}
export function htmlToque(t, preset) {
  const valor = campo => `<input class="campo sm num" type="number" min="0" max="100" step="1" data-l="toque-valor" data-campo="${campo}" value="${t[campo]}" aria-label="${campo === 'de' ? 'Valor no começo' : 'Valor no fim'}" />`;
  return `<label class="lt-campo">O quê <select class="campo sm" data-l="toque-alvo" aria-label="O que o toque mexe">${htmlAlvos(chaveDoAlvo(t), preset)}</select></label>
    ${t.tipo === 'valor' ? `<span class="lt-campo" title="Anda do primeiro ao segundo número enquanto dura, e fica no segundo">de ${valor('de')} a ${valor('ate')}</span>`
    : `<span class="alternador" title="No fim volta ao contrário">${[[1, 'Liga'], [0, 'Desliga']].map(([v, nome]) => `<button data-l="toque-liga" data-v="${v}" class="${Boolean(v) === t.liga ? 'active' : ''}">${nome}</button>`).join('')}</span>`}`;
}

// ---------- A saída ----------
/** Como está a saída, em uma frase: { texto, classe: 'on' | 'meio' | 'erro' | '' }. */
export function situacao(p) {
  if (!p?.saida) return { texto: 'Nenhuma saída escolhida: nada é mandado.', classe: '' };
  const onde = `${p.saida}${p.emUso === 'reserva' ? ' (reserva)' : ''}`;
  if (!p.ligada) return { texto: `Sem saída: ${onde} não está aparecendo no Mac.`, classe: 'erro' };
  if (p.erro) return { texto: `Erro na saída: ${p.erro}`, classe: 'erro' };
  if (!p.ativa) return { texto: `Automação desligada. ${onde} está pronta pra trocar na mão.`, classe: 'meio' };
  return { texto: `Mandando por ${onde}.`, classe: p.emUso === 'reserva' ? 'meio' : 'on' };
}

export async function acaoPedaleira(tipo, extra = {}) {
  try {
    await api('POST', '/api/pedaleira/acao', { tipo, ...extra });
    return true;
  } catch (err) {
    toast(err.message, true);
    return false;
  }
}
export async function mandarPreset(id) {
  const ok = await acaoPedaleira('patch', { id });
  if (ok) { const p = presetPorId(id); toast(`Mandado: ${p.nome} (${p.patch}). Confere na pedaleira`); }
  return ok;
}
export const iconePedaleira = tam => icone('cable', tam);
