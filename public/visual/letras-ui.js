// Aba Letras: arrasta o áudio, cola a letra, e o resto é automático
// (marcação pela IA, região do Reaper, duração, tipo de áudio, visual da música).
(() => {
  'use strict';
  const fetch = (url, options) => window.fetch(url.startsWith('/api/') && !url.startsWith('/api/reaper/') ? `/visual${url}` : url, options);
  const saida = new URLSearchParams(location.search).has('saida');

  const L = window.MI_LETRA;
  const app = () => window.MI_VISUAL_STUDIO;
  const toast = (msg) => app().showToast && app().showToast(msg);
  const ic = (nome, t = 14) => window.miIcone(nome, t);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  const setTexto = (el, txt) => { if (el && el.textContent !== txt) el.textContent = txt; };
  const setHtml = (el, html) => { if (el && el.__html !== html) { el.innerHTML = html; el.__html = html; } };
  const tempo = (s) => L.formatarTempo(s, false);

  // ---------------------------------------------------------------------------
  // Preferências (ficam neste navegador)
  // ---------------------------------------------------------------------------
  const PREF = 'mi-visual-letras';
  const prefs = { porta: 8080, adiantarMs: 0, ativa: true, estilo: 'palavra' };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREF) || '{}')); } catch {}
  const salvarPrefs = () => localStorage.setItem(PREF, JSON.stringify(prefs));

  // ---------------------------------------------------------------------------
  // Músicas (data/letras/*.json) e o áudio de cada uma (data/audio/)
  // ---------------------------------------------------------------------------
  let musicas = [];
  const cacheLinhas = new Map();
  function linhasDe(m) {
    let c = cacheLinhas.get(m.id);
    if (!c || c.texto !== m.texto) {
      c = { texto: m.texto, linhas: L.analisarTexto(m.texto) };
      cacheLinhas.set(m.id, c);
    }
    return c.linhas;
  }
  const musicaPorId = (id) => musicas.find((m) => m.id === id) || null;
  const marcadas = (m) => (m.tempos || []).filter((t) => t && L.marcado(t.inicio)).length;
  const temTempos = (m) => marcadas(m) > 0;
  const paraConferir = (m) => (m.tempos || []).filter((t) => t && L.marcado(t.confianca) && t.confianca < 0.45).length;
  const urlAudio = (m) => `/visual/api/letras/${encodeURIComponent(m.id)}/audio?v=${encodeURIComponent(m.audio ? m.audio.arquivo + (m.audio.tamanho || '') : '')}`;

  function alinharTempos(m) {
    const linhas = linhasDe(m);
    const ok = Array.isArray(m.tempos) && m.tempos.length === linhas.length && m.tempos.every((t, i) => t && t.chave === linhas[i].chave);
    if (!ok) m.tempos = L.realinhar(linhas, m.tempos);
  }

  const timersSalvar = new Map();
  function salvarDepois(m, ms = 500) {
    if (saida) return;
    marcarSalvo('Salvando…');
    clearTimeout(timersSalvar.get(m.id));
    timersSalvar.set(m.id, setTimeout(() => salvar(m), ms));
  }
  async function salvar(m) {
    clearTimeout(timersSalvar.get(m.id));
    try {
      const r = await fetch('/api/letras', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `erro ${r.status}`);
      marcarSalvo('✓ Salvo');
    } catch (err) {
      marcarSalvo(`Não salvou: ${err.message}`, true);
    }
  }
  function marcarSalvo(txt, erro = false) {
    const el = $('estado-salvo');
    if (!el) return;
    el.textContent = txt;
    el.classList.toggle('erro', erro);
  }

  async function criarMusica(nome, regiao = null) {
    const id = `${L.slug(nome)}-${Math.random().toString(16).slice(2, 6)}`;
    const m = { id, nome, regiao, duracao: null, estilo: prefs.estilo, visual: proximoVisual(), texto: '', tempos: [], audio: null };
    const reg = regiao ? reaper.regioes.find((r) => r.nome === regiao) : regiaoPorNome(nome);
    if (reg) { m.regiao = reg.nome; m.duracao = reg.fim - reg.inicio; }
    musicas.push(m);
    await salvar(m);
    return m;
  }

  // ---------------------------------------------------------------------------
  // Visual automático por música (paleta da banda, cenas variadas)
  // ---------------------------------------------------------------------------
  const CENAS_LETRA = [0, 4, 6, 1, 5, 11, 10, 7, 13, 2, 8, 15];
  const PALETAS_LETRA = ['funeral', 'funeral-cinzas', 'diagnostico', 'funeral', 'omissao', 'funeral-cinzas', 'diagnostico-omissao'];
  function visualDoLook(n) {
    const { PALETTES, state } = app();
    const pal = PALETTES.find((p) => p.id === PALETAS_LETRA[n % PALETAS_LETRA.length]) || PALETTES[0];
    return {
      look: n,
      scene: CENAS_LETRA[n % CENAS_LETRA.length],
      symmetry: 0,
      paletteId: pal.id,
      colors: { bg: pal.bg, primary: pal.primary, secondary: pal.secondary, accent: pal.accent, logo: pal.logo },
      density: 1,
      intensity: 1,
      haloStrength: typeof state.haloStrength === 'number' ? state.haloStrength : 0.75,
      grain: 0.38,
      vignette: 0.45,
      loopDuration: 12
    };
  }
  function proximoVisual() {
    const usados = musicas.map((m) => (m.visual && Number.isInteger(m.visual.look) ? m.visual.look : -1));
    return visualDoLook(Math.max(-1, ...usados) + 1);
  }
  const CAMPOS_VISUAIS = ['scene', 'symmetry', 'paletteId', 'density', 'intensity', 'haloStrength', 'grain', 'vignette', 'loopDuration'];
  function capturarVisual() {
    const st = app().state;
    const v = { colors: { ...st.colors } };
    CAMPOS_VISUAIS.forEach((k) => { v[k] = st[k]; });
    return v;
  }
  function aplicarVisual(v) {
    if (!v) return;
    const st = app().state;
    CAMPOS_VISUAIS.forEach((k) => { if (k in v) st[k] = v[k]; });
    if (v.colors) st.colors = { ...st.colors, ...v.colors };
    app().syncUI();
  }
  function descreverVisual(v) {
    if (!v) return 'O que estiver na tela';
    const { SCENES, PALETTES } = app();
    const cena = SCENES && SCENES[v.scene] ? SCENES[v.scene].name : 'Cena';
    const pal = PALETTES ? PALETTES.find((p) => p.id === v.paletteId) : null;
    return `${cena} · ${pal ? pal.name : 'cores próprias'}`;
  }

  // ---------------------------------------------------------------------------
  // Reaper: posição, play/stop e regiões (interface web, via servidor local)
  // ---------------------------------------------------------------------------
  const reaper = { conectado: false, erro: '', tocando: false, regioes: [], ancora: null, assinatura: '' };

  function posicaoReaper(agoraMs = performance.now()) {
    const a = reaper.ancora;
    if (!a) return null;
    return a.tocando ? a.pos + (agoraMs - a.em) / 1000 : a.pos;
  }

  async function consultarReaper() {
    const enviado = performance.now();
    try {
      const r = await fetch(`/api/reaper/estado?porta=${encodeURIComponent(prefs.porta)}`, { cache: 'no-store' });
      const d = await r.json();
      prefs.porta = d.porta || prefs.porta;
      const meio = (enviado + performance.now()) / 2;
      const mudouConexao = d.conectado !== reaper.conectado;
      if (!d.conectado) {
        Object.assign(reaper, { conectado: false, erro: d.erro || 'Sem resposta.', ancora: null, tocando: false });
        if (mudouConexao) { reaper.regioes = []; reaper.assinatura = ''; }
      } else {
        reaper.conectado = true;
        reaper.erro = '';
        // Segue o Reaper sem tranco: corrige devagar, pula só quando ele salta (seek)
        const previsto = posicaoReaper(meio);
        const salto = previsto === null || !reaper.ancora.tocando || !d.tocando || Math.abs(d.posicao - previsto) > 0.08;
        reaper.ancora = salto
          ? { pos: d.posicao, em: meio, tocando: d.tocando }
          : { pos: previsto + (d.posicao - previsto) * 0.2, em: meio, tocando: true };
        reaper.tocando = d.tocando;
        const assinatura = JSON.stringify(d.regioes);
        if (assinatura !== reaper.assinatura) {
          reaper.assinatura = assinatura;
          reaper.regioes = d.regioes;
          ligarRegioes();
          if (ui.vista === 'lista') renderLista();
        }
      }
      if (mudouConexao && ui.vista === 'lista') renderLista();
    } catch {
      Object.assign(reaper, { conectado: false, erro: 'O MI Visual Studio não respondeu.', ancora: null });
    }
    setTimeout(consultarReaper, reaper.conectado ? 50 : 1000);
  }

  async function comandoReaper(corpo) {
    try {
      const r = await fetch('/api/reaper/comando', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ porta: prefs.porta, ...corpo })
      });
      const d = await r.json();
      if (!d.ok) toast(d.erro || 'O Reaper não aceitou o comando.');
      return d.ok;
    } catch {
      toast('O Reaper não respondeu.');
      return false;
    }
  }

  const chaveNome = (n) => L.normalizarNome(n).replace(/[^a-z0-9]+/g, ' ').trim();
  const regiaoEm = (pos) => reaper.regioes.find((r) => pos >= r.inicio && pos < r.fim) || null;
  const regiaoPorNome = (nome) => reaper.regioes.find((r) => chaveNome(r.nome) === chaveNome(nome)) || null;
  function musicaDaRegiao(reg) {
    if (!reg) return null;
    return musicas.find((m) => m.regiao && chaveNome(m.regiao) === chaveNome(reg.nome)) || null;
  }
  function regiaoDaMusica(m) {
    return m && m.regiao ? regiaoPorNome(m.regiao) : null;
  }

  /** Liga sozinho cada música à região de mesmo nome e acompanha a duração dela. */
  function ligarRegioes() {
    for (const m of musicas) {
      let reg = regiaoDaMusica(m);
      if (!reg && !m.regiao) {
        reg = regiaoPorNome(m.nome);
        if (reg && !musicaDaRegiao(reg)) m.regiao = reg.nome;
        else reg = null;
      }
      if (!reg) continue;
      const dur = reg.fim - reg.inicio;
      if (!L.marcado(m.duracao) || Math.abs(m.duracao - dur) > 0.005) m.duracao = dur;
      salvarDepois(m, 1500);
    }
  }

  // ---------------------------------------------------------------------------
  // Player da música aberta (o áudio guardado)
  // ---------------------------------------------------------------------------
  const player = { el: null, musicaId: null };
  function montarPlayer(m) {
    if (player.el && player.musicaId === m.id && player.src === urlAudio(m)) return;
    soltarPlayer();
    if (!m.audio) return;
    player.el = new Audio(urlAudio(m));
    player.el.preload = 'auto';
    player.musicaId = m.id;
    player.src = urlAudio(m);
  }
  function soltarPlayer() {
    if (player.el) { player.el.pause(); player.el.removeAttribute('src'); player.el.load(); }
    player.el = null;
    player.musicaId = null;
    player.src = null;
  }
  // O áudio manda quando a música está aberta, a não ser que o Reaper esteja tocando
  const audioAtivo = () => Boolean(player.el && ui.vista === 'editor' && ui.editandoId === player.musicaId && !(reaper.conectado && reaper.tocando));
  function tocarDe(t) {
    if (!player.el) return false;
    player.el.currentTime = Math.max(0, t);
    player.el.play().catch(() => {});
    return true;
  }

  // ---------------------------------------------------------------------------
  // Onde estamos (qual música, quantos segundos dentro dela)
  // ---------------------------------------------------------------------------
  function agora() {
    if (audioAtivo()) {
      const m = musicaPorId(player.musicaId);
      return m ? { fonte: 'audio', musica: m, t: player.el.currentTime, tocando: !player.el.paused } : null;
    }
    // Prévia da linha do tempo, sem o Reaper
    const p = window.MI_STAGE?.previa?.();
    if (p) {
      const m = musicas.find((x) => chaveNome(x.regiao || x.nome) === chaveNome(p.regiao)) || null;
      return { fonte: 'previa', musica: m, t: p.t, pos: p.t, tocando: p.tocando };
    }
    if (!reaper.conectado) return null;
    const pos = posicaoReaper();
    if (pos === null) return null;
    const reg = regiaoEm(pos);
    return { fonte: 'reaper', regiao: reg, musica: musicaDaRegiao(reg), t: reg ? pos - reg.inicio : null, pos, tocando: reaper.tocando };
  }

  /** Tempo na música aberta (pra marcar na mão). Sem o "adiantar". */
  function tempoNaMusica(m) {
    if (audioAtivo()) return { t: player.el.currentTime };
    if (reaper.conectado) {
      const reg = regiaoDaMusica(m);
      if (!reg) return { erro: 'Essa música não está tocando.' };
      const t = posicaoReaper() - reg.inicio;
      if (t < -0.25 || t > reg.fim - reg.inicio + 0.25) return { erro: 'O Reaper está em outra música.' };
      return { t };
    }
    return { erro: 'Falta o áudio desta música.' };
  }
  const estaTocando = () => (audioAtivo() ? !player.el.paused : reaper.tocando);

  // ---------------------------------------------------------------------------
  // A cada quadro: o studio.js pergunta o que desenhar
  // ---------------------------------------------------------------------------
  let mix = 0;
  let ultimaMusicaId = null;
  let ultimoStatus = 0;

  function quadro(now, dt) {
    const a = agora();
    const m = a ? a.musica : null;
    const id = m ? m.id : null;
    if (id !== ultimaMusicaId) {
      ultimaMusicaId = id;
      if (m && a.fonte === 'reaper' && !window.MI_STAGE) {
        aplicarVisual(m.visual);
        toast(m.nome);
      }
    }
    const alvo = prefs.ativa && m && temTempos(m) ? 1 : 0;
    mix += (alvo - mix) * Math.min(1, dt * 5);
    if (Math.abs(alvo - mix) < 0.002) mix = alvo;

    let estado = null;
    let t = 0;
    if (m && a.t !== null) {
      alinharTempos(m);
      t = a.t + prefs.adiantarMs / 1000;
      estado = L.linhaNoTempo(linhasDe(m), m.tempos, t, m.duracao);
    }
    if (now - ultimoStatus > 100) {
      ultimoStatus = now;
      atualizarStatus(a, estado);
    }
    if (mix <= 0) return null;
    // Imagem ou vídeo entre as frases: o vídeo anda junto com a música
    const midia = estado && estado.linha.midia;
    const midiaEl = midia && midia.tipo !== 'logo' && window.MI_MIDIAS
      ? window.MI_MIDIAS.paraTela(midia, t - estado.inicio, Boolean(a && a.tocando))
      : null;
    return { mix, estilo: prefs.estilo, estado, tipografia: L.tipografiaDe(m), midiaEl };
  }

  function alternarLetra() {
    prefs.ativa = !prefs.ativa;
    salvarPrefs();
    toast(prefs.ativa ? 'Letra ligada.' : 'Letra desligada.');
    document.querySelectorAll('#letra-ativa button').forEach((b) => b.classList.toggle('active', (b.dataset.v === '1') === prefs.ativa));
  }

  function atualizarStatus(a, estado) {
    // Rodapé do preview
    let classe = 'off';
    let texto = 'Reaper desligado';
    if (a && a.fonte === 'audio') {
      classe = a.tocando ? 'audio' : 'parado';
      texto = `${a.musica.nome} · ${tempo(a.t)}`;
    } else if (reaper.conectado) {
      classe = reaper.tocando ? 'on' : 'parado';
      texto = `Reaper · ${a && a.regiao ? a.regiao.nome : 'fora das músicas'} · ${tempo(a && a.t !== null ? a.t : a ? a.pos : 0)}`;
    }
    if (!prefs.ativa) texto += ' · letra desligada';
    setHtml($('status-reaper'), `<i class="ponto ${classe}"></i> ${esc(texto)}`);

    // Lista: linha do Reaper e música no ar
    const linhaReaper = $('reaper-linha');
    if (linhaReaper) {
      setHtml(linhaReaper, reaper.conectado
        ? `<i class="ponto ${reaper.tocando ? 'on' : 'parado'}"></i> Reaper ligado${a && a.regiao ? ` · ${esc(a.regiao.nome)}` : ''}`
        : '<i class="ponto off"></i> Reaper não encontrado');
    }
    const regAgora = a && a.fonte === 'reaper' && a.regiao ? a.regiao.nome : null;
    document.querySelectorAll('.musica-item').forEach((el) => el.classList.toggle('no-ar', regAgora !== null && el.dataset.regiao === regAgora));

    // Música aberta: player e linha no ar
    const m = editando();
    if (ui.vista === 'editor' && m) {
      if (player.el) {
        const dur = Number.isFinite(player.el.duration) ? player.el.duration : (m.audio && m.audio.duracao) || 0;
        const pos = $('pl-pos');
        if (pos && document.activeElement !== pos) { pos.max = String(dur || 1); pos.value = String(player.el.currentTime); }
        setTexto($('pl-tempo'), `${tempo(player.el.currentTime)} / ${tempo(dur)}`);
        setHtml($('pl-play'), ic(player.el.paused ? 'play' : 'pause', 13));
      }
      const noAr = a && a.musica === m && estado ? estado.indice : -1;
      document.querySelectorAll('#lista-linhas .linha-tempo').forEach((el) => el.classList.toggle('no-ar', Number(el.dataset.i) === noAr));
      if (marc.modo) {
        const r = tempoNaMusica(m);
        setTexto($('aviso-fonte'), r.erro || '');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Marcação automática (IA local em ia/: stable-ts + Whisper)
  // ---------------------------------------------------------------------------
  const ia = { instalado: false, instalando: false, passo: null, falhou: false, verificado: false };
  const iaEmAndamento = new Map(); // musicaId -> { etapa, progresso, trabalhoId }
  const iaErros = new Map();       // musicaId -> mensagem
  const temposAntesDaIA = new Map();
  const iaDepoisDeInstalar = new Set(); // músicas que pediram a IA antes de ela estar instalada
  let filaIA = Promise.resolve();

  async function atualizarIA() {
    try { Object.assign(ia, await (await fetch('/api/ia/estado')).json(), { verificado: true }); } catch {}
    if (ia.instalando) setTimeout(atualizarIA, 2000);
    else if (ia.instalado) {
      musicas.forEach(talvezMarcarSozinho);
      for (const id of iaDepoisDeInstalar) { const m = musicaPorId(id); if (m) marcarSozinho(m); }
      iaDepoisDeInstalar.clear();
    } else if (iaDepoisDeInstalar.size && ia.falhou) {
      iaDepoisDeInstalar.clear();
      toast('A instalação da IA não terminou. Tenta de novo pelo botão.');
    }
    redesenharEstado();
  }
  async function instalarIA() {
    await fetch('/api/ia/instalar', { method: 'POST' });
    atualizarIA();
  }

  /** Botão "Casar com o áudio": instala a IA na primeira vez e depois marca a música. */
  function casarComAudio(m) {
    if (!m.audio) return toast('Falta o áudio desta música.');
    if (!L.linhasCantadas(linhasDe(m)).length) return toast('Cola a letra primeiro.');
    if (ia.instalado) {
      marcarSozinho(m);
      const passo = $('passo');
      if (passo) passo.scrollIntoView({ block: 'nearest' });
      return;
    }
    iaDepoisDeInstalar.add(m.id);
    if (!ia.instalando) instalarIA();
    toast('Instalando a IA (só na primeira vez). Quando terminar, ela casa a letra sozinha.');
  }

  /** Áudio guardado → mono 16 kHz (o que o Whisper usa) + se parece stem de voz. */
  async function lerAudio(m) {
    const buf = await (await fetch(urlAudio(m))).arrayBuffer();
    const ctx = new AudioContext();
    let dec;
    try { dec = await ctx.decodeAudioData(buf); } finally { ctx.close(); }
    const off = new OfflineAudioContext(1, Math.ceil(dec.duration * 16000), 16000);
    const src = off.createBufferSource();
    src.buffer = dec;
    src.connect(off.destination);
    src.start();
    const pcm = (await off.startRendering()).getChannelData(0);
    // Stem de voz tem muito silêncio entre as frases; mix quase nunca
    const janela = 800;
    const rms = [];
    for (let i = 0; i + janela <= pcm.length; i += janela) {
      let s = 0;
      for (let k = i; k < i + janela; k++) s += pcm[k] * pcm[k];
      rms.push(Math.sqrt(s / janela));
    }
    const pico = Math.max(1e-6, ...rms);
    const silencio = rms.filter((v) => v < pico * 0.015).length / Math.max(1, rms.length);
    return { pcm, duracao: dec.duration, tipo: silencio > 0.25 ? 'voz' : 'mix' };
  }

  function talvezMarcarSozinho(m) {
    if (!ia.instalado || !m.audio || iaEmAndamento.has(m.id) || iaErros.has(m.id)) return;
    if (!L.linhasCantadas(linhasDe(m)).length || temTempos(m)) return;
    marcarSozinho(m);
  }

  /** Põe a música na fila da IA (uma por vez, pra não pesar no Mac). */
  function marcarSozinho(m) {
    if (iaEmAndamento.has(m.id)) return;
    iaErros.delete(m.id);
    iaEmAndamento.set(m.id, { etapa: 'na_fila', progresso: 0 });
    redesenharEstado(m);
    filaIA = filaIA.then(() => alinharMusica(m)).catch(() => {});
  }

  async function alinharMusica(m) {
    const andamento = iaEmAndamento.get(m.id) || { etapa: 'na_fila' };
    iaEmAndamento.set(m.id, andamento);
    const avisar = () => redesenharEstado(m);
    try {
      if (!musicaPorId(m.id)) return;
      andamento.etapa = 'lendo';
      avisar();
      const { pcm, duracao, tipo } = await lerAudio(m);
      if (!m.audio.tipo) m.audio.tipo = tipo;
      m.audio.duracao = duracao;
      if (!regiaoDaMusica(m)) m.duracao = duracao;
      const meta = new TextEncoder().encode(JSON.stringify({ texto: L.linhasCantadas(linhasDe(m)).map((l) => l.texto).join('\n'), fonte: m.audio.tipo }));
      const cab = new Uint8Array(4);
      new DataView(cab.buffer).setUint32(0, meta.length);
      andamento.etapa = 'enviando';
      avisar();
      const r = await fetch('/api/ia/alinhar', { method: 'POST', body: new Blob([cab, meta, pcm]) });
      let t = await r.json();
      if (!r.ok) throw new Error(t.error || 'Não deu pra começar.');
      andamento.trabalhoId = t.id;
      while (t.estado === 'na_fila' || t.estado === 'rodando') {
        Object.assign(andamento, { etapa: t.estado === 'na_fila' ? 'na_fila' : t.etapa, progresso: t.progresso || 0 });
        avisar();
        await new Promise((ok) => setTimeout(ok, 700));
        t = await (await fetch(`/api/ia/trabalho/${t.id}`)).json();
      }
      if (t.estado === 'cancelado') return;
      if (t.estado !== 'pronto') throw new Error(t.erro || 'A marcação falhou.');
      alinharTempos(m);
      const antes = JSON.parse(JSON.stringify(m.tempos));
      if (temTempos(m)) temposAntesDaIA.set(m.id, antes);
      const linhasIA = linhasDe(m);
      m.tempos = L.casarAlinhamento(linhasIA, t.palavras);
      // Mídia que você já posicionou na mão continua onde estava
      linhasIA.forEach((l, i) => {
        const velho = antes[i];
        if (l.midia && velho && velho.chave === l.chave && L.marcado(velho.inicio)) m.tempos[i] = { ...velho };
      });
      await salvar(m);
      const n = paraConferir(m);
      toast(n ? `${m.nome}: pronta. ${n} ${n === 1 ? 'linha' : 'linhas'} pra conferir.` : `${m.nome}: pronta.`);
    } catch (err) {
      iaErros.set(m.id, err.message);
      toast(`${m.nome}: ${err.message}`);
    } finally {
      iaEmAndamento.delete(m.id);
      avisar();
    }
  }

  function textoDoAndamento(a) {
    if (!a) return '';
    if (a.etapa === 'na_fila') return 'Na fila';
    if (a.etapa === 'lendo') return 'Lendo o áudio';
    if (a.etapa === 'enviando') return 'Preparando';
    if (a.etapa === 'carregando') return 'Preparando';
    return `Marcando ${Math.round((a.progresso || 0) * 100)}%`;
  }

  /** Situação da música, em uma frase. */
  function situacao(m) {
    if (!m) return { tipo: 'vazia', txt: 'Sem letra' };
    if (iaEmAndamento.has(m.id)) return { tipo: 'marcando', txt: textoDoAndamento(iaEmAndamento.get(m.id)) };
    if (iaErros.has(m.id)) return { tipo: 'erro', txt: 'Não marcou' };
    const linhas = linhasDe(m);
    if (!linhas.length) return { tipo: 'falta-letra', txt: 'Falta a letra' };
    alinharTempos(m);
    const n = marcadas(m);
    if (!n) return m.audio ? { tipo: 'falta-ia', txt: 'Falta marcar' } : { tipo: 'falta-audio', txt: 'Falta o áudio' };
    if (n < linhas.length) return { tipo: 'parcial', txt: `${linhas.length - n} sem tempo` };
    const c = paraConferir(m);
    return c ? { tipo: 'conferir', txt: `Pronta · ${c} pra conferir` } : { tipo: 'pronta', txt: 'Pronta' };
  }

  // ---------------------------------------------------------------------------
  // Arrastar áudio
  // ---------------------------------------------------------------------------
  const ehAudio = (f) => /^audio\//.test(f.type) || /\.(mp3|wav|m4a|aac|flac|ogg|aiff?)$/i.test(f.name);
  const nomeDoArquivo = (n) => n.replace(/\.[^.]+$/, '').replace(/^\d+\s*[-_.]\s*/, '').replace(/[_]+/g, ' ').trim() || 'Música';

  async function enviarAudio(m, arquivo) {
    const r = await fetch(`/api/letras/${encodeURIComponent(m.id)}/audio`, {
      method: 'POST',
      headers: { 'x-nome': encodeURIComponent(arquivo.name) },
      body: arquivo
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'Não deu pra guardar o áudio.');
    m.audio = d.musica.audio;
    iaErros.delete(m.id);
    if (ui.editandoId === m.id) { montarPlayer(m); renderEditor(); }
    talvezMarcarSozinho(m);
  }

  /** Vários arquivos na lista: cada um vira (ou completa) a música de mesmo nome. */
  async function soltarArquivos(arquivos) {
    const audios = Array.from(arquivos).filter(ehAudio);
    if (!audios.length) return toast('Isso não parece áudio. Usa MP3, WAV, M4A, FLAC ou AIFF.');
    let ultima = null;
    for (const f of audios) {
      const nome = nomeDoArquivo(f.name);
      let m = musicas.find((x) => chaveNome(x.nome) === chaveNome(nome) || (x.regiao && chaveNome(x.regiao) === chaveNome(nome)));
      if (!m) m = await criarMusica(nome);
      try {
        await enviarAudio(m, f);
      } catch (err) {
        toast(`${f.name}: ${err.message}`);
      }
      ultima = m;
    }
    if (audios.length === 1 && ultima) abrirEditor(ultima.id);
    else renderLista();
  }

  function ligarSoltar(alvo, aoSoltar) {
    if (!alvo) return;
    const input = alvo.querySelector('input[type=file]');
    alvo.addEventListener('click', (e) => { if (e.target !== input) input.click(); });
    input.addEventListener('change', () => { if (input.files.length) aoSoltar(input.files); input.value = ''; });
    ['dragenter', 'dragover'].forEach((ev) => alvo.addEventListener(ev, (e) => { e.preventDefault(); alvo.classList.add('dragover'); }));
    ['dragleave', 'drop'].forEach((ev) => alvo.addEventListener(ev, (e) => { e.preventDefault(); alvo.classList.remove('dragover'); }));
    alvo.addEventListener('drop', (e) => { if (e.dataTransfer.files.length) aoSoltar(e.dataTransfer.files); });
  }

  // ---------------------------------------------------------------------------
  // Tela: lista de músicas
  // ---------------------------------------------------------------------------
  const ui = { vista: 'lista', editandoId: null, selecionada: 0, ajustes: false, cheia: false };
  const editando = () => (ui.editandoId ? musicaPorId(ui.editandoId) : null);
  const painel = () => $('letras-painel');

  function cartao({ nome, regiao, duracao, ficha }) {
    const st = situacao(ficha);
    const detalhes = [tempo(duracao)];
    if (ficha && ficha.visual) detalhes.push(descreverVisual(ficha.visual));
    return `
      <button class="musica-item" ${regiao ? `data-regiao="${esc(regiao)}"` : ''} ${ficha ? `data-id="${esc(ficha.id)}"` : ''}>
        <span class="musica-nome">${esc(nome)}<small>${esc(detalhes.join(' · '))}</small></span>
        <span class="chip-status ${st.tipo}">${esc(st.txt)}</span>
      </button>`;
  }

  function htmlAjustes() {
    return `
      <section id="ajustes-letra" class="sec card">
        <div class="sec-head"><span class="rotulo">Ajustes da letra</span></div>
        <div class="campo-rotulado"><span class="rotulo">Letra no telão (tecla T)</span>
          <div id="letra-ativa" class="alternador grid-2">
            <button data-v="1" class="${prefs.ativa ? 'active' : ''}">Ligada</button>
            <button data-v="0" class="${prefs.ativa ? '' : 'active'}">Desligada</button>
          </div>
        </div>
        <div class="campo-rotulado"><span class="rotulo">Como a letra entra</span>
          <div id="alt-estilo" class="alternador grid-2">
            <button data-v="palavra" class="${prefs.estilo !== 'linha' ? 'active' : ''}">Palavra por palavra</button>
            <button data-v="linha" class="${prefs.estilo === 'linha' ? 'active' : ''}">Linha inteira</button>
          </div>
        </div>
        <div class="slider-item">
          <div class="slider-label"><span>Adiantar a letra</span><span id="val-adiantar">${prefs.adiantarMs} ms</span></div>
          <input id="rng-adiantar" type="range" min="-300" max="500" step="10" value="${prefs.adiantarMs}" />
        </div>
        <p class="dica">Se a letra aparece atrasada no telão, aumenta.</p>
        <label class="campo-rotulado"><span class="rotulo">Porta do Reaper</span>
          <input id="reaper-porta" class="campo" type="number" value="${esc(prefs.porta)}" disabled title="Configure a porta em Ajustes; a conexão é compartilhada." />
        </label>
        ${reaper.conectado ? '' : `
          <div class="aviso">
            <strong>Como ligar o Reaper</strong>
            <em>Preferences → Control/OSC/web → Add → Web browser interface</em>, na porta acima. O usuário e a senha, se tiver, vão em <em>Ajustes → Reaper</em>.
            Cada música do show é uma região com o nome dela. O app acha e liga sozinho.
          </div>`}
      </section>`;
  }

  function renderLista() {
    ui.vista = 'lista';
    soltarPlayer();
    const ligadas = new Set();
    const itensRegioes = reaper.regioes.map((reg) => {
      const ficha = musicaDaRegiao(reg);
      if (ficha) ligadas.add(ficha.id);
      return cartao({ nome: reg.nome, regiao: reg.nome, duracao: reg.fim - reg.inicio, ficha });
    }).join('');
    const soltas = musicas.filter((m) => !ligadas.has(m.id));
    const itensSoltas = soltas.map((m) => cartao({ nome: m.nome, regiao: null, duracao: m.duracao, ficha: m })).join('');
    const prontas = musicas.filter(temTempos).length;

    painel().innerHTML = `
      <div class="letras-topo">
        <span id="reaper-linha" class="reaper-linha"></span>
        <button id="btn-ajustes" class="btn fantasma sm ${ui.ajustes ? 'ativo' : ''}" title="Ajustes da letra">${ic('settings', 14)} Ajustes</button>
      </div>
      ${ui.ajustes ? htmlAjustes() : ''}

      <div id="drop-musicas" class="dropzone grande">
        ${ic('upload', 20)}
        <strong>Arrasta o áudio das músicas aqui</strong>
        <small>MP3, WAV, M4A… pode ser várias de uma vez. O nome do arquivo vira o nome da música.</small>
        <input type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.aif,.aiff" multiple hidden />
      </div>

      ${reaper.regioes.length || soltas.length ? `
        <div class="stack">${itensRegioes}${itensSoltas}</div>` : `
        <p class="vazio">Nenhuma música ainda. Arrasta o áudio de uma aí em cima.</p>`}

      ${prontas ? `<button id="btn-exportar-todas" class="btn secundario">${ic('list-video')} Exportar todas com letra (${prontas})</button>` : ''}`;

    ligarSoltar($('drop-musicas'), soltarArquivos);
    $('btn-ajustes').onclick = () => { ui.ajustes = !ui.ajustes; renderLista(); };
    if (ui.ajustes) ligarAjustes();
    painel().querySelectorAll('.musica-item').forEach((el) => {
      el.onclick = async () => {
        let m = el.dataset.id ? musicaPorId(el.dataset.id) : null;
        if (!m && el.dataset.regiao) m = await criarMusica(el.dataset.regiao, el.dataset.regiao);
        if (m) abrirEditor(m.id);
      };
    });
    const btnTodas = $('btn-exportar-todas');
    if (btnTodas) btnTodas.onclick = exportarTodas;
  }

  function ligarAjustes() {
    document.querySelectorAll('#letra-ativa button').forEach((b) => {
      b.onclick = () => { if ((b.dataset.v === '1') !== prefs.ativa) alternarLetra(); };
    });
    document.querySelectorAll('#alt-estilo button').forEach((b) => {
      b.onclick = () => {
        prefs.estilo = b.dataset.v;
        salvarPrefs();
        document.querySelectorAll('#alt-estilo button').forEach((x) => x.classList.toggle('active', x === b));
      };
    });
    $('rng-adiantar').addEventListener('input', (e) => {
      prefs.adiantarMs = Number(e.target.value);
      setTexto($('val-adiantar'), `${prefs.adiantarMs} ms`);
      salvarPrefs();
    });
    $('reaper-porta').addEventListener('change', (e) => {
      const n = Math.round(Number(e.target.value));
      if (!(n >= 1 && n <= 65535)) { e.target.value = prefs.porta; return; }
      prefs.porta = n;
      salvarPrefs();
      Object.assign(reaper, { conectado: false, regioes: [], assinatura: '' });
      renderLista();
    });
  }

  // ---------------------------------------------------------------------------
  // Tela: a música
  // ---------------------------------------------------------------------------
  function abrirEditor(id) {
    pararMarcacao();
    ui.editandoId = id;
    ui.selecionada = 0;
    const m = editando();
    if (!m) return renderLista();
    if (!m.visual) { m.visual = proximoVisual(); salvarDepois(m, 0); }
    aplicarVisual(m.visual);
    montarPlayer(m);
    renderEditor();
  }

  function renderEditor() {
    const m = editando();
    if (!m) return renderLista();
    ui.vista = 'editor';
    alinharTempos(m);
    const reg = regiaoDaMusica(m);
    painel().innerHTML = `
      <div class="row entre">
        <button id="btn-voltar" class="btn fantasma sm">${ic('arrow-left', 14)} Músicas</button>
        <span id="estado-salvo" class="rotulo salvo"></span>
      </div>

      <input id="inp-nome" class="campo campo-titulo" type="text" maxlength="120" value="${esc(m.nome)}" aria-label="Nome da música" />

      <div id="passo"></div>

      ${m.audio ? `
        <div class="player">
          <button id="pl-play" class="btn-redondo" aria-label="Tocar">${ic('play', 13)}</button>
          <input id="pl-pos" type="range" min="0" max="1" step="0.01" value="0" aria-label="Posição" />
          <span id="pl-tempo" class="pl-tempo">0:00</span>
        </div>` : ''}

      <section class="sec card">
        <div class="sec-head"><span class="rotulo">Letra</span><span id="cont-linhas" class="rotulo"></span></div>
        <textarea id="letra-texto" class="campo letra-texto" rows="8" spellcheck="false" placeholder="Cola a letra aqui. Cada linha aparece sozinha no telão.">${esc(m.texto)}</textarea>
        <p class="dica"><code>*palavra*</code> sai no destaque 1, <code>**palavra**</code> no destaque 2 (ou clica nas palavras embaixo). Linha vazia separa estrofe; <code>[Refrão]</code> não aparece. <code>[logo]</code>, <code>[imagem: foto.jpg]</code> e <code>[video: clipe.mp4]</code> entram entre as frases.</p>
      </section>

      <section id="card-linhas" class="sec card" ${linhasDe(m).length ? '' : 'hidden'}>
        <div class="sec-head"><span class="rotulo">No telão</span><span class="rotulo">Clica numa linha pra ouvir</span></div>
        <div id="legenda-marcacao" class="legenda" hidden></div>
        <p id="aviso-fonte" class="dica"></p>
        <ol id="lista-linhas" class="lista-linhas"></ol>
        <div id="editor-linha"></div>
        <div id="acoes-linha" class="row quebra"></div>
      </section>

      <section id="card-midias" class="sec card" ${linhasDe(m).length ? '' : 'hidden'}>
        <div class="sec-head"><span class="rotulo">Logo e imagens entre as frases</span></div>
        <p id="midia-onde" class="dica"></p>
        <div id="midias-grade" class="midia-grade"></div>
        <label class="check"><input id="chk-cheia" type="checkbox" ${ui.cheia ? 'checked' : ''} /> Ocupar a tela toda</label>
        <div id="drop-midia" class="dropzone">
          ${ic('upload', 16)}
          <strong>Arrasta imagem ou vídeo</strong>
          <small>PNG, JPG, SVG, GIF, MP4, MOV… Entra depois da linha selecionada e fica guardado pras outras músicas.</small>
          <input type="file" accept="image/*,video/*,.png,.jpg,.jpeg,.webp,.gif,.svg,.mp4,.mov,.m4v,.webm" multiple hidden />
        </div>
      </section>

      <section id="card-tipografia" class="sec card">
        <div class="sec-head"><span class="rotulo">Tipografia no telão</span></div>
        <div id="previa-tipo" class="previa-tipo"></div>
        <label class="campo-rotulado"><span class="rotulo">Fonte da letra</span>
          <select id="sel-fonte" class="campo" data-campo="fonte">${opcoesFonte(L.tipografiaDe(m).fonte)}</select>
        </label>
        <div class="grid-2">
          <label class="campo-rotulado"><span class="rotulo">Destaque 1 · *</span>
            <select id="sel-italica" class="campo" data-campo="italica">${opcoesFonte(L.tipografiaDe(m).italica)}</select>
          </label>
          <label class="campo-rotulado"><span class="rotulo">Destaque 2 · **</span>
            <select id="sel-gotica" class="campo" data-campo="gotica">${opcoesFonte(L.tipografiaDe(m).gotica)}</select>
          </label>
        </div>
        <div class="campo-rotulado"><span class="rotulo">Maiúsculas</span>
          <div id="alt-caixa" class="alternador grid-2">
            ${L.CAIXAS.map((c) => `<button data-v="${c.id}" class="${L.tipografiaDe(m).caixa === c.id ? 'active' : ''}">${esc(c.nome)}</button>`).join('')}
          </div>
        </div>
      </section>

      <section class="sec card">
        <div class="sec-head"><span class="rotulo">Visual da música</span></div>
        <span id="visual-desc" class="visual-desc">${esc(descreverVisual(m.visual))}</span>
        <div class="row">
          <button id="btn-visual-outro" class="btn secundario sm" title="Sortear outro">${ic('shuffle', 13)} Outro visual</button>
          <button id="btn-visual-tela" class="btn fantasma sm" title="Usar a cena e as cores que estão na tela agora">Usar o da tela</button>
        </div>
      </section>

      <section class="sec">
        <button id="btn-exportar-musica" class="btn primario grande" ${temTempos(m) ? '' : 'disabled'}>${ic('film')} Exportar esta música (MP4)</button>
        <button id="btn-fila-musica" class="btn secundario" ${temTempos(m) ? '' : 'disabled'}>${ic('plus')} Pôr na fila</button>
      </section>

      <details class="mais">
        <summary>${ic('chevron-down', 14)} Mais opções</summary>
        <div class="stack-12">
          <label class="campo-rotulado"><span class="rotulo">Região no Reaper</span>
            <select id="sel-regiao" class="campo">
              <option value="">${reaper.conectado ? 'Nenhuma' : 'Reaper desligado'}</option>
              ${reaper.regioes.map((r) => `<option value="${esc(r.nome)}" ${reg && reg.nome === r.nome ? 'selected' : ''}>${esc(r.nome)}</option>`).join('')}
              ${m.regiao && !reg ? `<option value="${esc(m.regiao)}" selected>${esc(m.regiao)} (não achei no projeto)</option>` : ''}
            </select>
          </label>
          ${m.audio ? `
            <div class="campo-rotulado"><span class="rotulo">Áudio · ${esc(m.audio.nome)}</span>
              <div id="alt-tipo" class="alternador grid-2">
                <button data-v="mix" class="${m.audio.tipo !== 'voz' ? 'active' : ''}">Música original</button>
                <button data-v="voz" class="${m.audio.tipo === 'voz' ? 'active' : ''}">Só a voz (stem)</button>
              </div>
            </div>` : ''}
          <div class="row quebra">
            <label class="btn secundario sm">${ic('upload', 13)} ${m.audio ? 'Trocar o áudio' : 'Escolher o áudio'}
              <input id="inp-trocar-audio" type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.aif,.aiff" hidden />
            </label>
            ${m.audio && ia.instalado ? `<button id="btn-remarcar" class="btn secundario sm">${ic('wand-sparkles', 13)} Marcar tudo de novo sozinho</button>` : ''}
            ${temposAntesDaIA.has(m.id) ? `<button id="btn-ia-desfazer" class="btn fantasma sm">${ic('undo-2', 13)} Voltar aos tempos de antes</button>` : ''}
          </div>
          <div class="row quebra">
            <button id="btn-limpar-tempos" class="btn perigo sm">Apagar os tempos</button>
            <button id="btn-apagar-musica" class="btn perigo sm">Apagar a música</button>
          </div>
        </div>
      </details>`;

    renderPasso();
    renderLinhas();
    renderMidias();
    ligarEditor(m);
    if (window.MI_MIDIAS) window.MI_MIDIAS.atualizar().then(() => { if (ui.vista === 'editor') renderMidias(); });
  }

  const opcoesFonte = (atual) => L.FONTES.map((f) => `<option value="${f.id}" ${f.id === atual ? 'selected' : ''}>${esc(f.nome)}</option>`).join('');

  // ---------------------------------------------------------------------------
  // Tipografia (fonte, destaques, maiúsculas) e a prévia dela
  // ---------------------------------------------------------------------------
  function mudarTipografia(m, campo, valor) {
    m.tipografia = { ...L.tipografiaDe(m), [campo]: valor };
    salvarDepois(m, 300);
    renderLinhas();
  }

  /** Trecho em HTML com a fonte que ele vai ter no telão. */
  function htmlTrecho(t, tp, base = false) {
    if (t.estilo === 'normal' && !base) return esc(t.texto);
    const id = t.estilo === 'italica' ? tp.italica : t.estilo === 'gotica' ? tp.gotica : tp.fonte;
    return `<span style="${L.fonteCss(id)}">${esc(t.texto)}</span>`;
  }

  function renderPrevia() {
    const m = editando();
    const el = $('previa-tipo');
    if (!m || !el) return;
    const tp = L.tipografiaDe(m);
    const linhas = linhasDe(m);
    let linha = linhas[ui.selecionada];
    if (!linha || linha.midia) linha = L.linhasCantadas(linhas)[0];
    if (!linha) { el.innerHTML = `<span style="${L.fonteCss(tp.fonte)}">A letra aparece assim</span>`; return; }
    const final = L.aplicarCaixa(linha, tp.caixa);
    el.innerHTML = final.palavras.map((p) => p.trechos.map((t) => htmlTrecho(t, tp, true)).join('')).join(' ');
  }

  // ---------------------------------------------------------------------------
  // Mídia entre as frases (logo, imagem, vídeo)
  // ---------------------------------------------------------------------------
  /** Põe a mídia depois da linha selecionada, com um tempo já estimado. */
  function inserirMidia(m, midia) {
    alinharTempos(m);
    const linhas = linhasDe(m);
    const sel = linhas[ui.selecionada];
    const brutas = String(m.texto || '').split(/\r?\n/);
    const pos = sel ? sel.fonteIdx + 1 : brutas.length;
    brutas.splice(pos, 0, L.tagDaMidia(midia));
    m.texto = brutas.join('\n');
    alinharTempos(m);
    const novas = linhasDe(m);
    const i = novas.findIndex((l) => l.fonteIdx === pos);
    if (i >= 0) {
      const prev = m.tempos[i - 1];
      const next = m.tempos[i + 1];
      let ini = null;
      if (prev && L.marcado(prev.inicio)) {
        const pal = Array.isArray(prev.palavras) ? prev.palavras.filter(L.marcado) : [];
        ini = L.marcado(prev.fim) ? prev.fim : (pal.length ? Math.max(...pal) : prev.inicio) + 1.2;
      } else if (i === 0) {
        ini = 0;
      }
      if (next && L.marcado(next.inicio) && (ini === null || ini > next.inicio - 0.3)) {
        ini = Math.max(prev && L.marcado(prev.inicio) ? prev.inicio + 0.1 : 0, next.inicio - 0.3);
      }
      m.tempos[i] = { chave: novas[i].chave, inicio: ini, fim: null, palavras: null, confianca: null };
      ui.selecionada = i;
    }
    const ta = $('letra-texto');
    if (ta) ta.value = m.texto;
    salvarDepois(m, 0);
    renderLinhas();
    renderPasso();
    toast(`${novas[i] ? novas[i].texto : 'Mídia'} entrou${sel ? ' depois da linha selecionada' : ' no fim'}. Ajusta com ← →.`);
  }

  function tirarLinhaDoTexto(m, linha) {
    const brutas = String(m.texto || '').split(/\r?\n/);
    if (!(linha.fonteIdx >= 0 && linha.fonteIdx < brutas.length)) return;
    brutas.splice(linha.fonteIdx, 1);
    m.texto = brutas.join('\n');
    alinharTempos(m);
    ui.selecionada = Math.max(0, Math.min(ui.selecionada, linhasDe(m).length - 1));
    const ta = $('letra-texto');
    if (ta) ta.value = m.texto;
    salvarDepois(m, 0);
    renderLinhas();
    renderPasso();
  }

  function trocarCheia(m, linha) {
    const brutas = String(m.texto || '').split(/\r?\n/);
    brutas[linha.fonteIdx] = L.tagDaMidia({ ...linha.midia, cheia: !linha.midia.cheia });
    m.texto = brutas.join('\n');
    alinharTempos(m);
    const ta = $('letra-texto');
    if (ta) ta.value = m.texto;
    salvarDepois(m, 0);
    renderLinhas();
  }

  function textoOnde(m) {
    const sel = linhasDe(m)[ui.selecionada];
    if (!sel) return 'Clica num logo ou imagem pra pôr no fim da letra.';
    const t = sel.texto.length > 40 ? `${sel.texto.slice(0, 40)}…` : sel.texto;
    return `Clica num logo ou imagem pra pôr depois de “${t}” (a linha selecionada). Ele fica na tela até a próxima linha.`;
  }

  function renderMidias() {
    const m = editando();
    const grade = $('midias-grade');
    if (!m || !grade) return;
    $('card-midias').hidden = !linhasDe(m).length;
    setTexto($('midia-onde'), textoOnde(m));
    const logos = (app().logoLibrary || []).map((l) => `
      <button class="midia-item" data-tipo="logo" data-nome="${esc(l.name)}" title="Logo: ${esc(l.name)}">
        <span class="midia-thumb"><img src="${l.thumbUrl}" alt="" /></span>
        <span class="midia-nome">${esc(l.name)}</span>
      </button>`).join('');
    const lista = window.MI_MIDIAS ? window.MI_MIDIAS.lista : [];
    const outras = lista.map((x) => `
      <div class="midia-item" data-tipo="${x.tipo}" data-nome="${esc(x.nome)}" role="button" tabindex="0" title="${esc(x.nome)}">
        <button class="midia-del" data-apagar="${esc(x.nome)}" title="Apagar da biblioteca" aria-label="Apagar">${ic('x', 11)}</button>
        <span class="midia-thumb">${x.tipo === 'video'
          ? `<video src="${window.MI_MIDIAS.url(x.nome)}#t=0.5" muted preload="metadata"></video><i class="midia-selo">${ic('film', 11)}</i>`
          : `<img src="${window.MI_MIDIAS.url(x.nome)}" alt="" loading="lazy" />`}</span>
        <span class="midia-nome">${esc(x.nome)}</span>
      </div>`).join('');
    grade.innerHTML = logos + outras;
    grade.querySelectorAll('.midia-item').forEach((el) => {
      const inserir = () => inserirMidia(m, { tipo: el.dataset.tipo, nome: el.dataset.nome, cheia: ui.cheia });
      el.addEventListener('click', (e) => { if (!e.target.closest('.midia-del')) inserir(); });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inserir(); } });
    });
    grade.querySelectorAll('.midia-del').forEach((b) => {
      b.onclick = async (e) => {
        e.stopPropagation();
        if (!b.classList.contains('armado')) {
          b.classList.add('armado');
          b.innerHTML = 'Apagar?';
          setTimeout(() => { b.classList.remove('armado'); b.innerHTML = ic('x', 11); }, 3000);
          return;
        }
        try {
          await window.MI_MIDIAS.apagar(b.dataset.apagar);
          toast('Apagada da biblioteca. Onde ela estava na letra, a tela fica vazia.');
        } catch (err) { toast(err.message); }
        renderMidias();
      };
    });
  }

  async function soltarMidias(m, arquivos) {
    const lista = Array.from(arquivos).filter((f) => window.MI_MIDIAS.aceita(f));
    if (!lista.length) return toast('Isso não parece imagem nem vídeo.');
    for (const f of lista) {
      toast(`Guardando ${f.name}…`);
      try {
        const midia = await window.MI_MIDIAS.enviar(f);
        inserirMidia(m, { tipo: midia.tipo, nome: midia.nome, cheia: ui.cheia });
      } catch (err) {
        toast(`${f.name}: ${err.message}`);
      }
    }
    renderMidias();
  }

  /** Embaixo da lista: destaques da linha selecionada (ou opções da mídia selecionada). */
  function renderEditorLinha() {
    const el = $('editor-linha');
    const m = editando();
    if (!el || !m) return;
    const linha = linhasDe(m)[ui.selecionada];
    if (marc.modo || !linha) { el.innerHTML = ''; return; }
    if (linha.midia) {
      el.innerHTML = `
        <div class="editor-linha">
          <span class="rotulo">${esc(linha.texto)} · fica até a próxima linha</span>
          <div class="row quebra">
            <button id="btn-midia-cheia" class="btn ${linha.midia.cheia ? 'secundario' : 'fantasma'} sm">${linha.midia.cheia ? 'Tela toda' : 'No centro'} · trocar</button>
            <button id="btn-midia-tirar" class="btn perigo sm">Tirar desta música</button>
          </div>
        </div>`;
      $('btn-midia-cheia').onclick = () => trocarCheia(m, linha);
      confirmarDuasVezes($('btn-midia-tirar'), 'Clica de novo pra tirar', () => tirarLinhaDoTexto(m, linha));
      return;
    }
    const tp = L.tipografiaDe(m);
    const final = L.aplicarCaixa(linha, tp.caixa);
    const nomes = { normal: 'normal', italica: 'destaque 1', gotica: 'destaque 2' };
    el.innerHTML = `
      <div class="editor-linha">
        <span class="rotulo">Destaques desta linha · clica na palavra</span>
        <div class="palavras-destaque">
          ${linha.palavras.map((p, k) => {
            const est = L.estiloDaPalavra(p);
            const fonte = est === 'italica' ? tp.italica : est === 'gotica' ? tp.gotica : null;
            return `<button class="palavra-dest est-${est}" data-k="${k}" title="${nomes[est]}" ${fonte ? `style="${L.fonteCss(fonte)}"` : ''}>${esc(final.palavras[k].texto)}</button>`;
          }).join('')}
        </div>
        <small class="dica">Cada clique troca: normal → destaque 1 → destaque 2. O guia pede no máximo 3 destaques por linha.</small>
      </div>`;
    el.querySelectorAll('.palavra-dest').forEach((b) => {
      b.onclick = () => {
        const k = Number(b.dataset.k);
        const atual = L.estiloDaPalavra(linha.palavras[k]);
        const prox = atual === 'normal' ? 'italica' : atual === 'italica' ? 'gotica' : 'normal';
        m.texto = L.trocarEstiloDaPalavra(m.texto, linha, k, prox);
        const ta = $('letra-texto');
        if (ta) ta.value = m.texto;
        alinharTempos(m);
        salvarDepois(m, 300);
        renderLinhas();
      };
    });
  }

  /** O próximo passo da música, numa frase só. */
  function renderPasso() {
    const m = editando();
    const el = $('passo');
    if (!m || !el) return;
    const st = situacao(m);
    const n = paraConferir(m);
    let html = '';
    const instalar = !ia.instalado && ia.verificado
      ? (ia.instalando
        ? `<p class="dica">Instalando a marcação automática: ${esc(ia.passo || 'começando')}…</p><div class="progress-track indeterminado"><div class="progress-fill"></div></div>`
        : `<p class="dica">${ia.falhou ? 'A instalação não terminou. ' : ''}Pra marcar sozinho, instala uma vez (cerca de 1,4 GB, roda aqui no Mac).</p>
           <button class="btn secundario sm" id="btn-instalar-ia">${ic('download', 13)} Instalar</button>`)
      : '';

    if (!m.audio) {
      html = `
        <div id="drop-audio" class="dropzone">
          ${ic('upload', 18)}
          <strong>Arrasta o áudio desta música</strong>
          <small>${linhasDe(m).length ? 'Com ele, o app marca a letra sozinho.' : 'Depois cola a letra embaixo e o app marca sozinho.'} Pode ser a música original ou só a voz.</small>
          <input type="file" accept="audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg,.aif,.aiff" hidden />
        </div>`;
    } else if (st.tipo === 'falta-letra') {
      html = `<div class="passo">${ic('check', 14)} <span><strong>Áudio guardado.</strong> Agora cola a letra embaixo. A marcação começa sozinha.</span></div>`;
    } else if (st.tipo === 'marcando') {
      const a = iaEmAndamento.get(m.id);
      html = `
        <div class="passo ativo">
          ${ic('wand-sparkles', 14)} <span><strong>${esc(st.txt)}…</strong> Pode continuar mexendo no app.</span>
          ${a && a.trabalhoId ? '<button id="btn-ia-cancelar" class="btn fantasma sm">Cancelar</button>' : ''}
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${Math.round(((a && a.progresso) || 0) * 100)}%"></div></div>`;
    } else if (st.tipo === 'erro') {
      html = `<div class="passo erro"><span><strong>Não deu pra marcar.</strong> ${esc(iaErros.get(m.id))}</span><button id="btn-ia-tentar" class="btn secundario sm">Tentar de novo</button></div>`;
    } else if (st.tipo === 'falta-ia') {
      html = instalar || `<div class="passo"><span>Pronta pra marcar.</span><button id="btn-ia-tentar" class="btn primario sm">${ic('wand-sparkles', 13)} Marcar sozinho</button></div>`;
    } else if (st.tipo === 'parcial') {
      html = `<div class="passo"><span><strong>${esc(st.txt)}.</strong> A letra mudou depois da marcação.</span>${ia.instalado ? `<button id="btn-ia-tentar" class="btn secundario sm">${ic('wand-sparkles', 13)} Marcar de novo</button>` : ''}</div>`;
    } else {
      html = `<div class="passo ok">${ic('check', 14)} <span><strong>Pronta.</strong> ${n
        ? `${n} ${n === 1 ? 'linha marcada' : 'linhas marcadas'} pra conferir: clica nela, ouve e ajusta com <kbd>←</kbd> <kbd>→</kbd>.`
        : 'Toca pra conferir. Se alguma linha estiver fora, clica nela e ajusta com <kbd>←</kbd> <kbd>→</kbd>.'}</span></div>`;
    }
    el.innerHTML = html;
    ['btn-exportar-musica', 'btn-fila-musica'].forEach((id) => { const b = $(id); if (b) b.disabled = !temTempos(m); });

    ligarSoltar($('drop-audio'), (files) => {
      const f = Array.from(files).find(ehAudio);
      if (!f) return toast('Isso não parece áudio.');
      enviarAudio(m, f).catch((err) => toast(err.message));
    });
    const tentar = $('btn-ia-tentar');
    if (tentar) tentar.onclick = () => { iaErros.delete(m.id); marcarSozinho(m); };
    const cancelar = $('btn-ia-cancelar');
    if (cancelar) cancelar.onclick = () => {
      const a = iaEmAndamento.get(m.id);
      if (a && a.trabalhoId) fetch(`/api/ia/trabalho/${a.trabalhoId}/cancelar`, { method: 'POST' });
    };
    const inst = $('btn-instalar-ia');
    if (inst) inst.onclick = instalarIA;
  }

  /** Atualiza o que mostra a situação de uma música (lista ou tela dela). */
  function redesenharEstado(m) {
    if (ui.vista === 'editor') {
      if (!m || ui.editandoId === m.id) {
        renderPasso();
        if (m && !iaEmAndamento.has(m.id)) renderLinhas();
        else renderAcoesLinha();
      }
      return;
    }
    const lista = m ? [m] : musicas;
    for (const x of lista) {
      const chip = document.querySelector(`.musica-item[data-id="${CSS.escape(x.id)}"] .chip-status`);
      if (!chip) continue;
      const st = situacao(x);
      chip.textContent = st.txt;
      chip.className = `chip-status ${st.tipo}`;
    }
  }

  function htmlDaLinha(linha, palavraProxima = -1, tp = L.TIPOGRAFIA_PADRAO) {
    if (linha.midia) {
      const icone = linha.midia.tipo === 'video' ? 'film' : 'image';
      return `<span class="lt-midia">${ic(icone, 12)} ${esc(linha.texto)}</span>`;
    }
    const final = L.aplicarCaixa(linha, tp.caixa);
    return final.palavras.map((p, k) => {
      const corpo = p.trechos.map((t) => htmlTrecho(t, tp)).join('');
      return k === palavraProxima ? `<mark>${corpo}</mark>` : corpo;
    }).join(' ');
  }

  function renderLinhas() {
    const m = editando();
    const lista = $('lista-linhas');
    if (!m || !lista) return;
    const linhas = linhasDe(m);
    const tipo = L.tipografiaDe(m);
    $('card-linhas').hidden = !linhas.length;
    const cantadas = L.linhasCantadas(linhas).length;
    const nMidias = linhas.length - cantadas;
    setTexto($('cont-linhas'), linhas.length
      ? `${cantadas} ${cantadas === 1 ? 'linha' : 'linhas'}${nMidias ? ` · ${nMidias} ${nMidias === 1 ? 'mídia' : 'mídias'}` : ''}`
      : '');
    lista.innerHTML = linhas.map((linha, i) => {
      const tp = m.tempos[i] || {};
      const proxima = marc.modo === 'palavras' && i === ui.selecionada ? marc.palavra : -1;
      const classes = ['linha-tempo'];
      if (linha.midia) classes.push('midia');
      if (i === ui.selecionada) classes.push('sel');
      if (marc.modo === 'linhas' && i === marc.proxima) classes.push('alvo');
      const extras = [];
      if (L.marcado(tp.confianca) && tp.confianca < 0.45) extras.push('<span class="alerta">conferir</span>');
      if (L.marcado(tp.fim)) extras.push(`some em ${L.formatarTempo(tp.fim)}`);
      if (linha.midia && linha.midia.cheia) extras.push('tela toda');
      if (linha.destaques > 3) extras.push(`<span class="alerta">${linha.destaques} destaques (máx. 3)</span>`);
      return `
        <li class="${classes.join(' ')}" data-i="${i}">
          <span class="lt-tempo">${L.formatarTempo(tp.inicio)}</span>
          <span class="lt-texto">${htmlDaLinha(linha, proxima, tipo)}${extras.length ? `<small>${extras.join(' · ')}</small>` : ''}</span>
        </li>`;
    }).join('');
    lista.querySelectorAll('.linha-tempo').forEach((el) => {
      el.onclick = () => {
        if (marc.modo) return;
        ui.selecionada = Number(el.dataset.i);
        ouvirLinha(ui.selecionada);
        renderLinhas();
      };
    });
    if (marc.modo) {
      const alvo = lista.querySelector('.alvo') || lista.querySelector('.sel');
      if (alvo) alvo.scrollIntoView({ block: 'nearest' });
    }
    renderEditorLinha();
    renderAcoesLinha();
    renderLegenda();
    renderPrevia();
    const card = $('card-midias');
    if (card) {
      card.hidden = !linhas.length;
      setTexto($('midia-onde'), textoOnde(m));
    }
  }

  function renderAcoesLinha() {
    const el = $('acoes-linha');
    const m = editando();
    if (!el || !m) return;
    const fonteOk = Boolean(m.audio) || Boolean(regiaoDaMusica(m) && reaper.conectado);
    if (marc.modo) {
      el.innerHTML = `<button id="btn-parar-marcacao" class="btn primario sm">${ic('square', 12)} Terminar</button>`;
      $('btn-parar-marcacao').onclick = pararMarcacao;
      return;
    }
    const sel = linhasDe(m)[ui.selecionada];
    const rodando = iaEmAndamento.has(m.id);
    const rotuloIA = rodando ? 'Casando…' : ia.instalando ? 'Instalando a IA…' : 'Casar com o áudio (IA)';
    const dicaIA = !m.audio ? ''
      : ia.instalando ? `<p class="dica dica-linha">Instalando a IA: ${esc(ia.passo || 'começando')}… Depois ela casa a letra sozinha.</p>`
        : !ia.instalado ? '<p class="dica dica-linha">A IA escuta o áudio e acha onde cada linha e palavra é cantada. Na primeira vez ela instala (~1,4 GB, roda aqui no Mac).</p>'
          : '';
    el.innerHTML = `
      ${m.audio ? `<button id="btn-ia-casar" class="btn primario sm" ${rodando || ia.instalando ? 'disabled' : ''} title="A IA escuta o áudio e acha onde cada linha e cada palavra é cantada. Roda aqui no Mac.">${ic('wand-sparkles', 13)} ${rotuloIA}</button>` : ''}
      ${dicaIA}
      ${fonteOk ? `
        <button id="btn-marcar-linhas" class="btn secundario sm" title="Toca a música e você aperta Espaço no começo de cada linha">${ic('timer', 13)} Remarcar na mão daqui</button>
        ${sel && !sel.midia ? '<button id="btn-marcar-palavras" class="btn fantasma sm" title="Espaço em cada palavra desta linha">Marcar as palavras desta linha</button>' : ''}` : ''}`;
    const casar = $('btn-ia-casar');
    if (casar && !casar.disabled) {
      if (temTempos(m)) confirmarDuasVezes(casar, 'Clica de novo: refaz os tempos de todas as linhas', () => casarComAudio(m));
      else casar.onclick = () => casarComAudio(m);
    }
    if (fonteOk) {
      $('btn-marcar-linhas').onclick = () => iniciarMarcacao('linhas');
      const palavras = $('btn-marcar-palavras');
      if (palavras) palavras.onclick = () => iniciarMarcacao('palavras');
    }
  }

  function ligarEditor(m) {
    $('btn-voltar').onclick = () => { pararMarcacao(); ui.editandoId = null; renderLista(); };
    $('inp-nome').addEventListener('input', (e) => { m.nome = e.target.value.trim() || 'Sem nome'; salvarDepois(m); });

    let timerTexto = null;
    $('letra-texto').addEventListener('input', (e) => {
      if (marc.modo) pararMarcacao();
      m.texto = e.target.value;
      alinharTempos(m);
      ui.selecionada = Math.min(ui.selecionada, Math.max(0, linhasDe(m).length - 1));
      renderLinhas();
      salvarDepois(m, 700);
      // Colou a letra e já tem áudio: marca sozinho quando parar de digitar
      clearTimeout(timerTexto);
      timerTexto = setTimeout(() => { talvezMarcarSozinho(m); renderPasso(); }, 1500);
      renderPasso();
    });

    // Tipografia no telão
    ['sel-fonte', 'sel-italica', 'sel-gotica'].forEach((id) => {
      $(id).addEventListener('change', (e) => mudarTipografia(m, e.target.dataset.campo, e.target.value));
    });
    document.querySelectorAll('#alt-caixa button').forEach((b) => {
      b.onclick = () => {
        document.querySelectorAll('#alt-caixa button').forEach((x) => x.classList.toggle('active', x === b));
        mudarTipografia(m, 'caixa', b.dataset.v);
      };
    });

    // Mídia entre as frases
    $('chk-cheia').addEventListener('change', (e) => { ui.cheia = e.target.checked; });
    ligarSoltar($('drop-midia'), (files) => soltarMidias(m, files));

    if (m.audio) {
      $('pl-play').onclick = () => {
        if (!player.el) return;
        if (player.el.paused) player.el.play().catch(() => {});
        else player.el.pause();
      };
      $('pl-pos').addEventListener('input', (e) => { if (player.el) player.el.currentTime = Number(e.target.value); });
    }

    $('btn-visual-outro').onclick = () => {
      const atual = m.visual && Number.isInteger(m.visual.look) ? m.visual.look : -1;
      m.visual = visualDoLook(atual + 1);
      aplicarVisual(m.visual);
      setTexto($('visual-desc'), descreverVisual(m.visual));
      salvarDepois(m, 0);
    };
    $('btn-visual-tela').onclick = () => {
      m.visual = capturarVisual();
      setTexto($('visual-desc'), descreverVisual(m.visual));
      salvarDepois(m, 0);
      toast('Visual guardado nesta música.');
    };

    const exportar = $('btn-exportar-musica');
    exportar.onclick = () => exportarMusicas([m]);
    $('btn-fila-musica').onclick = () => {
      app().renderQueue.push(jobDaMusica(m));
      app().renderQueueUI();
      toast(`Na fila: ${m.nome}`);
    };

    $('sel-regiao').addEventListener('change', (e) => {
      m.regiao = e.target.value || null;
      const reg = regiaoDaMusica(m);
      if (reg) m.duracao = reg.fim - reg.inicio;
      else if (m.audio && L.marcado(m.audio.duracao)) m.duracao = m.audio.duracao;
      salvarDepois(m, 0);
    });
    document.querySelectorAll('#alt-tipo button').forEach((b) => {
      b.onclick = () => {
        m.audio.tipo = b.dataset.v;
        document.querySelectorAll('#alt-tipo button').forEach((x) => x.classList.toggle('active', x === b));
        salvarDepois(m, 0);
      };
    });
    $('inp-trocar-audio').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (f) enviarAudio(m, f).catch((err) => toast(err.message));
    });
    const remarcar = $('btn-remarcar');
    if (remarcar) remarcar.onclick = () => { marcarSozinho(m); $('passo').scrollIntoView({ block: 'nearest' }); };
    const desfazerIA = $('btn-ia-desfazer');
    if (desfazerIA) desfazerIA.onclick = () => {
      m.tempos = temposAntesDaIA.get(m.id);
      temposAntesDaIA.delete(m.id);
      salvarDepois(m, 0);
      renderEditor();
      toast('Voltou aos tempos de antes.');
    };
    confirmarDuasVezes($('btn-limpar-tempos'), 'Clica de novo pra apagar', () => {
      pararMarcacao();
      m.tempos = L.realinhar(linhasDe(m), []);
      salvarDepois(m, 0);
      renderEditor();
      toast('Tempos apagados.');
    });
    confirmarDuasVezes($('btn-apagar-musica'), 'Clica de novo pra apagar a música', async () => {
      pararMarcacao();
      soltarPlayer();
      await fetch(`/api/letras/${encodeURIComponent(m.id)}`, { method: 'DELETE' });
      musicas = musicas.filter((x) => x.id !== m.id);
      ui.editandoId = null;
      renderLista();
      toast('Música apagada.');
    });
  }

  function confirmarDuasVezes(btn, aviso, acao) {
    if (!btn) return;
    const original = btn.innerHTML;
    let armado = null;
    btn.onclick = () => {
      if (armado) {
        clearTimeout(armado);
        armado = null;
        btn.innerHTML = original;
        acao();
        return;
      }
      btn.textContent = aviso;
      armado = setTimeout(() => { armado = null; btn.innerHTML = original; }, 3000);
    };
  }

  // ---------------------------------------------------------------------------
  // Ouvir e corrigir na mão
  // ---------------------------------------------------------------------------
  const marc = { modo: null, proxima: 0, palavra: 0, desfazer: [] };

  function inicioParaOuvir(m, i) {
    for (let x = i; x >= 0; x--) {
      const tp = m.tempos[x];
      if (tp && L.marcado(tp.inicio)) return tp.inicio;
    }
    return 0;
  }

  async function ouvirLinha(i) {
    const m = editando();
    if (!m) return;
    alinharTempos(m);
    const pos = Math.max(0, inicioParaOuvir(m, i) - 1.5);
    if (player.el && !(reaper.conectado && reaper.tocando)) { tocarDe(pos); return; }
    const reg = regiaoDaMusica(m);
    if (reaper.conectado && reg) {
      reaper.ancora = { pos: reg.inicio + pos, em: performance.now(), tocando: true };
      await comandoReaper({ acao: 'tocar', pos: reg.inicio + pos });
    }
  }

  function renderLegenda() {
    const el = $('legenda-marcacao');
    if (!el) return;
    const m = editando();
    const linhas = m ? linhasDe(m) : [];
    if (!marc.modo) {
      el.hidden = true;
      setTexto($('aviso-fonte'), '');
      return;
    }
    el.hidden = false;
    if (marc.modo === 'linhas') {
      el.innerHTML = marc.proxima < linhas.length
        ? `Aperta <kbd>Espaço</kbd> quando a linha ${marc.proxima + 1} começar. <kbd>Enter</kbd> limpa a tela (solo, fim) · <kbd>⌫</kbd> desfaz · <kbd>Esc</kbd> termina`
        : 'Chegou no fim da letra. <kbd>Esc</kbd> termina.';
    } else {
      const linha = linhas[ui.selecionada];
      const p = linha && linha.palavras[marc.palavra];
      el.innerHTML = `Aperta <kbd>Espaço</kbd> em <strong>${esc(p ? p.texto : '')}</strong> · <kbd>⌫</kbd> desfaz · <kbd>Esc</kbd> termina`;
    }
  }

  function iniciarMarcacao(modo) {
    const m = editando();
    if (!m) return;
    alinharTempos(m);
    if (!linhasDe(m).length) return toast('Cola a letra primeiro.');
    const sel = linhasDe(m)[ui.selecionada];
    if (modo === 'palavras' && (!sel || sel.midia)) return toast('Seleciona uma linha cantada.');
    marc.modo = modo;
    marc.desfazer = [];
    marc.proxima = ui.selecionada;
    marc.palavra = 0;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (!estaTocando() || tempoNaMusica(m).erro) ouvirLinha(ui.selecionada);
    renderLinhas();
  }

  function pararMarcacao() {
    if (!marc.modo) return;
    marc.modo = null;
    renderLinhas();
    renderPasso();
  }

  const copiaTempo = (tp) => ({ ...tp, palavras: Array.isArray(tp.palavras) ? [...tp.palavras] : null });

  function marcarAgora() {
    const m = editando();
    const r = tempoNaMusica(m);
    if (r.erro) return toast(r.erro);
    const linhas = linhasDe(m);
    alinharTempos(m);
    if (marc.modo === 'linhas') {
      const i = marc.proxima;
      if (i >= linhas.length) { pararMarcacao(); return toast('Chegou no fim da letra.'); }
      const tp = m.tempos[i];
      marc.desfazer.push({ i, antes: copiaTempo(tp), proxima: marc.proxima });
      const delta = L.marcado(tp.inicio) ? r.t - tp.inicio : null;
      tp.inicio = r.t;
      tp.confianca = null;
      tp.palavras = Array.isArray(tp.palavras) && delta !== null ? tp.palavras.map((x) => (L.marcado(x) ? x + delta : x)) : null;
      if (L.marcado(tp.fim) && tp.fim <= tp.inicio) tp.fim = null;
      marc.proxima = i + 1;
      ui.selecionada = i;
    } else if (marc.modo === 'palavras') {
      const i = ui.selecionada;
      const n = linhas[i].palavras.length;
      const k = marc.palavra;
      const tp = m.tempos[i];
      marc.desfazer.push({ i, antes: copiaTempo(tp), palavra: k });
      if (k === 0 || !Array.isArray(tp.palavras) || tp.palavras.length !== n) tp.palavras = new Array(n).fill(null);
      if (k === 0) { tp.inicio = r.t; tp.confianca = null; }
      tp.palavras[k] = Math.max(r.t, k > 0 && L.marcado(tp.palavras[k - 1]) ? tp.palavras[k - 1] : r.t);
      marc.palavra = k + 1;
      if (marc.palavra >= n) { marc.modo = null; toast('Palavras marcadas.'); }
    }
    salvarDepois(m);
    renderLinhas();
  }

  function marcarFim() {
    const m = editando();
    const r = tempoNaMusica(m);
    if (r.erro) return toast(r.erro);
    const i = marc.proxima - 1;
    if (i < 0) return;
    const tp = m.tempos[i];
    if (!(L.marcado(tp.inicio) && r.t > tp.inicio)) return;
    marc.desfazer.push({ i, antes: copiaTempo(tp), proxima: marc.proxima });
    tp.fim = r.t;
    salvarDepois(m);
    renderLinhas();
  }

  function desfazer() {
    const m = editando();
    const u = marc.desfazer.pop();
    if (!m || !u) return;
    m.tempos[u.i] = u.antes;
    if (u.proxima !== undefined) marc.proxima = u.proxima;
    if (u.palavra !== undefined) marc.palavra = u.palavra;
    ui.selecionada = u.i;
    salvarDepois(m);
    renderLinhas();
  }

  function ajustar(i, delta) {
    const m = editando();
    const tp = m && m.tempos[i];
    if (!tp || !L.marcado(tp.inicio)) return false;
    tp.inicio = Math.max(0, tp.inicio + delta);
    tp.confianca = null;
    if (Array.isArray(tp.palavras)) tp.palavras = tp.palavras.map((x) => (L.marcado(x) ? Math.max(0, x + delta) : x));
    salvarDepois(m);
    renderLinhas();
    renderPasso();
    return true;
  }

  /** Teclas na tela da música. true = a tecla foi usada aqui. */
  function tecla(e) {
    if (ui.vista !== 'editor' || !editando()) return false;
    const aba = document.querySelector('.tab-content.active');
    if (!aba || aba.dataset.panel !== 'letras') return false;
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    const k = e.key;
    if (marc.modo) {
      if (k === ' ') { e.preventDefault(); if (!e.repeat) marcarAgora(); return true; }
      if (k === 'Enter' && marc.modo === 'linhas') { e.preventDefault(); marcarFim(); return true; }
      if (k === 'Backspace') { e.preventDefault(); desfazer(); return true; }
      if (k === 'Escape') { e.preventDefault(); pararMarcacao(); return true; }
      return false;
    }
    if (k === ' ' && audioAtivo()) {
      e.preventDefault();
      if (player.el.paused) player.el.play().catch(() => {});
      else player.el.pause();
      return true;
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const passo = (k === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 0.01 : 0.05);
      if (ajustar(ui.selecionada, passo)) { e.preventDefault(); return true; }
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Exportar
  // ---------------------------------------------------------------------------
  function jobDaMusica(m) {
    alinharTempos(m);
    const base = app().snapshotConfig();
    const v = m.visual || {};
    return {
      ...base,
      ...v,
      colors: { ...base.colors, ...(v.colors || {}) },
      musica: JSON.parse(JSON.stringify({ nome: m.nome, texto: m.texto, tempos: m.tempos, duracao: m.duracao, estilo: prefs.estilo, tipografia: L.tipografiaDe(m) }))
    };
  }

  function exportarMusicas(lista) {
    const prontas = lista.filter(temTempos);
    if (!prontas.length) return toast('Essa música ainda não tem a letra marcada.');
    if (player.el) player.el.pause();
    app().runExportList(prontas.map(jobDaMusica));
  }

  function exportarTodas() {
    const ordem = (m) => { const r = regiaoDaMusica(m); return r ? r.inicio : Infinity; };
    exportarMusicas([...musicas].sort((a, b) => ordem(a) - ordem(b)));
  }

  // ---------------------------------------------------------------------------
  let regiaoPedida = null;
  let carregou = false;
  async function iniciar() {
    try {
      musicas = (await (await fetch('/api/letras')).json()).musicas || [];
    } catch {
      musicas = [];
    }
    // Músicas antigas sem visual ganham um automático
    for (const m of musicas) {
      if (!m.visual) { m.visual = proximoVisual(); salvarDepois(m, 0); }
    }
    renderLista();
    carregou = true;
    if (regiaoPedida) window.MI_LETRAS_UI.abrirRegiao(regiaoPedida);
    consultarReaper();
    atualizarIA();
  }

  window.MI_LETRAS_UI = {
    quadro, tecla, alternarLetra,
    /** A linha do tempo manda abrir a letra de uma região. */
    abrirRegiao(nome) {
      regiaoPedida = nome;
      if (!carregou) return; // as letras ainda estão chegando
      const m = musicas.find((x) => chaveNome(x.regiao || x.nome) === chaveNome(nome));
      if (m) abrirEditor(m.id); else renderLista();
    },
    preferencias: () => ({ ativa: prefs.ativa, adiantarMs: prefs.adiantarMs, estilo: prefs.estilo }),
    aplicarPreferencias: novas => Object.assign(prefs, novas),
    async recarregar() {
      musicas = (await (await fetch('/api/letras')).json()).musicas || [];
      cacheLinhas.clear();
    }
  };
  iniciar();
})();
