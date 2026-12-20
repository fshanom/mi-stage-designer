import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarVisualVivo } from '../lib/visual-vivo.mjs';
import { limparAjustes, limparMusicas } from '../lib/dados.mjs';
import { batidasDoLoop, completarVisual, limparVisual, nomeDoVisual, telaoEm, transicaoNaEmenda } from '../public/telao.js';
import { apagarTroca, limparParte, mudar, mover, porVisual } from '../public/editar-luz.js';
import { mapaDa, mapaDaRegiao } from '../public/mapa.js';

const reais = JSON.parse(fs.readFileSync(new URL('./mapas-reais.json', import.meta.url)));
function comPartes() {
  const r = structuredClone(reais.find(x => x.nome === 'Cegueira'));
  r.partes = [['Verso', 0], ['Refrão 1', 60], ['Ponte', 100], ['Refrão 2', 120]].map(([nome, qn], i) => ({ nome, qn: r.qn[0] + qn, seg: 0, guid: `{P${i}}` }));
  return limparMusicas({ musicas: [{ id: 'a', nome: 'Cegueira', regiao: 'Cegueira', bpm: 133, mapa: mapaDaRegiao(r) }] }).musicas[0];
}
const visual = (scene, mais = {}) => limparVisual({ ...mais, config: { scene } });

test('telão por parte: repete nas iguais, muda sozinho e sai no limpar', () => {
  const m = comPartes();
  assert.deepEqual(m.telao, [], 'música antiga ganha a lista vazia');
  porVisual(m, 60, visual(3), true);
  assert.deepEqual(m.telao.map(v => [v.qn, v.config.scene]), [[60, 3], [120, 3]]);
  mudar(m, 'telao', m.telao[1], visual(5), false);
  mudar(m, 'telao', m.telao[0], visual(7), true);
  assert.deepEqual(m.telao.map(v => v.config.scene), [7, 5], 'o que foi mudado sozinho não vai junto');
  mover(m, 'telao', m.telao[0], 64, false);
  const salva = limparMusicas({ musicas: [m] }).musicas[0];
  assert.equal(salva.telao[0].qn, 64);
  assert.equal(salva.telao[0].preso.guid, '{P1}');
  assert.ok(Math.abs(salva.telao[0].tempo - mapaDa(m).segDe(64)) < 0.001);
  limparParte(m, mapaDa(m).partes[1], true);
  assert.deepEqual(m.telao.map(v => [v.qn, v.vazio]), [[100, false], [120, true]], 'só os refrões ficam vazios');
});

test('telão apagado: o trecho fica com o visual da música até a próxima troca', () => {
  const m = comPartes();
  for (const [qn, s] of [[0, 3], [20, 5], [40, 7]]) porVisual(m, qn, visual(s), false);
  apagarTroca(m, 'telao', m.telao[1], false);
  const salva = limparMusicas({ musicas: [m] }).musicas[0];
  const em = qn => telaoEm(salva, mapaDa(m).segDe(qn))?.config.scene ?? null;
  assert.deepEqual([em(10), em(30), em(50)], [3, null, 7]);
  mudar(m, 'telao', m.telao[1], visual(9), false);
  assert.equal(m.telao[1].vazio, false, 'escolher um visual preenche o espaço');
});

test('visual: limpa o que vem de fora e dá nome', () => {
  const v = limparVisual({ midia: { nome: '../../etc/passwd' }, config: { scene: 99, colors: { bg: 'url(x)' } } });
  assert.equal(v.midia, null);
  assert.equal(v.config.scene, 33); // a última: Filme velho
  assert.equal(v.config.colors.bg, '#111314');
  assert.equal(nomeDoVisual(limparVisual({ midia: { nome: 'clipe.mp4' } })), 'clipe');
  assert.equal(limparVisual({ midia: { nome: 'clipe.mp4' } }).midia.tipo, 'video');
  assert.equal(batidasDoLoop(12, 165), 32);
});

test('telão ao vivo: segue a posição, volta ao repouso e a prévia não mexe no show', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-telao-'));
  const cue = (id, tempo, v) => ({ id, tempo, ...v });
  const lista = [
    { id: 'a', regiao: 'A', telao: [cue('1', 10, visual(3)), cue('2', 20, visual(5, { midia: { nome: 'x.mp4' } })), cue('3', 30, { ...visual(5), preto: true })] },
    { id: 'b', regiao: 'B', telao: [] }
  ];
  let regiao = 'A';
  const reaper = { posicaoAgora: () => 0, regiaoEm: () => (regiao ? { nome: regiao } : null) };
  const presets = [{ id: 'p', config: { scene: 9 } }];
  const vivo = criarVisualVivo({ pasta, presets: () => presets, letras: () => [{ nome: 'B', visual: { scene: 12 } }], autorizado: () => true, musicas: () => lista });
  const msgs = [];
  vivo.conectar({ on() {} }, { writeHead() {}, write: m => msgs.push(JSON.parse(m.slice(6))), end() {}, writableLength: 0 });
  const ver = (musicaReaper, tempo, mais = {}) => {
    vivo.atualizar({ modo: 'auto', cena: 'c', cueIdx: 0, musica: musicaReaper, musicaReaper, tempo, ensaio: null, reaper: { tocando: true }, ...mais }, reaper);
    return msgs.at(-1);
  };
  vivo.alterar({ config: { scene: 1 }, vinculos: { c: 'p', d: 'p' } });
  assert.equal(ver('a', 5).config.scene, 1, 'antes da primeira troca, e o vínculo da cena não entra');
  assert.equal(ver('a', 12).config.scene, 3);
  const m = ver('a', 23);
  assert.deepEqual([m.config.scene, m.telao.midia.nome, m.telao.t, m.midias], [5, 'x.mp4', 3, ['x.mp4']]);
  assert.equal(m.telao.dur, 10, 'o trecho vai até a próxima troca (a barra do Carregando enche nisso)');
  assert.equal(ver('a', 31).telao.preto, true);
  assert.equal(ver('a', 12).config.scene, 3, 'voltar o cursor volta o telão');
  vivo.alterar({ preset: 'p' });
  assert.equal(ver('a', 13).config.scene, 9, 'na mão vale até a próxima troca');
  assert.equal(ver('a', 21).config.scene, 5);
  vivo.alterar({ naMao: { midia: { nome: 'y.mp4' }, config: { scene: 2 } } });
  assert.deepEqual([ver('a', 22).telao.midia.nome, ver('a', 22).config.scene], ['y.mp4', 2], 'vídeo na mão');
  assert.equal(ver('a', 31).telao.preto, true, 'a próxima troca ganha');
  vivo.alterar({ naMao: { preto: true, config: {} } });
  vivo.alterar({ config: { scene: 1 } });
  regiao = 'B';
  assert.equal(ver('b', 1, { cena: 'z' }).config.scene, 12, 'visual da outra música, sem sobra da anterior');
  const previa = ver(null, 12, { musica: 'a', ensaio: { musica: 'a', tocando: false } });
  assert.deepEqual([previa.config.scene, previa.previa.regiao, previa.telao.tocando], [3, 'A', false]);
  assert.equal(ver('b', 1, { cena: 'z' }).config.scene, 12, 'saiu da prévia: volta como estava');
  assert.equal(ver('b', 1, { cena: 'd' }).config.scene, 9, 'sem telão na música, o vínculo vale');
  vivo.parar();
  assert.equal(JSON.parse(fs.readFileSync(path.join(pasta, 'ao-vivo.json'))).config.scene, 9);
  fs.rmSync(pasta, { recursive: true });
});

test('telão: o show parou, apaga; play, prévia ou um visual na mão acendem', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-telao-'));
  const lista = [{ id: 'a', regiao: 'A', telao: [{ id: '1', tempo: 0, ...visual(3) }] }];
  const vivo = criarVisualVivo({ pasta, presets: () => [{ id: 'p', config: { scene: 9 } }], letras: () => [], autorizado: () => true, musicas: () => lista });
  const msgs = [];
  vivo.conectar({ on() {} }, { writeHead() {}, write: m => msgs.push(JSON.parse(m.slice(6))), end() {}, writableLength: 0 });
  const reaper = { posicaoAgora: () => 0, regiaoEm: () => ({ nome: 'A' }) };
  const preto = (r, mais = {}) => {
    vivo.atualizar({ modo: 'auto', cena: 'c', cueIdx: 0, musica: 'a', musicaReaper: 'a', tempo: 5, ensaio: null, reaper: r, ...mais }, reaper);
    return Boolean(msgs.at(-1).telao?.preto);
  };
  const toca = { conectado: true, tocando: true, parado: false }, para = { conectado: true, tocando: false, parado: true };
  assert.equal(preto(para), false, 'antes do show: o visual fica');
  assert.equal(preto(toca), false);
  assert.equal(preto({ conectado: true, tocando: false, parado: false }), false, 'pausa com a opção de manter');
  assert.equal(preto({ conectado: false, tocando: false, parado: false }), false, 'conexão caiu');
  assert.equal(preto(para), true);
  assert.equal(preto(para, { ensaio: { musica: 'a', tocando: false } }), false, 'a prévia aparece');
  assert.equal(preto(para), true);
  assert.equal(preto(toca), false, 'o play acende');
  for (const mao of [{ preset: 'p' }, { naMao: { config: { scene: 2 } } }, { config: { scene: 4 } }]) {
    preto(toca);
    assert.equal(preto(para), true);
    vivo.alterar(mao);
    assert.equal(preto(para), false, 'na mão aparece com o show parado');
  }
  vivo.parar();
  fs.rmSync(pasta, { recursive: true });
});

test('telão de pausa: entra quando para, sai no play, não mexe no show nem aparece antes dele', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-telao-'));
  const lista = [{ id: 'a', regiao: 'A', telao: [{ id: '1', tempo: 0, ...visual(3) }] }];
  let espera = visual(8, { midia: { nome: 'logo.mp4' } });
  const vivo = criarVisualVivo({ pasta, presets: () => [], letras: () => [], autorizado: () => true, musicas: () => lista, espera: () => espera });
  const msgs = [];
  vivo.conectar({ on() {} }, { writeHead() {}, write: m => msgs.push(JSON.parse(m.slice(6))), end() {}, writableLength: 0 });
  const ver = (r, ensaio = null) => {
    vivo.atualizar({ modo: 'auto', cena: 'c', cueIdx: 0, musica: 'a', musicaReaper: 'a', tempo: 5, ensaio, reaper: r }, { posicaoAgora: () => 0, regiaoEm: () => ({ nome: 'A' }) });
    const { config, telao, versao, midias } = msgs.at(-1);
    return { cena: config.scene, midia: telao?.midia?.nome ?? null, semLetra: Boolean(telao?.semLetra), preto: Boolean(telao?.preto), versao, midias };
  };
  const toca = { conectado: true, tocando: true, parado: false }, para = { conectado: true, tocando: false, parado: true };
  assert.equal(ver(para).cena, 3, 'antes do primeiro play fica o normal');
  const tocando = ver(toca);
  assert.deepEqual([tocando.cena, tocando.midias], [3, ['logo.mp4']], 'o vídeo já fica carregado');
  const parou = ver(para);
  assert.deepEqual([parou.cena, parou.midia, parou.semLetra, parou.preto], [8, 'logo.mp4', true, false]);
  assert.ok(parou.versao > tocando.versao, 'as telas ficam sabendo');
  assert.equal(ver(para).versao, parou.versao);
  assert.equal(ver(para, { musica: 'a', tocando: false }).cena, 3, 'a prévia aparece');
  assert.equal(ver(para).cena, 8);
  const voltou = ver(toca);
  assert.deepEqual([voltou.cena, voltou.midia, voltou.semLetra], [3, null, false]);
  ver(para);
  vivo.alterar({ naMao: { config: { scene: 2 } } });
  assert.deepEqual([ver(para).cena, ver(para).semLetra], [2, false], 'na mão entra por cima');
  ver(toca);
  espera = null;
  assert.equal(ver(para).preto, true, 'sem visual escolhido: preto');
  vivo.parar();
  assert.notEqual(JSON.parse(fs.readFileSync(path.join(pasta, 'ao-vivo.json'))).config.scene, 8, 'não vira o visual do show');
  fs.rmSync(pasta, { recursive: true });
  assert.equal(limparAjustes({}).telaoEspera, null);
  assert.equal(limparAjustes({ telaoEspera: visual(8) }).telaoEspera.config.scene, 8);
});

test('cursor parado no começo de qualquer parte já pega o telão dela', () => {
  for (const r of reais) {
    const m = limparMusicas({ musicas: [{ id: 'a', nome: r.nome, bpm: 120, mapa: mapaDaRegiao(r) }] }).musicas[0];
    const mapa = mapaDa(m);
    for (const b of mapa.barras) porVisual(m, b.qn, visual(b.n % 16), false);
    const salva = limparMusicas({ musicas: [m] }).musicas[0];
    for (const v of salva.telao) assert.equal(telaoEm(salva, mapa.segDe(v.qn)).id, v.id, `${r.nome}, batida ${v.qn}`);
  }
});

test('imagem do telão: movimento e cena por cima', () => {
  const v = limparVisual({ midia: { nome: 'capa.jpg', movimento: 'glitch', cena: 0.4 } });
  assert.equal(v.midia.movimento, 'glitch');
  assert.equal(v.midia.cena, 0.4);
  const velho = limparVisual({ midia: { nome: 'capa.jpg' } });
  assert.equal(velho.midia.movimento, 'parado'); // o que já estava programado não muda
  assert.equal(velho.midia.cena, 0);
  const ruim = limparVisual({ midia: { nome: 'capa.jpg', movimento: 'voar', cena: 7 } });
  assert.equal(ruim.midia.movimento, 'parado');
  assert.equal(ruim.midia.cena, 1);
});

test('transição do telão: só as conhecidas, e sobrevive ao disco', async () => {
  const { limparTransicao } = await import('../public/telao.js');
  const { limparMusicas } = await import('../lib/dados.mjs');
  assert.equal(limparTransicao({ tipo: 'corte' }), null, 'corte seco não é guardado');
  assert.equal(limparTransicao({ tipo: 'explodir' }), null);
  assert.deepEqual(limparTransicao({ tipo: 'glitch' }), { tipo: 'glitch', batidas: 1 });
  assert.deepEqual(limparTransicao({ tipo: 'fade', batidas: 99 }), { tipo: 'fade', batidas: 16 });
  const m = limparMusicas({ musicas: [{ id: 'x', nome: 'X', bpm: 120, telao: [
    { id: 'a', qn: 0, transicao: { tipo: 'glitch', batidas: 2 } },
    { id: 'b', qn: 8, transicao: { tipo: 'nada' } }
  ] }] }).musicas[0];
  assert.deepEqual(m.telao.map(v => v.transicao || null), [{ tipo: 'glitch', batidas: 2 }, null]);
});

test('emenda: vale a entrada do trecho; sem ela, a saída do anterior (é assim que se sai pro preto ou pro vazio)', () => {
  const lista = [
    { id: '1', saida: { tipo: 'fade', batidas: 2 } },
    { id: '2', preto: true },
    { id: '3', transicao: { tipo: 'glitch', batidas: 1 } },
    { id: '4', vazio: true }
  ];
  lista[2].saida = { tipo: 'flash', batidas: 1 };
  assert.deepEqual(transicaoNaEmenda(lista, lista[1]), { tipo: 'fade', batidas: 2 }, 'pro preto: a saída do anterior');
  assert.deepEqual(transicaoNaEmenda(lista, lista[2]), { tipo: 'glitch', batidas: 1 }, 'a entrada manda');
  assert.deepEqual(transicaoNaEmenda(lista, lista[3]), { tipo: 'flash', batidas: 1 }, 'pro vazio também');
  assert.equal(transicaoNaEmenda(lista, lista[0]), null);
});

test('saindo pro trecho vazio: a mensagem tem o id e a transição (a tela faz a saída)', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-telao-'));
  const lista = [{ id: 'a', regiao: 'A', bpm: 120, telao: [
    { id: '1', tempo: 0, qn: 0, ...visual(3), saida: { tipo: 'fade', batidas: 2 } },
    { id: '2', tempo: 10, qn: 20, vazio: true }
  ] }];
  const vivo = criarVisualVivo({ pasta, presets: () => [], letras: () => [], autorizado: () => true, musicas: () => lista });
  const msgs = [];
  vivo.conectar({ on() {} }, { writeHead() {}, write: m => msgs.push(JSON.parse(m.slice(6))), end() {}, writableLength: 0 });
  vivo.atualizar({ modo: 'auto', cena: 'c', cueIdx: 0, musica: 'a', musicaReaper: 'a', tempo: 11, ensaio: null, reaper: { tocando: true } }, { posicaoAgora: () => 0, regiaoEm: () => ({ nome: 'A' }) });
  const t = msgs.at(-1).telao;
  assert.equal(t.id, '2');
  assert.equal(t.preto, false);
  assert.equal(t.midia, null);
  assert.equal(t.transicao.tipo, 'fade');
  assert.ok(Math.abs(t.transicao.dur - 1) < 0.01, '2 batidas a 120 BPM = 1 s');
  vivo.parar();
  fs.rmSync(pasta, { recursive: true });
});

test('cada trecho escolhe onde fica a logo com a letra; o padrão é o canto de baixo à esquerda', () => {
  assert.equal(completarVisual({}).logoLetra, 'canto-ie');
  assert.equal(completarVisual({ logoLetra: 'canto-sd' }).logoLetra, 'canto-sd');
  assert.equal(completarVisual({ logoLetra: 'meio' }).logoLetra, 'meio');
  assert.equal(completarVisual({ logoLetra: 'qualquer' }).logoLetra, 'canto-ie');
});
