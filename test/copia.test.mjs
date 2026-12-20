import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { criarDados } from '../lib/dados.mjs';

test('⌘S guarda uma cópia do show; igual à última, não repete; só as 30 mais novas ficam', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mi-copia-'));
  try {
    const dados = criarDados(dir);
    const a = dados.copiaDeSeguranca(new Date(2026, 11, 20, 14, 5, 9));
    assert.deepEqual(a, { nome: '2026-12-20_14-05-09', nova: true });
    for (const f of ['patch.json', 'cenas.json', 'musicas.json', 'ajustes.json']) assert.ok(fs.existsSync(path.join(dir, 'copias', a.nome, f)), f);
    assert.deepEqual(dados.copiaDeSeguranca(new Date(2026, 11, 20, 14, 6, 0)), { nome: a.nome, nova: false }, 'nada mudou');
    for (let i = 0; i < 32; i++) {
      dados.salvar('musicas', { musicas: [{ id: `m${i}`, nome: `Música ${i}`, cues: [] }] });
      dados.copiaDeSeguranca(new Date(2026, 11, 21, 10, 0, i));
    }
    const ficaram = fs.readdirSync(path.join(dir, 'copias'));
    assert.equal(ficaram.length, 30);
    assert.ok(!ficaram.includes(a.nome), 'a mais velha saiu');
    const ultima = JSON.parse(fs.readFileSync(path.join(dir, 'copias', ficaram.sort().at(-1), 'musicas.json'), 'utf8'));
    assert.equal(ultima.musicas[0].nome, 'Música 31');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
