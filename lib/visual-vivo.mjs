import fs from 'node:fs';
import path from 'node:path';
import { FAIXAS_VISUAL, limparVisual, telaoEm, trechoEm, transicaoNaEmenda } from '../public/telao.js';
import { mapaDa } from '../public/mapa.js';

// Estado compartilhado pelo editor, telão e controle remoto. O tempo vem do motor de luz.
export function criarVisualVivo({ pasta, presets, letras, autorizado, musicas = () => [], espera = () => null }) {
  const arquivo = path.join(pasta, 'ao-vivo.json');
  let config, prefs, logos, vinculos;
  function ler() {
    let salvo = {};
    if (fs.existsSync(arquivo)) salvo = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    config = salvo.config || {};
    prefs = salvo.prefs || { ativa: true, adiantarMs: 0, estilo: 'palavra' };
    logos = Array.isArray(salvo.logos) ? salvo.logos : [];
    vinculos = salvo.vinculos || {};
  }
  ler();
  let recarga = 0; // sobe quando o show inteiro é trocado: as telas do visual se recarregam
  let versao = 1;
  let instante = performance.now(), segundos = 0;
  // repouso: o visual sem a linha do tempo. config: o que está na tela (repouso + a troca da parte)
  let repouso = config;
  let telao = null, ultimoMomento = null;
  let antesDaPrevia = null; // a prévia da linha do tempo não pode mudar o visual do show
  let ultimaCena, ultimaRegiao;
  let tocou = false, apagado = false; // o show parou: preto até o play ou até escolherem um visual na mão
  let naEspera = null, esperaChave = '', esperaDesde = 0; // o visual escolhido pra quando o show para
  let salvarTimer;
  let extras = {}, extrasEm = 0;
  const ouvintes = new Map();
  const faixas = {
    ...FAIXAS_VISUAL, exportCustomW: [320, 4096],
    exportCustomH: [240, 4096], exportFps: [15, 60], exportBitrate: [4000000, 60000000]
  };
  const textos = ['paletteId', 'logoMode', 'activeLogoId', 'logoStyle', 'logoMotion', 'textTitle', 'textSub', 'logoLetra', 'exportRes', 'exportFilename', 'aspect'];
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
    fs.writeFileSync(tmp, JSON.stringify({ config: antesDaPrevia?.repouso ?? repouso, prefs, logos, vinculos }, null, 2));
    fs.renameSync(tmp, arquivo);
  }
  function mudou() {
    versao++;
    clearTimeout(salvarTimer);
    salvarTimer = setTimeout(gravar, 300);
  }
  function porCima(mudanca, daMao = false) {
    config = { ...config, ...mudanca };
    repouso = { ...repouso, ...mudanca };
    if (daMao && antesDaPrevia) antesDaPrevia.repouso = { ...antesDaPrevia.repouso, ...mudanca };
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
    if (body.config) porCima(limpar(body.config), true);
    if (body.config || body.preset || body.naMao) apagado = false;
    if (body.reaplicar) ultimoMomento = undefined; // volta a valer a linha do tempo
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
      porCima(limpar(p.config), true);
      telao = null; // escolhido na mão: vale até a próxima troca da música
    }
    if (body.naMao) {
      // Um visual qualquer por cima (com imagem, vídeo ou preto), também até a próxima troca
      const v = limparVisual(body.naMao);
      config = { ...config, ...limpar(v.config) };
      telao = { ...v, desde: performance.now() };
      versao++;
    }
    if (body.config || body.prefs || body.logos || body.vinculos || body.preset) mudou();
    return estado();
  }
  /** Quanto dura um trecho do telão, em segundos: até a próxima troca ou o fim da música. */
  function durDoTrecho(musica, troca) {
    const prox = musica.telao.find(v => v.tempo > troca.tempo + 0.001);
    const fim = prox ? prox.tempo : mapaDa(musica).dur;
    return Math.max(0, fim - troca.tempo);
  }
  /** A transição de entrada do trecho, com a duração em segundos (no andamento dali). */
  function transicaoDe(musica, troca) {
    const t = transicaoNaEmenda(musica.telao, troca); // a entrada dele ou a saída do anterior
    if (!t || !Number.isFinite(troca.qn)) return null;
    const mapa = mapaDa(musica);
    return { tipo: t.tipo, dur: Math.max(0.05, mapa.segDe(troca.qn + t.batidas) - mapa.segDe(troca.qn)) };
  }
  // Campos que o visual guardado antes não tinha: sem eles, o telão herdaria o do trecho anterior
  const comPadrao = c => ({ logoLetra: 'canto-ie', ...c });
  function estado() { return { config: comPadrao(naEspera ? { ...config, ...limpar(naEspera.config) } : config), prefs, logos, vinculos, versao, segundos: tempo() }; }
  function atualizar(luz, reaper) {
    const chave = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const previa = luz.ensaio || null;
    const idMusica = previa ? previa.musica : luz.musicaReaper;
    const musica = (idMusica && musicas().find(m => m.id === idMusica)) || null;
    if (previa && !antesDaPrevia) antesDaPrevia = { repouso, regiao: ultimaRegiao, cena: ultimaCena };
    else if (!previa && antesDaPrevia) {
      repouso = antesDaPrevia.repouso;
      config = repouso;
      ultimaRegiao = antesDaPrevia.regiao;
      ultimaCena = antesDaPrevia.cena;
      ultimoMomento = undefined;
      antesDaPrevia = null;
      versao++;
    }
    // Visual da música entra na mudança de região; a troca da parte (ou a cue) pode substituí-lo em seguida.
    const regiao = (previa ? musica?.regiao : reaper.regiaoEm(reaper.posicaoAgora())?.nome) || null;
    if (regiao !== ultimaRegiao) {
      ultimaRegiao = regiao;
      config = repouso; // a última parte da música anterior não vaza pra próxima
      ultimoMomento = null;
      telao = null;
      const letra = regiao && letras().find(m => chave(m.regiao || m.nome) === chave(regiao));
      if (letra?.visual) porCima(limpar(letra.visual));
      versao++;
    }
    // Linha do tempo: a troca que vale neste ponto, venha o cursor de onde vier
    const troca = musica && Number.isFinite(luz.tempo) ? telaoEm(musica, luz.tempo) : null;
    // O trecho vazio (visual da música) não muda o visual, mas tem id: a saída pra ele também vira transição
    const vazio = !troca && musica && Number.isFinite(luz.tempo) ? trechoEm(musica, luz.tempo) : null;
    const momento = troca ? JSON.stringify([musica.id, troca.id, troca.preto, troca.midia, troca.config]) : null;
    if (momento !== ultimoMomento) {
      ultimoMomento = momento;
      config = troca ? { ...repouso, ...limpar(troca.config) } : repouso;
      telao = troca;
      versao++;
    }
    const entrada = `${luz.modo}/${luz.musica}/${luz.cueIdx}/${luz.cena}`;
    if (entrada !== ultimaCena) {
      ultimaCena = entrada;
      // Música com telão na linha do tempo: quem manda é ela, não o vínculo da cena
      const preset = !musica?.telao?.length && presets().find(p => p.id === vinculos[luz.cena]);
      if (preset) { porCima(limpar(preset.config)); mudou(); }
    }
    // Só apaga na parada: antes do show (e com a conexão caída) o visual fica
    if (luz.reaper?.tocando) { tocou = true; apagado = false; }
    else if (luz.reaper?.parado && tocou) { tocou = false; apagado = true; }
    naEspera = apagado && !previa ? espera() : null;
    const chaveEspera = naEspera ? JSON.stringify(naEspera) : '';
    if (chaveEspera !== esperaChave) {
      esperaChave = chaveEspera;
      esperaDesde = performance.now();
      versao++;
    }
    const tocando = previa ? previa.tocando : Boolean(luz.reaper?.tocando);
    const { logos: _logos, ...leve } = estado();
    const msg = `data: ${JSON.stringify({
      ...leve, recarga, logoIds: logos.map(l => l.id), beat: luz.beat, bpm: luz.bpm,
      telao: naEspera ? { preto: false, midia: naEspera.midia, t: (performance.now() - esperaDesde) / 1000, tocando: true, semLetra: true }
        : apagado && !previa ? { preto: true, midia: null, t: 0, tocando: false } : telao?.desde ? { preto: telao.preto, midia: telao.midia, t: (performance.now() - telao.desde) / 1000, tocando: true }
        : telao && troca ? { id: troca.id, preto: telao.preto, midia: telao.midia, t: Math.max(0, luz.tempo - telao.tempo) + (telao.midia?.inicio || 0), dur: durDoTrecho(musica, troca), transicao: transicaoDe(musica, troca), tocando }
        : vazio?.vazio ? { id: vazio.id, preto: false, midia: null, t: Math.max(0, luz.tempo - vazio.tempo), dur: durDoTrecho(musica, vazio), transicao: transicaoDe(musica, vazio), tocando } : null,
      midias: [...new Set([...(musica?.telao || []), espera()].map(v => v?.midia?.nome).filter(Boolean))], // pra carregar antes da hora
      previa: previa && musica ? { regiao: musica.regiao, t: luz.tempo, tocando } : null,
      extras: performance.now() - extrasEm < 500 ? extras : { strobeHeld: false, audioEnergy: 0, bassEnergy: 0 }
    })}\n\n`;
    for (const [res, req] of ouvintes) {
      if (!autorizado(req)) { res.end(); ouvintes.delete(res); }
      else if (!res.destroyed && res.writableLength < 1024 * 1024) res.write(msg);
    }
  }
  return {
    estado, alterar, atualizar, gravar,
    apagado: () => apagado,
    /** O show foi trocado no disco (importar): começa de novo a partir dele. */
    recarregar() {
      clearTimeout(salvarTimer);
      ler();
      repouso = config;
      telao = null;
      antesDaPrevia = null;
      ultimoMomento = ultimaRegiao = ultimaCena = undefined;
      versao++;
      recarga++;
    },
    telas: () => [...ouvintes.values()].filter(req => /[?&]telao=1/.test(req.url)).length, // janelas do telão abertas
    conectar(req, res) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      ouvintes.set(res, req);
      req.on('close', () => ouvintes.delete(res));
    },
    parar() { gravar(); for (const res of ouvintes.keys()) res.end(); }
  };
}
