import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { criarDados, limparMusicas } from '../lib/dados.mjs';
import { criarLeitor } from '../lib/midi-show.mjs';
import { criarMotor } from '../lib/motor.mjs';
import { criarPedaleira } from '../lib/pedaleira.mjs';
import { compilarMidi } from '../lib/saida-midi.mjs';
import { criarSequencia } from '../lib/sequencia-pedaleira.mjs';
import { mapaDa } from '../public/mapa.js';

const PRESETS = new Map([['a', '01-A'], ['b', '01-B'], ['c', '01-C'], ['x', null]].map(([id, patch]) => [id, { id, patch }]));
/** 120 BPM: 2 semínimas por segundo. dur em segundos. */
const musica = (id, dur, patches, toques = [], tempo = [[0, 0, 120]]) => limparMusicas({ musicas: [{
  id, nome: id, bpm: 120, cues: [], mapa: { qn: dur * 2, dur, tempo, compassos: [[0, 4, 4]], partes: [] },
  patches: patches.map(([s, preset], i) => ({ id: `p${i}`, preset: preset && preset.toLowerCase(), qn: s * 2 })),
  toques: toques.map((t, i) => ({ id: `t${i}`, ...t, qn: t.s * 2, dur: t.d * 2 }))
}] }).musicas[0];

const NOMES = { 7: 'vol', 11: 'exp', 16: 'k1', 55: 'dly', 69: 'c1', 74: 'bpm' };
/** Uma pedaleira de papel: agenda, cancela e anota o que chegou e quando. */
function palco(config = {}) {
  const seq = criarSequencia();
  const cfg = { presets: PRESETS, canal: 1, antecipacao: 0, espera: 0.05, ...config };
  let fila = [], t = 100, n = 0;
  const chegou = [];
  const entregar = ate => { const vai = fila.filter(m => m.em <= ate); fila = fila.filter(m => m.em > ate); chegou.push(...vai); };
  const p = {
    seq, chegou, get t() { return t; },
    quadro(e) {
      entregar(t);
      const r = seq.quadro({ t, ...e }, cfg);
      if (r.limpar) fila = [];
      for (const m of r.mensagens) { assert.ok(m.em >= t - 1e-9, 'nada no passado'); fila.push(m); }
      fila = fila.map((m, i) => [m, i]).sort((a, b) => a[0].em - b[0].em || a[1] - b[1]).map(x => x[0]);
      t += [0.025, 0.027, 0.023, 0.031, 0.02][n++ % 5]; // o quadro treme
    },
    tocar(m, de, ate, mais = {}) {
      const t0 = t;
      while (de + t - t0 < ate) p.quadro({ tocando: true, musica: m, mapa: mapaDa(m), seg: de + t - t0, dur: mapaDa(m).dur, ...mais });
      return de + t - t0;
    },
    parado(m, seg, dura, mais = {}) { const fim = t + dura; while (t < fim) p.quadro({ tocando: false, musica: m, mapa: m && mapaDa(m), seg, dur: 0, ...mais }); },
    /** [[segundos desde `zero`, 'A' ou 'c1=127']] e esvazia. Sem os bancos e, se não pedir, sem o BPM. */
    ver(zero, bpm = false) {
      entregar(t);
      const out = chegou.splice(0).map(({ em, bytes: [s, a, b] }) => [Math.round((em - zero) * 1000) / 1000 || 0,
        s === 0xc0 ? 'ABC'[a] : a === 0 || a === 73 ? null : `${NOMES[a]}=${b}`]).filter(x => x[1] && (bpm || !x[1].startsWith('bpm')));
      return out;
    }
  };
  return p;
}
const so = lista => lista.map(x => x[1]);

test('tocando: cada troca na hora certa, menos a antecipação; toque liga, desliga e espera o patch carregar', () => {
  const m = musica('m', 20, [[0, 'A'], [4, 'B'], [8, null], [10, 'B']], [
    { tipo: 'ctrl', alvo: 1, s: 2, d: 1 }, { tipo: 'modulo', alvo: 'DLY', liga: false, s: 3.5, d: 1 }, { tipo: 'ctrl', alvo: 1, s: 10, d: 1 }]);
  const p = palco({ antecipacao: 0.03 });
  const zero = p.t;
  p.tocar(m, 0, 12);
  const v = p.ver(zero);
  const esperado = [[0, 'A'], [1.97, 'c1=127'], [2.97, 'c1=0'], [3.47, 'dly=0'], [3.97, 'B'], [4.02, 'dly=0'], [4.47, 'dly=127'], [9.97, 'B'], [10.02, 'c1=127'], [10.97, 'c1=0']];
  assert.deepEqual(so(v), so(esperado));
  v.forEach(([s, oque], i) => assert.ok(Math.abs(s - esperado[i][0]) < 0.002, `${oque} em ${s}, esperava ${esperado[i][0]}`));
});

test('valor que anda: vai de um número ao outro, sem repetir e até 20 por segundo', () => {
  const p = palco();
  const zero = p.t;
  p.tocar(musica('m', 10, [[0, 'A']], [{ tipo: 'valor', alvo: 'volume', de: 30, ate: 80, s: 1, d: 5 }, { tipo: 'valor', alvo: 'knob1', de: 10, ate: 12, s: 7, d: 1 }]), 0, 9);
  const v = p.ver(zero);
  const vol = v.filter(x => x[1].startsWith('vol')), nums = vol.map(x => Number(x[1].slice(4)));
  assert.deepEqual(nums, Array.from({ length: 51 }, (_, i) => 30 + i));
  assert.ok(vol.every((x, i) => !i || x[0] - vol[i - 1][0] > 0.045));
  assert.ok(Math.abs(vol.at(-1)[0] - 6) < 0.06);
  assert.deepEqual(so(v).filter(x => x.startsWith('k1')), ['k1=10', 'k1=11', 'k1=12']);
});

test('andamento: depois de cada patch e quando muda; música sem patch não manda nada', () => {
  const tempo = [[0, 0, 120], [8, 4, 90], [14, 8, 90.2]];
  const p = palco();
  let zero = p.t;
  p.tocar(musica('m', 20, [[1, 'A'], [6, 'B']], [], tempo), 0, 10);
  assert.deepEqual(p.ver(zero, true).map(([s, x]) => [Math.round(s * 100) / 100, x]), [[1, 'A'], [1.05, 'bpm=120'], [4, 'bpm=90'], [6.67, 'B'], [6.72, 'bpm=90']]); // a 90 BPM, a semínima 12 cai em 6,67 s
  const q = palco();
  q.tocar(musica('m', 20, [], [], tempo), 0, 10);
  assert.deepEqual(q.ver(0, true), []);
});

test('pulo: manda o que vale ali, uma vez; loop no mesmo patch não repete o patch, só acerta os toques', () => {
  const m = musica('m', 40, [[0, 'A'], [10, 'B'], [20, 'C']], [{ tipo: 'ctrl', alvo: 1, s: 12, d: 2 }, { tipo: 'valor', alvo: 'volume', de: 0, ate: 100, s: 24, d: 4 }]);
  const p = palco();
  p.tocar(m, 0, 2); p.ver(0);
  p.tocar(m, 13, 13.5);                                       // pulou para o meio do toque
  assert.deepEqual(so(p.ver(0)), ['B', 'c1=127']);
  p.tocar(m, 11, 11.5);                                       // loop: mesmo patch, o CTRL volta
  assert.deepEqual(so(p.ver(0)), ['c1=0']);
  p.tocar(m, 11, 11.5);
  assert.deepEqual(so(p.ver(0)), [], 'nada a acertar');
  p.tocar(m, 26, 26.3);
  assert.deepEqual(so(p.ver(0)).slice(0, 2), ['C', 'vol=50']);
  p.tocar(m, 21, 21.5);                                       // o volume mexido só volta recarregando
  assert.deepEqual(so(p.ver(0)), ['C']);
});

test('pulo na beira de uma troca: a que estava agendada não sai', () => {
  const m = musica('m', 40, [[0, 'A'], [10, 'B']]);
  const p = palco({ antecipacao: 0 });
  p.tocar(m, 5, 9.965); // B já está agendado
  p.tocar(m, 5, 6);
  assert.deepEqual(so(p.ver(0)), ['A'], 'só o A do começo');
});

test('pulo logo depois da troca: o toque ainda espera o patch carregar', () => {
  const m = musica('m', 40, [[0, 'A'], [10, 'B']], [{ tipo: 'ctrl', alvo: 1, s: 10, d: 1 }, { tipo: 'ctrl', alvo: 1, s: 20, d: 5 }]);
  const p = palco({ espera: 0.5 });
  const zero = p.t;
  p.tocar(m, 9.9, 10.1);
  p.tocar(m, 21, 22);
  const v = p.ver(zero);
  assert.deepEqual(so(v), ['A', 'B', 'c1=127']);
  assert.ok(v[2][0] >= v[1][0] + 0.499, JSON.stringify(v));
});

test('emenda: o começo da próxima sai antes do fim da atual, na hora exata, e não repete', () => {
  const a = musica('a', 10, [[0, 'A']], [{ tipo: 'ctrl', alvo: 1, s: 8, d: 9 }]); // toque que passa do fim
  const b = musica('b', 10, [[0, 'B'], [2, 'C']], [{ tipo: 'modulo', alvo: 'DLY', liga: true, s: 0, d: 1 }]);
  const p = palco({ antecipacao: 0.08 });
  const zero = p.t;
  const fim = p.tocar(a, 5, 10, { segue: { musica: b, mapa: mapaDa(b), dur: 10 } });
  p.tocar(b, fim - 10, 3);
  const v = p.ver(zero);
  const esperado = [[0, 'A'], [2.92, 'c1=127'], [4.92, 'c1=0'], [4.92, 'B'], [4.97, 'dly=127'], [5.92, 'dly=0'], [6.92, 'C']];
  assert.deepEqual(so(v), so(esperado));
  v.forEach(([s, x], i) => assert.ok(Math.abs(s - esperado[i][0]) < 0.003, `${x} em ${s}, esperava ${esperado[i][0]}`));
});

test('emenda sem aviso, e próxima com o mesmo patch: manda de novo (pode ter havido troca no pé)', () => {
  const p = palco();
  p.tocar(musica('a', 10, [[0, 'A']]), 9, 10);
  p.tocar(musica('b', 10, [[0, 'A']]), 0.01, 1);
  assert.deepEqual(so(p.ver(0)), ['A', 'A']);
});

test('emenda anunciada que não acontece: volta o patch da música', () => {
  const a = musica('a', 10, [[0, 'A']]), b = musica('b', 10, [[0, 'B']]);
  const p = palco({ antecipacao: 0.2 });
  p.tocar(a, 5, 9.95, { segue: { musica: b, mapa: mapaDa(b), dur: 10 } });
  p.tocar(a, 2, 3);
  assert.deepEqual(so(p.ver(0)), ['A', 'B', 'A']);
});

test('pausa: não mexe. Volta: manda o que vale. Soluço da conexão: não repete', () => {
  const m = musica('m', 30, [[0, 'A'], [10, 'B']]);
  const p = palco();
  const onde = p.tocar(m, 9, 11);
  p.ver(0);
  p.parado(m, onde, 6, { pausado: true });
  assert.deepEqual(so(p.ver(0)), []);
  const la = p.tocar(m, onde, 12);
  assert.deepEqual(so(p.ver(0)), ['B']);
  p.parado(null, null, 0.4);
  p.tocar(m, la + 0.4, 14);
  assert.deepEqual(so(p.ver(0)), []);
});

test('parou: 3 s depois entra o patch de onde o cursor está; no GO manda na hora', () => {
  const a = musica('a', 10, [[0, 'A']]), b = musica('b', 10, [[4, 'B']]);
  const p = palco();
  p.tocar(a, 8, 10); p.ver(0);
  const zero = p.t;
  p.parado(b, 0, 5);
  const v = p.ver(zero);
  assert.deepEqual(so(v), ['B'], 'o primeiro patch dela, uma vez');
  assert.ok(v[0][0] >= 3 && v[0][0] < 3.1);
  p.tocar(a, 0, 1);
  assert.deepEqual(so(p.ver(0)), ['A']);
  p.parado(a, 1, 5);
  assert.deepEqual(so(p.ver(0)), [], 'já está nele');
  p.parado(b, 0, 5, { previa: true });
  assert.deepEqual(so(p.ver(0)), [], 'cursor da prévia não troca nada');
});

test('preset apagado ou sem patch: não manda nem quebra', () => {
  const p = palco();
  p.tocar(musica('m', 10, [[0, 'sumiu'], [1, 'X'], [2, 'B']], [{ tipo: 'ctrl', alvo: 1, s: 1.5, d: 1 }]), 0, 3);
  assert.deepEqual(so(p.ver(0)), ['c1=127', 'B', 'c1=127', 'c1=0']);
});

test('o show gravado do Reaper inteiro: um patch por música, sem troca repetida nem faltando', () => {
  const captura = zlib.gunzipSync(fs.readFileSync(new URL('./captura-mi-show.txt.gz', import.meta.url))).toString().trim().split('\n')
    .map(l => { const [t, hex] = l.split('\t'); return { t: Number(t) * 1000, bytes: hex.split(' ').map(h => parseInt(h, 16)) }; });
  const leitor = criarLeitor();
  const seq = criarSequencia();
  const porNome = new Map(), presets = new Map(), saiu = [];
  let prox = 0, tocava = null, plays = 0, trocas = 0;
  const daRegiao = r => {
    if (!porNome.has(r.nome)) {
      const id = `s${porNome.size}`;
      presets.set(id, { id, nome: r.nome, patch: `${String(porNome.size + 1).padStart(2, '0')}-A` });
      porNome.set(r.nome, limparMusicas({ musicas: [{ id, nome: r.nome, cues: [], bpm: 120, mapa: { qn: r.qn[1] - r.qn[0], dur: r.fim - r.inicio, tempo: r.pontos.slice(0, -1).map(([q, s, b]) => [q - r.qn[0], s - r.inicio, b]), compassos: [[0, 4, 4]], partes: [] }, patches: [{ id: 'p', preset: id, qn: 0 }] }] }).musicas[0]);
    }
    return porNome.get(r.nome);
  };
  for (const { t, bytes } of captura) {
    for (; prox < t; prox += 25) {
      const e = leitor.estado(prox);
      const r = e.regioes.find(x => e.posicao >= x.inicio && e.posicao < x.fim);
      const m = r && daRegiao(r);
      const s = e.segue && e.regioes.find(x => x.guid === e.proximaGuid);
      const seguinte = s && daRegiao(s);
      const tocando = Boolean(m && e.tocando);
      if (tocando && tocava !== m.id) { if (tocava === null) plays++; else trocas++; }
      tocava = tocando ? m.id : null;
      const q = seq.quadro({ t: prox / 1000, tocando, pausado: e.pausado, musica: m, mapa: m && mapaDa(m), seg: r && e.posicao - r.inicio, dur: r && r.fim - r.inicio, segue: seguinte ? { musica: seguinte, mapa: mapaDa(seguinte), dur: mapaDa(seguinte).dur } : null },
        { presets, canal: 1, antecipacao: 0.02, espera: 0.05 });
      for (const x of q.mensagens) if (x.bytes[0] === 0xc0) saiu.push({ t: x.em, patch: x.bytes[1] / 4, tocando, certo: m && Number(m.id.slice(1)) });
    }
    leitor.receber(bytes, t);
  }
  const noShow = saiu.filter(x => x.tocando);
  console.log(`    ${plays} plays e ${trocas} emendas: ${noShow.length} trocas tocando, ${saiu.length - noShow.length} com o show parado`);
  assert.deepEqual([trocas, noShow.length], [3, plays + trocas]);
  const seguidas = noShow.filter((x, i) => i && x.patch === noShow[i - 1].patch && x.t - noShow[i - 1].t < 1);
  assert.deepEqual(seguidas, []);
});

test('saídas: principal some e entra a reserva; volta só parado; sem automação, nada', () => {
  const portas = {};
  const abrir = (_, nome) => (portas[nome] = { estado: { porta: nome, ligada: true, erro: null }, foi: [], enviar(m) { if (!this.estado.ligada) return false; this.foi.push(...m); return true; }, limpar() {}, parar: async () => {} });
  const ped = criarPedaleira({ nativeDir: '', presets: () => [...PRESETS.values()], abrir });
  const cfg = { ativa: true, saida: 'USB', reserva: 'BT', canal: 1, antecipacao: 0, antecipacaoReserva: 0, espera: 0 };
  ped.configurar(cfg);
  const m = musica('m', 60, [[0, 'A'], [30, 'B']]);
  let t = 10, seg = 0;
  const rodar = (dura, tocando = true, mais = {}) => { for (const fim = t + dura; t < fim; t += 0.025, seg += tocando ? 0.025 : 0) ped.quadro({ t, tocando, musica: m, mapa: mapaDa(m), seg, dur: 60, segue: null, ...mais }); };
  const pcs = nome => portas[nome].foi.splice(0).filter(b => b[0] === 0xc0).map(b => 'ABC'[b[1]]);
  rodar(2);
  assert.deepEqual([pcs('USB'), pcs('BT')], [['A'], []]);
  portas.USB.estado.ligada = false;
  rodar(0.4);
  assert.deepEqual(pcs('BT'), []);
  rodar(1);
  assert.deepEqual([pcs('USB'), pcs('BT'), ped.publico().emUso], [[], ['A'], 'reserva']);
  portas.USB.estado.ligada = true;
  rodar(2);
  assert.equal(ped.publico().emUso, 'reserva', 'tocando, não volta sozinha');
  rodar(4, false);
  assert.deepEqual([ped.publico().emUso, pcs('USB'), pcs('BT')], ['principal', ['A'], []]);
  ped.acao({ tipo: 'patch', id: 'c' });
  assert.deepEqual([pcs('USB'), ped.publico().preset, ped.publico().naMao], [['C'], 'c', true]);
  ped.configurar({ ...cfg, ativa: false });
  rodar(2);
  assert.deepEqual(pcs('USB'), []);
  ped.configurar(cfg);
  rodar(1, true, { previa: true });
  assert.deepEqual(pcs('USB'), [], 'a prévia começa muda');
  ped.acao({ tipo: 'ouvir', valor: true });
  rodar(1, true, { previa: true });
  assert.deepEqual(pcs('USB'), ['A']);
  ped.quadro({ t, tocando: true, musica: {}, mapa: null, seg: 0 }); // quebrado: avisa e não derruba a luz
  assert.ok(ped.publico().erro);
  assert.throws(() => { ped.configurar({ ...cfg, saida: null, reserva: null }); ped.acao({ tipo: 'patch', id: 'a' }); }, /não está ligada/);
});

test('de ponta a ponta: a prévia no motor de verdade chega na pedaleira simulada', { skip: process.platform !== 'darwin', timeout: 15000 }, async t => {
  const nativeDir = path.resolve(import.meta.dirname, '../native');
  const nome = `Pedaleira motor ${process.pid}`;
  const falsa = spawn(compilarMidi(nativeDir, 'pedaleira-falsa'), [nome], { stdio: ['pipe', 'pipe', 'inherit'] });
  let texto = '';
  falsa.stdout.on('data', d => { texto += d; });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-ped-motor-'));
  const dados = criarDados(dir);
  dados.salvar('pedaleira', { presets: [{ id: 'a', nome: 'Limpo', patch: '01-A' }, { id: 'b', nome: 'Solo', patch: '01-B' }] });
  dados.salvar('musicas', { musicas: [{ id: 'm1', nome: 'T', bpm: 120, cues: [], patches: [{ id: 'p1', preset: 'a', qn: 0 }, { id: 'p2', preset: 'b', qn: 1 }] }] });
  dados.salvar('ajustes', { ...dados.ajustes, pedaleira: { saida: nome } });
  const reaper = { estado: { conectado: false, tocando: false, regioes: [] }, posicaoAgora: () => -1, regiaoEm: () => null, configurar() {} };
  const pedaleira = criarPedaleira({ nativeDir, presets: () => dados.pedaleira });
  const motor = criarMotor({ dados, reaper, dmx: { estado: {}, configurar() {}, enviar() {} }, pedaleira });
  t.after(async () => { motor.parar(); await pedaleira.parar(); falsa.stdin.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  const ate = async f => { const fim = Date.now() + 6000; while (!f()) { assert.ok(Date.now() < fim, `não chegou: ${texto}`); await new Promise(r => setTimeout(r, 10)); } };
  await ate(() => motor.publico().pedaleira.ligada);
  pedaleira.acao({ tipo: 'ouvir', valor: true });
  motor.acao({ tipo: 'ensaio', musica: 'm1', qn: 0, tocando: true });
  await ate(() => /c0 01/.test(texto));
  const pcs = texto.trim().split('\n').map(l => l.split('\t')).filter(l => l[2]?.startsWith('c0'));
  assert.deepEqual(pcs.map(l => l[2]), ['c0 00', 'c0 01']);
  const dif = (pcs[1][1] - pcs[0][1]) / 1000;
  assert.ok(Math.abs(dif - 500) < 40, `${dif} ms entre as trocas, esperava 500`);
  assert.equal(motor.publico().pedaleira.preset, 'b');
});
