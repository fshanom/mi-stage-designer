// O motor de luz: roda no servidor (não no navegador), 40 vezes por segundo,
// pra luz não engasgar se a aba do Chrome ficar em segundo plano.
//
// A cada quadro: descobre o tempo musical (Reaper tocando ou relógio interno),
// escolhe a cena (automático pelas cues ou manual), faz o fade, aplica
// master/blackout/flash/strobo e manda o universo DMX pra interface.
import crypto from 'node:crypto';
import {
  hexParaLuz, luzParaDmx, luzParaHex, luzVazia, prepararFixtures, renderizarCena
} from '../public/comum.js';
import { limparCamada } from './dados.mjs';
import { normalizarNome } from './repertorio.mjs';

const QUADRO_MS = 25;

const limitar = (v, min, max) => Math.max(min, Math.min(max, v));
const agora = () => performance.now() / 1000;

/** Índice da última cue que já passou (-1 = antes da primeira). As cues vêm ordenadas. */
function cueEm(musica, t) {
  let idx = -1;
  for (let i = 0; i < musica.cues.length; i++) {
    if (musica.cues[i].tempo <= t + 1e-6) idx = i;
    else break;
  }
  return idx;
}

function copiarLuz(luz) {
  const c = {};
  for (const id in luz) c[id] = Float32Array.from(luz[id]);
  return c;
}

export function criarMotor({ dados, reaper, dmx }) {
  let fixtures = [];
  let cenasPorId = new Map();

  const vivo = {
    modo: 'auto',        // auto: as cues da música no Reaper escolhem · manual: quem escolhe é você
    cenaManual: null,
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
  const relogio = { bpm: 120, beat0: 0, t0: agora() };
  const toques = [];

  let cenaNoAr = null;
  let fade = null; // { foto, inicio, dur }
  let ultimaLuz = {};
  let tm = { fonte: 'interno', musica: null, regiao: null, tMus: null, tocando: false, bpm: 120, beat: 0 };
  const universo = new Uint8Array(512);

  const beatInterno = t => relogio.beat0 + (t - relogio.t0) * relogio.bpm / 60;
  function mudarBpm(bpm, t) {
    relogio.beat0 = beatInterno(t);
    relogio.t0 = t;
    relogio.bpm = limitar(bpm, 30, 300);
  }

  function recarregar() {
    fixtures = prepararFixtures(dados.patch.fixtures, dados.patch.perfis);
    cenasPorId = new Map(dados.cenas.map(c => [c.id, c]));
    reaper.configurar(dados.ajustes.reaper);
    dmx.configurar(dados.ajustes.dmx);
    // O patch pode ter mudado de tamanho: recomeça a luz guardada
    ultimaLuz = luzVazia(fixtures);
    fade = null;
    if (vivo.cenaManual && !cenasPorId.has(vivo.cenaManual)) vivo.cenaManual = null;
    vivo.ajustes = vivo.ajustes.filter(c => alvoValido(c.alvo));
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
    if (musica && r.tocando) {
      const beat = (tMus - musica.offset) * musica.bpm / 60;
      // O relógio interno acompanha, pra continuar no tempo quando o Reaper parar
      relogio.bpm = musica.bpm;
      relogio.beat0 = beat;
      relogio.t0 = t;
      return { fonte: 'reaper', musica, regiao, tMus, tocando: true, bpm: musica.bpm, beat };
    }
    return { fonte: 'interno', musica, regiao, tMus, tocando: false, bpm: relogio.bpm, beat: beatInterno(t) };
  }

  function cenaDesejada() {
    if (vivo.modo === 'manual') return vivo.cenaManual;
    const espera = cenasPorId.has(dados.ajustes.cenaEspera) ? dados.ajustes.cenaEspera : null;
    // Pausado (só a MI Show sabe a diferença): a cena fica; parado: vai pra de espera
    if ((tm.tocando || reaper.estado.pausado) && tm.musica) {
      const idx = cueEm(tm.musica, tm.tMus);
      vivo.cueIdx = idx;
      if (idx >= 0) return tm.musica.cues[idx].cena;
    }
    return espera ?? cenaNoAr;
  }

  function tick() {
    const t = agora();
    tm = tempoMusical(t);

    const alvo = cenaDesejada();
    if (alvo !== cenaNoAr) {
      fade = { foto: copiarLuz(ultimaLuz), inicio: t, dur: cenasPorId.get(alvo)?.fade ?? 1 };
      cenaNoAr = alvo;
    }

    const luz = renderizarCena(cenasPorId.get(cenaNoAr), fixtures, tm.beat, tm.bpm);
    // Ajustes do painel ao vivo: por cima da cena, só nos refletores que eles pegam
    if (vivo.ajustes.length) renderizarCena({ camadas: vivo.ajustes }, fixtures, tm.beat, tm.bpm, luz);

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

    // Master (curva de brilho percebido) e blackout
    const m = vivo.blackout ? 0 : vivo.master * vivo.master;
    if (m < 1) for (const id in luz) for (let i = 0; i < luz[id].length; i++) luz[id][i] *= m;

    // Flash e strobo ganham de tudo (até do blackout): servem pra acento no escuro
    if (vivo.flash || vivo.strobo) {
      let aceso = true;
      if (!vivo.flash) {
        const periodo = 0.25 * 60 / tm.bpm; // 1/16
        const fase = (tm.beat / 0.25) % 1;
        aceso = fase < Math.max(0.3, 0.035 / periodo);
      }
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
  }

  function gravarCue(cenaId) {
    const musica = tm.musica;
    const batida = 60 / musica.bpm;
    // Cai na batida mais próxima: o dedo sempre chega um pouco atrasado
    const tempo = Math.max(0, musica.offset + Math.round((tm.tMus - musica.offset) / batida) * batida);
    const cues = musica.cues.filter(q => Math.abs(q.tempo - tempo) > 0.05);
    cues.push({ id: crypto.randomBytes(4).toString('hex'), tempo: Number(tempo.toFixed(3)), cena: cenaId });
    dados.salvar('musicas', { musicas: dados.musicas.map(x => (x.id === musica.id ? { ...x, cues } : x)) });
  }

  function passo(dir) {
    const musica = dados.musicas.find(x => x.id === vivo.musicaManual) || tm.musica || dados.musicas[0];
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
    relogio.t0 = t;
  }

  function acao(a) {
    const t = agora();
    switch (a?.tipo) {
      case 'cena': {
        if (!cenasPorId.has(a.id)) throw Object.assign(new Error('Cena não encontrada'), { status: 404 });
        if (vivo.gravando && tm.tocando && tm.musica) {
          gravarCue(a.id);
          return { gravou: true };
        }
        vivo.modo = 'manual';
        vivo.cenaManual = a.id;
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
        vivo.modo = 'manual';
        vivo.cenaManual = salva.id;
        vivo.ajustes = [];
        return { cena: salva.id, nome: salva.nome };
      }
      case 'auto': vivo.modo = 'auto'; break;
      case 'manual': vivo.modo = 'manual'; vivo.cenaManual = cenaNoAr; break;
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
      case 'blackout': vivo.blackout = typeof a.valor === 'boolean' ? a.valor : !vivo.blackout; break;
      case 'flash': vivo.flash = Boolean(a.valor); break;
      case 'strobo': vivo.strobo = Boolean(a.valor); break;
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
    const musicaVisivel = vivo.modo === 'manual' && vivo.musicaManual ? vivo.musicaManual : tm.musica?.id ?? vivo.musicaManual;
    return {
      versao: dados.versao,
      modo: vivo.modo,
      cena: cenaNoAr,
      emFade: Boolean(fade),
      musica: musicaVisivel ?? null,
      musicaReaper: tm.musica?.id ?? null,
      musicaProxima: dados.musicas.find(m => m.guid && m.guid === reaper.estado.proximaGuid)?.id ?? null,
      cueIdx: vivo.modo === 'auto' && tm.musica && tm.tMus !== null ? cueEm(tm.musica, tm.tMus) : vivo.cueIdx,
      tempo: tm.tMus,
      beat: tm.beat,
      bpm: tm.bpm,
      fonte: tm.fonte,
      reaper: {
        conectado: reaper.estado.conectado,
        tocando: reaper.estado.tocando,
        pausado: Boolean(reaper.estado.pausado),
        via: reaper.estado.via ?? null,
        aviso: reaper.estado.aviso ?? null,
        proxima: reaper.estado.proxima ?? null,
        erro: reaper.estado.erro,
        regiao: tm.regiao?.nome ?? null
      },
      dmx: { ...dmx.estado },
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
