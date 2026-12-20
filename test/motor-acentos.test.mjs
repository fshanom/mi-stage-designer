// O motor com acentos programados: flash e strobo usam a cor ou a cena de cada um.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarDados, limparMusicas } from '../lib/dados.mjs';
import { criarMotor } from '../lib/motor.mjs';

const reaper = { estado: { conectado: false, tocando: false, regioes: [] }, posicaoAgora: () => -1, regiaoEm: () => null, configurar() {} };
const dmx = { estado: {}, configurar() {}, enviar() {} };
const espera = ms => new Promise(ok => setTimeout(ok, ms));

/** Liga o motor numa música com um acento no compasso 2 (qn 4) e devolve a luz de alguns quadros logo depois que ele entra. */
async function luzNoAcento(acento, quadros = 1) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-acento-'));
  const dados = criarDados(dir);
  dados.salvar('musicas', { musicas: [{ id: 'm1', nome: 'Teste', bpm: 120, cues: [], acentos: [{ id: 'a1', qn: 4, dur: 4, ...acento }], telao: [] }] });
  const motor = criarMotor({ dados, reaper, dmx });
  try {
    motor.acao({ tipo: 'ensaio', musica: 'm1', qn: 4, tocando: true });
    await espera(60);
    const vistos = [motor.publico().luz];
    for (let i = 1; i < quadros; i++) { await espera(27); vistos.push(motor.publico().luz); }
    return { luz: vistos[0], vistos };
  } finally {
    motor.parar();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const cores = luz => new Set(Object.values(luz).flat());

test('flash com cor própria: o palco todo acende nela', async () => {
  const { luz } = await luzNoAcento({ tipo: 'flash', cor: '#ff0000' });
  const vistas = [...cores(luz)];
  assert.ok(vistas.length && vistas.every(c => /^#f[0-9a-f]0[0-9]0[0-9]$/.test(c)), `esperava vermelho, veio ${vistas.join(' ')}`);
});

test('flash com uma cena: o clarão é a cena (cada refletor na cor dela), não a cor do flash', async () => {
  const { luz } = await luzNoAcento({ tipo: 'flash', cena: 'funeral' });
  assert.ok(cores(luz).size > 1, `a cena tem cores diferentes por refletor; veio ${[...cores(luz)].join(' ')}`);
});

test('strobo com cor própria: pisca entre ela e o escuro', async () => {
  const { vistos } = await luzNoAcento({ tipo: 'strobo', cor: '#0000ff' }, 12);
  const todas = new Set(vistos.flatMap(l => [...cores(l)]));
  assert.ok([...todas].some(c => /^#0[0-9]0[0-9]f[0-9a-f]$/.test(c)), `esperava azul aceso; veio ${[...todas].join(' ')}`);
  assert.ok(todas.has('#000000'), 'e apagado entre os clarões');
});

test('cor e cena do acento sobrevivem ao disco; blackout não guarda cor', () => {
  const m = { id: 'm1', nome: 'X', bpm: 120, cues: [], telao: [], acentos: [
    { id: 'a', tipo: 'flash', qn: 0, dur: 1, cor: '#FF0000' },
    { id: 'b', tipo: 'strobo', qn: 1, dur: 1, cena: 'funeral' },
    { id: 'c', tipo: 'blackout', qn: 2, dur: 1, cor: '#ff0000' },
    { id: 'd', tipo: 'flash', qn: 3, dur: 1, cor: 'url(x)' }
  ] };
  const [a, b, c, d] = limparMusicas({ musicas: [m] }).musicas[0].acentos;
  assert.equal(a.cor, '#ff0000');
  assert.equal(b.cena, 'funeral');
  assert.equal(c.cor, undefined);
  assert.equal(d.cor, undefined);
});
