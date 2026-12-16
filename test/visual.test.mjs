import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { iniciarServidor } from '../lib/servidor.mjs';
import { importarVisual } from '../lib/importar-visual.mjs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('visual integrado: migração, relógio único, cenas vinculadas, persistência e isolamento', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mi-stage-test-'));
  const dataDir = path.join(tmp, 'show');
  await fs.mkdir(dataDir);
  const comandos = [];
  const reaper = http.createServer((req, res) => {
    comandos.push(req.url);
    res.end('TRANSPORT\t1\t12\nREGION\tTeste\t1\t0\t60\n');
  });
  await new Promise(r => reaper.listen(0, '127.0.0.1', r));
  await fs.writeFile(path.join(dataDir, 'ajustes.json'), JSON.stringify({
    dmx: { porta: 'nenhuma' }, reaper: { ativo: true, midi: false, porta: reaper.address().port }
  }));
  const opcoes = { porta: 0, dataDir, nativeDir: path.join(raiz, 'native'), publicDir: path.join(raiz, 'public') };
  let srv;
  try {
    srv = await iniciarServidor(opcoes);
    const pedir = async (rota, body) => {
      const r = await fetch(`${srv.url}${rota}`, body === undefined ? {} : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
      });
      assert.equal(r.status, 200, `${rota}: ${await r.clone().text()}`);
      return r.json();
    };
    const fonte = path.join(tmp, 'antigo');
    await fs.mkdir(path.join(fonte, 'data/letras'), { recursive: true });
    await fs.writeFile(path.join(fonte, 'data/presets.json'), JSON.stringify([{ id: 'p1', name: 'Teste', config: { scene: 7 } }]));
    await fs.writeFile(path.join(fonte, 'data/letras/teste.json'), JSON.stringify({ id: 'teste', nome: 'Teste', texto: '', tempos: [] }));
    const destino = path.join(dataDir, 'visual');
    assert.equal((await importarVisual(fonte, destino)).presetsNovos, 1);
    await fs.writeFile(path.join(destino, 'letras/teste.json'), JSON.stringify({ id: 'teste', nome: 'Editado' }));
    assert.equal((await importarVisual(fonte, destino)).presetsNovos, 0);
    assert.equal(JSON.parse(await fs.readFile(path.join(destino, 'letras/teste.json'))).nome, 'Editado');
    const dados = await pedir('/api/dados');
    const cena = dados.cenas[0].id;
    await pedir('/visual/api/estado', { config: { scene: 1, syncBpm: true }, vinculos: { [cena]: 'p1' } });
    await new Promise(r => setTimeout(r, 200)); // o motor já viu o Reaper tocando (o play solta a cena na mão)
    await pedir('/api/acao', { tipo: 'cena', id: cena });
    // Um quadro do motor processa a cena e publica o vínculo.
    await new Promise(r => setTimeout(r, 150));
    assert.equal((await pedir('/visual/api/estado')).config.scene, 7);
    const relogio = await pedir('/api/reaper/estado?porta=1');
    assert.equal(relogio.conectado, true);
    assert.equal(relogio.porta, reaper.address().port);
    assert.ok(relogio.posicao >= 12);
    await pedir('/api/reaper/comando', { acao: 'tocar', pos: 20, porta: 1 });
    assert.ok(comandos.includes('/_/SET/POS/20.000;1007'));
    const html = await fetch(`${srv.url}/visual/`);
    assert.match(await html.text(), /integracao.js/);
    const bloqueado = await fetch(`${srv.url}/visual/api/estado`, {
      method: 'POST', headers: { Origin: 'http://outro.local', 'Content-Type': 'application/json' }, body: '{}'
    });
    assert.equal(bloqueado.status, 403);
    const ip = Object.values(os.networkInterfaces()).flat().find(i => i.family === 'IPv4' && !i.internal)?.address;
    if (ip) {
      const remoto = `http://${ip}:${srv.porta}`;
      assert.equal((await fetch(`${remoto}/visual/api/estado`)).status, 401);
      const rede = await pedir('/api/rede');
      const login = await fetch(`${remoto}/api/entrar`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo: rede.codigo })
      });
      const cookie = login.headers.get('set-cookie').split(';')[0];
      const stream = await fetch(`${remoto}/visual/api/ao-vivo`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(3000) });
      const leitor = stream.body.getReader();
      assert.equal((await leitor.read()).done, false);
      const troca = await fetch(`${srv.url}/api/ajustes`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...dados.ajustes, rede: { ativo: false, codigo: rede.codigo } })
      });
      assert.equal(troca.status, 200);
      while (!(await leitor.read()).done) { /* aguarda o encerramento por revogação */ }
      assert.equal((await fetch(`${remoto}/visual/api/estado`, { headers: { Cookie: cookie } })).status, 403);
    }
    await srv.parar();
    srv = await iniciarServidor(opcoes);
    const restaurado = await pedir('/visual/api/estado');
    assert.equal(restaurado.config.scene, 7);
    assert.equal(restaurado.vinculos[cena], 'p1');
  } finally {
    await srv?.parar();
    await new Promise(r => reaper.close(r));
    await fs.rm(tmp, { recursive: true, force: true });
  }
});
