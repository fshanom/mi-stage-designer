// MI Stage Designer: interface. O motor roda no servidor; aqui é só a tela
// (palco, botoeira, barra ao vivo, abas) e os comandos (teclado, botões, MIDI).
import {
  estado, ouvir, emitir, carregar, acao, toast, esc, montarTitulos,
  cenaPorId, musicaPorId, digitando, temMudancaPendente, salvarAgora
} from './base.js';
import { hidratarIcones } from './icones.js';
import { foraDasTorres, limparPalco } from './torres.js';
import { corDaCena, formatarTempo, prepararFixtures, batidaAtual } from './comum.js';
import { iniciarMidi, midiEstado } from './midi.js';
import { marcarSync } from './sincronizar.js';
import * as show from './aba-show.js';
import * as cenas from './aba-cenas.js';
import * as musicas from './aba-musicas.js';
import * as patch from './aba-patch.js';
import * as ajustes from './aba-ajustes.js';
import { abrirModulo, pintarMenu } from './modulos.js';
import { espaco, fecharLinha } from './linha-do-tempo.js';

const TELA_CHEIA = ['musicas', 'patch', 'ajustes']; // não precisam ver a luz do lado
const ABAS = { show, cenas, musicas, patch, ajustes };
const $ = sel => document.querySelector(sel);

// ---------- Abas ----------
function abrirAba(nome) {
  if (nome !== 'show') { show.sair(); fecharLinha(); }
  pintarMenu(nome);
  abrirModulo('luz');
  document.querySelectorAll('.tab-content').forEach(p => p.classList.toggle('active', p.dataset.panel === nome));
  document.body.classList.toggle('tela-show', nome === 'show');
  document.body.classList.toggle('tela-cheia', TELA_CHEIA.includes(nome));
  if (nome === 'show') show.entrar();
  if (nome === 'ajustes') ajustes.entrar(); // as listas de cenas, cores e presets podem ter mudado
}
document.querySelectorAll('#menu [data-tab]').forEach(b => { b.onclick = () => abrirAba(b.dataset.tab); });
ouvir('abrir-aba', abrirAba);
ouvir('programar', id => { abrirAba('show'); show.programar(id); });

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
  const refletor = (f, naTorre) => {
    const grupos = f.grupos.map(nomeGrupo).filter(Boolean);
    // Na torre é sempre uma barra; a de uma cor só acende inteira
    const barras = f.celulas > 1 ? f.celulas : naTorre ? 8 : 0;
    return `
      <div class="refletor" data-fx="${esc(f.id)}" title="${esc(f.nome)} · canal ${f.endereco}${grupos.length ? ` · grupos: ${esc(grupos.join(', '))}` : ''}">
        ${barras ? `<div class="barra">${'<i></i>'.repeat(barras)}</div>` : '<div class="lente"></div>'}
        <small>${esc(f.nome)}</small>
      </div>`;
  };
  const fila = lista => `<div class="palco-fila"><div class="palco-refletores">${lista.map(f => refletor(f)).join('')}</div></div>`;
  const montagem = limparPalco(p.palco, prontos.map(f => f.id));
  const torres = montagem.torres.filter(t => t.some(Boolean));
  if (!torres.length) palco.innerHTML = fila(prontos);
  else {
    // As torres como a plateia vê; quem não está em nenhuma fica no meio do palco
    const porId = id => prontos.find(f => f.id === id);
    const meio = Math.ceil(torres.length / 2);
    const fora = foraDasTorres(montagem, prontos.map(f => f.id)).map(porId);
    const lado = (lista, nome) => `<div class="palco-lado ${nome}">${lista.map(t => `<div class="palco-torre">${t.map(id => (id ? refletor(porId(id), true) : '<div class="refletor vago"></div>')).join('')}</div>`).join('')}</div>`;
    palco.innerHTML = `<div class="palco-torres${montagem.emPe ? ' em-pe' : ''}">${lado(torres.slice(0, meio), 'esq')}${fora.length ? fila(fora) : ''}${lado(torres.slice(meio), 'dir')}</div>`;
  }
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
      const c = (cores.length === 1 ? cores[0] : cores[k]) || '#000000';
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

// ---------- O que o Espaço faz: o playback (Reaper) ou a próxima cue ----------
let espacoFaz = localStorage.getItem('espaco') === 'cue' ? 'cue' : 'playback';
function pintarEspaco() {
  document.querySelectorAll('[data-espaco]').forEach(b => {
    b.classList.toggle('active', b.dataset.espaco === espacoFaz);
    b.setAttribute('aria-pressed', b.dataset.espaco === espacoFaz);
  });
  $('#tecla-go').textContent = espacoFaz === 'cue' ? 'Espaço' : '→';
}
$('#espaco-faz').addEventListener('click', e => {
  const b = e.target.closest('[data-espaco]');
  if (!b) return;
  espacoFaz = b.dataset.espaco;
  localStorage.setItem('espaco', espacoFaz);
  pintarEspaco();
});
pintarEspaco();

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

// ---------- Salvar (⌘S) ----------
// Cada mudança já grava sozinha num instante; o ⌘S grava na hora o que faltava e guarda uma cópia
let salvandoShow = false;
async function salvarShow() {
  if (salvandoShow) return;
  salvandoShow = true;
  // Um campo ainda em edição (nome, número) entrega o valor antes
  const campo = document.activeElement;
  if (campo?.matches?.('input, textarea, select')) { campo.dispatchEvent(new Event('change', { bubbles: true })); campo.blur(); }
  await new Promise(r => setTimeout(r, 30));
  try {
    const r = await salvarAgora();
    if (r) toast(`Show salvo às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}${r.nova ? ' · cópia de segurança guardada' : ''}`);
  } finally {
    salvandoShow = false;
  }
}
window.salvarShow = salvarShow; // o menu do app chama
document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
    e.preventDefault(); // nada de "Salvar página como…"
    e.stopImmediatePropagation();
    if (!e.repeat) salvarShow();
  }
}, true);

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
  if (k === ' ') {
    e.preventDefault();
    document.activeElement?.blur(); // a tecla é do show, não do último botão clicado
    if (!e.repeat) { if (espacoFaz === 'cue') acao('go'); else espaco(); }
    return;
  }
  if (k === 'arrowright') { e.preventDefault(); if (!e.repeat) acao('go'); return; }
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
abrirAba('show');
carregar()
  .then(() => {
    conectarAoVivo();
    iniciarMidi();
  })
  .catch(err => toast(`Não carregou o show: ${err.message}`, true));
emitir('pronto');
