import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarSincronia, sincronizar } from '../lib/repertorio.mjs';
import { criarDados } from '../lib/dados.mjs';
import { esperarSetlist } from '../lib/fonte-show.mjs';

const reg = (guid, nome, bpm = 120) => ({ guid: `{${guid}}`, nome, bpm, seg: [0, 100] });
const msg = (v, regioes, ordem, extra = {}) => ({
  v, nome: 'Show', proj: 'P', regioes,
  itens: ordem.map(g => { const r = regioes.find(x => x.guid === `{${g}}`); return { guid: `{${g}}`, nome: r?.nome ?? 'Sumiu', seg: r?.seg ?? null, fim: 'para', ...extra[g] }; })
});
const A = reg('A', 'Suspiro de Jó', 145), B = reg('B', 'Cegueira', 133), C = reg('C', 'Norte', 158);
const cue = { id: 'q1', tempo: 1, cena: 'c1' };
const nomes = r => r.musicas.map(m => m.nome);

test('setlist novo cria as músicas na ordem, com o BPM; repetir não muda nada', () => {
  const r = sincronizar([], msg(1, [A, B, C], ['B', 'A']));
  assert.deepEqual(nomes(r), ['Cegueira', 'Suspiro de Jó']);
  assert.deepEqual(r.musicas.map(m => m.bpm), [133, 145]);
  assert.deepEqual(sincronizar(r.musicas, msg(1, [A, B, C], ['B', 'A'])), r);
});

test('reordenar e tirar do setlist mantém as cues', () => {
  const r = sincronizar([], msg(1, [A, B, C], ['A', 'B', 'C']));
  r.musicas[0].cues = [cue];
  const r2 = sincronizar(r.musicas, msg(2, [A, B, C], ['C', 'B']));
  assert.deepEqual(nomes(r2), ['Norte', 'Cegueira', 'Suspiro de Jó']);
  assert.deepEqual(r2.musicas[2].cues, [cue]);
  assert.equal(r2.setlist.itens.length, 2);
});

test('renomear no Reaper não perde a luz; nome escolhido aqui fica', () => {
  const r = sincronizar([], msg(1, [A, B], ['A', 'B']));
  r.musicas[0].cues = [cue];
  r.musicas[1].nome = 'Cegueira (versão curta)';
  const r2 = sincronizar(r.musicas, msg(2, [{ ...A, nome: 'Jó' }, { ...B, nome: 'Cega' }], ['A', 'B']));
  assert.deepEqual(nomes(r2), ['Jó', 'Cegueira (versão curta)']);
  assert.deepEqual(r2.musicas.map(m => m.regiao), ['Jó', 'Cega']);
  assert.deepEqual(r2.musicas[0].cues, [cue]);
});

test('música cadastrada à mão ou de outro projeto liga pelo nome, sem acento', () => {
  const antiga = { id: 'x1', nome: 'suspiro de jo', regiao: 'Suspiro de Jo', guid: '{OUTRO}', bpm: 140, offset: 0, cues: [cue] };
  const r = sincronizar([antiga], msg(1, [A, B], ['A']));
  assert.equal(r.musicas.length, 1);
  assert.deepEqual([r.musicas[0].id, r.musicas[0].guid, r.musicas[0].bpm], ['x1', '{A}', 140]); // BPM mexido à mão fica
});

test('BPM acompanha o Reaper até alguém mudar aqui', () => {
  const r = sincronizar([], msg(1, [A, B], ['A', 'B']));
  r.musicas[1].bpm = 66;
  const r2 = sincronizar(r.musicas, msg(2, [{ ...A, bpm: 150 }, { ...B, bpm: 140 }], ['A', 'B']));
  assert.deepEqual(r2.musicas.map(m => m.bpm), [150, 66]);
});

test('música repetida no setlist é uma só; região que sumiu não cria música', () => {
  const r = sincronizar([], msg(1, [A, B], ['A', 'B', 'A', 'Z']));
  assert.equal(r.musicas.length, 2);
  assert.deepEqual(r.setlist.itens.map(i => i.musica), [r.musicas[0].id, r.musicas[1].id, r.musicas[0].id]);
});

test('no servidor: grava uma vez, acompanha setlist vazio sem perder cue e repõe o que a tela apagou sem saber', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-rep-'));
  try {
    const dados = criarDados(dir);
    const reaper = { estado: { setlist: null } };
    const s = criarSincronia({ dados, reaper });
    assert.equal(s.conferir(), false);
    reaper.estado.setlist = msg(1, [A, B], ['A', 'B'], { A: { nota: 'afinação em Ré', pular: true } });
    assert.equal(s.conferir(), true);
    const v = dados.versao;
    assert.equal(s.conferir(), false);
    assert.equal(s.reconciliar(), false);
    assert.equal(dados.versao, v, 'nada mudou, nada gravado');
    assert.deepEqual([dados.setlist.itens[0].nota, dados.setlist.itens[0].pular], ['afinação em Ré', true]);

    // a tela grava uma lista velha, sem a segunda música, com uma cue nova na primeira
    dados.salvar('musicas', { musicas: [{ ...dados.musicas[0], cues: [cue] }] });
    assert.equal(s.reconciliar(), true);
    assert.deepEqual(dados.musicas.map(m => [m.nome, m.cues.length]), [['Suspiro de Jó', 1], ['Cegueira', 0]]);

    reaper.estado.setlist = { ...msg(2, [A, B], []), nome: 'Setlist 2' }; // acabou de ser criado
    assert.equal(s.conferir(), true);
    assert.deepEqual([dados.setlist.nome, dados.setlist.itens.length], ['Setlist 2', 0]);
    assert.deepEqual(dados.musicas.map(m => m.cues.length), [1, 0], 'nada se perde');
    reaper.estado.setlist = { ...msg(3, [A, B], ['B']), nome: 'Setlist 2' }; // ganhou uma música
    assert.equal(s.conferir(), true);
    assert.deepEqual([dados.musicas[0].nome, dados.setlist.itens.length], ['Cegueira', 1]);
    reaper.estado.setlist = msg(4, [A, B], ['A', 'B']); // voltou pro primeiro
    assert.equal(s.conferir(), true);
    assert.deepEqual(dados.musicas.map(m => [m.nome, m.cues.length]), [['Suspiro de Jó', 1], ['Cegueira', 0]]);

    // reabrir o programa sem o MI Playback: o repertório continua
    const denovo = criarDados(dir);
    assert.equal(denovo.setlist.itens.length, 2);
    assert.deepEqual(denovo.musicas.map(m => m.guid), ['{A}', '{B}']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Sincronizar: espera lista nova, só reconecta se nada chega, e explica quando falha', async () => {
  let reconectou = 0;
  const e = { vivo: true, setlistEm: performance.now(), setlist: { v: 1 }, erro: null };
  const midi = { estado: () => e, reconectar: () => { reconectou++; } };
  const pedir = extra => esperarSetlist({ midi, midiLigado: () => true, limite: 120, passo: 5, ...extra });

  await assert.rejects(pedir(), /não respondeu/, 'a lista de antes do clique não vale');
  assert.equal(reconectou, 0, 'com o show no ar, não reconecta');
  setTimeout(() => { e.setlistEm = performance.now(); }, 20);
  assert.equal(await pedir(), e.setlist);

  Object.assign(e, { vivo: false, erro: 'A entrada MIDI "X" não apareceu.' });
  await assert.rejects(pedir(), /não apareceu/);
  assert.equal(reconectou, 1);
  await assert.rejects(pedir({ midiLigado: () => false }), /desligada/);
});

test('Sincronizar: aplica a mesma versão de novo e diz se mudou', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-rep-'));
  try {
    const dados = criarDados(dir);
    const atual = msg(1, [A, B], ['A', 'B']);
    const s = criarSincronia({ dados, reaper: { estado: { setlist: atual }, buscarSetlist: async () => atual } });
    assert.deepEqual(await s.forcar(), { mudou: true, nome: 'Show', total: 2 });
    assert.deepEqual(await s.forcar(), { mudou: false, nome: 'Show', total: 2 });
    dados.salvar('setlist', {});
    assert.equal((await s.forcar()).mudou, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
