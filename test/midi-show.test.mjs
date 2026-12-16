import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { criarLeitor } from '../lib/midi-show.mjs';

// Bytes gravados no Reaper de verdade (Show OQPF, 16/12/2026) com o roteiro do mi-playback-manager:
// GO, pausa, emenda, loop, para no fim, emenda contígua e posições depois da volta do SPP.
const captura = zlib.gunzipSync(fs.readFileSync(new URL('./captura-mi-show.txt.gz', import.meta.url))).toString()
  .trim().split('\n').map(l => {
    const [t, hex] = l.split('\t');
    return { t: Number(t) * 1000, bytes: hex.split(' ').map(h => parseInt(h, 16)) };
  });

/** Passa a captura no leitor; chama ver() a cada referência do roteiro (a posição real do Reaper). */
function passar({ semPlaybackDepois = Infinity, semClock = false, ver = () => {} } = {}) {
  const leitor = criarLeitor();
  let sysex = null;
  let noSysex = false;
  for (const { t, bytes } of captura) {
    let manda = bytes;
    if (semClock) manda = manda.filter(b => b < 0xf8);
    for (const b of bytes) {
      if (b === 0xf0) sysex = [];
      else if (b === 0xf7 && sysex) {
        const txt = Buffer.from(sysex).toString('latin1');
        if (txt.startsWith('}{')) { // referência do roteiro: F0 7D {json} F7
          const d = JSON.parse(txt.slice(1));
          if (d.p !== undefined) ver(leitor, t, d);
        }
        sysex = null;
      } else if (sysex && b < 0x80) sysex.push(b);
    }
    if (t > semPlaybackDepois) {
      // MI Playback fechado: tira todo SysEx e deixa só o que é do Reaper
      manda = manda.filter(x => {
        if (x >= 0xf8) return true;
        if (x === 0xf0) { noSysex = true; return false; }
        if (x === 0xf7) { noSysex = false; return false; }
        return !noSysex;
      });
    }
    leitor.receber(manda, t);
  }
  return leitor;
}

const nomeEm = (leitor, t) => {
  const e = leitor.estado(t);
  return e.regioes.find(r => e.posicao >= r.inicio && e.posicao < r.fim)?.nome ?? null;
};

/** Anda pela captura parando em cada instante pedido (ms). */
function fotos(instantes) {
  const leitor = criarLeitor();
  const out = [];
  let k = 0;
  for (const { t, bytes } of captura) {
    while (k < instantes.length && t >= instantes[k]) {
      const e = leitor.estado(instantes[k]);
      out.push({ ...e, nome: nomeEm(leitor, instantes[k]) });
      k++;
    }
    leitor.receber(bytes, t);
  }
  return out;
}

test('a posição bate com a do Reaper no show inteiro', () => {
  const erros = [];
  let anterior = 0;
  passar({ ver: (l, t, d) => {
    // a 1ª referência de cada play ainda é a posição velha do Reaper; e o setlist só chega aos 5 s
    if (t - anterior < 600 && t > 5000) { const e = l.estado(t); erros.push({ t, erro: e.posicao - d.p, tocando: e.tocando }); }
    anterior = t;
  } });
  const maior = erros.reduce((a, b) => (Math.abs(b.erro) > Math.abs(a.erro) ? b : a));
  console.log(`    ${erros.length} referências, maior erro ${(maior.erro * 1000).toFixed(0)} ms em ${(maior.t / 1000).toFixed(2)} s`);
  assert.ok(erros.length > 80);
  assert.ok(Math.abs(maior.erro) < 0.06, JSON.stringify(maior));
});

test('música, pausa e parada em cada passo', () => {
  const [go, pausa, volta, parou, emenda, loop, fim, contigua, longe, fora] =
    fotos([6000, 15000, 17000, 19500, 30000, 42500, 54000, 66000, 80000, 87000]);
  assert.deepEqual([go.tocando, go.nome], [true, 'A Tela + Sobre a Tela']);
  assert.deepEqual([pausa.tocando, pausa.pausado, pausa.nome], [false, true, 'A Tela + Sobre a Tela']);
  assert.equal(volta.tocando, true);
  assert.deepEqual([parou.tocando, parou.pausado], [false, false]);
  assert.deepEqual([emenda.tocando, emenda.nome, emenda.proxima], [true, 'Chuva de Tinta', 'Suspiro de Jó']);
  assert.deepEqual([loop.tocando, loop.nome], [true, 'Chuva de Tinta']);
  assert.deepEqual([fim.tocando, fim.nome], [false, 'Suspiro de Jó']);
  assert.deepEqual([contigua.tocando, contigua.nome], [true, 'Anestesiado']);
  assert.deepEqual([longe.tocando, longe.nome], [true, 'Renovação']);
  assert.deepEqual([fora.tocando, fora.nome], [true, 'O Insensato']);
});

test('emenda e loop: nunca pisca parado nem cai fora das músicas', () => {
  const leitor = criarLeitor();
  let prox = 0;
  const vistos = new Set();
  for (const { t, bytes } of captura) {
    // o motor de luz olha a cada 25 ms
    while (prox < t) {
      const trecho = [[20200, 34000], [35700, 45500], [56200, 68000], [69700, 83000]].find(([a, b]) => prox > a && prox < b);
      if (trecho) {
        const e = leitor.estado(prox);
        assert.ok(e.tocando, `parado em ${prox}`);
        assert.equal(e.aviso, null, `aviso à toa em ${prox}`);
        const nome = nomeEm(leitor, prox);
        assert.ok(nome, `fora das músicas em ${prox} (${e.posicao})`);
        vistos.add(nome);
      }
      prox += 25;
    }
    leitor.receber(bytes, t);
  }
  assert.deepEqual([...vistos], ['A Tela + Sobre a Tela', 'Chuva de Tinta', 'Movediça', 'Anestesiado', 'Suspenso', 'Renovação']);
});

test('MI Playback fechado no meio da música: segue só pelo clock e avisa', () => {
  // fecha aos 22 s, em A Tela, antes da emenda para Chuva de Tinta (28 s)
  let maior = 0, aviso = null;
  passar({
    semPlaybackDepois: 22000,
    ver: (l, t, d) => {
      if (t < 22000 || t > 34000) return;
      const e = l.estado(t);
      maior = Math.max(maior, Math.abs(e.posicao - d.p));
      if (t > 26000) aviso = e.aviso;
    }
  });
  assert.ok(maior < 0.06, `erro ${maior}`);
  assert.match(aviso, /só o clock/);
});

test('clock desligado no Reaper: segue pelo MI Playback e avisa', () => {
  let maior = 0, aviso = null;
  passar({ semClock: true, ver: (l, t, d) => {
    const e = l.estado(t);
    if (t > 22000 && t < 33000 && !(t > 28150 && t < 28300)) { maior = Math.max(maior, Math.abs(e.posicao - d.p)); aviso = e.aviso; }
  } });
  assert.ok(maior < 0.1, `erro ${maior}`);
  assert.match(aviso, /clock/);
});

test('lixo, pedaço faltando e outra versão não derrubam nada', () => {
  const l = criarLeitor();
  const sys = (...b) => [0xf0, 0x7d, 0x4d, 0x49, ...b, 0xf7];
  const txt = s => [...Buffer.from(s, 'latin1')];
  l.receber([0x90, 60, 100, 0xb0, 123, 0, 0xf7, 12, 0xf0, 1, 2, 0x90, 1, 1], 0);
  l.receber(sys(2, ...txt('{"t":"setlist"}')), 1);
  l.receber(sys(1, ...txt('{quebrado')), 2);
  l.receber(sys(1, 0x7e, 5, 0, 3, ...txt('{"t":')), 3);
  l.receber(sys(1, 0x7e, 5, 2, 3, ...txt('1}')), 4);
  l.receber([0xfb, 0xf8, 0xf8, 0xfc], 5);
  const e = l.estado(10);
  assert.equal(e.vivo, false);
  assert.equal(e.posicao, null);
});

test('Reaper fechado tocando: não fica tocando sozinho', () => {
  const l = criarLeitor();
  let fim = 0;
  for (const { t, bytes } of captura) { if (t > 24000) break; l.receber(bytes, t); fim = t; }
  assert.equal(l.estado(fim + 10).tocando, true);
  const e = l.estado(fim + 4000);
  assert.deepEqual([e.tocando, e.vivo], [false, false]);
});
