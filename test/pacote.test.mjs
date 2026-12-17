import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { iniciarServidor } from '../lib/servidor.mjs';
import { caminhoValido, conferirMusicas } from '../lib/pacote.mjs';
import { regiaoDaMusica, sincronizar } from '../lib/repertorio.mjs';
import { limparMusicas } from '../lib/dados.mjs';

const raiz = path.resolve(import.meta.dirname, '..');
const NOME_LONGO = `${'a'.repeat(96)}.jpg`; // 100 letras: o limite das mídias
const nova = pre => fs.mkdtempSync(path.join(os.tmpdir(), pre));
const escrever = (dir, nome, v) => {
  fs.mkdirSync(path.dirname(path.join(dir, nome)), { recursive: true });
  fs.writeFileSync(path.join(dir, nome), Buffer.isBuffer(v) ? v : JSON.stringify(v));
};
const ajustes = mais => ({ dmx: { porta: 'nenhuma' }, reaper: { ativo: false, midi: false }, ...mais });
const subir = dataDir => iniciarServidor({ porta: 0, dataDir, nativeDir: path.join(raiz, 'native'), publicDir: path.join(raiz, 'public') });

async function mandar(url, corpo) {
  const r = await fetch(`${url}/api/show/importar`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: corpo });
  return { status: r.status, ...(await r.json()) };
}
const aplicar = async (url, id) => {
  const r = await fetch(`${url}/api/show/aplicar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
  return { status: r.status, ...(await r.json()) };
};

test('exporta de um computador e importa em outro, com backup que volta', async t => {
  const a = nova('mi-a-'), b = nova('mi-b-');
  const audio = Buffer.alloc(3_000_001, 7);
  escrever(a, 'ajustes.json', ajustes({ corFlash: '#ff0000', cenaEspera: 'cena-a', telaoEspera: { config: { scene: 7 } }, rede: { ativo: true, codigo: 'AAAAAA' }, reaper: { ativo: false, midi: false, porta: 9000 } }));
  escrever(a, 'cenas.json', { cenas: [{ id: 'cena-a', nome: 'Do A', camadas: [] }] });
  escrever(a, 'musicas.json', { musicas: [{ id: 'm1', nome: 'Movediça', cues: [{ id: 'q1', cena: 'cena-a', tempo: 4 }] }] });
  escrever(a, 'setlist.json', { nome: 'OQPF: São Paulo/1', itens: [{ musica: 'm1' }] });
  escrever(a, 'visual/presets.json', [{ id: 'p1', name: 'P', config: { scene: 3 } }]);
  escrever(a, 'visual/ao-vivo.json', { config: { scene: 7 }, logos: [], vinculos: {} });
  escrever(a, 'visual/letras/x.json', { id: 'x', nome: 'X' });
  escrever(a, 'visual/audio/x.wav', audio);
  escrever(a, `visual/midias/${NOME_LONGO}`, Buffer.from('imagem'));
  escrever(a, 'visual/ia/modelo.bin', Buffer.from('pesado'));
  escrever(b, 'ajustes.json', ajustes({ rede: { ativo: true, codigo: 'BBBBBB' }, midi: [{ id: 'b1', tipo: 'nota', canal: 0, numero: 1, acao: { tipo: 'go' } }] }));
  escrever(b, 'cenas.json', { cenas: [{ id: 'cena-b', nome: 'Do B', camadas: [] }] });
  escrever(b, 'visual/ao-vivo.json', { config: { scene: 2 }, logos: [] });
  escrever(b, 'visual/midias/velha.jpg', Buffer.from('velha'));
  escrever(b, 'visual/ia/modelo-b.bin', Buffer.from('fica'));

  const sa = await subir(a), sb = await subir(b);
  t.after(async () => { await sa.parar(); await sb.parar(); fs.rmSync(a, { recursive: true }); fs.rmSync(b, { recursive: true }); });

  const r = await fetch(`${sa.url}/api/show/exportar`);
  assert.match(decodeURIComponent(r.headers.get('content-disposition')), /''OQPF São Paulo 1 \d{4}-\d\d-\d\d\.mishow$/);
  const arquivo = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(path.join(a, 't.tgz'), arquivo);
  const lista = execFileSync('tar', ['tzf', path.join(a, 't.tgz')]).toString();
  assert.ok(lista.includes(`visual/midias/${NOME_LONGO}`), 'abre com o tar comum');
  assert.ok(!lista.includes('ia/'));
  assert.ok(!zlib.gunzipSync(arquivo).includes('AAAAAA'), 'o código do painel não vai junto');

  // Arquivos ruins: recusa e não mexe em nada
  assert.match((await mandar(sb.url, Buffer.alloc(5_000_000, 1))).error, /não é um show/);
  assert.match((await mandar(sb.url, arquivo.subarray(0, arquivo.length - 200))).error, /incompleto/);
  assert.match((await mandar(sb.url, zlib.gzipSync(Buffer.alloc(4096)))).error, /não é um show/);
  assert.equal((await aplicar(sb.url, 'abc')).status, 409);

  const lido = await mandar(sb.url, arquivo);
  assert.equal(lido.status, 200, lido.error);
  assert.deepEqual([lido.resumo.musicas, lido.resumo.programadas, lido.resumo.cenas, lido.resumo.midias], [1, 1, 1, 1]);
  const dados = async () => (await fetch(`${sb.url}/api/dados`)).json();
  assert.equal((await dados()).cenas[0].nome, 'Do B', 'só troca depois de confirmar');

  const feito = await aplicar(sb.url, lido.id);
  assert.equal(feito.status, 200, feito.error);
  const d = await dados();
  assert.equal(d.cenas[0].nome, 'Do A');
  assert.equal(d.musicas[0].cues.length, 1);
  assert.deepEqual([d.ajustes.corFlash, d.ajustes.cenaEspera, d.ajustes.telaoEspera.config.scene], ['#ff0000', 'cena-a', 7]);
  assert.deepEqual([d.ajustes.rede.codigo, d.ajustes.reaper.porta, d.ajustes.dmx.porta, d.ajustes.midi.length], ['BBBBBB', 8080, 'nenhuma', 1], 'o que é da máquina fica');
  const visual = async () => (await fetch(`${sb.url}/visual/api/estado`)).json();
  assert.equal((await visual()).config.scene, 7);
  assert.ok(fs.readFileSync(path.join(b, 'visual/audio/x.wav')).equals(audio));
  assert.deepEqual(fs.readdirSync(path.join(b, 'visual/midias')), [NOME_LONGO]);
  assert.ok(fs.existsSync(path.join(b, 'visual/ia/modelo-b.bin')));
  assert.ok(!fs.existsSync(path.join(b, '.importando')));

  // O backup é um show como outro qualquer: importar ele desfaz tudo
  const volta = await mandar(sb.url, fs.readFileSync(feito.backup));
  assert.equal((await aplicar(sb.url, volta.id)).status, 200);
  assert.equal((await dados()).cenas[0].nome, 'Do B');
  assert.equal((await visual()).config.scene, 2);
  assert.deepEqual(fs.readdirSync(path.join(b, 'visual/midias')), ['velha.jpg']);
});

test('caminhos: só os do show', () => {
  for (const n of ['patch.json', 'visual/ao-vivo.json', 'visual/midias/capa.jpg']) assert.ok(caminhoValido(n), n);
  for (const n of ['../patch.json', '/etc/passwd', 'visual/midias/../../x', 'visual/ia/x', 'visual/midias/.oculto', 'server.mjs', 'visual/letras/a.js']) assert.ok(!caminhoValido(n), n);
});

test('outro projeto no Reaper: liga pelo nome e conta o que faltou', () => {
  const regiao = (guid, nome, partes) => ({ guid, nome, seg: [10, 70], qn: [20, 140], bpm: 120, tempo: [[20, 10, 120]], compassos: [[20, 4, 4]], partes: partes.map(([g, n, q]) => ({ guid: g, nome: n, qn: 20 + q })) });
  const set = regioes => ({ nome: 'S', regioes, itens: regioes.map(r => ({ guid: r.guid, nome: r.nome })) });
  const G = n => `{${String(n).padStart(8, '0')}-0000-0000-0000-000000000000}`;
  const casa = set([regiao(G(1), 'Movediça', [[G(11), 'Verso', 0], [G(12), 'Coro', 32], [G(13), 'Ponte', 64]]), regiao(G(2), 'Renovação', [])]);
  let musicas = limparMusicas({ musicas: sincronizar([], casa).musicas }).musicas;
  musicas[0].cues = [['a', 0], ['b', 36], ['c', 64]].map(([id, qn]) => ({ id, cena: 'x', qn }));
  musicas[1].cues = [{ id: 'd', cena: 'x', qn: 0 }];
  musicas = limparMusicas({ musicas }).musicas;

  const fora = set([regiao(G(5), 'MOVEDICA', [[G(51), 'Verso', 0], [G(52), 'Coro', 40]])]);
  const depois = limparMusicas({ musicas: sincronizar(musicas, fora).musicas }).musicas;
  assert.deepEqual(depois[0].cues.map(q => q.qn), [0, 44, 64], 'coro anda junto; a ponte, sem par, fica onde estava');
  assert.deepEqual(conferirMusicas(depois, fora.regioes, regiaoDaMusica), [
    { musica: 'Movediça', regiao: 'MOVEDICA', partes: ['ponte'] },
    { musica: 'Renovação', regiao: 'Renovação', partes: null }
  ]);
  assert.deepEqual(conferirMusicas(musicas, casa.regioes, regiaoDaMusica), []);
});
