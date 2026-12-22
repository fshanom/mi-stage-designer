import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { iniciarServidor } from '../lib/servidor.mjs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ctx = {};
vm.createContext(ctx);
vm.runInContext(await fs.readFile(path.join(raiz, 'public/visual/letras.js'), 'utf8'), ctx);
const L = ctx.MI_LETRA;
const simples = (v) => JSON.parse(JSON.stringify(v));

test('mídia entre as frases vira linha da letra; rótulos continuam escondidos', () => {
  const linhas = L.analisarTexto('[Refrão]\n[logo]\nEu olhei\n\n[imagem: foto.jpg, cheia]\n[video: clipe.mp4]\n[video]');
  assert.deepEqual(simples(linhas.map((l) => l.fonteIdx)), [1, 2, 4, 5]);
  assert.deepEqual(simples(linhas.map((l) => l.midia || null)), [
    { tipo: 'logo', nome: '', cheia: false },
    null,
    { tipo: 'imagem', nome: 'foto.jpg', cheia: true },
    { tipo: 'video', nome: 'clipe.mp4', cheia: false }
  ]);
  assert.equal(L.linhasCantadas(linhas).length, 1);
  assert.equal(L.tagDaMidia({ tipo: 'imagem', nome: 'foto.jpg', cheia: true }), '[imagem: foto.jpg, cheia]');
});

test('destaques pela tela reescrevem só os asteriscos da linha', () => {
  let texto = 'primeira\neu olhei *no espelho*';
  const pegar = () => L.analisarTexto(texto)[1];
  texto = L.trocarEstiloDaPalavra(texto, pegar(), 0, 'gotica');
  assert.equal(texto.split('\n')[1], '**eu** olhei *no espelho*');
  texto = L.trocarEstiloDaPalavra(texto, pegar(), 1, 'gotica');
  assert.equal(texto.split('\n')[1], '**eu olhei** *no espelho*');
  texto = L.trocarEstiloDaPalavra(texto, pegar(), 3, 'normal');
  assert.equal(texto.split('\n')[1], '**eu olhei** *no* espelho');
  // A chave (o que liga aos tempos) não muda
  assert.equal(pegar().chave, 'eu olhei no espelho');
  assert.equal(L.estiloDaPalavra(pegar().palavras[2]), 'italica');
});

test('caixa e fontes do telão', () => {
  const [linha] = L.analisarTexto('o **reflexo** de alguém');
  assert.equal(L.aplicarCaixa(linha, 'alta').texto, 'O REFLEXO DE ALGUÉM');
  assert.equal(L.aplicarCaixa(linha, 'frase').texto, 'O reflexo de alguém');
  assert.equal(L.aplicarCaixa(linha, 'alta').palavras[1].trechos[0].estilo, 'gotica');
  const tp = L.tipografiaDe({ tipografia: { fonte: 'grotesk', italica: 'nao-existe', caixa: 'xx' } });
  assert.deepEqual(simples(tp), { fonte: 'grotesk', italica: 'newsreader', gotica: 'grenze', caixa: 'original' });
  assert.match(L.fonteCanvas(tp, 'normal', 40), /^900 38\.4px "Overused Grotesk"/);
});

test('marcação pela IA posiciona a mídia depois da linha cantada', () => {
  const linhas = L.analisarTexto('[logo]\neu olhei\n[imagem: a.png]\no reflexo');
  const ia = [['eu', 10, 10.4, 0.9], ['olhei', 10.4, 11, 0.9], ['o', 20, 20.2, 0.9], ['reflexo', 20.2, 21, 0.9]];
  const tempos = L.casarAlinhamento(linhas, ia);
  assert.deepEqual(simples(tempos.map((t) => t.inicio)), [0, 10, 11.4, 20]);
  assert.equal(tempos[1].fim, null); // a mídia seguinte já limpa a tela
  const est = L.linhaNoTempo(linhas, tempos, 15, 60);
  assert.equal(est.linha.midia.nome, 'a.png');
  assert.equal(est.palavras.length, 0);
});

test('biblioteca de mídia: envia, serve com Range, recusa formato e nome inválidos, apaga', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'mi-midia-test-'));
  const dataDir = path.join(tmp, 'show');
  await fs.mkdir(dataDir);
  await fs.writeFile(path.join(dataDir, 'ajustes.json'), JSON.stringify({ dmx: { porta: 'nenhuma' }, reaper: { ativo: false } }));
  let srv;
  try {
    srv = await iniciarServidor({ porta: 0, dataDir, nativeDir: path.join(raiz, 'native'), publicDir: path.join(raiz, 'public') });
    const corpo = await fs.readFile(path.join(raiz, 'public/brand/icone-app.png'));
    const enviar = (nome) => fetch(`${srv.url}/visual/api/midias`, { method: 'POST', headers: { 'x-nome': encodeURIComponent(nome) }, body: corpo });
    const r1 = await (await enviar('Foto da Banda é.png')).json();
    assert.equal(r1.midia.nome, 'Foto-da-Banda-e.png');
    assert.equal(r1.midia.tipo, 'imagem');
    assert.equal((await (await enviar('Foto da Banda é.png')).json()).midia.nome, 'Foto-da-Banda-e-2.png');
    assert.equal((await enviar('virus.exe')).status, 400);
    const parcial = await fetch(`${srv.url}/visual/api/midias/Foto-da-Banda-e.png`, { headers: { Range: 'bytes=0-9' } });
    assert.equal(parcial.status, 200); // imagem não precisa de Range
    assert.equal((await parcial.arrayBuffer()).byteLength, corpo.length);
    assert.equal((await fetch(`${srv.url}/visual/api/midias/..%2Fajustes.json`)).status, 400);
    const apagado = await (await fetch(`${srv.url}/visual/api/midias/Foto-da-Banda-e.png`, { method: 'DELETE' })).json();
    assert.deepEqual(apagado.midias.map((m) => m.nome), ['Foto-da-Banda-e-2.png']);
    // Tipografia é guardada na ficha da música
    const salvo = await (await fetch(`${srv.url}/visual/api/letras`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'teste-1', nome: 'Teste', texto: 'a', tempos: [], tipografia: { fonte: 'grotesk', caixa: 'alta', italica: '../x' } })
    })).json();
    assert.deepEqual(salvo.musica.tipografia, { fonte: 'grotesk', italica: null, gotica: null, caixa: 'alta' });
  } finally {
    await srv?.parar();
    await fs.rm(tmp, { recursive: true, force: true });
  }
});

test('cada frase pode ter tamanho e lugar no telão; o normal não fica guardado', () => {
  const linhas = L.analisarTexto('Um dois\nTrês quatro');
  const tempos = L.realinhar(linhas, [{ chave: 'velha', inicio: 1, tam: 1.5, x: 0.2 }, { chave: 'outra', inicio: 3, tam: 1, x: 0.5, y: 9 }]);
  assert.deepEqual(simples(L.linhaNoTempo(linhas, tempos, 1.5, 10).quadro), { tam: 1.5, x: 0.2, y: 0.5 }, 'mudou o texto e o quadro ficou');
  assert.deepEqual(simples(L.linhaNoTempo(linhas, tempos, 3.5, 10).quadro), { tam: 1, x: 0.5, y: 1 }, 'fora da tela vira a borda');
  assert.deepEqual(simples(L.quadroDe({ tam: 1, x: 0.5, y: 0.5 })), {});
  assert.deepEqual(simples(L.quadroDe({ tam: 9 })), { tam: 3 });
});

test('frase com fonte própria (colada de outra música): a fonte vai pro telão e sobrevive ao realinhar', () => {
  const linhas = L.analisarTexto('Primeira\nSegunda');
  const tempos = [
    { chave: linhas[0].chave, inicio: 1, fim: 3, palavras: null },
    { chave: linhas[1].chave, inicio: 4, fim: 6, palavras: null, tp: { fonte: 'grenze', caixa: 'alta' } }
  ];
  assert.equal(L.linhaNoTempo(linhas, tempos, 2, 10).tipografia, null);
  const tp = simples(L.linhaNoTempo(linhas, tempos, 5, 10).tipografia);
  assert.equal(tp.fonte, 'grenze');
  assert.equal(tp.caixa, 'alta');
  assert.equal(tp.italica, 'newsreader'); // o que não veio fica no padrão
  const re = simples(L.realinhar(L.analisarTexto('Primeira\nSegunda mudada'), tempos));
  assert.deepEqual(re[1].tp, { fonte: 'grenze', caixa: 'alta' });
});
