// As edições das faixas Patch e Toques da linha do tempo.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mapaDaRegiao, posicionar } from '../public/mapa.js';
import {
  apagarNaParte, apagarTroca, apagarVarios, colar, copiar, copiarParte, copiarPedaleira, cortar, esticarAcento, limparParte,
  limparPedaleiraDaParte, mover, moverVarios, mudar, porPreset, porTamanho, porToque, tirar
} from '../public/editar-luz.js';
import { limparMusicas } from '../lib/dados.mjs';

const reais = JSON.parse(fs.readFileSync(new URL('./mapas-reais.json', import.meta.url)));
const PARTES = [['Verso', 0], ['Refrão 1', 60], ['Ponte', 100], ['Refrão 2', 120], ['Refrão 3', 144]];
function nova() {
  const r = structuredClone(reais.find(x => x.nome === 'Cegueira'));
  r.partes = PARTES.map(([nome, qn], i) => ({ nome, qn: r.qn[0] + qn, seg: 0, guid: `{P${i}}` }));
  return posicionar({ bpm: 133, offset: 0, cues: [{ id: 'l1', cena: 'a', qn: 0 }], acentos: [], telao: [], mapa: mapaDaRegiao(r) });
}
const patches = m => m.patches.map(p => [p.qn, p.preset]);
const toques = m => m.toques.map(t => [t.qn, `${t.tipo}:${t.alvo}`, t.dur]);
const parte = (m, nome) => m.mapa && PARTES.map(([n, qn], i) => ({ i, nome: n, base: n.replace(/ \d$/, ''), marker: true, qn, fim: PARTES[i + 1]?.[1] ?? 168 })).find(p => p.nome === nome);

test('um patch no refrão vale pros três; sozinho, só pra ele', () => {
  const m = nova();
  porPreset(m, 60, 'solo', true);
  assert.deepEqual(patches(m), [[60, 'solo'], [120, 'solo'], [144, 'solo']]);
  mudar(m, 'patches', m.patches[1], { preset: 'limpo' }, false);
  assert.deepEqual(patches(m), [[60, 'solo'], [120, 'limpo'], [144, 'solo']]);
  mudar(m, 'patches', m.patches[0], { preset: 'drive' }, true);
  assert.deepEqual(patches(m), [[60, 'drive'], [120, 'limpo'], [144, 'drive']], 'o que foi mudado sozinho não é irmão');
  assert.equal(m.cues.length, 1, 'a luz não muda');
});

test('apagar um patch: continua o de antes, sem espaço vazio', () => {
  const m = nova();
  porPreset(m, 0, 'limpo', false);
  porPreset(m, 60, 'solo', true);
  apagarTroca(m, 'patches', m.patches[1], true);
  assert.deepEqual(patches(m), [[0, 'limpo']]);
  porPreset(m, 60, 'solo', false);
  porPreset(m, 100, 'drive', false);
  apagarVarios(m, 'patches', [m.patches[1], m.patches[2]], false);
  assert.deepEqual(patches(m), [[0, 'limpo']]);
});

test('limpar a parte tira só a pedaleira, e o que vinha depois não muda', () => {
  const m = nova();
  porPreset(m, 0, 'limpo', false);
  porPreset(m, 70, 'solo', false); // vale também na Ponte
  porToque(m, 62, { tipo: 'ctrl', alvo: 1, liga: true }, 4, false);
  porToque(m, 104, { tipo: 'ctrl', alvo: 2, liga: true }, 4, false);
  limparPedaleiraDaParte(m, parte(m, 'Refrão 1'), false);
  assert.deepEqual(patches(m), [[0, 'limpo'], [100, 'solo']]);
  assert.deepEqual(toques(m), [[104, 'ctrl:2', 4]]);
  assert.equal(m.cues.length, 1);
  apagarNaParte(m, 'patches', parte(m, 'Refrão 1'), false); // nada começa ali
  assert.deepEqual(patches(m), [[0, 'limpo'], [100, 'solo']]);
  limparParte(m, parte(m, 'Ponte'), false); // limpar a luz não mexe na pedaleira
  assert.deepEqual(patches(m), [[0, 'limpo'], [100, 'solo']]);
  assert.equal(m.toques.length, 1);
});

test('toques: o mesmo alvo não dobra, alvos diferentes ficam juntos, e tudo anda pelas partes iguais', () => {
  const m = nova();
  const id = porToque(m, 64, { tipo: 'ctrl', alvo: 1, liga: true }, 2, true);
  assert.equal(porToque(m, 64, { tipo: 'ctrl', alvo: 1, liga: true }, 2, true), null);
  assert.ok(porToque(m, 64, { tipo: 'modulo', alvo: 'DLY', liga: true }, 2, false));
  assert.deepEqual(toques(m).filter(t => t[1] === 'ctrl:1'), [[64, 'ctrl:1', 2], [124, 'ctrl:1', 2], [148, 'ctrl:1', 2]]);
  const pega = () => m.toques.find(t => t.id === id);
  esticarAcento(m, pega(), 65, 69, true, 'toques');
  assert.deepEqual(toques(m).filter(t => t[1] === 'ctrl:1'), [[65, 'ctrl:1', 4], [125, 'ctrl:1', 4], [149, 'ctrl:1', 4]]);
  mover(m, 'toques', pega(), 64, true); // em cima do Delay: os dois ficam
  assert.equal(m.toques.length, 4);
  porTamanho(m, 'toques', pega(), 1, 'compassos', false); // aqui é 5/4
  assert.equal(pega().dur, 5);
  moverVarios(m, 'toques', m.toques.filter(t => t.qn === 64), 1, false);
  assert.equal(m.toques.filter(t => t.qn === 65).length, 2);
  tirar(m, 'toques', pega(), true);
  assert.equal(m.toques.filter(t => t.tipo === 'ctrl').length, 2, 'o que andou sozinho não é mais irmão');
});

test('trocar o alvo de um toque deixa só os campos dele depois de gravar', () => {
  const m = { id: 'm1', nome: 'X', ...nova() };
  porToque(m, 10, { tipo: 'ctrl', alvo: 1, liga: true }, 2, false);
  mudar(m, 'toques', m.toques[0], { tipo: 'valor', alvo: 'volume', liga: undefined, de: 30, ate: 80 }, false);
  const [t] = limparMusicas(JSON.parse(JSON.stringify({ musicas: [m] }))).musicas[0].toques;
  assert.deepEqual([t.tipo, t.alvo, t.de, t.ate, 'liga' in t], ['valor', 'volume', 30, 80, false]);
});

test('lâmina: o mesmo patch em dois pedaços; no trecho sem patch não corta', () => {
  const m = nova();
  porPreset(m, 20, 'limpo', false);
  assert.equal(cortar(m, 'patches', 10, false), null);
  assert.ok(cortar(m, 'patches', 40, false));
  assert.deepEqual(patches(m), [[20, 'limpo'], [40, 'limpo']]);
});

test('copiar e colar: o patch leva o tamanho e no fim volta o de antes; os toques vão junto', () => {
  const m = nova();
  porPreset(m, 0, 'limpo', false);
  porPreset(m, 20, 'solo', false);
  porPreset(m, 28, 'limpo', false);
  porToque(m, 22, { tipo: 'valor', alvo: 'volume', de: 30, ate: 80 }, 4, false);
  const copia = copiar(m, { patches: [m.patches[1]], toques: m.toques });
  const ids = colar(m, 104, copia, false);
  assert.deepEqual(patches(m), [[0, 'limpo'], [20, 'solo'], [28, 'limpo'], [104, 'solo'], [112, 'limpo']]);
  assert.deepEqual([ids.patches.length, ids.toques.length], [1, 1]);
  assert.deepEqual([m.toques[1].qn, m.toques[1].de, m.toques[1].ate], [106, 30, 80]);
  // Numa música sem patch antes, o fim não inventa nada
  const outra = nova();
  colar(outra, 0, copia, false);
  assert.deepEqual(patches(outra), [[0, 'solo']]);
});

test('copiar uma parte: a luz e a pedaleira se copiam separadas', () => {
  const m = nova();
  porPreset(m, 0, 'limpo', false);
  porToque(m, 62, { tipo: 'ctrl', alvo: 3, liga: true }, 2, false);
  const r1 = parte(m, 'Refrão 1');
  assert.equal(copiarParte(m, r1).patches.length, 0);
  const copia = copiarPedaleira(m, r1);
  assert.deepEqual([copia.cues.length, copia.patches.length, copia.toques.length], [0, 1, 1]);
  porPreset(m, 100, 'solo', false);
  colar(m, 120, copia, false);
  assert.deepEqual(patches(m), [[0, 'limpo'], [100, 'solo'], [120, 'limpo'], [144, 'solo']]);
  assert.equal(copiarPedaleira(nova(), r1), null);
});
