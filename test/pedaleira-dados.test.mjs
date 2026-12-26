import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarDados, limparAjustes, limparMusicas, limparPedaleira } from '../lib/dados.mjs';
import { conferirMusicas } from '../lib/pacote.mjs';
import { regiaoDaMusica, sincronizar } from '../lib/repertorio.mjs';
import { iniciarServidor } from '../lib/servidor.mjs';
import { mudar, porCena } from '../public/editar-luz.js';

const raiz = path.resolve(import.meta.dirname, '..');
const nova = t => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-ped-'));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
};
const PRESETS = [{ id: 'limpo', nome: 'Limpo', patch: '01-A', ctrl: ['Drive', '', '', ''], knobs: ['Ganho', '', ''] }, { id: 'solo', nome: 'Solo', patch: '33-B', ctrl: ['', '', '', ''], knobs: ['', '', ''] }];
const MUSICA = {
  id: 'm1', nome: 'Movediça', bpm: 120, cues: [{ id: 'q', cena: 'x', qn: 0 }],
  patches: [{ id: 'p2', preset: 'solo', qn: 16 }, { id: 'p1', preset: 'limpo', qn: 0 }, { id: 'p3', preset: null, qn: 32 }],
  toques: [
    { id: 't1', tipo: 'ctrl', alvo: 1, qn: 8, dur: 4 },
    { id: 't2', tipo: 'modulo', alvo: 'DLY', liga: false, qn: 4, dur: 2 },
    { id: 't3', tipo: 'valor', alvo: 'volume', de: 30, ate: 80, qn: 16, dur: 16 }
  ]
};
const resumo = m => [m.patches.map(p => [p.id, p.preset, p.qn, p.tempo]), m.toques.map(t => [t.id, t.alvo, t.liga ?? [t.de, t.ate], t.qn, t.dur, t.fim])];
const ESPERADO = [
  [['p1', 'limpo', 0, 0], ['p2', 'solo', 16, 8], ['p3', null, 32, 16]],
  [['t2', 'DLY', false, 4, 2, 3], ['t1', 1, true, 8, 4, 6], ['t3', 'volume', [30, 80], 16, 16, 16]]
];

test('trocas e toques: em ordem, com o tempo da música, e limpar de novo não muda nada', () => {
  const limpo = limparMusicas({ musicas: [MUSICA] });
  assert.deepEqual(resumo(limpo.musicas[0]), ESPERADO);
  assert.deepEqual(limparMusicas(JSON.parse(JSON.stringify(limpo))), JSON.parse(JSON.stringify(limpo)));
  const velha = limparMusicas({ musicas: [{ id: 'v', nome: 'Velha', cues: [] }] }).musicas[0];
  assert.deepEqual([velha.patches, velha.toques], [[], []]);
});

test('o que não vale fica de fora, sem levar o resto', () => {
  const m = limparMusicas({ musicas: [{ ...MUSICA,
    patches: [{ id: 'a' }, null, { id: 'b', preset: '../x' }, { id: 'ok', preset: 'solo', qn: 0 }],
    toques: [null, { id: 'a', tipo: 'ctrl', alvo: 5 }, { id: 'b', tipo: 'modulo', alvo: 'XXX' }, { id: 'c', tipo: 'valor', alvo: 'toString' },
      { id: 'd', tipo: 'valor', alvo: 'knob1', de: -5, ate: 900, qn: 0 }] }] }).musicas[0];
  assert.deepEqual(m.patches.map(p => p.id), ['ok']);
  assert.deepEqual(m.toques.map(t => [t.id, t.de, t.ate, t.dur]), [['d', 0, 100, 1]]);
  const p = limparPedaleira({ presets: [{ id: 'a', nome: '', patch: '2c' }, { id: 'a', nome: 'repetido' }, { id: 'b', nome: 'B', patch: '99-Z' }] }).presets;
  assert.deepEqual(p.map(x => [x.id, x.nome, x.patch, x.ctrl.length, x.knobs.length]), [['a', 'Preset', '02-C', 4, 3], ['b', 'B', null, 4, 3]]);
});

test('ajustes: começa sem saída, e a porta interna do Mac não vale como pedaleira', () => {
  assert.deepEqual(limparAjustes({}).pedaleira, { ativa: true, saida: null, reserva: null, canal: 1, antecipacao: 0, antecipacaoReserva: 0, espera: 50 });
  const p = limparAjustes({ pedaleira: { ativa: false, saida: 'SINCO', reserva: 'SINCO', canal: 40, antecipacao: 12.4, espera: 9999 } }).pedaleira;
  assert.deepEqual(p, { ativa: false, saida: 'SINCO', reserva: null, canal: 16, antecipacao: 12, antecipacaoReserva: 0, espera: 2000 });
  assert.equal(limparAjustes({ pedaleira: { saida: 'Driver IAC MI Show' } }).pedaleira.saida, null);
});

test('disco: grava, abre de novo igual, e vai na cópia do ⌘S', t => {
  const dir = nova(t);
  const d = criarDados(dir);
  d.salvar('pedaleira', { presets: PRESETS });
  d.salvar('musicas', { musicas: [MUSICA] });
  const copia = d.copiaDeSeguranca();
  const de = criarDados(dir);
  assert.deepEqual(de.tudo().pedaleira, PRESETS);
  assert.deepEqual(resumo(de.musicas[0]), ESPERADO);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'copias', copia.nome, 'pedaleira.json'))).presets, PRESETS);
});

test('mexer na luz pela linha do tempo não apaga a pedaleira, e mudar um toque funciona', () => {
  const m = limparMusicas({ musicas: [MUSICA] }).musicas[0];
  porCena(m, 8, 'y', false);
  assert.deepEqual(resumo(m), ESPERADO);
  mudar(m, 'toques', m.toques[1], { dur: 8 }, false);
  assert.deepEqual([m.toques[1].dur, m.toques[1].fim, m.cues.length], [8, 8, 2]);
});

test('sincronizar com o Reaper: a pedaleira anda com a parte, e conta como programada', () => {
  const G = n => `{${String(n).padStart(8, '0')}-0000-0000-0000-000000000000}`;
  const set = (coro, nomeCoro = 'Coro') => {
    const r = { guid: G(1), nome: 'Movediça', seg: [0, 60], qn: [0, 120], bpm: 120, tempo: [[0, 0, 120]], compassos: [[0, 4, 4]], partes: [{ guid: G(11), nome: 'Verso', qn: 0 }, { guid: G(12), nome: nomeCoro, qn: coro }] };
    return { nome: 'S', regioes: [r], itens: [{ guid: r.guid, nome: r.nome }] };
  };
  let ms = limparMusicas({ musicas: sincronizar([], set(16)).musicas }).musicas;
  Object.assign(ms[0], { patches: MUSICA.patches.slice(0, 1), toques: MUSICA.toques.slice(2) });
  ms = limparMusicas({ musicas: ms }).musicas;
  const depois = limparMusicas({ musicas: sincronizar(ms, set(24)).musicas }).musicas;
  assert.deepEqual([depois[0].patches[0].qn, depois[0].toques[0].qn, depois[0].toques[0].fim], [24, 24, 20]);
  const outro = set(24, 'Ponte'); outro.regioes[0].partes[1].guid = G(13);
  const semCoro = limparMusicas({ musicas: sincronizar(ms, outro).musicas }).musicas;
  assert.deepEqual(conferirMusicas(semCoro, outro.regioes, regiaoDaMusica).map(f => f.partes), [['coro']]);
});

test('.mishow: leva a pedaleira, deixa a saída MIDI, e arquivo sem ela não apaga os presets daqui', { timeout: 20000 }, async t => {
  const servidores = []; // param antes de as pastas sumirem
  t.after(() => Promise.all(servidores.map(s => s.parar())));
  const a = nova(t), b = nova(t), c = nova(t);
  const seguro = mais => ({ dmx: { porta: 'nenhuma' }, reaper: { ativo: false, midi: false, porta: 1 }, ...mais });
  const por = (dir, nome, v) => fs.writeFileSync(path.join(dir, nome), JSON.stringify(v));
  por(a, 'ajustes.json', seguro({ pedaleira: { saida: 'Do A' } }));
  por(a, 'pedaleira.json', { presets: PRESETS });
  por(a, 'musicas.json', { musicas: [MUSICA] });
  por(b, 'ajustes.json', seguro({ pedaleira: { saida: 'Do B' } }));
  por(c, 'ajustes.json', seguro());
  por(c, 'musicas.json', { musicas: [{ id: 'm1', nome: 'Sem pedaleira', cues: [] }] });
  const [sa, sb, sc] = await Promise.all([a, b, c].map(dataDir => iniciarServidor({ porta: 0, dataDir, nativeDir: path.join(raiz, 'native'), publicDir: path.join(raiz, 'public') })));
  servidores.push(sa, sb, sc);
  const json = async (url, op) => { const r = await fetch(url, op); const j = await r.json(); assert.equal(r.status, 200, j.error); return j; };
  const post = (url, corpo) => json(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  const exportar = async s => Buffer.from(await (await fetch(`${s.url}/api/show/exportar`)).arrayBuffer());
  const receber = (s, corpo) => json(`${s.url}/api/show/importar`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: corpo });

  const doA = await receber(sb, await exportar(sa));
  assert.deepEqual([doA.resumo.pedaleira, doA.resumo.perdePedaleira, doA.resumo.programadas], [2, false, 1]);
  await post(`${sb.url}/api/show/aplicar`, { id: doA.id });
  let d = await json(`${sb.url}/api/dados`);
  assert.deepEqual([d.pedaleira, d.ajustes.pedaleira.saida], [PRESETS, 'Do B']);
  assert.deepEqual(resumo(d.musicas[0]), ESPERADO);

  const semNada = await exportar(sc);
  const { gunzipSync } = await import('node:zlib');
  assert.ok(!gunzipSync(semNada).includes('pedaleira.json'), 'sem pedaleira, o arquivo continua abrindo no app antigo');
  const doC = await receber(sb, semNada);
  assert.deepEqual([doC.resumo.pedaleira, doC.resumo.perdePedaleira], [0, true]);
  await post(`${sb.url}/api/show/aplicar`, { id: doC.id });
  d = await json(`${sb.url}/api/dados`);
  assert.deepEqual([d.pedaleira.length, d.musicas[0].patches], [2, []]);

  const put = await json(`${sb.url}/api/pedaleira`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ presets: PRESETS.slice(0, 1) }) });
  assert.equal(put.valor.presets.length, 1);
});
