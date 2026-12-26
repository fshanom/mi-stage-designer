// De onde vem o show: a MI Show (MIDI, sem polling) quando o MI Playback está no ar; senão, a
// interface web do Reaper. Quem usa (motor, visual, letras) não precisa saber qual das duas é:
// a interface é a mesma do reaper.mjs, com a posição em segundos do projeto.
import { criarMidiShow } from './midi-show.mjs';
import { criarReaper } from './reaper.mjs';

const configMidi = c => ({ ativo: c?.ativo !== false && c?.midi !== false, entrada: c?.entradaMidi });

// Os botões da tela de show entram na fila de comandos do MI Playback (a dos pedais): ele cuida do setlist e das emendas
const COMANDO = /^(go|pausar|parar|comeco|anterior|proxima|selecionar-[a-z0-9]{1,40}|(ir|tocar)-[a-z0-9]{1,40}-\d{1,8})$/i;

export function juntarFontes({ midi, web, midiLigado }) {
  function estado() {
    const m = midiLigado() ? midi.estado() : null;
    if (m?.vivo) {
      return {
        via: 'midi', conectado: true, erro: null, aviso: m.aviso,
        tocando: m.tocando, pausado: m.pausado, posicao: m.posicao ?? -1, regioes: m.regioes,
        proxima: m.proxima, proximaGuid: m.proximaGuid, segue: Boolean(m.segue), setlist: m.setlist
      };
    }
    const w = web.estado;
    // Sem nenhuma das duas, o que falta é a MI Show (a web é só reserva)
    return { via: w.conectado ? 'web' : null, pausado: false, proxima: null, proximaGuid: null, segue: false, setlist: null, aviso: null, ...w, erro: w.conectado ? null : m?.erro || w.erro };
  }
  /** Por que os botões do show não funcionam agora (null = funcionam). */
  function semControle() {
    const m = midiLigado() ? midi.estado() : null;
    if (!m?.playback) return 'Abre o MI Playback Manager no Reaper.';
    if (!(m.comandos >= 2)) return 'Fecha e abre de novo a janela do MI Playback Manager: a que está aberta é antiga.';
    if (web.estado.recusou) return web.estado.erro;
    if (!web.estado.conectado) return 'Liga a interface web do Reaper: Preferences → Control/OSC/web → Add → Web browser interface, porta 8080.';
    return null;
  }
  return {
    get estado() { return estado(); },
    semControle,
    comando: body => web.comando(body),
    temAcesso: () => Boolean(web.temAcesso?.()),
    trocarAcesso: novo => web.trocarAcesso(novo),
    async comandoShow(cmd) {
      if (!COMANDO.test(String(cmd))) throw Object.assign(new Error('Comando desconhecido'), { status: 400 });
      const motivo = semControle(); // sem a janela aberta o comando ficaria guardado e sairia na hora errada
      if (motivo) throw Object.assign(new Error(motivo), { status: 409 });
      try { await web.comandoPlayback(cmd); }
      catch { throw Object.assign(new Error('O Reaper não respondeu ao comando.'), { status: 503 }); }
    },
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

export function criarFonteShow(nativeDir, inicial = {}, acesso = null) {
  let config = inicial;
  const web = criarReaper(inicial, acesso);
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
