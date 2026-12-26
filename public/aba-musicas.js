// Aba Músicas: o repertório (ordem do show). Clicar numa música abre a linha do tempo dela.
import { estado, emitir, salvar, acao, api, esc, novoId, musicaPorId, toast, repertorio, noSetlist } from './base.js';
import { icone } from './icones.js';
import { htmlSync } from './sincronizar.js';
import { formatarTempo } from './comum.js';
import { mapaDa } from './mapa.js';
import { definirAjustes, aoVivo as linhaAoVivo, fecharLinha, linhaAberta, render as renderLinha } from './linha-do-tempo.js';

const painel = document.getElementById('painel-musicas');
const linha = document.getElementById('linha');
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
const textoPartes = m => { const n = mapaDa(m).partes.filter(p => p.marker).length; return n ? `${n} parte${n === 1 ? '' : 's'}` : ''; };
const textoCues = m => `${m.cues.length} luz${m.cues.length === 1 ? '' : 'es'}`;

function htmlDoSetlist({ item, m }, i) {
  const detalhes = [`${m.bpm} BPM`, item.dur ? formatarTempo(item.dur) : '', textoPartes(m), m.cues.length ? textoCues(m) : '', item.pular ? 'pula' : '', item.fim === 'segue' ? 'emenda' : '', item.nota].filter(Boolean);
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
  painel.innerHTML = `<div class="colunas lista-maior"><div>
    ${temSetlist ? `
    <div class="sec-head"><span class="rotulo">${esc(rep.nome)} · MI Playback</span>${unicas.length ? `<span class="chip-status${comLuz === unicas.length ? ' forte' : ''}">${comLuz} de ${unicas.length} com luz</span>` : ''}</div>
    <div class="stack">${rep.dentro.map(htmlDoSetlist).join('') || '<div class="vazio">Esse setlist ainda está vazio. Adiciona as músicas no MI Playback e elas aparecem aqui.</div>'}</div>
    <p class="dica">A ordem e as músicas vêm do MI Playback e mudam aqui sozinhas. As cues são daqui: sair do setlist não apaga nada.</p>
    </div><div>
    ${htmlSync()}
    ` : htmlSync()}
    <div class="row quebra">
      <button class="btn primario" data-a="nova">${icone('plus', 14)} Nova música</button>
      <button class="btn secundario" data-a="importar" title="Cria uma música pra cada região do Reaper que ainda não tem">${icone('download', 14)} Do Reaper</button>
    </div>
    ${temSetlist && lista.length ? '<div class="sec-head"><span class="rotulo">Fora do setlist</span></div>' : ''}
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
    ${temSetlist ? '' : '</div><div>'}
    <div class="aviso"><strong>Como liga com o Reaper</strong>Cada música do show é uma <em>região</em> no Reaper. As do setlist do MI Playback entram sozinhas e aguentam mudar de nome lá; as outras são ligadas pelo nome. Quando o Reaper toca dentro da região, as cues dessa música entram sozinhas, contadas a partir do começo da região.</div>
    </div></div>`;
  if (estado.vivo) aoVivo(estado.vivo);
}

// ---------- Ajustes da música (dentro da linha do tempo) ----------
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
  const comCues = outras.find(x => x.cues.length || x.telao?.length);
  if (comCues) { toast(`"${comCues.nome}" já usa essa região e tem luz ou telão.`, true); return false; }
  outras.forEach(x => lista.splice(lista.indexOf(x), 1));
  Object.assign(m, { guid: r.guid, regiao: r.nome });
  return true;
}

const htmlAjustes = m => `
    <label class="campo-rotulado"><span class="rotulo">Nome</span>
      <input class="campo sm" data-c="nome" value="${esc(m.nome)}" maxlength="80" /></label>
    <label class="campo-rotulado"><span class="rotulo">Região no Reaper</span>${htmlRegiao(m)}</label>
    ${m.mapa ? '<p class="dica">Partes, compassos e BPM vêm do Reaper.</p>' : `
      <label class="campo-rotulado" style="min-width:0"><span class="rotulo">BPM</span>
        <input class="campo sm num" type="number" min="30" max="300" step="0.1" value="${m.bpm}" data-c="bpm" /></label>
      <label class="campo-rotulado" style="min-width:0"><span class="rotulo">Tempo 1 em (s)</span>
        <input class="campo sm num" type="number" min="0" step="0.01" value="${m.offset}" data-c="offset" title="Onde cai a primeira batida, contando do começo da região" /></label>`}
    <span class="cresce"></span>
    ${noSetlist(m.id)
      ? (m.cues.length || m.acentos.length || m.telao?.length ? `<button class="btn perigo sm" data-a="limpar-cues">${icone('trash', 13)} Apagar luz e telão</button>` : '')
      : `<button class="btn perigo sm" data-a="apagar">${icone('trash', 13)} Apagar música</button>`}`;

definirAjustes(htmlAjustes);
linha.addEventListener('click', e => { if (e.target.closest('[data-l="ajustes"]')) buscarRegioes(); });
const abrir = id => emitir('programar', id);

export function render() {
  renderLista();
  if (linhaAberta()) renderLinha();
}

// ---------- Eventos ----------
linha.addEventListener('input', e => {
  const el = e.target.closest('[data-c]');
  const m = musicaPorId(linhaAberta());
  if (!el || !m) return;
  const campo = el.dataset.c;
  if (campo === 'nome') {
    const acompanha = !m.guid && norm(m.regiao) === norm(m.nome);
    m.nome = el.value;
    if (acompanha) {
      m.regiao = el.value; // a região segue o nome enquanto forem iguais
      const r = linha.querySelector('[data-c="regiao"]');
      if (r) r.value = el.value;
    }
  } else if (campo === 'regiao') { m.regiao = el.value; m.guid = null; }
  else if (campo === 'bpm' || campo === 'offset') {
    const n = Number(el.value);
    if (!el.value || !Number.isFinite(n) || (campo === 'bpm' && (n < 30 || n > 300))) return;
    m[campo] = n;
  } else return;
  salvar('musicas');
});

linha.addEventListener('change', e => {
  const el = e.target.closest('[data-c]');
  const m = musicaPorId(linhaAberta());
  if (!el || !m) return;
  if (el.dataset.c === 'guid' && trocarRegiao(m, el.value)) {
    m.mapa = null; // o da região nova chega do servidor
    salvar('musicas', 0);
  }
  render();
});

linha.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  const m = musicaPorId(linhaAberta());
  if (!b || !m) return;
  if (b.dataset.a === 'limpar-cues') {
    if (!confirm(`Apagar a luz e o telão de "${m.nome}"? São ${m.cues.length} trocas de luz, ${m.acentos.length} acentos e ${(m.telao || []).length} trocas de telão.`)) return;
    m.cues = [];
    m.acentos = [];
    m.telao = [];
  } else if (b.dataset.a === 'apagar') {
    if (!confirm(`Apagar "${m.nome}" e a luz dela?`)) return;
    estado.dados.musicas.splice(estado.dados.musicas.indexOf(m), 1);
    fecharLinha();
  } else return;
  salvar('musicas');
  render();
});

painel.addEventListener('click', async e => {
  const editar = e.target.closest('[data-editar]');
  const b = e.target.closest('[data-a]');
  const lista = estado.dados.musicas;
  if (!b && editar) {
    abrir(editar.dataset.editar);
    return;
  }
  if (!b || b.disabled) return;

  switch (b.dataset.a) {
    case 'nova': {
      const nova = { id: novoId(), nome: `Música ${lista.length + 1}`, regiao: `Música ${lista.length + 1}`, bpm: 120, offset: 0, mapa: null, cues: [], acentos: [], telao: [], patches: [], toques: [] };
      lista.push(nova);
      salvar('musicas');
      render();
      abrir(nova.id);
      return;
    }
    case 'importar': {
      const rs = await buscarRegioes();
      if (!estado.vivo?.reaper.conectado) { toast('O Reaper não está respondendo. Vê a porta nos Ajustes.', true); return; }
      const novas = rs.filter(r => !lista.some(m2 => (r.guid && m2.guid === r.guid) || norm(m2.regiao) === norm(r.nome) || norm(m2.nome) === norm(r.nome)));
      novas.forEach(r => lista.push({ id: novoId(), nome: r.nome, regiao: r.nome, guid: r.guid || null, bpm: r.bpm || 120, bpmRegiao: r.bpm || null, offset: 0, mapa: null, cues: [], acentos: [], telao: [], patches: [], toques: [] }));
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
  }
});

export function aoVivo(v) {
  painel.querySelectorAll('[data-no-reaper]').forEach(el => { el.hidden = el.dataset.noReaper !== v.musicaReaper; });
  linhaAoVivo(v);
}
