// Botão Sincronizar: pede o setlist atual do MI Playback e diz se chegou.
// A sincronia já é automática; isto é pra conferir na hora ou destravar a conexão.
import { estado, api, carregar, musicaPorId, temMudancaPendente, toast } from './base.js';
import { textoMudancas } from './mapa.js';
import { icone } from './icones.js';

let rodando = false;

const LER = '<span class="lt-longo">Ler do Reaper</span>'; // em janela estreita fica só o ícone
const htmlBotao = (texto = 'Sincronizar') => `${icone('refresh-cw', 13)} ${rodando ? 'Buscando…' : texto}`;

/** Na linha do tempo: lê os markers do Reaper e conta o que mudou nessa música. */
export const htmlLerDoReaper = id =>
  `<button class="btn secundario sm" data-sincronizar="${id}" title="Busca agora os markers, os compassos e o BPM dessa região no Reaper" ${rodando ? 'disabled' : ''}>${htmlBotao(LER)}</button>`;

export const htmlSync = () => `
  <div class="row entre quebra">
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
  document.querySelectorAll('[data-sincronizar]').forEach(b => { b.disabled = rodando; b.innerHTML = htmlBotao(b.dataset.sincronizar ? LER : undefined); });
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-sincronizar]');
  if (!b || rodando) return;
  const id = b.dataset.sincronizar;
  rodando = true;
  pintar();
  try {
    // Luz recém-posta grava antes, pra leitura não passar por cima
    for (let i = 0; i < 40 && temMudancaPendente(); i++) await new Promise(r => setTimeout(r, 50));
    const antes = id && musicaPorId(id)?.mapa;
    const r = await api('POST', '/api/sincronizar', {});
    if (!temMudancaPendente()) await carregar(); // com edição por gravar, a tela se acerta sozinha depois
    if (id) {
      const texto = textoMudancas(antes, musicaPorId(id)?.mapa);
      toast(texto || 'O MI Playback não mandou as partes. Fecha e abre a janela dele no Reaper e tenta de novo.', !texto);
    } else toast(`${r.mudou ? 'Atualizado' : 'Já estava em dia'}: ${r.nome} · ${r.total} música${r.total === 1 ? '' : 's'}`);
  } catch (err) {
    toast(err.message, true);
  } finally {
    rodando = false;
    pintar();
  }
});
