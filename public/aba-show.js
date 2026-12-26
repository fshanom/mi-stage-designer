// Tela de show: o que está no ar, a música inteira na linha do tempo e a edição no mesmo lugar.
// Segue sozinha a música que toca; clicar noutra do setlist abre ela pra preparar, sem mexer no que está no ar.
import { estado, api, acao, esc, cenaPorId, musicaPorId, emitir, ouvir, repertorio, temMudancaPendente, toast } from './base.js';
import { icone } from './icones.js';
import { htmlSync } from './sincronizar.js';
import { formatarTempo } from './comum.js';
import { mapaDa, tamanhoDe } from './mapa.js';
import { telaoEm } from './telao.js';
import { abrirLinha, editando, fecharEdicao, guardarAqui, linhaAberta } from './linha-do-tempo.js';
import * as T from './linha-telao.js';
import { comandoShow, podeControlar } from './reaper.js';
import { pintarPedaleira } from './painel-pedaleira.js';

const painel = document.getElementById('painel-show');
const $ = s => document.querySelector(s);
let ativa = false;
let preparando = false;   // a música aberta foi escolhida no setlist: não troca sozinha
let aoVivoAntes = null;   // música que estava no ar no último quadro
let opTelao = false;      // painel de operação: cenas ou telão
let maoTelao = null;      // { visual, vale }: telão escolhido na mão, até a próxima troca

const noAr = v => v?.ensaio?.musica ?? v?.musicaReaper ?? null;
const texto = (el, t) => { if (el.textContent !== t) el.textContent = t; };

// ---------- Setlist ----------
function htmlSetlist() {
  const { nome, recebido, dentro, fora } = repertorio();
  const linha = (m, n, item = {}) => `
    <button class="item-lista" data-musica="${esc(m.id)}" data-uid="${esc(item.pular ? '' : item.uid || '')}"${item.pular ? ' style="opacity:.55"' : ''}>
      <span class="item-nome">${n}${esc(m.nome)}<small>${esc([item.dur ? formatarTempo(item.dur).replace(/\.\d$/, '') : `${m.bpm} BPM`, m.cues.length ? '' : 'sem luz', item.pular ? 'pula' : '', item.fim === 'segue' ? 'emenda' : '', item.nota].filter(Boolean).join(' · '))}</small></span>
      <span class="chip-status" data-marca hidden></span>
    </button>`;
  return `
    <div class="sec-head"><span class="rotulo">${esc(recebido ? nome : 'Repertório')}</span></div>
    <div class="stack">${recebido
      ? dentro.map(({ m, item }, i) => linha(m, `${i + 1}. `, item)).join('') || '<div class="vazio">Esse setlist ainda está vazio no MI Playback.</div>'
      : fora.map((m, i) => linha(m, `${i + 1}. `)).join('')}</div>
    ${recebido && fora.length ? `<span class="rotulo">Fora do setlist</span><div class="stack">${fora.map(m => linha(m, '')).join('')}</div>` : ''}
    ${htmlSync()}`;
}

export function render() {
  painel.innerHTML = estado.dados.musicas.length ? htmlSetlist()
    : '<div class="aviso"><strong>Comece pelo repertório</strong>Abre o MI Playback Manager: o setlist dele aparece aqui sozinho. Também dá pra cadastrar na aba Músicas.</div>';
  abrirAlguma();
  renderOperacao();
  if (estado.vivo) aoVivo(estado.vivo);
}

/** Com a tela à mostra sempre há uma música aberta: a que está no ar ou a primeira do setlist. */
function abrirAlguma() {
  if (!ativa || linhaAberta() || !estado.dados?.musicas.length) return;
  preparando = false;
  abrirLinha(musicaPorId(noAr(estado.vivo))?.id || repertorio().dentro[0]?.m.id || estado.dados.musicas[0].id);
}

export function entrar() { ativa = true; if (estado.dados) { abrirAlguma(); renderOperacao(); if (estado.vivo) aoVivo(estado.vivo); } }
export function sair() { ativa = false; preparando = false; if (estado.dados) renderOperacao(); }

/** Abre uma música pra programar (vindo da aba Músicas): já com a primeira parte escolhida. */
export function programar(id) {
  preparando = id !== noAr(estado.vivo);
  abrirLinha(id, { editar: true });
  renderOperacao();
}

function seguirNoAr() {
  const id = noAr(estado.vivo);
  if (!musicaPorId(id)) return;
  preparando = false;
  abrirLinha(id);
  renderOperacao();
  aoVivo(estado.vivo);
}
// Acabou o ajuste que segurava a tela numa música que já passou: volta pra que está tocando
ouvir('edicao-fechada', () => { if (preparando === 'editando') seguirNoAr(); });

painel.addEventListener('click', e => {
  const b = e.target.closest('[data-musica]');
  if (!b) return;
  const id = b.dataset.musica;
  // Tudo parado: a música escolhida já fica pronta no Reaper. Tocando ou pausado, só pelo botão (abrir pra ver não pode mexer no show)
  if (b.dataset.uid && id !== noAr(estado.vivo) && podeControlar() && parado(estado.vivo) && !estado.vivo.ensaio) comandoShow(`selecionar-${b.dataset.uid}`);
  if (id === noAr(estado.vivo)) { seguirNoAr(); return; }
  preparando = true;
  abrirLinha(id);
  renderOperacao();
  aoVivo(estado.vivo);
});

// ---------- Controles do show no Reaper (pelo MI Playback) ----------
const parado = v => !v.reaper.tocando && !v.reaper.pausado;

$('#as-transporte').addEventListener('click', e => {
  const b = e.target.closest('[data-show]');
  const v = estado.vivo;
  if (!b || !v) return;
  b.blur();
  if (v.reaper.semControle) { toast(v.reaper.semControle, true); return; }
  comandoShow(b.dataset.show === 'play' ? (v.reaper.tocando ? 'pausar' : 'go') : b.dataset.show);
});

function pintarTransporte(v) {
  const r = v.reaper;
  const el = $('#as-transporte');
  const estadoPlay = r.tocando ? 'pausar' : r.pausado ? 'continuar' : 'play';
  const chave = `${estadoPlay}/${r.semControle}`;
  if (el._chave === chave) return;
  el._chave = chave;
  el.classList.toggle('sem', Boolean(r.semControle));
  const botao = k => el.querySelector(`[data-show="${k}"]`);
  const titulos = {
    play: { pausar: 'Pausa o show', continuar: 'Continua de onde pausou', play: 'Toca a música (de onde parou ou do começo)' }[estadoPlay],
    anterior: r.tocando ? 'Muda a próxima pra anterior (o show não para)' : 'Música anterior',
    proxima: r.tocando ? 'Muda qual vem depois (o show não para)' : 'Próxima música',
    comeco: 'Toca a música do começo', parar: 'Para o show (a luz e o telão apagam)'
  };
  for (const [k, t] of Object.entries(titulos)) { botao(k).title = r.semControle || t; botao(k).setAttribute('aria-label', t); }
  botao('play').innerHTML = `${icone(r.tocando ? 'pause' : 'play', 16)} ${{ pausar: 'Pausar', continuar: 'Continuar', play: 'Play' }[estadoPlay]}`;
  botao('parar').disabled = !r.semControle && parado(v);
}

/** Vendo outra música do setlist com o show andando: o botão põe ela como a próxima (ou pronta, na pausa). */
function pintarEscolher(v, viva, aberta) {
  const b = $('#tocar-esta');
  if (!b) return;
  const item = repertorio().dentro.find(x => x.m.id === aberta && x.item.uid && !x.item.pular)?.item;
  b.hidden = !item || !podeControlar() || Boolean(v.ensaio) || aberta === viva || (v.reaper.tocando && aberta === v.musicaProxima);
  b.dataset.uid = item?.uid || '';
  texto(b, v.reaper.tocando ? 'Tocar em seguida' : 'Deixar pronta');
}

// ---------- Operação: cenas ou telão na mão ----------
const musicaDaOperacao = () => musicaPorId(noAr(estado.vivo)) || musicaPorId(linhaAberta());

function renderOperacao() {
  const m = musicaDaOperacao();
  document.querySelectorAll('[data-op]').forEach(b => b.classList.toggle('active', (b.dataset.op === 'telao') === opTelao));
  $('#botoes-cena').hidden = opTelao && ativa;
  const el = $('#op-telao');
  el.hidden = !opTelao || !ativa;
  $('#op-abas').innerHTML = opTelao ? T.htmlAbas() : '';
  if (el.hidden || !m) return;
  const mapa = mapaDa(m);
  const rolagem = el.querySelector('.lt-minis')?.scrollLeft || 0;
  const qn = estado.vivo?.qn ?? 0;
  el.innerHTML = T.htmlEscolhas(m, maoTelao?.visual || T.visualEm(m, mapa, qn), maoTelao?.visual || null);
  el.querySelector('.lt-minis').scrollLeft = rolagem;
}
ouvir('previa-pronta', renderOperacao);

const trocaDoTelao = v => { const m = musicaPorId(noAr(v)); return m ? `${m.id}/${telaoEm(m, v.tempo)?.id ?? ''}` : ''; };

async function telaoNaMao(id) {
  const m = musicaDaOperacao();
  const v = estado.vivo;
  const visual = m && T.visualEscolhido(m, maoTelao?.visual || T.visualEm(m, mapaDa(m), v?.qn ?? 0), id);
  if (!visual) return;
  if (v.gravando) {
    const r = await acao('gravar-telao', { visual });
    if (r?.gravou) { toast(`Telão gravado: ${T.nomeDe(visual)}`); return; }
  }
  try {
    await api('POST', '/visual/api/estado', { naMao: visual });
    maoTelao = { visual, vale: trocaDoTelao(v) };
    renderOperacao();
  } catch (err) { toast(err.message, true); }
}

async function soltar() {
  maoTelao = null;
  await Promise.all([acao('soltar-mao'), api('POST', '/visual/api/estado', { reaplicar: true }).catch(() => {})]);
  renderOperacao();
}

async function guardar() {
  const v = estado.vivo;
  const texto = guardarAqui({ cena: v.naMao ? v.cena : undefined, visual: maoTelao?.visual });
  // Só solta a mão com o programa novo já no servidor: senão a luz de antes piscaria
  for (let i = 0; i < 60 && temMudancaPendente(); i++) await new Promise(r => setTimeout(r, 50));
  if (!temMudancaPendente()) await soltar();
  toast(texto);
}

$('#botoeira').addEventListener('click', e => {
  const op = e.target.closest('[data-op]');
  if (op) { opTelao = op.dataset.op === 'telao'; renderOperacao(); return; }
  const b = e.target.closest('#botoeira [data-l]');
  if (b?.dataset.l === 'telao') telaoNaMao(b.dataset.v);
  else if (b?.dataset.l === 'aba-telao') { T.trocarAba(b.dataset.v); renderOperacao(); }
});
$('#op-guardar').addEventListener('click', guardar);
$('#op-soltar').addEventListener('click', soltar);
$('#botoeira').addEventListener('change', async e => {
  if (e.target.dataset.l !== 'trazer-midia' || !e.target.files[0]) return;
  try { await telaoNaMao(await T.trazerMidia(e.target.files[0])); renderOperacao(); } catch (err) { toast(err.message, true); }
});

// ---------- Agora ----------
/** A próxima troca de luz ou telão; sem mais nenhuma, a próxima música. */
function aSeguir(v, m) {
  if (m && v.qn !== null) {
    const depois = lista => (lista || []).find(x => x.qn > v.qn + 0.01);
    const luz = depois(m.cues);
    const telao = depois(m.telao);
    const qn = Math.min(luz?.qn ?? Infinity, telao?.qn ?? Infinity);
    if (qn < Infinity) {
      const mapa = mapaDa(m);
      const nomes = [luz?.qn === qn ? cenaPorId(luz.cena)?.nome || 'Sem luz' : '', telao?.qn === qn ? `telão ${T.nomeDe(telao)}` : ''].filter(Boolean).join(' + ');
      const falta = tamanhoDe(mapa, v.qn, qn - v.qn, 'compassos');
      const unidade = falta > 1 ? 'compassos' : 'batidas';
      const n = Math.ceil((falta > 1 ? falta : tamanhoDe(mapa, v.qn, qn - v.qn, 'batidas')) - 0.02) || 1;
      return `A seguir: ${nomes} em ${n} ${n === 1 ? unidade.replace(/s$/, '') : unidade}`;
    }
  }
  const { dentro } = repertorio();
  const lista = dentro.filter(x => !x.item.pular);
  const i = lista.findIndex(x => x.m.id === m?.id);
  const proxima = musicaPorId(v.musicaProxima) || (m && i >= 0 ? lista[i + 1]?.m : null);
  return proxima && proxima !== m ? `A seguir: ${proxima.nome}` : '';
}

function pintarAgora(v) {
  const m = musicaPorId(noAr(v));
  const curto = t => formatarTempo(t).replace(/\.\d$/, '');
  const cena = cenaPorId(v.cena)?.nome || 'Sem luz';
  texto($('#as-nome'), m ? m.nome : v.reaper.regiao || 'Nenhuma música no ar');
  texto($('#as-detalhe'), m && v.compasso
    ? [v.parte, `compasso ${v.compasso.n}.${v.compasso.tempo}`, `${v.compasso.num}/${v.compasso.den}`, v.ensaio ? 'prévia' : v.reaper.tocando ? '' : v.reaper.pausado ? 'pausado' : 'parado'].filter(Boolean).join(' · ')
    : v.reaper.conectado ? 'Dá play no Reaper: a tela acompanha sozinha' : 'Clica numa música do setlist pra preparar');
  texto($('#as-tempo'), m && v.tempo !== null ? curto(Math.max(0, v.tempo)) : '');
  texto($('#as-falta'), m && v.tempo !== null ? `faltam ${curto(Math.max(0, mapaDa(m).dur - v.tempo))}` : '');
  texto($('#as-seguir'), aSeguir(v, m));

  const avisos = [
    v.gravando && ['grava', 'Gravando'],
    v.blackout && ['erro', 'Blackout ligado'],
    v.modo === 'manual' && ['', 'Manual: não segue o programa'],
    v.naMao && ['', 'Cena na mão até a próxima troca'],
    !v.reaper.conectado && !v.ensaio && ['erro', 'Reaper desconectado'],
    v.dmx.estado === 'erro' && ['erro', 'DMX com erro'],
    v.telaoAberto === false && ['telao', 'Telão fechado']
  ].filter(Boolean);
  const html = avisos.map(([tipo, t]) => (tipo === 'telao'
    ? `<button class="chip-status" data-abrir-telao title="Abre a janela do telão">${t} ↗</button>`
    : `<span class="chip-status${tipo ? ` ${tipo}` : ''}">${t}</span>`)).join('');
  if ($('#as-avisos')._html !== html) { $('#as-avisos')._html = html; $('#as-avisos').innerHTML = html; }

  $('#palco').dataset.agora = `Luz: ${cena}`;
  $('#telao-previa').dataset.agora = `Telão: ${v.telaoApagado && !v.ensaio ? (estado.dados.ajustes.telaoEspera ? `${T.nomeDe(estado.dados.ajustes.telaoEspera)}, show parado` : 'apagado, show parado') : maoTelao ? T.nomeDe(maoTelao.visual) : m ? T.nomeDe(telaoEm(m, v.tempo) || T.visualDaMusica(m)) : 'fora da música'}`;
}
$('#as-avisos').addEventListener('click', e => { if (e.target.closest('[data-abrir-telao]')) $('#abrir-telao').click(); });

export function aoVivo(v) {
  if (!ativa || !estado.dados) return;
  if (maoTelao && trocaDoTelao(v) !== maoTelao.vale) { maoTelao = null; if (opTelao) renderOperacao(); }

  const viva = musicaPorId(noAr(v))?.id ?? null;
  if (viva && viva !== aoVivoAntes) {
    aoVivoAntes = viva;
    if (viva === linhaAberta()) preparando = false;
    else if (!preparando) {
      if (editando()) preparando = 'editando'; // não arranca a tela no meio de um ajuste
      else { abrirLinha(viva); renderOperacao(); }
    }
  } else if (!viva) aoVivoAntes = null;

  // Os botões de luz e telão na mão são da operação manual (e do Gravar, que grava o que se toca neles)
  document.body.classList.toggle('na-mao', v.modo === 'manual' || v.gravando);
  pintarAgora(v);
  pintarTransporte(v);
  pintarPedaleira(v);
  const aberta = linhaAberta();
  const volta = $('#volta-no-ar');
  if (volta) volta.hidden = !viva || viva === aberta;
  if (volta && !volta.hidden) { texto(volta, '← No ar'); volta.title = `Volta pra ${musicaPorId(viva).nome}`; }
  pintarEscolher(v, viva, aberta);
  document.body.classList.toggle('vendo-no-ar', Boolean(viva) && viva === aberta); // o nome e o tempo já estão no alto
  $('#op-mao').hidden = !(v.naMao || maoTelao);
  $('#op-guardar').hidden = !viva || viva !== aberta || v.gravando;
  painel.querySelectorAll('[data-musica]').forEach(el => {
    const id = el.dataset.musica;
    if (id === aberta && !el.classList.contains('no-ar')) el.scrollIntoView({ block: 'nearest' });
    el.classList.toggle('no-ar', id === aberta);
    const marca = id === viva ? 'No ar' : id === v.musicaProxima ? 'A seguir' : '';
    const chip = el.querySelector('[data-marca]');
    chip.hidden = !marca;
    chip.classList.toggle('forte', id === viva);
    texto(chip, marca);
  });
}
document.getElementById('linha').addEventListener('click', e => {
  if (e.target.closest('#volta-no-ar')) { fecharEdicao(); seguirNoAr(); }
  const b = e.target.closest('#tocar-esta');
  if (b?.dataset.uid) comandoShow(`selecionar-${b.dataset.uid}`);
});
