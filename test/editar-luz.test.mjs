import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mapaDa, mapaDaRegiao } from '../public/mapa.js';
import { irmaos, limparParte, mover, mudar, porAcento, porCena, tirar } from '../public/editar-luz.js';
import { sincronizar } from '../lib/repertorio.mjs';
import { limparMusicas } from '../lib/dados.mjs';

const reais = JSON.parse(fs.readFileSync(new URL('./mapas-reais.json', import.meta.url)));
const comPartes = (nome, partes) => {
  const r = structuredClone(reais.find(x => x.nome === nome));
  r.partes = partes.map(([n, qn], i) => ({ nome: n, qn: r.qn[0] + qn, seg: 0, guid: `{P${i}}` }));
  return r;
};
const PARTES = [['Verso', 0], ['Refrão 1', 60], ['Ponte', 100], ['Refrão 2', 120], ['Refrão 3', 144]]; // o 3 tem mais espaço
const nova = () => ({ bpm: 133, offset: 0, cues: [], acentos: [], mapa: mapaDaRegiao(comPartes('Cegueira', PARTES)) });
const cues = m => m.cues.map(q => [q.qn, q.cena]);

test('a luz de um refrão vale pros três; sozinha, só pra ele', () => {
  const m = nova();
  porCena(m, 60, 'a', true);
  assert.deepEqual(cues(m), [[60, 'a'], [120, 'a'], [144, 'a']]);
  porCena(m, 120, 'b', false);
  assert.deepEqual(cues(m), [[60, 'a'], [120, 'b'], [144, 'a']]);
  mudar(m, 'cues', m.cues[0], { cena: 'c' }, true);
  assert.deepEqual(cues(m), [[60, 'c'], [120, 'b'], [144, 'c']], 'o que foi mudado sozinho não é irmão');
});

test('acento no meio da parte não cai fora de um refrão mais curto', () => {
  const m = nova();
  porAcento(m, 90, 'flash', 1, true); // 30 depois do começo; o refrão 2 só tem 24
  assert.deepEqual(m.acentos.map(a => a.qn), [90, 174]);
  mover(m, 'acentos', m.acentos[0], 62, true);
  assert.deepEqual(m.acentos.map(a => a.qn), [62, 146]);
  assert.equal(irmaos(m, 'acentos', m.acentos[0], true).length, 2);
  tirar(m, 'acentos', m.acentos[0], false);
  assert.deepEqual(m.acentos.map(a => a.qn), [146]);
});

test('mover em cima de outra luz troca ela; limpar tira só da parte', () => {
  const m = nova();
  porCena(m, 0, 'a', true);
  porCena(m, 10, 'b', true);
  porCena(m, 60, 'c', true);
  mover(m, 'cues', m.cues[1], 0, true);
  assert.deepEqual(cues(m), [[0, 'b'], [60, 'c'], [120, 'c'], [144, 'c']]);
  limparParte(m, mapaDa(m).partes[1], true);
  assert.deepEqual(cues(m), [[0, 'b']]);
});

test('setlist do MI Playback: chegam partes e compassos, e a luz anda com o marker', () => {
  const recebido = partes => ({ v: 1, nome: 'x', itens: [{ guid: comPartes('Cegueira', []).guid, fim: 'para' }], regioes: [comPartes('Cegueira', partes)] });
  let { musicas } = sincronizar([], recebido(PARTES));
  ({ musicas } = limparMusicas({ musicas }));
  assert.equal(musicas[0].mapa.partes.length, 5);
  assert.deepEqual(musicas[0].mapa.compassos[1], [120, 6, 4]);
  porCena(musicas[0], 60, 'a', true);
  musicas[0].bpm = 100; // com o mapa, quem manda é o Reaper
  const movidas = PARTES.map(([n, q]) => [n, n === 'Refrão 1' ? 70 : q]);
  ({ musicas } = limparMusicas(sincronizar(musicas, recebido(movidas))));
  assert.deepEqual(cues(musicas[0]), [[70, 'a'], [120, 'a'], [144, 'a']]);
  assert.equal(musicas[0].bpm, 133);
  const antigo = recebido(PARTES);
  delete antigo.regioes[0].tempo;
  assert.equal(sincronizar(musicas, antigo).musicas[0].mapa.partes.length, 5, 'MI Playback antigo não apaga as partes');
});
