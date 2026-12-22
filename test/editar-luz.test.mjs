import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fimDoTamanho, mapaDa, mapaDaRegiao, tamanhoDe } from '../public/mapa.js';
import { cortar, esticarAcento, porNoVazio, apagarNaParte, apagarTroca, apagarVarios, colar, copiar, copiarParte, irmaos, moverVarios, limparParte, mover, moverBloco, mudar, porAcento, porCena, porTamanho, porVisual, tirar } from '../public/editar-luz.js';
import { limparVisual } from '../public/telao.js';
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

test('mover o bloco inteiro: anda com o tamanho, o lugar de antes volta pro que vinha antes', () => {
  const m = { id: 'a', nome: 'A', bpm: 120, cues: [], acentos: [], telao: [], mapa: null };
  const vazio = { cena: null };
  porCena(m, 0, 'a', false);
  porCena(m, 16, 'b', false);
  porTamanho(m, 'cues', m.cues[1], 2, 'compassos', false, vazio); // b de 16 a 24, depois volta a
  porCena(m, 40, 'c', false);
  assert.deepEqual(cues(m), [[0, 'a'], [16, 'b'], [24, 'a'], [40, 'c']]);
  const b = () => m.cues.find(q => q.cena === 'b');
  moverBloco(m, 'cues', b(), 28, false, vazio);
  assert.deepEqual(cues(m), [[0, 'a'], [28, 'b'], [36, 'a'], [40, 'c']], 'a volta que sobrou some; no fim volta a');
  moverBloco(m, 'cues', b(), 36, false, vazio);
  assert.deepEqual(cues(m), [[0, 'a'], [36, 'b'], [44, 'c']], 'cobre o começo do c; no fim volta o c');
  moverBloco(m, 'cues', b(), 4, false, vazio);
  assert.deepEqual(cues(m), [[0, 'a'], [4, 'b'], [12, 'a'], [44, 'c']], 'onde estava, o a continua até o c');
  moverBloco(m, 'cues', b(), 0, false, vazio);
  assert.deepEqual(cues(m), [[0, 'b'], [8, 'a'], [44, 'c']], 'cobre o a do começo');
  assert.deepEqual(cues(limparMusicas({ musicas: [m] }).musicas[0]), cues(m), 'sobrevive ao disco');
});

test('mover o bloco sem nada antes deixa vazio onde estava, e vale pros refrões iguais', () => {
  const m = nova();
  porCena(m, 60, 'r', true);
  porTamanho(m, 'cues', m.cues[0], 4, 'batidas', true, { cena: null });
  assert.deepEqual(cues(m), [[60, 'r'], [64, null], [120, 'r'], [124, null], [144, 'r'], [148, null]]);
  moverBloco(m, 'cues', m.cues[0], 62, true, { cena: null });
  assert.deepEqual(cues(m), [[62, 'r'], [66, null], [122, 'r'], [126, null], [146, 'r'], [150, null]]);
});

test('copiar e colar acentos: mesma distância entre eles, sem duplicar', () => {
  const m = nova();
  porAcento(m, 4, 'flash', 1, false);
  porAcento(m, 6, 'strobo', 2, false);
  const copia = copiar(m, { acentos: m.acentos });
  const ids = colar(m, 20, copia, false);
  assert.deepEqual(m.acentos.map(a => [a.qn, a.tipo, a.dur]), [[4, 'flash', 1], [6, 'strobo', 2], [20, 'flash', 1], [22, 'strobo', 2]]);
  assert.equal(ids.acentos.length, 2);
  colar(m, 20, copia, false);
  assert.equal(m.acentos.length, 4, 'colar de novo no mesmo lugar não duplica');
  colar(m, 64, copia, true);
  assert.deepEqual(m.acentos.slice(4).map(a => a.qn), [64, 66, 124, 126, 148, 150], 'nos três refrões');
});

test('colar luz cobre o trecho e devolve a de antes no fim', () => {
  const m = nova();
  porCena(m, 0, 'a', false);
  porCena(m, 8, 'b', false);
  porCena(m, 12, 'c', false);
  const copia = copiar(m, { cues: [m.cues[1], m.cues[2]] }, 16);
  assert.deepEqual(copia.cues.map(b => [b.o, b.dur, b.campos.cena]), [[0, 4, 'b'], [4, 4, 'c']]);
  colar(m, 30, copia, false);
  assert.deepEqual(cues(m), [[0, 'a'], [8, 'b'], [12, 'c'], [30, 'b'], [34, 'c']], 'a c continua valendo depois (sem troca repetida)');
});

test('copiar uma parte leva a luz que vale no começo dela e os acentos', () => {
  const m = nova();
  porCena(m, 0, 'a', false);
  porCena(m, 70, 'b', false);
  porAcento(m, 62, 'flash', 1, false);
  porCena(m, 120, 'c', false);
  const copia = copiarParte(m, mapaDa(m).partes[1]); // Refrão 1: 60–100
  assert.deepEqual(copia.cues.map(b => [b.o, b.dur, b.campos.cena]), [[0, 10, 'a'], [10, 30, 'b']]);
  assert.deepEqual(copia.acentos.map(a => a.o), [2]);
  colar(m, 100, copia, false); // na Ponte
  assert.deepEqual(cues(m), [[0, 'a'], [70, 'b'], [100, 'a'], [110, 'b'], [120, 'c']], 'a ponte é menor: não passa pro refrão 2');
  assert.deepEqual(m.acentos.map(a => a.qn), [62, 102]);
});

test('mover e apagar vários de uma vez', () => {
  const m = nova();
  porAcento(m, 4, 'flash', 1, false);
  porAcento(m, 5, 'flash', 1, false);
  porAcento(m, 30, 'blackout', 1, false);
  moverVarios(m, 'acentos', m.acentos.slice(0, 2), 1, false);
  assert.deepEqual(m.acentos.map(a => a.qn), [5, 6, 30], 'andam juntos, sem um apagar o outro');
  apagarVarios(m, 'acentos', m.acentos.slice(0, 2), false);
  assert.deepEqual(m.acentos.map(a => a.qn), [30]);
  porCena(m, 0, 'a', false);
  porCena(m, 10, 'b', false);
  porCena(m, 20, 'c', false);
  apagarVarios(m, 'cues', [m.cues[1], m.cues[2]], false);
  assert.deepEqual(cues(m), [[0, 'a'], [10, null]]);
});

test('clique duplo no vazio: preenche só aquele espaço, dentro da parte', () => {
  const m = nova();
  porCena(m, 0, 'a', false);
  porCena(m, 40, 'b', false);
  apagarTroca(m, 'cues', m.cues[0], false); // 0–40 vazio (o Verso vai até 60)
  assert.deepEqual(cues(m), [[40, 'b']]);
  const id = porNoVazio(m, 'cues', 12, { cena: 'nova' });
  assert.deepEqual(cues(m), [[0, 'nova'], [40, 'b']], 'do começo do vazio até onde ele acaba');
  assert.equal(m.cues[0].id, id);
  assert.equal(porNoVazio(m, 'cues', 12, { cena: 'x' }), null, 'onde já tem luz, não mexe');
  const m2 = nova();
  porCena(m2, 130, 'c', false);
  apagarTroca(m2, 'cues', m2.cues[0], false); // nada até o fim
  porNoVazio(m2, 'cues', 70, { cena: 'nova' }); // no Refrão 1 (60–100)
  assert.deepEqual(cues(m2), [[60, 'nova'], [100, null]], 'pára no fim da parte: dali volta o vazio');
});

test('lâmina: corta a luz em dois pedaços iguais, que depois mudam separados', () => {
  const m = nova();
  porCena(m, 0, 'a', false);
  porCena(m, 40, 'b', false);
  const id = cortar(m, 'cues', 16, false);
  assert.ok(id);
  assert.deepEqual(cues(m), [[0, 'a'], [16, 'a'], [40, 'b']]);
  mudar(m, 'cues', m.cues.find(q => q.id === id), { cena: 'c' }, false);
  assert.deepEqual(cues(m), [[0, 'a'], [16, 'c'], [40, 'b']], 'o pedaço de depois muda sozinho');
  assert.equal(cortar(m, 'cues', 16, false), null, 'em cima de uma troca não corta');
  assert.equal(cortar(m, 'cues', 16.05, false), null, 'nem deixa pedaço minúsculo');
  porCena(m, 50, null, false);
  assert.equal(cortar(m, 'cues', 55, false), null, 'trecho vazio não corta');
  assert.deepEqual(cues(limparMusicas({ musicas: [{ ...m, id: 'x', nome: 'X' }] }).musicas[0]), cues(m), 'sobrevive ao disco');
});

test('lâmina com os refrões juntos corta no mesmo ponto de cada um', () => {
  const m = nova();
  porCena(m, 60, 'a', true);
  porCena(m, 100, 'p', false);
  cortar(m, 'cues', 68, true);
  assert.deepEqual(cues(m), [[60, 'a'], [68, 'a'], [100, 'p'], [120, 'a'], [128, 'a'], [144, 'a'], [152, 'a']]);
});

test('lâmina no telão: o pedaço novo entra seco e o vídeo continua de onde estava', () => {
  const m = { ...nova(), telao: [] };
  const mapa = mapaDa(m);
  porVisual(m, 0, { ...limparVisual({ midia: { nome: 'clipe.mp4' } }), transicao: { tipo: 'fade', batidas: 1 } }, false);
  const id = cortar(m, 'telao', 20, false);
  const [a, b] = m.telao;
  assert.equal(b.id, id);
  assert.equal(a.transicao?.tipo, 'fade');
  assert.equal(b.transicao, undefined, 'corte seco entre os pedaços');
  assert.ok(Math.abs(b.midia.inicio - mapa.segDe(20)) < 0.01, 'o vídeo segue do ponto do corte');
  cortar(m, 'telao', 30, false);
  assert.ok(Math.abs(m.telao[2].midia.inicio - mapa.segDe(30)) < 0.01, 'cortando de novo, soma');
  assert.equal(limparVisual(m.telao[2]).midia.inicio, m.telao[2].midia.inicio, 'o disco guarda');
});

test('lâmina no telão: a saída fica com o pedaço de trás (é ele que sai pro próximo)', () => {
  const m = { ...nova(), telao: [] };
  porVisual(m, 0, { ...limparVisual({ config: { scene: 3 } }), saida: { tipo: 'fade', batidas: 2 } }, false);
  porVisual(m, 40, limparVisual({ preto: true }), false);
  cortar(m, 'telao', 20, false);
  assert.deepEqual(m.telao.map(v => v.saida?.tipo ?? null), [null, 'fade', null]);
  const guardado = limparMusicas({ musicas: [{ ...m, id: 'x', nome: 'X' }] }).musicas[0].telao;
  assert.deepEqual(guardado[1].saida, { tipo: 'fade', batidas: 2 }, 'o disco guarda a saída');
});

test('as pontas do acento mudam o começo e o fim; nos refrões iguais também', () => {
  const m = nova();
  porAcento(m, 90, 'strobo', 1, true);
  assert.deepEqual(m.acentos.map(a => [a.qn, a.dur]), [[90, 1], [174, 1]]);
  esticarAcento(m, m.acentos[0], 90, 94, true); // o fim vai pra 4 batidas
  assert.deepEqual(m.acentos.map(a => [a.qn, a.dur]), [[90, 4], [174, 4]]);
  esticarAcento(m, m.acentos[0], 88, 94, true); // o começo volta 2, o fim fica
  assert.deepEqual(m.acentos.map(a => [a.qn, a.dur]), [[88, 6], [172, 6]]);
  esticarAcento(m, m.acentos[0], 88, 88, false); // não some: no mínimo 1/32
  assert.deepEqual(m.acentos.map(a => [a.qn, a.dur]), [[88, 0.125], [172, 6]]);
});
