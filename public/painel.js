// MI Painel ao vivo: operar a luz na mão, do iPad, do celular ou do próprio Mac.
// Cenas, ajuste ao vivo (cor/efeito/ritmo/intensidade por cima da cena, só onde você escolher)
// e os botões gerais do show. Tudo passa pelo mesmo motor do app.
import { estado, api, toast, esc, montarTitulos, cenaPorId, musicaPorId } from './base.js';
import { iniciarVisual, pararVisual } from './painel-visual.js';
import {
  CORES_LUZ, CORES_PALCO, EFEITOS, GRUPOS_EFEITO, RITMOS, camadaPadrao, corDaCena,
  formatarTempo, batidaAtual
} from './comum.js';

const $ = sel => document.querySelector(sel);

// O "pincel": o que um toque em cor/efeito/ritmo/intensidade aplica no alvo escolhido
const pincel = { corA: '#e8e3d1', corB: '#000000', efeito: 'fixo', ritmo: 1, intensidade: 1 };
let alvo = 'todos';
let slot = 1; // 1 = cor principal, 2 = cor 2 / fundo
let fonte = null;
let ultimoAjusteVisto = '';
let mexendoIntens = 0;
let mexendoMaster = 0;

// ---------- Servidor ----------
async function enviar(tipo, extra = {}) {
  try {
    return await api('POST', '/api/acao', { tipo, ...extra });
  } catch (err) {
    if (err.message === 'codigo') mostrarEntrar();
    else toast(err.message, true);
    return null;
  }
}

async function carregarDados() {
  const d = await api('GET', '/api/dados');
  estado.dados = d;
  estado.versao = d.versao;
  montar();
}

// ---------- Entrar ----------
function mostrarEntrar() {
  pararVisual();
  fonte?.close();
  fonte = null;
  $('#painel').hidden = true;
  $('#entrar').hidden = false;
  setTimeout(() => $('#codigo').focus(), 50);
}

$('#form-entrar').addEventListener('submit', async e => {
  e.preventDefault();
  try {
    await api('POST', '/api/entrar', { codigo: $('#codigo').value.trim().toUpperCase() });
    $('#codigo').value = '';
    iniciar();
  } catch (err) {
    toast(err.message, true);
    $('#codigo').select();
  }
});

// ---------- Montagem ----------
function alvos() {
  const { grupos, fixtures } = estado.dados.patch;
  return [
    { id: 'todos', nome: 'Todos' },
    ...grupos.map(g => ({ id: g.id, nome: g.nome })),
    ...fixtures.map(f => ({ id: `fx:${f.id}`, nome: f.nome }))
  ];
}

function montarCenas() {
  $('#p-cenas').innerHTML = estado.dados.cenas.map(c => `
    <button class="botao-cena" data-cena="${esc(c.id)}">
      <span class="topo"><span></span><span class="bolinha" style="background:${corDaCena(c)}"></span></span>
      <strong>${esc(c.nome)}</strong>
    </button>`).join('') || '<div class="vazio">Nenhuma cena ainda.</div>';
}

function montarOnde() {
  if (!alvos().some(a => a.id === alvo)) alvo = 'todos';
  const ajustes = estado.vivo?.ajustes || [];
  $('#p-onde').innerHTML = alvos().map(a => {
    const aj = ajustes.find(x => x.alvo === a.id);
    return `<button class="chip-btn${a.id === alvo ? ' active' : ''}" data-alvo="${esc(a.id)}">${esc(a.nome)}${aj ? `<i class="tem" style="background:${corDaCena({ camadas: [aj] })}"></i>` : ''}</button>`;
  }).join('');
  $('#p-qtd-ajustes').textContent = ajustes.length ? `· ${ajustes.length} ativo${ajustes.length === 1 ? '' : 's'}` : '';
}

function montarCores() {
  const atual = slot === 1 ? pincel.corA : pincel.corB;
  const linha = (nome, cores) => cores.length ? `
    <span class="rotulo rotulo-mini mudo">${nome}</span>
    <div class="swatches-escolha">${cores.map(c => `<button class="swatch${c.hex === '#000000' ? ' apagado' : ''}${c.hex === atual ? ' active' : ''}" style="background:${c.hex}" data-cor="${c.hex}" title="${esc(c.nome)}"></button>`).join('')}</div>` : '';
  $('#p-cores').innerHTML = linha('Manual', CORES_LUZ) + linha('Palco', CORES_PALCO) + linha('Suas cores', estado.dados.cores || []);
  document.querySelectorAll('#p-slot button').forEach(b => b.classList.toggle('active', Number(b.dataset.slot) === slot));
}

function montarEfeitos() {
  $('#p-efeitos').innerHTML = GRUPOS_EFEITO.flatMap(g =>
    Object.entries(EFEITOS).filter(([, e]) => e.grupo === g.id)
      .map(([id, e]) => `<button class="chip-btn${id === pincel.efeito ? ' active' : ''}" data-efeito="${id}" title="${esc(e.desc)}">${e.nome}</button>`)
  ).join('');
  const parado = EFEITOS[pincel.efeito]?.campos.includes('parado');
  const ritmos = parado ? [{ v: 0, nome: 'Parado' }, ...RITMOS] : RITMOS;
  $('#p-ritmos').innerHTML = ritmos.map(r => `<button class="chip-btn${r.v === pincel.ritmo ? ' active' : ''}" data-ritmo="${r.v}">${r.nome}</button>`).join('');
}

function montarIntensidade() {
  if (Date.now() - mexendoIntens < 800) return;
  $('#p-intens').value = pincel.intensidade;
  $('#p-intens-valor').textContent = `${Math.round(pincel.intensidade * 100)}%`;
}

function montar() {
  montarCenas();
  montarOnde();
  montarCores();
  montarEfeitos();
  montarIntensidade();
  if (estado.vivo) atualizar(estado.vivo);
}

// ---------- Pincel → camada ----------
function pincelDoAjuste() {
  const aj = (estado.vivo?.ajustes || []).find(x => x.alvo === alvo);
  if (!aj) return false;
  Object.assign(pincel, {
    corA: aj.corA,
    corB: aj.corB,
    efeito: aj.efeito,
    ritmo: aj.ritmo,
    intensidade: aj.intensidade
  });
  return true;
}

function camadaDoPincel() {
  const ef = EFEITOS[pincel.efeito] || EFEITOS.fixo;
  const c = camadaPadrao({
    efeito: pincel.efeito,
    corA: pincel.corA,
    corB: pincel.corB,
    cores: [pincel.corA, pincel.corB],
    ritmo: pincel.ritmo <= 0 && !ef.campos.includes('parado') ? 1 : pincel.ritmo,
    intensidade: pincel.intensidade
  });
  // Com uma cor de fundo escolhida, ela aparece um pouco onde a principal não está
  if (ef.campos.includes('fundo') && pincel.corB !== '#000000') c.fundo = 0.3;
  return c;
}

let envioPendente = null;
function aplicar() {
  // Junta toques rápidos (arrastar a intensidade) num envio por quadro
  if (envioPendente) return;
  envioPendente = requestAnimationFrame(async () => {
    envioPendente = null;
    await enviar('ajuste', { alvo, camada: camadaDoPincel() });
  });
}

// ---------- Ao vivo ----------
function status(el, classe, titulo) {
  el.querySelector('.ponto').className = `ponto ${classe}`;
  el.title = titulo;
}

function atualizar(v) {
  const m = musicaPorId(v.musica);
  const cena = cenaPorId(v.cena);
  $('#p-musica').textContent = m ? m.nome : v.reaper.regiao ? `${v.reaper.regiao} (sem música)` : 'Nenhuma música';
  const partes = [cena ? cena.nome : 'Sem cena'];
  if (v.tempo !== null && m && v.musicaReaper === m.id) {
    partes.push(formatarTempo(v.tempo));
    if (v.compasso) partes.push(`comp. ${v.compasso.n}.${v.compasso.tempo}`);
  }
  if (v.ajustes?.length) partes.push(`+ ${v.ajustes.length} ajuste${v.ajustes.length === 1 ? '' : 's'}`);
  $('#p-detalhe').textContent = partes.join(' · ');

  const { tempos, tempo } = batidaAtual(v);
  if ($('#p-batida').children.length !== tempos) $('#p-batida').innerHTML = '<i></i>'.repeat(tempos);
  document.querySelectorAll('#p-batida i').forEach((i, k) => i.classList.toggle('on', k === tempo && (v.beat % 1 + 1) % 1 < 0.5));
  $('#p-bpm').textContent = `${Math.round(v.bpm * 10) / 10} BPM`;
  document.querySelectorAll('#p-modo button').forEach(b => b.classList.toggle('active', b.dataset.modo === v.modo));
  status($('#p-reaper'), v.reaper.tocando ? 'on' : v.reaper.conectado ? 'meio' : '', v.reaper.conectado ? 'Reaper conectado' : 'Reaper desligado');
  status($('#p-dmx'), v.dmx.estado === 'enviando' ? 'on' : v.dmx.estado === 'erro' ? 'erro' : '', v.dmx.estado === 'enviando' ? 'Luz saindo' : (v.dmx.erro || 'Sem interface'));

  document.querySelectorAll('[data-cena]').forEach(b => {
    const noAr = b.dataset.cena === v.cena;
    b.classList.toggle('no-ar', noAr);
    b.classList.toggle('em-fade', noAr && v.emFade);
  });
  $('#p-blackout').classList.toggle('active', v.blackout);
  document.querySelectorAll('[data-segurar]').forEach(b => b.classList.toggle('active', Boolean(v[b.dataset.segurar])));

  if (Date.now() - mexendoMaster > 800) pintarFader(v.master);

  // Ajustes mudaram (aqui ou noutro aparelho): marca os alvos e acompanha o do alvo escolhido
  const chave = JSON.stringify(v.ajustes || []);
  if (chave !== ultimoAjusteVisto) {
    ultimoAjusteVisto = chave;
    montarOnde();
    if (Date.now() - mexendoIntens > 800 && pincelDoAjuste()) {
      montarCores();
      montarEfeitos();
      montarIntensidade();
    }
  }
}

let falhas = 0;
function conectar() {
  fonte?.close();
  fonte = new EventSource('/api/ao-vivo');
  fonte.onmessage = e => {
    falhas = 0;
    $('#p-offline').hidden = true;
    const v = JSON.parse(e.data);
    estado.vivo = v;
    if (v.versao > estado.versao) {
      estado.versao = v.versao;
      carregarDados().catch(() => {}); // cenas/cores mudaram no Mac
    }
    atualizar(v);
  };
  fonte.onerror = async () => {
    $('#p-offline').hidden = false;
    if (++falhas === 3) {
      // Pode ser o código que mudou no Mac
      try { await api('GET', '/api/dados'); } catch (err) { if (err.message === 'codigo') mostrarEntrar(); }
    }
  };
}

// ---------- Toques ----------
document.addEventListener('click', e => {
  const t = e.target.closest('button');
  if (!t || t.disabled) return;
  if (t.dataset.cena) { enviar('cena', { id: t.dataset.cena }); return; }
  if (t.dataset.modo) { enviar(t.dataset.modo); return; }
  if (t.dataset.acao) { enviar(t.dataset.acao); return; }
  if (t.dataset.alvo) {
    alvo = t.dataset.alvo;
    pincelDoAjuste(); // se esse alvo já tem ajuste, o pincel mostra o dele
    montarOnde();
    montarCores();
    montarEfeitos();
    montarIntensidade();
    return;
  }
  if (t.dataset.slot) { slot = Number(t.dataset.slot); montarCores(); return; }
  if (t.dataset.cor) {
    pincel[slot === 1 ? 'corA' : 'corB'] = t.dataset.cor;
    montarCores();
    aplicar();
    return;
  }
  if (t.dataset.efeito) {
    pincel.efeito = t.dataset.efeito;
    if (pincel.ritmo <= 0 && !EFEITOS[pincel.efeito].campos.includes('parado')) pincel.ritmo = 1;
    montarEfeitos();
    aplicar();
    return;
  }
  if (t.dataset.ritmo !== undefined) {
    pincel.ritmo = Number(t.dataset.ritmo);
    montarEfeitos();
    aplicar();
    return;
  }
  switch (t.dataset.a) {
    case 'soltar-este': enviar('soltar', { alvo }); break;
    case 'soltar-tudo': enviar('soltar'); break;
    case 'salvar':
      if (!estado.vivo?.ajustes?.length) { toast('Nenhum ajuste no ar pra salvar'); return; }
      $('#p-modal').classList.add('active');
      setTimeout(() => $('#p-nome-cena').focus(), 50);
      break;
    case 'fechar-modal': $('#p-modal').classList.remove('active'); break;
  }
});

$('#p-intens').addEventListener('input', e => {
  mexendoIntens = Date.now();
  pincel.intensidade = Number(e.target.value);
  $('#p-intens-valor').textContent = `${Math.round(pincel.intensidade * 100)}%`;
  aplicar();
});

$('#p-form-salvar').addEventListener('submit', async e => {
  e.preventDefault();
  const r = await enviar('salvar-ajustes', { nome: $('#p-nome-cena').value });
  if (r) {
    toast(`Cena salva: ${r.nome}`);
    $('#p-nome-cena').value = '';
    $('#p-modal').classList.remove('active');
  }
});

// Flash e strobo: valem enquanto o dedo está no botão
document.querySelectorAll('[data-segurar]').forEach(b => {
  const tipo = b.dataset.segurar;
  let preso = false;
  const soltar = () => { if (preso) { preso = false; enviar(tipo, { valor: false }); } };
  b.addEventListener('pointerdown', e => { e.preventDefault(); preso = true; b.setPointerCapture(e.pointerId); enviar(tipo, { valor: true }); });
  b.addEventListener('pointerup', soltar);
  b.addEventListener('pointercancel', soltar);
  b.addEventListener('lostpointercapture', soltar);
  b.addEventListener('contextmenu', e => e.preventDefault());
});

// Master: fader grande (em pé ou deitado, conforme a tela)
const fader = $('#p-fader');
function pintarFader(v) {
  fader.style.setProperty('--v', `${Math.round(v * 100)}%`);
  fader.setAttribute('aria-valuenow', String(Math.round(v * 100)));
  $('#p-master-valor').textContent = `${Math.round(v * 100)}%`;
}
let masterPendente = null;
function moverFader(e) {
  const r = fader.getBoundingClientRect();
  const deitado = r.width > r.height;
  const v = Math.max(0, Math.min(1, deitado ? (e.clientX - r.left) / r.width : 1 - (e.clientY - r.top) / r.height));
  mexendoMaster = Date.now();
  pintarFader(v);
  if (masterPendente === null) requestAnimationFrame(() => { enviar('master', { valor: masterPendente }); masterPendente = null; });
  masterPendente = v;
}
fader.addEventListener('pointerdown', e => { e.preventDefault(); fader.setPointerCapture(e.pointerId); moverFader(e); });
fader.addEventListener('pointermove', e => { if (fader.hasPointerCapture(e.pointerId)) moverFader(e); });

// ---------- Início ----------
async function iniciar() {
  montarTitulos();
  try {
    await carregarDados();
  } catch (err) {
    if (err.message === 'codigo') { mostrarEntrar(); return; }
    $('#painel').hidden = false;
    $('#p-offline').hidden = false;
    setTimeout(iniciar, 3000);
    return;
  }
  $('#entrar').hidden = true;
  $('#painel').hidden = false;
  conectar();
  iniciarVisual();
}
iniciar();
