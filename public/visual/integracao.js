(() => {
  'use strict';
  const busca = new URLSearchParams(location.search);
  const saida = busca.has('saida');
  const previa = saida && busca.has('previa'); // o telão pequeno ao lado da luz
  const app = () => window.MI_VISUAL_STUDIO;
  const letra = () => window.MI_LETRAS_UI;
  const $ = id => document.getElementById(id);
  let relogio, baseline, pendente = false, ultimaVersao = 0, vinculos = {};
  let carregandoLogos = false, pronto = false, ultimoErro = '', midiasProntas = '';
  const json = JSON.stringify;
  async function api(url, body) {
    const r = await fetch(url, body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: json(body)
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || `Erro ${r.status}`);
    return d;
  }
  function snapshot() {
    const a = app();
    return {
      config: {
        ...a.snapshotConfig(), aspect: a.state.aspect, playing: a.state.playing,
        blackout: a.state.blackout, syncBpm: Boolean(a.state.syncBpm), loopBeats: a.state.loopBeats || 16
      },
      prefs: letra().preferencias(),
      logos: a.logoLibrary.map(l => ({ id: l.id, name: l.name, ...l.source }))
    };
  }
  function diferencas(atual) {
    if (!baseline) return {};
    const config = Object.fromEntries(Object.entries(atual.config).filter(([k, v]) => json(v) !== json(baseline.config[k])));
    return {
      ...(Object.keys(config).length ? { config } : {}),
      ...(json(atual.prefs) !== json(baseline.prefs) ? { prefs: atual.prefs } : {}),
      ...(json(atual.logos) !== json(baseline.logos) ? { logos: atual.logos } : {})
    };
  }
  async function logosDoServidor(logos) {
    if (!Array.isArray(logos)) return;
    const ids = new Set(logos.map(l => l.id));
    const lib = app().logoLibrary;
    for (let i = lib.length - 1; i >= 0; i--) if (!ids.has(lib[i].id)) lib.splice(i, 1);
    for (const l of logos) if (!lib.some(x => x.id === l.id)) await app().ingestLogo(l);
    lib.sort((a, b) => logos.findIndex(l => l.id === a.id) - logos.findIndex(l => l.id === b.id));
  }
  function aplicar(d) {
    app().applyConfig(d.config);
    letra().aplicarPreferencias(d.prefs);
    vinculos = d.vinculos;
    $('sync-bpm').checked = Boolean(app().state.syncBpm);
    $('loop-beats').value = app().state.loopBeats || 16;
    $('vinculo-visual').value = vinculos[$('vinculo-luz').value] || '';
    baseline = snapshot();
    ultimaVersao = d.versao;
  }
  /** Segundos que já andaram desde a última mensagem (só com a música tocando). */
  const correu = tocando => (tocando ? Math.min(0.5, (performance.now() - relogio.em) / 1000) : 0);
  window.MI_STAGE = {
    pronto: false,
    telao: () => (relogio?.telao ? { ...relogio.telao, semLetra: saida && relogio.telao.semLetra, t: relogio.telao.t + correu(relogio.telao.tocando) } : null),
    previa: () => (relogio?.previa ? { ...relogio.previa, t: relogio.previa.t + correu(relogio.previa.tocando) } : null),
    quadro(now) {
      if (!relogio) return;
      const s = app().state;
      const decorrido = Math.min(0.5, (now - relogio.em) / 1000);
      // Semínimas na música, pro movimento da imagem cair na batida
      s.batida = relogio.beat + (relogio.telao?.tocando ? decorrido * relogio.bpm / 60 : 0);
      if (s.playing) {
        s.phase = s.syncBpm
          ? ((relogio.beat + decorrido * relogio.bpm / 60) / (s.loopBeats || 16)) % 1
          : ((relogio.segundos + decorrido) / s.loopDuration) % 1;
        s.phase = (s.phase + 1) % 1;
      }
      if (saida) Object.assign(s, relogio.extras);
    }
  };
  if (saida) {
    document.body.classList.add('saida', previa ? 'previa' : 'stage-mode');
    app().state.stageMode = !previa;
    window.addEventListener('keydown', e => e.stopImmediatePropagation(), true);
    document.addEventListener('dblclick', () => document.documentElement.requestFullscreen?.());
  }
  let abaDoVisual = 'cena';
  if (!saida && parent !== window) document.body.classList.add('no-menu');
  window.addEventListener('message', e => {
    if (e.origin !== location.origin || e.source !== parent || e.data?.tipo !== 'aba-visual') return;
    // Visual e Letras são dois menus do app. Voltando pro Visual, fica a aba dele em que estava
    const letras = e.data.aba === 'letras';
    document.body.classList.toggle('so-letras', letras);
    const abaAtual = document.querySelector('.tab-btn.active')?.dataset.tab;
    if (letras !== (abaAtual === 'letras')) {
      if (letras) abaDoVisual = abaAtual;
      document.querySelector(`[data-tab="${letras ? 'letras' : abaDoVisual}"]`)?.click();
    }
    if (e.data.regiao) letra().abrirRegiao(e.data.regiao);
  });
  async function carregarVinculos() {
    const [dados, ps] = await Promise.all([api('/api/dados'), api('/visual/api/presets')]);
    for (const [id, itens, nome] of [['vinculo-luz', dados.cenas, 'nome'], ['vinculo-visual', ps.presets, 'name']]) {
      const select = $(id), selecionado = select.value;
      select.length = 1;
      for (const item of itens) select.add(new Option(item[nome], item.id));
      select.value = selecionado;
    }
  }
  async function iniciar() {
    if (pronto) return;
    pronto = true;
    try {
      const d = await api('/visual/api/estado');
      if (Object.keys(d.config).length) await logosDoServidor(d.logos);
      aplicar(d);
      if (!saida && !Object.keys(d.config).length) await api('/visual/api/estado', snapshot());
      if (!saida) await carregarVinculos();
      window.MI_STAGE.pronto = true;
      const eventos = new EventSource(`/visual/api/ao-vivo${saida && !previa ? '?telao=1' : ''}`);
      eventos.onmessage = async e => {
        const d = JSON.parse(e.data);
        if (d.recarga > (relogio?.recarga ?? d.recarga)) return location.reload(); // importaram outro show
        // Começou outro trecho do telão, tocando: a transição dele pega o último quadro do anterior
        const novo = d.telao;
        if (relogio && novo?.id && novo.id !== relogio.telao?.id && novo.transicao && novo.tocando) app().iniciarTransicao?.(novo.transicao);
        relogio = { ...d, em: performance.now() };
        if (json(d.midias) !== midiasProntas) { midiasProntas = json(d.midias); window.MI_MIDIAS.preparar(d.midias); }
        $('stage-conexao').textContent = 'Conectado · relógio compartilhado com a luz';
        if (pendente || carregandoLogos || (!saida && Object.keys(diferencas(snapshot())).length)) return;
        if (json(d.logoIds) !== json(app().logoLibrary.map(l => l.id)) && Object.keys(d.config).length) {
          carregandoLogos = true;
          try { await logosDoServidor((await api('/visual/api/estado')).logos); }
          catch (err) { $('stage-conexao').textContent = err.message; return; }
          finally { carregandoLogos = false; }
        }
        if (d.versao !== ultimaVersao) aplicar(d);
      };
      eventos.onerror = () => { $('stage-conexao').textContent = 'Reconectando ao show…'; };
      if (saida) {
        setInterval(() => letra().recarregar().catch(console.error), 2000);
        return;
      }
      setInterval(async () => {
        if (pendente || carregandoLogos) return;
        const atual = snapshot(), mudancas = diferencas(atual), s = app().state;
        if (s.strobeHeld || s.audioEnabled) mudancas.extras = { strobeHeld: s.strobeHeld, audioEnergy: s.audioEnergy, bassEnergy: s.bassEnergy };
        if (!Object.keys(mudancas).length) return;
        pendente = true;
        const anterior = baseline;
        baseline = atual;
        try { await api('/visual/api/estado', mudancas); ultimoErro = ''; }
        catch (err) {
          baseline = anterior;
          if (ultimoErro !== err.message) app().showToast(err.message);
          ultimoErro = err.message;
        } finally { pendente = false; }
      }, 100);
    } catch (err) {
      pronto = false;
      $('stage-conexao').textContent = err.message;
      setTimeout(iniciar, 2000);
    }
  }
  $('sync-bpm').onchange = e => { app().state.syncBpm = e.target.checked; };
  $('loop-beats').onchange = e => { app().state.loopBeats = Math.max(1, Math.min(128, Number(e.target.value) || 16)); };
  $('vinculo-luz').onchange = () => { $('vinculo-visual').value = vinculos[$('vinculo-luz').value] || ''; };
  $('vinculo-visual').onfocus = () => carregarVinculos().catch(console.error);
  $('salvar-vinculo').onclick = async () => {
    if (!$('vinculo-luz').value) return app().showToast('Escolha uma cena de luz.');
    try {
      vinculos[$('vinculo-luz').value] = $('vinculo-visual').value;
      await api('/visual/api/estado', { vinculos });
      app().showToast('Vínculo salvo: GO, MIDI e iPad também disparam este visual.');
    } catch (err) { app().showToast(err.message); }
  };
  $('importar-visual').onclick = async () => {
    const pasta = $('pasta-importar').value.trim();
    if (!pasta) return;
    $('importar-visual').disabled = true;
    try {
      await api('/visual/api/importar', { pasta });
      location.reload();
    } catch (err) { app().showToast(err.message); }
    finally { $('importar-visual').disabled = false; }
  };
  window.addEventListener('visual-pronto', iniciar);
  if (app().pronto) iniciar();
})();
