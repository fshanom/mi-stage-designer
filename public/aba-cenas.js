// Aba Cenas: a lista (que também é a ordem da botoeira), a paleta de cores e o editor de camadas.
import { estado, salvar, acao, esc, novoId, cenaPorId, grupoNome, emitir, toast } from './base.js';
import { icone } from './icones.js';
import {
  CORES_LUZ, CORES_PALCO, EFEITOS, GRUPOS_EFEITO, RITMOS, camadaPadrao, corDaCena, hexNaLuz, lerCor,
  refletoresDoAlvo
} from './comum.js';

const slotSel = new Map(); // `${cenaId}:${camada}` → slot escolhido ('corA', 'corB', 'cores.2'…)

const ESPACIAIS = new Set(['respirar', 'pulso', 'perseguir', 'encher', 'alternar', 'onda', 'ciclo', 'gradiente', 'sorteio', 'arcoiris', 'faiscas', 'tremular', 'relampago']);
const ROTULO_B = { pulso: 'Fundo', perseguir: 'Fundo', encher: 'Fundo', faiscas: 'Fundo', relampago: 'Fundo', alternar: 'B', onda: 'B', tremular: 'Cor 2' };
const ROTULO_FUNDO = { respirar: 'Mínimo', tremular: 'Mínimo' };
const ROTULO_ESPALHAR = { gradiente: 'Quanto do degradê cabe nas células', arcoiris: 'Quanto do arco-íris cabe nas células' };
const MAX_CORES = 8;

const minhasCores = () => estado.dados.cores || [];

function mudou() {
  salvar('cenas', 120); // curto: a prévia ao vivo responde rápido
  emitir('mudou-cenas');
}

// ---------- Slots de cor de uma camada ----------
const usaLista = c => EFEITOS[c.efeito]?.campos.includes('cores');

function slotsDaCamada(c) {
  const ef = EFEITOS[c.efeito] || EFEITOS.fixo;
  if (usaLista(c)) return c.cores.map((hex, k) => ({ slot: `cores.${k}`, rotulo: String(k + 1), hex }));
  const s = [];
  if (ef.campos.includes('corA')) s.push({ slot: 'corA', rotulo: ef.campos.includes('corB') ? 'A' : 'Cor', hex: c.corA });
  if (ef.campos.includes('corB')) s.push({ slot: 'corB', rotulo: ROTULO_B[c.efeito] || 'B', hex: c.corB });
  return s;
}

function slotAtual(cena, i) {
  const slots = slotsDaCamada(cena.camadas[i]);
  const sel = slotSel.get(`${cena.id}:${i}`);
  return slots.find(s => s.slot === sel) || slots[0] || null;
}

function lerSlot(c, slot) {
  if (slot.startsWith('cores.')) return c.cores[Number(slot.slice(6))];
  return c[slot];
}
function gravarSlot(c, slot, hex) {
  if (slot.startsWith('cores.')) c.cores[Number(slot.slice(6))] = hex;
  else c[slot] = hex;
}

// ---------- Pedaços de HTML ----------
function swatch(c, ativo, extra) {
  return `<button class="swatch${c.hex === '#000000' ? ' apagado' : ''}${ativo ? ' active' : ''}" style="background:${c.hex}" title="${esc(c.nome)}${c.desc ? ` · ${esc(c.desc)}` : ''} · ${c.hex}" data-hex="${c.hex}" ${extra}></button>`;
}

function seletorCor(cena, i) {
  const c = cena.camadas[i];
  const slots = slotsDaCamada(c);
  if (!slots.length) return '';
  const atual = slotAtual(cena, i);
  const hex = atual.hex;
  const lista = usaLista(c);
  const grupo = (nome, cores) => cores.length ? `
    <div class="paleta-linha">
      <span class="rotulo rotulo-mini">${nome}</span>
      <div class="swatches-escolha">${cores.map(x => swatch(x, x.hex === hex, `data-a="cor" data-i="${i}"`)).join('')}</div>
    </div>` : '';
  return `
    <div class="campo-rotulado">
      <span class="rotulo">${lista ? 'Cores (na ordem)' : 'Cores'}</span>
      <div class="slots">
        ${slots.map(s => `<button class="slot${s.slot === atual.slot ? ' active' : ''}" data-a="slot" data-i="${i}" data-slot="${s.slot}" title="Editar essa cor"><i style="background:${s.hex}"></i>${esc(s.rotulo)}</button>`).join('')}
        ${lista && c.cores.length < MAX_CORES ? `<button class="slot mais" data-a="cor-mais" data-i="${i}" title="Mais uma cor na lista">${icone('plus', 12)}</button>` : ''}
      </div>
      <div class="seletor-cor" data-seletor="${i}">
        ${grupo('Manual', CORES_LUZ)}
        ${grupo('Palco', CORES_PALCO)}
        ${grupo('Suas cores', minhasCores())}
        <div class="cor-codigo">
          <label class="swatch-livre" title="Escolher no seletor de cores do Mac">
            <span class="swatch atual" style="background:${hex}"></span>
            <input type="color" value="${hex}" data-c="cor" data-i="${i}" />
          </label>
          <input class="campo sm hex" value="${hex}" data-c="hex" data-i="${i}" spellcheck="false" autocomplete="off" title="Código da cor: #e8e3d1, #abc, rgb(232, 227, 209) ou 232 227 209" />
          <span class="na-luz" title="Como essa cor sai no refletor (a intensidade da camada define o brilho)"><i style="background:${hexNaLuz(hex)}"></i>na luz</span>
          <button class="btn fantasma sm icone-so" data-a="guardar-cor" data-i="${i}" title="Guardar na sua paleta">${icone('plus', 13)}</button>
        </div>
        ${lista ? `
          <div class="row">
            <button class="btn fantasma sm icone-so" data-a="cor-mover" data-v="-1" data-i="${i}" title="Mover pra antes na lista" ${atual.slot === 'cores.0' ? 'disabled' : ''}>${icone('chevron-left', 14)}</button>
            <button class="btn fantasma sm icone-so" data-a="cor-mover" data-v="1" data-i="${i}" title="Mover pra depois na lista" ${atual.slot === `cores.${c.cores.length - 1}` ? 'disabled' : ''}>${icone('chevron-right', 14)}</button>
            <span class="cresce"></span>
            <button class="btn perigo sm" data-a="cor-tirar" data-i="${i}" ${c.cores.length <= 2 ? 'disabled title="A lista precisa de pelo menos 2 cores"' : ''}>${icone('x', 13)} Tirar</button>
          </div>` : ''}
      </div>
    </div>`;
}

function slider(rotulo, campo, i, valor, min, max, passo, formato) {
  return `
    <div class="slider-item">
      <div class="slider-label"><span>${rotulo}</span><span data-valor="${campo}-${i}">${formato(valor)}</span></div>
      <input type="range" min="${min}" max="${max}" step="${passo}" value="${valor}" data-c="${campo}" data-i="${i}" data-n />
    </div>`;
}

const pct = v => `${Math.round(v * 100)}%`;
const FORMATOS = {
  intensidade: pct, fundo: pct, espalhar: pct, densidade: pct, duracao: pct, saturacao: pct,
  transicao: v => (Number(v) === 0 ? 'corte seco' : pct(v)),
  rastro: v => (Number(v) === 0 ? 'só a cabeça' : `${v} célula${Number(v) === 1 ? '' : 's'}`),
  fade: v => (Number(v) === 0 ? 'corte seco' : `${Number(v).toFixed(1)} s`)
};

function alternador(campo, i, valor, opcoes) {
  return `<div class="alternador cheio">${opcoes.map(([v, nome]) => `<button data-a="opcao" data-campo="${campo}" data-i="${i}" data-v="${v}" class="${String(valor) === String(v) ? 'active' : ''}">${nome}</button>`).join('')}</div>`;
}

function htmlCamada(cena, i) {
  const c = cena.camadas[i];
  const total = cena.camadas.length;
  const ef = EFEITOS[c.efeito] || EFEITOS.fixo;
  const tem = campo => ef.campos.includes(campo);
  const grupos = estado.dados.patch.grupos;
  const fixtures = estado.dados.patch.fixtures;
  const ehRefletor = c.alvo.startsWith('fx:');
  const alvoExiste = c.alvo === 'todos' || grupos.some(g => g.id === c.alvo) || (ehRefletor && fixtures.some(f => `fx:${f.id}` === c.alvo));
  const qtdAlvo = refletoresDoAlvo(c.alvo, fixtures).length;
  const ritmos = tem('parado') ? [{ v: 0, nome: 'Parado' }, ...RITMOS] : RITMOS;
  return `
    <section class="card camada" data-camada="${i}">
      <div class="camada-head">
        <span class="rotulo forte">Camada ${i + 1} · ${esc(grupoNome(c.alvo))} · ${ef.nome}</span>
        <button class="btn fantasma" data-a="camada-subir" data-i="${i}" title="Subir" ${i === 0 ? 'disabled' : ''}>${icone('chevron-up', 14)}</button>
        <button class="btn fantasma" data-a="camada-descer" data-i="${i}" title="Descer" ${i === total - 1 ? 'disabled' : ''}>${icone('chevron-down', 14)}</button>
        <button class="btn fantasma" data-a="camada-apagar" data-i="${i}" title="Tirar a camada">${icone('x', 14)}</button>
      </div>

      <label class="campo-rotulado"><span class="rotulo">Onde</span>
        <select class="campo sm" data-c="alvo" data-i="${i}">
          <option value="todos"${c.alvo === 'todos' ? ' selected' : ''}>Todos os refletores</option>
          ${grupos.length ? `<optgroup label="Grupos">${grupos.map(g => `<option value="${esc(g.id)}"${c.alvo === g.id ? ' selected' : ''}>${esc(g.nome)}</option>`).join('')}</optgroup>` : ''}
          ${fixtures.length ? `<optgroup label="Um refletor só">${fixtures.map(f => `<option value="fx:${esc(f.id)}"${c.alvo === `fx:${f.id}` ? ' selected' : ''}>${esc(f.nome)}</option>`).join('')}</optgroup>` : ''}
          ${!alvoExiste ? `<option value="${esc(c.alvo)}" selected>${ehRefletor ? 'Refletor apagado' : 'Grupo apagado'} (não acende nada)</option>` : ''}
        </select>
      </label>
      ${qtdAlvo > 1 ? `
        <button class="btn fantasma sm alinhar-inicio" data-a="separar" data-i="${i}" title="Troca essa camada por ${qtdAlvo} camadas iguais, uma pra cada refletor, pra você ajustar cada um">
          ${icone('layers', 13)} Separar em ${qtdAlvo} camadas, uma por refletor
        </button>` : ''}

      <div class="campo-rotulado"><span class="rotulo">Efeito</span>
        ${GRUPOS_EFEITO.map(g => `
          <div class="efeitos-grupo">
            <span class="rotulo rotulo-mini">${g.nome}</span>
            <div class="chips">
              ${Object.entries(EFEITOS).filter(([, e]) => e.grupo === g.id).map(([id, e]) => `<button class="chip-btn${id === c.efeito ? ' active' : ''}" data-a="efeito" data-i="${i}" data-v="${id}" title="${esc(e.desc)}">${e.nome}</button>`).join('')}
            </div>
          </div>`).join('')}
        <span class="dica">${esc(ef.desc)}</span>
      </div>

      ${seletorCor(cena, i)}

      ${tem('ritmo') ? `
        <div class="campo-rotulado"><span class="rotulo">Ritmo (um ciclo a cada)</span>
          <div class="chips">${ritmos.map(r => `<button class="chip-btn${r.v === c.ritmo ? ' active' : ''}" data-a="opcao" data-campo="ritmo" data-i="${i}" data-v="${r.v}">${r.nome}</button>`).join('')}</div>
        </div>` : ''}

      ${slider('Intensidade', 'intensidade', i, c.intensidade, 0, 1, 0.01, pct)}
      ${tem('fundo') ? slider(ROTULO_FUNDO[c.efeito] || 'Brilho do fundo', 'fundo', i, c.fundo, 0, 1, 0.01, pct) : ''}
      ${tem('transicao') ? slider('Passagem entre as cores', 'transicao', i, c.transicao, 0, 1, 0.05, FORMATOS.transicao) : ''}
      ${tem('espalhar') ? slider(ROTULO_ESPALHAR[c.efeito] || 'Defasagem entre células', 'espalhar', i, c.espalhar, 0, 1, 0.05, pct) : ''}
      ${tem('saturacao') ? slider('Saturação', 'saturacao', i, c.saturacao, 0, 1, 0.05, pct) : ''}
      ${tem('rastro') ? slider('Rastro', 'rastro', i, c.rastro, 0, 8, 1, FORMATOS.rastro) : ''}
      ${tem('duracao') ? slider('Tempo aceso', 'duracao', i, c.duracao, 0.05, 0.9, 0.05, pct) : ''}
      ${tem('densidade') ? slider(c.efeito === 'relampago' ? 'Quantos clarões' : 'Quantas acendem', 'densidade', i, c.densidade, 0.05, 1, 0.05, pct) : ''}
      ${tem('direcao') ? `<div class="campo-rotulado"><span class="rotulo">Direção</span>${alternador('direcao', i, c.direcao, [['ida', 'Ida'], ['volta', 'Volta'], ['vaivem', 'Vai e vem']])}</div>` : ''}
      ${ESPACIAIS.has(c.efeito) ? `
        <div class="campo-rotulado"><span class="rotulo">Ordem</span>${alternador('ordem', i, c.ordem, [['normal', 'Em fila'], ['centro', 'Do centro pras pontas']])}</div>
        <div class="campo-rotulado"><span class="rotulo">Cada célula é um</span>${alternador('unidade', i, c.unidade, [['segmento', 'Segmento'], ['refletor', 'Refletor']])}</div>` : ''}
    </section>`;
}

// ---------- Lista + paleta ----------
function htmlPaleta() {
  const minhas = minhasCores();
  return `
    <section class="card">
      <div class="sec-head">
        <span class="rotulo">Suas cores</span>
        <button class="btn secundario sm" data-a="paleta-nova">${icone('plus', 13)} Nova cor</button>
      </div>
      <div class="stack">
        ${minhas.map(c => `
          <div class="linha-cor" data-cor-id="${esc(c.id)}">
            <label class="swatch-livre" title="Escolher no seletor do Mac">
              <span class="swatch" style="background:${c.hex}"></span>
              <input type="color" value="${c.hex}" data-p="picker" />
            </label>
            <input class="campo sm" data-p="nome" value="${esc(c.nome)}" maxlength="40" aria-label="Nome da cor" />
            <input class="campo sm hex" data-p="hex" value="${c.hex}" spellcheck="false" autocomplete="off" aria-label="Código da cor" />
            <span class="na-luz" title="Como sai no refletor"><i style="background:${hexNaLuz(c.hex)}"></i></span>
            <button class="btn fantasma icone-so" data-a="paleta-tirar" data-id="${esc(c.id)}" title="Tirar da paleta">${icone('x', 14)}</button>
          </div>`).join('') || '<div class="dica">Nenhuma ainda. Cria aqui ou guarda uma cor direto do editor da cena (botão <em>+</em> ao lado do código).</div>'}
      </div>
      <p class="dica">Aceita <code>#e8e3d1</code>, <code>#abc</code>, <code>rgb(232, 227, 209)</code> ou <code>232 227 209</code>. Mudar uma cor aqui muda também nas cenas que usam ela. A bolinha da direita mostra como a cor sai no refletor.</p>
      <details class="mais">
        <summary>${icone('chevron-down', 13)} Cores do manual e de palco</summary>
        <div class="stack">
          ${[['Manual', CORES_LUZ], ['Palco', CORES_PALCO]].map(([nome, lista]) => `
            <span class="rotulo rotulo-mini">${nome}</span>
            <div class="cores-fixas">${lista.map(c => `<span class="cor-fixa"><i class="swatch${c.hex === '#000000' ? ' apagado' : ''}" style="background:${c.hex}"></i>${esc(c.nome)}<small>${c.hex}</small></span>`).join('')}</div>`).join('')}
        </div>
      </details>
    </section>`;
}

/** "Refrão" → "Refrão 2"; "Refrão 2" → "Refrão 3" (o primeiro número que ninguém usa). */
function nomeLivre(nome) {
  const base = nome.replace(/\s*\(cópia\)$/, '').replace(/\s+\d+$/, '').slice(0, 36) || 'Cena';
  const usados = new Set(estado.dados.cenas.map(c => c.nome));
  let n = 2;
  while (usados.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/**
 * O editor de cenas dentro de um elemento: na aba Cenas (lista + editor) ou num modal (só o editor de uma cena).
 * No modal: aoFechar() quando a cena some; aoCopiar(copia) em vez de Duplicar, pra usar a cópia só ali.
 */
function montar(painel, op = {}) {
  const modal = Boolean(op.modal);
  let editando = null;

  function renderLista() {
    const lista = estado.dados.cenas;
    painel.innerHTML = `
      <button class="btn primario" data-a="nova">${icone('plus', 14)} Nova cena</button>
      <div class="stack">
        ${lista.map((c, i) => `
          <div class="item-lista clicavel" data-editar="${esc(c.id)}">
            <span class="bolinha" style="background:${corDaCena(c)}"></span>
            <span class="item-nome">${i < 10 ? `<span class="mudo">${(i + 1) % 10} ·</span> ` : ''}${esc(c.nome)}
              <small>${c.camadas.length ? c.camadas.map(x => `${grupoNome(x.alvo)}: ${EFEITOS[x.efeito]?.nome}`).join(' · ') : 'Tudo apagado'}</small>
            </span>
            <span class="acoes">
              <button class="btn" data-a="subir" data-id="${esc(c.id)}" title="Subir" ${i === 0 ? 'disabled' : ''}>${icone('chevron-up', 14)}</button>
              <button class="btn" data-a="descer" data-id="${esc(c.id)}" title="Descer" ${i === lista.length - 1 ? 'disabled' : ''}>${icone('chevron-down', 14)}</button>
            </span>
          </div>`).join('') || '<div class="vazio">Nenhuma cena.</div>'}
      </div>
      <p class="dica">A ordem aqui é a ordem dos botões no palco: as 10 primeiras ganham as teclas <code>1</code> a <code>0</code>.</p>
      ${htmlPaleta()}`;
  }

  // ---------- Editor ----------
  function renderEditor(cena) {
    const noAr = estado.vivo?.cena === cena.id;
    const usos = estado.dados.musicas.filter(m => m.cues.some(q => q.cena === cena.id));
    const nCues = usos.reduce((n, m) => n + m.cues.filter(q => q.cena === cena.id).length, 0);
    painel.innerHTML = modal ? `
      <section class="card">
        <input class="campo campo-titulo" data-c="nome" value="${esc(cena.nome)}" maxlength="40" aria-label="Nome da cena" />
        ${slider('Fade de entrada', 'fade', 'cena', cena.fade, 0, 10, 0.1, FORMATOS.fade)}
        ${nCues > 1 ? `<p class="dica">Essa cena está em ${nCues} trechos${usos.length > 1 ? ` de ${usos.length} músicas` : ''}: mudar aqui muda em todos. Pra mexer só nesse, cria uma nova.</p>` : ''}
        <div class="row quebra">
          <button class="btn primario sm" data-a="copiar-aqui" title="Cria uma cena nova, igual a essa pra começar, e põe ela no lugar dessa só nesse trecho (e nas partes iguais, se estiver marcado). A original não muda">${icone('plus', 13)} Nova cena aqui</button>
          <span class="dica">Começa igual a essa; depois é só mudar.</span>
        </div>
      </section>

      ${cena.camadas.map((_, i) => htmlCamada(cena, i)).join('')}
      ${!cena.camadas.length ? '<div class="vazio">Sem camadas: essa cena apaga tudo.</div>' : ''}

      <button class="btn secundario" data-a="camada-nova">${icone('plus', 14)} Camada</button>` : `
      <button class="btn fantasma sm voltar" data-a="voltar">${icone('arrow-left', 14)} Todas as cenas</button>

      <section class="card">
        <input class="campo campo-titulo" data-c="nome" value="${esc(cena.nome)}" maxlength="40" aria-label="Nome da cena" />
        ${slider('Fade de entrada', 'fade', 'cena', cena.fade, 0, 10, 0.1, FORMATOS.fade)}
        <div class="row quebra">
          <button class="btn ${noAr ? 'ligado' : 'primario'} sm" data-a="tocar" id="cena-tocar">${icone('play', 13)} ${noAr ? 'No ar' : 'Tocar agora'}</button>
          <button class="btn secundario sm" data-a="duplicar">${icone('copy', 13)} Duplicar</button>
          <button class="btn perigo sm" data-a="apagar">${icone('trash', 13)} Apagar</button>
        </div>
        <p class="dica">Com a cena no ar, cada mudança aparece na hora no palco (e na luz de verdade).</p>
      </section>

      ${cena.camadas.map((_, i) => htmlCamada(cena, i)).join('')}
      ${!cena.camadas.length ? '<div class="vazio">Sem camadas: essa cena apaga tudo.</div>' : ''}

      <button class="btn secundario" data-a="camada-nova">${icone('plus', 14)} Camada</button>
      <p class="dica">Cada camada acende um grupo com um efeito. Quando duas pegam o mesmo refletor, ganha a de baixo.</p>`;
  }

  function render() {
    const cena = editando && cenaPorId(editando);
    if (cena) renderEditor(cena);
    else if (modal) { editando = null; op.aoFechar?.(); }
    else { editando = null; renderLista(); }
  }

  /** Atualiza o seletor de uma camada sem redesenhar (pra não tirar o foco do campo de código). */
  function refletirCor(i, hex, manterCampo) {
    const caixa = painel.querySelector(`[data-camada="${i}"]`);
    if (!caixa) return;
    caixa.querySelector('.slot.active i')?.style.setProperty('background', hex);
    caixa.querySelectorAll('.seletor-cor .swatches-escolha .swatch').forEach(s => s.classList.toggle('active', s.dataset.hex === hex));
    const atual = caixa.querySelector('.swatch.atual');
    if (atual) atual.style.background = hex;
    const picker = caixa.querySelector('input[type="color"][data-c="cor"]');
    if (picker && picker.value !== hex) picker.value = hex;
    const campo = caixa.querySelector('input[data-c="hex"]');
    if (campo && !manterCampo) { campo.value = hex; campo.classList.remove('invalido'); }
    const luz = caixa.querySelector('.na-luz i');
    if (luz) luz.style.background = hexNaLuz(hex);
  }

  function aplicarCor(cena, i, hex, manterCampo = false) {
    const c = cena.camadas[i];
    const atual = slotAtual(cena, i);
    if (!c || !atual) return;
    gravarSlot(c, atual.slot, hex);
    refletirCor(i, hex, manterCampo);
    mudou();
  }

  /** Troca uma cor em todas as cenas (quando muda na paleta). Devolve quantas trocou. */
  function substituirNasCenas(de, para) {
    let n = 0;
    for (const cena of estado.dados.cenas) {
      for (const c of cena.camadas) {
        if (c.corA === de) { c.corA = para; n++; }
        if (c.corB === de) { c.corB = para; n++; }
        c.cores = c.cores.map(h => (h === de ? (n++, para) : h));
      }
    }
    return n;
  }

  // ---------- Eventos ----------
  painel.addEventListener('focusin', e => {
    // Lembra a cor da paleta antes de mexer, pra trocar nas cenas no fim
    const linha = e.target.closest('[data-cor-id]');
    if (linha && !linha.dataset.antes) linha.dataset.antes = minhasCores().find(x => x.id === linha.dataset.corId)?.hex || '';
  });

  painel.addEventListener('input', e => {
    const el = e.target;

    // Paleta
    const linha = el.closest('[data-cor-id]');
    if (linha) {
      const cor = minhasCores().find(x => x.id === linha.dataset.corId);
      if (!cor) return;
      if (!linha.dataset.antes) linha.dataset.antes = cor.hex;
      if (el.dataset.p === 'nome') { cor.nome = el.value; salvar('cores'); return; }
      const hex = el.dataset.p === 'picker' ? el.value : lerCor(el.value);
      el.classList.toggle('invalido', !hex);
      if (!hex) return;
      cor.hex = hex;
      linha.querySelector('.swatch').style.background = hex;
      linha.querySelector('.na-luz i').style.background = hexNaLuz(hex);
      if (el.dataset.p === 'picker') linha.querySelector('[data-p="hex"]').value = hex;
      else linha.querySelector('[data-p="picker"]').value = hex;
      salvar('cores');
      return;
    }

    const ctl = el.closest('[data-c]');
    if (!ctl) return;
    const cena = cenaPorId(editando);
    if (!cena) return;
    const campo = ctl.dataset.c;
    const i = Number(ctl.dataset.i);

    if (campo === 'cor') { aplicarCor(cena, i, ctl.value); return; }
    if (campo === 'hex') {
      const hex = lerCor(ctl.value);
      ctl.classList.toggle('invalido', !hex);
      if (hex) aplicarCor(cena, i, hex, true);
      return;
    }

    const v = ctl.dataset.n !== undefined ? Number(ctl.value) : ctl.value;
    if (campo === 'nome') cena.nome = v;
    else if (campo === 'fade') cena.fade = v;
    else {
      const camada = cena.camadas[i];
      if (!camada) return;
      camada[campo] = v;
      if (campo === 'alvo') {
        mudou();
        render(); // o botão de separar depende de quantos refletores o alvo tem
        return;
      }
    }
    const rot = painel.querySelector(`[data-valor="${campo}-${ctl.dataset.i}"]`);
    if (rot) rot.textContent = (FORMATOS[campo] || String)(v);
    mudou();
  });

  painel.addEventListener('change', e => {
    const el = e.target;
    // Código digitado inválido: volta pro que está valendo
    if (el.dataset.c === 'hex' && el.classList.contains('invalido')) {
      const cena = cenaPorId(editando);
      const atual = cena && slotAtual(cena, Number(el.dataset.i));
      if (atual) { el.value = atual.hex; el.classList.remove('invalido'); }
      return;
    }
    if (el.dataset.c === 'hex' && !el.classList.contains('invalido')) {
      el.value = lerCor(el.value) || el.value; // mostra normalizado (#rrggbb)
      return;
    }
    // Paleta: ao terminar de mexer numa cor, troca nas cenas que usavam a antiga
    const linha = el.closest('[data-cor-id]');
    if (linha && (el.dataset.p === 'hex' || el.dataset.p === 'picker')) {
      const cor = minhasCores().find(x => x.id === linha.dataset.corId);
      if (el.classList.contains('invalido')) { el.value = cor?.hex || ''; el.classList.remove('invalido'); return; }
      if (el.dataset.p === 'hex' && cor) el.value = cor.hex;
      const antes = linha.dataset.antes;
      delete linha.dataset.antes;
      if (cor && antes && antes !== cor.hex) {
        const n = substituirNasCenas(antes, cor.hex);
        if (n) {
          mudou();
          toast(`Cor trocada em ${n} lugar${n === 1 ? '' : 'es'} nas cenas`);
        }
      }
    }
  });

  painel.addEventListener('click', e => {
    const editar = e.target.closest('[data-editar]');
    const b = e.target.closest('[data-a]');
    if (!b && editar) {
      editando = editar.dataset.editar;
      render();
      painel.parentElement.scrollTop = 0;
      return;
    }
    if (!b || b.disabled) return;
    const lista = estado.dados.cenas;
    const cena = cenaPorId(editando);
    const i = Number(b.dataset.i);

    switch (b.dataset.a) {
      case 'nova': {
        const nova = { id: novoId(), nome: `Cena ${lista.length + 1}`, fade: 1, camadas: [camadaPadrao()] };
        lista.push(nova);
        editando = nova.id;
        mudou();
        render();
        return;
      }
      case 'subir':
      case 'descer': {
        e.stopPropagation();
        const idx = lista.findIndex(c => c.id === b.dataset.id);
        const para = idx + (b.dataset.a === 'subir' ? -1 : 1);
        if (idx < 0 || para < 0 || para >= lista.length) return;
        [lista[idx], lista[para]] = [lista[para], lista[idx]];
        mudou();
        render();
        return;
      }
      case 'voltar':
        editando = null;
        render();
        return;
      case 'paleta-nova': {
        if (!estado.dados.cores) estado.dados.cores = [];
        estado.dados.cores.push({ id: novoId(), nome: `Cor ${estado.dados.cores.length + 1}`, hex: '#e0ad47' });
        salvar('cores');
        render();
        painel.querySelector('.linha-cor:last-of-type [data-p="nome"]')?.select();
        return;
      }
      case 'paleta-tirar':
        estado.dados.cores = minhasCores().filter(c => c.id !== b.dataset.id);
        salvar('cores');
        render();
        return;
    }
    if (!cena) return;
    const camada = cena.camadas[i];

    switch (b.dataset.a) {
      case 'tocar':
        acao('cena', { id: cena.id });
        return;
      case 'copiar-aqui': {
        const copia = { ...structuredClone(cena), id: novoId(), nome: nomeLivre(cena.nome) };
        lista.splice(lista.indexOf(cena) + 1, 0, copia);
        editando = copia.id;
        mudou();
        const onde = op.aoCopiar?.(copia);
        render();
        painel.querySelector('[data-c="nome"]')?.select();
        toast(onde || 'Cópia criada');
        return;
      }
      case 'duplicar': {
        const copia = { ...structuredClone(cena), id: novoId(), nome: `${cena.nome} (cópia)`.slice(0, 40) };
        lista.splice(lista.indexOf(cena) + 1, 0, copia);
        editando = copia.id;
        mudou();
        render();
        toast('Cena duplicada');
        return;
      }
      case 'apagar': {
        const usos = estado.dados.musicas.reduce((n, m) => n + m.cues.filter(q => q.cena === cena.id).length, 0);
        const aviso = usos ? `\n\nEla está em ${usos} cue${usos === 1 ? '' : 's'}, que também vão sumir.` : '';
        if (!confirm(`Apagar a cena "${cena.nome}"?${aviso}`)) return;
        lista.splice(lista.indexOf(cena), 1);
        if (usos) {
          estado.dados.musicas.forEach(m => { m.cues = m.cues.filter(q => q.cena !== cena.id); });
          salvar('musicas');
        }
        editando = null;
        mudou();
        render();
        return;
      }
      case 'cor':
        aplicarCor(cena, i, b.dataset.hex);
        return;
      case 'slot':
        slotSel.set(`${cena.id}:${i}`, b.dataset.slot);
        render();
        return;
      case 'cor-mais': {
        if (camada.cores.length >= MAX_CORES) return;
        camada.cores.push(slotAtual(cena, i)?.hex || camada.cores[camada.cores.length - 1]);
        slotSel.set(`${cena.id}:${i}`, `cores.${camada.cores.length - 1}`);
        break;
      }
      case 'cor-tirar': {
        const atual = slotAtual(cena, i);
        if (!atual?.slot.startsWith('cores.') || camada.cores.length <= 2) return;
        const k = Number(atual.slot.slice(6));
        camada.cores.splice(k, 1);
        slotSel.set(`${cena.id}:${i}`, `cores.${Math.max(0, k - 1)}`);
        break;
      }
      case 'cor-mover': {
        const atual = slotAtual(cena, i);
        if (!atual?.slot.startsWith('cores.')) return;
        const k = Number(atual.slot.slice(6));
        const para = k + Number(b.dataset.v);
        if (para < 0 || para >= camada.cores.length) return;
        [camada.cores[k], camada.cores[para]] = [camada.cores[para], camada.cores[k]];
        slotSel.set(`${cena.id}:${i}`, `cores.${para}`);
        break;
      }
      case 'guardar-cor': {
        const hex = slotAtual(cena, i)?.hex;
        if (!hex) return;
        if (!estado.dados.cores) estado.dados.cores = [];
        const ja = estado.dados.cores.find(c => c.hex === hex) || [...CORES_LUZ, ...CORES_PALCO].find(c => c.hex === hex);
        if (ja) { toast(`Essa cor já está na paleta: ${ja.nome}`); return; }
        estado.dados.cores.push({ id: novoId(), nome: `Cor ${estado.dados.cores.length + 1}`, hex });
        salvar('cores');
        toast('Guardada em Suas cores. Dá pra dar um nome na lista de cenas.');
        render();
        return;
      }
      case 'camada-nova':
        cena.camadas.push(camadaPadrao());
        break;
      case 'separar': {
        const fxs = refletoresDoAlvo(camada.alvo, estado.dados.patch.fixtures);
        if (fxs.length < 2) return;
        cena.camadas.splice(i, 1, ...fxs.map(f => ({ ...structuredClone(camada), alvo: `fx:${f.id}` })));
        for (const k of [...slotSel.keys()]) if (k.startsWith(`${cena.id}:`)) slotSel.delete(k);
        toast(`Separada em ${fxs.length} camadas: ${fxs.map(f => f.nome).join(', ')}`);
        break;
      }
      case 'camada-apagar':
        cena.camadas.splice(i, 1);
        break;
      case 'camada-subir':
      case 'camada-descer': {
        const para = i + (b.dataset.a === 'camada-subir' ? -1 : 1);
        if (para < 0 || para >= cena.camadas.length) return;
        [cena.camadas[i], cena.camadas[para]] = [cena.camadas[para], cena.camadas[i]];
        break;
      }
      case 'efeito': {
        camada.efeito = b.dataset.v;
        // "Parado" só existe em alguns efeitos
        if (camada.ritmo <= 0 && !EFEITOS[camada.efeito].campos.includes('parado')) camada.ritmo = 1;
        slotSel.delete(`${cena.id}:${i}`);
        break;
      }
      case 'opcao': {
        const campo = b.dataset.campo;
        camada[campo] = campo === 'ritmo' ? Number(b.dataset.v) : b.dataset.v;
        break;
      }
      default:
        return;
    }
    mudou();
    render();
  });

  function aoVivo(v) {
    const bt = document.getElementById('cena-tocar');
    if (!bt) return;
    const noAr = v.cena === editando;
    if (bt.classList.contains('ligado') === noAr) return;
    bt.classList.toggle('ligado', noAr);
    bt.classList.toggle('primario', !noAr);
    bt.innerHTML = `${icone('play', 13)} ${noAr ? 'No ar' : 'Tocar agora'}`;
  }

  function abrir(id) { editando = id; render(); }
  return { render, aoVivo, abrir, cena: () => editando };
}

const aba = montar(document.getElementById('painel-cenas'));
export const render = aba.render;
export const aoVivo = aba.aoVivo;
export const montarEditorDeCena = (el, op) => montar(el, { ...op, modal: true });
