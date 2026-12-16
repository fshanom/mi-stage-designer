// Botão Sincronizar: pede o setlist atual do MI Playback e diz se chegou.
// A sincronia já é automática; isto é pra conferir na hora ou destravar a conexão.
import { estado, api, carregar, temMudancaPendente, toast } from './base.js';
import { icone } from './icones.js';

let rodando = false;

const htmlBotao = () => `${icone('refresh-cw', 13)} ${rodando ? 'Buscando…' : 'Sincronizar'}`;

export const htmlSync = () => `
  <div class="row entre">
    <span class="dica" data-sync-estado></span>
    <button class="btn secundario sm" data-sincronizar title="Busca agora o setlist do MI Playback" ${rodando ? 'disabled' : ''}>${htmlBotao()}</button>
  </div>`;

export function marcarSync(v) {
  const texto = v.reaper.via === 'midi' ? 'Ligado ao MI Playback'
    : estado.dados?.setlist?.nome ? 'MI Playback desconectado: este é o último setlist que chegou'
    : 'MI Playback desconectado';
  document.querySelectorAll('[data-sync-estado]').forEach(el => { if (el.textContent !== texto) el.textContent = texto; });
}

function pintar() {
  document.querySelectorAll('[data-sincronizar]').forEach(b => { b.disabled = rodando; b.innerHTML = htmlBotao(); });
}

document.addEventListener('click', async e => {
  if (!e.target.closest('[data-sincronizar]') || rodando) return;
  rodando = true;
  pintar();
  try {
    const r = await api('POST', '/api/sincronizar', {});
    if (!temMudancaPendente()) await carregar(); // com edição por gravar, a tela se acerta sozinha depois
    toast(`${r.mudou ? 'Atualizado' : 'Já estava em dia'}: ${r.nome} · ${r.total} música${r.total === 1 ? '' : 's'}`);
  } catch (err) {
    toast(err.message, true);
  } finally {
    rodando = false;
    pintar();
  }
});
