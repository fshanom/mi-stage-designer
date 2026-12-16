// De onde vem o show: a MI Show (MIDI, sem polling) quando o MI Playback está no ar; senão, a
// interface web do Reaper. Quem usa (motor, visual, letras) não precisa saber qual das duas é:
// a interface é a mesma do reaper.mjs, com a posição em segundos do projeto.
import { criarMidiShow } from './midi-show.mjs';
import { criarReaper } from './reaper.mjs';

const configMidi = c => ({ ativo: c?.ativo !== false && c?.midi !== false, entrada: c?.entradaMidi });

export function juntarFontes({ midi, web, midiLigado }) {
  function estado() {
    const m = midiLigado() ? midi.estado() : null;
    if (m?.vivo) {
      return {
        via: 'midi', conectado: true, erro: null, aviso: m.aviso,
        tocando: m.tocando, pausado: m.pausado, posicao: m.posicao ?? -1, regioes: m.regioes,
        proxima: m.proxima, proximaGuid: m.proximaGuid, setlist: m.setlist
      };
    }
    const w = web.estado;
    // Sem nenhuma das duas, o que falta é a MI Show (a web é só reserva)
    return { via: w.conectado ? 'web' : null, pausado: false, proxima: null, proximaGuid: null, setlist: null, aviso: null, ...w, erro: w.conectado ? null : m?.erro || w.erro };
  }
  return {
    get estado() { return estado(); },
    comando: body => web.comando(body),
    posicaoAgora() {
      const e = estado();
      return e.via === 'midi' ? e.posicao : web.posicaoAgora();
    },
    regiaoEm(pos) {
      return estado().regioes.find(r => pos >= r.inicio && pos < r.fim) || null;
    }
  };
}

/**
 * Espera o MI Playback mandar o setlist de novo (ele repete a cada 5 s).
 * Só reconecta se nada estiver chegando: reconectar no meio do show apagaria a cena por um instante.
 */
export async function esperarSetlist({ midi, midiLigado, limite = 8000, passo = 100 }) {
  if (!midiLigado()) throw new Error('A MI Show está desligada. Liga em Ajustes → Reaper.');
  const pedido = performance.now();
  if (!midi.estado().vivo) midi.reconectar();
  while (performance.now() - pedido < limite) {
    await new Promise(r => setTimeout(r, passo));
    const e = midi.estado();
    if (e.vivo && e.setlistEm > pedido) return e.setlist;
  }
  const e = midi.estado();
  throw new Error(e.vivo || !e.erro || e.erro.startsWith('Nada chegando')
    ? 'O MI Playback não respondeu. Abre o MI Playback Manager no Reaper e tenta de novo.'
    : e.erro);
}

export function criarFonteShow(nativeDir, inicial = {}) {
  let config = inicial;
  const web = criarReaper(inicial);
  const midi = criarMidiShow(nativeDir, configMidi(inicial));
  const midiLigado = () => configMidi(config).ativo;
  return Object.defineProperties({
    buscarSetlist: () => esperarSetlist({ midi, midiLigado }),
    configurar(novo) {
      config = novo || {};
      web.configurar(config);
      midi.configurar(configMidi(config));
    },
    parar() { web.parar(); midi.parar(); }
  }, Object.getOwnPropertyDescriptors(juntarFontes({ midi, web, midiLigado })));
}
