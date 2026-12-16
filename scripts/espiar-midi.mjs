// Mostra o que chega numa entrada MIDI, traduzido: clock (BPM e posição em tempos), SPP,
// Start/Continue/Stop, MTC e SysEx. Serve pra conferir o que o Reaper manda no play, na pausa,
// no loop e na emenda do MI Playback Manager.
//
// Uso: node scripts/espiar-midi.mjs ["Driver IAC MI Show"] [arquivo.log]
//      node scripts/espiar-midi.mjs --listar

import { spawn, execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'native', 'midiin');

if (process.argv[2] === '--listar') {
  process.stdout.write(execFileSync(BIN, ['--listar'], { encoding: 'utf8' }).replace(/^entrada\t/gm, ''));
  process.exit(0);
}

const entrada = process.argv[2] || 'Driver IAC MI Show';
const arquivoLog = process.argv[3] || null;
const t0 = performance.now();

function log(texto, tEvento = performance.now()) {
  const l = `${((tEvento - t0) / 1000).toFixed(3).padStart(8)}  ${texto}`;
  console.log(l);
  if (arquivoLog) appendFileSync(arquivoLog, l + '\n');
}

// Posição pelo clock: 24 clocks por semínima, SPP em semicolcheias (6 clocks cada)
const clock = { rodando: false, clocks: 0, ultimo: null, intervalos: [], bpmMostrado: null, beatMostrado: -1, parado: null };
const beat = () => clock.clocks / 24;
const bpmAgora = () => {
  const iv = clock.intervalos;
  if (iv.length < 6) return null;
  const media = iv.reduce((a, b) => a + b, 0) / iv.length;
  return 60000 / (media * 24);
};

function aoClock(t) {
  if (clock.ultimo !== null) {
    const dt = t - clock.ultimo;
    if (dt > 100) log(`⚠ clock ficou ${dt.toFixed(0)} ms sem chegar (no tempo ${beat().toFixed(2)})`, t);
    else {
      clock.intervalos.push(dt);
      if (clock.intervalos.length > 24) clock.intervalos.shift();
    }
  }
  clock.ultimo = t;
  if (clock.rodando) clock.clocks++;
  // Um resumo por compasso de 4 (ou quando o BPM muda)
  const b = Math.floor(beat());
  const bpm = bpmAgora();
  const mudouBpm = bpm && clock.bpmMostrado && Math.abs(bpm - clock.bpmMostrado) > 3; // menos que isso é tremida do clock
  if (clock.rodando && bpm && (mudouBpm || (b % 4 === 0 && b !== clock.beatMostrado))) {
    const iv = clock.intervalos;
    const esperado = 60000 / (bpm * 24);
    const desvio = Math.max(...iv.map(x => Math.abs(x - esperado)));
    log(`  tempo ${b.toString().padStart(4)}  ${bpm.toFixed(1)} BPM  (clock varia até ±${desvio.toFixed(1)} ms)`, t);
    clock.beatMostrado = b;
    clock.bpmMostrado = bpm;
  }
  clearTimeout(clock.parado);
  clock.parado = setTimeout(() => {
    log(`… clock parou de chegar (último no tempo ${beat().toFixed(2)})`, clock.ultimo);
    clock.ultimo = null;
    clock.intervalos = [];
  }, 300);
}

// MTC: 8 quarter frames montam hh:mm:ss:ff
const mtc = { partes: new Array(8).fill(0), recebidas: 0, ultimoSeg: null, ultimoQf: null };
const FPS = ['24', '25', '29.97df', '30'];
function textoMtc(h, m, s, f, tipo) {
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}:${String(f).padStart(2, '0')} @${FPS[tipo]}fps`;
}
function aoQuarterFrame(byte, t) {
  const n = byte >> 4;
  if (mtc.ultimoQf !== null && t - mtc.ultimoQf > 200) mtc.recebidas = 0; // voltou depois de parar
  mtc.ultimoQf = t;
  mtc.partes[n] = byte & 0x0f;
  mtc.recebidas++;
  if (n !== 7 || mtc.recebidas < 8) return;
  const p = mtc.partes;
  const f = p[0] | (p[1] << 4);
  const s = p[2] | (p[3] << 4);
  const m = p[4] | (p[5] << 4);
  const h = p[6] | ((p[7] & 1) << 4);
  const seg = h * 3600 + m * 60 + s;
  if (mtc.recebidas === 8) log(`MTC chegando: ${textoMtc(h, m, s, f, (p[7] >> 1) & 3)}`, t);
  else if (mtc.ultimoSeg === null || Math.abs(seg - mtc.ultimoSeg) > 1) log(`MTC pulou para ${textoMtc(h, m, s, f, (p[7] >> 1) & 3)}`, t);
  else if (seg !== mtc.ultimoSeg && seg % 5 === 0) log(`  MTC ${textoMtc(h, m, s, f, (p[7] >> 1) & 3)}`, t);
  mtc.ultimoSeg = seg;
}

// Mensagens do MI Playback (protocolo MI Show v1): estado e setlist, às vezes em pedaços
const pedacos = new Map();
function aoMiShow(corpo, t) {
  if (corpo[0] === 0x7e) {
    const [, id, i, n] = corpo;
    if (i === 0) pedacos.set(id, []);
    const p = pedacos.get(id);
    if (!p || p.length !== i) return log(`MI Show: faltou pedaço (${i + 1}/${n})`, t);
    p.push(corpo.slice(4));
    if (p.length < n) return;
    pedacos.delete(id);
    corpo = p.flat();
  }
  let d;
  try { d = JSON.parse(Buffer.from(corpo).toString('latin1')); } catch { return log('MI Show: JSON quebrado', t); }
  if (d.t === 'setlist') return log(`  [setlist "${d.nome}" v${d.v}: ${d.itens.length} músicas, ${d.regioes.length} regiões]`, t);
  if (d.motivo === 'batida') return;
  const prox = d.proxima ? `${d.proxima.nome} (${d.proxima.entrada})` : 'fim';
  log(`◆ ${d.motivo}: ${d.transporte} · ${d.atual?.nome ?? '-'} (${d.atual?.fim ?? '-'}) → ${prox}${d.armada ? ' · armada' : ''}${d.fora ? ' · fora do setlist' : ''} · tempo ${d.qn}`, t);
}

let sysex = null;
function aoSysex(bytes, t) {
  if (bytes[1] === 0x7d && bytes[2] === 0x4d && bytes[3] === 0x49 && bytes[4] === 1) return aoMiShow(bytes.slice(5, -1), t);
  // MTC full frame: F0 7F 7F 01 01 hh mm ss ff F7 (vem quando o Reaper reposiciona)
  if (bytes.length === 10 && bytes[1] === 0x7f && bytes[3] === 0x01 && bytes[4] === 0x01) {
    const tipo = (bytes[5] >> 5) & 3;
    log(`MTC posição: ${textoMtc(bytes[5] & 0x1f, bytes[6], bytes[7], bytes[8], tipo)}`, t);
    mtc.ultimoSeg = (bytes[5] & 0x1f) * 3600 + bytes[6] * 60 + bytes[7];
    return;
  }
  // SysEx do MI (F0 7D ... F7): o miolo é JSON em ASCII
  if (bytes[1] === 0x7d) {
    const texto = Buffer.from(bytes.slice(2, -1)).toString('latin1');
    let d = null;
    try { d = JSON.parse(texto); } catch {}
    if (d && typeof d.b === 'number') {
      // Referência do Reaper: compara com o que o clock diz
      const doClock = clock.clocks / 24 + (clock.rodando && clock.ultimo !== null ? Math.min(t - clock.ultimo, 100) / 1000 * (bpmAgora() || 0) / 60 : 0);
      const dif = doClock - d.b;
      log(`  [Reaper ${d.ps === 1 ? 'tocando' : d.ps === 2 ? 'pausado' : d.ps === 0 ? 'parado' : 'ps ' + d.ps} em ${d.p.toFixed(3)} s = tempo ${d.b.toFixed(2)} | clock diz ${doClock.toFixed(2)}${Math.abs(dif) > 0.1 ? `  ✗ errado por ${dif.toFixed(2)} tempos` : '  ✓'}]`, t);
    } else if (d && d.passo) log(`── ${d.passo}`, t);
    else log(`SysEx MI: ${texto.slice(0, 200)}`, t);
    return;
  }
  const inicio = bytes.slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join(' ');
  log(`SysEx ${bytes.length} bytes: ${inicio}${bytes.length > 8 ? ' …' : ''}`, t);
}

function aoBytes(bytes, t) {
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (sysex) {
      if (b === 0xf7) { sysex.push(b); aoSysex(sysex, t); sysex = null; i++; continue; }
      if (b >= 0xf8) { aoTempoReal(b, t); i++; continue; } // tempo real pode vir no meio do SysEx
      if (b & 0x80) { log(`SysEx cortado (${sysex.length} bytes)`, t); sysex = null; continue; }
      sysex.push(b); i++; continue;
    }
    if (b === 0xf0) { sysex = [b]; i++; continue; }
    if (b >= 0xf8) { aoTempoReal(b, t); i++; continue; }
    if (b === 0xf1) { aoQuarterFrame(bytes[i + 1], t); i += 2; continue; }
    if (b === 0xf2) {
      const semis = bytes[i + 1] | (bytes[i + 2] << 7);
      const antes = beat();
      clock.clocks = semis * 6;
      log(`SPP → tempo ${(semis / 4).toFixed(2)} (estava em ${antes.toFixed(2)})`, t);
      i += 3; continue;
    }
    const tipo = b & 0xf0;
    const n = tipo === 0xc0 || tipo === 0xd0 ? 2 : 3;
    log(`${bytes.slice(i, i + n).map(x => x.toString(16).padStart(2, '0')).join(' ')}`, t);
    i += n;
  }
}

function aoTempoReal(b, t) {
  if (b === 0xf8) return aoClock(t);
  if (b === 0xfa) { clock.rodando = true; clock.clocks = 0; return log('▶ START (do zero)', t); }
  if (b === 0xfb) { clock.rodando = true; return log(`▶ CONTINUE no tempo ${beat().toFixed(2)}`, t); }
  if (b === 0xfc) { clock.rodando = false; return log(`■ STOP no tempo ${beat().toFixed(2)}`, t); }
  if (b === 0xfe) return; // active sensing
  log(`tempo real ${b.toString(16)}`, t);
}

const p = spawn(BIN, [entrada], { stdio: ['pipe', 'pipe', 'inherit'] });
let resto = '';
p.stdout.on('data', d => {
  const agora = performance.now();
  resto += d;
  let i;
  while ((i = resto.indexOf('\n')) >= 0) {
    const tok = resto.slice(0, i).split('\t');
    resto = resto.slice(i + 1);
    if (tok[0] === 'm') aoBytes(tok[2].split(' ').map(h => parseInt(h, 16)), agora - Number(tok[1]) / 1000);
    else if (tok[0] === 'fonte') log(`conectado em "${tok[1]}"`);
    else if (tok[0] === 'sumiu') log(`esperando a entrada "${tok[1]}" aparecer…`);
  }
});
p.on('exit', code => { log(`midiin saiu (${code})`); process.exit(1); });
process.on('SIGINT', () => { p.stdin.end(); process.exit(0); });
log(`escutando "${entrada}"${arquivoLog ? ` (gravando em ${arquivoLog})` : ''}. Ctrl+C para sair.`);
