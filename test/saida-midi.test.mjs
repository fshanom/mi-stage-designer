// Manda MIDI de verdade pelo CoreMIDI para uma pedaleira falsa. Não toca em nenhuma porta do show.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { criarSaidaMidi, compilarMidi, listarSaidas } from '../lib/saida-midi.mjs';
import { trocarPatch, nomeDoPatch } from '../public/gp200.js';

const NATIVE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'native');
const NOME = `Pedaleira falsa ${process.pid}`;
const mac = { skip: process.platform !== 'darwin' && 'só no Mac', timeout: 20000 };
const dormir = ms => new Promise(r => setTimeout(r, ms));
async function ate(cond, oque) {
  const fim = performance.now() + 5000;
  while (!cond()) { if (performance.now() > fim) throw new Error(`não aconteceu: ${oque}`); await dormir(5); }
}
async function falsa(nome) {
  const p = spawn(compilarMidi(NATIVE, 'pedaleira-falsa'), [nome], { stdio: ['pipe', 'pipe', 'inherit'] });
  const chegou = [];
  let pronta = false, resto = '';
  p.stdout.on('data', d => {
    const linhas = (resto + d).split('\n');
    resto = linhas.pop();
    for (const l of linhas) {
      const [tipo, us, hex] = l.split('\t');
      if (tipo === 'pronta') pronta = true;
      else chegou.push({ ms: Number(us) / 1000, hex });
    }
  });
  await ate(() => pronta, 'pedaleira falsa pronta');
  return { chegou, sair: () => new Promise(r => { p.once('close', r); p.stdin.end(); }) };
}

test('saída MIDI: ordem, hora marcada, cancelar, e a porta que some e volta', mac, async t => {
  let ped = await falsa(NOME);
  const avisos = [];
  const saida = criarSaidaMidi(NATIVE, NOME, { aoMudar: e => avisos.push(e.ligada) });
  t.after(async () => { await saida.parar(); await ped.sair(); });
  await ate(() => saida.estado.ligada, 'saída ligada');
  assert.ok((await listarSaidas(NATIVE)).includes(NOME));

  // 200 trocas seguidas: todas chegam, na ordem
  const esperado = [];
  for (let i = 0; i < 200; i++) {
    const m = trocarPatch(nomeDoPatch(i));
    esperado.push(...m.map(x => x.map(b => b.toString(16).padStart(2, '0')).join(' ')));
    assert.equal(saida.enviar(m), true);
  }
  await ate(() => ped.chegou.length >= 400, '400 mensagens');
  assert.deepEqual(ped.chegou.map(c => c.hex), esperado);

  // Hora marcada: a segunda sai 200 ms depois da primeira
  ped.chegou.length = 0;
  saida.enviar([[0xb0, 69, 127]], 100);
  saida.enviar([[0xb0, 69, 0]], 300);
  await ate(() => ped.chegou.length === 2, 'as duas agendadas');
  const dif = ped.chegou[1].ms - ped.chegou[0].ms;
  assert.ok(Math.abs(dif - 200) < 30, `intervalo de ${dif.toFixed(1)} ms`);

  // Pulou de lugar na música: o que estava agendado não sai
  ped.chegou.length = 0;
  saida.enviar([[0xc0, 9]], 300);
  await dormir(50);
  saida.limpar();
  saida.enviar([[0xc0, 3]]);
  await dormir(500);
  assert.deepEqual(ped.chegou.map(c => c.hex), ['c0 03']);

  // Porta some: avisa e recusa. Volta: liga sozinha
  await ped.sair();
  await ate(() => !saida.estado.ligada, 'aviso de que sumiu');
  assert.equal(saida.enviar([[0xc0, 1]]), false);
  assert.match(saida.estado.erro, /não apareceu/);
  ped = await falsa(NOME);
  await ate(() => saida.estado.ligada, 'saída de volta');
  saida.enviar([[0xc0, 2]]);
  await ate(() => ped.chegou.length === 1, 'mensagem depois de voltar');
  assert.equal(ped.chegou[0].hex, 'c0 02');
  assert.deepEqual(avisos, [true, false, true]);
  assert.equal(saida.estado.perdidas, 0);
});

test('sem a porta: não manda e diz por quê', mac, async t => {
  const saida = criarSaidaMidi(NATIVE, `${NOME} que não existe`);
  t.after(() => saida.parar());
  await ate(() => saida.estado.erro, 'erro');
  assert.equal(saida.enviar([[0xc0, 0]]), false);
});
