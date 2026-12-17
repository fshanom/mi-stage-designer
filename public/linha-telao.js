// O telão dentro da linha do tempo: a prévia ao lado da luz, o que dá pra escolher
// (presets, cenas, imagens e vídeos, preto), os ajustes e a faixa da letra.
import './visual/catalogo.js';
import './visual/letras.js';
import { api, esc, toast } from './base.js';
import { icone } from './icones.js';
import { MOVIMENTOS, batidasDoLoop, completarVisual, limparVisual, mesmoVisual, nomeDoVisual, telaoEm } from './telao.js';

const { SCENES, PALETTES } = globalThis.MI_CATALOGO;
const L = globalThis.MI_LETRA;
const caixa = document.getElementById('telao-previa');
const chave = s => L.normalizarNome(s).replace(/[^a-z0-9]/g, '');
const urlMidia = nome => `/visual/api/midias/${encodeURIComponent(nome)}`;

const bib = { presets: [], midias: [], letras: [] };
let aba = 'cenas';
let abaEscolhida = false;

export async function carregarBiblioteca() {
  const pedir = (url, campo) => api('GET', `/visual/api/${url}`).then(r => r[campo] || []);
  try {
    [bib.presets, bib.midias, bib.letras] = await Promise.all([pedir('presets', 'presets'), pedir('midias', 'midias'), pedir('letras', 'musicas')]);
    if (!abaEscolhida) aba = bib.presets.length ? 'presets' : 'cenas';
  } catch (err) { toast(`O telão não carregou: ${err.message}`, true); }
}

// ---------- Prévia ----------
let quadro = null;
const palcoVisual = () => { try { return quadro?.contentWindow?.MI_STAGE?.pronto ? quadro.contentWindow.MI_VISUAL_STUDIO : null; } catch { return null; } };

export function abrirPrevia(aoFicarPronta) {
  if (quadro) return;
  quadro = document.createElement('iframe');
  quadro.src = '/visual/?saida=1&previa=1';
  quadro.title = 'Como está o telão agora';
  quadro.tabIndex = -1;
  caixa.append(quadro);
  caixa.hidden = false;
  const este = quadro;
  const espera = setInterval(() => {
    if (quadro !== este) { clearInterval(espera); return; }
    if (palcoVisual()) { clearInterval(espera); aoFicarPronta(); }
  }, 200);
}
export function fecharPrevia() {
  quadro?.remove(); // sem isso o telão continuaria sendo desenhado à toa
  quadro = null;
  caixa.hidden = true;
}

const miniaturas = new Map();
function miniatura(config) {
  const k = JSON.stringify(config);
  if (miniaturas.has(k)) return miniaturas.get(k);
  const estudio = palcoVisual();
  if (!estudio) return '';
  if (miniaturas.size > 300) miniaturas.clear();
  let url = '';
  try { url = estudio.miniatura(config); } catch (err) { console.error(err); }
  miniaturas.set(k, url);
  return url;
}

/** Fundo do bloco na faixa: a própria imagem, repetida como um filme. */
export function fundoDoBloco(v) {
  if (v.preto) return 'background:#000';
  if (v.midia?.tipo === 'video') return 'background:#2b3133';
  const url = v.midia ? urlMidia(v.midia.nome) : miniatura(v.config);
  return `background:${v.config.colors.bg}${url ? ` url('${url.replace(/'/g, '%27')}') left center / auto 100% repeat-x` : ''}`;
}
export const nomeDe = v => nomeDoVisual(v, SCENES);
export const iconeDe = v => (v.preto ? 'moon' : v.midia?.tipo === 'video' ? 'play' : v.midia ? 'image' : null);

// ---------- O que dá pra escolher ----------
const letraDe = m => bib.letras.find(x => chave(x.regiao || x.nome) === chave(m.regiao)) || null;

/** O visual da música (o da aba Letras): vale enquanto não há troca na faixa. */
export function visualDaMusica(m) {
  const v = letraDe(m)?.visual || {};
  return limparVisual({ config: { ...v, loopBeats: v.loopBeats ?? batidasDoLoop(v.loopDuration, m.bpm) } });
}
export const visualEm = (m, mapa, qn) => { const v = telaoEm(m, mapa.segDe(qn)); return v ? limparVisual(v) : visualDaMusica(m); };

function escolhas(m, base) {
  // Vindo de imagem, vídeo ou preto, a cena volta com logo
  const config = base.midia ? { ...base.config, logoMode: 'single' } : base.config;
  if (aba === 'presets') {
    return bib.presets.map(p => ({
      id: `preset:${p.id}`,
      visual: limparVisual({ nome: p.name, config: { ...p.config, syncBpm: p.config.syncBpm ?? true, loopBeats: p.config.syncBpm ? p.config.loopBeats : batidasDoLoop(p.config.loopDuration, m.bpm) } })
    }));
  }
  if (aba === 'cenas') return SCENES.map(s => ({ id: `cena:${s.id}`, visual: limparVisual({ config: { ...config, scene: s.id } }) }));
  return bib.midias.map(x => ({ id: `midia:${x.nome}`, visual: limparVisual({ midia: { nome: x.nome, movimento: 'deriva' }, config: { ...base.config, logoMode: 'none' } }) }));
}
export function visualEscolhido(m, base, id) {
  if (id === 'preto') return limparVisual({ ...base, nome: '', preto: true });
  return escolhas(m, base).find(x => x.id === id)?.visual || null;
}

/** O que dá pra pôr no telão com o show parado. Sem música, o loop é em segundos, como no preset. */
export const opcoesDeEspera = () => ({
  presets: bib.presets.map(p => limparVisual({ nome: p.name, config: { ...p.config, syncBpm: p.config.syncBpm ?? false } })),
  midias: bib.midias.map(x => limparVisual({ midia: { nome: x.nome, escuro: 0 }, config: { logoMode: 'none' } }))
});

/** A cena seguinte, com as mesmas cores (o clique duplo na faixa começa por ela). */
export const proximaCena = base => limparVisual({ config: { ...base.config, ...(base.midia ? { logoMode: 'single' } : {}), scene: (base.config.scene + 1) % SCENES.length } });

const ABAS = [['presets', 'Presets'], ['cenas', 'Cenas'], ['midias', 'Imagem e vídeo']];
export function trocarAba(nova) { aba = nova; abaEscolhida = true; }
export const htmlAbas = () => `<div class="alternador lt-abas">${ABAS.map(([k, nome]) => `<button data-l="aba-telao" data-v="${k}" class="${k === aba ? 'active' : ''}">${nome}</button>`).join('')}</div>`;

export function htmlEscolhas(m, base, atual) {
  const marcado = v => Boolean(atual) && (v.preto ? atual.preto : !atual.preto && (v.midia ? v.midia.nome === atual.midia?.nome : mesmoVisual(v, atual) || (aba === 'cenas' && !atual.midia && v.config.scene === atual.config.scene)));
  const cartao = (id, v) => {
    const nome = nomeDe(v);
    const dentro = v.preto ? '<i></i>'
      : v.midia?.tipo === 'video' ? `<video src="${esc(urlMidia(v.midia.nome))}#t=0.5" muted preload="metadata"></video>`
      : v.midia ? `<img src="${esc(urlMidia(v.midia.nome))}" alt="" />`
      : (url => (url ? `<img src="${url}" alt="" />` : `<i style="background:${v.config.colors.bg}"></i>`))(miniatura(v.config));
    return `<button class="lt-mini${marcado(v) ? ' active' : ''}" data-l="telao" data-v="${esc(id)}" title="${esc(nome)}">${dentro}<span>${esc(nome)}</span></button>`;
  };
  const lista = escolhas(m, base);
  return `<div class="lt-minis">
    ${cartao('preto', { ...base, preto: true })}
    ${lista.map(x => cartao(x.id, x.visual)).join('')}
    ${aba === 'midias' ? `<label class="lt-mini lt-trazer" title="Trazer uma imagem ou um vídeo"><i>${icone('plus', 18)}</i><span>Trazer arquivo</span><input type="file" data-l="trazer-midia" accept="image/*,video/*" hidden /></label>` : ''}
    ${aba === 'presets' && !lista.length ? '<p class="dica">Nenhum preset ainda. Ajusta um visual e clica em Guardar preset.</p>' : ''}
  </div>`;
}

export async function trazerMidia(arquivo) {
  toast(`Trazendo ${arquivo.name}…`);
  const r = await fetch('/visual/api/midias', { method: 'POST', headers: { 'x-nome': encodeURIComponent(arquivo.name) }, body: arquivo });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Não deu pra guardar o arquivo.');
  bib.midias = d.midias;
  return `midia:${d.midia.nome}`;
}
export async function guardarPreset(nome, config) {
  bib.presets = (await api('POST', '/visual/api/presets', { name: nome, config })).presets;
}

// ---------- Ajustes ----------
const FAIXAS = [['density', 'Densidade', 0.5, 1.9], ['intensity', 'Intensidade', 0.3, 1.7], ['haloStrength', 'Respiro atrás da letra', 0, 1]];
export function htmlAjustar(v) {
  if (v.preto) return '<p class="dica">Telão preto. Escolhe um visual ao lado pra ele voltar.</p>';
  const c = v.config;
  const regua = (campo, nome, min, max, valor) => `<label class="lt-regua-ajuste"><span>${nome}</span><input type="range" data-ajuste="${campo}" min="${min}" max="${max}" step="0.05" value="${valor}" /></label>`;
  const logos = palcoVisual()?.logoLibrary || [];
  const logo = c.logoMode === 'single' ? c.activeLogoId : c.logoMode;
  return `
    <div class="row quebra">${PALETTES.map(p => `<button class="lt-paleta${p.id === c.paletteId ? ' active' : ''}" data-l="paleta" data-v="${p.id}" title="${esc(p.name)}" aria-label="${esc(p.name)}"><i style="background:${p.bg}"></i><i style="background:${p.primary}"></i><i style="background:${p.secondary}"></i></button>`).join('')}</div>
    <div class="row quebra">
      <label class="lt-campo">Logo <select class="campo sm" data-ajuste="logo">
        <option value="none">Sem logo</option><option value="cycle"${logo === 'cycle' ? ' selected' : ''}>Alternar</option>
        ${logos.map(l => `<option value="${esc(l.id)}"${logo === l.id ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      ${v.midia ? `<label class="lt-campo"><input type="checkbox" data-ajuste="cheia"${v.midia.cheia ? ' checked' : ''} /> Tela cheia</label>`
      : `<label class="lt-campo">Uma volta em <select class="campo sm" data-ajuste="loopBeats">${[...new Set([4, 8, 16, 32, 64, 128, c.loopBeats])].sort((a, b) => a - b).map(n => `<option value="${n}"${n === c.loopBeats ? ' selected' : ''}>${n} batidas</option>`).join('')}</select></label>`}
      ${v.midia ? '' : `<span class="lt-campo"><input class="campo sm" id="lt-nome-preset" maxlength="60" placeholder="Nome do preset" aria-label="Nome do preset" /><button class="btn fantasma sm" data-l="guardar-preset" title="Guarda esse visual pra usar em outras partes e músicas">Guardar preset</button></span>`}
    </div>
    <div class="row quebra">
      ${v.midia ? `<label class="lt-campo">Movimento <select class="campo sm" data-ajuste="movimento">${MOVIMENTOS.map(([id, nome]) => `<option value="${id}"${id === v.midia.movimento ? ' selected' : ''}>${nome}</option>`).join('')}</select></label>` : ''}
    </div>
    <div class="row quebra">
      ${v.midia ? regua('cena', 'Cena por cima', 0, 1, v.midia.cena) + regua('escuro', 'Escurecer atrás da letra', 0, 1, v.midia.escuro) : FAIXAS.map(([k, n, a, b]) => regua(k, n, a, b, c[k])).join('')}
      ${c.logoMode === 'none' ? '' : regua('logoScale', 'Tamanho do logo', 0.2, 1.2, c.logoScale)}
    </div>`;
}

/** O visual com um ajuste aplicado. */
export function comAjuste(v, campo, valor) {
  const r = limparVisual({ ...v, vazio: false });
  if (campo === 'paleta') {
    const { id, bg, primary, secondary, accent, logo } = PALETTES.find(p => p.id === valor);
    Object.assign(r.config, { paletteId: id, colors: { bg, primary, secondary, accent, logo } });
  } else if (campo === 'logo') {
    if (['none', 'cycle'].includes(valor)) r.config.logoMode = valor;
    else Object.assign(r.config, { logoMode: 'single', activeLogoId: valor });
  } else if (campo === 'cheia') r.midia.cheia = Boolean(valor);
  else if (campo === 'escuro') r.midia.escuro = Number(valor);
  else if (campo === 'movimento') r.midia.movimento = String(valor);
  else if (campo === 'cena') r.midia.cena = Number(valor);
  else r.config = completarVisual({ ...r.config, [campo]: Number(valor), ...(campo === 'loopBeats' ? { syncBpm: true } : {}) });
  return r;
}

// ---------- Letra ----------
/** As linhas marcadas, em semínimas: [{ qn, fim, texto }]. */
export function linhasDaLetra(m, mapa) {
  const f = letraDe(m);
  if (!f?.texto) return [];
  const linhas = L.analisarTexto(f.texto);
  const tempos = L.realinhar(linhas, f.tempos);
  return linhas.map((l, i) => {
    if (!L.marcado(tempos[i]?.inicio)) return null;
    const fim = Math.min(mapa.dur, L.fimDaLinha(tempos, i, mapa.dur));
    const texto = l.midia ? (l.midia.nome || 'Logo') : l.texto.replace(/\*/g, '');
    return { qn: mapa.qnDe(tempos[i].inicio), fim: mapa.qnDe(fim), texto };
  }).filter(x => x && x.fim > x.qn);
}
