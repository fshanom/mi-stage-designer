// MI Stage Designer: interface. O motor roda no servidor; aqui é só a tela
// (palco, botoeira, barra ao vivo, abas) e os comandos (teclado, botões, MIDI).
import {
  estado, ouvir, emitir, carregar, acao, toast, esc, montarTitulos,
  cenaPorId, musicaPorId, digitando, temMudancaPendente
} from './base.js';
import { hidratarIcones } from './icones.js';
import { corDaCena, formatarTempo, prepararFixtures, batidaAtual } from './comum.js';
import { iniciarMidi, midiEstado } from './midi.js';
import { marcarSync } from './sincronizar.js';
import * as show from './aba-show.js';
import * as cenas from './aba-cenas.js';
import * as musicas from './aba-musicas.js';
import * as patch from './aba-patch.js';
import * as ajustes from './aba-ajustes.js';
import { fecharLinha } from './linha-do-tempo.js';

const ABAS = { show, cenas, musicas, patch, ajustes };
const $ = sel => document.querySelector(sel);

// ---------- Abas ----------
function abrirAba(nome) {
  fecharLinha();
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === nome));
  document.querySelectorAll('.tab-content').forEach(p => p.classList.toggle('active', p.dataset.panel === nome));
  localStorage.setItem('mi-stage-aba', nome);
}
document.querySelectorAll('.tab-btn').forEach(b => { b.onclick = () => abrirAba(b.dataset.tab); });
ouvir('abrir-aba', abrirAba);

// ---------- Palco (como a luz está agora) ----------
let celulasPalco = new Map(); // fixtureId → [elementos]

function montarPalco() {
  const { patch: p } = estado.dados;
  const prontos = prepararFixtures(p.fixtures, p.perfis);
  const palco = $('#palco');
  if (!prontos.length) {
    palco.innerHTML = `<div class="palco-vazio">Nenhum refletor no patch ainda.<br><button class="btn secundario sm" data-ir="patch" style="margin-top:10px">Ir pro Patch</button></div>`;
    celulasPalco = new Map();
    return;
  }
  // Cada refletor aparece uma vez, na ordem do patch (a mesma em que os efeitos andam).
  // Como um refletor pode estar em vários grupos, os grupos vão no título (passar o mouse).
  const nomeGrupo = id => p.grupos.find(g => g.id === id)?.nome;
  palco.innerHTML = `
    <div class="palco-fila">
      <div class="palco-refletores">
        ${prontos.map(f => {
          const grupos = f.grupos.map(nomeGrupo).filter(Boolean);
          return `
          <div class="refletor" data-fx="${esc(f.id)}" title="${esc(f.nome)} · canal ${f.endereco}${grupos.length ? ` · grupos: ${esc(grupos.join(', '))}` : ''}">
            ${f.celulas > 1 ? `<div class="barra">${'<i></i>'.repeat(f.celulas)}</div>` : '<div class="lente"></div>'}
            <small>${esc(f.nome)}</small>
          </div>`;
        }).join('')}
      </div>
    </div>`;
  celulasPalco = new Map();
  palco.querySelectorAll('.refletor').forEach(el => {
    celulasPalco.set(el.dataset.fx, [...el.querySelectorAll('.lente, .barra i')]);
  });
}

function brilho(hex) {
  if (hex === '#000000') return 'none';
  return `0 0 14px 1px ${hex}aa, 0 0 38px 6px ${hex}55`;
}

function pintarPalco(v) {
  for (const [id, els] of celulasPalco) {
    const cores = v.luz[id];
    if (!cores) continue;
    for (let k = 0; k < els.length; k++) {
      const c = cores[k] || '#000000';
      const el = els[k];
      if (el._cor === c) continue;
      el._cor = c;
      el.style.background = c;
      el.style.boxShadow = brilho(c);
    }
  }
  $('#palco').classList.toggle('blackout', v.blackout && !v.flash && !v.strobo);
}

// ---------- Botoeira ----------
function montarBotoeira() {
  const lista = estado.dados.cenas;
  const el = $('#botoes-cena');
  if (!lista.length) {
    el.innerHTML = `<div class="vazio" style="grid-column:1/-1">Nenhuma cena ainda. Cria uma na aba Cenas.</div>`;
    return;
  }
  el.innerHTML = lista.map((c, i) => `
    <button class="botao-cena" data-cena="${esc(c.id)}" title="${esc(c.nome)}${i < 10 ? ` (tecla ${(i + 1) % 10})` : ''}">
      <span class="topo">
        <span class="kbd">${i < 10 ? (i + 1) % 10 : ''}</span>
        <span class="bolinha" style="background:${corDaCena(c)}"></span>
      </span>
      <strong>${esc(c.nome)}</strong>
    </button>`).join('');
}

async function tocarCena(id) {
  const r = await acao('cena', { id });
  if (r?.gravou) toast(`Cue gravada: ${cenaPorId(id)?.nome || ''}`);
}

$('#botoes-cena').addEventListener('click', e => {
  const b = e.target.closest('[data-cena]');
  if (b) tocarCena(b.dataset.cena);
});

function marcarBotoeira(v) {
  document.querySelectorAll('.botao-cena').forEach(b => {
    const noAr = b.dataset.cena === v.cena;
    b.classList.toggle('no-ar', noAr);
    b.classList.toggle('em-fade', noAr && v.emFade);
  });
  document.querySelectorAll('[data-segurar]').forEach(b => b.classList.toggle('active', Boolean(v[b.dataset.segurar])));
}

document.querySelectorAll('[data-acao]').forEach(b => { b.onclick = () => acao(b.dataset.acao); });

// Flash e strobo: valem enquanto o botão está apertado
document.querySelectorAll('[data-segurar]').forEach(b => {
  const tipo = b.dataset.segurar;
  let preso = false;
  const soltar = () => { if (preso) { preso = false; acao(tipo, { valor: false }); } };
  b.addEventListener('pointerdown', e => { preso = true; b.setPointerCapture(e.pointerId); acao(tipo, { valor: true }); });
  b.addEventListener('pointerup', soltar);
  b.addEventListener('pointercancel', soltar);
  b.addEventListener('lostpointercapture', soltar);
});

document.addEventListener('click', e => {
  const ir = e.target.closest('[data-ir]');
  if (ir) abrirAba(ir.dataset.ir);
});

// ---------- Barra de cima ----------
document.querySelectorAll('#modo button').forEach(b => { b.onclick = () => acao(b.dataset.modo); });
$('#btn-tap').onclick = () => acao('tap');
$('#btn-blackout').onclick = () => acao('blackout');
$('#btn-painel').onclick = () => window.open('/painel', 'mi-painel');

const bpmInput = $('#bpm-valor');
bpmInput.addEventListener('focus', () => { bpmInput.value = String(estado.vivo?.bpm ?? 120); bpmInput.select(); });
bpmInput.addEventListener('keydown', e => { if (e.key === 'Enter') bpmInput.blur(); if (e.key === 'Escape') { bpmInput.value = ''; bpmInput.blur(); } });
bpmInput.addEventListener('blur', () => {
  const n = Number(String(bpmInput.value).replace(',', '.'));
  if (Number.isFinite(n) && n >= 30 && n <= 300) acao('bpm', { valor: n });
});

const master = $('#master');
let masterMexendo = 0;
master.addEventListener('input', () => {
  masterMexendo = Date.now();
  $('#master-valor').textContent = `${Math.round(master.value * 100)}%`;
  acao('master', { valor: Number(master.value) });
});

function status(el, classe, titulo) {
  const p = el.querySelector('.ponto');
  p.className = `ponto ${classe}`;
  el.title = titulo;
}

function atualizarTopo(v) {
  document.querySelectorAll('#modo button').forEach(b => b.classList.toggle('active', b.dataset.modo === v.modo));

  const m = musicaPorId(v.musica);
  const cena = cenaPorId(v.cena);
  let titulo = m ? m.nome : v.reaper.regiao ? `${v.reaper.regiao} (sem música)` : 'Nenhuma música';
  if (v.gravando) titulo = `● ${titulo}`;
  $('#agora-musica').textContent = titulo;
  const partes = [cena ? cena.nome : 'Sem cena'];
  if (v.tempo !== null && m && (v.musicaReaper === m.id || v.ensaio?.musica === m.id)) {
    if (v.parte) partes.unshift(v.parte);
    partes.push(formatarTempo(v.tempo));
    if (v.compasso) partes.push(`compasso ${v.compasso.n}.${v.compasso.tempo} (${v.compasso.num}/${v.compasso.den})`);
  }
  if (v.ensaio) titulo = `Prévia: ${titulo}`;
  $('#agora-musica').textContent = titulo;
  $('#agora-detalhe').textContent = partes.join(' · ');

  // Uma bolinha por tempo do compasso (5 no 5/4); sem música tocando, 4
  const { tempos, tempo } = batidaAtual(v);
  const bolinhas = $('#batida');
  if (bolinhas.children.length !== tempos) bolinhas.innerHTML = '<i></i>'.repeat(tempos);
  document.querySelectorAll('#batida i').forEach((i, k) => i.classList.toggle('on', k === tempo && (v.beat % 1 + 1) % 1 < 0.5));
  if (document.activeElement !== bpmInput) bpmInput.value = `${Math.round(v.bpm * 10) / 10} BPM`;

  if (Date.now() - masterMexendo > 800 && Number(master.value) !== v.master) {
    master.value = v.master;
    $('#master-valor').textContent = `${Math.round(v.master * 100)}%`;
  }
  $('#btn-blackout').classList.toggle('ligado', v.blackout);

  const r = v.reaper;
  status($('#status-reaper'), r.tocando ? 'on' : r.conectado ? 'meio' : '',
    r.conectado ? (r.tocando ? `Reaper tocando${r.regiao ? `: ${r.regiao}` : ''}` : r.pausado ? 'Reaper pausado' : 'Reaper conectado, parado') + (r.aviso ? ` · ${r.aviso}` : '') : `Reaper: ${r.erro || 'desligado'}`);
  const d = v.dmx;
  status($('#status-dmx'), d.estado === 'enviando' ? 'on' : d.estado === 'erro' ? 'erro' : '',
    d.estado === 'enviando' ? `DMX saindo por ${d.porta}` : `DMX: ${d.erro || 'desligado (só simulação na tela)'}`);
}

function atualizarMidi() {
  const n = midiEstado.entradas.length;
  status($('#status-midi'), midiEstado.atividade ? 'on' : n ? 'meio' : '',
    n ? `MIDI: ${midiEstado.entradas.join(', ')}` : `MIDI: ${midiEstado.erro || 'nenhum controlador'}`);
}
ouvir('midi', atualizarMidi);

// ---------- Teclado ----------
const segurando = new Set();
document.addEventListener('keydown', e => {
  if (digitando() || e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (/^[0-9]$/.test(k)) {
    const i = k === '0' ? 9 : Number(k) - 1;
    const c = estado.dados?.cenas[i];
    if (c) tocarCena(c.id);
    return;
  }
  if (k === ' ' || k === 'arrowright') { e.preventDefault(); if (!e.repeat) acao('go'); return; }
  if (k === 'arrowleft') { e.preventDefault(); if (!e.repeat) acao('voltar'); return; }
  if (e.repeat) return;
  if (k === 'b') acao('blackout');
  else if (k === 't') acao('tap');
  else if (k === 'a') acao('auto');
  else if (k === 'f' || k === 's') {
    const tipo = k === 'f' ? 'flash' : 'strobo';
    segurando.add(tipo);
    acao(tipo, { valor: true });
  }
});
document.addEventListener('keyup', e => {
  const tipo = { f: 'flash', s: 'strobo' }[e.key.toLowerCase()];
  if (tipo && segurando.delete(tipo)) acao(tipo, { valor: false });
});
window.addEventListener('blur', () => {
  for (const tipo of segurando) acao(tipo, { valor: false });
  segurando.clear();
});

// ---------- Ao vivo ----------
let avisouQueda = false;
function conectarAoVivo() {
  const es = new EventSource('/api/ao-vivo');
  es.onmessage = e => {
    const v = JSON.parse(e.data);
    avisouQueda = false;
    estado.vivo = v;
    if (v.versao > estado.versao && !temMudancaPendente()) {
      estado.versao = v.versao;
      carregar(); // alguém mudou o show (cue gravada, outra aba…)
    }
    pintarPalco(v);
    marcarBotoeira(v);
    atualizarTopo(v);
    for (const aba of Object.values(ABAS)) aba.aoVivo?.(v);
    marcarSync(v);
  };
  es.onerror = () => {
    if (!avisouQueda) toast('Sem conexão com o servidor. Ele está aberto?', true);
    avisouQueda = true;
  };
}

ouvir('dados', () => {
  montarPalco();
  montarBotoeira();
  for (const aba of Object.values(ABAS)) aba.render();
  hidratarIcones();
  if (estado.vivo) {
    for (const el of celulasPalco.values()) el.forEach(x => { x._cor = null; });
    pintarPalco(estado.vivo);
    marcarBotoeira(estado.vivo);
  }
});
// As abas pedem pra redesenhar o palco/botoeira quando mudam cenas ou patch
ouvir('mudou-cenas', () => { montarBotoeira(); if (estado.vivo) marcarBotoeira(estado.vivo); });
ouvir('mudou-patch', () => { montarPalco(); if (estado.vivo) pintarPalco(estado.vivo); });

// ---------- Início ----------
montarTitulos();
hidratarIcones();
abrirAba(localStorage.getItem('mi-stage-aba') || 'show');
carregar()
  .then(() => {
    conectarAoVivo();
    iniciarMidi();
  })
  .catch(err => toast(`Não carregou o show: ${err.message}`, true));
emitir('pronto');
