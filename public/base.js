// Estado compartilhado da interface, conversa com o servidor e utilidades.

export const estado = {
  dados: null,   // { patch, cenas, musicas, ajustes } como está no servidor
  vivo: null,    // o que o motor está fazendo agora (chega pelo /api/ao-vivo)
  versao: 0
};

// ---------- Eventos simples entre as abas ----------
const ouvintes = new Map();
export function ouvir(evento, fn) {
  if (!ouvintes.has(evento)) ouvintes.set(evento, new Set());
  ouvintes.get(evento).add(fn);
}
export function emitir(evento, dado) {
  ouvintes.get(evento)?.forEach(fn => {
    try { fn(dado); } catch (err) { console.error(err); }
  });
}

// ---------- Servidor ----------
export async function api(metodo, url, body) {
  const r = await fetch(url, {
    method: metodo,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Erro ${r.status}`);
  return j;
}

export async function carregar() {
  const d = await api('GET', '/api/dados');
  estado.dados = d;
  estado.versao = d.versao;
  emitir('dados');
}

const pendentes = new Map(); // chave → timer
const gravando = new Set();   // as gravações a caminho do servidor
let salvando = 0;
let falhou = false;
/** Grava uma parte do show (com um respiro pra juntar várias mudanças seguidas). */
export function salvar(chave, atraso = 300) {
  clearTimeout(pendentes.get(chave));
  pendentes.set(chave, setTimeout(() => gravarJa(chave), atraso));
}
function gravarJa(chave) {
  clearTimeout(pendentes.get(chave));
  pendentes.delete(chave);
  const p = (async () => {
    const d = estado.dados;
    const corpo = chave === 'patch' ? d.patch
      : chave === 'cenas' ? { cenas: d.cenas }
      : chave === 'musicas' ? { musicas: d.musicas }
      : chave === 'cores' ? { cores: d.cores }
      : chave === 'pedaleira' ? { presets: d.pedaleira }
      : d.ajustes;
    salvando++;
    try {
      const r = await api('PUT', `/api/${chave}`, corpo);
      estado.versao = Math.max(estado.versao, r.versao);
    } catch (err) {
      falhou = true;
      toast(`Não salvou: ${err.message}`, true);
    } finally {
      salvando--;
    }
  })();
  gravando.add(p);
  p.finally(() => gravando.delete(p));
  return p;
}

/**
 * ⌘S: grava já o que estava esperando o respiro, espera chegar no servidor e guarda uma cópia
 * de segurança do show inteiro (na pasta do show, em copias/). Devolve o nome da cópia ou null.
 */
export async function salvarAgora() {
  falhou = false;
  for (const chave of [...pendentes.keys()]) gravarJa(chave);
  await Promise.all([...gravando]);
  if (falhou) return null;
  try { return await api('POST', '/api/copia', {}); } catch (err) { toast(`Gravou, mas a cópia de segurança não: ${err.message}`, true); return null; }
}
export const temMudancaPendente = () => pendentes.size > 0 || salvando > 0;

export async function acao(tipo, extra = {}) {
  try {
    return await api('POST', '/api/acao', { tipo, ...extra });
  } catch (err) {
    toast(err.message, true);
    return null;
  }
}

// ---------- Tela ----------
let toastTimer = null;
export function toast(msg, erro = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.toggle('erro', erro);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), erro ? 4000 : 2200);
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function novoId() {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 10);
}

// Títulos com letras misturadas (guia, seção 4): 3 a 6 trocas, nunca a mesma fonte em letras vizinhas.
const TITULOS = {
  show:    { texto: 'SHOW',    trocas: { 1: 'pixel', 2: 'serifa-italica', 3: 'gotica' } },
  cenas:   { texto: 'CENAS',   trocas: { 1: 'pixel', 3: 'gotica', 4: 'serifa-italica' } },
  musicas: { texto: 'MÚSICAS', trocas: { 1: 'gotica', 3: 'pixel', 4: 'serifa-italica', 6: 'germania' } },
  patch:   { texto: 'PATCH',   trocas: { 1: 'serifa-italica', 2: 'pixel', 4: 'gotica' } },
  ajustes: { texto: 'AJUSTES', trocas: { 1: 'pixel', 3: 'gotica', 5: 'serifa-italica' } },
  painel:  { texto: 'PAINEL',  trocas: { 1: 'pixel', 3: 'gotica', 4: 'serifa-italica' } }
};
export function montarTitulos() {
  document.querySelectorAll('[data-titulo]').forEach(h => {
    const t = TITULOS[h.dataset.titulo];
    if (!t) return;
    h.setAttribute('aria-label', t.texto);
    h.innerHTML = [...t.texto].map((letra, i) => {
      const f = t.trocas[i];
      return `<span aria-hidden="true"${f ? ` class="f-${f}"` : ''}>${letra}</span>`;
    }).join('');
  });
}

// ---------- Atalhos de leitura ----------
export const cenaPorId = id => estado.dados?.cenas.find(c => c.id === id) || null;
/** Repertório: as músicas do setlist do MI Playback (na ordem de lá) e as que ficaram fora dele. */
export function repertorio() {
  const { musicas, setlist } = estado.dados;
  const dentro = (setlist?.itens || []).map(item => ({ item, m: musicaPorId(item.musica) })).filter(x => x.m);
  const ids = new Set(dentro.map(x => x.m.id));
  return { nome: setlist?.nome || 'Setlist', recebido: Boolean(setlist?.nome), dentro, fora: musicas.filter(m => !ids.has(m.id)) };
}
export const noSetlist = id => Boolean(estado.dados?.setlist?.itens?.some(i => i.musica === id));

export const musicaPorId = id => estado.dados?.musicas.find(m => m.id === id) || null;
/** Nome do que uma camada acende: Todos, um grupo ou um refletor ('fx:<id>'). */
export const grupoNome = id => {
  if (id === 'todos' || !id) return 'Todos';
  if (id.startsWith('fx:')) return estado.dados?.patch.fixtures.find(f => f.id === id.slice(3))?.nome || 'Refletor apagado';
  return estado.dados?.patch.grupos.find(g => g.id === id)?.nome || 'Grupo apagado';
};

/** Campo de texto/número que está sendo editado agora (não atrapalhar com atalhos nem re-render). */
export function digitando() {
  const el = document.activeElement;
  return el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'color'].includes(el.type)));
}
