import { api, toast } from './base.js';
let fonte, estado;
export function pararVisual() { fonte?.close(); fonte = null; }
export async function iniciarVisual() {
  pararVisual();
  try {
    const { presets } = await api('GET', '/visual/api/presets');
    const lista = document.querySelector('#p-visuais');
    lista.replaceChildren();
    for (const p of presets) {
      const b = document.createElement('button');
      b.className = 'chip-btn';
      b.textContent = p.name;
      b.onclick = () => enviar({ preset: p.id });
      lista.append(b);
    }
    if (!presets.length) lista.textContent = 'Salve presets na aba Visual do Mac.';
    fonte = new EventSource('/visual/api/ao-vivo');
    fonte.onmessage = e => {
      estado = JSON.parse(e.data);
      document.querySelector('#p-blackout-telao').classList.toggle('active', Boolean(estado.config.blackout));
      const letra = document.querySelector('#p-letra');
      letra.textContent = estado.prefs.ativa ? 'Letra ligada' : 'Letra desligada';
      letra.classList.toggle('active', estado.prefs.ativa !== false);
    };
  } catch (err) { toast(err.message, true); }
}
async function enviar(body) {
  try { await api('POST', '/visual/api/estado', body); }
  catch (err) { toast(err.message, true); }
}
document.querySelector('#p-blackout-telao').onclick = () => estado && enviar({ config: { blackout: !estado.config.blackout } });
document.querySelector('#p-letra').onclick = () => estado && enviar({ prefs: { ...estado.prefs, ativa: !estado.prefs.ativa } });
