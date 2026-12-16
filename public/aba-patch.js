// Aba Patch: os refletores, os endereços DMX, os grupos e os perfis (canais de cada modelo).
import { estado, salvar, acao, esc, novoId, emitir, toast } from './base.js';
import { icone } from './icones.js';
import {
  PERFIS_PADRAO, TIPOS_CANAL, normalizarPerfil, contarCanais, prepararFixtures,
  problemasDoPatch, proximoEndereco, gruposDo
} from './comum.js';
import { MAX_TORRES, foraDasTorres, limparPalco, porNaTorre, torresDePares } from './torres.js';

const painel = document.getElementById('painel-patch');
let abertoFx = null;      // refletor aberto pra editar
let abertoPerfil = null;  // perfil (criado no app) aberto pra editar
let monitorAberto = false;
let naMao = null;         // montagem do palco: o refletor escolhido, esperando o lugar novo
const TIPOS_SEG = ['r', 'g', 'b', 'w', 'a', 'uv'];
const SIGLA = { dimmer: 'D', r: 'R', g: 'G', b: 'B', w: 'W', a: 'A', uv: 'UV', strobo: 'S', fixo: '·' };

const todosPerfis = () => [...PERFIS_PADRAO, ...estado.dados.patch.perfis];
const perfilPorId = id => todosPerfis().find(p => p.id === id);

function mudou(redesenharPalco = true) {
  salvar('patch');
  if (redesenharPalco) emitir('mudou-patch');
}

function resumoPerfil(p) {
  const n = normalizarPerfil(p);
  const partes = n.canais.map(c => (c.tipo === 'fixo' ? `${c.nome}=${c.valor}` : SIGLA[c.tipo]));
  if (n.segmentos) partes.push(`${n.segmentos}× (${n.canaisSegmento.map(c => SIGLA[c.tipo]).join('')})`);
  return partes.join(' ');
}

function opcoesPerfil(selecionado) {
  const meus = estado.dados.patch.perfis;
  return `
    <optgroup label="Genéricos">
      ${PERFIS_PADRAO.map(p => `<option value="${p.id}"${p.id === selecionado ? ' selected' : ''}>${esc(p.nome)}</option>`).join('')}
    </optgroup>
    ${meus.length ? `<optgroup label="Seus perfis">${meus.map(p => `<option value="${esc(p.id)}"${p.id === selecionado ? ' selected' : ''}>${esc(p.nome)} · ${contarCanais(p)} canais</option>`).join('')}</optgroup>` : ''}`;
}

function nomesGrupos(f) {
  const { grupos } = estado.dados.patch;
  return gruposDo(f).map(id => grupos.find(g => g.id === id)?.nome).filter(Boolean).join(' · ');
}

/** Liga/desliga um refletor num grupo. */
function alternarGrupo(f, grupoId) {
  const atuais = gruposDo(f);
  f.grupos = atuais.includes(grupoId) ? atuais.filter(g => g !== grupoId) : [...atuais, grupoId];
  delete f.grupo;
}

function opcoesGrupo(selecionado) {
  return `<option value="">Sem grupo</option>${estado.dados.patch.grupos.map(g => `<option value="${esc(g.id)}"${g.id === selecionado ? ' selected' : ''}>${esc(g.nome)}</option>`).join('')}`;
}

// ---------- Refletores ----------
function htmlRefletores(prontos) {
  const { fixtures, grupos } = estado.dados.patch;
  if (!fixtures.length) return '<div class="vazio">Nenhum refletor. Adiciona abaixo.</div>';
  const problemas = new Set(problemasDoPatch(prontos).map(p => p.fixture));
  return fixtures.map((f, i) => {
    const pr = prontos[i];
    const aberto = abertoFx === f.id;
    return `
      <div class="item-lista clicavel${problemas.has(f.id) ? ' erro' : ''}${aberto ? ' no-ar' : ''}" data-abrir-fx="${esc(f.id)}">
        <span class="item-nome">${esc(f.nome)}
          <small><span class="enderecos">${pr.endereco}–${pr.endereco + pr.canais - 1}</span> · ${esc(perfilPorId(f.perfil)?.nome || 'Perfil apagado')}</small>
        </span>
        <span class="chip-status grupos" title="${esc(nomesGrupos(f))}">${esc(nomesGrupos(f) || 'Sem grupo')}</span>
      </div>
      ${aberto ? `
        <div class="card" style="margin:-2px 0 6px">
          <label class="campo-rotulado"><span class="rotulo">Nome</span><input class="campo sm" data-fx="nome" value="${esc(f.nome)}" maxlength="60" /></label>
          <label class="campo-rotulado"><span class="rotulo">Perfil</span><select class="campo sm" data-fx="perfil">${opcoesPerfil(f.perfil)}</select></label>
          <label class="campo-rotulado"><span class="rotulo">Endereço</span><input class="campo sm num" type="number" min="1" max="512" data-fx="endereco" value="${f.endereco}" /></label>
          <div class="campo-rotulado"><span class="rotulo">Grupos (pode marcar vários)</span>
            ${grupos.length
              ? `<div class="chips">${grupos.map(g => `<button class="chip-btn${gruposDo(f).includes(g.id) ? ' active' : ''}" data-a="fx-grupo" data-id="${esc(f.id)}" data-g="${esc(g.id)}">${esc(g.nome)}</button>`).join('')}</div>`
              : '<span class="dica">Nenhum grupo ainda: cria no card Grupos, mais abaixo.</span>'}
          </div>
          <div class="row quebra">
            <button class="btn secundario sm" data-a="identificar" data-id="${esc(f.id)}" title="Pisca esse refletor por 3 segundos">${icone('crosshair', 13)} Identificar</button>
            <button class="btn fantasma sm" data-a="fx-subir" data-id="${esc(f.id)}" ${i === 0 ? 'disabled' : ''}>${icone('chevron-up', 13)}</button>
            <button class="btn fantasma sm" data-a="fx-descer" data-id="${esc(f.id)}" ${i === fixtures.length - 1 ? 'disabled' : ''}>${icone('chevron-down', 13)}</button>
            <button class="btn perigo sm" data-a="fx-apagar" data-id="${esc(f.id)}">${icone('trash', 13)} Tirar</button>
          </div>
          <p class="dica">A ordem dos refletores é a ordem das perseguições e das ondas.</p>
        </div>` : ''}`;
  }).join('');
}

// ---------- Montagem do palco ----------
const idsDoPatch = () => estado.dados.patch.fixtures.map(f => f.id);
function palcoAtual() {
  const { patch } = estado.dados;
  patch.palco = limparPalco(patch.palco, idsDoPatch());
  return patch.palco;
}
function htmlMontagem() {
  const { fixtures } = estado.dados.patch;
  if (!fixtures.length) return '<div class="vazio">Adiciona os refletores primeiro.</div>';
  const palco = palcoAtual();
  const nome = id => esc(fixtures.find(f => f.id === id)?.nome || '');
  if (!palco.torres.length) {
    return `<p class="dica">Diz onde cada refletor fica e o preview da luz mostra o palco como ele é. Sem isso, eles aparecem em fila.</p>
      <button class="btn primario sm" data-a="torres-pares" style="align-self:flex-start">${icone('layers', 13)} Montar em torres de 2</button>`;
  }
  const lugar = (id, t, l) => `<button class="mp-lugar${id && id === naMao ? ' sel' : ''}${id ? '' : ' vago'}" data-a="torre-lugar" data-t="${t}" data-l="${l}"${id ? ` aria-pressed="${id === naMao}"` : ''}>${id ? nome(id) : naMao ? 'Pôr aqui' : 'Vago'}</button>`;
  const fora = foraDasTorres(palco, idsDoPatch());
  return `
    <div class="row quebra">
      <div class="alternador">${[['1', 'Em pé'], ['', 'Deitados']].map(([v, n]) => `<button data-a="torre-pe" data-v="${v}" class="${palco.emPe === Boolean(v) ? 'active' : ''}">${n}</button>`).join('')}</div>
      <span class="cresce"></span>
      <button class="btn secundario sm" data-a="torre-nova" ${palco.torres.length >= MAX_TORRES ? 'disabled' : ''}>${icone('plus', 13)} Torre</button>
    </div>
    <div class="montagem${palco.emPe ? ' em-pe' : ''}">
      ${palco.torres.map((t, i) => `
        <div class="mp-torre">
          ${lugar(t[0], i, 0)}${lugar(t[1], i, 1)}
          <button class="btn fantasma icone-so" data-a="torre-tirar" data-t="${i}" title="Tirar essa torre (os refletores continuam no patch)" aria-label="Tirar essa torre">${icone('x', 12)}</button>
        </div>`).join('')}
    </div>
    <div class="mp-plateia rotulo">Plateia</div>
    ${fora.length || naMao ? `<div class="row quebra"><span class="dica">Fora das torres</span>
      ${fora.map(id => `<button class="chip-btn${id === naMao ? ' active' : ''}" data-a="torre-pegar" data-id="${esc(id)}">${nome(id)}</button>`).join('')}
      ${naMao && !fora.includes(naMao) ? `<button class="btn fantasma sm" data-a="torre-soltar">Tirar ${nome(naMao)} da torre</button>` : ''}</div>` : ''}
    <p class="dica">${naMao ? `<strong>${nome(naMao)}</strong> pisca por 3 segundos no palco. Agora clica no lugar novo.` : 'Como a plateia vê. Clica num refletor (ele pisca por 3 segundos no palco, pra você conferir) e depois no lugar novo. Muda só o desenho.'}</p>`;
}

// ---------- Perfis ----------
function htmlEditorPerfil(p) {
  const n = normalizarPerfil(p);
  return `
    <div class="card" style="margin:-2px 0 6px">
      <label class="campo-rotulado"><span class="rotulo">Nome</span><input class="campo sm" data-perfil="nome" value="${esc(p.nome)}" maxlength="80" /></label>

      <div class="campo-rotulado"><span class="rotulo">Canais do refletor (em ordem)</span>
        <div class="canais-lista">
          ${n.canais.map((c, i) => `
            <span class="canal-chip"><b>${i + 1}</b>${c.tipo === 'fixo' ? esc(c.nome) : TIPOS_CANAL[c.tipo]}
              ${c.tipo === 'fixo' ? `<input type="number" min="0" max="255" value="${c.valor}" data-perfil="valor" data-i="${i}" title="Valor fixo (0–255)" />` : ''}
              <button data-a="canal-tirar" data-i="${i}" title="Tirar">${icone('x', 11)}</button>
            </span>`).join('') || '<span class="dica">Nenhum.</span>'}
        </div>
        <div class="row">
          <select class="campo sm" id="canal-novo">${Object.entries(TIPOS_CANAL).map(([t, nome]) => `<option value="${t}">${nome}</option>`).join('')}</select>
          <button class="btn secundario sm" data-a="canal-por">${icone('plus', 13)} Canal</button>
        </div>
      </div>

      <div class="grid-2">
        <label class="campo-rotulado"><span class="rotulo">Segmentos</span>
          <input class="campo sm" type="number" min="0" max="64" value="${n.segmentos}" data-perfil="segmentos" title="0 = refletor de uma cor só (PAR)" />
        </label>
        <div class="campo-rotulado"><span class="rotulo">Cada segmento</span>
          <div class="chips">${TIPOS_SEG.map(t => `<button class="chip-btn${n.canaisSegmento.some(c => c.tipo === t) ? ' active' : ''}" data-a="seg-tipo" data-v="${t}" ${n.segmentos ? '' : 'disabled'}>${SIGLA[t]}</button>`).join('')}</div>
        </div>
      </div>
      <p class="dica"><strong>${contarCanais(p)} canais</strong>: ${esc(resumoPerfil(p)) || 'nenhum'}. Os segmentos vêm logo depois dos canais do refletor, na ordem R G B W A UV. Canais <em>Fixo</em> mandam sempre o mesmo valor (bom pra “modo” e “programa”, que precisam ficar em 0 no manual).</p>
      <button class="btn perigo sm" data-a="perfil-apagar" style="align-self:flex-start">${icone('trash', 13)} Apagar perfil</button>
    </div>`;
}

function htmlPerfis() {
  const meus = estado.dados.patch.perfis;
  return `
    <div class="stack">
      ${meus.map(p => `
        <div class="item-lista clicavel${abertoPerfil === p.id ? ' no-ar' : ''}" data-abrir-perfil="${esc(p.id)}">
          <span class="item-nome">${esc(p.nome)}<small>${contarCanais(p)} canais · ${esc(resumoPerfil(p))}</small></span>
        </div>
        ${abertoPerfil === p.id ? htmlEditorPerfil(p) : ''}`).join('') || '<div class="dica">Nenhum perfil seu ainda. Copia um genérico parecido com o do manual do refletor e ajusta.</div>'}
      <button class="btn secundario sm" data-a="perfil-novo" style="align-self:flex-start">${icone('plus', 13)} Perfil em branco</button>
    </div>
    <details class="mais">
      <summary>${icone('chevron-down', 13)} Genéricos (${PERFIS_PADRAO.length})</summary>
      <div class="stack">
        ${PERFIS_PADRAO.map(p => `
          <div class="item-lista">
            <span class="item-nome">${esc(p.nome)}<small>${esc(resumoPerfil(p))}</small></span>
            <span class="acoes"><button class="btn" data-a="perfil-copiar" data-id="${p.id}" title="Copiar pra editar">${icone('copy', 14)}</button></span>
          </div>`).join('')}
      </div>
    </details>`;
}

// ---------- Tudo ----------
export function render() {
  const { patch } = estado.dados;
  const prontos = prepararFixtures(patch.fixtures, patch.perfis);
  const problemas = problemasDoPatch(prontos);
  const ultimoUsado = prontos.reduce((m, f) => Math.max(m, f.endereco + f.canais - 1), 0);
  const perfilAdd = painel.querySelector('#add-perfil')?.value || 'par-d-rgbw-8';
  const grupoAdd = painel.querySelector('#add-grupo')?.value ?? (patch.grupos[0]?.id || '');

  painel.innerHTML = `
    ${problemas.length ? `<div class="aviso erro"><strong>Endereços batendo</strong>${problemas.map(p => esc(p.texto)).join('<br>')}</div>` : ''}

    <div class="colunas"><div>
    <section class="card">
      <div class="sec-head"><span class="rotulo">Refletores (${patch.fixtures.length})</span><span class="dica">${ultimoUsado ? `canais 1–${ultimoUsado} de 512` : ''}</span></div>
      <div class="stack">${htmlRefletores(prontos)}</div>
    </section>

    <section class="card">
      <div class="sec-head"><span class="rotulo">Adicionar refletores</span></div>
      <label class="campo-rotulado"><span class="rotulo">Perfil</span><select class="campo sm" id="add-perfil">${opcoesPerfil(perfilAdd)}</select></label>
      <div class="grid-3">
        <label class="campo-rotulado"><span class="rotulo">Quantos</span><input class="campo sm" id="add-qtd" type="number" min="1" max="32" value="1" /></label>
        <label class="campo-rotulado"><span class="rotulo">A partir do</span><input class="campo sm" id="add-end" type="number" min="1" max="512" value="${Math.min(512, proximoEndereco(prontos))}" /></label>
        <label class="campo-rotulado"><span class="rotulo">Grupo</span><select class="campo sm" id="add-grupo">${opcoesGrupo(grupoAdd)}</select></label>
      </div>
      <label class="campo-rotulado"><span class="rotulo">Nome</span><input class="campo sm" id="add-nome" placeholder="PAR Frente" maxlength="50" /></label>
      <button class="btn primario sm" data-a="adicionar" style="align-self:flex-start">${icone('plus', 13)} Adicionar</button>
      <p class="dica">Os endereços vão em sequência. Confere no refletor (o display atrás dele, tipo <code>A001</code>) se bate com o que está aqui.</p>
    </section>

    </div><div>
    <section class="card">
      <div class="sec-head"><span class="rotulo">Montagem do palco</span></div>
      ${htmlMontagem()}
    </section>

    <section class="card">
      <div class="sec-head"><span class="rotulo">Grupos</span></div>
      <div class="stack">
        ${patch.grupos.map(g => `
          <div class="grupo-caixa">
            <div class="row">
              <input class="campo sm cresce" data-grupo="${esc(g.id)}" value="${esc(g.nome)}" maxlength="40" aria-label="Nome do grupo" />
              <span class="chip-status">${patch.fixtures.filter(f => gruposDo(f).includes(g.id)).length}</span>
              <button class="btn fantasma icone-so" data-a="grupo-apagar" data-id="${esc(g.id)}" title="Apagar grupo">${icone('x', 14)}</button>
            </div>
            <div class="chips">${patch.fixtures.map(f => `<button class="chip-btn${gruposDo(f).includes(g.id) ? ' active' : ''}" data-a="fx-grupo" data-id="${esc(f.id)}" data-g="${esc(g.id)}" title="${gruposDo(f).includes(g.id) ? 'Tirar do grupo' : 'Pôr no grupo'}">${esc(f.nome)}</button>`).join('')}</div>
          </div>`).join('')}
        <div class="row">
          <input class="campo sm cresce" id="grupo-novo" placeholder="Novo grupo (ex.: Contra)" maxlength="40" />
          <button class="btn secundario sm" data-a="grupo-novo">${icone('plus', 13)}</button>
        </div>
      </div>
      <p class="dica">As cenas acendem grupos. Um refletor pode estar em vários (por exemplo em <em>Ribaltas</em>, <em>Esquerda</em> e <em>Pares</em> ao mesmo tempo): clica no nome dele pra pôr ou tirar.</p>
    </section>

    <section class="card">
      <div class="sec-head"><span class="rotulo">Perfis de refletor</span></div>
      ${htmlPerfis()}
    </section>

    <details class="mais" id="monitor-dmx-box"${monitorAberto ? ' open' : ''}>
      <summary>${icone('chevron-down', 13)} Canais DMX ao vivo</summary>
      <div class="monitor-dmx" id="monitor-dmx">${'<i></i>'.repeat(Math.max(64, Math.ceil(ultimoUsado / 16) * 16))}</div>
      <p class="dica" style="margin-top:8px">Cada quadradinho é um canal (16 por linha), mais claro = valor mais alto. Passa o mouse pra ver o número.</p>
    </details>
    </div></div>`;
}

// ---------- Eventos ----------
painel.addEventListener('toggle', e => {
  if (e.target.id === 'monitor-dmx-box') monitorAberto = e.target.open;
}, true);

painel.addEventListener('input', e => {
  const { patch } = estado.dados;
  const el = e.target;
  if (el.dataset.fx) {
    const f = patch.fixtures.find(x => x.id === abertoFx);
    if (!f) return;
    const campo = el.dataset.fx;
    if (campo === 'endereco') {
      const n = Math.round(Number(el.value));
      if (!Number.isFinite(n) || n < 1 || n > 512) return;
      f.endereco = n;
    } else f[campo] = el.value;
    mudou(campo !== 'endereco');
    if (campo === 'nome') {
      const item = painel.querySelector(`[data-abrir-fx="${CSS.escape(f.id)}"] .item-nome`);
      if (item?.firstChild) item.firstChild.textContent = f.nome;
    }
    return;
  }
  if (el.dataset.grupo) {
    const g = patch.grupos.find(x => x.id === el.dataset.grupo);
    if (g) { g.nome = el.value; mudou(); }
    return;
  }
  if (el.dataset.perfil) {
    const p = patch.perfis.find(x => x.id === abertoPerfil);
    if (!p) return;
    const campo = el.dataset.perfil;
    if (campo === 'nome') p.nome = el.value;
    else if (campo === 'valor') {
      const c = p.canais[Number(el.dataset.i)];
      if (c && typeof c === 'object') c.valor = Math.max(0, Math.min(255, Math.round(Number(el.value) || 0)));
    } else if (campo === 'segmentos') {
      p.segmentos = Math.max(0, Math.min(64, Math.round(Number(el.value) || 0)));
      if (p.segmentos && !p.canaisSegmento?.length) p.canaisSegmento = ['r', 'g', 'b'];
    }
    mudou();
  }
});

// Mudanças que mexem no desenho da aba (perfil, grupo, endereço, segmentos): redesenha ao sair do campo
painel.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.fx === 'perfil' || el.dataset.fx === 'endereco' || el.dataset.perfil === 'segmentos' || el.dataset.perfil === 'valor') {
    render();
  }
});

painel.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  const { patch } = estado.dados;
  if (!b) {
    const fx = e.target.closest('[data-abrir-fx]');
    if (fx) { abertoFx = abertoFx === fx.dataset.abrirFx ? null : fx.dataset.abrirFx; render(); return; }
    const pf = e.target.closest('[data-abrir-perfil]');
    if (pf) { abertoPerfil = abertoPerfil === pf.dataset.abrirPerfil ? null : pf.dataset.abrirPerfil; render(); }
    return;
  }
  if (b.disabled) return;
  const perfil = patch.perfis.find(x => x.id === abertoPerfil);

  const t = Number(b.dataset.t);
  const l = Number(b.dataset.l);
  const pegar = id => { naMao = naMao === id ? null : id; if (naMao) acao('identificar', { id }); render(); };
  switch (b.dataset.a) {
    case 'torres-pares': palcoAtual().torres = torresDePares(idsDoPatch()); break;
    case 'torre-pe': palcoAtual().emPe = Boolean(b.dataset.v); break;
    case 'torre-nova': palcoAtual().torres.push([null, null]); break;
    case 'torre-tirar': palcoAtual().torres.splice(t, 1); naMao = null; break;
    case 'torre-pegar': pegar(b.dataset.id); return;
    case 'torre-soltar': { const torre = palcoAtual().torres.find(x => x.includes(naMao)); if (torre) torre[torre.indexOf(naMao)] = null; naMao = null; break; }
    case 'torre-lugar': {
      const id = palcoAtual().torres[t][l];
      if (!naMao || naMao === id) { if (id) pegar(id); else toast('Escolhe primeiro o refletor'); return; }
      porNaTorre(patch.palco, naMao, t, l);
      naMao = null;
      break;
    }
    case 'identificar':
      acao('identificar', { id: b.dataset.id });
      return;
    case 'fx-subir':
    case 'fx-descer': {
      const idx = patch.fixtures.findIndex(f => f.id === b.dataset.id);
      const para = idx + (b.dataset.a === 'fx-subir' ? -1 : 1);
      if (idx < 0 || para < 0 || para >= patch.fixtures.length) return;
      [patch.fixtures[idx], patch.fixtures[para]] = [patch.fixtures[para], patch.fixtures[idx]];
      break;
    }
    case 'fx-apagar': {
      const f = patch.fixtures.find(x => x.id === b.dataset.id);
      if (!f) return;
      const usos = estado.dados.cenas.reduce((n, c) => n + c.camadas.filter(x => x.alvo === `fx:${f.id}`).length, 0);
      if (!confirm(`Tirar "${f.nome}" do patch?${usos ? `\n\n${usos} camada${usos === 1 ? '' : 's'} de cena acende${usos === 1 ? '' : 'm'} só esse refletor e vai${usos === 1 ? '' : 'o'} parar de acender.` : ''}`)) return;
      patch.fixtures.splice(patch.fixtures.indexOf(f), 1);
      abertoFx = null;
      break;
    }
    case 'adicionar': {
      const perfilId = painel.querySelector('#add-perfil').value;
      const qtd = Math.max(1, Math.min(32, Math.round(Number(painel.querySelector('#add-qtd').value) || 1)));
      let end = Math.max(1, Math.round(Number(painel.querySelector('#add-end').value) || 1));
      const grupo = painel.querySelector('#add-grupo').value || null;
      const p = perfilPorId(perfilId);
      const canais = contarCanais(p);
      if (end + qtd * canais - 1 > 512) { toast(`Não cabe: passaria do canal 512`, true); return; }
      const base = painel.querySelector('#add-nome').value.trim()
        || `${p.nome.split('·')[0].trim()}${grupo ? ` ${patch.grupos.find(g => g.id === grupo)?.nome || ''}` : ''}`;
      const jaTem = patch.fixtures.filter(f => f.nome.startsWith(base)).length;
      for (let i = 0; i < qtd; i++) {
        patch.fixtures.push({
          id: novoId(),
          nome: qtd > 1 || jaTem ? `${base} ${jaTem + i + 1}` : base,
          perfil: perfilId,
          endereco: end,
          grupos: grupo ? [grupo] : []
        });
        end += canais;
      }
      toast(`${qtd} refletor${qtd === 1 ? '' : 'es'} no patch`);
      break;
    }
    case 'fx-grupo': {
      const f = patch.fixtures.find(x => x.id === b.dataset.id);
      if (!f) return;
      alternarGrupo(f, b.dataset.g);
      break;
    }
    case 'grupo-novo': {
      const input = painel.querySelector('#grupo-novo');
      const nome = input.value.trim();
      if (!nome) { input.focus(); return; }
      patch.grupos.push({ id: novoId(), nome });
      break;
    }
    case 'grupo-apagar': {
      const g = patch.grupos.find(x => x.id === b.dataset.id);
      if (!g) return;
      const usado = estado.dados.cenas.some(c => c.camadas.some(x => x.alvo === g.id));
      if (!confirm(`Apagar o grupo "${g.nome}"?${usado ? '\n\nTem cena usando esse grupo: essas camadas param de acender.' : ''}`)) return;
      patch.grupos.splice(patch.grupos.indexOf(g), 1);
      patch.fixtures.forEach(f => { f.grupos = gruposDo(f).filter(x => x !== g.id); delete f.grupo; });
      break;
    }
    case 'perfil-novo': {
      const p = { id: novoId(), nome: 'Meu refletor', canais: [{ tipo: 'dimmer' }, { tipo: 'r' }, { tipo: 'g' }, { tipo: 'b' }], segmentos: 0, canaisSegmento: [] };
      patch.perfis.push(p);
      abertoPerfil = p.id;
      break;
    }
    case 'perfil-copiar': {
      const base = normalizarPerfil(PERFIS_PADRAO.find(p => p.id === b.dataset.id));
      const p = { ...structuredClone(base), id: novoId(), nome: `${base.nome} (meu)`, padrao: undefined };
      delete p.padrao;
      patch.perfis.push(p);
      abertoPerfil = p.id;
      toast('Perfil copiado: ajusta e usa no patch');
      break;
    }
    case 'perfil-apagar': {
      if (!perfil) return;
      const usando = patch.fixtures.filter(f => f.perfil === perfil.id).length;
      if (usando) { toast(`${usando} refletor${usando === 1 ? ' usa' : 'es usam'} esse perfil. Troca antes de apagar.`, true); return; }
      if (!confirm(`Apagar o perfil "${perfil.nome}"?`)) return;
      patch.perfis.splice(patch.perfis.indexOf(perfil), 1);
      abertoPerfil = null;
      break;
    }
    case 'canal-por': {
      if (!perfil) return;
      const tipo = painel.querySelector('#canal-novo').value;
      perfil.canais = normalizarPerfil(perfil).canais;
      perfil.canais.push(tipo === 'fixo' ? { tipo, nome: 'Fixo', valor: 0 } : { tipo });
      break;
    }
    case 'canal-tirar': {
      if (!perfil) return;
      perfil.canais = normalizarPerfil(perfil).canais;
      perfil.canais.splice(Number(b.dataset.i), 1);
      break;
    }
    case 'seg-tipo': {
      if (!perfil) return;
      const atuais = new Set(normalizarPerfil(perfil).canaisSegmento.map(c => c.tipo));
      if (atuais.has(b.dataset.v)) atuais.delete(b.dataset.v); else atuais.add(b.dataset.v);
      perfil.canaisSegmento = TIPOS_SEG.filter(t => atuais.has(t));
      break;
    }
    default:
      return;
  }
  mudou();
  render();
});

let ultimoCanais = '';
export function aoVivo(v) {
  if (!monitorAberto || v.canais === ultimoCanais) return;
  ultimoCanais = v.canais;
  const bytes = Uint8Array.from(atob(v.canais), c => c.charCodeAt(0));
  const cels = document.querySelectorAll('#monitor-dmx i');
  cels.forEach((el, i) => {
    const val = bytes[i] ?? 0;
    el.style.setProperty('--v', (0.06 + (val / 255) * 0.94) * (val ? 1 : 0));
    el.title = `Canal ${i + 1}: ${val}`;
  });
}
