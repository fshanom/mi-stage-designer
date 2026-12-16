import test from 'node:test';
import assert from 'node:assert/strict';
import { limparPatch } from '../lib/dados.mjs';
import { foraDasTorres, limparPalco, porNaTorre, torresDePares } from '../public/torres.js';

test('montagem do palco: de 2 em 2 da direita, debaixo pra cima; troca de lugar; limpa o que não existe', () => {
  const ids = ['r1', 'r2', 'r3', 'r4'];
  const palco = limparPalco({ torres: torresDePares(ids) }, ids);
  assert.deepEqual(palco, { emPe: true, torres: [['r4', 'r3'], ['r2', 'r1']] });
  porNaTorre(palco, 'r4', 1, 1);
  assert.deepEqual(palco.torres, [['r1', 'r3'], ['r2', 'r4']]);
  assert.deepEqual(torresDePares(['a', 'b', 'c']), [[null, 'c'], ['b', 'a']]);

  const patch = limparPatch({ fixtures: ids.slice(0, 3).map(id => ({ id, nome: id })), palco: { emPe: false, torres: [['r1', 'r1'], ['r4', 'r2'], 'x'] } });
  assert.deepEqual(patch.palco, { emPe: false, torres: [['r1', null], [null, 'r2'], [null, null]] });
  assert.deepEqual(foraDasTorres(patch.palco, ['r1', 'r2', 'r3']), ['r3']);
  porNaTorre(patch.palco, 'r3', 0, 0); // veio de fora: quem estava lá sai da torre
  assert.deepEqual(foraDasTorres(patch.palco, ['r1', 'r2', 'r3']), ['r1']);
  assert.deepEqual(limparPatch({ fixtures: [] }).palco, { emPe: true, torres: [] }, 'patch antigo, sem montagem');
});
