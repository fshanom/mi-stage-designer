// O telão dentro da linha do tempo: a prévia ao lado da luz, o que dá pra escolher
// (presets, cenas, imagens e vídeos, preto), os ajustes e a faixa da letra.
import './visual/catalogo.js';
import './visual/letras.js';
import { api, esc, toast } from './base.js';
import { icone } from './icones.js';
import { LOGO_COM_LETRA, MOVIMENTOS, batidasDoLoop, completarVisual, limparVisual, mesmoVisual, nomeDoVisual, telaoEm } from './telao.js';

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
  return bib.midias.map(x => ({ id: `midia:${x.nome}`, visual: visualDaMidia(base, x.nome) }));
}
/** Uma imagem ou um vídeo da biblioteca, com as cores do visual de base. */
export const visualDaMidia = (base, nome) => limparVisual({ midia: { nome, movimento: 'deriva' }, config: { ...base.config, logoMode: 'none' } });
/** Arquivo que o telão aceita (o servidor confere de novo). */
export const midiaAceita = f => /\.(png|jpe?g|webp|gif|svg|mp4|mov|m4v|webm)$/i.test(f.name) || /^(image|video)\//.test(f.type);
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

const EH_VIDEO_ARQ = f => /^video\//.test(f.type) || /\.(mp4|mov|m4v|webm)$/i.test(f.name);

/**
 * Tenta abrir o vídeo aqui mesmo (o telão é este Chromium): toca? qual o tamanho e a duração?
 * src: um File ou um endereço. Sem primeiro quadro em 8 s, conta como não tocável (ProRes, por exemplo).
 */
export function lerVideo(src) {
  return new Promise(ok => {
    const v = document.createElement('video');
    const url = typeof src === 'string' ? src : URL.createObjectURL(src);
    const fim = tocavel => {
      clearTimeout(tm);
      const r = { tocavel: tocavel && v.videoWidth > 0, largura: v.videoWidth, altura: v.videoHeight, dur: Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0 };
      if (typeof src !== 'string') URL.revokeObjectURL(url);
      v.removeAttribute('src');
      v.load();
      ok(r);
    };
    const tm = setTimeout(() => fim(false), 8000);
    v.muted = true;
    v.preload = 'auto';
    v.onloadeddata = () => fim(true);
    v.onerror = () => fim(false);
    v.src = url;
  });
}

/** Por que converter esse vídeo (vai no aviso), ou '' se ele já serve pro telão. */
function motivoDeConverter(arquivo, info) {
  if (!info.tocavel) return 'esse formato não toca no telão';
  if (info.largura > 1920 || info.altura > 1080) return `${info.largura}×${info.altura} é mais do que o telão precisa`;
  if (info.dur && (arquivo.size * 8) / info.dur > 30e6) return 'pesado demais pro telão';
  return '';
}

const espera = ms => new Promise(ok => setTimeout(ok, ms));

/**
 * Leva um arquivo pra biblioteca do show. Vídeo que não toca aqui ou que é pesado demais vira
 * MP4 H.264 até 1080p no caminho. Devolve { id: 'midia:<nome>', dur } (dur em segundos; 0 se imagem).
 */
export async function importarMidia(arquivo) {
  const video = EH_VIDEO_ARQ(arquivo);
  const info = video ? await lerVideo(arquivo) : null;
  const motivo = video ? motivoDeConverter(arquivo, info) : '';
  toast(motivo ? `Enviando ${arquivo.name} pra converter (${motivo})…` : `Trazendo ${arquivo.name}…`);
  const r = await fetch('/visual/api/midias', {
    method: 'POST',
    headers: { 'x-nome': encodeURIComponent(arquivo.name), ...(motivo ? { 'x-converter': '1' } : {}) },
    body: arquivo
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Não deu pra guardar o arquivo.');
  if (!d.conversao) {
    bib.midias = d.midias;
    return { id: `midia:${d.midia.nome}`, dur: info?.dur || 0 };
  }
  // Convertendo no servidor: acompanha (o aviso fica na tela enquanto isso)
  for (;;) {
    await espera(700);
    const c = await api('GET', `/visual/api/midias/conversao/${d.conversao}`);
    if (c.estado === 'erro') throw new Error(c.erro);
    if (c.estado === 'pronto') {
      bib.midias = c.midias;
      const depois = await lerVideo(urlMidia(c.midia.nome));
      toast(`${arquivo.name} convertido pra MP4`);
      return { id: `midia:${c.midia.nome}`, dur: depois.dur };
    }
    toast(`Convertendo ${arquivo.name} pra MP4… ${Math.round(c.progresso * 100)}%`);
  }
}
export const trazerMidia = async arquivo => (await importarMidia(arquivo)).id;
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
    <div class="row quebra lt-cores"><span class="lt-campo">Cores</span>${coresDoTrecho(v).map(([k, nome]) => `<label class="lt-cor" title="${nome}: clique pra escolher qualquer cor"><input type="color" data-ajuste="cor-${k}" value="${c.colors[k]}" aria-label="${nome}" /><span>${nome}</span></label>`).join('')}</div>
    <div class="row quebra">
      <label class="lt-campo">Logo <select class="campo sm" data-ajuste="logo">
        <option value="none">Sem logo</option><option value="cycle"${logo === 'cycle' ? ' selected' : ''}>Alternar</option>
        ${logos.map(l => `<option value="${esc(l.id)}"${logo === l.id ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}</select></label>
      <label class="lt-campo" title="Onde fica a logo enquanto a letra da música está ligada">Com a letra <select class="campo sm" data-ajuste="logoLetra">
        ${LOGO_COM_LETRA.map(([id, nome]) => `<option value="${id}"${(c.logoLetra || 'canto-ie') === id ? ' selected' : ''}>${esc(nome)}</option>`).join('')}</select></label>
      ${v.midia ? `<label class="lt-campo"><input type="checkbox" data-ajuste="cheia"${v.midia.cheia ? ' checked' : ''} /> Tela cheia</label>`
      : `<label class="lt-campo">Uma volta em <select class="campo sm" data-ajuste="loopBeats">${[...new Set([4, 8, 16, 32, 64, 128, c.loopBeats])].sort((a, b) => a - b).map(n => `<option value="${n}"${n === c.loopBeats ? ' selected' : ''}>${n} batidas</option>`).join('')}</select></label>`}
      ${v.midia ? '' : `<span class="lt-campo"><input class="campo sm" id="lt-nome-preset" maxlength="60" placeholder="Nome do preset" aria-label="Nome do preset" /><button class="btn fantasma sm" data-l="guardar-preset" title="Guarda esse visual pra usar em outras partes e músicas">Guardar preset</button></span>`}
    </div>
    <div class="row quebra">
      ${v.midia ? `<label class="lt-campo">Movimento <select class="campo sm" data-ajuste="movimento">${MOVIMENTOS.map(([id, nome]) => `<option value="${id}"${id === v.midia.movimento ? ' selected' : ''}>${nome}</option>`).join('')}</select></label>` : ''}
    </div>
    <div class="row quebra">
      ${v.midia ? regua('cena', 'Cena por cima', 0, 1, v.midia.cena) + regua('escuro', 'Escurecer atrás da letra', 0, 1, v.midia.escuro) : (c.scene === COR_SOLIDA ? [] : FAIXAS).map(([k, n, a, b]) => regua(k, n, a, b, c[k])).join('')}
      ${c.logoMode === 'none' ? '' : regua('logoScale', 'Tamanho do logo', 0.2, 1.2, c.logoScale)}
    </div>`;
}

/** As cores que dá pra mudar uma a uma no trecho (além das paletas prontas). */
const CORES_TRECHO = [['bg', 'Fundo'], ['primary', 'Principal'], ['secondary', 'Secundária'], ['accent', 'Destaque'], ['logo', 'Logo']];
const COR_SOLIDA = 18;
/** Só as cores que a cena usa (Cor sólida: uma cor só, chamada de Cor); o logo sempre. */
function coresDoTrecho(v) {
  const usadas = !v.midia && SCENES.find(s => s.id === v.config.scene)?.cores;
  if (!usadas) return CORES_TRECHO;
  const nomes = Object.fromEntries(CORES_TRECHO);
  if (v.config.scene === COR_SOLIDA) nomes.primary = 'Cor';
  return [...usadas, 'logo'].map(k => [k, nomes[k]]);
}

/** O visual com um ajuste aplicado. */
export function comAjuste(v, campo, valor) {
  const r = limparVisual({ ...v, vazio: false });
  if (campo === 'paleta') {
    const { id, bg, primary, secondary, accent, logo } = PALETTES.find(p => p.id === valor);
    Object.assign(r.config, { paletteId: id, colors: { bg, primary, secondary, accent, logo } });
  } else if (campo.startsWith('cor-')) {
    const k = campo.slice(4);
    if (CORES_TRECHO.some(([x]) => x === k) && /^#[0-9a-f]{6}$/i.test(valor)) {
      r.config.colors = { ...r.config.colors, [k]: String(valor).toLowerCase() };
      r.config.paletteId = 'custom'; // não é mais nenhuma das paletas prontas
    }
  } else if (campo === 'logo') {
    if (['none', 'cycle'].includes(valor)) r.config.logoMode = valor;
    else Object.assign(r.config, { logoMode: 'single', activeLogoId: valor });
  } else if (campo === 'logoLetra') r.config = completarVisual({ ...r.config, logoLetra: String(valor) });
  else if (campo === 'cheia') r.midia.cheia = Boolean(valor);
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
    return { i, qn: mapa.qnDe(tempos[i].inicio), fim: mapa.qnDe(fim), texto, midia: Boolean(l.midia) };
  }).filter(x => x && x.fim > x.qn);
}

// ---------- Editar a letra pela linha do tempo ----------
/** A ficha da letra da música (pra desfazer) ou null. */
export const fichaDaLetra = m => { const f = letraDe(m); return f ? structuredClone(f) : null; };

async function gravarLetra(ficha) {
  const { musica } = await api('POST', '/visual/api/letras', ficha);
  const i = bib.letras.findIndex(x => x.id === musica.id);
  if (i >= 0) bib.letras[i] = musica; else bib.letras.push(musica);
  // A prévia do telão relê a letra na hora (sozinha, ela relê a cada 2 s)
  try { quadro?.contentWindow?.MI_LETRAS_UI?.recarregar?.(); } catch { /* prévia fechada */ }
  return musica;
}

/** Tamanho e posição da frase i no telão: { tam, x, y } (1 e 0.5, 0.5 = o normal). */
export function quadroDaLinha(m, i) {
  const f = letraDe(m);
  const t = f && L.realinhar(L.analisarTexto(f.texto), f.tempos)[i];
  return { tam: 1, x: 0.5, y: 0.5, ...(t ? L.quadroDe(t) : {}) };
}
/** Muda tamanho e/ou posição de uma ou mais frases (índices). null volta ao normal. */
export async function mudarQuadroDasLinhas(m, indices, campos) {
  const f = letraDe(m);
  if (!f) return null;
  const tempos = L.realinhar(L.analisarTexto(f.texto), f.tempos).map(t => ({ ...t }));
  for (const i of indices) {
    const t = tempos[i];
    if (!t) continue;
    for (const [k, v] of Object.entries(campos)) {
      if (v === null) delete t[k];
      else t[k] = Math.round(v * 1000) / 1000;
    }
    const q = L.quadroDe(t); // o normal não fica guardado
    delete t.tam; delete t.x; delete t.y;
    Object.assign(t, q);
  }
  return gravarLetra({ ...f, tempos });
}
/** Fonte e caixa da frase i: { tp (o que vale), propria (true se não é a da música) }. */
export function tipografiaDaLinha(m, i) {
  const f = letraDe(m);
  const t = f && L.realinhar(L.analisarTexto(f.texto), f.tempos)[i];
  return { tp: tipografiaDaFrase(f || {}, t), propria: !!t?.tp, musica: L.tipografiaDe(f) };
}
/** Muda a fonte (fonte, italica, gotica) ou a caixa de frases. campo null: voltam à da música. */
export async function mudarTipografiaDasLinhas(m, indices, campo, valor) {
  const f = letraDe(m);
  if (!f) return null;
  const daMusica = L.tipografiaDe(f);
  const tempos = L.realinhar(L.analisarTexto(f.texto), f.tempos).map(t => ({ ...t }));
  for (const i of indices) {
    const t = tempos[i];
    if (!t) continue;
    const nova = campo ? L.tipografiaDe({ tipografia: { ...tipografiaDaFrase(f, t), [campo]: valor } }) : daMusica;
    if (mesmaTipografia(nova, daMusica)) delete t.tp; // igual à da música: não fica guardada
    else t.tp = nova;
  }
  return gravarLetra({ ...f, tempos });
}
/** As frases com o mesmo texto (o refrão que se repete), pra mudar todas juntas. */
export function frasesIguais(m, i) {
  const f = letraDe(m);
  const linhas = f ? L.analisarTexto(f.texto) : [];
  const k = linhas[i]?.chave;
  return k ? linhas.map((l, x) => (l.chave === k ? x : -1)).filter(x => x >= 0) : [i];
}
/** Volta a letra como estava (o ⌘Z da linha do tempo). */
export const reporLetra = ficha => gravarLetra(ficha);

/** A linha i e os vizinhos marcados, em segundos: pra arrastar sem passar por cima de ninguém. */
export function limitesDaLinha(m, i, dur) {
  const f = letraDe(m);
  if (!f) return null;
  const tempos = L.realinhar(L.analisarTexto(f.texto), f.tempos);
  const t = tempos[i];
  if (!L.marcado(t?.inicio)) return null;
  const antes = tempos.filter((o, x) => x !== i && L.marcado(o.inicio) && o.inicio < t.inicio).map(o => o.inicio);
  const depois = tempos.filter((o, x) => x !== i && L.marcado(o.inicio) && o.inicio > t.inicio).map(o => o.inicio);
  return { inicio: t.inicio, fim: Math.min(dur, L.fimDaLinha(tempos, i, dur)), min: antes.length ? Math.max(...antes) : 0, max: depois.length ? Math.min(...depois) : dur };
}

/**
 * Muda quando a linha i começa e/ou acaba (segundos). As palavras marcadas esticam junto,
 * na mesma proporção, pra continuar caindo no canto.
 */
export async function mudarTempoDaLinha(m, i, { inicio, fim }, dur) {
  const f = letraDe(m);
  if (!f) return null;
  const tempos = L.realinhar(L.analisarTexto(f.texto), f.tempos).map(t => ({ ...t }));
  const t = tempos[i];
  if (!t || !L.marcado(t.inicio)) return null;
  const velhoIni = t.inicio;
  const velhoFim = L.fimDaLinha(tempos, i, dur);
  const novoIni = inicio ?? velhoIni;
  const novoFim = fim ?? velhoFim;
  if (!(novoFim > novoIni + 0.05)) return null;
  if (Array.isArray(t.palavras) && t.palavras.every(L.marcado) && velhoFim > velhoIni) {
    const k = (novoFim - novoIni) / (velhoFim - velhoIni);
    t.palavras = t.palavras.map(p => Math.round((novoIni + (p - velhoIni) * k) * 1000) / 1000);
  }
  t.inicio = Math.round(novoIni * 1000) / 1000;
  t.fim = Math.round(novoFim * 1000) / 1000;
  return gravarLetra({ ...f, tempos });
}

/**
 * Lâmina na letra: corta a frase i em duas no segundo `seg`. As palavras cantadas antes do corte
 * ficam na primeira; as outras viram uma frase nova, logo abaixo no texto, começando no corte.
 * Frase de uma palavra só: a palavra fica nos dois pedaços (como cortar um texto num editor de vídeo).
 * Volta { a, b, repetiu } (os textos) ou { erro }.
 */
export async function cortarLinha(m, i, seg, dur) {
  const f = letraDe(m);
  const linhas = f && L.analisarTexto(f.texto);
  const l = linhas?.[i];
  if (!l) return { erro: 'Nada pra cortar aqui' };
  if (l.midia) return { erro: 'É uma linha de logo ou imagem: não tem texto pra cortar' };
  const tempos = L.realinhar(linhas, f.tempos).map(t => ({ ...t }));
  const t = tempos[i];
  const fim = Math.min(dur ?? Infinity, L.fimDaLinha(tempos, i, dur));
  if (!L.marcado(t?.inicio) || !(seg > t.inicio + 0.05 && seg < fim - 0.05)) return { erro: 'Corta mais pra dentro da frase' };
  // Quando cada palavra é cantada (a marcação, ou a estimativa pelas sílabas): o corte separa antes/depois
  const quando = L.temposDasPalavras(l, t, fim);
  const n = l.palavras.length;
  const repetiu = n < 2;
  let k = quando.findIndex(p => p >= seg - 0.02);
  if (k < 0) k = n - 1;
  k = repetiu ? 1 : Math.max(1, Math.min(n - 1, k));
  const a = L.serializarLinha(l.palavras.slice(0, k));
  const b = repetiu ? a : L.serializarLinha(l.palavras.slice(k));
  const fonte = String(f.texto).split(/\r?\n/);
  fonte.splice(l.fonteIdx, 1, a, b);
  const texto = fonte.join('\n');
  const novas = L.analisarTexto(texto);
  const marcadas = Array.isArray(t.palavras) && t.palavras.length === n;
  const quadro = L.quadroDe(t); // o tamanho e o lugar vão pros dois pedaços
  // A da frente acaba no corte de verdade: apagando a de trás, ela não estica de volta
  const primeira = { ...t, chave: novas[i].chave, fim: Math.round(seg * 1000) / 1000, palavras: marcadas ? t.palavras.slice(0, k) : null };
  const segunda = { chave: novas[i + 1].chave, inicio: Math.round(seg * 1000) / 1000, fim: L.marcado(t.fim) ? t.fim : null, palavras: marcadas && !repetiu ? t.palavras.slice(k) : null, confianca: t.confianca ?? null, ...quadro };
  const novosTempos = [...tempos.slice(0, i), primeira, segunda, ...tempos.slice(i + 1)];
  await gravarLetra({ ...f, texto, tempos: novosTempos });
  return { a: a.replace(/\*/g, ''), b: b.replace(/\*/g, ''), repetiu };
}

/** Copia a frase i: o texto como está escrito, quanto dura, as palavras marcadas e o tamanho/lugar. */
export function copiarLinha(m, i, dur) {
  const f = letraDe(m);
  const linhas = f && L.analisarTexto(f.texto);
  const l = linhas?.[i];
  if (!l) return null;
  const tempos = L.realinhar(linhas, f.tempos);
  const t = tempos[i];
  if (!L.marcado(t?.inicio)) return null;
  const fim = Math.min(dur ?? Infinity, L.fimDaLinha(tempos, i, dur));
  const marcadas = Array.isArray(t.palavras) && t.palavras.every(L.marcado);
  return {
    texto: String(f.texto).split(/\r?\n/)[l.fonteIdx].trim(),
    nome: l.midia ? (l.midia.nome || 'Logo') : l.texto.replace(/\*/g, ''),
    dur: Number.isFinite(fim) ? fim - t.inicio : 4,
    palavras: marcadas ? t.palavras.map(p => p - t.inicio) : null,
    quadro: L.quadroDe(t),
    tipografia: tipografiaDaFrase(f, t)
  };
}
/** A fonte e a caixa que valem numa frase: as dela (colada de outra música) ou as da música. */
function tipografiaDaFrase(f, t) {
  return L.tipografiaDe({ tipografia: t?.tp || f.tipografia });
}
const mesmaTipografia = (a, b) => ['fonte', 'italica', 'gotica', 'caixa'].every(k => a[k] === b[k]);
/** Cola a frase copiada começando no segundo `seg`: entra no texto logo depois da frase que vem antes. */
export async function colarLinha(m, copia, seg, dur) {
  const f = letraDe(m);
  if (!f) return { erro: 'Essa música ainda não tem letra: cria na aba Letras' };
  return porFrase(f, copia, seg, dur);
}
/**
 * Escreve uma frase nova começando no segundo `seg`, durando `quanto` segundos. Música sem letra
 * ainda: cria a letra dela (a aba Letras passa a mostrar).
 */
export async function escreverLinha(m, texto, seg, quanto, dur) {
  const limpo = String(texto || '').replace(/[\r\n]+/g, ' ').trim();
  if (!limpo) return { erro: 'Frase vazia' };
  let f = letraDe(m);
  let nova = null; // a letra criada agora, ainda vazia (pro ⌘Z)
  if (!f) {
    if (!m.regiao) return { erro: 'A música não tem região no Reaper: cria a letra na aba Letras' };
    const id = `${L.slug(m.nome || m.regiao) || 'musica'}-${Math.random().toString(16).slice(2, 6)}`;
    f = nova = { id, nome: m.nome || m.regiao, regiao: m.regiao, duracao: Number.isFinite(dur) ? dur : null, estilo: 'palavra', visual: null, texto: '', tempos: [], audio: null };
  }
  const r = await porFrase(f, { texto: limpo, dur: quanto, palavras: null, quadro: {} }, seg, dur);
  return { ...r, nova };
}
async function porFrase(f, copia, seg, dur, confianca = null) {
  const linhas = L.analisarTexto(f.texto || '');
  const tempos = L.realinhar(linhas, f.tempos || []).map(t => ({ ...t }));
  let antes = -1;
  tempos.forEach((t, x) => { if (L.marcado(t.inicio) && t.inicio <= seg + 0.01 && (antes < 0 || t.inicio >= tempos[antes].inicio)) antes = x; });
  const fonte = f.texto ? String(f.texto).split(/\r?\n/) : []; // letra vazia: sem linha em branco no começo
  const j = antes + 1; // índice da frase nova
  const onde = antes >= 0 ? linhas[antes].fonteIdx + 1 : (linhas[0]?.fonteIdx ?? fonte.length);
  fonte.splice(onde, 0, copia.texto);
  const texto = fonte.join('\n');
  const novas = L.analisarTexto(texto);
  const r3 = v => Math.round(v * 1000) / 1000;
  const fim = Math.min(dur ?? Infinity, seg + copia.dur);
  const novo = {
    chave: novas[j]?.chave ?? null, inicio: r3(seg), fim: Number.isFinite(fim) ? r3(fim) : null,
    palavras: copia.palavras ? copia.palavras.map(p => r3(seg + p)) : null, confianca, ...copia.quadro,
    // Veio com outra fonte (de outra música): a frase guarda a dela
    ...(copia.tipografia && !mesmaTipografia(copia.tipografia, L.tipografiaDe(f)) ? { tp: { ...copia.tipografia } } : {})
  };
  // Colou por cima do fim da de antes: ela acaba onde a colada começa
  const a = tempos[antes];
  if (a && L.marcado(a.fim) && a.fim > seg) a.fim = r3(seg);
  await gravarLetra({ ...f, texto, tempos: [...tempos.slice(0, j), novo, ...tempos.slice(j)] });
  return { i: j };
}

/** Apaga a frase i da letra (o texto e o tempo dela). Volta o texto apagado. */
export async function apagarLinha(m, i) {
  const f = letraDe(m);
  const sem = f && semALinha(f, i);
  if (!sem) return null;
  await gravarLetra({ ...f, texto: sem.texto, tempos: sem.tempos });
  return sem.nome;
}
/** A letra sem a linha i (o texto e os tempos), sem gravar. */
function semALinha(f, i) {
  const linhas = L.analisarTexto(f.texto);
  const l = linhas[i];
  if (!l) return null;
  const tempos = L.realinhar(linhas, f.tempos).map(t => ({ ...t }));
  // Fica um vão no lugar dela (como num editor de vídeo): a frase de antes não estica pra cobrir
  const t = tempos[i];
  if (L.marcado(t?.inicio)) {
    let antes = -1;
    tempos.forEach((o, x) => { if (x !== i && L.marcado(o.inicio) && o.inicio < t.inicio && (antes < 0 || o.inicio > tempos[antes].inicio)) antes = x; });
    const a = tempos[antes];
    if (a && !(L.marcado(a.fim) && a.fim <= t.inicio)) a.fim = t.inicio;
  }
  const fonte = String(f.texto).split(/\r?\n/);
  fonte.splice(l.fonteIdx, 1);
  return { texto: fonte.join('\n'), tempos: tempos.filter((_, x) => x !== i), nome: l.midia ? (l.midia.nome || 'Logo') : l.texto.replace(/\*/g, '') };
}
/**
 * Arrasta a frase i inteira pra começar no segundo `seg` (a duração e as palavras vão junto).
 * Passou por cima de outras frases: o texto se reordena pelo tempo. Volta { i } (o índice novo).
 */
export async function moverLinha(m, i, seg, dur) {
  const f = letraDe(m);
  const copia = f && copiarLinha(m, i, dur);
  if (!copia) return null;
  const sem = semALinha(f, i);
  const t = L.realinhar(L.analisarTexto(f.texto), f.tempos)[i];
  // A frase guarda o que tinha (a fonte própria e a confiança da marcação)
  return porFrase({ ...f, ...sem }, { ...copia, tipografia: t.tp ? copia.tipografia : null }, seg, dur, t.confianca ?? null);
}

/** O texto da linha i como está escrito (com * e ** dos destaques), pra editar. */
export function textoCruDaLinha(m, i) {
  const f = letraDe(m);
  const l = f && L.analisarTexto(f.texto)[i];
  return l ? String(f.texto).split(/\r?\n/)[l.fonteIdx].trim() : null;
}
/** Troca o texto da linha i; o tempo dela fica (as palavras, se o número de palavras não mudar). */
export async function mudarTextoDaLinha(m, i, novo) {
  const f = letraDe(m);
  const linhas = f && L.analisarTexto(f.texto);
  const l = linhas?.[i];
  if (!l) return null;
  const texto = String(novo || '').replace(/[\r\n]+/g, ' ').trim();
  if (!texto) return null;
  const fonte = String(f.texto).split(/\r?\n/);
  fonte[l.fonteIdx] = texto;
  const antigos = L.realinhar(linhas, f.tempos);
  const novas = L.analisarTexto(fonte.join('\n'));
  // Mesma quantidade de linhas: a editada fica com o tempo dela, mesmo num refrão que se repete
  // (casar pelo texto, aí, pegaria a repetição errada)
  const tempos = novas.length === linhas.length
    ? antigos.map((t, x) => (x === i ? { ...t, chave: novas[i].chave, palavras: t.palavras?.length === novas[i].palavras?.length ? t.palavras : null } : t))
    : L.realinhar(novas, antigos);
  return gravarLetra({ ...f, texto: fonte.join('\n'), tempos });
}
