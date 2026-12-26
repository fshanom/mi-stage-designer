// O motor de luz: roda no servidor (não no navegador), 40 vezes por segundo,
// pra luz não engasgar se a aba do Chrome ficar em segundo plano.
//
// A cada quadro: descobre o tempo musical (Reaper tocando ou relógio interno),
// escolhe a cena (automático pelas cues ou manual), faz o fade, põe os acentos
// da música (flash, blackout, strobo), aplica master/blackout/flash/strobo e manda o universo DMX pra interface.
import crypto from 'node:crypto';
import {
  hexParaLuz, luzParaDmx, luzParaHex, luzVazia, prepararFixtures, renderizarCena
} from '../public/comum.js';
import { FOLGA_SEG, mapaDa, prender } from '../public/mapa.js';
import { limparCamada } from './dados.mjs';
import { normalizarNome } from './repertorio.mjs';

const QUADRO_MS = 25;

const limitar = (v, min, max) => Math.max(min, Math.min(max, v));
const agora = () => performance.now() / 1000;

/** Índice da última cue que já passou (-1 = antes da primeira). As cues vêm ordenadas. */
function cueEm(musica, t) {
  let idx = -1;
  for (let i = 0; i < musica.cues.length; i++) {
    if (musica.cues[i].tempo <= t + FOLGA_SEG) idx = i;
    else break;
  }
  return idx;
}

/** O acento que vale agora (o que começou por último), ou null. */
function acentoEm(musica, t) {
  let achado = null;
  for (const a of musica.acentos || []) {
    if (a.tempo > t + FOLGA_SEG) break;
    if (t < a.fim) achado = a;
  }
  return achado;
}

function copiarLuz(luz) {
  const c = {};
  for (const id in luz) c[id] = Float32Array.from(luz[id]);
  return c;
}

export function criarMotor({ dados, reaper, dmx, pedaleira = null }) {
  let fixtures = [];
  let cenasPorId = new Map();

  const vivo = {
    modo: 'auto',        // auto: as cues da música no Reaper escolhem · manual: quem escolhe é você
    cenaManual: null,
    manualFixo: false,   // botão Manual: fica até apertar Automático. Só tocar uma cena ou GO: vale até o próximo play
    naMao: null,         // automático: { cena, musica, idx } tocada por cima, até a próxima troca programada
    musicaManual: null,  // música escolhida pro GO no manual
    cueIdx: -1,
    blackout: false,
    flash: false,
    strobo: false,
    master: 1,
    gravando: false,     // gravar cues: tocar uma cena com o Reaper tocando cria uma cue ali
    identificar: null,   // { id, ate }: pisca um refletor pra achar no palco
    ajustes: []          // painel ao vivo: camadas por cima da cena (uma por alvo; a mais recente ganha)
  };
  // compasso0: posição em compassos no mesmo instante (só se separa de beat/4 fora do 4/4)
  const relogio = { bpm: 120, beat0: 0, compasso0: 0, t0: agora() };
  // Prévia da linha do tempo: { musica, seg, tocando, t0 }. O Reaper tocando sempre ganha dela.
  let ensaio = null;
  let movidos = 0; // quantas vezes a prévia parada foi atrás do cursor do Reaper
  let reaperTocava = false;
  const segurado = {}; // gravando: { flash: qn em que apertou }
  const mapas = new WeakMap(); // música → mapa (as músicas são trocadas inteiras a cada gravação)
  const toques = [];

  let cenaNoAr = null;
  let cenaAntes = null; // { cena }: o que estava no ar quando a prévia começou
  let fade = null; // { foto, inicio, dur }
  let ultimaLuz = {};
  let acento = null;
  let tm = { fonte: 'interno', musica: null, regiao: null, tMus: null, qn: null, mapa: null, tocando: false, bpm: 120, beat: 0, compassos: 0 };
  const universo = new Uint8Array(512);

  const beatInterno = t => relogio.beat0 + (t - relogio.t0) * relogio.bpm / 60;
  const compassosInterno = t => relogio.compasso0 + (t - relogio.t0) * relogio.bpm / 240;
  function mapaEm(musica, regiao) {
    let m = mapas.get(musica);
    if (!m) mapas.set(musica, m = mapaDa(musica, regiao ? regiao.fim - regiao.inicio : null));
    return m;
  }
  function mudarBpm(bpm, t) {
    relogio.compasso0 = compassosInterno(t);
    relogio.beat0 = beatInterno(t);
    relogio.t0 = t;
    relogio.bpm = limitar(bpm, 30, 300);
  }

  function recarregar() {
    fixtures = prepararFixtures(dados.patch.fixtures, dados.patch.perfis);
    cenasPorId = new Map(dados.cenas.map(c => [c.id, c]));
    reaper.configurar(dados.ajustes.reaper);
    dmx.configurar(dados.ajustes.dmx);
    pedaleira?.configurar(dados.ajustes.pedaleira);
    // O patch pode ter mudado de tamanho: recomeça a luz guardada
    ultimaLuz = luzVazia(fixtures);
    fade = null;
    if (vivo.cenaManual && !cenasPorId.has(vivo.cenaManual)) vivo.cenaManual = null;
    vivo.ajustes = vivo.ajustes.filter(c => alvoValido(c.alvo));
    if (ensaio && !dados.musicas.some(m => m.id === ensaio.musica)) ensaio = null;
  }

  function alvoValido(alvo) {
    if (alvo === 'todos') return true;
    if (typeof alvo !== 'string') return false;
    if (alvo.startsWith('fx:')) return dados.patch.fixtures.some(f => `fx:${f.id}` === alvo);
    return dados.patch.grupos.some(g => g.id === alvo);
  }

  function musicaDaRegiao(regiao) {
    if (!regiao) return null;
    const n = normalizarNome(regiao.nome);
    return (regiao.guid && dados.musicas.find(m => m.guid === regiao.guid))
      || dados.musicas.find(m => normalizarNome(m.regiao) === n)
      || dados.musicas.find(m => normalizarNome(m.nome) === n)
      || null;
  }

  /** Prévia parada: mexeram no cursor do Reaper, ela vai junto (noutra música, sai do ar). */
  function seguirCursor(r, musica, tMus, t) {
    const pos = r.conectado ? reaper.posicaoAgora() : -1;
    if (!(pos >= 0)) return;
    if (ensaio.visto === undefined || ensaio.tocando) { ensaio.visto = pos; return; }
    // Logo depois de um clique aqui, o que chega é o eco dele (ou do clique anterior): espera assentar
    if (Math.abs(pos - ensaio.visto) < 0.02 || t - ensaio.em < 0.7) return;
    ensaio.visto = pos;
    if (!musica) return;
    if (musica.id !== ensaio.musica) { ensaio = null; return; }
    ensaio.seg = tMus;
    movidos++;
    const mapa = mapaEm(musica);
    mudarBpm(mapa.bpmEm(mapa.qnDe(tMus)), t);
  }

  function tempoMusical(t) {
    const r = reaper.estado;
    let regiao = null;
    let musica = null;
    let tMus = null;
    if (r.conectado) {
      const pos = reaper.posicaoAgora();
      regiao = reaper.regiaoEm(pos);
      musica = musicaDaRegiao(regiao);
      if (musica) tMus = pos - regiao.inicio;
    }
    let tocando = Boolean(musica && r.tocando);
    let fonte = tocando ? 'reaper' : 'interno';
    if (r.conectado && r.tocando) ensaio = null; // o show de verdade ganha da prévia
    if (ensaio) seguirCursor(r, musica, tMus, t);
    if (ensaio) {
      fonte = 'ensaio';
      regiao = null;
      musica = dados.musicas.find(m => m.id === ensaio.musica);
      const dur = mapaEm(musica).dur;
      if (ensaio.tocando) {
        ensaio.seg = Math.min(dur, ensaio.seg + Math.max(0, t - ensaio.t0));
        if (ensaio.seg >= dur) ensaio.tocando = false;
      }
      ensaio.t0 = t;
      tMus = ensaio.seg;
      tocando = ensaio.tocando;
    }
    const mapa = musica ? mapaEm(musica, regiao) : null;
    const qn = mapa ? mapa.qnDe(tMus) : null;
    if (tocando) {
      const bpm = mapa.bpmEm(qn);
      const compassos = mapa.emCompassos(qn);
      // O relógio interno acompanha, pra continuar no tempo quando o Reaper parar
      Object.assign(relogio, { bpm, beat0: qn, compasso0: compassos, t0: t });
      return { fonte, musica, regiao, tMus, qn, mapa, tocando, bpm, beat: qn, compassos };
    }
    return { fonte, musica, regiao, tMus, qn, mapa, tocando, bpm: relogio.bpm, beat: beatInterno(t), compassos: compassosInterno(t) };
  }

  function cenaDesejada() {
    if (vivo.modo === 'manual' && !ensaio) return vivo.cenaManual;
    const espera = cenasPorId.has(dados.ajustes.cenaEspera) ? dados.ajustes.cenaEspera : null;
    // Parou ou pausou: a luz para junto (na pausa dá pra escolher que fique; só a MI Show sabe a diferença)
    if ((tm.tocando || ensaio || (reaper.estado.pausado && dados.ajustes.pausaMantem)) && tm.musica) {
      const idx = cueEm(tm.musica, tm.tMus);
      vivo.cueIdx = idx;
      if (vivo.naMao && vivo.naMao.musica === tm.musica.id && vivo.naMao.idx === idx) return vivo.naMao.cena;
      vivo.naMao = null;
      return idx >= 0 ? tm.musica.cues[idx].cena : null; // nada programado aqui: nenhuma cena
    }
    if (espera) return espera;
    // Sem cena de espera, apaga. Se a conexão com o Reaper cair, fica a que estava: não deixa o palco no escuro no meio da música
    return reaper.estado.conectado ? null : cenaNoAr;
  }

  function stroboAceso() {
    const periodo = 0.25 * 60 / tm.bpm; // 1/16
    const fase = (((tm.beat / 0.25) % 1) + 1) % 1;
    return fase < Math.max(0.3, 0.035 / periodo);
  }

  function tick() {
    const t = agora();
    tm = tempoMusical(t);
    // Deu play no Reaper: as luzes programadas voltam a mandar
    const r = reaper.estado;
    const reaperToca = Boolean(r.conectado && r.tocando);
    if (reaperToca && !reaperTocava && vivo.modo === 'manual' && !vivo.manualFixo) vivo.modo = 'auto';
    if (reaperToca && !reaperTocava) vivo.naMao = null;
    reaperTocava = reaperToca;

    if (ensaio) cenaAntes ||= { cena: cenaNoAr };
    let alvo = cenaDesejada();
    if (!ensaio && cenaAntes) {
      // Saiu da prévia com tudo parado: volta a luz que estava, como o telão
      if (alvo === cenaNoAr && !tm.tocando && vivo.modo === 'auto') alvo = cenaAntes.cena;
      cenaAntes = null;
    }
    if (alvo !== cenaNoAr) {
      fade = { foto: copiarLuz(ultimaLuz), inicio: t, dur: cenasPorId.get(alvo)?.fade ?? 1 };
      cenaNoAr = alvo;
    }

    const luz = renderizarCena(cenasPorId.get(cenaNoAr), fixtures, tm.beat, tm.bpm, undefined, tm.compassos);
    // Ajustes do painel ao vivo: por cima da cena, só nos refletores que eles pegam
    if (vivo.ajustes.length) renderizarCena({ camadas: vivo.ajustes }, fixtures, tm.beat, tm.bpm, luz, tm.compassos);

    if (fade) {
      const k = fade.dur > 0 ? (t - fade.inicio) / fade.dur : 1;
      if (k >= 1) fade = null;
      else {
        const e = k * k * (3 - 2 * k); // suave nas pontas
        for (const id in luz) {
          const de = fade.foto[id];
          if (!de || de.length !== luz[id].length) continue;
          const para = luz[id];
          for (let i = 0; i < para.length; i++) para[i] = de[i] + (para[i] - de[i]) * e;
        }
      }
    }

    // Acentos programados: por cima da cena, mas o master e o blackout da mão ganham deles
    acento = tm.tocando && (vivo.modo === 'auto' || ensaio) ? acentoEm(tm.musica, tm.tMus) : null;
    if (acento) {
      // O acento tem a cor ou a cena dele; sem nada (ou com a cena apagada), a cor do flash dos Ajustes
      const cenaDoAcento = acento.tipo !== 'blackout' && acento.cena ? cenasPorId.get(acento.cena) : null;
      const luzAcento = cenaDoAcento ? renderizarCena(cenaDoAcento, fixtures, tm.beat, tm.bpm, undefined, tm.compassos) : null;
      const [r, g, b] = hexParaLuz(acento.cor || dados.ajustes.corFlash);
      const p = Math.max(0, tm.tMus - acento.tempo) / Math.max(0.001, acento.fim - acento.tempo);
      // flash: clarão que se desfaz na cena · strobo: 1/16 · blackout: nada
      const k = acento.tipo === 'flash' ? (1 - p) * (1 - p) : acento.tipo === 'strobo' && stroboAceso() ? 1 : 0;
      const cena = acento.tipo === 'flash' ? 1 - k : 0;
      for (const id in luz) {
        const arr = luz[id];
        const fonte = luzAcento ? luzAcento[id] : null;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i] = arr[i] * cena + (luzAcento ? fonte?.[i] || 0 : r) * k;
          arr[i + 1] = arr[i + 1] * cena + (luzAcento ? fonte?.[i + 1] || 0 : g) * k;
          arr[i + 2] = arr[i + 2] * cena + (luzAcento ? fonte?.[i + 2] || 0 : b) * k;
        }
      }
    }

    // Master (curva de brilho percebido) e blackout
    const m = vivo.blackout ? 0 : vivo.master * vivo.master;
    if (m < 1) for (const id in luz) for (let i = 0; i < luz[id].length; i++) luz[id][i] *= m;

    // Flash e strobo ganham de tudo (até do blackout): servem pra acento no escuro
    if (vivo.flash || vivo.strobo) {
      const aceso = vivo.flash || stroboAceso();
      const [r, g, b] = aceso ? hexParaLuz(dados.ajustes.corFlash) : [0, 0, 0];
      for (const id in luz) for (let i = 0; i < luz[id].length; i += 3) { luz[id][i] = r; luz[id][i + 1] = g; luz[id][i + 2] = b; }
    }

    if (vivo.identificar) {
      if (t > vivo.identificar.ate) vivo.identificar = null;
      else {
        const arr = luz[vivo.identificar.id];
        const v = Math.floor(t * 6) % 2 ? 1 : 0;
        if (arr) arr.fill(v);
      }
    }

    ultimaLuz = luz;
    luzParaDmx(fixtures, luz, universo);
    dmx.enviar(universo);
    pedaleira?.quadro(paraPedaleira(t));
  }

  /** Onde o show está, para a pedaleira: ela segue a música mesmo com a luz no manual. */
  function paraPedaleira(t) {
    const r = reaper.estado;
    const seguinte = tm.tocando && !ensaio && r.segue ? dados.musicas.find(m => m.guid && m.guid === r.proximaGuid) : null;
    const dur = tm.regiao ? tm.regiao.fim - tm.regiao.inicio : tm.mapa?.dur;
    return {
      t, tocando: tm.tocando, pausado: Boolean(r.pausado), previa: Boolean(ensaio), musica: tm.musica, mapa: tm.mapa, seg: tm.tMus, dur,
      segue: seguinte ? { musica: seguinte, mapa: mapaEm(seguinte), dur: mapaEm(seguinte).dur } : null
    };
  }

  function gravarCue(cenaId) {
    const { musica, mapa } = tm;
    // Cai na batida mais próxima: o dedo sempre chega um pouco atrasado
    const qn = mapa.encaixar(tm.qn);
    const cues = musica.cues.filter(q => Math.abs(q.qn - qn) > 0.05);
    cues.push({ id: crypto.randomBytes(4).toString('hex'), qn, preso: prender(mapa, qn), cena: cenaId });
    gravarNaMusica(musica, { cues });
  }
  function gravarNaMusica(musica, mudanca) {
    dados.salvar('musicas', { musicas: dados.musicas.map(x => (x.id === musica.id ? { ...x, ...mudanca } : x)) });
  }

  /** Gravando: segurar flash ou strobo (ou ligar e desligar o blackout) vira um acento. */
  function gravarAcento(tipo, ligado) {
    if (!vivo.gravando || !tm.tocando || !tm.musica) { delete segurado[tipo]; return; }
    const { musica, mapa } = tm;
    if (ligado) { segurado[tipo] = { musica: musica.id, qn: tm.qn }; return; }
    const s = segurado[tipo];
    delete segurado[tipo];
    if (!s || s.musica !== musica.id || tm.qn < s.qn) return;
    const qn = mapa.encaixar(s.qn, 0.5);
    const dur = Math.max(0.5, mapa.encaixar(tm.qn, 0.5) - qn);
    const acentos = musica.acentos.filter(a => a.tipo !== tipo || Math.abs(a.qn - qn) > 0.05);
    acentos.push({ id: crypto.randomBytes(4).toString('hex'), tipo, qn, dur, preso: prender(mapa, qn) });
    gravarNaMusica(musica, { acentos });
  }

  /** Gravando: o visual escolhido entra na batida mais próxima. */
  function gravarTelao(visual) {
    if (!vivo.gravando || !tm.tocando || !tm.musica) return { gravou: false };
    const { musica, mapa } = tm;
    const qn = mapa.encaixar(tm.qn);
    const telao = (musica.telao || []).filter(v => Math.abs(v.qn - qn) > 0.05);
    telao.push({ ...visual, id: crypto.randomBytes(4).toString('hex'), qn, preso: prender(mapa, qn) });
    gravarNaMusica(musica, { telao });
    return { gravou: true };
  }

  /** Tocando no automático, a cena da mão fica só até a próxima troca. Parado ou no manual, fica de vez. */
  const porCima = () => Boolean(tm.tocando && tm.musica && (ensaio || vivo.modo === 'auto'));
  function tocarCena(id) {
    if (porCima()) { vivo.naMao = { cena: id, musica: tm.musica.id, idx: cueEm(tm.musica, tm.tMus) }; return; }
    ensaio = null;
    vivo.modo = 'manual';
    vivo.cenaManual = id;
  }

  function passo(dir) {
    if (porCima()) {
      // GO no automático: adianta a próxima (ou volta a anterior); a música alcança e segue sozinha
      const { cues, id } = tm.musica;
      const idx = cueEm(tm.musica, tm.tMus);
      const de = vivo.naMao?.musica === id && vivo.naMao.idx === idx && vivo.naMao.cue !== undefined ? vivo.naMao.cue : idx;
      const cue = limitar(de + dir, 0, cues.length - 1);
      if (cues.length) vivo.naMao = { cena: cues[cue].cena, musica: id, idx, cue };
      return;
    }
    const musica = (tm.tocando && tm.musica) || dados.musicas.find(x => x.id === vivo.musicaManual) || tm.musica || dados.musicas[0];
    if (!musica?.cues.length) return;
    if (vivo.modo === 'auto' || vivo.musicaManual !== musica.id) {
      vivo.cueIdx = tm.musica?.id === musica.id && tm.tMus !== null ? cueEm(musica, tm.tMus) : -1;
      vivo.musicaManual = musica.id;
    }
    vivo.modo = 'manual';
    vivo.cueIdx = limitar(vivo.cueIdx + dir, 0, musica.cues.length - 1);
    vivo.cenaManual = musica.cues[vivo.cueIdx].cena;
  }

  function tap(t) {
    if (toques.length && t - toques[toques.length - 1] > 2) toques.length = 0;
    toques.push(t);
    if (toques.length > 6) toques.shift();
    const b = beatInterno(t);
    if (toques.length >= 2) {
      const intervalo = (toques[toques.length - 1] - toques[0]) / (toques.length - 1);
      relogio.bpm = limitar(Math.round(600 / intervalo) / 10, 30, 300);
    }
    relogio.beat0 = Math.round(b); // a batida cai no toque
    relogio.compasso0 = relogio.beat0 / 4;
    relogio.t0 = t;
  }

  function acao(a) {
    const t = agora();
    if (['auto', 'manual', 'musica'].includes(a?.tipo) || (['go', 'voltar'].includes(a?.tipo) && !ensaio?.tocando)) ensaio = null; // comando de show sai da prévia
    switch (a?.tipo) {
      case 'cena': {
        if (!cenasPorId.has(a.id)) throw Object.assign(new Error('Cena não encontrada'), { status: 404 });
        if (vivo.gravando && tm.tocando && tm.musica) {
          gravarCue(a.id);
          return { gravou: true };
        }
        tocarCena(a.id);
        vivo.ajustes = []; // tocar uma cena solta os ajustes do painel
        break;
      }
      case 'ajuste': {
        // Painel ao vivo: põe (ou troca) a camada de um alvo por cima da cena
        if (!alvoValido(a.alvo)) throw Object.assign(new Error('Onde? (grupo ou refletor não existe)'), { status: 400 });
        const camada = limparCamada({ ...(a.camada || {}), alvo: a.alvo });
        vivo.ajustes = [...vivo.ajustes.filter(c => c.alvo !== a.alvo), camada].slice(-32);
        break;
      }
      case 'soltar':
        vivo.ajustes = a.alvo ? vivo.ajustes.filter(c => c.alvo !== a.alvo) : [];
        break;
      case 'salvar-ajustes': {
        // Vira uma cena nova: a cena no ar + os ajustes por cima (a luz não muda)
        if (!vivo.ajustes.length) throw Object.assign(new Error('Nenhum ajuste pra salvar'), { status: 400 });
        const base = cenasPorId.get(cenaNoAr);
        const nova = {
          id: crypto.randomBytes(5).toString('hex'),
          nome: String(a.nome || '').trim().slice(0, 40) || `Ao vivo ${dados.cenas.length + 1}`,
          fade: base?.fade ?? 1,
          camadas: [...(base?.camadas || []), ...vivo.ajustes].slice(-24)
        };
        dados.salvar('cenas', { cenas: [...dados.cenas, nova] });
        const salva = dados.cenas.find(c => c.id === nova.id);
        cenasPorId.set(salva.id, salva);
        cenaNoAr = salva.id; // sem fade: é a mesma luz
        tocarCena(salva.id);
        vivo.ajustes = [];
        return { cena: salva.id, nome: salva.nome };
      }
      case 'ensaio': {
        // Linha do tempo: põe o cursor (qn), toca ou para a prévia; sem música, sai dela
        if (!a.musica) { ensaio = null; break; }
        const musica = dados.musicas.find(x => x.id === a.musica);
        if (!musica) throw Object.assign(new Error('Música não encontrada'), { status: 404 });
        if (reaper.estado.conectado && reaper.estado.tocando) throw Object.assign(new Error('O Reaper está tocando: a luz segue ele.'), { status: 409 });
        const mapa = mapaEm(musica);
        if (!ensaio || ensaio.musica !== musica.id) ensaio = { musica: musica.id, seg: 0, tocando: false, t0: t };
        if (Number.isFinite(a.qn)) ensaio.seg = limitar(mapa.segDe(a.qn), 0, mapa.dur);
        if (typeof a.tocando === 'boolean') ensaio.tocando = a.tocando;
        ensaio.t0 = t;
        ensaio.em = t;
        mudarBpm(mapa.bpmEm(mapa.qnDe(ensaio.seg)), t); // parado, os efeitos já andam no BPM dali
        break;
      }
      case 'gravar-telao': return gravarTelao(a.visual || {});
      case 'auto': vivo.modo = 'auto'; vivo.manualFixo = false; vivo.naMao = null; break;
      case 'manual':
        if (vivo.modo !== 'manual') vivo.cenaManual = cenaNoAr; // segura o que está no ar
        vivo.modo = 'manual';
        vivo.naMao = null;
        vivo.manualFixo = true;
        break;
      case 'soltar-mao': vivo.naMao = null; break;
      case 'go': passo(+1); break;
      case 'voltar': passo(-1); break;
      case 'musica': {
        const musica = dados.musicas.find(x => x.id === a.id);
        if (!musica) throw Object.assign(new Error('Música não encontrada'), { status: 404 });
        vivo.musicaManual = musica.id;
        vivo.cueIdx = -1;
        mudarBpm(musica.bpm, t);
        break;
      }
      case 'blackout':
        vivo.blackout = typeof a.valor === 'boolean' ? a.valor : !vivo.blackout;
        gravarAcento('blackout', vivo.blackout);
        break;
      case 'flash':
      case 'strobo':
        vivo[a.tipo] = Boolean(a.valor);
        gravarAcento(a.tipo, vivo[a.tipo]);
        break;
      case 'master': vivo.master = limitar(Number(a.valor) || 0, 0, 1); break;
      case 'tap': tap(t); break;
      case 'bpm': mudarBpm(Number(a.valor) || 120, t); break;
      case 'gravar': vivo.gravando = Boolean(a.valor); break;
      case 'identificar': vivo.identificar = a.id ? { id: a.id, ate: t + 3 } : null; break;
      default: throw Object.assign(new Error('Ação desconhecida'), { status: 400 });
    }
    return {};
  }

  function publico() {
    const luz = {};
    for (const f of fixtures) {
      const arr = ultimaLuz[f.id];
      if (!arr) continue;
      const cores = [];
      for (let k = 0; k < f.celulas; k++) cores.push(luzParaHex(arr[k * 3], arr[k * 3 + 1], arr[k * 3 + 2]));
      luz[f.id] = cores;
    }
    const musicaVisivel = vivo.modo === 'manual' && vivo.musicaManual && !ensaio ? vivo.musicaManual : tm.musica?.id ?? vivo.musicaManual;
    return {
      versao: dados.versao,
      modo: vivo.modo,
      cena: cenaNoAr,
      emFade: Boolean(fade),
      naMao: Boolean(vivo.naMao),
      musica: musicaVisivel ?? null,
      musicaReaper: ensaio ? null : tm.musica?.id ?? null,
      musicaProxima: dados.musicas.find(m => m.guid && m.guid === reaper.estado.proximaGuid)?.id ?? null,
      cueIdx: (vivo.modo === 'auto' || ensaio) && tm.musica && tm.tMus !== null ? cueEm(tm.musica, tm.tMus) : vivo.cueIdx,
      tempo: tm.tMus,
      qn: tm.qn,
      compasso: tm.mapa ? tm.mapa.compassoEm(tm.qn) : null, // { n, tempo, num, den }
      parte: tm.mapa?.parteEm(tm.qn)?.nome ?? null,
      ensaio: ensaio ? { musica: ensaio.musica, tocando: ensaio.tocando, movidos } : null,
      acento: acento?.tipo ?? null,
      beat: tm.beat,
      bpm: tm.bpm,
      fonte: tm.fonte,
      reaper: {
        conectado: reaper.estado.conectado,
        tocando: reaper.estado.tocando,
        pausado: Boolean(reaper.estado.pausado),
        // Show parado de propósito (a pausa conta, se não for pra manter): a luz e o telão apagam
        parado: Boolean(reaper.estado.conectado && !reaper.estado.tocando && !(reaper.estado.pausado && dados.ajustes.pausaMantem)),
        via: reaper.estado.via ?? null,
        aviso: reaper.estado.aviso ?? null,
        proxima: reaper.estado.proxima ?? null,
        erro: reaper.estado.erro,
        semControle: reaper.semControle?.() ?? null,
        regiao: tm.regiao?.nome ?? null
      },
      dmx: { ...dmx.estado },
      pedaleira: pedaleira?.publico({ musica: tm.musica, seg: tm.tMus }) ?? null,
      blackout: vivo.blackout,
      flash: vivo.flash,
      strobo: vivo.strobo,
      master: vivo.master,
      gravando: vivo.gravando,
      ajustes: vivo.ajustes,
      luz,
      canais: Buffer.from(universo).toString('base64')
    };
  }

  recarregar();
  const loop = setInterval(tick, QUADRO_MS);

  return {
    recarregar,
    acao,
    publico,
    regioes: () => reaper.estado.regioes,
    parar() { clearInterval(loop); }
  };
}
