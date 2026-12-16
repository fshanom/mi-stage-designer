// Mídia entre as frases: imagens e vídeos guardados no show (data/visual/midias/),
// prontos pra desenhar no canvas do telão. Ao vivo o vídeo segue o tempo da música;
// na exportação cada quadro busca o instante exato.
(() => {
  'use strict';
  const BASE = '/visual/api/midias';
  const url = (nome) => `${BASE}/${encodeURIComponent(nome)}`;
  const EXT_VIDEO = /\.(mp4|mov|m4v|webm)$/i;
  const EXT_ACEITAS = /\.(png|jpe?g|webp|gif|svg|mp4|mov|m4v|webm)$/i;
  const tipoDe = (nome) => (EXT_VIDEO.test(nome) ? 'video' : 'imagem');
  const aceita = (f) => EXT_ACEITAS.test(f.name) || /^(image|video)\//.test(f.type);

  let lista = [];
  const vivo = new Map();     // nome -> item (prévia e telão)
  const exportar = new Map(); // nome -> item (só a exportação mexe)
  let usadosNoQuadro = new Set();

  function criar(nome, paraExportar) {
    const tipo = tipoDe(nome);
    const item = { nome, tipo, el: null, pronto: false, erro: false };
    if (tipo === 'video') {
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.loop = !paraExportar;
      v.addEventListener('loadeddata', () => { item.pronto = true; });
      v.addEventListener('error', () => { item.erro = true; });
      v.src = url(nome);
      item.el = v;
    } else {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => { item.pronto = true; };
      img.onerror = () => { item.erro = true; };
      img.src = url(nome);
      item.el = img;
    }
    return item;
  }

  function obter(nome, mapa, paraExportar = false) {
    let it = mapa.get(nome);
    if (!it) { it = criar(nome, paraExportar); mapa.set(nome, it); }
    return it;
  }

  /** Ao vivo: o elemento pronto pra desenhar (ou null). t = segundos desde que a mídia entrou. */
  function paraTela(midia, t, tocando) {
    const it = obter(midia.nome, vivo);
    if (it.erro) return null;
    usadosNoQuadro.add(it);
    if (it.tipo !== 'video') return it.pronto ? it.el : null;
    const v = it.el;
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    if (dur) {
      const alvo = Math.max(0, t) % dur;
      const virando = alvo < 0.3 && v.currentTime > dur - 0.3;
      if (Math.abs(v.currentTime - alvo) > 0.3 && !virando) v.currentTime = alvo;
    }
    if (tocando && v.paused) v.play().catch(() => {});
    if (!tocando && !v.paused) v.pause();
    return v.readyState >= 2 ? v : null;
  }

  /** Carrega antes da hora o que a música vai usar (o vídeo entra sem atraso). */
  function preparar(nomes) { for (const n of nomes || []) obter(n, vivo); }

  /** Depois de cada quadro: vídeo que saiu da tela para de tocar. */
  function fimDoQuadro() {
    for (const it of vivo.values()) {
      if (it.tipo === 'video' && !usadosNoQuadro.has(it) && !it.el.paused) it.el.pause();
    }
    usadosNoQuadro = new Set();
  }

  function esperarPronto(it) {
    if (it.pronto || it.erro) return Promise.resolve();
    return new Promise((ok) => {
      const fim = () => { clearTimeout(tm); ok(); };
      const tm = setTimeout(fim, 10000);
      it.el.addEventListener(it.tipo === 'video' ? 'loadeddata' : 'load', fim, { once: true });
      it.el.addEventListener('error', fim, { once: true });
    });
  }

  /** Exportação: o quadro exato do vídeo no instante t (ou a imagem carregada). */
  async function quadroExato(midia, t) {
    const it = obter(midia.nome, exportar, true);
    await esperarPronto(it);
    if (it.erro || !it.pronto) return null;
    if (it.tipo !== 'video') return it.el;
    const v = it.el;
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const alvo = dur ? Math.max(0, t) % dur : 0;
    if (Math.abs(v.currentTime - alvo) > 0.001) {
      await new Promise((ok) => {
        const fim = () => { clearTimeout(tm); v.removeEventListener('seeked', fim); ok(); };
        const tm = setTimeout(fim, 3000);
        v.addEventListener('seeked', fim);
        v.currentTime = alvo;
      });
    }
    return v;
  }

  async function atualizar() {
    try {
      const r = await fetch(BASE, { cache: 'no-store' });
      lista = (await r.json()).midias || [];
    } catch {
      lista = [];
    }
    return lista;
  }

  async function enviar(arquivo) {
    const r = await fetch(BASE, {
      method: 'POST',
      headers: { 'x-nome': encodeURIComponent(arquivo.name) },
      body: arquivo
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Não deu pra guardar.');
    lista = d.midias || lista;
    return d.midia;
  }

  async function apagar(nome) {
    const r = await fetch(url(nome), { method: 'DELETE' });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Não deu pra apagar.');
    for (const mapa of [vivo, exportar]) {
      const it = mapa.get(nome);
      if (it && it.tipo === 'video') { it.el.pause(); it.el.removeAttribute('src'); it.el.load(); }
      mapa.delete(nome);
    }
    lista = d.midias || [];
  }

  window.MI_MIDIAS = {
    url, tipoDe, aceita,
    get lista() { return lista; },
    atualizar, enviar, apagar,
    paraTela, preparar, fimDoQuadro, quadroExato
  };
})();
