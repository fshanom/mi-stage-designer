import test from 'node:test';
import assert from 'node:assert/strict';
import * as gp from '../public/gp200.js';

test('patch: nome e número, ida e volta nos 256', () => {
  for (let n = 0; n < 256; n++) assert.equal(gp.numeroDoPatch(gp.nomeDoPatch(n)), n);
  assert.deepEqual([gp.nomeDoPatch(0), gp.nomeDoPatch(127), gp.nomeDoPatch(128), gp.nomeDoPatch(255)], ['01-A', '32-D', '33-A', '64-D']);
  assert.deepEqual([gp.numeroDoPatch('1a'), gp.numeroDoPatch(' 02 B ')], [0, 5]);
  for (const ruim of ['', null, '0-A', '65-A', '01-E', '01', '1-AB']) assert.equal(gp.numeroDoPatch(ruim), null);
});

test('trocar patch: banco antes do PC, como na pedaleira (o manual diz o contrário)', () => {
  assert.deepEqual(gp.trocarPatch('01-A'), [[0xb0, 0, 0], [0xc0, 0]]);
  assert.deepEqual(gp.trocarPatch('32-D'), [[0xb0, 0, 0], [0xc0, 127]]);
  assert.deepEqual(gp.trocarPatch('33-A'), [[0xb0, 0, 1], [0xc0, 0]]);
  assert.deepEqual(gp.trocarPatch('64-D', 16), [[0xbf, 0, 1], [0xcf, 127]]);
  assert.throws(() => gp.trocarPatch('65-A'), RangeError);
});

test('módulos, CTRL, valores, afinador e BPM', () => {
  assert.deepEqual(gp.modulo('PRE', true), [[0xb0, 48, 127]]);
  assert.deepEqual(gp.modulo('dly', false), [[0xb0, 55, 0]]);
  assert.deepEqual(gp.modulo('WAH', true), [[0xb0, 57, 127]]);
  assert.deepEqual([gp.ctrl(1, true), gp.ctrl(4, false)], [[[0xb0, 69, 127]], [[0xb0, 72, 0]]]);
  assert.deepEqual([gp.valor('volume', 80), gp.valor('knob3', 0), gp.valor('expressao', 100)], [[[0xb0, 7, 80]], [[0xb0, 20, 0]], [[0xb0, 11, 100]]]);
  assert.deepEqual([gp.expressaoB(true), gp.afinador(true)], [[[0xb0, 13, 127]], [[0xb0, 58, 127]]]);
  assert.deepEqual(gp.bpm(127), [[0xb0, 73, 0], [0xb0, 74, 127]]);
  assert.deepEqual(gp.bpm(128), [[0xb0, 73, 1], [0xb0, 74, 0]]);
  assert.deepEqual(gp.bpm(250), [[0xb0, 73, 1], [0xb0, 74, 122]]);
});

test('valor fora da faixa não vira byte errado', () => {
  for (const f of [() => gp.valor('volume', 101), () => gp.valor('x', 1), () => gp.valor('toString', 1), () => gp.bpm(39), () => gp.bpm(NaN),
    () => gp.ctrl(5, true), () => gp.modulo('XYZ', true), () => gp.trocarPatch('01-A', 17)]) assert.throws(f, RangeError);
});
