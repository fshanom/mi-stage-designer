// Os comandos do show pro Reaper, pela fila do MI Playback (tela de show e linha do tempo).
import { estado, api, repertorio, toast } from './base.js';

const nesteMac = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
/** Por que não dá pra mandar no Reaper agora (null = dá). */
export const semControle = () => (nesteMac ? (estado.vivo ? estado.vivo.reaper.semControle : 'Sem conexão') : 'Os controles do show são só no Mac.');
export const podeControlar = () => !semControle();
/** O item da música no setlist do MI Playback (é por ele que os comandos acham a música). */
export const uidDa = id => repertorio().dentro.find(x => x.m.id === id && x.item.uid)?.item.uid || null;

// Um de cada vez. Um cursor (ir) que ainda não saiu dá lugar ao comando novo: só o último ponto interessa
const fila = [];
let mandando = false;
export async function comandoShow(cmd) {
  if (fila.at(-1)?.startsWith('ir-')) fila.pop();
  fila.push(cmd);
  if (mandando) return;
  mandando = true;
  while (fila.length) {
    try { await api('POST', '/api/reaper/show', { cmd: fila.shift() }); } catch (err) { toast(err.message, true); }
  }
  mandando = false;
}
