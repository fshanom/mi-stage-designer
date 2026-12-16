import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fimDoTamanho, mapaDa, mapaDaRegiao, tamanhoDe } from '../public/mapa.js';
import { apagarNaParte, apagarTroca, irmaos, limparParte, mover, mudar, porAcento, porCena, porTamanho, tirar } from '../public/editar-luz.js';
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

test('mover em cima de outra luz troca ela; limpar deixa só aquela parte vazia', () => {
  const m = nova();
  porCena(m, 0, 'a', true);
  porCena(m, 10, 'b', true);
  porCena(m, 60, 'c', true);
  mover(m, 'cues', m.cues[1], 0, true);
  assert.deepEqual(cues(m), [[0, 'b'], [60, 'c'], [120, 'c'], [144, 'c']]);
  limparParte(m, mapaDa(m).partes[1], true);
  assert.deepEqual(cues(m), [[0, 'b'], [60, null], [100, 'c'], [120, null]], 'a ponte, que seguia o refrão, não muda');
});

test('cortar e apagar deixa espaço vazio; a cena de antes não se estica', () => {
  const m = nova();
  porCena(m, 0, 'a', false);
  porCena(m, 20, 'b', false);
  porCena(m, 40, 'c', false);
  apagarTroca(m, 'cues', m.cues[1], false);
  assert.deepEqual(cues(m), [[0, 'a'], [20, null], [40, 'c']]);
  assert.deepEqual(cues(limparMusicas({ musicas: [{ ...m, id: 'x', nome: 'X' }] }).musicas[0]), cues(m), 'sobrevive ao disco');
  apagarTroca(m, 'cues', m.cues[2], false);
  assert.deepEqual(cues(m), [[0, 'a'], [20, null]], 'dois vazios seguidos viram um');
  porCena(m, 20, 'd', false);
  apagarNaParte(m, 'cues', mapaDa(m).partes[0], false); // o pedaço da frente
  assert.deepEqual(cues(m), [[20, 'd']], 'antes da primeira já é vazio');
  apagarNaParte(m, 'cues', mapaDa(m).partes[2], false); // só a ponte, no meio da mesma cena
  assert.deepEqual(cues(m), [[20, 'd'], [100, null], [120, 'd']]);
  tirar(m, 'cues', m.cues[1], false);
  assert.equal(m.cues[1].cena, 'd', 'continuar a de antes tira o espaço');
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

test('tamanho digitado vai e volta em qualquer compasso das músicas de verdade', () => {
  for (const r of reais) {
    const mapa = mapaDa({ mapa: mapaDaRegiao(r) });
    for (const b of mapa.barras.filter((_, i) => i % 7 === 0)) {
      for (const n of [0.5, 1, 3, 20]) {
        for (const u of ['compassos', 'batidas']) {
          const fim = fimDoTamanho(mapa, b.qn, n, u);
          assert.ok(Math.abs(tamanhoDe(mapa, b.qn, fim - b.qn, u) - n) < 0.01, `${r.nome}, compasso ${b.n}: ${n} ${u}`);
        }
      }
      const alvo = mapa.barras[b.n - 1 + 3];
      if (alvo) assert.ok(Math.abs(fimDoTamanho(mapa, b.qn, 3, 'compassos') - alvo.qn) < 0.01, `${r.nome}: 3 compassos acabam no começo de um compasso`);
    }
  }
});

test('blackout de 20 compassos sobrevive ao disco', () => {
  const m = { id: 'a', nome: 'A', bpm: 120, cues: [], acentos: [], telao: [], mapa: null };
  porAcento(m, 0, 'blackout', 1, false);
  porTamanho(m, 'acentos', m.acentos[0], 20, 'compassos', false);
  assert.equal(limparMusicas({ musicas: [m] }).musicas[0].acentos[0].dur, 80);
});

test('tamanho da luz: no fim volta a de antes, crescer empurra a próxima', () => {
  const m = { id: 'a', nome: 'A', bpm: 120, cues: [], acentos: [], telao: [], mapa: null };
  const tam = (i, n, u = 'compassos') => porTamanho(m, 'cues', m.cues[i], n, u, false, { cena: null });
  porCena(m, 0, 'a', false);
  tam(0, 2);
  assert.deepEqual(cues(m), [[0, 'a'], [8, null]], 'sem nada antes: acaba em sem luz');
  assert.deepEqual(cues(limparMusicas({ musicas: [m] }).musicas[0]), [[0, 'a'], [8, null]]);
  tam(0, 4);
  assert.deepEqual(cues(m), [[0, 'a'], [16, null]]);
  porCena(m, 16, 'b', false);
  porCena(m, 32, 'c', false);
  tam(1, 2);
  assert.deepEqual(cues(m), [[0, 'a'], [16, 'b'], [24, 'a'], [32, 'c']]);
  tam(1, 5, 'batidas');
  assert.deepEqual(cues(m), [[0, 'a'], [16, 'b'], [21, 'a'], [32, 'c']], 'encurtar de novo não deixa sobra');
  tam(1, 6);
  assert.deepEqual(cues(m), [[0, 'a'], [16, 'b'], [40, 'c']], 'passou por cima: a última troca vai pro fim');
});

test('tamanho da luz vale pros refrões iguais', () => {
  const m = nova();
  porCena(m, 0, 'v', false);
  porCena(m, 60, 'r', true);
  porTamanho(m, 'cues', m.cues.find(q => q.cena === 'r'), 2, 'batidas', true, { cena: null });
  assert.equal(m.cues.filter(q => q.cena === 'r').length, 3);
  for (const q of m.cues.filter(x => x.cena === 'r')) assert.equal(m.cues[m.cues.indexOf(q) + 1].cena, 'v');
});
