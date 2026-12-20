import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mapaDa, mapaDaRegiao, nomeBase, posicionar, prender, textoCompasso, textoMudancas } from '../public/mapa.js';
import { limparMusicas } from '../lib/dados.mjs';
import { criarLeitor } from '../lib/midi-show.mjs';
import { criarMotor } from '../lib/motor.mjs';

// Lido do Reaper de verdade (Show OQPF, 16/12/2026) pelo lib/mapa.lua do MI Playback
const reais = JSON.parse(fs.readFileSync(new URL('./mapas-reais.json', import.meta.url)));
const regiao = nome => structuredClone(reais.find(r => r.nome === nome));
const musica = (nome, partes = [], extra = {}) => {
  const r = regiao(nome);
  r.partes = partes.map(([n, qn, guid]) => ({ nome: n, qn: r.qn[0] + qn, guid: guid || `{${n}-${qn}}` }));
  return { id: 'm', nome, regiao: nome, guid: r.guid, bpm: r.bpm, offset: 0, mapa: mapaDaRegiao(r), cues: [], acentos: [], ...extra };
};
const perto = (a, b, f = 0.002) => assert.ok(Math.abs(a - b) <= f, `${a} ≠ ${b}`);

test('O Que Posso Fazer: compassos de 4/4, 5/4 e 6/4 contados certo', () => {
  const m = mapaDa(musica('O Que Posso Fazer'));
  assert.equal(textoCompasso(m, 0), '1.1');
  assert.equal(textoCompasso(m, 431), '108.4');
  assert.equal(textoCompasso(m, 432), '109.1');
  assert.equal(textoCompasso(m, 436), '109.5', 'o 5º tempo do 5/4');
  assert.equal(textoCompasso(m, 437), '110.1');
  const b = m.barraEm(514);
  assert.deepEqual([b.num, b.den, b.novo], [6, 4, true]);
  assert.equal(m.barras.reduce((s, x) => s + x.fim - x.qn, 0), m.qn, 'os compassos cobrem a música inteira');
  perto(m.emCompassos(434.5), 108.5);
});

test('Movediça: batida e segundo batem nas mudanças de BPM', () => {
  const r = regiao('Movediça');
  const m = mapaDa(musica('Movediça'));
  assert.deepEqual([10, 185, 200, 300].map(m.bpmEm), [95, 96, 97, 95]);
  perto(m.segDe(184), 1559.054 - r.seg[0]);
  perto(m.segDe(252), 1601.141 - r.seg[0]);
  perto(m.segDe(m.qn), m.dur, 0.01);
  for (const q of [0, 100, 186.5, 230, 327]) perto(m.qnDe(m.segDe(q)), q);
  assert.ok(Math.abs(m.segDe(252) - 252 * 60 / 95) > 0.8, 'com um BPM só, o erro passava de 0,8 s');
});

test('o clock do Reaper cai no segundo certo depois da mudança de BPM', () => {
  const r = regiao('Movediça');
  const leitor = criarLeitor();
  const sysex = o => [0xf0, 0x7d, 0x4d, 0x49, 1, ...Buffer.from(JSON.stringify(o).replace(/[^\x00-\x7f]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)), 0xf7];
  leitor.receber(sysex({ t: 'setlist', v: 1, itens: [], regioes: [r] }), 0);
  const semis = (r.qn[0] + 252) * 4;
  leitor.receber([0xf2, semis & 0x7f, semis >> 7, 0xfb], 10);
  perto(leitor.estado(10).posicao, 1601.141, 0.005);
});

test('encaixar respeita o compasso, inclusive em x/8', () => {
  const m = mapaDa({ bpm: 120, cues: [], mapa: { qn: 20, dur: 10, tempo: [[0, 0, 120]], compassos: [[0, 7, 8], [7, 4, 4]], partes: [] } });
  assert.equal(m.encaixar(3.4), 3.5);
  assert.equal(m.encaixar(6.8), 7);
  assert.equal(m.encaixar(8.4), 8);
  assert.equal(textoCompasso(m, 3.5), '2.1');
});

test('mover ou renomear o marker leva a luz; apagar não perde nada', () => {
  let m = musica('Cegueira', [['Verso', 20, '{A}'], ['Refrão 1', 60, '{B}'], ['Refrão 2', 120, '{C}']]);
  const mapa = mapaDa(m);
  m.cues = [{ id: 'q', cena: 'c', qn: 60, preso: prender(mapa, 60) }, { id: 'r', cena: 'c', qn: 125, preso: prender(mapa, 125) }];
  m.acentos = [{ id: 'a', tipo: 'flash', dur: 1, qn: 120, preso: prender(mapa, 120) }];
  m = posicionar(m);
  perto(m.cues[0].tempo, 60 * 60 / 133);
  const mudar = partes => { m = posicionar({ ...m, mapa: musica('Cegueira', partes).mapa }); return m.cues.map(q => q.qn); };
  assert.deepEqual(mudar([['Verso', 20, '{A}'], ['Coro', 65, '{B}'], ['Refrão 2', 130, '{C}']]), [65, 135]);
  assert.equal(m.acentos[0].qn, 130);
  assert.deepEqual(mudar([['Verso', 20, '{A}']]), [65, 135], 'sem o marker, fica onde estava');
  assert.deepEqual(mudar([['Verso', 20, '{A}'], ['Coro', 70, '{B}'], ['Refrão 2', 130, '{C}']]), [70, 135], 'o marker voltou');
  assert.deepEqual(mudar([['Coro', 80, '{X}'], ['Refrão', 140, '{Y}']]), [80, 145], 'outro projeto: pelo nome');
});

test('nomes iguais com número são a mesma parte', () => {
  assert.deepEqual(['Refrão 1', 'REFRÃO 2', 'refrao', 'Refrão #3'].map(nomeBase), ['refrao', 'refrao', 'refrao', 'refrao']);
  assert.notEqual(nomeBase('Refrão final'), 'refrao');
  const m = mapaDa(musica('Cegueira', [['Refrão 1', 20], ['Refrão 2', 60]]));
  assert.deepEqual(m.partes.map(p => [p.nome, p.vez, p.marker]), [['Começo', 1, false], ['Refrão 1', 1, true], ['Refrão 2', 2, true]]);
});

test('gravar de novo não muda nada; cue antiga em segundos ganha batida', () => {
  const m = musica('Movediça', [['Intro', 0], ['Verso', 64]], { cues: [{ id: 'q', tempo: 130, cena: 'c' }], acentos: [{ id: 'a', tipo: 'strobo', dur: 2, qn: 70 }, { id: 'b', tipo: 'nada', qn: 1 }] });
  const um = limparMusicas({ musicas: [m] });
  assert.equal(um.musicas[0].acentos.length, 1);
  perto(um.musicas[0].cues[0].tempo, 130, 0.001);
  assert.equal(um.musicas[0].cues[0].preso.nome, 'verso');
  assert.deepEqual(limparMusicas(JSON.parse(JSON.stringify(um))), JSON.parse(JSON.stringify(um)));
});

test('música sem mapa do Reaper: 4/4 com o BPM e o tempo 1 dela', () => {
  const m = mapaDa({ bpm: 120, offset: 1, cues: [], mapa: null }, 61);
  assert.equal(m.doReaper, false);
  assert.equal(textoCompasso(m, m.qnDe(1)), '1.1');
  assert.equal(textoCompasso(m, m.qnDe(3.1)), '2.1');
});

test('motor: prévia com BPM, compasso, acentos e mão por cima', async () => {
  const m = limparMusicas({ musicas: [musica('Movediça', [['Intro', 0], ['Verso', 186]], {
    cues: [{ id: 'q1', qn: 0, cena: 'azul' }, { id: 'q2', qn: 186, cena: 'verde' }],
    acentos: [{ id: 'a1', tipo: 'blackout', qn: 190, dur: 64 }]
  })] }).musicas;
  const cor = (id, hex) => ({ id, nome: id, fade: 0, camadas: [{ alvo: 'todos', efeito: 'fixo', corA: hex, intensidade: 1 }] });
  const dados = {
    versao: 1, musicas: m, cenas: [cor('azul', '#0000ff'), cor('verde', '#00ff00')],
    patch: { perfis: [], grupos: [], fixtures: [{ id: 'f', nome: 'f', perfil: 'par-rgb-3', endereco: 1, grupos: [] }] },
    ajustes: { cenaEspera: null, corFlash: '#ffffff' },
    salvar(chave, v) { this.musicas = limparMusicas(v).musicas; this.versao++; }
  };
  const reaper = { estado: { conectado: false, tocando: false, regioes: [] }, configurar() {}, posicaoAgora: () => 0, regiaoEm: () => null };
  const motor = criarMotor({ dados, reaper, dmx: { estado: {}, configurar() {}, enviar() {} } });
  const quadro = () => new Promise(r => setTimeout(r, 60));
  const luz = () => motor.publico().luz.f[0];
  try {
    motor.acao({ tipo: 'ensaio', musica: 'm', qn: 100 });
    await quadro();
    assert.deepEqual([motor.publico().cena, motor.publico().parte, luz()], ['azul', 'Intro', '#0000ff']);
    motor.acao({ tipo: 'ensaio', musica: 'm', qn: 186, tocando: true });
    await quadro();
    let p = motor.publico();
    assert.deepEqual([p.cena, p.bpm, p.compasso.n, p.parte, p.acento], ['verde', 96, 47, 'Verso', null]);
    assert.ok(p.qn > 186 && p.qn < 186.5, 'anda no tempo');
    motor.acao({ tipo: 'ensaio', musica: 'm', qn: 200, tocando: true });
    await quadro();
    p = motor.publico();
    assert.deepEqual([p.acento, p.bpm, luz()], ['blackout', 97, '#000000']);
    motor.acao({ tipo: 'flash', valor: true });
    await quadro();
    assert.equal(luz(), '#ffffff', 'o flash da mão ganha do blackout programado');
    motor.acao({ tipo: 'flash', valor: false });

    // gravar: cena cai na batida; segurar o flash vira acento
    motor.acao({ tipo: 'gravar', valor: true });
    motor.acao({ tipo: 'ensaio', musica: 'm', qn: 20.1, tocando: true });
    await quadro();
    assert.ok(motor.acao({ tipo: 'cena', id: 'verde' }).gravou);
    motor.acao({ tipo: 'flash', valor: true });
    await quadro();
    motor.acao({ tipo: 'flash', valor: false });
    assert.deepEqual(dados.musicas[0].cues.map(q => q.qn), [0, 20, 186]);
    assert.deepEqual(dados.musicas[0].acentos.map(a => [a.tipo, a.qn, a.dur]), [['flash', 20, 0.5], ['blackout', 190, 64]]);

    motor.acao({ tipo: 'auto' });
    assert.equal(motor.publico().ensaio, null, 'comando de show sai da prévia');
    await quadro();
    motor.acao({ tipo: 'ensaio', musica: 'm', qn: 186 });
    const antes = motor.publico().cena;
    await quadro();
    motor.acao({ tipo: 'ensaio' });
    await quadro();
    assert.equal(motor.publico().cena, antes, 'fechou a prévia: volta a luz que estava');
    motor.acao({ tipo: 'ensaio', musica: 'm', qn: 0 });

    // prévia parada: mexer no cursor do Reaper leva ela junto, menos o eco do próprio clique
    let pos = 1005;
    Object.assign(reaper, { posicaoAgora: () => pos, regiaoEm: () => ({ nome: 'Movediça', inicio: 1000, fim: 1300 }) });
    reaper.estado.conectado = true;
    await quadro();
    const de = motor.publico();
    pos = 1010;
    await quadro();
    assert.equal(motor.publico().qn, de.qn, 'logo depois do clique, espera');
    await new Promise(r => setTimeout(r, 700));
    p = motor.publico();
    assert.equal(p.tempo, 10);
    assert.equal(p.ensaio.movidos, de.ensaio.movidos + 1);
    Object.assign(reaper, { regiaoEm: () => ({ nome: 'Outra', inicio: 1000, fim: 1300 }) });
    pos = 1020;
    await quadro();
    assert.ok(motor.publico().ensaio, 'numa região sem música aqui, não muda nada');

    // o Reaper tocando tira a prévia do ar e não deixa ela voltar
    Object.assign(reaper.estado, { conectado: true, tocando: true });
    await quadro();
    assert.equal(motor.publico().ensaio, null);
    assert.throws(() => motor.acao({ tipo: 'ensaio', musica: 'm', qn: 0 }), /Reaper está tocando/);
  } finally { motor.parar(); }
});

test('Ler do Reaper conta o que mudou nos markers', () => {
  const m = (...p) => musica('Cegueira', p).mapa;
  const base = m(['Intro', 0, '{A}'], ['Verso', 20, '{B}']);
  assert.equal(textoMudancas(base, m(['Intro', 0, '{A}'], ['Verso', 20, '{B}'], ['Refrão', 60, '{C}'])), 'Do Reaper: 1 parte nova');
  assert.equal(textoMudancas(base, m(['Verso 1', 25, '{B}'])), 'Do Reaper: 1 movida, 1 renomeada, 1 apagada');
  assert.equal(textoMudancas(base, structuredClone(base)), 'Já estava em dia: 2 partes');
  assert.equal(textoMudancas(null, m()), 'Nenhum marker dentro da região dessa música');
  assert.equal(textoMudancas(base, { ...base, tempo: [[0, 0, 140]] }), 'Do Reaper: compassos ou BPM atualizados');
  assert.equal(textoMudancas(null, null), null);
});

test('posição fora da batida mostra a fração dela (colcheia, semicolcheia, tercina)', () => {
  const m = mapaDa({ bpm: 120, cues: [], mapa: { qn: 40, dur: 20, tempo: [[0, 0, 120]], compassos: [[0, 4, 4], [8, 6, 8]], partes: [] } });
  assert.equal(textoCompasso(m, 1.5), '1.2+½');
  assert.equal(textoCompasso(m, 2.25), '1.3+¼');
  assert.equal(textoCompasso(m, 3.75), '1.4+¾');
  assert.equal(textoCompasso(m, 4 + 1 / 3), '2.1+⅓');
  assert.equal(textoCompasso(m, 4.2), '2.1', 'fora de qualquer figura: só o tempo');
  assert.equal(textoCompasso(m, 8.25), '3.1+½', 'em 6/8 a batida é a colcheia');
});
