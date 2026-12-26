// Exportar e importar o show num arquivo só (.mishow), pra levar pra outro Mac ou guardar de backup.
// Por dentro é um .tar.gz comum: o gzip acusa arquivo cortado ou estragado, e dá pra abrir sem o app.
//
// Vai: patch, cenas, músicas (luz, telão e pedaleira), cores, presets da pedaleira, setlist, presets, letras, áudios e mídias.
// Fica: o que é de cada computador (interface DMX, saída MIDI, ligação com o Reaper, código do painel), a IA e os MP4.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import { acharParte, mapaDa } from '../public/mapa.js';

const FORMATO = 'mi-show';
const VERSAO = 1;
const MB = 1024 * 1024;
const PASTAS = { letras: /^[a-z0-9-]{1,80}\.json$/, audio: /^[a-z0-9-]{1,80}\.[a-z0-9]{2,4}$/, midias: /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/ };
const SOLTOS = ['ao-vivo.json', 'presets.json'];
const DADOS = ['patch', 'cenas', 'musicas', 'setlist', 'cores', 'pedaleira', 'ajustes'];
const falha = (msg, status = 400) => Object.assign(new Error(msg), { status });

/** Só estes caminhos entram no arquivo e saem dele (nada de "../"). */
export function caminhoValido(nome) {
  if (nome === 'manifesto.json' || DADOS.some(d => nome === `${d}.json`)) return true;
  if (SOLTOS.some(s => nome === `visual/${s}`)) return true;
  const m = /^visual\/(letras|audio|midias)\/([^/]+)$/.exec(nome);
  return Boolean(m && PASTAS[m[1]].test(m[2]));
}

// ---------- tar (ustar) ----------
function cabecalho(nome, tamanho) {
  const b = Buffer.alloc(512);
  const corte = nome.lastIndexOf('/');
  b.write(nome.slice(corte + 1), 0, 100);
  if (corte > 0) b.write(nome.slice(0, corte), 345, 155);
  b.write('0000644\0', 100);
  b.write('0000000\0', 108);
  b.write('0000000\0', 116);
  b.write(`${tamanho.toString(8).padStart(11, '0')}\0`, 124);
  b.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, '0')}\0`, 136);
  b.write('        ', 148);
  b.write('0', 156);
  b.write('ustar\x0000', 257, 'latin1');
  b.write(`${b.reduce((a, x) => a + x, 0).toString(8).padStart(6, '0')}\0 `, 148);
  return b;
}

async function* tar(itens) {
  for (const { nome, conteudo, arquivo } of itens) {
    const tamanho = conteudo ? conteudo.length : fs.statSync(arquivo).size;
    yield cabecalho(nome, tamanho);
    if (conteudo) yield conteudo;
    else if (tamanho) {
      let lido = 0;
      for await (const c of fs.createReadStream(arquivo, { end: tamanho - 1 })) { lido += c.length; yield c; }
      if (lido !== tamanho) throw new Error(`${nome} mudou durante a exportação. Tenta de novo.`);
    }
    if (tamanho % 512) yield Buffer.alloc(512 - tamanho % 512);
  }
  yield Buffer.alloc(1024);
}

async function destar(stream, pasta) {
  const it = stream[Symbol.asyncIterator]();
  let resto = Buffer.alloc(0);
  async function ler(max) {
    while (!resto.length) {
      const { value, done } = await it.next();
      if (done) throw falha('O arquivo está incompleto. Copia ou exporta de novo.');
      resto = value;
    }
    const c = resto.subarray(0, max);
    resto = resto.subarray(c.length);
    return c;
  }
  async function bloco() {
    const partes = [];
    for (let n = 512; n > 0;) { const c = await ler(n); partes.push(c); n -= c.length; }
    return Buffer.concat(partes);
  }
  const texto = (b, i, n) => b.toString('utf8', i, i + n).split('\0')[0];
  let total = 0;
  for (let n = 0; ; n++) {
    const b = await bloco();
    if (b.every(x => x === 0)) break;
    const prefixo = texto(b, 345, 155);
    const nome = (prefixo ? `${prefixo}/` : '') + texto(b, 0, 100);
    const tamanho = parseInt(texto(b, 124, 12), 8);
    if (n === 0 && nome !== 'manifesto.json') throw falha('Esse arquivo não é um show exportado daqui.');
    total += tamanho;
    if (!caminhoValido(nome) || !(tamanho >= 0) || n > 5000 || total > 20 * 1024 * MB || (nome.endsWith('.json') && tamanho > 64 * MB)) {
      throw falha('Esse arquivo tem coisa que não é de um show. Nada foi mudado.');
    }
    const destino = path.join(pasta, nome);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    await pipeline(async function* () {
      for (let falta = tamanho; falta > 0;) { const c = await ler(falta); falta -= c.length; yield c; }
    }, fs.createWriteStream(destino));
    for (let sobra = (512 - tamanho % 512) % 512; sobra > 0;) sobra -= (await ler(sobra)).length;
  }
  // Vai até o fim: é aí que o gzip confere se chegou tudo certo
  while (!(await it.next()).done);
}

// ---------- O show ----------
const dataLocal = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
const comPedaleira = m => Boolean(m.patches?.length || m.toques?.length);
export const programada = m => Boolean(m.cues?.length || m.acentos?.length || m.telao?.length || comPedaleira(m));

/** O que é do show e não deste computador. */
const ajustesDoShow = a => ({ cenaEspera: a.cenaEspera, telaoEspera: a.telaoEspera, pausaMantem: a.pausaMantem, corFlash: a.corFlash, midi: a.midi });

/**
 * O que não achou par no projeto aberto no Reaper. regioes: [{ guid, nome }]; comPartes: o mapa veio do Reaper agora.
 * Só conta música com luz, telão ou pedaleira programados.
 */
export function conferirMusicas(musicas, regioes, acharRegiao, comPartes = true) {
  const faltas = [];
  for (const m of musicas.filter(programada)) {
    if (!acharRegiao(m, regioes)) { faltas.push({ musica: m.nome, regiao: m.regiao, partes: null }); continue; }
    if (!comPartes || !m.mapa) continue;
    const mapa = mapaDa(m);
    const soltas = new Set([...m.cues, ...m.acentos, ...m.telao, ...(m.patches || []), ...(m.toques || [])]
      .filter(x => x.preso && !acharParte(mapa, x.preso))
      .map(x => `${x.preso.nome || 'sem nome'}${x.preso.vez > 1 ? ` (${x.preso.vez}ª vez)` : ''}`));
    if (soltas.size) faltas.push({ musica: m.nome, regiao: m.regiao, partes: [...soltas] });
  }
  return faltas;
}

export function criarPacote({ dataDir, dados, visual, versaoApp = null }) {
  const DIR = path.join(dataDir, 'visual');
  const ESPERA = path.join(dataDir, '.importando');
  const BACKUPS = path.join(dataDir, 'backups');
  let pendente = null; // { id, dir, resumo }
  let ocupado = false;
  fs.rmSync(ESPERA, { recursive: true, force: true }); // sobra de uma importação interrompida

  const listar = (raiz, pasta) => {
    const dir = path.join(raiz, pasta);
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => PASTAS[pasta].test(f) && fs.statSync(path.join(dir, f)).isFile()) : [];
  };

  function nomeArquivo() {
    const nome = String(dados.setlist.nome || 'Show').replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'Show';
    return `${nome} ${dataLocal(new Date())}.mishow`;
  }

  /** Grava o show inteiro em `saida` (a resposta HTTP ou um arquivo). */
  async function exportar(saida) {
    visual.gravar(); // o que ainda estava só na memória
    const json = v => Buffer.from(`${JSON.stringify(v, null, 2)}\n`);
    const t = dados.tudo();
    const itens = [
      { nome: 'manifesto.json', conteudo: json({ formato: FORMATO, versao: VERSAO, app: versaoApp, criadoEm: new Date().toISOString() }) },
      { nome: 'patch.json', conteudo: json(t.patch) },
      { nome: 'cenas.json', conteudo: json({ cenas: t.cenas }) },
      { nome: 'musicas.json', conteudo: json({ musicas: t.musicas }) },
      { nome: 'setlist.json', conteudo: json(t.setlist) },
      { nome: 'cores.json', conteudo: json({ cores: t.cores }) },
      // Só vai se houver: sem pedaleira, o arquivo continua abrindo no app antigo, que recusa um nome que não conhece
      ...(t.pedaleira.length || t.musicas.some(comPedaleira) ? [{ nome: 'pedaleira.json', conteudo: json({ presets: t.pedaleira }) }] : []),
      { nome: 'ajustes.json', conteudo: json(ajustesDoShow(t.ajustes)) },
      ...SOLTOS.filter(f => fs.existsSync(path.join(DIR, f))).map(f => ({ nome: `visual/${f}`, conteudo: fs.readFileSync(path.join(DIR, f)) })),
      ...Object.keys(PASTAS).flatMap(p => listar(DIR, p).map(f => ({ nome: `visual/${p}/${f}`, arquivo: path.join(DIR, p, f) })))
    ];
    await pipeline(Readable.from(tar(itens), { objectMode: false }), zlib.createGzip({ level: 1 }), saida);
  }

  function descartar() {
    pendente = null;
    fs.rmSync(ESPERA, { recursive: true, force: true });
  }

  const lerJson = (dir, nome) => {
    const f = path.join(dir, nome);
    if (!fs.existsSync(f)) return null;
    try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
    catch { throw falha(`O arquivo está estragado (${nome}). Nada foi mudado.`); }
  };

  /** Abre e confere o arquivo recebido, sem mexer no show. Devolve { id, resumo } pra confirmar. */
  async function receber(entrada) {
    if (ocupado) throw falha('Já tem uma importação em andamento.', 409);
    ocupado = true;
    try {
      descartar();
      const id = crypto.randomBytes(6).toString('hex');
      const dir = path.join(ESPERA, id);
      fs.mkdirSync(dir, { recursive: true });
      const gunzip = zlib.createGunzip();
      const aoFalhar = err => gunzip.destroy(err);
      const aoFechar = () => { if (!entrada.readableEnded) gunzip.destroy(falha('O envio foi interrompido.')); };
      entrada.once('error', aoFalhar);
      entrada.once('close', aoFechar);
      try {
        await destar(entrada.pipe(gunzip), dir);
      } catch (err) {
        if (err.status) throw err;
        if (err.code === 'Z_DATA_ERROR') throw falha('Esse arquivo não é um show exportado daqui, ou está estragado.');
        if (err.code === 'Z_BUF_ERROR') throw falha('O arquivo está incompleto. Copia ou exporta de novo.');
        if (err.code === 'ENOSPC') throw falha('Não tem espaço no disco pra importar.', 507);
        throw err;
      } finally {
        entrada.off('close', aoFechar);
      }

      const manifesto = lerJson(dir, 'manifesto.json');
      if (manifesto?.formato !== FORMATO) throw falha('Esse arquivo não é um show exportado daqui.');
      if (!(manifesto.versao <= VERSAO)) throw falha('Esse show foi exportado por uma versão mais nova do app. Atualiza o app deste computador.');
      const bruto = Object.fromEntries(DADOS.map(d => [d, lerJson(dir, `${d}.json`)]));
      if (!Array.isArray(bruto.patch?.fixtures) || !Array.isArray(bruto.cenas?.cenas) || !Array.isArray(bruto.musicas?.musicas) || (bruto.pedaleira && !Array.isArray(bruto.pedaleira.presets))) {
        throw falha('Falta parte do show nesse arquivo. Nada foi mudado.');
      }
      const presets = lerJson(dir, 'visual/presets.json');
      const aoVivo = lerJson(dir, 'visual/ao-vivo.json');
      if ((presets && !Array.isArray(presets)) || (aoVivo && (typeof aoVivo !== 'object' || Array.isArray(aoVivo)))) throw falha('O telão desse arquivo está estragado. Nada foi mudado.');
      for (const f of listar(path.join(dir, 'visual'), 'letras')) lerJson(dir, `visual/letras/${f}`);

      const limpo = Object.fromEntries(DADOS.filter(d => d !== 'ajustes' && (d !== 'pedaleira' || bruto.pedaleira)).map(d => [d, dados.limpar(d, bruto[d] || {})]));
      const resumo = {
        nome: limpo.setlist.nome || null,
        criadoEm: Number.isFinite(Date.parse(manifesto.criadoEm)) ? manifesto.criadoEm : null,
        musicas: limpo.musicas.musicas.length,
        programadas: limpo.musicas.musicas.filter(programada).length,
        cenas: limpo.cenas.cenas.length,
        refletores: limpo.patch.fixtures.length,
        patchMuda: JSON.stringify(limpo.patch) !== JSON.stringify(dados.patch),
        presets: presets?.length || 0,
        pedaleira: limpo.pedaleira?.presets.length || 0,
        perdePedaleira: dados.musicas.some(comPedaleira) && !limpo.musicas.musicas.some(comPedaleira),
        letras: listar(path.join(dir, 'visual'), 'letras').length,
        midias: listar(path.join(dir, 'visual'), 'midias').length
      };
      pendente = { id, dir, resumo, limpo, ajustes: bruto.ajustes || {} };
      return { id, resumo };
    } catch (err) {
      descartar();
      throw err;
    } finally {
      ocupado = false;
    }
  }

  /** Guarda o show de agora em backups/ (dá pra voltar importando o arquivo). */
  async function guardarBackup() {
    fs.mkdirSync(BACKUPS, { recursive: true });
    const hora = new Date().toTimeString().slice(0, 8).replaceAll(':', '');
    const arquivo = path.join(BACKUPS, `antes de importar ${dataLocal(new Date())} ${hora}.mishow`);
    try {
      await exportar(fs.createWriteStream(`${arquivo}.parcial`));
      fs.renameSync(`${arquivo}.parcial`, arquivo);
    } catch (err) {
      fs.rmSync(`${arquivo}.parcial`, { force: true });
      throw falha(`Não deu pra guardar o backup (${err.message}). Nada foi mudado.`, 500);
    }
    return arquivo;
  }

  /** Troca o show pelo recebido. podeTrocar() é perguntado de novo depois do backup, na hora da troca. */
  async function aplicar(id, podeTrocar = () => {}) {
    if (!pendente || pendente.id !== id) throw falha('Essa importação não vale mais. Escolhe o arquivo de novo.', 409);
    if (ocupado) throw falha('Já tem uma importação em andamento.', 409);
    ocupado = true;
    try {
      podeTrocar();
      const backup = await guardarBackup();
      podeTrocar();
      // Daqui até o fim é tudo de uma vez (sem esperar nada): ninguém vê o show pela metade
      visual.gravar();
      const { dir, limpo, ajustes } = pendente;
      const t = dados.tudo();
      const antes = { patch: t.patch, cenas: { cenas: t.cenas }, musicas: { musicas: t.musicas }, setlist: t.setlist, cores: { cores: t.cores }, pedaleira: { presets: t.pedaleira }, ajustes: t.ajustes };
      const desfazer = [];
      const mover = (de, para) => { fs.renameSync(de, para); desfazer.push(() => fs.renameSync(para, de)); };
      try {
        fs.mkdirSync(path.join(dir, 'antes'), { recursive: true });
        for (const p of Object.keys(PASTAS)) fs.mkdirSync(path.join(dir, 'visual', p), { recursive: true });
        for (const f of [...SOLTOS, ...Object.keys(PASTAS)]) {
          if (fs.existsSync(path.join(DIR, f))) mover(path.join(DIR, f), path.join(dir, 'antes', f));
          if (fs.existsSync(path.join(dir, 'visual', f))) mover(path.join(dir, 'visual', f), path.join(DIR, f));
        }
        desfazer.push(() => { for (const [k, v] of Object.entries(antes)) dados.salvar(k, v); });
        for (const [k, v] of Object.entries(limpo)) dados.salvar(k, v);
        const doShow = ajustesDoShow(ajustes);
        if (!doShow.midi?.length) delete doShow.midi; // sem botões no arquivo: ficam os deste computador
        dados.salvar('ajustes', { ...antes.ajustes, ...doShow });
      } catch (err) {
        for (const volta of desfazer.reverse()) volta();
        throw falha(`Não deu pra importar (${err.message}). O show ficou como estava.`, 500);
      } finally {
        visual.recarregar();
      }
      descartar();
      return { backup };
    } finally {
      ocupado = false;
    }
  }

  return { exportar, nomeArquivo, receber, aplicar, descartar };
}
