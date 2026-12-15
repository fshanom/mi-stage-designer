// Controlador MIDI (pedaleira, APC, Launchpad…) pelo Web MIDI do Chrome.
// Cada nota ou CC pode disparar uma ação; o mapa fica nos Ajustes.
import { estado, emitir, acao, toast, cenaPorId } from './base.js';

export const midiEstado = { disponivel: false, entradas: [], erro: null, atividade: false };

let aprendendo = null;
const ccLigado = new Map(); // CC usado como botão: só dispara na virada (solto → apertado)
let atividadeTimer = null;
let masterPendente = null;

export async function iniciarMidi() {
  if (!navigator.requestMIDIAccess) {
    midiEstado.erro = 'Esse navegador não tem Web MIDI. Usa o Chrome.';
    emitir('midi');
    return;
  }
  try {
    const acesso = await navigator.requestMIDIAccess();
    midiEstado.disponivel = true;
    const ligar = () => {
      const entradas = [...acesso.inputs.values()];
      entradas.forEach(i => { i.onmidimessage = aoMidi; });
      midiEstado.entradas = entradas.map(i => i.name);
      emitir('midi');
    };
    acesso.onstatechange = ligar;
    ligar();
  } catch {
    midiEstado.erro = 'O Chrome não liberou o MIDI. Clica no cadeado da barra de endereço e permite.';
    emitir('midi');
  }
}

/** Espera a próxima nota/CC do controlador (pra ligar a uma ação). */
export function aprender() {
  return new Promise(resolve => { aprendendo = resolve; });
}
export function cancelarAprender() {
  aprendendo?.(null);
  aprendendo = null;
}

export function descreverMidi(m) {
  return `${m.tipo === 'cc' ? 'CC' : 'Nota'} ${m.numero} · canal ${m.canal + 1}`;
}

function piscarAtividade() {
  midiEstado.atividade = true;
  emitir('midi');
  clearTimeout(atividadeTimer);
  atividadeTimer = setTimeout(() => { midiEstado.atividade = false; emitir('midi'); }, 150);
}

function aoMidi(e) {
  const [st, numero, d2 = 0] = e.data;
  const tipoMsg = st & 0xf0;
  const canal = st & 0x0f;
  let tipo;
  let apertou;
  if (tipoMsg === 0x90 || tipoMsg === 0x80) {
    tipo = 'nota';
    apertou = tipoMsg === 0x90 && d2 > 0;
  } else if (tipoMsg === 0xb0) {
    tipo = 'cc';
    apertou = d2 >= 64;
  } else return;
  piscarAtividade();

  if (aprendendo) {
    if (tipo === 'nota' && !apertou) return; // espera o aperto, não a soltura
    const fim = aprendendo;
    aprendendo = null;
    fim({ tipo, canal, numero });
    return;
  }

  const valor = d2 / 127;
  const chave = `${canal}:${numero}`;
  let virou = apertou;
  if (tipo === 'cc') {
    const antes = ccLigado.get(chave) || false;
    ccLigado.set(chave, apertou);
    virou = apertou !== antes;
  }

  for (const m of estado.dados?.ajustes.midi || []) {
    if (m.tipo !== tipo || m.canal !== canal || m.numero !== numero) continue;
    const a = m.acao;
    if (a.tipo === 'master') {
      // Fader: manda no máximo um valor por quadro
      if (masterPendente === null) requestAnimationFrame(() => { acao('master', { valor: masterPendente }); masterPendente = null; });
      masterPendente = valor;
    } else if (a.tipo === 'flash' || a.tipo === 'strobo') {
      if (virou || tipo === 'nota') acao(a.tipo, { valor: apertou });
    } else if (apertou && virou) {
      if (a.tipo === 'cena') {
        acao('cena', { id: a.id }).then(r => { if (r?.gravou) toast(`Cue gravada: ${cenaPorId(a.id)?.nome || ''}`); });
      } else {
        acao(a.tipo);
      }
    }
  }
}
