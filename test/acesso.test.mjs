import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { iniciarServidor } from '../lib/servidor.mjs';

const raiz = path.resolve(import.meta.dirname, '..');

test('interface web do Reaper com senha: recusa a errada, guarda a certa só neste Mac e não devolve pra tela', async t => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-acesso-'));
  const certa = `Basic ${Buffer.from('banda:teste:ç1').toString('base64')}`; // a senha pode ter ":"
  const web = http.createServer((q, r) => {
    if (q.headers.authorization !== certa) { r.writeHead(401); return r.end(); }
    r.end('TRANSPORT\t1\t12\nREGION\tX\t1\t0\t60\n');
  });
  await new Promise(r => web.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(dataDir, 'ajustes.json'), JSON.stringify({ dmx: { porta: 'nenhuma' }, reaper: { midi: false, porta: web.address().port } }));
  const subir = () => iniciarServidor({ porta: 0, dataDir, nativeDir: path.join(raiz, 'native'), publicDir: path.join(raiz, 'public') });
  let srv = await subir();
  t.after(async () => { await srv.parar(); web.closeAllConnections(); web.close(); fs.rmSync(dataDir, { recursive: true }); });
  const acesso = async corpo => {
    const r = await fetch(`${srv.url}/api/reaper/acesso`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    return [r.status, await r.json()];
  };
  const estado = async () => (await fetch(`${srv.url}/api/reaper/estado`)).json();
  const arquivo = path.join(dataDir, 'acesso-reaper.json');

  await new Promise(r => setTimeout(r, 100));
  assert.match((await estado()).erro, /pede usuário e senha/);
  assert.equal((await acesso({ usuario: 'banda', senha: 'errada' }))[0], 400);
  assert.equal((await acesso({ usuario: 'a:b', senha: 'x' }))[0], 400);
  assert.ok(!fs.existsSync(arquivo), 'a errada não fica guardada');
  assert.deepEqual(await acesso({ usuario: 'banda', senha: 'teste:ç1' }), [200, { tem: true, respondeu: true }]);
  assert.equal(fs.statSync(arquivo).mode & 0o777, 0o600);
  await new Promise(r => setTimeout(r, 1200));
  assert.equal((await estado()).conectado, true);
  const dados = await (await fetch(`${srv.url}/api/dados`)).text();
  const tem = await (await fetch(`${srv.url}/api/reaper/acesso`)).text();
  assert.ok(!dados.includes('teste:') && !tem.includes('teste:') && !JSON.stringify(await estado()).includes('teste:'));

  await srv.parar();
  srv = await subir();
  await new Promise(r => setTimeout(r, 150));
  assert.equal((await estado()).conectado, true, 'abrindo de novo, entra sozinho');
  await acesso({ esquecer: true });
  assert.ok(!fs.existsSync(arquivo));
});
