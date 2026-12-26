// Ajustes → Pedaleira: por onde o MIDI sai e a lista de presets da GP-200.
import { api, esc, estado, novoId, salvar, temMudancaPendente } from './base.js';
import { icone } from './icones.js';
import { nomeDoPatch, numeroDoPatch } from './gp200.js';
import { corDoPreset, mandarPreset, presets, situacao } from './pedaleira.js';

const painel = document.getElementById('painel-ajustes');
let saidas = [];
const abertos = new Set(); // presets com os nomes dos CTRL e knobs à vista

async function buscarSaidas() {
  try { ({ saidas } = await api('GET', '/api/pedaleira/saidas')); } catch { saidas = []; }
  pintar();
}
export function entrar() { buscarSaidas(); }

const opcoes = (atual, outra) => `<option value="">Nenhuma</option>${saidas.filter(s => s !== outra || s === atual).map(s => `<option value="${esc(s)}"${s === atual ? ' selected' : ''}>${esc(s)}</option>`).join('')}${atual && !saidas.includes(atual) ? `<option value="${esc(atual)}" selected>${esc(atual)} (fora do ar)</option>` : ''}`;

function htmlPreset(p) {
  const nome = (campo, i, rotulo) => `<input class="campo sm" data-p="${campo}" data-i="${i}" value="${esc(p[campo][i])}" placeholder="${rotulo}" aria-label="O que o ${rotulo} faz em ${esc(p.nome)}" maxlength="40" />`;
  const aberto = abertos.has(p.id);
  return `<div class="ped-preset" data-preset="${esc(p.id)}">
    <span class="bolinha" style="background:${corDoPreset(p.id)}"></span>
    <input class="campo sm" data-p="nome" value="${esc(p.nome)}" aria-label="Nome do preset" maxlength="40" />
    <input class="campo sm ped-patch${p.patch ? '' : ' invalido'}" data-p="patch" value="${p.patch || ''}" placeholder="01-A" aria-label="Patch na GP-200, de 01-A a 64-D" title="Como aparece na pedaleira: de 01-A a 64-D" maxlength="5" spellcheck="false" />
    <span class="row" style="gap:0">
      <button class="btn secundario sm" data-p="testar" title="Manda esse patch pra pedaleira agora">Testar</button>
      <button class="btn fantasma icone-so" data-p="nomes" title="O que os CTRL e knobs fazem nesse preset" aria-label="Nomes dos CTRL e knobs" aria-expanded="${aberto}">${icone(aberto ? 'chevron-up' : 'chevron-down', 14)}</button>
      <button class="btn fantasma icone-so" data-p="apagar" title="Apagar o preset daqui (na pedaleira ele fica)" aria-label="Apagar">${icone('trash', 14)}</button>
    </span>
    <div class="ped-nomes"${aberto ? '' : ' hidden'}>${[1, 2, 3, 4].map((n, i) => nome('ctrl', i, `CTRL ${n}`)).join('')}${[1, 2, 3].map((n, i) => nome('knobs', i, `Knob ${n}`)).join('')}</div>
  </div>`;
}

function dentro() {
  const a = estado.dados.ajustes.pedaleira;
  const s = situacao(estado.vivo?.pedaleira);
  const ms = (campo, valor, max, rotulo) => `<label class="campo-rotulado"><span class="rotulo rotulo-mini">${rotulo}</span><input class="campo sm" type="number" min="0" max="${max}" step="1" data-p="${campo}" value="${valor}" /></label>`;
  return `
    <div class="sec-head"><span class="rotulo">Pedaleira · Valeton GP-200</span><i class="ponto ${s.classe}" id="ped-ponto"></i></div>
    <p class="dica" id="ped-texto">${esc(s.texto)}</p>
    <label class="check"><input type="checkbox" data-p="ativa"${a.ativa ? ' checked' : ''} /><span>Automação<br><span class="dica">Manda as trocas e os toques da linha do tempo junto com a música.</span></span></label>
    <div class="ped-saidas">
      <label class="campo-rotulado"><span class="rotulo">Saída principal</span><select class="campo sm" data-p="saida">${opcoes(a.saida, a.reserva)}</select></label>
      ${ms('antecipacao', a.antecipacao, 1000, 'Adiantar (ms)')}
      <label class="campo-rotulado"><span class="rotulo">Reserva</span><select class="campo sm" data-p="reserva">${opcoes(a.reserva, a.saida)}</select></label>
      ${ms('antecipacaoReserva', a.antecipacaoReserva, 1000, 'Adiantar (ms)')}
    </div>
    <div class="row quebra" style="align-items:flex-end; gap:10px">
      <label class="campo-rotulado"><span class="rotulo rotulo-mini">Canal MIDI</span><select class="campo sm" data-p="canal">${Array.from({ length: 16 }, (_, i) => `<option${a.canal === i + 1 ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>
      ${ms('espera', a.espera, 2000, 'Espera do patch (ms)')}
      <button class="btn fantasma sm" data-p="procurar">${icone('refresh-cw', 13)} Procurar saídas</button>
    </div>
    <p class="dica">Sugestão: dongle USB na principal e Bluetooth na reserva. Se a principal sumir, a reserva assume sozinha. O Bluetooth se liga no Mac em <em>Configuração de Áudio e MIDI → Estúdio MIDI → Bluetooth</em>. A <strong>espera</strong> é o tempo da pedaleira carregar o patch antes de receber um toque. Deixa muda a faixa MIDI da pedaleira no Reaper, pra ela não receber tudo em dobro.</p>
    <div class="sec-head"><span class="rotulo">Presets</span><button class="btn secundario sm" data-p="novo">${icone('plus', 13)} Novo</button></div>
    <div class="stack">${presets().map(htmlPreset).join('') || '<div class="dica">Cada preset tem um nome seu e o patch dele na pedaleira (01-A a 64-D). São eles que entram na linha do tempo.</div>'}</div>`;
}
export const html = () => `<section class="card" id="aj-pedaleira">${dentro()}</section>`;
function pintar() {
  const el = document.getElementById('aj-pedaleira');
  if (el && !el.contains(document.activeElement?.matches('input, select') ? document.activeElement : null)) el.innerHTML = dentro();
}

export function aoVivo(v) {
  const t = document.getElementById('ped-texto');
  if (!t) return;
  const s = situacao(v.pedaleira);
  if (t.textContent !== s.texto) t.textContent = s.texto;
  document.getElementById('ped-ponto').className = `ponto ${s.classe}`;
}

/** O patch livre depois do último da lista. */
function proximoPatch() {
  const usados = new Set(presets().map(p => numeroDoPatch(p.patch)));
  let n = (numeroDoPatch(presets().at(-1)?.patch) ?? -1) + 1;
  while (usados.has(n)) n++;
  return n <= 255 ? nomeDoPatch(n) : null;
}
const presetDe = el => presets().find(p => p.id === el.closest('[data-preset]')?.dataset.preset);

painel.addEventListener('change', e => {
  const el = e.target;
  const campo = el.dataset.p;
  if (!campo) return;
  const p = presetDe(el);
  if (p) {
    if (campo === 'nome') { p.nome = el.value.trim() || p.nome; el.value = p.nome; }
    else if (campo === 'patch') {
      const n = numeroDoPatch(el.value);
      p.patch = n === null ? null : nomeDoPatch(n);
      if (p.patch) el.value = p.patch;
      el.classList.toggle('invalido', !p.patch);
    } else p[campo][Number(el.dataset.i)] = el.value.trim();
    salvar('pedaleira', 0);
    return;
  }
  const a = estado.dados.ajustes.pedaleira;
  if (campo === 'ativa') a.ativa = el.checked;
  else if (campo === 'saida' || campo === 'reserva') a[campo] = el.value || null;
  else {
    const n = Math.round(Number(el.value));
    const max = Number(el.max) || 16;
    if (el.value === '' || !Number.isFinite(n)) { el.value = a[campo]; return; }
    a[campo] = Math.max(campo === 'canal' ? 1 : 0, Math.min(max, n));
    el.value = a[campo];
  }
  salvar('ajustes', 0);
  if (campo === 'saida' || campo === 'reserva') { el.blur(); pintar(); } // a escolhida numa sai da lista da outra
});

painel.addEventListener('click', async e => {
  const b = e.target.closest('button[data-p]');
  if (!b) return;
  const p = presetDe(b);
  switch (b.dataset.p) {
    case 'procurar': await buscarSaidas(); return;
    case 'novo': {
      const novo = { id: novoId(), nome: `Preset ${presets().length + 1}`, patch: proximoPatch(), ctrl: ['', '', '', ''], knobs: ['', '', ''] };
      presets().push(novo);
      salvar('pedaleira', 0);
      b.blur();
      pintar();
      painel.querySelector(`[data-preset="${novo.id}"] [data-p="nome"]`)?.select();
      return;
    }
    case 'testar': b.blur(); await gravado(); mandarPreset(p.id); return;
    case 'nomes':
      if (!abertos.delete(p.id)) abertos.add(p.id);
      b.blur();
      pintar();
      return;
    case 'apagar': {
      const onde = estado.dados.musicas.filter(m => m.patches?.some(x => x.preset === p.id));
      if (onde.length && !confirm(`Apagar “${p.nome}”?\n\nEle está em ${onde.length === 1 ? `“${onde[0].nome}”` : `${onde.length} músicas`}. As trocas ficam marcadas na linha do tempo, mas nada é mandado até você escolher outro.`)) return;
      estado.dados.pedaleira.splice(presets().indexOf(p), 1);
      salvar('pedaleira', 0);
      b.blur();
      pintar();
    }
  }
});
/** O Testar usa o preset que está no servidor: espera o que acabou de ser digitado chegar lá. */
async function gravado() {
  for (let i = 0; i < 60 && temMudancaPendente(); i++) await new Promise(r => setTimeout(r, 25));
}
