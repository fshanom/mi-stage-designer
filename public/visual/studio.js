// MI Visual Studio: visuais em loop pro telão da Memórias Idôneas (preview ao vivo + MP4 H.264 nativo)
(() => {
  'use strict';
  const fetch = (url, options) => window.fetch(url.startsWith('/api/') ? `/visual${url}` : url, options);

  const TAU = Math.PI * 2;

  const { SCENES, PALETTE_GROUPS, PALETTES } = window.MI_CATALOGO;

  // Títulos com letras misturadas (guia, seção 4): 3 a 6 trocas, nunca a mesma fonte em letras vizinhas.
  const TITULOS = {
    cenas:    { texto: 'CENAS',    trocas: { 1: 'pixel', 3: 'gotica', 4: 'serifa-italica' } },
    cores:    { texto: 'CORES',    trocas: { 1: 'gotica', 3: 'pixel', 4: 'germania' } },
    logo:     { texto: 'LOGO',     trocas: { 1: 'serifa-italica', 2: 'pixel', 3: 'gotica' } },
    letras:   { texto: 'LETRAS',   trocas: { 1: 'pixel', 3: 'gotica', 5: 'serifa-italica' } },
    exportar: { texto: 'EXPORTAR', trocas: { 2: 'pixel', 3: 'serifa-italica', 5: 'gotica', 7: 'germania' } }
  };

  // Fontes do texto no telão: título em Overused Grotesk Black, linha de baixo em Avant Garde Demi
  const FONTE_TITULO = '"Overused Grotesk", "Avant Garde", "Arial Black", sans-serif';
  const FONTE_TEXTO = '"Avant Garde", "Avenir Next", sans-serif';

  const state = {
    scene: 0,
    symmetry: 0,
    paletteId: 'funeral',
    colors: {
      bg: '#111314',
      primary: '#e8e3d1',
      secondary: '#6f6c64',
      accent: '#050606',
      logo: '#e8e3d1'
    },
    density: 1.0,
    intensity: 1.0,
    haloStrength: 0.75,
    grain: 0.38,
    vignette: 0.45,
    logoMode: 'single',    // single | cycle | none
    activeLogoId: null,
    logoStyle: 'solid',    // solid | original | plate | outline | invert
    logoMotion: 'breathe', // breathe | glitch | pulse | float | static
    logoLetra: 'canto-ie', // com a letra: canto-ie | canto-id | canto-se | canto-sd | meio | nenhuma
    logoScale: 0.56,
    textTitle: '',
    textSub: '',
    loopDuration: 12,
    playing: true,
    phase: 0,
    aspect: '16:9',
    stageMode: false,
    blackout: false,
    blackoutAmount: 0,
    strobeHeld: false,
    strobeAmount: 0,
    audioEnabled: false,
    audioEnergy: 0,
    bassEnergy: 0,
    rendering: false,
    // Export settings
    exportRes: '1920x1080',
    exportCustomW: 1920,
    exportCustomH: 1080,
    exportFps: 60,
    exportBitrate: 24_000_000,
    exportFilename: ''
  };
  // A aba Letras precisa do estado já no carregamento (antes do boot terminar)
  window.MI_VISUAL_STUDIO = { state };

  // Logo library: [{ id, name, originalCanvas, aspect, thumbUrl, tintCache: Map<color, canvas> }]
  const logoLibrary = [];
  const renderQueue = [];
  let savedPresets = [];

  // ---------------------------------------------------------------------------
  // Dual-Pipeline Renderer (Live Viewport Pipeline + Dedicated Offscreen Export Pipeline)
  // ---------------------------------------------------------------------------
  function createRenderPipeline(targetCanvas) {
    const ctx = targetCanvas.getContext('2d', { alpha: false });
    const glCanvas = document.createElement('canvas');
    const gl = glCanvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true
    });
    if (!gl) throw new Error('WebGL indisponível neste navegador.');

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(s));
      }
      return s;
    };

    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, window.MI_SHADERS.vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, window.MI_SHADERS.fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program));
    }
    gl.useProgram(program);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1, 1, -1, -1, 1,
      -1, 1, 1, -1, 1, 1
    ]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const U = {};
    [
      'u_res', 'u_phase', 'u_scene', 'u_symmetry',
      'u_bg', 'u_primary', 'u_secondary', 'u_accent',
      'u_density', 'u_intensity', 'u_grain', 'u_vignette',
      'u_audio', 'u_bass', 'u_strobe',
      'u_halo', 'u_haloAspect', 'u_haloCentro', 'u_grainSteps', 'u_beats'
    ].forEach(n => { U[n] = gl.getUniformLocation(program, n); });

    const scratch = document.createElement('canvas');
    const scratchCtx = scratch.getContext('2d');

    return { canvas: targetCanvas, ctx, glCanvas, gl, program, U, scratch, scratchCtx };
  }

  const liveCanvas = document.getElementById('stage-canvas');
  const livePipe = createRenderPipeline(liveCanvas);
  const exportCanvas = document.createElement('canvas');
  let exportPipe = null;

  function hexToRgb01(hex) {
    const clean = (hex || '#000000').replace('#', '');
    const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
    const num = parseInt(full, 16) || 0;
    return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
  }

  // ---------------------------------------------------------------------------
  // Universal SVG / PNG Logo Ingestion with Optical Auto-Trimming
  // ---------------------------------------------------------------------------
  function normalizeSvgText(svgText) {
    // Ensure xmlns and crisp large rasterization dimensions for Chrome Image decoding
    let s = svgText.trim();
    if (!/xmlns=/i.test(s)) {
      s = s.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    const vbMatch = /viewBox=["']\s*([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)[,\s]+([-\d.]+)\s*["']/i.exec(s);
    let rw = 2048, rh = 2048;
    if (vbMatch) {
      const vw = parseFloat(vbMatch[3]) || 1000;
      const vh = parseFloat(vbMatch[4]) || 1000;
      if (vw >= vh) { rw = 2048; rh = Math.max(64, Math.round(2048 * (vh / vw))); }
      else { rh = 2048; rw = Math.max(64, Math.round(2048 * (vw / vh))); }
    }
    // Replace or inject width/height on root <svg ...>
    s = s.replace(/<svg\b([^>]*)>/i, (full, attrs) => {
      const cleaned = attrs
        .replace(/\bwidth\s*=\s*["'][^"']*["']/gi, '')
        .replace(/\bheight\s*=\s*["'][^"']*["']/gi, '');
      return `<svg${cleaned} width="${rw}" height="${rh}">`;
    });
    return s;
  }

  function loadImageFromSrc(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Falha ao decodificar imagem do logo'));
      img.src = src;
    });
  }

  async function ingestLogo({ id, name, type, data }) {
    let img;
    let blobUrl = null;
    try {
      if (type === 'svg') {
        const norm = normalizeSvgText(data);
        const blob = new Blob([norm], { type: 'image/svg+xml;charset=utf-8' });
        blobUrl = URL.createObjectURL(blob);
        img = await loadImageFromSrc(blobUrl);
      } else {
        img = await loadImageFromSrc(data);
      }
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    }

    const natW = img.naturalWidth || 1024;
    const natH = img.naturalHeight || 1024;
    const maxDim = 1800;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const rw = Math.max(32, Math.round(natW * scale));
    const rh = Math.max(32, Math.round(natH * scale));

    const tmp = document.createElement('canvas');
    tmp.width = rw;
    tmp.height = rh;
    const tctx = tmp.getContext('2d', { willReadFrequently: true });
    tctx.drawImage(img, 0, 0, rw, rh);

    // Scan tight optical bounding box on downscaled probe for instant speed
    const probeScale = Math.min(1, 320 / Math.max(rw, rh));
    const pw = Math.max(16, Math.round(rw * probeScale));
    const ph = Math.max(16, Math.round(rh * probeScale));
    const probe = document.createElement('canvas');
    probe.width = pw;
    probe.height = ph;
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    pctx.drawImage(tmp, 0, 0, pw, ph);

    const pixels = pctx.getImageData(0, 0, pw, ph).data;
    let minX = pw, minY = ph, maxX = 0, maxY = 0;
    let found = false;
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        if (pixels[(y * pw + x) * 4 + 3] > 14) {
          found = true;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    let cx = 0, cy = 0, cw = rw, ch = rh;
    if (found) {
      const inv = 1 / probeScale;
      const pad = 4;
      cx = Math.max(0, Math.floor(minX * inv) - pad);
      cy = Math.max(0, Math.floor(minY * inv) - pad);
      const ex = Math.min(rw, Math.ceil((maxX + 1) * inv) + pad);
      const ey = Math.min(rh, Math.ceil((maxY + 1) * inv) + pad);
      cw = Math.max(16, ex - cx);
      ch = Math.max(16, ey - cy);
    }

    const trimmed = document.createElement('canvas');
    trimmed.width = cw;
    trimmed.height = ch;
    trimmed.getContext('2d').drawImage(tmp, cx, cy, cw, ch, 0, 0, cw, ch);

    // Small crisp thumbnail for sidebar gallery
    const thumb = document.createElement('canvas');
    const tScale = Math.min(160 / cw, 92 / ch);
    thumb.width = Math.max(8, Math.round(cw * tScale));
    thumb.height = Math.max(8, Math.round(ch * tScale));
    const thCtx = thumb.getContext('2d');
    thCtx.drawImage(trimmed, 0, 0, thumb.width, thumb.height);
    // Tint preview cream if dark so it's always visible on dark sidebar
    thCtx.globalCompositeOperation = 'source-in';
    thCtx.fillStyle = '#e8e3d1';
    thCtx.fillRect(0, 0, thumb.width, thumb.height);

    const entry = {
      id: id || ('logo-' + Math.random().toString(36).slice(2, 9)),
      name: name || 'Logo',
      source: { type, data },
      originalCanvas: trimmed,
      w: cw,
      h: ch,
      aspect: cw / ch,
      thumbUrl: thumb.toDataURL('image/png'),
      tintCache: new Map()
    };

    logoLibrary.push(entry);
    if (!state.activeLogoId) state.activeLogoId = entry.id;
    return entry;
  }

  function getTintedLogoCanvas(logoEntry, colorHex) {
    if (logoEntry.tintCache.has(colorHex)) {
      return logoEntry.tintCache.get(colorHex);
    }
    if (logoEntry.tintCache.size > 12) logoEntry.tintCache.clear();
    const c = document.createElement('canvas');
    c.width = logoEntry.w;
    c.height = logoEntry.h;
    const cctx = c.getContext('2d');
    cctx.drawImage(logoEntry.originalCanvas, 0, 0);
    cctx.globalCompositeOperation = 'source-in';
    cctx.fillStyle = colorHex;
    cctx.fillRect(0, 0, c.width, c.height);
    logoEntry.tintCache.set(colorHex, c);
    return c;
  }

  function getActiveLogoEntry(cfg, phase) {
    if (cfg.logoMode === 'none' || logoLibrary.length === 0) return null;
    if (cfg.logoMode === 'cycle') {
      const idx = Math.floor(phase * logoLibrary.length) % logoLibrary.length;
      return logoLibrary[idx];
    }
    return logoLibrary.find(l => l.id === cfg.activeLogoId) || logoLibrary[0];
  }

  // ---------------------------------------------------------------------------
  // Scene 3: Infinite Kinetic Logo Wall (2D Layer using all loaded logos)
  // ---------------------------------------------------------------------------
  function drawMuralWall(ctx, w, h, phase, cfg) {
    if (logoLibrary.length === 0) return;
    const minDim = Math.min(w, h);
    const rowCount = Math.max(4, Math.round(5 * cfg.density));
    const rowH = h / rowCount;
    const angle = phase * TAU;

    ctx.save();
    for (let r = 0; r < rowCount; r++) {
      const logo = logoLibrary[r % logoLibrary.length];
      const tinted = getTintedLogoCanvas(logo, cfg.colors.primary);
      const drawH = rowH * 0.54;
      const drawW = drawH * logo.aspect;
      const gapX = Math.max(drawH * 0.65, minDim * 0.045);
      const tileW = drawW + gapX;

      const dir = (r % 2 === 0) ? 1 : -1;
      const speedTiles = (r % 3 === 0) ? 1 : 2;
      const rawOffset = dir * phase * tileW * speedTiles;
      const modOffset = ((rawOffset % tileW) + tileW) % tileW;
      const yCenter = (r + 0.5) * rowH;

      const rowWave = Math.sin(angle + r * 1.15);
      const baseAlpha = (r % 2 === 1 ? 0.22 : 0.34) + 0.12 * (0.5 + 0.5 * rowWave);
      const audioBoost = state.bassEnergy * 0.14;

      const startX = -tileW + modOffset;
      const count = Math.ceil((w + tileW * 2) / tileW);

      for (let i = 0; i < count; i++) {
        const xCenter = startX + i * tileW + tileW * 0.5;
        const nx = (xCenter / w) * 2 - 1;
        const sweep = 0.52 + 0.48 * Math.sin(nx * 2.4 + angle * dir + r * 0.9);
        ctx.globalAlpha = Math.min(0.85, (baseAlpha + audioBoost) * sweep);
        ctx.drawImage(tinted, xCenter - drawW * 0.5, yCenter - drawH * 0.5, drawW, drawH);
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Hero Logo & Text Compositor
  // ---------------------------------------------------------------------------
  function drawLogoGraphic(targetCtx, logo, cx, cy, drawW, drawH, cfg, minDim) {
    const x = cx - drawW * 0.5;
    const y = cy - drawH * 0.5;

    if (cfg.logoStyle === 'original') {
      targetCtx.drawImage(logo.originalCanvas, x, y, drawW, drawH);
      return;
    }

    if (cfg.logoStyle === 'invert') {
      const white = getTintedLogoCanvas(logo, '#ffffff');
      targetCtx.save();
      targetCtx.globalCompositeOperation = 'difference';
      targetCtx.drawImage(white, x, y, drawW, drawH);
      targetCtx.restore();
      return;
    }

    if (cfg.logoStyle === 'outline') {
      const echo = Math.max(4, minDim * 0.0085);
      const sec = getTintedLogoCanvas(logo, cfg.colors.secondary);
      const strokeImg = getTintedLogoCanvas(logo, cfg.colors.logo);
      const fillImg = getTintedLogoCanvas(logo, cfg.colors.bg);
      const sw = Math.max(2, minDim * 0.0036);

      targetCtx.save();
      targetCtx.globalAlpha = 0.45;
      targetCtx.drawImage(sec, x + echo, y + echo, drawW, drawH);
      targetCtx.globalAlpha = 0.98;
      // Crisp 8-direction outline
      const dirs = [[-1,0],[1,0],[0,-1],[0,1],[-0.7,-0.7],[0.7,-0.7],[-0.7,0.7],[0.7,0.7]];
      for (const [dx, dy] of dirs) {
        targetCtx.drawImage(strokeImg, x + dx * sw, y + dy * sw, drawW, drawH);
      }
      targetCtx.drawImage(fillImg, x, y, drawW, drawH);
      targetCtx.restore();
      return;
    }

    const solid = getTintedLogoCanvas(logo, cfg.colors.logo);
    targetCtx.drawImage(solid, x, y, drawW, drawH);
  }

  function renderHeroOverlay(pipe, w, h, phase, cfg, audioBass) {
    const ctx = pipe.ctx;
    const minDim = Math.min(w, h);
    const angle = phase * TAU;
    const logo = getActiveLogoEntry(cfg, phase);

    // Motion curves (100% periodic over [0, 1))
    let scaleMod = 1.0;
    let driftX = 0;
    let driftY = 0;
    let glitchStrength = 0;

    if (cfg.logoMotion === 'breathe') {
      scaleMod = 1.0 + 0.028 * Math.sin(angle) + audioBass * 0.055;
      driftY = Math.sin(angle * 2.0) * minDim * 0.006;
    } else if (cfg.logoMotion === 'pulse') {
      const beat = (phase * 4.0) % 1.0;
      const kick = Math.exp(-beat * 6.5);
      scaleMod = 1.0 + 0.065 * kick + audioBass * 0.07;
    } else if (cfg.logoMotion === 'float') {
      driftX = Math.sin(angle) * minDim * 0.018;
      driftY = Math.cos(angle * 2.0) * minDim * 0.014;
      scaleMod = 1.0 + 0.018 * Math.sin(angle) + audioBass * 0.04;
    } else if (cfg.logoMotion === 'glitch') {
      scaleMod = 1.0 + 0.014 * Math.sin(angle * 2.0) + audioBass * 0.06;
      const subBeat = (phase * 4.0) % 1.0;
      const burst = Math.max(0, 1.0 - Math.min(subBeat, 1.0 - subBeat) * 16.0);
      glitchStrength = Math.max(burst, audioBass > 0.62 ? (audioBass - 0.62) * 1.6 : 0);
    } else {
      scaleMod = 1.0 + audioBass * 0.04;
    }

    if (cfg.logoMode === 'cycle' && logoLibrary.length > 1) {
      const subBeat = (phase * logoLibrary.length) % 1.0;
      const edge = Math.min(subBeat, 1.0 - subBeat);
      if (edge < 0.04) glitchStrength = Math.max(glitchStrength, 1.0 - edge / 0.04);
    }

    const cx = w * 0.5 + driftX;
    const hasText = Boolean(cfg.textTitle && cfg.textTitle.trim());
    const cy = h * (hasText && logo ? 0.44 : 0.5) + driftY;

    if (logo) {
      const targetW = w * 0.72 * cfg.logoScale * scaleMod;
      const targetH = h * (hasText ? 0.48 : 0.62) * cfg.logoScale * scaleMod;
      const fit = Math.min(targetW / logo.w, targetH / logo.h);
      const drawW = logo.w * fit;
      const drawH = logo.h * fit;

      // Editorial backing plate (on 'plate' style, or automatically on Mural scene with solid)
      if (cfg.logoStyle === 'plate' || (cfg.scene === 3 && cfg.logoStyle === 'solid')) {
        const padX = Math.max(drawW * 0.14, minDim * 0.036);
        const padY = Math.max(drawH * 0.18, minDim * 0.036);
        const rx = cx - drawW * 0.5 - padX;
        const ry = cy - drawH * 0.5 - padY;
        const rw = drawW + padX * 2;
        const rh = drawH + padY * 2;
        const rad = Math.min(rw, rh) * 0.12;

        ctx.save();
        ctx.fillStyle = cfg.colors.bg;
        ctx.globalAlpha = cfg.logoStyle === 'plate' ? 0.94 : 0.88;
        ctx.beginPath();
        ctx.roundRect(rx, ry, rw, rh, rad);
        ctx.fill();
        ctx.strokeStyle = cfg.colors.logo;
        ctx.globalAlpha = 0.28;
        ctx.lineWidth = Math.max(1.5, minDim * 0.0022);
        ctx.stroke();
        ctx.restore();
      }

      if (glitchStrength > 0.04) {
        const pad = Math.ceil(minDim * 0.07);
        const bw = Math.min(w, Math.ceil(drawW + pad * 2));
        const bh = Math.min(h, Math.ceil(drawH + pad * 2));
        if (pipe.scratch.width !== bw || pipe.scratch.height !== bh) {
          pipe.scratch.width = bw;
          pipe.scratch.height = bh;
        }
        pipe.scratchCtx.clearRect(0, 0, bw, bh);
        drawLogoGraphic(pipe.scratchCtx, logo, bw * 0.5, bh * 0.5, drawW, drawH, cfg, minDim);

        const slices = 14;
        const sliceH = bh / slices;
        const maxShift = minDim * 0.045 * glitchStrength;
        const stepSeed = Math.floor(phase * cfg.loopDuration * 24);

        ctx.save();
        if (cfg.logoStyle === 'invert') ctx.globalCompositeOperation = 'difference';
        for (let i = 0; i < slices; i++) {
          const sy = i * sliceH;
          const hVal = Math.sin(i * 127.1 + stepSeed * 311.7) * 43758.5453;
          const rnd = (hVal - Math.floor(hVal)) * 2 - 1;
          const dx = Math.abs(rnd) > 0.35 ? rnd * maxShift : 0;
          ctx.drawImage(
            pipe.scratch,
            0, sy, bw, sliceH,
            cx - bw * 0.5 + dx, cy - bh * 0.5 + sy, bw, sliceH
          );
        }
        ctx.restore();
      } else {
        drawLogoGraphic(ctx, logo, cx, cy, drawW, drawH, cfg, minDim);
      }
    }

    // Optional Free Text Overlay
    if (hasText) {
      const title = cfg.textTitle.trim();
      const sub = (cfg.textSub || '').trim();
      const baseFont = Math.round(minDim * (logo ? 0.068 : 0.13) * Math.max(0.55, cfg.logoScale / 0.56) * scaleMod);
      const ty = logo ? h * 0.78 + driftY : h * 0.5 + driftY;

      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = cfg.colors.logo;
      ctx.font = `900 ${baseFont}px ${FONTE_TITULO}`;
      if (cfg.logoStyle === 'invert') {
        ctx.globalCompositeOperation = 'difference';
        ctx.fillStyle = '#ffffff';
      }
      ctx.letterSpacing = `${(-0.01 * baseFont).toFixed(2)}px`;
      ctx.fillText(title.toUpperCase(), cx, ty, w * 0.88);

      if (sub) {
        // Rótulo da marca: Avant Garde Demi, caixa alta, tracking 100
        const subFont = Math.max(14, Math.round(baseFont * 0.3));
        ctx.font = `600 ${subFont}px ${FONTE_TEXTO}`;
        ctx.letterSpacing = `${(0.1 * subFont).toFixed(2)}px`;
        ctx.globalAlpha = 0.82;
        ctx.fillText(sub.toUpperCase(), cx, ty + baseFont * 0.82, w * 0.84);
      }
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // Master Frame Renderer (works identically for Live Preview AND Export Pipe)
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Letra (modo lyric video): selo no canto + a linha atual, nas fontes da marca
  // ---------------------------------------------------------------------------
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const L = () => window.MI_LETRA;

  /** Fonte de um trecho da letra, pela tipografia da música (fonte, destaques). */
  function fonteLetra(estilo, px, tipografia) {
    return L().fonteCanvas(tipografia, estilo, px);
  }

  function seloDaBiblioteca() {
    return logoLibrary.find(l => l.id === 'mi-oval') || logoLibrary.find(l => /selo|oval/i.test(l.name)) || null;
  }

  /** Selo MI num canto (guia, seção 5: de baixo à esquerda); o trecho do telão escolhe o canto. */
  function desenharSelo(ctx, w, h, cfg, alpha) {
    const selo = seloDaBiblioteca();
    const lugar = String(cfg.logoLetra || 'canto-ie');
    if (!selo || alpha <= 0.001 || !lugar.startsWith('canto-')) return;
    const minDim = Math.min(w, h);
    const sw = minDim * 0.13;
    const sh = sw / selo.aspect;
    const m = minDim * 0.055;
    const x = lugar.endsWith('d') ? w - m - sw : m;
    const y = lugar.includes('-s') ? m : h - m - sh;
    ctx.save();
    ctx.globalAlpha = alpha * 0.92;
    ctx.drawImage(getTintedLogoCanvas(selo, cfg.colors.logo), x, y, sw, sh);
    ctx.restore();
  }

  /** Quebra a linha em até 2 linhas na tela; diminui a fonte se precisar. */
  function montarLinhas(ctx, palavras, base, maxW, tipografia) {
    for (let tentativa = 0; tentativa < 6; tentativa++) {
      ctx.font = fonteLetra('normal', base, tipografia);
      const espaco = ctx.measureText(' ').width;
      const medidas = palavras.map(p => p.trechos.map(t => {
        ctx.font = fonteLetra(t.estilo, base, tipografia);
        return ctx.measureText(t.texto).width;
      }));
      const larguras = medidas.map(m => m.reduce((a, b) => a + b, 0));
      const linhas = [];
      let atual = { idx: [], largura: 0 };
      larguras.forEach((lw, i) => {
        const nova = atual.idx.length ? atual.largura + espaco + lw : lw;
        if (atual.idx.length && nova > maxW) {
          linhas.push(atual);
          atual = { idx: [i], largura: lw };
        } else {
          atual.idx.push(i);
          atual.largura = nova;
        }
      });
      if (atual.idx.length) linhas.push(atual);
      const cabe = linhas.length <= 2 && larguras.every(lw => lw <= maxW);
      if (cabe || tentativa === 5) return { linhas, medidas, espaco, base };
      base *= 0.88;
    }
  }

  /** Medidas da linha atual na tela (usadas pro respiro e pro desenho). */
  function layoutLetra(ctx, w, h, est, tipografia) {
    const tp = est.tipografia || tipografia || L().TIPOGRAFIA_PADRAO; // a frase pode ter a fonte de outra música
    const linha = L().aplicarCaixa(est.linha, tp.caixa);
    const q = est.quadro || { tam: 1, x: 0.5, y: 0.5 };
    const inicial = Math.min(w * 0.058, h * 0.1) * q.tam;
    const lay = montarLinhas(ctx, linha.palavras, inicial, w * 0.86, tp);
    lay.palavras = linha.palavras;
    lay.tipografia = tp;
    lay.lh = lay.base * 1.2;
    lay.largura = Math.max(...lay.linhas.map(l => l.largura));
    lay.altura = lay.linhas.length * lay.lh;
    // O centro da frase, sem deixar ela sair da tela (no canto, encosta na margem)
    const mx = w * 0.04, my = h * 0.05;
    lay.cx = Math.max(mx + lay.largura / 2, Math.min(w - mx - lay.largura / 2, q.x * w));
    lay.cy = Math.max(my + lay.altura / 2, Math.min(h - my - lay.altura / 2, q.y * h));
    if (lay.largura + 2 * mx > w) lay.cx = w / 2;
    return lay;
  }

  // ---------------------------------------------------------------------------
  // Mídia entre as frases: logo da banda, imagem ou vídeo no lugar da linha
  // ---------------------------------------------------------------------------
  const chaveLogo = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  function logoDaMidia(cfg, nome) {
    if (nome) {
      const k = chaveLogo(nome);
      const achado = logoLibrary.find(l => chaveLogo(l.name) === k || chaveLogo(l.id) === k);
      if (achado) return achado;
    }
    return logoLibrary.find(l => l.id === cfg.activeLogoId) || logoLibrary.find(l => l.id === 'mi-horizontal') || logoLibrary[0] || null;
  }

  /** Onde e como a mídia entra (null = ainda não carregou). */
  function medirMidia(w, h, cfg, letra, midia) {
    const est = letra.estado;
    let fonte = null;
    let nw = 0;
    let nh = 0;
    if (midia.tipo === 'logo') {
      const logo = logoDaMidia(cfg, midia.nome);
      if (!logo) return null;
      fonte = cfg.logoStyle === 'original' ? logo.originalCanvas : getTintedLogoCanvas(logo, cfg.colors.logo);
      nw = logo.w;
      nh = logo.h;
    } else {
      const el = letra.midiaEl;
      if (!el) return null;
      nw = el.videoWidth || el.naturalWidth || el.width;
      nh = el.videoHeight || el.naturalHeight || el.height;
      if (!nw || !nh) return null;
      fonte = el;
    }
    const entrada = easeOut(est.entrada);
    let s;
    if (midia.cheia) {
      s = Math.max(w / nw, h / nh);
    } else {
      const maxW = w * (midia.tipo === 'logo' ? 0.62 * Math.max(0.5, cfg.logoScale / 0.56) : 0.8);
      const maxH = h * (midia.tipo === 'logo' ? 0.5 * Math.max(0.5, cfg.logoScale / 0.56) : 0.74);
      s = Math.min(maxW / nw, maxH / nh) * (0.94 + 0.06 * entrada) * (est.quadro?.tam || 1);
    }
    const dw = nw * s, dh = nh * s;
    const q = midia.cheia ? { x: 0.5, y: 0.5 } : est.quadro || { x: 0.5, y: 0.5 };
    return {
      fonte,
      dw,
      dh,
      cx: dw >= w ? w / 2 : Math.max(dw / 2, Math.min(w - dw / 2, q.x * w)),
      cy: dh >= h ? h / 2 : Math.max(dh / 2, Math.min(h - dh / 2, q.y * h)),
      alpha: entrada * est.saida * letra.mix,
      escondeSelo: midia.cheia || midia.tipo === 'logo'
    };
  }

  function desenharMidia(ctx, w, h, q) {
    if (!q || q.alpha <= 0.002) return;
    ctx.save();
    ctx.globalAlpha = q.alpha;
    ctx.drawImage(q.fonte, (q.cx ?? w / 2) - q.dw / 2, (q.cy ?? h / 2) - q.dh / 2, q.dw, q.dh);
    ctx.restore();
  }

  function desenharLetra(ctx, w, h, cfg, letra, lay) {
    const est = letra.estado;
    if (!est || !lay) return;
    const palavras = lay.palavras;
    const { linhas, medidas, espaco, base, lh, tipografia } = lay;

    const aEntrada = easeOut(est.entrada);
    const alphaLinha = aEntrada * est.saida * letra.mix;
    if (alphaLinha <= 0.002) return;
    const subida = (1 - aEntrada) * base * 0.3;
    const y0 = (lay.cy ?? h * 0.5) - ((linhas.length - 1) * lh) / 2 + subida;
    const porPalavra = letra.estilo !== 'linha';

    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = cfg.colors.logo;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    // Sombra na cor do fundo: a letra fica legível sobre partes claras sem apagar a cena
    ctx.shadowColor = cfg.colors.bg;
    ctx.shadowBlur = base * 0.35;
    linhas.forEach((ln, r) => {
      let x = (lay.cx ?? w * 0.5) - ln.largura / 2;
      const y = y0 + r * lh;
      ln.idx.forEach((k) => {
        const p = porPalavra ? easeOut(est.palavras[k] || 0) : 1;
        ctx.globalAlpha = alphaLinha * (0.34 + 0.66 * p);
        const dy = porPalavra ? (1 - p) * base * 0.08 : 0;
        palavras[k].trechos.forEach((t, ti) => {
          ctx.font = fonteLetra(t.estilo, base, tipografia);
          ctx.fillText(t.texto, x, y + dy);
          x += medidas[k][ti];
        });
        x += espaco;
      });
    });
    ctx.restore();
  }

  /** Logo e texto do centro numa camada, pra sumir com transparência quando a letra entra. */
  function renderHeroComAlpha(pipe, w, h, phase, cfg, bass, alpha) {
    if (alpha >= 0.999) return renderHeroOverlay(pipe, w, h, phase, cfg, bass);
    if (alpha <= 0.001) return;
    if (!pipe.layer) {
      pipe.layer = document.createElement('canvas');
      pipe.layerCtx = pipe.layer.getContext('2d');
    }
    if (pipe.layer.width !== w || pipe.layer.height !== h) {
      pipe.layer.width = w;
      pipe.layer.height = h;
    }
    pipe.layerCtx.clearRect(0, 0, w, h);
    renderHeroOverlay({ ...pipe, ctx: pipe.layerCtx }, w, h, phase, cfg, bass);
    pipe.ctx.save();
    pipe.ctx.globalAlpha = alpha;
    pipe.ctx.drawImage(pipe.layer, 0, 0);
    pipe.ctx.restore();
  }

  /** Imagem ou vídeo da parte, no lugar da cena; com letra por cima, escurece um pouco pra ela ler.
   *  movimento: a capa não fica parada (deriva, aproxima, afasta, pulso e glitch na batida).
   *  t = segundos desde que a parte entrou; batida = posição em semínimas na música. */
  function desenharFundo(ctx, w, h, cfg, fundo, mixLetra) {
    const { el, cheia, escuro } = fundo;
    const nw = el.videoWidth || el.naturalWidth || el.width;
    const nh = el.videoHeight || el.naturalHeight || el.height;
    if (!nw || !nh) return;
    const t = Math.max(0, fundo.t || 0);
    const batida = Number.isFinite(fundo.batida) ? fundo.batida : t * 2;
    const fase = ((batida % 1) + 1) % 1; // 0 no tempo, sobe até a próxima batida
    const deriva = (k) => ({ zoom: 1.06 + 0.035 * Math.sin(t * 0.09) * k, dx: Math.sin(t * 0.061) * 0.022 * k, dy: Math.cos(t * 0.047) * 0.018 * k });
    let m = { zoom: 1, dx: 0, dy: 0 };
    switch (fundo.movimento) {
      case 'deriva': m = deriva(1); break;
      case 'aproxima': m = { zoom: 1.02 + 0.2 * (1 - Math.exp(-t / 45)), dx: 0, dy: 0 }; break;
      case 'afasta': m = { zoom: 1.22 - 0.2 * (1 - Math.exp(-t / 45)), dx: 0, dy: 0 }; break;
      case 'pulso': m = deriva(0.6); m.zoom += 0.045 * Math.exp(-fase * 7); break;
      case 'glitch': m = deriva(0.7); m.zoom += 0.02 * Math.exp(-fase * 9); break;
      default: break;
    }
    const s = (cheia ? Math.max(w / nw, h / nh) : Math.min(w * 0.8 / nw, h * 0.8 / nh)) * m.zoom;
    const dw = nw * s, dh = nh * s;
    // A deriva não pode mostrar a borda da imagem
    const folgaX = Math.max(0, (dw - (cheia ? w : dw / m.zoom)) / 2), folgaY = Math.max(0, (dh - (cheia ? h : dh / m.zoom)) / 2);
    const x = (w - dw) / 2 + Math.max(-folgaX, Math.min(folgaX, m.dx * w));
    const y = (h - dh) / 2 + Math.max(-folgaY, Math.min(folgaY, m.dy * h));
    ctx.drawImage(el, x, y, dw, dh);
    if (fundo.movimento === 'glitch') desenharGlitch(ctx, el, nw, nh, x, y, dw, dh, w, batida, fase);
    if (escuro * mixLetra > 0.002) {
      ctx.save();
      ctx.globalAlpha = escuro * mixLetra;
      ctx.fillStyle = cfg.colors.bg;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  /** Fatias da imagem que escorregam no começo de algumas batidas (sorteadas pela batida: o telão e a prévia batem). */
  function desenharGlitch(ctx, el, nw, nh, x, y, dw, dh, w, batida, fase) {
    const n = Math.floor(batida);
    const sorte = (k) => { const v = Math.sin((n + 1) * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
    if (sorte(0) > 0.45 || fase > 0.22) return; // ~metade das batidas, só no começo delas
    const forca = 1 - fase / 0.22;
    const fatias = 2 + Math.floor(sorte(1) * 4);
    ctx.save();
    for (let i = 0; i < fatias; i++) {
      const fy = sorte(2 + i) * 0.85, fh = 0.03 + sorte(10 + i) * 0.14;
      const desloc = (sorte(20 + i) - 0.5) * 0.12 * w * forca;
      ctx.globalAlpha = 1;
      ctx.drawImage(el, 0, fy * nh, nw, fh * nh, x + desloc, y + fy * dh, dw, fh * dh);
      // Uma sombra avermelhada deslocada, como o canal de cor separando
      ctx.globalAlpha = 0.35 * forca;
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = '#b3121c';
      ctx.fillRect(0, y + fy * dh, w, fh * dh * 0.18);
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.restore();
  }

  /**
   * Cena Carregando: barra de blocos que vai de 0 a 100% no tamanho do trecho do telão (trecho curto,
   * barra rápida). Fora da linha do tempo (aba Visual, miniatura) segue o loop.
   */
  function desenharCarregando(ctx, w, h, progresso, cfg) {
    const p = Math.max(0, Math.min(1, progresso));
    const minDim = Math.min(w, h);
    const temLogo = cfg.logoMode !== 'none' || Boolean(cfg.textTitle && cfg.textTitle.trim());
    const bw = Math.round(w * 0.56);
    const bh = Math.max(8, Math.round(minDim * 0.055));
    const x = Math.round((w - bw) / 2);
    const y = Math.round(temLogo ? h * 0.72 : (h - bh) / 2);
    const borda = Math.max(1, Math.round(minDim * 0.006));
    const folga = Math.max(1, Math.round(minDim * 0.008));
    const n = 24;
    const dentroW = bw - 2 * (borda + folga);
    const passo = dentroW / n;
    const blocoW = passo * 0.78;
    const cheios = p * n;
    ctx.save();
    // Moldura
    ctx.strokeStyle = cfg.colors.primary;
    ctx.lineWidth = borda;
    ctx.strokeRect(x + borda / 2, y + borda / 2, bw - borda, bh - borda);
    // Blocos: os cheios inteiros; o da vez pisca, já aceso na proporção do que falta pra ele
    const bx = x + borda + folga;
    const by = y + borda + folga;
    const bhi = bh - 2 * (borda + folga);
    const agora = performance.now() / 1000;
    for (let i = 0; i < n; i++) {
      if (i < Math.floor(cheios)) { ctx.globalAlpha = 1; }
      else if (i === Math.floor(cheios) && p < 1) {
        const parcial = cheios - i;
        ctx.globalAlpha = 0.25 + 0.5 * parcial * (0.6 + 0.4 * Math.sin(agora * 14));
      } else continue;
      ctx.fillStyle = cfg.colors.primary;
      ctx.fillRect(Math.round(bx + i * passo), by, Math.ceil(blocoW), bhi);
    }
    // Texto: CARREGANDO com reticências andando, e a porcentagem do lado
    ctx.globalAlpha = 1;
    const fonte = Math.max(9, Math.round(minDim * 0.042));
    ctx.font = `900 ${fonte}px ${FONTE_TITULO}`;
    ctx.fillStyle = cfg.colors.logo || cfg.colors.primary;
    ctx.textBaseline = 'alphabetic';
    const ty = y - Math.round(fonte * 0.55);
    const pontos = p >= 1 ? '' : '.'.repeat(1 + (Math.floor(agora * 2.5) % 3));
    ctx.textAlign = 'left';
    ctx.fillText(p >= 1 ? 'PRONTO' : `CARREGANDO${pontos}`, x, ty);
    ctx.textAlign = 'right';
    ctx.fillText(`${Math.floor(p * 100)}%`, x + bw, ty);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Transições entre trechos do telão: na troca, o último quadro do anterior fica guardado e sai
  // misturado com o novo (fade, glitch, varredura ou flash), no tempo que a linha do tempo pediu.
  // ---------------------------------------------------------------------------
  let transicao = null; // { tipo, dur, desde, antes: canvas, agora: canvas }
  function iniciarTransicao({ tipo, dur }) {
    const src = liveCanvas;
    if (!src.width || !src.height) return;
    const antes = document.createElement('canvas');
    antes.width = src.width;
    antes.height = src.height;
    antes.getContext('2d').drawImage(src, 0, 0);
    transicao = { tipo, dur: Math.max(0.05, Number(dur) || 0.5), desde: performance.now(), antes, agora: null };
  }
  function sorteio(semente) {
    let a = semente >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function desenharTransicao(ctx, w, h, now) {
    const t = transicao;
    const k = (now - t.desde) / 1000 / t.dur;
    if (k >= 1 || k < 0) { transicao = null; return; }
    const antes = t.antes;
    const cor = state.colors.primary;
    ctx.save();
    if (t.tipo === 'fade') {
      ctx.globalAlpha = 1 - k;
      ctx.drawImage(antes, 0, 0, w, h);
    } else if (t.tipo === 'varredura') {
      // O novo entra da esquerda pra direita, com uma linha de luz na frente
      const e = k * k * (3 - 2 * k);
      const x = e * w;
      if (w - x > 0.5) ctx.drawImage(antes, (x / w) * antes.width, 0, antes.width * (1 - e), antes.height, x, 0, w - x, h);
      ctx.fillStyle = cor;
      ctx.globalAlpha = 0.3;
      ctx.fillRect(x - w * 0.04, 0, w * 0.04, h);
      ctx.globalAlpha = 1;
      ctx.fillRect(x - Math.max(2, w * 0.004), 0, Math.max(2, w * 0.004), h);
    } else if (t.tipo === 'flash') {
      // Clareia o anterior até a cor cheia e abre no novo
      const pico = 0.3;
      if (k < pico) ctx.drawImage(antes, 0, 0, w, h);
      ctx.globalAlpha = k < pico ? k / pico : 1 - (k - pico) / (1 - pico);
      ctx.fillStyle = cor;
      ctx.fillRect(0, 0, w, h);
    } else if (t.tipo === 'glitch') {
      // Fatias deslocadas, ora do anterior, ora do novo; blocos e linhas invertidos. Muda a cada 40 ms.
      const agora = t.agora || (t.agora = document.createElement('canvas'));
      if (agora.width !== w || agora.height !== h) { agora.width = w; agora.height = h; }
      agora.getContext('2d').drawImage(ctx.canvas, 0, 0);
      const r = sorteio(Math.floor(now / 40));
      const forca = Math.sin(Math.PI * Math.min(1, k * 1.15));
      if (r() < 1 - k) ctx.drawImage(antes, 0, 0, w, h);
      const fatias = 5 + Math.floor(16 * forca);
      for (let i = 0; i < fatias; i++) {
        const y = r() * h;
        const fh = (0.008 + r() * 0.09) * h;
        const src = r() < 1 - k ? antes : agora;
        const esc = src.height / h;
        const dx = (r() - 0.5) * w * 0.3 * forca;
        ctx.drawImage(src, 0, y * esc, src.width, fh * esc, dx, y, w, fh);
        if (r() < 0.35) ctx.drawImage(src, 0, y * esc, src.width, fh * esc, dx - w * (0.01 + r() * 0.03) * forca, y, w, fh);
      }
      ctx.globalCompositeOperation = 'difference';
      ctx.fillStyle = cor;
      const blocos = Math.floor(7 * forca);
      for (let i = 0; i < blocos; i++) ctx.fillRect(r() * w, r() * h, (0.04 + r() * 0.3) * w, (0.005 + r() * 0.05) * h);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.18 * forca;
      ctx.fillStyle = '#000';
      for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 2);
    }
    ctx.restore();
  }

  /** Miniatura de um visual (pra linha do tempo escolher olhando). */
  let pipeMini = null;
  function miniatura(cfg) {
    pipeMini ||= createRenderPipeline(document.createElement('canvas'));
    // Pulso, Strobo, Tempestade e Blinder: a miniatura pega o clarão (no meio da volta a tela estaria apagada)
    renderFrameToPipeline(pipeMini, 192, 108, [19, 21, 28, 30].includes(cfg.scene) ? 0 : 0.3, cfg);
    return pipeMini.canvas.toDataURL('image/jpeg', 0.8);
  }

  function renderFrameToPipeline(pipe, w, h, phase, cfg, liveExtras = null, letra = null, fundo = null) {
    if (pipe.canvas.width !== w || pipe.canvas.height !== h) {
      pipe.canvas.width = w;
      pipe.canvas.height = h;
      pipe.glCanvas.width = w;
      pipe.glCanvas.height = h;
      pipe.gl.viewport(0, 0, w, h);
    }

    const audio = liveExtras ? liveExtras.audio : 0;
    const bass = liveExtras ? liveExtras.bass : 0;
    const strobe = liveExtras ? liveExtras.strobe : 0;
    const blackout = liveExtras ? liveExtras.blackout : 0;

    const activeLogo = getActiveLogoEntry(cfg, phase);
    const hasText = Boolean(cfg.textTitle && cfg.textTitle.trim());
    let haloVal = (activeLogo || hasText) ? cfg.haloStrength : 0.0;

    let haloAx = 0.42, haloAy = 0.24, haloCx = 0, haloCy = 0;
    if (activeLogo) {
      const base = 0.28 * (cfg.logoScale / 0.56);
      haloAx = Math.max(0.18, base * Math.sqrt(activeLogo.aspect));
      haloAy = Math.max(0.16, base / Math.sqrt(activeLogo.aspect));
    } else if (hasText) {
      haloAx = 0.52;
      haloAy = 0.18;
    }

    // Modo letra: o respiro abre do tamanho da linha (o shader mede em unidades do lado menor)
    const mixLetra = letra ? letra.mix : 0;
    const estLetra = mixLetra > 0 && letra.estado ? letra.estado : null;
    const midia = estLetra && estLetra.linha.midia ? estLetra.linha.midia : null;
    const layLetra = estLetra && !midia ? layoutLetra(pipe.ctx, w, h, estLetra, letra.tipografia) : null;
    const quadroMidia = midia ? medirMidia(w, h, cfg, letra, midia) : null;
    // "No meio": a logo grande continua entre as frases e sai só enquanto uma frase (ou imagem) está na tela
    const logoNoMeio = cfg.logoLetra === 'meio';
    const fraseNaTela = !estLetra ? 0 : quadroMidia ? (quadroMidia.alpha / Math.max(0.001, mixLetra)) : easeOut(estLetra.entrada) * estLetra.saida;
    const mixRespiro = logoNoMeio ? mixLetra * fraseNaTela : mixLetra;
    if (mixRespiro > 0) {
      const minDim = Math.min(w, h);
      const bloco = layLetra || (quadroMidia && !midia.cheia ? { largura: quadroMidia.dw, altura: quadroMidia.dh, cx: quadroMidia.cx, cy: quadroMidia.cy } : null);
      if (bloco) {
        // Respiro só do tamanho do bloco de texto (ou da imagem): o resto da cena continua à vista
        const alvoX = Math.max(0.3, (bloco.largura / 2 / minDim + 0.03) / 0.62);
        const alvoY = Math.max(0.12, (bloco.altura / 2 / minDim) / 0.75);
        const h0 = pipe.haloLetra || { x: alvoX, y: alvoY };
        pipe.haloLetra = { x: h0.x + (alvoX - h0.x) * 0.2, y: h0.y + (alvoY - h0.y) * 0.2 };
      }
      const hl = pipe.haloLetra || { x: 0.6, y: 0.2 };
      // A força segue o controle "Respiro atrás do logo e da letra" (aba Cena)
      haloVal = haloVal + (cfg.haloStrength - haloVal) * mixRespiro;
      haloAx = haloAx + (hl.x - haloAx) * mixRespiro;
      haloAy = haloAy + (hl.y - haloAy) * mixRespiro;
      // O respiro acompanha a frase (o shader conta y pra cima, em unidades do lado menor)
      const alvoC = bloco && (layLetra || quadroMidia) ? { x: ((bloco.cx ?? w / 2) - w / 2) / minDim, y: (h / 2 - (bloco.cy ?? h / 2)) / minDim } : { x: 0, y: 0 };
      const c0 = pipe.haloCentro || alvoC;
      pipe.haloCentro = { x: c0.x + (alvoC.x - c0.x) * 0.25, y: c0.y + (alvoC.y - c0.y) * 0.25 };
      haloCx = pipe.haloCentro.x * mixRespiro;
      haloCy = pipe.haloCentro.y * mixRespiro;
    }

    const { gl, program, U } = pipe;
    gl.useProgram(program);
    gl.uniform2f(U.u_res, w, h);
    gl.uniform1f(U.u_phase, phase);
    gl.uniform1i(U.u_scene, cfg.scene);
    gl.uniform1i(U.u_symmetry, cfg.symmetry);

    gl.uniform3fv(U.u_bg, hexToRgb01(cfg.colors.bg));
    gl.uniform3fv(U.u_primary, hexToRgb01(cfg.colors.primary));
    gl.uniform3fv(U.u_secondary, hexToRgb01(cfg.colors.secondary));
    gl.uniform3fv(U.u_accent, hexToRgb01(cfg.colors.accent));

    gl.uniform1f(U.u_density, cfg.density);
    gl.uniform1f(U.u_intensity, cfg.intensity);
    gl.uniform1f(U.u_grain, cfg.grain);
    gl.uniform1f(U.u_vignette, cfg.vignette);
    gl.uniform1f(U.u_audio, audio);
    gl.uniform1f(U.u_bass, bass);
    gl.uniform1f(U.u_strobe, strobe);
    gl.uniform1f(U.u_halo, haloVal);
    gl.uniform2f(U.u_haloAspect, haloAx, haloAy);
    gl.uniform2f(U.u_haloCentro, haloCx, haloCy);
    gl.uniform1f(U.u_grainSteps, Math.max(1, Math.round(cfg.loopDuration * 24)));
    // Batidas por volta (Pulso, Strobo…): no tempo da música, as do loop; solto, conta 120 BPM
    gl.uniform1f(U.u_beats, Math.max(1, Math.round(cfg.syncBpm ? cfg.loopBeats : cfg.loopDuration * 2)));

    gl.drawArrays(gl.TRIANGLES, 0, 6);

    pipe.ctx.globalCompositeOperation = 'source-over';
    pipe.ctx.globalAlpha = 1.0;
    // Imagem com a cena por cima: a imagem embaixo e a cena clareando (o escuro da cena some)
    const cenaPorCima = fundo && fundo.cena > 0.001 ? fundo.cena : 0;
    if (cenaPorCima) desenharFundo(pipe.ctx, w, h, cfg, fundo, mixLetra);
    pipe.ctx.globalCompositeOperation = cenaPorCima ? 'screen' : 'source-over';
    pipe.ctx.globalAlpha = cenaPorCima || 1.0;
    pipe.ctx.drawImage(pipe.glCanvas, 0, 0, w, h);
    if (cfg.scene === 3) drawMuralWall(pipe.ctx, w, h, phase, cfg);
    if (cfg.scene === 16) desenharCarregando(pipe.ctx, w, h, cfg.progressoTrecho ?? phase, cfg);
    pipe.ctx.globalCompositeOperation = 'source-over';
    pipe.ctx.globalAlpha = 1.0;

    if (fundo && !cenaPorCima) desenharFundo(pipe.ctx, w, h, cfg, fundo, mixLetra);
    renderHeroComAlpha(pipe, w, h, phase, cfg, bass, 1 - (logoNoMeio ? mixLetra * fraseNaTela : mixLetra));
    if (mixLetra > 0.001) {
      const semSelo = quadroMidia && quadroMidia.escondeSelo ? quadroMidia.alpha : 0;
      desenharSelo(pipe.ctx, w, h, cfg, mixLetra * (1 - semSelo));
      if (midia) desenharMidia(pipe.ctx, w, h, quadroMidia);
      else desenharLetra(pipe.ctx, w, h, cfg, letra, layLetra);
    }

    if (blackout > 0.002) {
      pipe.ctx.save();
      pipe.ctx.fillStyle = '#000000';
      pipe.ctx.globalAlpha = Math.min(1, blackout);
      pipe.ctx.fillRect(0, 0, w, h);
      pipe.ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // Aspect Ratio Framing for Preview Stage
  // ---------------------------------------------------------------------------
  function layoutStageFrame() {
    const vp = document.getElementById('viewport');
    const frame = document.getElementById('stage-frame');
    if (state.stageMode) {
      frame.style.width = '100vw';
      frame.style.height = '100vh';
      return;
    }

    const pad = document.body.classList.contains('previa') ? 0 : 40;
    const availW = Math.max(pad ? 240 : 1, vp.clientWidth - pad);
    const availH = Math.max(pad ? 160 : 1, vp.clientHeight - pad);

    const [aw, ah] = state.aspect.split(':').map(Number);
    const targetRatio = (aw && ah) ? aw / ah : 16 / 9;

    let fw, fh;
    if (availW / availH > targetRatio) {
      fh = availH;
      fw = fh * targetRatio;
    } else {
      fw = availW;
      fh = fw / targetRatio;
    }
    frame.style.width = `${Math.round(fw)}px`;
    frame.style.height = `${Math.round(fh)}px`;
  }

  window.addEventListener('resize', layoutStageFrame);

  // ---------------------------------------------------------------------------
  // Optional Live Audio Reactivity
  // ---------------------------------------------------------------------------
  let audioCtx = null, analyser = null, audioData = null, audioStream = null;

  async function toggleAudio() {
    if (state.audioEnabled) {
      state.audioEnabled = false;
      state.audioEnergy = 0;
      state.bassEnergy = 0;
      if (audioStream) audioStream.getTracks().forEach(t => t.stop());
      if (audioCtx) audioCtx.close().catch(() => {});
      audioStream = audioCtx = analyser = null;
      syncUI();
      return;
    }
    try {
      audioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = audioCtx.createMediaStreamSource(audioStream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      src.connect(analyser);
      audioData = new Uint8Array(analyser.frequencyBinCount);
      state.audioEnabled = true;
      showToast('Som ligado. O visual reage à banda.');
    } catch {
      showToast('Sem acesso ao microfone. Segue no loop.');
      state.audioEnabled = false;
    }
    syncUI();
  }

  function sampleAudio() {
    if (!state.audioEnabled || !analyser) {
      state.audioEnergy *= 0.88;
      state.bassEnergy *= 0.88;
      return;
    }
    analyser.getByteFrequencyData(audioData);
    let bass = 0;
    for (let i = 0; i < 10; i++) bass += audioData[i];
    let total = 0;
    for (let i = 0; i < audioData.length; i++) total += audioData[i];
    state.bassEnergy += (Math.min(1, (bass / 2550) * 1.45) - state.bassEnergy) * 0.32;
    state.audioEnergy += (Math.min(1, (total / (audioData.length * 255)) * 1.6) - state.audioEnergy) * 0.25;
  }

  // ---------------------------------------------------------------------------
  // Animation Loop
  // ---------------------------------------------------------------------------
  let lastTs = performance.now();
  const loopFillEl = document.getElementById('loop-bar-fill');
  const loopReadoutEl = document.getElementById('loop-readout');

  function tick(now) {
    requestAnimationFrame(tick);
    const dt = Math.min(0.1, (now - lastTs) / 1000);
    lastTs = now;

    // Exportação tem pipeline próprio; a prévia e o telão continuam rodando.

    const telao = window.MI_STAGE?.telao?.() || null; // a troca desta parte da música
    // Quanto do trecho já passou (a cena Carregando enche nesse ritmo); sem trecho, segue o loop
    state.progressoTrecho = telao && telao.dur > 0 ? Math.min(1, telao.t / telao.dur) : null;
    // O blackout do botão escurece suave; o preto da linha do tempo corta seco (sem a cena de baixo vazar).
    // Pra entrar ou sair do preto com fade, é a transição do trecho que faz
    state.blackoutAmount += ((state.blackout ? 1 : 0) - state.blackoutAmount) * Math.min(1, dt * 8);
    state.strobeAmount += ((state.strobeHeld ? 1 : 0) - state.strobeAmount) * Math.min(1, dt * 18);

    if (state.playing) {
      state.phase = (state.phase + dt / state.loopDuration) % 1.0;
    }
    sampleAudio();

    const frame = document.getElementById('stage-frame');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(320, Math.round(frame.clientWidth * dpr));
    const h = Math.max(180, Math.round(frame.clientHeight * dpr));

    // A aba Letras diz qual linha está no ar (pelo Reaper ou pelo áudio carregado)
    let letra = null;
    try { letra = window.MI_LETRAS_UI ? window.MI_LETRAS_UI.quadro(now, dt) : null; } catch (err) { console.error(err); }
    if (telao?.semLetra) letra = null; // show parado: o verso onde parou não fica por cima
    window.MI_STAGE?.quadro(now);

    const elFundo = telao?.midia && window.MI_MIDIAS ? window.MI_MIDIAS.paraTela(telao.midia, telao.t, telao.tocando) : null;
    renderFrameToPipeline(livePipe, w, h, state.phase, state, {
      audio: state.audioEnergy,
      bass: state.bassEnergy,
      strobe: state.strobeAmount,
      blackout: telao?.preto ? 1 : state.blackoutAmount
    }, letra, elFundo ? { el: elFundo, cheia: telao.midia.cheia, escuro: telao.midia.escuro, movimento: telao.midia.movimento, cena: telao.midia.cena, t: telao.t, batida: state.batida } : null);
    if (window.MI_MIDIAS) window.MI_MIDIAS.fimDoQuadro();
    if (transicao) desenharTransicao(livePipe.ctx, w, h, now);

    if (loopFillEl) loopFillEl.style.width = `${(state.phase * 100).toFixed(1)}%`;
    if (loopReadoutEl) {
      const s = (state.phase * state.loopDuration).toFixed(1).padStart(4, '0');
      loopReadoutEl.textContent = `${s}s / ${state.loopDuration.toFixed(1)}s`;
    }
  }

  // ---------------------------------------------------------------------------
  // Native Hardware H.264 MP4 Exporter (Streams exact frames -> server -> AVAssetWriter)
  // ---------------------------------------------------------------------------
  function getExportDims(cfg) {
    if (cfg.exportRes === 'custom') {
      return {
        w: Math.max(320, Math.min(4096, Math.round((Number(cfg.exportCustomW) || 1920) / 2) * 2)),
        h: Math.max(240, Math.min(4096, Math.round((Number(cfg.exportCustomH) || 1080) / 2) * 2))
      };
    }
    const [w, h] = cfg.exportRes.split('x').map(Number);
    return { w: w || 1920, h: h || 1080 };
  }

  function buildSuggestedFilename(cfg) {
    if (cfg.musica) {
      const { w, h } = getExportDims(cfg);
      return `${window.MI_LETRA.slug(cfg.musica.nome)}_letra_${w}x${h}_${cfg.exportFps}fps`;
    }
    if (cfg.exportFilename && cfg.exportFilename.trim()) {
      return cfg.exportFilename.trim();
    }
    const sceneSlug = SCENES[cfg.scene]?.slug || 'cena';
    const { w, h } = getExportDims(cfg);
    const dur = Math.round(cfg.loopDuration * 10) / 10;
    return `${sceneSlug}_${cfg.paletteId || 'custom'}_${w}x${h}_${cfg.exportFps}fps_${dur}s_loop`;
  }

  function canvasToJpegBlob(canvasEl, quality = 0.96) {
    return new Promise((resolve, reject) => {
      canvasEl.toBlob(blob => {
        if (blob) resolve(blob);
        else reject(new Error('Falha ao capturar frame do canvas'));
      }, 'image/jpeg', quality);
    });
  }

  let renderCancelRequested = false;

  async function renderSingleJob(jobCfg, batchLabel = '') {
    if (!exportPipe) exportPipe = createRenderPipeline(exportCanvas);

    const { w, h } = getExportDims(jobCfg);
    const fps = Number(jobCfg.exportFps) || 60;
    const bitrate = Number(jobCfg.exportBitrate) || 24_000_000;
    // Música com letra: o vídeo tem o tamanho da música e a cena segue em loop por baixo
    const musica = jobCfg.musica || null;
    const linhasMusica = musica ? window.MI_LETRA.analisarTexto(musica.texto) : null;
    const tipografiaMusica = musica ? window.MI_LETRA.tipografiaDe(musica) : null;
    const duracao = musica ? window.MI_LETRA.duracaoDaMusica(musica, linhasMusica) : jobCfg.loopDuration;
    if (musica && !(duracao > 0)) throw new Error(`"${musica.nome}" não tem duração nem tempos marcados`);
    const totalFrames = Math.max(2, Math.round(duracao * fps));
    const filename = buildSuggestedFilename(jobCfg);

    const modal = document.getElementById('render-modal');
    const titleEl = document.getElementById('render-title');
    const subEl = document.getElementById('render-sub');
    const fillEl = document.getElementById('render-fill');
    const pctEl = document.getElementById('render-pct');
    const etaEl = document.getElementById('render-eta');

    modal.classList.add('active');
    titleEl.textContent = batchLabel ? `Renderizando ${batchLabel}…` : 'Renderizando…';
    subEl.textContent = `${filename}.mp4 · ${w}×${h} · ${fps}fps · ${totalFrames} frames`;
    fillEl.style.width = '0%';
    pctEl.textContent = '0%';
    etaEl.textContent = 'Ligando o encoder…';

    const startRes = await fetch('/api/render/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, width: w, height: h, fps, bitrate })
    });
    if (!startRes.ok) {
      const err = await startRes.json().catch(() => ({}));
      throw new Error(err.error || 'Erro ao iniciar encoder MP4');
    }
    const { jobId, filename: finalName } = await startRes.json();

    const t0 = performance.now();

    try {
      for (let i = 0; i < totalFrames; i++) {
        if (renderCancelRequested) {
          await fetch(`/api/render/${jobId}/cancel`, { method: 'POST' });
          return null;
        }

        let exactPhase = i / totalFrames;
        let letraQuadro = null;
        if (musica) {
          const t = i / fps;
          exactPhase = (t / jobCfg.loopDuration) % 1;
          const estado = window.MI_LETRA.linhaNoTempo(linhasMusica, musica.tempos, t, duracao);
          const midia = estado && estado.linha.midia;
          letraQuadro = {
            mix: 1,
            estilo: musica.estilo,
            estado,
            tipografia: tipografiaMusica,
            // Vídeo: busca o quadro exato daquele instante antes de desenhar
            midiaEl: midia && midia.tipo !== 'logo' && window.MI_MIDIAS
              ? await window.MI_MIDIAS.quadroExato(midia, t - estado.inicio)
              : null
          };
        }
        renderFrameToPipeline(exportPipe, w, h, exactPhase, jobCfg, null, letraQuadro);

        const blob = await canvasToJpegBlob(exportCanvas, 0.96);
        const frameRes = await fetch(`/api/render/${jobId}/frame`, {
          method: 'POST',
          headers: { 'Content-Type': 'image/jpeg' },
          body: blob
        });
        if (!frameRes.ok) {
          const err = await frameRes.json().catch(() => ({}));
          throw new Error(err.error || `Erro no frame ${i}`);
        }

        // Update progress UI smoothly
        if (i % 4 === 0 || i === totalFrames - 1) {
          const done = i + 1;
          const pct = Math.round((done / totalFrames) * 100);
          const elapsedSec = (performance.now() - t0) / 1000;
          const fpsRate = done / Math.max(0.01, elapsedSec);
          const remSec = Math.max(0, (totalFrames - done) / Math.max(0.1, fpsRate));
          fillEl.style.width = `${pct}%`;
          pctEl.textContent = `${pct}% (${done}/${totalFrames})`;
          etaEl.textContent = remSec < 1 ? 'Fechando o MP4…' : `Faltam ~${Math.ceil(remSec)}s · ${fpsRate.toFixed(0)} quadros/s`;
        }
      }

      const finRes = await fetch(`/api/render/${jobId}/finish`, { method: 'POST' });
      if (!finRes.ok) {
        const err = await finRes.json().catch(() => ({}));
        throw new Error(err.error || 'Erro ao finalizar MP4');
      }
      return await finRes.json();
    } catch (err) {
      await fetch(`/api/render/${jobId}/cancel`, { method: 'POST' }).catch(() => {});
      throw err;
    }
  }

  async function runExportList(jobs) {
    if (state.rendering || jobs.length === 0) return;
    state.rendering = true;
    renderCancelRequested = false;

    const results = [];
    try {
      for (let i = 0; i < jobs.length; i++) {
        if (renderCancelRequested) break;
        const label = jobs.length > 1 ? `(${i + 1}/${jobs.length})` : '';
        const res = await renderSingleJob(jobs[i], label);
        if (res) results.push(res);
      }
      await refreshExportsList();
      if (renderCancelRequested) {
        showToast('Renderização cancelada.');
      } else if (results.length === 1) {
        showToast('Vídeo pronto.');
        openPreviewModal(results[0]);
      } else if (results.length > 1) {
        showToast(`${results.length} vídeos prontos em exports/.`);
      }
    } catch (err) {
      console.error(err);
      showToast(`Deu ruim na renderização: ${err.message}`);
    } finally {
      state.rendering = false;
      document.getElementById('render-modal').classList.remove('active');
      lastTs = performance.now();
    }
  }

  function snapshotConfig() {
    return {
      scene: state.scene,
      symmetry: state.symmetry,
      paletteId: state.paletteId,
      colors: { ...state.colors },
      density: state.density,
      intensity: state.intensity,
      haloStrength: state.haloStrength,
      grain: state.grain,
      vignette: state.vignette,
      logoMode: state.logoMode,
      activeLogoId: state.activeLogoId,
      logoStyle: state.logoStyle,
      logoMotion: state.logoMotion,
      logoLetra: state.logoLetra,
      logoScale: state.logoScale,
      textTitle: state.textTitle,
      textSub: state.textSub,
      loopDuration: state.loopDuration,
      exportRes: state.exportRes,
      exportCustomW: state.exportCustomW,
      exportCustomH: state.exportCustomH,
      exportFps: state.exportFps,
      exportBitrate: state.exportBitrate,
      exportFilename: state.exportFilename
    };
  }

  function applyConfig(cfg) {
    if (!cfg) return;
    Object.assign(state, cfg, { colors: { ...state.colors, ...(cfg.colors || {}) } });
    syncUI();
  }

  // ---------------------------------------------------------------------------
  // Exports List, Preview Modal & Presets API
  // ---------------------------------------------------------------------------
  function formatBytes(bytes) {
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function openPreviewModal(file) {
    const modal = document.getElementById('preview-modal');
    const vid = document.getElementById('preview-video');
    document.getElementById('preview-title').textContent = file.filename;
    vid.src = `${file.url}?t=${Date.now()}`;
    vid.play().catch(() => {});

    const dl = document.getElementById('btn-preview-download');
    dl.href = file.url;
    dl.download = file.filename;

    document.getElementById('btn-preview-finder').onclick = () => {
      fetch('/api/open-exports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: file.filename })
      });
    };

    modal.classList.add('active');
  }

  async function refreshExportsList() {
    const container = document.getElementById('exports-list');
    try {
      const res = await fetch('/api/exports');
      const data = await res.json();
      container.innerHTML = '';
      if (!data.files || data.files.length === 0) {
        container.innerHTML = '<p class="vazio">Nenhum vídeo ainda. Exporta o primeiro aí.</p>';
        return;
      }
      data.files.forEach(file => {
        const row = document.createElement('div');
        row.className = 'list-item';
        row.innerHTML = `
          <div class="list-meta">
            <strong title="${file.filename}">${file.filename}</strong>
            <small>${formatBytes(file.sizeBytes)}</small>
          </div>
          <div class="row">
            <button class="btn sm" data-act="play" title="Ver" aria-label="Ver">${window.miIcone('eye', 15)}</button>
            <a class="btn sm" href="${file.url}" download="${file.filename}" title="Baixar" aria-label="Baixar">${window.miIcone('download', 15)}</a>
            <button class="btn sm" data-act="del" title="Apagar" aria-label="Apagar">${window.miIcone('trash', 15)}</button>
          </div>
        `;
        row.querySelector('[data-act="play"]').onclick = () => openPreviewModal(file);
        row.querySelector('[data-act="del"]').onclick = async () => {
          await fetch(`/api/exports/${encodeURIComponent(file.filename)}`, { method: 'DELETE' });
          refreshExportsList();
        };
        container.appendChild(row);
      });
    } catch {
      container.innerHTML = '<p class="vazio">Não deu pra carregar a lista.</p>';
    }
  }

  async function refreshPresets() {
    try {
      const res = await fetch('/api/presets');
      const data = await res.json();
      savedPresets = data.presets || [];
      const sel = document.getElementById('preset-select');
      sel.innerHTML = '<option value="">Presets…</option>';
      savedPresets.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name;
        sel.appendChild(opt);
      });
    } catch {}
  }

  function renderQueueUI() {
    const sec = document.getElementById('queue-section');
    const list = document.getElementById('queue-list');
    document.getElementById('queue-count').textContent = String(renderQueue.length);
    sec.style.display = renderQueue.length > 0 ? 'flex' : 'none';
    list.innerHTML = '';

    renderQueue.forEach((job, idx) => {
      const { w, h } = getExportDims(job);
      const item = document.createElement('div');
      item.className = 'list-item';
      item.innerHTML = `
        <div class="list-meta">
          <strong>${buildSuggestedFilename(job)}.mp4</strong>
          <small>${job.musica
            ? `Letra · ${window.MI_LETRA.formatarTempo(window.MI_LETRA.duracaoDaMusica(job.musica, window.MI_LETRA.analisarTexto(job.musica.texto)), false)}`
            : `${SCENES[job.scene].name} · ${job.loopDuration}s`} · ${w}×${h} · ${job.exportFps}fps</small>
        </div>
        <button class="btn sm" title="Tirar da fila" aria-label="Tirar da fila">${window.miIcone('x', 15)}</button>
      `;
      item.querySelector('button').onclick = () => {
        renderQueue.splice(idx, 1);
        renderQueueUI();
      };
      list.appendChild(item);
    });
  }

  function renderLogoGalleryUI() {
    const gallery = document.getElementById('logo-gallery');
    document.getElementById('logo-count').textContent = logoLibrary.length === 1 ? '1 logo' : `${logoLibrary.length} logos`;
    gallery.innerHTML = '';

    logoLibrary.forEach((logo, idx) => {
      const tile = document.createElement('div');
      tile.className = 'logo-tile' + (state.activeLogoId === logo.id && state.logoMode === 'single' ? ' active' : '');
      tile.innerHTML = `
        <button class="logo-del" title="Tirar logo" aria-label="Tirar logo">${window.miIcone('x', 12)}</button>
        <div class="logo-thumb"><img src="${logo.thumbUrl}" alt="${logo.name}" /></div>
        <span>${logo.name}</span>
      `;
      tile.addEventListener('click', (e) => {
        if (e.target.closest('.logo-del')) return;
        state.activeLogoId = logo.id;
        if (state.logoMode === 'none') state.logoMode = 'single';
        syncUI();
      });
      tile.querySelector('.logo-del').addEventListener('click', (e) => {
        e.stopPropagation();
        logoLibrary.splice(idx, 1);
        if (state.activeLogoId === logo.id) {
          state.activeLogoId = logoLibrary[0]?.id || null;
        }
        renderLogoGalleryUI();
      });
      gallery.appendChild(tile);
    });
  }

  // ---------------------------------------------------------------------------
  // UI Construction & Synchronization
  // ---------------------------------------------------------------------------
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('show'), 3200);
  }

  function setStageMode(enabled) {
    state.stageMode = enabled;
    document.body.classList.toggle('stage-mode', enabled);
    if (enabled) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    }
    setTimeout(layoutStageFrame, 40);
  }

  function syncUI() {
    document.querySelectorAll('.scene-card').forEach(el => {
      el.classList.toggle('active', Number(el.dataset.scene) === state.scene);
    });
    document.querySelectorAll('[data-sym]').forEach(el => {
      el.classList.toggle('active', Number(el.dataset.sym) === state.symmetry);
    });
    document.querySelectorAll('.palette-card').forEach(el => {
      el.classList.toggle('active', el.dataset.pal === state.paletteId);
    });
    document.querySelectorAll('[data-aspect]').forEach(el => {
      el.classList.toggle('active', el.dataset.aspect === state.aspect);
    });
    document.querySelectorAll('[data-logomode]').forEach(el => {
      el.classList.toggle('active', el.dataset.logomode === state.logoMode);
    });
    document.querySelectorAll('[data-logostyle]').forEach(el => {
      el.classList.toggle('active', el.dataset.logostyle === state.logoStyle);
    });
    document.querySelectorAll('[data-logomotion]').forEach(el => {
      el.classList.toggle('active', el.dataset.logomotion === state.logoMotion);
    });
    document.querySelectorAll('[data-logoletra]').forEach(el => {
      el.classList.toggle('active', el.dataset.logoletra === (state.logoLetra || 'canto-ie'));
    });
    document.querySelectorAll('[data-dur]').forEach(el => {
      el.classList.toggle('active', Math.abs(Number(el.dataset.dur) - state.loopDuration) < 0.05);
    });

    // Color inputs
    document.getElementById('col-bg').value = state.colors.bg;
    document.getElementById('col-primary').value = state.colors.primary;
    document.getElementById('col-secondary').value = state.colors.secondary;
    document.getElementById('col-accent').value = state.colors.accent;
    document.getElementById('col-logo').value = state.colors.logo;

    // Sliders
    const setRng = (id, val, fmt) => {
      const inp = document.getElementById('rng-' + id);
      const lbl = document.getElementById('val-' + id);
      if (inp) inp.value = val;
      if (lbl) lbl.textContent = fmt(val);
    };
    setRng('density', state.density, v => `${Math.round(v * 100)}%`);
    setRng('intensity', state.intensity, v => `${Math.round(v * 100)}%`);
    setRng('halo', state.haloStrength, v => `${Math.round(v * 100)}%`);
    setRng('grain', state.grain, v => `${Math.round(v * 100)}%`);
    setRng('vignette', state.vignette, v => `${Math.round(v * 100)}%`);
    setRng('logoScale', state.logoScale, v => `${Math.round(v * 100)}%`);

    document.getElementById('txt-overlay').value = state.textTitle;
    document.getElementById('txt-sub').value = state.textSub;
    document.getElementById('exp-res-preset').value = state.exportRes;
    document.getElementById('custom-res-row').style.display = state.exportRes === 'custom' ? 'grid' : 'none';
    document.getElementById('exp-w').value = state.exportCustomW;
    document.getElementById('exp-h').value = state.exportCustomH;
    document.getElementById('exp-fps').value = String(state.exportFps);
    document.getElementById('exp-bitrate').value = String(state.exportBitrate);

    const btnPlay = document.getElementById('btn-play');
    btnPlay.innerHTML = window.miIcone(state.playing ? 'pause' : 'play', 13);
    btnPlay.setAttribute('aria-label', state.playing ? 'Pausar' : 'Tocar');
    document.getElementById('btn-blackout').classList.toggle('active', state.blackout);
    document.getElementById('btn-audio').classList.toggle('active', state.audioEnabled);

    renderLogoGalleryUI();
    layoutStageFrame();
  }

  async function handleLogoFiles(fileList) {
    const files = Array.from(fileList || []);
    let added = 0;
    for (const file of files) {
      const isSvg = file.name.toLowerCase().endsWith('.svg') || file.type === 'image/svg+xml';
      const isPng = file.name.toLowerCase().endsWith('.png') || file.type === 'image/png';
      if (!isSvg && !isPng) continue;

      const baseName = file.name.replace(/\.(svg|png)$/i, '').slice(0, 26);
      if (isSvg) {
        const text = await file.text();
        const entry = await ingestLogo({ name: baseName, type: 'svg', data: text });
        state.activeLogoId = entry.id;
      } else {
        const dataUrl = await new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result);
          fr.onerror = reject;
          fr.readAsDataURL(file);
        });
        const entry = await ingestLogo({ name: baseName, type: 'png', data: dataUrl });
        state.activeLogoId = entry.id;
      }
      state.logoMode = 'single';
      added++;
    }
    if (added > 0) {
      syncUI();
      showToast(added === 1 ? 'Logo carregado.' : `${added} logos carregados.`);
    }
  }

  function initUI() {
    // Tabs
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-content').forEach(p => p.classList.toggle('active', p.dataset.panel === t));
      });
    });

    // Scene cards
    const sceneGrid = document.getElementById('scene-grid');
    SCENES.forEach(s => {
      const btn = document.createElement('button');
      btn.className = 'scene-card';
      btn.dataset.scene = s.id;
      btn.innerHTML = `<span class="kbd">${s.id + 1}</span><span><strong>${s.name}</strong><small>${s.desc}</small></span>`;
      btn.onclick = () => { state.scene = s.id; syncUI(); };
      sceneGrid.appendChild(btn);
    });

    // Títulos de seção com letras misturadas
    document.querySelectorAll('[data-titulo]').forEach(h => {
      const t = TITULOS[h.dataset.titulo];
      if (!t) return;
      h.setAttribute('aria-label', t.texto);
      h.innerHTML = [...t.texto].map((letra, i) => {
        const f = t.trocas[i];
        return `<span aria-hidden="true"${f ? ` class="f-${f}"` : ''}>${letra}</span>`;
      }).join('');
    });

    // Palettes (agrupadas como no guia)
    const palGrid = document.getElementById('palette-grid');
    PALETTE_GROUPS.forEach(g => {
      const head = document.createElement('div');
      head.className = 'rotulo paleta-grupo';
      head.textContent = g.name;
      palGrid.appendChild(head);

      PALETTES.filter(p => p.group === g.id).forEach(p => {
        const btn = document.createElement('button');
        btn.className = 'palette-card';
        btn.dataset.pal = p.id;
        btn.innerHTML = `
          <span class="swatches">
            <i style="background:${p.bg}"></i>
            <i style="background:${p.primary}"></i>
            <i style="background:${p.secondary}"></i>
            <i style="background:${p.logo}"></i>
          </span>
          <span class="pal-nome">${p.name}<small>${p.desc}</small></span>
        `;
        btn.onclick = () => {
          state.paletteId = p.id;
          state.colors = { bg: p.bg, primary: p.primary, secondary: p.secondary, accent: p.accent, logo: p.logo };
          syncUI();
        };
        palGrid.appendChild(btn);
      });
    });

    // Color pickers
    ['bg', 'primary', 'secondary', 'accent', 'logo'].forEach(key => {
      document.getElementById('col-' + key).addEventListener('input', (e) => {
        state.paletteId = 'custom';
        state.colors[key] = e.target.value;
        document.querySelectorAll('.palette-card').forEach(el => el.classList.remove('active'));
      });
    });

    document.getElementById('btn-swap-colors').onclick = () => {
      const oldBg = state.colors.bg;
      state.colors.bg = state.colors.primary;
      state.colors.primary = oldBg;
      state.colors.logo = oldBg;
      state.paletteId = 'custom';
      syncUI();
    };

    // Symmetry / Aspect / Logo options / Durations
    document.querySelectorAll('[data-sym]').forEach(b => {
      b.onclick = () => { state.symmetry = Number(b.dataset.sym); syncUI(); };
    });
    document.querySelectorAll('[data-aspect]').forEach(b => {
      b.onclick = () => { state.aspect = b.dataset.aspect; syncUI(); };
    });
    document.querySelectorAll('[data-logomode]').forEach(b => {
      b.onclick = () => { state.logoMode = b.dataset.logomode; syncUI(); };
    });
    document.querySelectorAll('[data-logostyle]').forEach(b => {
      b.onclick = () => { state.logoStyle = b.dataset.logostyle; syncUI(); };
    });
    document.querySelectorAll('[data-logomotion]').forEach(b => {
      b.onclick = () => { state.logoMotion = b.dataset.logomotion; syncUI(); };
    });
    document.querySelectorAll('[data-logoletra]').forEach(b => {
      b.onclick = () => { state.logoLetra = b.dataset.logoletra; syncUI(); };
    });
    document.querySelectorAll('[data-dur]').forEach(b => {
      b.onclick = () => { state.loopDuration = Number(b.dataset.dur); syncUI(); };
    });

    // BPM Sync
    document.getElementById('btn-apply-bpm').onclick = () => {
      const bpm = Math.max(40, Math.min(240, Number(document.getElementById('exp-bpm').value) || 120));
      const beats = Number(document.getElementById('exp-beats').value) || 16;
      state.loopDuration = Math.round(((60 / bpm) * beats) * 100) / 100;
      syncUI();
      showToast(`${beats} batidas a ${bpm} BPM = ${state.loopDuration}s`);
    };

    // Sliders
    const bindRng = (id, key) => {
      document.getElementById('rng-' + id).addEventListener('input', (e) => {
        state[key] = parseFloat(e.target.value);
        document.getElementById('val-' + id).textContent = `${Math.round(state[key] * 100)}%`;
      });
    };
    bindRng('density', 'density');
    bindRng('intensity', 'intensity');
    bindRng('halo', 'haloStrength');
    bindRng('grain', 'grain');
    bindRng('vignette', 'vignette');
    bindRng('logoScale', 'logoScale');

    // Text overlay
    document.getElementById('txt-overlay').addEventListener('input', e => { state.textTitle = e.target.value; });
    document.getElementById('txt-sub').addEventListener('input', e => { state.textSub = e.target.value; });

    // Logo Upload Dropzone
    const dz = document.getElementById('logo-dropzone');
    const fi = document.getElementById('logo-file-input');
    dz.onclick = () => fi.click();
    fi.addEventListener('change', () => { handleLogoFiles(fi.files); fi.value = ''; });
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => {
      e.preventDefault();
      dz.classList.add('dragover');
    }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => {
      e.preventDefault();
      dz.classList.remove('dragover');
    }));
    dz.addEventListener('drop', e => handleLogoFiles(e.dataTransfer.files));

    // Export Controls
    document.getElementById('exp-filename').addEventListener('input', e => { state.exportFilename = e.target.value; });
    document.getElementById('exp-res-preset').addEventListener('change', e => {
      state.exportRes = e.target.value;
      const map = { '1920x1080': '16:9', '3840x2160': '16:9', '3840x1080': '32:9', '2560x1080': '21:9', '1080x1920': '9:16', '1080x1080': '1:1' };
      if (map[state.exportRes]) state.aspect = map[state.exportRes];
      syncUI();
    });
    document.getElementById('exp-w').addEventListener('change', e => { state.exportCustomW = Number(e.target.value) || 1920; });
    document.getElementById('exp-h').addEventListener('change', e => { state.exportCustomH = Number(e.target.value) || 1080; });
    document.getElementById('exp-fps').addEventListener('change', e => { state.exportFps = Number(e.target.value) || 60; });
    document.getElementById('exp-bitrate').addEventListener('change', e => { state.exportBitrate = Number(e.target.value) || 24_000_000; });

    document.getElementById('btn-export-now').onclick = () => runExportList([snapshotConfig()]);
    document.getElementById('btn-add-queue').onclick = () => {
      renderQueue.push(snapshotConfig());
      renderQueueUI();
      showToast(renderQueue.length === 1 ? 'Na fila. 1 vídeo.' : `Na fila. ${renderQueue.length} vídeos.`);
    };
    document.getElementById('btn-clear-queue').onclick = () => { renderQueue.length = 0; renderQueueUI(); };
    document.getElementById('btn-render-queue').onclick = async () => {
      const batch = renderQueue.splice(0, renderQueue.length);
      renderQueueUI();
      await runExportList(batch);
    };
    document.getElementById('btn-cancel-render').onclick = () => { renderCancelRequested = true; };
    document.getElementById('btn-open-finder').onclick = () => {
      fetch('/api/open-exports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    };

    // Preview Modal close
    document.getElementById('btn-close-preview').onclick = () => {
      const vid = document.getElementById('preview-video');
      vid.pause();
      vid.removeAttribute('src');
      document.getElementById('preview-modal').classList.remove('active');
    };

    // Presets
    document.getElementById('preset-select').addEventListener('change', e => {
      const p = savedPresets.find(x => x.id === e.target.value);
      if (p) {
        applyConfig(p.config);
        showToast(p.name);
      }
    });
    // Salvar preset: janela no padrão do app (no lugar do prompt do navegador)
    const presetModal = document.getElementById('preset-modal');
    const presetName = document.getElementById('preset-name');
    const fecharPreset = () => presetModal.classList.remove('active');
    document.getElementById('btn-save-preset').onclick = () => {
      const pal = PALETTES.find(p => p.id === state.paletteId);
      presetName.value = `${SCENES[state.scene].name} · ${pal ? pal.name : 'cores próprias'}`;
      presetModal.classList.add('active');
      setTimeout(() => { presetName.focus(); presetName.select(); }, 30);
    };
    document.getElementById('btn-close-preset').onclick = fecharPreset;
    document.getElementById('btn-cancel-preset').onclick = fecharPreset;
    presetModal.addEventListener('click', e => { if (e.target === presetModal) fecharPreset(); });
    presetName.addEventListener('keydown', e => { if (e.key === 'Escape') fecharPreset(); });
    document.getElementById('preset-form').addEventListener('submit', async e => {
      e.preventDefault();
      const name = presetName.value.trim();
      if (!name) return;
      const res = await fetch('/api/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, config: snapshotConfig() })
      });
      if (res.ok) {
        fecharPreset();
        await refreshPresets();
        showToast('Preset salvo.');
      } else {
        showToast('Não deu pra salvar o preset.');
      }
    });
    document.getElementById('btn-del-preset').onclick = async () => {
      const sel = document.getElementById('preset-select');
      if (!sel.value) return;
      await fetch(`/api/presets/${encodeURIComponent(sel.value)}`, { method: 'DELETE' });
      await refreshPresets();
      showToast('Preset apagado.');
    };

    // Topbar live controls
    document.getElementById('btn-play').onclick = () => { state.playing = !state.playing; syncUI(); };
    document.getElementById('btn-blackout').onclick = () => { state.blackout = !state.blackout; syncUI(); };
    document.getElementById('btn-audio').onclick = toggleAudio;
    document.getElementById('btn-stage').onclick = () => setStageMode(true);
    document.getElementById('stage-exit-btn').onclick = () => setStageMode(false);

    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && state.stageMode) {
        state.stageMode = false;
        document.body.classList.remove('stage-mode');
        setTimeout(layoutStageFrame, 40);
      }
    });

    // Global VJ shortcuts
    window.addEventListener('keydown', (e) => {
      // Campos e players (áudio/vídeo) cuidam das próprias teclas
      if (['INPUT', 'SELECT', 'TEXTAREA', 'AUDIO', 'VIDEO'].includes(e.target.tagName) || e.target.isContentEditable) return;
      if (state.rendering) return;
      if (window.MI_LETRAS_UI && window.MI_LETRAS_UI.tecla(e)) return;
      const k = e.key.toLowerCase();
      if (k >= '1' && k <= '9') {
        state.scene = Number(k) - 1;
        syncUI();
        showToast(`Cena ${k}: ${SCENES[state.scene].name}`);
      } else if (k === '0') {
        state.scene = 9;
        syncUI();
        showToast(`Cena 10: ${SCENES[state.scene].name}`);
      } else if (e.key === 'ArrowRight' || k === ']') {
        state.scene = (state.scene + 1) % SCENES.length;
        syncUI();
        showToast(`Cena ${state.scene + 1}: ${SCENES[state.scene].name}`);
      } else if (e.key === 'ArrowLeft' || k === '[') {
        state.scene = (state.scene - 1 + SCENES.length) % SCENES.length;
        syncUI();
        showToast(`Cena ${state.scene + 1}: ${SCENES[state.scene].name}`);
      } else if (k === ' ') {
        e.preventDefault();
        state.playing = !state.playing;
        syncUI();
      } else if (k === 'f') {
        setStageMode(!state.stageMode);
      } else if (k === 'h' || k === 'escape') {
        if (state.stageMode) setStageMode(false);
      } else if (k === 'b') {
        state.blackout = !state.blackout;
        syncUI();
      } else if (k === 'a') {
        toggleAudio();
      } else if (k === 's') {
        state.strobeHeld = true;
      } else if (k === 't') {
        if (window.MI_LETRAS_UI) window.MI_LETRAS_UI.alternarLetra();
      } else if (k === 'l') {
        const order = ['single', 'cycle', 'none'];
        state.logoMode = order[(order.indexOf(state.logoMode) + 1) % order.length];
        syncUI();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.key.toLowerCase() === 's') state.strobeHeld = false;
    });

    // Auto-hide cursor in Stage Mode
    let curTimer = null;
    window.addEventListener('mousemove', () => {
      document.body.classList.remove('cursor-idle');
      clearTimeout(curTimer);
      if (state.stageMode) {
        curTimer = setTimeout(() => {
          if (state.stageMode) document.body.classList.add('cursor-idle');
        }, 2000);
      }
    });
  }

  async function boot() {
    window.miHidratarIcones();
    initUI();

    // O texto do telão é desenhado no canvas: as fontes da marca precisam estar carregadas antes
    try {
      await Promise.all([
        document.fonts.load(`900 64px ${FONTE_TITULO}`),
        document.fonts.load(`600 32px ${FONTE_TEXTO}`),
        document.fonts.load(`500 32px ${FONTE_TEXTO}`),
        // Todas as fontes que a letra pode usar no telão
        ...window.MI_LETRA.FONTES.map(f => document.fonts.load(window.MI_LETRA.fonteCanvas({ fonte: f.id }, 'normal', 32)))
      ]);
    } catch {}

    // Load bundled starter logos (Memórias Idôneas)
    try {
      const res = await fetch('/api/default-logos');
      const data = await res.json();
      for (const item of (data.logos || [])) {
        await ingestLogo(item);
      }
      // Prefer horizontal lockup as default starter
      const horiz = logoLibrary.find(l => l.id === 'mi-horizontal');
      if (horiz) state.activeLogoId = horiz.id;
    } catch (err) {
      console.warn('Sem logos iniciais:', err);
    }

    await Promise.all([refreshPresets(), refreshExportsList()]);
    syncUI();
    window.MI_VISUAL_STUDIO.pronto = true;
    window.dispatchEvent(new Event('visual-pronto'));
    requestAnimationFrame(tick);
  }

  // Expose tiny debug hook
  window.MI_VISUAL_STUDIO = {
    state, logoLibrary, runExportList, snapshotConfig, showToast, syncUI,
    renderQueue, renderQueueUI, SCENES, PALETTES, applyConfig, ingestLogo, miniatura, iniciarTransicao
  };

  boot();
})();
