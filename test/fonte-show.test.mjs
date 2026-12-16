import test from 'node:test';
import assert from 'node:assert/strict';
import { juntarFontes } from '../lib/fonte-show.mjs';
import { criarMotor } from '../lib/motor.mjs';

const R = nome => [{ nome, id: '1', inicio: 0, fim: 60 }];
const mundo = () => {
  const m = { vivo: true, tocando: true, pausado: false, posicao: 10, regioes: R('Pelo MIDI'), proxima: null, aviso: null, erro: null };
  const w = { conectado: true, erro: null, tocando: true, posicao: 20, regioes: R('Pela web') };
  let ligado = true;
  const fonte = juntarFontes({
    midi: { estado: () => m }, web: { estado: w, posicaoAgora: () => w.posicao, comando() {} }, midiLigado: () => ligado
  });
  return { m, w, fonte, ligar: v => { ligado = v; } };
};

test('a MI Show manda; sem ela, entra a web; sem as duas, diz o que falta', () => {
  const { m, w, fonte, ligar } = mundo();
  assert.deepEqual([fonte.estado.via, fonte.posicaoAgora(), fonte.regiaoEm(10).nome], ['midi', 10, 'Pelo MIDI']);
  ligar(false);
  assert.deepEqual([fonte.estado.via, fonte.posicaoAgora()], ['web', 20]);
  ligar(true);
  m.vivo = false; m.erro = 'Nada chegando do MI Playback.';
  assert.deepEqual([fonte.estado.via, fonte.estado.erro, fonte.regiaoEm(20).nome], ['web', null, 'Pela web']);
  w.conectado = false; w.erro = 'porta';
  assert.deepEqual([fonte.estado.conectado, fonte.estado.erro], [false, 'Nada chegando do MI Playback.']);
});

test('sem saber a posição, não inventa música', () => {
  const { m, fonte } = mundo();
  m.posicao = null;
  assert.equal(fonte.regiaoEm(fonte.posicaoAgora()), null);
});

test('botões do show: só com o MI Playback aberto e atual e a web ligada; nada fora da lista', async () => {
  const m = { vivo: true, playback: true, comandos: 2, regioes: R('x') };
  const w = { conectado: true, regioes: [] };
  const mandados = [];
  const fonte = juntarFontes({ midi: { estado: () => m }, web: { estado: w, comandoPlayback: async c => { mandados.push(c); } }, midiLigado: () => true });
  for (const c of ['go', 'pausar', 'selecionar-ab12', 'tocar-ab12-12500']) await fonte.comandoShow(c);
  assert.deepEqual(mandados, ['go', 'pausar', 'selecionar-ab12', 'tocar-ab12-12500']);
  for (const c of ['go;1016', 'ir-ab12-x', 'ir-ab12-1;1016', 'selecionar-../x', '', undefined]) await assert.rejects(fonte.comandoShow(c), /desconhecido/);
  w.conectado = false; await assert.rejects(fonte.comandoShow('go'), /interface web/);
  m.comandos = 1; await assert.rejects(fonte.comandoShow('go'), /antiga/);
  m.playback = false; await assert.rejects(fonte.comandoShow('go'), /Abre o MI Playback/);
  assert.equal(mandados.length, 4);
});

test('luz: parou ou pausou, a luz para junto; a pausa pode manter; conexão caída não apaga', async () => {
  const { m, w, fonte } = mundo();
  fonte.configurar = () => {};
  const cena = id => ({ id, nome: id, fade: 0, camadas: [] });
  const dados = {
    versao: 1, patch: { fixtures: [], perfis: [], grupos: [] }, cenas: [cena('verso'), cena('espera')],
    ajustes: { cenaEspera: null, pausaMantem: false, corFlash: '#ffffff' },
    musicas: [{ id: 'a', nome: 'Pelo MIDI', regiao: 'Pelo MIDI', bpm: 120, offset: 0, cues: [{ id: 'q', tempo: 5, cena: 'verso' }, { id: 'r', tempo: 20, cena: 'refrao' }] }]
  };
  const motor = criarMotor({ dados, reaper: fonte, dmx: { estado: {}, configurar() {}, enviar() {} } });
  const quadro = () => new Promise(r => setTimeout(r, 60));
  try {
    const ver = async (mudanca, ajustes = {}) => { Object.assign(m, mudanca); Object.assign(dados.ajustes, ajustes); await quadro(); return motor.publico().cena; };
    assert.equal(await ver({}), 'verso');
    assert.equal(await ver({ tocando: false, pausado: true }), null, 'pausou: apaga');
    assert.equal(await ver({ tocando: true, pausado: false }), 'verso', 'voltou: acende');
    assert.equal(await ver({ tocando: false }), null, 'parou: apaga');
    assert.equal(await ver({ pausado: true }, { pausaMantem: true }), 'verso', 'pausa com a opção ligada');
    assert.equal(await ver({ pausado: false }), null);
    assert.equal(await ver({}, { cenaEspera: 'espera' }), 'espera');
    assert.equal(await ver({ tocando: true }, { cenaEspera: null }), 'verso');
    w.conectado = false;
    assert.equal(await ver({ vivo: false, tocando: false }), 'verso', 'caiu a conexão: a luz fica');
  } finally { motor.parar(); }
});

test('luz: o play retoma as cues depois de uma cena na mão; sem nada programado, nenhuma cena', async () => {
  const { m, fonte } = mundo();
  fonte.configurar = () => {};
  const cena = id => ({ id, nome: id, fade: 0, camadas: [] });
  const dados = {
    versao: 1, patch: { fixtures: [], perfis: [], grupos: [] }, cenas: [cena('verso'), cena('refrao'), cena('mao')],
    ajustes: { cenaEspera: null, corFlash: '#ffffff' },
    musicas: [{ id: 'a', nome: 'Pelo MIDI', regiao: 'Pelo MIDI', bpm: 120, offset: 0, cues: [{ id: 'q', tempo: 5, cena: 'verso' }, { id: 'r', tempo: 20, cena: 'refrao' }] }]
  };
  const motor = criarMotor({ dados, reaper: fonte, dmx: { estado: {}, configurar() {}, enviar() {} } });
  const ver = async mudanca => { Object.assign(m, mudanca); await new Promise(r => setTimeout(r, 60)); return [motor.publico().modo, motor.publico().cena]; };
  try {
    await ver({ tocando: false, posicao: 10 });
    motor.acao({ tipo: 'cena', id: 'mao' });
    assert.deepEqual(await ver({}), ['manual', 'mao']);
    assert.deepEqual(await ver({ tocando: true }), ['auto', 'verso'], 'o play retoma');
    motor.acao({ tipo: 'cena', id: 'mao' });
    assert.deepEqual(await ver({}), ['auto', 'mao'], 'na mão, tocando: por cima do programa');
    assert.equal(motor.publico().naMao, true);
    assert.deepEqual(await ver({ posicao: 21 }), ['auto', 'refrao'], 'na próxima troca o programa volta sozinho');
    assert.equal(motor.publico().naMao, false);
    await ver({ posicao: 10 });
    motor.acao({ tipo: 'go' });
    assert.deepEqual(await ver({}), ['auto', 'refrao'], 'GO adianta a próxima');
    motor.acao({ tipo: 'soltar-mao' });
    assert.deepEqual(await ver({}), ['auto', 'verso'], 'soltar volta já');
    await ver({ tocando: false });
    assert.deepEqual(await ver({ tocando: true, posicao: 2 }), ['auto', null], 'antes da primeira luz');
    assert.deepEqual(await ver({ posicao: 10 }), ['auto', 'verso']);
    assert.deepEqual(await ver({ posicao: 70 }), ['auto', null], 'fora das músicas');
    await ver({ posicao: 10 });
    assert.deepEqual(await ver({ tocando: false }), ['auto', null], 'parou: apaga');
    assert.deepEqual(await ver({ posicao: 2 }), ['auto', null], 'cursor num ponto sem luz');
    motor.acao({ tipo: 'cena', id: 'mao' });
    motor.acao({ tipo: 'manual' });
    assert.deepEqual(await ver({ tocando: true, posicao: 10 }), ['manual', 'mao'], 'o botão Manual segura');
  } finally { motor.parar(); }
});
