import fs from 'node:fs';
import path from 'node:path';

// Estado compartilhado pelo editor, telão e controle remoto. O tempo vem do motor de luz.
export function criarVisualVivo({ pasta, presets, letras, autorizado }) {
  const arquivo = path.join(pasta, 'ao-vivo.json');
  let salvo = {};
  if (fs.existsSync(arquivo)) salvo = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
  let config = salvo.config || {};
  let prefs = salvo.prefs || { ativa: true, adiantarMs: 0, estilo: 'palavra' };
  let logos = salvo.logos || [];
  let vinculos = salvo.vinculos || {};
  let versao = 1;
  let instante = performance.now(), segundos = 0;
  let ultimaCena, ultimaRegiao;
  let salvarTimer;
  let extras = {}, extrasEm = 0;
  const ouvintes = new Map();
  const faixas = {
    scene: [0, 15], symmetry: [0, 2], density: [0.1, 4], intensity: [0, 4],
    haloStrength: [0, 2], grain: [0, 2], vignette: [0, 2], logoScale: [0.01, 3],
    loopDuration: [0.1, 600], loopBeats: [1, 128], exportCustomW: [320, 4096],
    exportCustomH: [240, 4096], exportFps: [15, 60], exportBitrate: [4000000, 60000000]
  };
  const textos = ['paletteId', 'logoMode', 'activeLogoId', 'logoStyle', 'logoMotion', 'textTitle', 'textSub', 'exportRes', 'exportFilename', 'aspect'];
  function limpar(c) {
    const r = {};
    for (const [k, [min, max]] of Object.entries(faixas)) {
      if (c[k] !== undefined && Number.isFinite(Number(c[k]))) r[k] = Math.max(min, Math.min(max, Number(c[k])));
    }
    for (const k of ['scene', 'symmetry']) if (k in r) r[k] = Math.round(r[k]);
    for (const k of textos) if (k in c) r[k] = c[k] === null ? null : String(c[k]).slice(0, 500);
    for (const k of ['playing', 'blackout', 'syncBpm']) if (k in c) r[k] = Boolean(c[k]);
    if (c.colors) {
      r.colors = { ...config.colors };
      for (const k of ['bg', 'primary', 'secondary', 'accent', 'logo']) {
        if (/^#[0-9a-f]{6}$/i.test(c.colors[k])) r.colors[k] = c.colors[k];
      }
    }
    return r;
  }
  function tempo() {
    const agora = performance.now();
    if (config.playing !== false) segundos += (agora - instante) / 1000;
    instante = agora;
    return segundos;
  }
  function gravar() {
    clearTimeout(salvarTimer);
    const tmp = `${arquivo}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ config, prefs, logos, vinculos }, null, 2));
    fs.renameSync(tmp, arquivo);
  }
  function mudou() {
    versao++;
    clearTimeout(salvarTimer);
    salvarTimer = setTimeout(gravar, 300);
  }
  function alterar(body) {
    tempo();
    if (body.extras) {
      extras = {
        strobeHeld: Boolean(body.extras.strobeHeld),
        audioEnergy: Math.max(0, Math.min(1, Number(body.extras.audioEnergy) || 0)),
        bassEnergy: Math.max(0, Math.min(1, Number(body.extras.bassEnergy) || 0))
      };
      extrasEm = performance.now();
    }
    if (body.config) config = { ...config, ...limpar(body.config) };
    if (body.prefs) prefs = {
      ativa: body.prefs.ativa !== false,
      adiantarMs: Math.max(-5000, Math.min(5000, Number(body.prefs.adiantarMs) || 0)),
      estilo: body.prefs.estilo === 'linha' ? 'linha' : 'palavra'
    };
    if (Array.isArray(body.logos)) logos = body.logos.slice(0, 32).filter(l =>
      typeof l.id === 'string' && ['svg', 'png'].includes(l.type) && typeof l.data === 'string'
    ).map(l => ({ id: l.id.slice(0, 100), name: String(l.name || 'Logo').slice(0, 100), type: l.type, data: l.data }));
    if (body.vinculos && typeof body.vinculos === 'object' && !Array.isArray(body.vinculos)) {
      vinculos = Object.fromEntries(Object.entries(body.vinculos).filter(([k, v]) => k.length < 100 && typeof v === 'string' && v.length < 100));
    }
    if (body.preset) {
      const p = presets().find(p => p.id === body.preset);
      if (!p) throw Object.assign(new Error('Preset não encontrado'), { status: 404 });
      config = { ...config, ...limpar(p.config) };
    }
    if (body.config || body.prefs || body.logos || body.vinculos || body.preset) mudou();
    return estado();
  }
  function estado() { return { config, prefs, logos, vinculos, versao, segundos: tempo() }; }
  function atualizar(luz, reaper) {
    // Visual da música entra na mudança de região; a cue pode substituí-lo em seguida.
    const regiao = reaper.regiaoEm(reaper.posicaoAgora())?.nome || null;
    if (regiao !== ultimaRegiao) {
      ultimaRegiao = regiao;
      const chave = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const letra = regiao && letras().find(m => chave(m.regiao || m.nome) === chave(regiao));
      if (letra?.visual) { config = { ...config, ...limpar(letra.visual) }; mudou(); }
    }
    const entrada = `${luz.modo}/${luz.musica}/${luz.cueIdx}/${luz.cena}`;
    if (entrada !== ultimaCena) {
      ultimaCena = entrada;
      const preset = presets().find(p => p.id === vinculos[luz.cena]);
      if (preset) { config = { ...config, ...limpar(preset.config) }; mudou(); }
    }
    const { logos: _logos, ...leve } = estado();
    const msg = `data: ${JSON.stringify({
      ...leve, logoIds: logos.map(l => l.id), beat: luz.beat, bpm: luz.bpm,
      extras: performance.now() - extrasEm < 500 ? extras : { strobeHeld: false, audioEnergy: 0, bassEnergy: 0 }
    })}\n\n`;
    for (const [res, req] of ouvintes) {
      if (!autorizado(req)) { res.end(); ouvintes.delete(res); }
      else if (!res.destroyed && res.writableLength < 1024 * 1024) res.write(msg);
    }
  }
  return {
    estado, alterar, atualizar,
    conectar(req, res) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      ouvintes.set(res, req);
      req.on('close', () => ouvintes.delete(res));
    },
    parar() { gravar(); for (const res of ouvintes.keys()) res.end(); }
  };
}
