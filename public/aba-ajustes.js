// Aba Ajustes: interface DMX, Reaper, comportamento do show e o mapa do controlador MIDI.
import { estado, salvar, api, esc, novoId, cenaPorId, toast, ouvir, carregar } from './base.js';
import qrcode from './vendor/qrcode.mjs';
import { icone } from './icones.js';
import { CORES_LUZ, CORES_PALCO } from './comum.js';
import { midiEstado, aprender, cancelarAprender, descreverMidi } from './midi.js';

const painel = document.getElementById('painel-ajustes');
let portas = [];
let aprendendo = false;

const ACOES = [
  ['go', 'GO (próxima cue)'],
  ['voltar', 'Voltar (cue anterior)'],
  ['auto', 'Voltar pro automático'],
  ['blackout', 'Blackout (liga/desliga)'],
  ['flash', 'Flash (enquanto segura)'],
  ['strobo', 'Strobo (enquanto segura)'],
  ['tap', 'Tap tempo'],
  ['master', 'Master (fader / knob)']
];

function nomeAcao(a) {
  if (a.tipo === 'cena') return `Cena: ${cenaPorId(a.id)?.nome || 'apagada'}`;
  return ACOES.find(x => x[0] === a.tipo)?.[1] || a.tipo;
}

// ---------- Painel ao vivo pela rede (iPad) ----------
let rede = null; // { ativo, codigo, porta, enderecos } (só responde no próprio Mac)

async function buscarRede() {
  try { rede = await api('GET', '/api/rede'); } catch { rede = null; }
  return rede;
}

function qrSvg(texto) {
  const qr = qrcode(0, 'M');
  qr.addData(texto);
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true, alt: 'QR code do painel' });
}

function htmlRede() {
  if (!rede) return '<p class="dica">O endereço e o código aparecem só no Mac (no app).</p>';
  if (!rede.ativo) return '<p class="dica">Desligado: só este Mac controla a luz.</p>';
  const principal = rede.enderecos[0];
  if (!principal) return '<p class="dica">Este Mac não está em nenhuma rede Wi-Fi agora. Conecta e clica em atualizar.</p>';
  return `
    <div class="rede-linha">
      <div class="qr">${qrSvg(`${principal}/painel?codigo=${rede.codigo}`)}</div>
      <div class="stack">
        <span class="rotulo rotulo-mini">Código</span>
        <span class="codigo-grande">${esc(rede.codigo)}</span>
        <span class="rotulo rotulo-mini" style="margin-top:6px">Endereço</span>
        ${rede.enderecos.map(e => `<code class="endereco">${esc(e)}/painel</code>`).join('')}
      </div>
    </div>
    <p class="dica">No iPad, <strong>na mesma Wi-Fi</strong>: aponta a câmera pro QR code (já entra com o código), ou abre um dos endereços no Safari e digita o código. Pra virar app: <em>Compartilhar → Adicionar à Tela de Início</em>. No show, deixa o iPad em <em>Ajustes → Tela e Brilho → Bloqueio Automático → Nunca</em>.</p>
    <p class="dica">Se o Mac perguntar se o MI Stage Designer pode aceitar conexões da rede, clica em <em>Permitir</em>.</p>`;
}

async function buscarPortas() {
  try { portas = (await api('GET', '/api/portas')).portas; } catch { portas = []; }
}

function textoDmx(d) {
  if (!d) return '';
  if (d.estado === 'enviando') return `Mandando luz por <code>${esc(d.porta)}</code>.`;
  if (d.estado === 'conectando') return `Abrindo <code>${esc(d.porta)}</code>…`;
  if (d.estado === 'desligado') return 'Desligada: a luz só aparece na tela (simulação).';
  return esc(d.erro || 'Sem interface.');
}

function textoReaper(r) {
  if (!r) return '';
  if (!r.conectado) return esc(r.erro || 'Desligado.');
  const via = r.via === 'midi' ? ' Pela MI Show (MIDI).' : ' Pela interface web (reserva).';
  const oque = r.tocando ? `Tocando${r.regiao ? `: ${esc(r.regiao)}` : ' (fora de uma região)'}.`
    : r.pausado ? `Pausado${r.regiao ? `: ${esc(r.regiao)}` : ''}.` : 'Conectado, parado.';
  return `${oque}${via}${r.aviso ? `<br>${esc(r.aviso)}` : ''}`;
}

export function render() {
  const a = estado.dados.ajustes;
  const v = estado.vivo;
  painel.innerHTML = `
    <section class="card">
      <div class="sec-head">
        <span class="rotulo">Painel ao vivo · iPad</span>
        <button class="btn fantasma icone-so" data-a="rede-atualizar" title="Atualizar endereço">${icone('refresh-cw', 14)}</button>
      </div>
      <label class="check"><input type="checkbox" id="aj-rede-ativo"${a.rede?.ativo !== false ? ' checked' : ''} />
        <span>Deixar abrir pela rede Wi-Fi<br><span class="dica">Quem estiver na mesma rede só entra com o código.</span></span>
      </label>
      <div id="aj-rede-info">${htmlRede()}</div>
      <div class="row quebra">
        <button class="btn secundario sm" data-a="abrir-painel">${icone('sliders-horizontal', 13)} Abrir o painel aqui</button>
        ${rede?.ativo ? `<button class="btn fantasma sm" data-a="trocar-codigo" title="Os aparelhos conectados vão precisar do código novo">Trocar código</button>` : ''}
      </div>
    </section>

    <section class="card">
      <div class="sec-head"><span class="rotulo">Interface DMX</span><span class="row"><i class="ponto" id="aj-dmx-ponto"></i></span></div>
      <p class="dica" id="aj-dmx-texto">${textoDmx(v?.dmx)}</p>
      <label class="campo-rotulado"><span class="rotulo">Porta</span>
        <div class="row">
          <select class="campo sm" id="aj-porta">
            <option value="auto"${a.dmx.porta === 'auto' ? ' selected' : ''}>Automático (primeira USB-serial)</option>
            <option value="nenhuma"${a.dmx.porta === 'nenhuma' ? ' selected' : ''}>Nenhuma (só simulação na tela)</option>
            ${portas.map(p => `<option value="${esc(p)}"${a.dmx.porta === p ? ' selected' : ''}>${esc(p.replace('/dev/', ''))}</option>`).join('')}
            ${a.dmx.porta.startsWith('/dev/') && !portas.includes(a.dmx.porta) ? `<option value="${esc(a.dmx.porta)}" selected>${esc(a.dmx.porta.replace('/dev/', ''))} (desligada)</option>` : ''}
          </select>
          <button class="btn fantasma icone-so" data-a="portas" title="Procurar de novo">${icone('refresh-cw', 14)}</button>
        </div>
      </label>
      <label class="check"><input type="checkbox" id="aj-quebra"${a.dmx.quebraBaud ? ' checked' : ''} />
        <span>Outro jeito de fazer o BREAK<br><span class="dica">Liga só se a interface aparece como “mandando” mas os refletores não respondem (acontece com alguns clones da Open DMX).</span></span>
      </label>
      <p class="dica">A <strong>Enttec Open DMX</strong> (e os clones com chip FTDI) aparece como <code>cu.usbserial-…</code>. Pode plugar com o app aberto: ele acha sozinho. Fechar o app apaga a luz.</p>
    </section>

    <section class="card">
      <div class="sec-head"><span class="rotulo">Reaper</span><i class="ponto" id="aj-reaper-ponto"></i></div>
      <p class="dica" id="aj-reaper-texto">${textoReaper(v?.reaper)}</p>
      <div class="row">
        <label class="check cresce"><input type="checkbox" id="aj-reaper-ativo"${a.reaper.ativo ? ' checked' : ''} /> <span>Seguir o Reaper</span></label>
        <label class="row"><span class="rotulo">Porta web</span><input class="campo sm num" type="number" min="1" max="65535" id="aj-reaper-porta" value="${a.reaper.porta}" /></label>
      </div>
      <label class="check"><input type="checkbox" id="aj-reaper-midi"${a.reaper.midi ? ' checked' : ''} />
        <span>Usar a MI Show (MIDI)<br><span class="dica">O MI Playback Manager conta a música, a pausa e o setlist, e o Reaper manda o clock. Precisa da porta <em>MI Show</em> no Driver IAC.</span></span>
      </label>
      <p class="dica">Reserva, pra quando o MI Playback não está aberto: no Reaper, <em>Preferences → Control/OSC/web → Add → Web browser interface</em>, porta 8080, sem senha. Cada música do show é uma região com o nome dela.</p>
    </section>

    <section class="card">
      <div class="sec-head"><span class="rotulo">No show</span></div>
      <label class="campo-rotulado"><span class="rotulo">Entre as músicas (automático)</span>
        <select class="campo sm" id="aj-espera">
          <option value="">Mantém a última cena</option>
          ${estado.dados.cenas.map(c => `<option value="${esc(c.id)}"${a.cenaEspera === c.id ? ' selected' : ''}>${esc(c.nome)}</option>`).join('')}
        </select>
      </label>
      <p class="dica">Vale quando o Reaper para ou sai de uma região, e antes da primeira cue de cada música.</p>
      <div class="campo-rotulado"><span class="rotulo">Cor do flash e do strobo</span>
        <div class="swatches-escolha">
          ${[...CORES_LUZ.filter(c => c.hex !== '#000000'), ...CORES_PALCO, ...(estado.dados.cores || [])].map(c => `<button class="swatch${a.corFlash === c.hex ? ' active' : ''}" style="background:${c.hex}" title="${esc(c.nome)}" data-a="flash-cor" data-hex="${c.hex}"></button>`).join('')}
        </div>
      </div>
    </section>

    <section class="card">
      <div class="sec-head"><span class="rotulo">Controlador MIDI</span><i class="ponto" id="aj-midi-ponto"></i></div>
      <p class="dica" id="aj-midi-texto"></p>
      <div class="stack">
        ${a.midi.map(m => `
          <div class="item-lista">
            <span class="item-nome">${esc(nomeAcao(m.acao))}<small>${descreverMidi(m)}</small></span>
            <span class="acoes"><button class="btn" data-a="midi-tirar" data-id="${esc(m.id)}" title="Tirar">${icone('x', 14)}</button></span>
          </div>`).join('') || '<div class="dica">Nada ligado ainda.</div>'}
      </div>
      <label class="campo-rotulado"><span class="rotulo">Ligar um botão a</span>
        <select class="campo sm" id="aj-midi-acao">
          <optgroup label="Comandos">${ACOES.map(([t, n]) => `<option value="${t}">${n}</option>`).join('')}</optgroup>
          ${estado.dados.cenas.length ? `<optgroup label="Cenas">${estado.dados.cenas.map(c => `<option value="cena:${esc(c.id)}">Cena: ${esc(c.nome)}</option>`).join('')}</optgroup>` : ''}
        </select>
      </label>
      <button class="btn ${aprendendo ? 'gravando' : 'secundario'} sm" data-a="midi-aprender" style="align-self:flex-start">
        ${icone('piano', 13)} ${aprendendo ? 'Aperta o botão no controlador… (clica pra cancelar)' : 'Aprender'}
      </button>
      <p class="dica">Escolhe a ação, clica em <em>Aprender</em> e aperta o pad, a tecla ou o pedal (ou mexe no fader, pro master). O MIDI funciona com essa página aberta no Chrome.</p>
    </section>`;
  atualizarMidi();
  if (v) aoVivo(v);
}

function atualizarMidi() {
  const t = document.getElementById('aj-midi-texto');
  const p = document.getElementById('aj-midi-ponto');
  if (!t) return;
  const n = midiEstado.entradas.length;
  t.textContent = n ? `Conectado: ${midiEstado.entradas.join(', ')}.` : (midiEstado.erro || 'Nenhum controlador ligado. Pode plugar agora.');
  p.className = `ponto ${midiEstado.atividade ? 'on' : n ? 'meio' : ''}`;
}
ouvir('midi', atualizarMidi);

painel.addEventListener('change', e => {
  const a = estado.dados.ajustes;
  const el = e.target;
  if (el.id === 'aj-porta') a.dmx.porta = el.value;
  else if (el.id === 'aj-quebra') a.dmx.quebraBaud = el.checked;
  else if (el.id === 'aj-reaper-ativo') a.reaper.ativo = el.checked;
  else if (el.id === 'aj-reaper-midi') a.reaper.midi = el.checked;
  else if (el.id === 'aj-reaper-porta') {
    const n = Math.round(Number(el.value));
    if (!(n >= 1 && n <= 65535)) { el.value = a.reaper.porta; return; }
    a.reaper.porta = n;
  } else if (el.id === 'aj-espera') a.cenaEspera = el.value || null;
  else if (el.id === 'aj-rede-ativo') {
    a.rede = { ...(a.rede || {}), ativo: el.checked };
    api('PUT', '/api/ajustes', a).then(buscarRede).then(render).catch(err => toast(err.message, true));
    return;
  }
  else return;
  salvar('ajustes', 0);
});

painel.addEventListener('click', async e => {
  const b = e.target.closest('[data-a]');
  if (!b) return;
  const a = estado.dados.ajustes;
  switch (b.dataset.a) {
    case 'portas':
      await buscarPortas();
      render();
      toast(portas.length ? `${portas.length} porta${portas.length === 1 ? '' : 's'}` : 'Nenhuma porta serial');
      return;
    case 'abrir-painel':
      window.open('/painel', 'mi-painel');
      return;
    case 'rede-atualizar':
      await buscarRede();
      render();
      return;
    case 'trocar-codigo': {
      if (!confirm('Trocar o código do painel?\n\nO iPad (e quem mais estiver conectado) vai precisar do código novo.')) return;
      await api('PUT', '/api/ajustes', { ...a, rede: { ...(a.rede || {}), codigo: '' } });
      await carregar();
      await buscarRede();
      render();
      toast('Código novo');
      return;
    }
    case 'flash-cor':
      a.corFlash = b.dataset.hex;
      salvar('ajustes', 0);
      render();
      return;
    case 'midi-tirar':
      a.midi = a.midi.filter(m => m.id !== b.dataset.id);
      salvar('ajustes', 0);
      render();
      return;
    case 'midi-aprender': {
      if (aprendendo) { cancelarAprender(); return; }
      if (!midiEstado.entradas.length) { toast(midiEstado.erro || 'Nenhum controlador MIDI ligado', true); return; }
      const escolha = painel.querySelector('#aj-midi-acao').value;
      const acao = escolha.startsWith('cena:') ? { tipo: 'cena', id: escolha.slice(5) } : { tipo: escolha };
      aprendendo = true;
      render();
      const msg = await aprender();
      aprendendo = false;
      if (msg) {
        if (acao.tipo === 'master' && msg.tipo !== 'cc') {
          toast('O master precisa de um fader ou knob (CC), não de uma nota', true);
        } else {
          // Um botão faz uma coisa só: tira o que já estava nele
          a.midi = a.midi.filter(m => !(m.tipo === msg.tipo && m.canal === msg.canal && m.numero === msg.numero));
          a.midi.push({ id: novoId(), ...msg, acao });
          salvar('ajustes', 0);
          toast(`${descreverMidi(msg)} → ${nomeAcao(acao)}`);
        }
      }
      render();
      return;
    }
  }
});

let ultimo = '';
export function aoVivo(v) {
  const chave = JSON.stringify([v.dmx, v.reaper]);
  if (chave === ultimo && document.getElementById('aj-dmx-texto')?.dataset.ok) return;
  ultimo = chave;
  const dt = document.getElementById('aj-dmx-texto');
  if (!dt) return;
  dt.dataset.ok = '1';
  dt.innerHTML = textoDmx(v.dmx);
  document.getElementById('aj-dmx-ponto').className = `ponto ${v.dmx.estado === 'enviando' ? 'on' : v.dmx.estado === 'erro' ? 'erro' : ''}`;
  document.getElementById('aj-reaper-texto').innerHTML = textoReaper(v.reaper);
  document.getElementById('aj-reaper-ponto').className = `ponto ${v.reaper.tocando ? 'on' : v.reaper.conectado ? 'meio' : ''}`;
}

Promise.all([buscarPortas(), buscarRede()]).then(() => { if (estado.dados) render(); });
