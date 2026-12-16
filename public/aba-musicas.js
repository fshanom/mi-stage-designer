// Aba Músicas: o repertório (ordem do show), a região do Reaper de cada uma e as cues.
import { estado, salvar, acao, api, esc, novoId, musicaPorId, cenaPorId, toast, repertorio, noSetlist } from './base.js';
import { icone } from './icones.js';
import { htmlSync } from './sincronizar.js';
import { corDaCena, formatarTempo, formatarCompasso } from './comum.js';

const painel = document.getElementById('painel-musicas');
let editando = null;
let regioes = [];

const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

async function buscarRegioes() {
  try {
    regioes = (await api('GET', '/api/reaper/regioes')).regioes || [];
  } catch {
    regioes = [];
  }
  return regioes;
}

const regiaoDa = m => (m.guid && regioes.find(r => r.guid === m.guid)) || regioes.find(r => norm(r.nome) === norm(m.regiao)) || null;

// ---------- Lista ----------
const textoCues = m => `${m.cues.length} cue${m.cues.length === 1 ? '' : 's'}`;

function htmlDoSetlist({ item, m }, i) {
  const detalhes = [`${m.bpm} BPM`, item.dur ? formatarTempo(item.dur) : '', m.cues.length ? textoCues(m) : '', item.pular ? 'pula' : '', item.fim === 'segue' ? 'emenda' : '', item.nota].filter(Boolean);
  return `
        <div class="item-lista clicavel" data-editar="${esc(m.id)}"${item.pular ? ' style="opacity:.55"' : ''}>
          <span class="item-nome">${i + 1}. ${esc(m.nome)}<small>${esc(detalhes.join(' · '))}</small></span>
          ${m.cues.length ? '' : '<span class="chip-status">Sem luz</span>'}
          <span class="chip-status" data-no-reaper="${esc(m.id)}" hidden>No Reaper</span>
        </div>`;
}

function renderLista() {
  const rep = repertorio();
  const lista = rep.fora;
  const temSetlist = rep.recebido;
  const unicas = [...new Set(rep.dentro.filter(x => !x.item.pular).map(x => x.m))];
  const comLuz = unicas.filter(m => m.cues.length).length;
  painel.innerHTML = `
    ${htmlSync()}
    ${temSetlist ? `
    <div class="sec-head"><span class="rotulo">${esc(rep.nome)} · MI Playback</span>${unicas.length ? `<span class="chip-status${comLuz === unicas.length ? ' forte' : ''}">${comLuz} de ${unicas.length} com luz</span>` : ''}</div>
    <div class="stack">${rep.dentro.map(htmlDoSetlist).join('') || '<div class="vazio">Esse setlist ainda está vazio. Adiciona as músicas no MI Playback e elas aparecem aqui.</div>'}</div>
    <p class="dica">A ordem e as músicas vêm do MI Playback e mudam aqui sozinhas. As cues são daqui: sair do setlist não apaga nada.</p>
    ${lista.length ? '<div class="sec-head"><span class="rotulo">Fora do setlist</span></div>' : ''}` : ''}
    <div class="row quebra">
      <button class="btn primario" data-a="nova">${icone('plus', 14)} Nova música</button>
      <button class="btn secundario" data-a="importar" title="Cria uma música pra cada região do Reaper que ainda não tem">${icone('download', 14)} Do Reaper</button>
    </div>
    <div class="stack">
      ${lista.map((m, i) => `
        <div class="item-lista clicavel" data-editar="${esc(m.id)}">
          <span class="item-nome">${i + 1}. ${esc(m.nome)}
            <small>${m.bpm} BPM · ${textoCues(m)}${norm(m.regiao) !== norm(m.nome) ? ` · região “${esc(m.regiao)}”` : ''}</small>
          </span>
          <span class="chip-status" data-no-reaper="${esc(m.id)}" hidden>No Reaper</span>
          <span class="acoes">
            <button class="btn" data-a="subir" data-id="${esc(m.id)}" title="Subir" ${i === 0 ? 'disabled' : ''}>${icone('chevron-up', 14)}</button>
            <button class="btn" data-a="descer" data-id="${esc(m.id)}" title="Descer" ${i === lista.length - 1 ? 'disabled' : ''}>${icone('chevron-down', 14)}</button>
          </span>
        </div>`).join('') || (temSetlist ? '' : '<div class="vazio">Nenhuma música ainda. Abre o MI Playback: o setlist dele aparece aqui.</div>')}
    </div>
    <div class="aviso"><strong>Como liga com o Reaper</strong>Cada música do show é uma <em>região</em> no Reaper. As do setlist do MI Playback entram sozinhas e aguentam mudar de nome lá; as outras são ligadas pelo nome. Quando o Reaper toca dentro da região, as cues dessa música entram sozinhas, contadas a partir do começo da região.</div>`;
  if (estado.vivo) aoVivo(estado.vivo);
}

// ---------- Editor ----------
function duracaoDa(m) {
  const r = regiaoDa(m);
  if (r) return Math.max(1, r.fim - r.inicio);
  const ultima = m.cues.length ? m.cues[m.cues.length - 1].tempo : 0;
  return Math.max(60, ultima + 30);
}

function htmlLinhaDoTempo(m) {
  const dur = duracaoDa(m);
  const blocos = m.cues.map((q, i) => {
    const fim = i + 1 < m.cues.length ? m.cues[i + 1].tempo : dur;
    const c = cenaPorId(q.cena);
    return `<span class="bloco" title="${esc(c?.nome || '')} · ${formatarTempo(q.tempo)}" style="left:${(q.tempo / dur) * 100}%;width:${Math.max(0.3, ((fim - q.tempo) / dur) * 100)}%;background:${corDaCena(c)}"></span>`;
  }).join('');
  return `<div class="linha-do-tempo" id="mus-linha">${blocos}<span class="agulha" id="mus-agulha" hidden></span></div>
    <div class="row entre"><span class="dica">0:00</span><span class="dica">${formatarTempo(dur)}${regiaoDa(m) ? '' : ' (sem região no Reaper)'}</span></div>`;
}

function htmlCues(m) {
  const cenas = estado.dados.cenas;
  if (!m.cues.length) return '<div class="vazio">Nenhuma cue. Usa <em>Cue aqui</em> ou grava tocando no Reaper.</div>';
  return m.cues.map((q, i) => `
    <div class="cue" data-cue="${i}">
      <span class="bolinha" style="background:${corDaCena(cenaPorId(q.cena))}"></span>
      <span class="cue-tempo">
        <input class="campo sm num" type="number" min="0" step="0.01" value="${q.tempo}" data-c="tempo" data-i="${i}" title="Segundos desde o começo da região" />
        <span class="compasso">s · ${formatarTempo(q.tempo)} · compasso ${formatarCompasso(q.tempo, m.bpm, m.offset)}</span>
      </span>
      <select class="campo sm" data-c="cena" data-i="${i}">
        ${cenas.map(c => `<option value="${esc(c.id)}"${c.id === q.cena ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}
      </select>
      <span class="row" style="gap:0">
        <button class="btn fantasma" data-a="cue-tocar" data-i="${i}" title="Tocar essa cena">${icone('play', 13)}</button>
        <button class="btn fantasma" data-a="cue-apagar" data-i="${i}" title="Tirar a cue">${icone('x', 14)}</button>
      </span>
    </div>`).join('');
}

function htmlRegiao(m) {
  // Com a MI Show dá pra escolher a região de verdade; sem ela, só pelo nome
  if (!regioes.some(r => r.guid)) {
    return `<input class="campo sm" data-c="regiao" value="${esc(m.regiao)}" list="mus-regioes" maxlength="200" />
        <datalist id="mus-regioes">${regioes.map(r => `<option value="${esc(r.nome)}"></option>`).join('')}</datalist>`;
  }
  const atual = regiaoDa(m);
  return `<select class="campo sm" data-c="guid">
          ${atual ? '' : `<option value="" selected>${esc(m.regiao)} (não está neste projeto)</option>`}
          ${regioes.filter(r => r.guid).map(r => `<option value="${esc(r.guid)}"${r === atual ? ' selected' : ''}>${esc(r.nome)}</option>`).join('')}
        </select>`;
}

/** Passa a música pra outra região. Se já havia uma vazia lá, ela sai; com cues, não mexe. */
function trocarRegiao(m, guid) {
  const r = regioes.find(x => x.guid === guid);
  if (!r) return false;
  const lista = estado.dados.musicas;
  const outras = lista.filter(x => x !== m && regiaoDa(x) === r);
  const comCues = outras.find(x => x.cues.length);
  if (comCues) { toast(`"${comCues.nome}" já usa essa região e tem cues.`, true); return false; }
  outras.forEach(x => lista.splice(lista.indexOf(x), 1));
  Object.assign(m, { guid: r.guid, regiao: r.nome });
  return true;
}

function renderEditor(m) {
  painel.innerHTML = `
    <button class="btn fantasma sm voltar" data-a="voltar">${icone('arrow-left', 14)} Todas as músicas</button>

    <section class="card">
      <input class="campo campo-titulo" data-c="nome" value="${esc(m.nome)}" maxlength="80" aria-label="Nome da música" />
      <label class="campo-rotulado"><span class="rotulo">Região no Reaper</span>
        ${htmlRegiao(m)}
      </label>
      <div class="grid-2">
        <label class="campo-rotulado"><span class="rotulo">BPM</span>
          <div class="row">
            <input class="campo sm num" type="number" min="30" max="300" step="0.1" value="${m.bpm}" data-c="bpm" />
            <button class="btn fantasma sm" data-a="usar-tap" title="Usar o BPM da barra de cima (tap)">Tap</button>
          </div>
        </label>
        <label class="campo-rotulado"><span class="rotulo">Tempo 1 em (s)</span>
          <input class="campo sm num" type="number" min="0" step="0.01" value="${m.offset}" data-c="offset" title="Onde cai o primeiro tempo do compasso 1, contando do começo da região" />
        </label>
      </div>
      <p class="dica">O BPM deixa os efeitos no tempo da música. <em>Tempo 1</em> é onde cai a primeira batida, contando do começo da região (0 se a região já começa na batida).</p>
    </section>

    <section class="card">
      <div class="sec-head">
        <span class="rotulo">Cues</span>
        <span class="row">
          <button class="btn secundario sm" data-a="cue-nova" title="Cria uma cue no ponto atual do Reaper (ou depois da última)">${icone('plus', 13)} Cue aqui</button>
          <button class="btn secundario sm${estado.vivo?.gravando ? ' gravando' : ''}" data-a="gravar" id="mus-gravar">${icone('circle-dot', 13)} Gravar</button>
        </span>
      </div>
      ${htmlLinhaDoTempo(m)}
      <div class="stack" id="mus-cues">${htmlCues(m)}</div>
    </section>

    ${noSetlist(m.id)
      ? (m.cues.length ? `<button class="btn perigo sm" data-a="limpar-cues" style="align-self:flex-start">${icone('trash', 13)} Apagar as cues</button>` : '')
      : `<button class="btn perigo sm" data-a="apagar" style="align-self:flex-start">${icone('trash', 13)} Apagar música</button>`}`;
  if (estado.vivo) aoVivo(estado.vivo);
}

export function render() {
  const m = editando && musicaPorId(editando);
  if (m) renderEditor(m);
  else { editando = null; renderLista(); }
}

function redesenharCues(m) {
  const el = document.getElementById('mus-cues');
  if (el) el.innerHTML = htmlCues(m);
  const linha = document.getElementById('mus-linha');
  if (linha) linha.parentElement.querySelectorAll('#mus-linha, #mus-linha + .row').forEach(x => x.remove());
  el?.insertAdjacentHTML('beforebegin', htmlLinhaDoTempo(m));
}

// ---------- Eventos ----------
painel.addEventListener('input', e => {
  const el = e.target.closest('[data-c]');
  const m = musicaPorId(editando);
  if (!el || !m) return;
  const campo = el.dataset.c;
  if (campo === 'nome') {
    const acompanha = !m.guid && norm(m.regiao) === norm(m.nome);
    m.nome = el.value;
    if (acompanha) {
      m.regiao = el.value; // a região segue o nome enquanto forem iguais
      const r = painel.querySelector('[data-c="regiao"]');
      if (r) r.value = el.value;
    }
  } else if (campo === 'regiao') { m.regiao = el.value; m.guid = null; }
  else if (campo === 'bpm' || campo === 'offset') {
    const n = Number(el.value);
    if (!Number.isFinite(n)) return;
    m[campo] = n;
  } else return; // cues: no change (abaixo)
  salvar('musicas');
});

painel.addEventListener('change', e => {
  const el = e.target.closest('[data-c]');
  const m = musicaPorId(editando);
  if (!el || !m) return;
  const campo = el.dataset.c;
  if (campo === 'guid') {
    if (trocarRegiao(m, el.value)) salvar('musicas', 0);
    render();
    return;
  }
  if (campo === 'regiao' || campo === 'bpm' || campo === 'offset') {
    redesenharCues(m); // compassos e linha do tempo mudam
    return;
  }
  const q = m.cues[Number(el.dataset.i)];
  if (!q) return;
  if (campo === 'tempo') {
    const n = Number(el.value);
    if (!Number.isFinite(n) || n < 0) { el.value = q.tempo; return; }
    q.tempo = n;
    m.cues.sort((a, b) => a.tempo - b.tempo);
  } else if (campo === 'cena') q.cena = el.value;
  salvar('musicas');
  redesenharCues(m);
});

painel.addEventListener('click', async e => {
  const editar = e.target.closest('[data-editar]');
  const b = e.target.closest('[data-a]');
  const lista = estado.dados.musicas;
  if (!b && editar) {
    editando = editar.dataset.editar;
    render();
    painel.parentElement.scrollTop = 0;
    buscarRegioes().then(() => { if (editando === editar.dataset.editar && !painel.contains(document.activeElement)) render(); });
    return;
  }
  if (!b || b.disabled) return;
  const m = musicaPorId(editando);

  switch (b.dataset.a) {
    case 'nova': {
      const nova = { id: novoId(), nome: `Música ${lista.length + 1}`, regiao: `Música ${lista.length + 1}`, bpm: 120, offset: 0, cues: [] };
      lista.push(nova);
      salvar('musicas');
      editando = nova.id;
      await buscarRegioes();
      render();
      return;
    }
    case 'importar': {
      const rs = await buscarRegioes();
      if (!estado.vivo?.reaper.conectado) { toast('O Reaper não está respondendo. Vê a porta nos Ajustes.', true); return; }
      const novas = rs.filter(r => !lista.some(m2 => (r.guid && m2.guid === r.guid) || norm(m2.regiao) === norm(r.nome) || norm(m2.nome) === norm(r.nome)));
      novas.forEach(r => lista.push({ id: novoId(), nome: r.nome, regiao: r.nome, guid: r.guid || null, bpm: r.bpm || 120, bpmRegiao: r.bpm || null, offset: 0, cues: [] }));
      if (novas.length) salvar('musicas');
      toast(novas.length ? `${novas.length} música${novas.length === 1 ? '' : 's'} do Reaper` : 'Todas as regiões já têm música');
      render();
      return;
    }
    case 'subir':
    case 'descer': {
      // só as de fora do setlist: a ordem das outras é a do MI Playback
      const { fora } = repertorio();
      const pos = fora.findIndex(x => x.id === b.dataset.id);
      const vizinha = fora[pos + (b.dataset.a === 'subir' ? -1 : 1)];
      if (pos < 0 || !vizinha) return;
      const idx = lista.indexOf(fora[pos]);
      const para = lista.indexOf(vizinha);
      [lista[idx], lista[para]] = [lista[para], lista[idx]];
      salvar('musicas');
      render();
      return;
    }
    case 'voltar':
      editando = null;
      render();
      return;
    case 'gravar':
      acao('gravar', { valor: !estado.vivo?.gravando });
      return;
  }
  if (!m) return;

  switch (b.dataset.a) {
    case 'usar-tap': {
      if (!estado.vivo) return;
      m.bpm = Math.round(estado.vivo.bpm * 10) / 10;
      painel.querySelector('[data-c="bpm"]').value = m.bpm;
      salvar('musicas');
      redesenharCues(m);
      return;
    }
    case 'cue-nova': {
      const v = estado.vivo;
      const cenas = estado.dados.cenas;
      if (!cenas.length) { toast('Cria uma cena primeiro', true); return; }
      let tempo;
      if (v?.musicaReaper === m.id && v.tempo !== null) tempo = Math.round(v.tempo * 100) / 100;
      else tempo = m.cues.length ? Math.round((m.cues[m.cues.length - 1].tempo + (4 * 4 * 60) / m.bpm) * 100) / 100 : m.offset;
      const cena = (v?.cena && cenaPorId(v.cena)) ? v.cena : cenas[0].id;
      m.cues = m.cues.filter(q => Math.abs(q.tempo - tempo) > 0.05);
      m.cues.push({ id: novoId(), tempo, cena });
      m.cues.sort((a, b2) => a.tempo - b2.tempo);
      salvar('musicas');
      redesenharCues(m);
      return;
    }
    case 'cue-apagar':
      m.cues.splice(Number(b.dataset.i), 1);
      salvar('musicas');
      redesenharCues(m);
      return;
    case 'cue-tocar': {
      const q = m.cues[Number(b.dataset.i)];
      if (q) acao('cena', { id: q.cena });
      return;
    }
    case 'limpar-cues':
      if (!confirm(`Apagar as ${m.cues.length} cues de "${m.nome}"?`)) return;
      m.cues = [];
      salvar('musicas');
      render();
      return;
    case 'apagar':
      if (!confirm(`Apagar "${m.nome}" e as ${m.cues.length} cues dela?`)) return;
      lista.splice(lista.indexOf(m), 1);
      salvar('musicas');
      editando = null;
      render();
      return;
  }
});

export function aoVivo(v) {
  painel.querySelectorAll('[data-no-reaper]').forEach(el => { el.hidden = el.dataset.noReaper !== v.musicaReaper; });
  const m = editando && musicaPorId(editando);
  if (!m) return;
  const ag = document.getElementById('mus-agulha');
  if (ag) {
    const aqui = v.musicaReaper === m.id && v.tempo !== null;
    ag.hidden = !aqui;
    if (aqui) ag.style.left = `${Math.min(100, (v.tempo / duracaoDa(m)) * 100)}%`;
  }
  const ativa = v.musica === m.id ? v.cueIdx : -1;
  painel.querySelectorAll('.cue').forEach(el => el.classList.toggle('no-ar', Number(el.dataset.cue) === ativa));
  const g = document.getElementById('mus-gravar');
  if (g && g.classList.contains('gravando') !== v.gravando) g.classList.toggle('gravando', v.gravando);
}
