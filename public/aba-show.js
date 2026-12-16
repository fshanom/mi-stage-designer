// Aba Show: o que está tocando, as cues da música e o repertório.
import { estado, acao, esc, cenaPorId, musicaPorId, emitir, repertorio } from './base.js';
import { icone } from './icones.js';
import { htmlSync } from './sincronizar.js';
import { corDaCena, formatarTempo } from './comum.js';
import { mapaDa, textoCompasso } from './mapa.js';

const painel = document.getElementById('painel-show');
let musicaMostrada = undefined;

function musicaAtual() {
  const v = estado.vivo;
  return musicaPorId(v?.musica) || estado.dados.musicas[0] || null;
}

function htmlCues(m) {
  if (!m) return '';
  if (!m.cues.length) {
    return `<div class="vazio">Essa música ainda não tem cues.<br>Grava tocando no Reaper ou monta na aba Músicas.</div>`;
  }
  const mapa = mapaDa(m);
  return m.cues.map((q, i) => {
    const c = cenaPorId(q.cena);
    return `
      <button class="item-lista" data-cue="${i}" data-cena="${esc(q.cena)}">
        <span class="bolinha" style="background:${corDaCena(c)}"></span>
        <span class="item-nome">${esc(c?.nome || 'Cena apagada')}<small>${esc(mapa.parteEm(q.qn).nome)} · ${formatarTempo(q.tempo)} · compasso ${textoCompasso(mapa, q.qn)}</small></span>
        <span class="chip-status">${i + 1}</span>
      </button>`;
  }).join('');
}

function htmlRepertorio() {
  const { nome, recebido, dentro, fora } = repertorio();
  const linha = (m, prefixo, extra) => `
          <button class="item-lista" data-musica="${esc(m.id)}">
            <span class="item-nome">${prefixo}${esc(m.nome)}<small>${[`${m.bpm} BPM`, m.cues.length ? `${m.cues.length} cue${m.cues.length === 1 ? '' : 's'}` : 'sem luz', ...extra].filter(Boolean).map(esc).join(' · ')}</small></span>
            <span class="chip-status" data-a-seguir hidden>A seguir</span>
            <span class="chip-status" data-no-reaper hidden>No Reaper</span>
          </button>`;
  if (!recebido) return fora.map((m, i) => linha(m, `${i + 1}. `, [])).join('') || '<div class="vazio">Vazio.</div>';
  return `<span class="dica">${esc(nome)}, do MI Playback</span>`
    + (dentro.map(({ m, item }, i) => linha(m, `${i + 1}. `, [item.pular ? 'pula' : '', item.fim === 'segue' ? 'emenda' : '', item.nota])).join('') || '<div class="vazio">Esse setlist ainda está vazio no MI Playback.</div>')
    + (fora.length ? `<span class="dica">Fora do setlist</span>${fora.map(m => linha(m, '', [])).join('')}` : '');
}

export function render() {
  const { musicas } = estado.dados;
  const m = musicaAtual();
  musicaMostrada = m?.id ?? null;

  painel.innerHTML = `
    ${!musicas.length ? `
      <div class="aviso"><strong>Comece pelo repertório</strong>Abre o MI Playback Manager: o setlist dele aparece aqui sozinho. Também dá pra cadastrar na aba Músicas. Cada música tem as suas cues: a cena que entra em cada momento.</div>` : ''}

    <section class="card">
      <div class="sec-head">
        <span class="rotulo">Música</span>
        <span id="show-fonte" class="chip-status"></span>
      </div>
      ${musicas.length ? `
        <select id="show-musica" class="campo">
          ${musicas.map(x => `<option value="${esc(x.id)}"${x.id === m?.id ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}
        </select>` : '<div class="dica">Nenhuma música ainda.</div>'}
      <div id="show-cues" class="stack">${htmlCues(m)}</div>
      <p class="dica">No <em>automático</em>, o Reaper escolhe a música e as cues entram sozinhas. Escolher uma música aqui ou tocar uma cue passa pro <em>manual</em>: o <em>GO</em> (Espaço) anda pelas cues.</p>
    </section>

    <section class="card">
      <div class="sec-head">
        <span class="rotulo">Gravar cues</span>
        <button id="show-gravar" class="btn secundario sm">${icone('circle-dot', 13)} Gravar</button>
      </div>
      <p class="dica">Ligado, com o Reaper tocando uma música: cada cena que você tocar (botão, tecla ou MIDI) vira uma cue naquele ponto, na batida mais próxima. Parado, a cena só toca.</p>
    </section>

    <section class="card">
      <div class="sec-head"><span class="rotulo">Repertório</span><button class="btn fantasma sm" data-editar-musicas>${icone('pencil', 13)} Editar</button></div>
      ${htmlSync()}
      <div id="show-setlist" class="stack">
        ${htmlRepertorio()}
      </div>
    </section>`;

  if (estado.vivo) aoVivo(estado.vivo);
}

painel.addEventListener('change', e => {
  if (e.target.id === 'show-musica') acao('musica', { id: e.target.value });
});

painel.addEventListener('click', e => {
  const cue = e.target.closest('[data-cue]');
  if (cue) {
    acao('cena', { id: cue.dataset.cena });
    return;
  }
  const mus = e.target.closest('[data-musica]');
  if (mus) {
    acao('musica', { id: mus.dataset.musica });
    return;
  }
  if (e.target.closest('#show-gravar')) {
    acao('gravar', { valor: !estado.vivo?.gravando });
    return;
  }
  if (e.target.closest('[data-editar-musicas]')) emitir('abrir-aba', 'musicas');
});

export function aoVivo(v) {
  const m = musicaPorId(v.musica);
  if ((m?.id ?? null) !== musicaMostrada && m) {
    musicaMostrada = m.id;
    const cues = document.getElementById('show-cues');
    if (cues) cues.innerHTML = htmlCues(m);
    const sel = document.getElementById('show-musica');
    if (sel && document.activeElement !== sel) sel.value = m.id;
  }
  painel.querySelectorAll('[data-cue]').forEach(el => el.classList.toggle('no-ar', Number(el.dataset.cue) === v.cueIdx && el.dataset.cena === v.cena));
  painel.querySelectorAll('[data-musica]').forEach(el => {
    el.classList.toggle('no-ar', el.dataset.musica === v.musica);
    el.querySelector('[data-no-reaper]').hidden = el.dataset.musica !== v.musicaReaper;
    el.querySelector('[data-a-seguir]').hidden = el.dataset.musica !== v.musicaProxima || v.musicaProxima === v.musicaReaper;
  });
  const fonte = document.getElementById('show-fonte');
  if (fonte) {
    fonte.textContent = v.modo === 'auto' ? (v.fonte === 'reaper' ? 'Reaper tocando' : 'Automático') : 'Manual';
    fonte.classList.toggle('forte', v.fonte === 'reaper');
  }
  const grava = document.getElementById('show-gravar');
  if (grava && grava.classList.contains('gravando') !== v.gravando) {
    grava.classList.toggle('gravando', v.gravando);
    grava.innerHTML = `${icone('circle-dot', 13)} ${v.gravando ? 'Gravando' : 'Gravar'}`;
  }
}
