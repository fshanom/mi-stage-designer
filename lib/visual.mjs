import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { criarVisualVivo } from './visual-vivo.mjs';
import { importarVisual } from './importar-visual.mjs';
// Serviços do Visual Studio, no mesmo servidor e ciclo de vida do Stage Designer.
export function criarVisual({ dataDir, nativeDir, recursosDir, reaper, autorizado, musicas, espera }) {
const DATA_DIR = path.join(dataDir, 'visual');
const DEFAULT_LOGOS_DIR = path.join(recursosDir, 'default-logos');
const PRESETS_FILE = path.join(DATA_DIR, 'presets.json');
const EXPORTS_DIR = path.join(DATA_DIR, 'exports');
const NATIVE_DIR = nativeDir;
const MP4_WRITER_BIN = path.join(NATIVE_DIR, 'mp4writer');
const MP4_WRITER_SRC = path.join(NATIVE_DIR, 'mp4writer.m');

const LETRAS_DIR = path.join(DATA_DIR, 'letras');
const AUDIO_DIR = path.join(DATA_DIR, 'audio');
const MIDIAS_DIR = path.join(DATA_DIR, 'midias');
const EXT_AUDIO = ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'aif', 'aiff'];
const EXT_IMAGEM = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'];
const EXT_VIDEO = ['mp4', 'mov', 'm4v', 'webm'];

fs.mkdirSync(EXPORTS_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(LETRAS_DIR, { recursive: true });
fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(MIDIAS_DIR, { recursive: true });

// Ensure native macOS AVFoundation H.264 encoder is compiled
function ensureEncoder() {
  if (fs.existsSync(MP4_WRITER_BIN)) return;
  if (!fs.existsSync(MP4_WRITER_SRC)) {
    throw new Error('Código-fonte native/mp4writer.m não encontrado.');
  }
  console.log('Compilando encoder nativo H.264 (AVFoundation)...');
  execFileSync('clang', [
    '-O2', '-fobjc-arc', MP4_WRITER_SRC, '-o', MP4_WRITER_BIN,
    '-framework', 'Foundation',
    '-framework', 'AVFoundation',
    '-framework', 'CoreMedia',
    '-framework', 'CoreVideo',
    '-framework', 'CoreGraphics',
    '-framework', 'ImageIO'
  ], { stdio: 'inherit' });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.aif': 'audio/aiff',
  '.aiff': 'audio/aiff',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

// Active MP4 encoding jobs
const activeJobs = new Map();
const vivo = criarVisualVivo({ pasta: DATA_DIR, presets: loadPresets, letras: listarLetras, autorizado, musicas, espera });

function sanitizeFilename(name) {
  const base = String(name || 'mi_loop')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/\.mp4$/i, '');
  return (base || 'mi_loop').slice(0, 120) + '.mp4';
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBodyBuffer(req, maxBytes = 32 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload muito grande'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readBodyBuffer(req, 8 * 1024 * 1024);
  if (!buf.length) return {};
  return JSON.parse(buf.toString('utf8'));
}

function writePipe(stream, buf) {
  return new Promise((resolve, reject) => {
    if (stream.destroyed || !stream.writable) {
      reject(new Error('Encoder stdin fechado inesperadamente'));
      return;
    }
    if (stream.write(buf)) {
      resolve();
    } else {
      const onDrain = () => { stream.off('error', onErr); resolve(); };
      const onErr = (err) => { stream.off('drain', onDrain); reject(err); };
      stream.once('drain', onDrain);
      stream.once('error', onErr);
    }
  });
}

function loadPresets() {
  if (!fs.existsSync(PRESETS_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(PRESETS_FILE, 'utf8'));
  } catch {
    return [];
  }
}

function savePresets(list) {
  fs.writeFileSync(PRESETS_FILE, JSON.stringify(list, null, 2), 'utf8');
}

function listDefaultLogos() {
  if (!fs.existsSync(DEFAULT_LOGOS_DIR)) return [];
  const files = fs.readdirSync(DEFAULT_LOGOS_DIR).filter(f => /\.(svg|png)$/i.test(f)).sort();
  return files.map(f => {
    const full = path.join(DEFAULT_LOGOS_DIR, f);
    const ext = path.extname(f).toLowerCase();
    const id = path.basename(f, ext);
    const labelMap = {
      'mi-horizontal': 'Assinatura',
      'mi-bloco': 'Empilhada',
      'mi-vertical': 'Vertical',
      'mi-oval': 'Selo MI'
    };
    return {
      id,
      name: labelMap[id] || id,
      type: ext === '.svg' ? 'svg' : 'png',
      data: ext === '.svg'
        ? fs.readFileSync(full, 'utf8')
        : 'data:image/png;base64,' + fs.readFileSync(full).toString('base64')
    };
  });
}

// ---------------------------------------------------------------------------
// Letras: uma ficha por música em data/letras/<id>.json
// ---------------------------------------------------------------------------
const ID_LETRA = /^[a-z0-9-]{1,80}$/;

function listarLetras() {
  return fs.readdirSync(LETRAS_DIR)
    .filter(f => f.endsWith('.json'))
    .map(f => {
      try { return JSON.parse(fs.readFileSync(path.join(LETRAS_DIR, f), 'utf8')); } catch { return null; }
    })
    .filter(Boolean)
    .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
}

/** O áudio guardado de uma música: só aceita o arquivo que é dela, em data/audio/. */
function audioDaFicha(id, a) {
  if (!a || typeof a !== 'object') return null;
  const arquivo = String(a.arquivo || '');
  const ok = new RegExp(`^${id}\\.(${EXT_AUDIO.join('|')})$`).test(arquivo) && fs.existsSync(path.join(AUDIO_DIR, arquivo));
  if (!ok) return null;
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    arquivo,
    nome: String(a.nome || arquivo).slice(0, 200),
    tamanho: num(a.tamanho),
    duracao: num(a.duracao),
    tipo: a.tipo === 'voz' ? 'voz' : a.tipo === 'mix' ? 'mix' : null
  };
}

function audioGuardado(id) {
  try {
    const atual = JSON.parse(fs.readFileSync(path.join(LETRAS_DIR, `${id}.json`), 'utf8'));
    return audioDaFicha(id, atual.audio);
  } catch {
    return null;
  }
}

function apagarAudioDe(id) {
  for (const f of fs.readdirSync(AUDIO_DIR)) {
    if (f.startsWith(`${id}.`)) fs.rmSync(path.join(AUDIO_DIR, f), { force: true });
  }
}

/** Fonte, destaques e caixa do texto no telão (a tela valida os nomes; aqui só limita). */
function limparTipografia(t) {
  if (!t || typeof t !== 'object') return null;
  const id = v => (typeof v === 'string' && /^[a-z0-9-]{1,40}$/.test(v) ? v : null);
  return {
    fonte: id(t.fonte),
    italica: id(t.italica),
    gotica: id(t.gotica),
    caixa: ['original', 'alta', 'baixa', 'frase'].includes(t.caixa) ? t.caixa : 'original'
  };
}

// ---------------------------------------------------------------------------
// Mídia entre as frases (imagens e vídeos), em data/visual/midias/
// ---------------------------------------------------------------------------
const NOME_MIDIA = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const extDe = nome => path.extname(nome).slice(1).toLowerCase();
const tipoMidia = nome => (EXT_VIDEO.includes(extDe(nome)) ? 'video' : EXT_IMAGEM.includes(extDe(nome)) ? 'imagem' : null);

function listarMidias() {
  return fs.readdirSync(MIDIAS_DIR)
    .filter(f => NOME_MIDIA.test(f) && tipoMidia(f))
    .map(f => {
      const st = fs.statSync(path.join(MIDIAS_DIR, f));
      return { nome: f, tipo: tipoMidia(f), tamanho: st.size, mtimeMs: st.mtimeMs };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

function nomeLivreDeMidia(original) {
  const ext = extDe(original);
  const base = path.basename(original, path.extname(original))
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'midia';
  let nome = `${base}.${ext}`;
  for (let n = 2; fs.existsSync(path.join(MIDIAS_DIR, nome)); n++) nome = `${base}-${n}.${ext}`;
  return nome;
}

/** Grava o corpo do pedido direto no arquivo (vídeo pode ser grande), com limite. */
function gravarCorpo(req, destino, maxBytes) {
  return new Promise((resolve, reject) => {
    const tmp = `${destino}.parcial`;
    const out = fs.createWriteStream(tmp);
    let total = 0;
    let falhou = false;
    const falhar = err => {
      if (falhou) return;
      falhou = true;
      out.destroy();
      fs.rm(tmp, { force: true }, () => {});
      reject(err);
    };
    req.on('data', chunk => {
      total += chunk.length;
      if (total > maxBytes) { falhar(new Error(`Arquivo grande demais (máx. ${Math.round(maxBytes / 1024 ** 3)} GB).`)); req.destroy(); }
    });
    req.on('error', falhar);
    out.on('error', falhar);
    out.on('finish', () => {
      if (falhou) return;
      if (total < 100) { fs.rm(tmp, { force: true }, () => {}); return reject(new Error('Arquivo vazio')); }
      fs.renameSync(tmp, destino);
      resolve(total);
    });
    req.pipe(out);
  });
}

// ---------------------------------------------------------------------------
// Conversão de vídeo pra MP4 H.264 até 1080p, com o avconvert que vem no macOS.
// O app pede quando o vídeo não toca no Chromium (ProRes, por exemplo) ou é pesado demais.
// Guarda só o convertido; o original fica onde estava, no computador de quem trouxe.
// ---------------------------------------------------------------------------
const AVCONVERT = '/usr/bin/avconvert';
const conversoes = new Map(); // id → { estado: 'enviado' | 'convertendo' | 'pronto' | 'erro', progresso, midia, erro }
const TMP_CONVERSAO = /^\.conv-/;

// Sobra de conversão que o app fechado no meio deixou
for (const f of fs.readdirSync(MIDIAS_DIR)) if (TMP_CONVERSAO.test(f)) fs.rmSync(path.join(MIDIAS_DIR, f), { force: true });

function converterVideo(id, origem, original) {
  const job = conversoes.get(id);
  const saida = path.join(MIDIAS_DIR, `.conv-${id}-saida.mp4`);
  job.estado = 'convertendo';
  const proc = spawn(AVCONVERT, ['--source', origem, '--preset', 'Preset1920x1080', '--output', saida, '--replace', '--progress']);
  let log = '';
  const ler = d => {
    log = (log + d.toString()).slice(-2000);
    const ultimos = [...log.matchAll(/([\d.]+)% complete/g)];
    if (ultimos.length) job.progresso = Math.min(0.99, Number(ultimos.at(-1)[1]) / 100);
  };
  proc.stdout.on('data', ler);
  proc.stderr.on('data', ler);
  const acabar = erro => {
    fs.rmSync(origem, { force: true });
    if (erro) {
      fs.rmSync(saida, { force: true });
      Object.assign(job, { estado: 'erro', erro });
    } else {
      const nome = nomeLivreDeMidia(`${path.basename(original, path.extname(original))}.mp4`);
      fs.renameSync(saida, path.join(MIDIAS_DIR, nome));
      Object.assign(job, { estado: 'pronto', progresso: 1, midia: listarMidias().find(m => m.nome === nome) });
    }
    setTimeout(() => conversoes.delete(id), 10 * 60 * 1000).unref();
  };
  proc.on('error', err => acabar(`O conversor do Mac não rodou: ${err.message}`));
  proc.on('close', codigo => {
    const falha = /completed with error:\s*(-?\d+)/.exec(log);
    const ok = codigo === 0 && (!falha || falha[1] === '0') && fs.existsSync(saida) && fs.statSync(saida).size > 1000;
    acabar(ok ? null : 'O Mac não conseguiu converter esse vídeo. Exporta em MP4 (H.264) no programa de edição e tenta de novo.');
  });
}

function salvarLetra(body) {
  if (!ID_LETRA.test(String(body.id || ''))) throw Object.assign(new Error('id inválido'), { status: 400 });
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const ficha = {
    id: body.id,
    nome: String(body.nome || 'Sem nome').slice(0, 120),
    regiao: body.regiao ? String(body.regiao).slice(0, 200) : null,
    duracao: num(body.duracao),
    estilo: body.estilo === 'linha' ? 'linha' : 'palavra',
    visual: body.visual && typeof body.visual === 'object' ? body.visual : null,
    tipografia: limparTipografia(body.tipografia),
    texto: String(body.texto || '').slice(0, 20000),
    // Salvamento da letra sem o áudio (chegou antes da resposta do envio) não apaga o áudio guardado
    audio: audioDaFicha(body.id, body.audio) || audioGuardado(body.id),
    tempos: Array.isArray(body.tempos)
      ? body.tempos.slice(0, 500).map(t => ({
          chave: String(t?.chave || '').slice(0, 300),
          inicio: num(t?.inicio),
          fim: num(t?.fim),
          palavras: Array.isArray(t?.palavras) ? t.palavras.slice(0, 80).map(num) : null,
          confianca: num(t?.confianca),
          // Tamanho e posição da frase no telão (só quando não é o normal)
          ...(num(t?.tam) !== null && t.tam !== 1 ? { tam: Math.max(0.4, Math.min(3, t.tam)) } : {}),
          ...(num(t?.x) !== null && t.x !== 0.5 ? { x: Math.max(0, Math.min(1, t.x)) } : {}),
          ...(num(t?.y) !== null && t.y !== 0.5 ? { y: Math.max(0, Math.min(1, t.y)) } : {}),
          // Fonte e caixa da frase colada de outra música
          ...(t?.tp && typeof t.tp === 'object' ? { tp: limparTipografia(t.tp) } : {})
        }))
      : [],
    atualizadoEm: Date.now()
  };
  const destino = path.join(LETRAS_DIR, `${ficha.id}.json`);
  const tmp = `${destino}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(ficha, null, 2), 'utf8');
  fs.renameSync(tmp, destino); // grava inteiro ou nada
  return ficha;
}

// ---------------------------------------------------------------------------
// Reaper: interface web (Preferences → Control/OSC/web → Web browser interface).
// O navegador não fala direto com o Reaper (outra porta = CORS), então passa por aqui.
// Só 127.0.0.1: o app nunca acessa outro endereço.
// ---------------------------------------------------------------------------
function portaReaper(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : 8080;
}

async function estadoReaper() {
  return { ...reaper.estado, setlist: undefined, posicao: reaper.posicaoAgora() };
}

// ---------------------------------------------------------------------------
// Marcação automática (ia/): stable-ts + Whisper rodando local, um trabalho por vez
// ---------------------------------------------------------------------------
const IA_DIR = path.join(DATA_DIR, 'ia');
fs.mkdirSync(IA_DIR, { recursive: true });
for (const nome of ['alinhar.py', 'instalar.sh']) {
  fs.copyFileSync(path.join(recursosDir, 'ia', nome), path.join(IA_DIR, nome));
}
const IA_PY = path.join(IA_DIR, '.venv', 'bin', 'python');
const IA_TMP = path.join(IA_DIR, 'tmp');
const IA_MARCA = path.join(IA_DIR, '.instalado');
const IA_LOG = path.join(IA_DIR, 'instalar.log');
let iaInstalacao = null;
const iaTrabalhos = new Map();
const iaFila = [];
let iaRodando = null;

function iaEstado() {
  let ultimaLinha = '';
  try {
    const log = fs.readFileSync(IA_LOG, 'utf8').trim().split('\n');
    ultimaLinha = (log.reverse().find(l => l.startsWith('==>')) || '').replace(/^==>\s*/, '');
  } catch {}
  return {
    instalado: fs.existsSync(IA_PY) && fs.existsSync(IA_MARCA),
    modelo: fs.existsSync(IA_MARCA) ? fs.readFileSync(IA_MARCA, 'utf8').trim() : null,
    instalando: Boolean(iaInstalacao),
    passo: iaInstalacao ? ultimaLinha : null,
    falhou: !iaInstalacao && !fs.existsSync(IA_MARCA) && fs.existsSync(IA_LOG)
  };
}

function iaInstalar() {
  if (iaInstalacao) return;
  const log = fs.createWriteStream(IA_LOG);
  iaInstalacao = spawn('/bin/zsh', [path.join(IA_DIR, 'instalar.sh'), 'small'], { cwd: IA_DIR });
  iaInstalacao.stdout.pipe(log);
  iaInstalacao.stderr.pipe(log);
  iaInstalacao.on('close', () => { iaInstalacao = null; });
}

function iaPublico(t) {
  return { id: t.id, estado: t.estado, etapa: t.etapa, progresso: t.progresso, palavras: t.palavras, erro: t.erro, naFila: iaFila.indexOf(t) + 1 };
}

function iaProximo() {
  if (iaRodando || !iaFila.length) return;
  const t = iaFila.shift();
  iaRodando = t;
  t.estado = 'rodando';
  t.etapa = 'carregando';
  const proc = spawn(IA_PY, [path.join(IA_DIR, 'alinhar.py')], { cwd: IA_DIR });
  t.proc = proc;
  let resto = '';
  let erroTxt = '';
  proc.stdout.on('data', d => {
    resto += d.toString();
    const linhas = resto.split('\n');
    resto = linhas.pop();
    for (const l of linhas) {
      try {
        const ev = JSON.parse(l);
        if (ev.etapa) { t.etapa = ev.etapa; if (typeof ev.progresso === 'number') t.progresso = ev.progresso; }
        if (ev.palavras) t.palavras = ev.palavras;
        if (ev.erro) t.erro = ev.erro;
      } catch {}
    }
  });
  proc.stderr.on('data', d => { erroTxt = (erroTxt + d.toString()).slice(-2000); });
  proc.on('close', code => {
    t.estado = t.cancelado ? 'cancelado' : (t.palavras && code === 0 ? 'pronto' : 'falhou');
    if (t.estado === 'falhou' && !t.erro) t.erro = erroTxt.trim().split('\n').pop() || `saiu com código ${code}`;
    t.proc = null;
    fs.rm(t.audio, { force: true }, () => {});
    iaRodando = null;
    setTimeout(() => iaTrabalhos.delete(t.id), 10 * 60 * 1000);
    iaProximo();
  });
  proc.stdin.end(JSON.stringify({ audio: t.audio, texto: t.texto, fonte: t.fonte, modelo: iaEstado().modelo, idioma: 'pt' }));
}

function listExports() {
  if (!fs.existsSync(EXPORTS_DIR)) return [];
  return fs.readdirSync(EXPORTS_DIR)
    .filter(f => f.toLowerCase().endsWith('.mp4') && !f.startsWith('.'))
    .map(f => {
      const stat = fs.statSync(path.join(EXPORTS_DIR, f));
      return {
        filename: f,
        sizeBytes: stat.size,
        mtimeMs: stat.mtimeMs,
        url: `/visual/exports/${encodeURIComponent(f)}`
      };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function serveStaticFile(req, res, filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Arquivo não encontrado');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const stat = fs.statSync(filePath);

  // Support HTTP Range requests for video scrubbing/playback in browser
  const range = req.headers.range;
  const temRange = EXT_VIDEO.includes(ext.slice(1)) || EXT_AUDIO.includes(ext.slice(1));
  if (range && temRange) {
    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match && match[1] ? parseInt(match[1], 10) : 0;
    const end = match && match[2] ? parseInt(match[2], 10) : stat.size - 1;
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': mime
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': temRange ? 'no-store' : 'no-cache'
  });
  fs.createReadStream(filePath).pipe(res);
}

async function atender(req, res) {
  try {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const pathname = urlObj.pathname.replace(/^\/visual/, '');
    if (pathname === '/api/importar' && req.method === 'POST') {
      const body = await readJson(req);
      return sendJson(res, 200, await importarVisual(body.pasta, DATA_DIR));
    }
    if (pathname === '/api/estado' && req.method === 'GET') return sendJson(res, 200, vivo.estado());
    if (pathname === '/api/estado' && req.method === 'POST') return sendJson(res, 200, vivo.alterar(await readJson(req)));
    if (pathname === '/api/ao-vivo' && req.method === 'GET') return vivo.conectar(req, res);

    // API Routes
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        encoderReady: fs.existsSync(MP4_WRITER_BIN),
        exportsDir: EXPORTS_DIR
      });
    }

    if (pathname === '/api/default-logos' && req.method === 'GET') {
      return sendJson(res, 200, { logos: listDefaultLogos() });
    }

    if (pathname === '/api/presets' && req.method === 'GET') {
      return sendJson(res, 200, { presets: loadPresets() });
    }

    if (pathname === '/api/presets' && req.method === 'POST') {
      const body = await readJson(req);
      const list = loadPresets();
      const preset = {
        id: body.id || crypto.randomBytes(6).toString('hex'),
        name: String(body.name || 'Preset sem nome').slice(0, 60),
        createdAt: Date.now(),
        config: body.config || {}
      };
      const idx = list.findIndex(p => p.id === preset.id);
      if (idx >= 0) list[idx] = preset;
      else list.unshift(preset);
      savePresets(list);
      return sendJson(res, 200, { preset, presets: list });
    }

    if (pathname.startsWith('/api/presets/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/presets/'.length));
      const list = loadPresets().filter(p => p.id !== id);
      savePresets(list);
      return sendJson(res, 200, { ok: true, presets: list });
    }

    // Letras
    if (pathname === '/api/letras' && req.method === 'GET') {
      return sendJson(res, 200, { musicas: listarLetras() });
    }
    if (pathname === '/api/letras' && req.method === 'POST') {
      const body = await readJson(req);
      try {
        return sendJson(res, 200, { musica: salvarLetra(body) });
      } catch (err) {
        return sendJson(res, err.status || 500, { error: err.message });
      }
    }
    const audioMatch = /^\/api\/letras\/([a-z0-9-]{1,80})\/audio$/.exec(pathname);
    if (audioMatch && req.method === 'POST') {
      // Corpo = o arquivo de áudio como veio; nome original no cabeçalho
      const id = audioMatch[1];
      const fichaPath = path.join(LETRAS_DIR, `${id}.json`);
      if (!fs.existsSync(fichaPath)) return sendJson(res, 404, { error: 'Música não encontrada' });
      const nome = decodeURIComponent(String(req.headers['x-nome'] || 'audio'));
      const ext = (path.extname(nome).slice(1) || '').toLowerCase();
      if (!EXT_AUDIO.includes(ext)) return sendJson(res, 400, { error: `Formato não aceito (.${ext || '?'}). Usa MP3, WAV, M4A, FLAC ou AIFF.` });
      const dados = await readBodyBuffer(req, 400 * 1024 * 1024);
      if (dados.length < 1000) return sendJson(res, 400, { error: 'Arquivo vazio' });
      apagarAudioDe(id);
      const arquivo = `${id}.${ext}`;
      fs.writeFileSync(path.join(AUDIO_DIR, arquivo), dados);
      const ficha = JSON.parse(fs.readFileSync(fichaPath, 'utf8'));
      ficha.audio = { arquivo, nome: nome.slice(0, 200), tamanho: dados.length, duracao: null, tipo: null };
      return sendJson(res, 200, { musica: salvarLetra(ficha) });
    }
    if (audioMatch && req.method === 'GET') {
      const f = fs.readdirSync(AUDIO_DIR).find(x => x.startsWith(`${audioMatch[1]}.`));
      if (!f) return sendJson(res, 404, { error: 'Sem áudio' });
      return serveStaticFile(req, res, path.join(AUDIO_DIR, f));
    }
    if (pathname.startsWith('/api/letras/') && req.method === 'DELETE') {
      const id = decodeURIComponent(pathname.slice('/api/letras/'.length));
      if (!ID_LETRA.test(id)) return sendJson(res, 400, { error: 'id inválido' });
      const alvo = path.join(LETRAS_DIR, `${id}.json`);
      if (fs.existsSync(alvo)) fs.unlinkSync(alvo);
      apagarAudioDe(id);
      return sendJson(res, 200, { ok: true });
    }

    // Mídia entre as frases
    if (pathname === '/api/midias' && req.method === 'GET') {
      return sendJson(res, 200, { midias: listarMidias() });
    }
    const conversaoMatch = /^\/api\/midias\/conversao\/([a-f0-9]{12})$/.exec(pathname);
    if (conversaoMatch && req.method === 'GET') {
      const job = conversoes.get(conversaoMatch[1]);
      if (!job) return sendJson(res, 404, { error: 'Conversão não encontrada' });
      return sendJson(res, 200, { ...job, midias: job.estado === 'pronto' ? listarMidias() : undefined });
    }
    if (pathname === '/api/midias' && req.method === 'POST') {
      const original = path.basename(decodeURIComponent(String(req.headers['x-nome'] || '')));
      if (!tipoMidia(original)) {
        return sendJson(res, 400, { error: `Formato não aceito (.${extDe(original) || '?'}). Usa PNG, JPG, WEBP, GIF, SVG, MP4, MOV ou WEBM.` });
      }
      // Converter: recebe tudo, responde na hora e converte em segundo plano (o app pergunta o progresso)
      if (req.headers['x-converter'] === '1') {
        if (tipoMidia(original) !== 'video') return sendJson(res, 400, { error: 'Só vídeo é convertido.' });
        if (!fs.existsSync(AVCONVERT)) return sendJson(res, 400, { error: 'Esse vídeo precisa ser convertido, e o conversor do Mac (avconvert) não está aqui. Exporta em MP4 (H.264) e tenta de novo.' });
        const id = crypto.randomBytes(6).toString('hex');
        const origem = path.join(MIDIAS_DIR, `.conv-${id}.${extDe(original)}`);
        try {
          await gravarCorpo(req, origem, 40 * 1024 ** 3); // master em ProRes pode passar fácil de 2 GB
        } catch (err) {
          return sendJson(res, 400, { error: err.message });
        }
        conversoes.set(id, { estado: 'enviado', progresso: 0, midia: null, erro: null });
        converterVideo(id, origem, original);
        return sendJson(res, 202, { conversao: id });
      }
      const nome = nomeLivreDeMidia(original);
      try {
        await gravarCorpo(req, path.join(MIDIAS_DIR, nome), 2 * 1024 * 1024 * 1024);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
      return sendJson(res, 200, { midia: listarMidias().find(m => m.nome === nome), midias: listarMidias() });
    }
    const midiaMatch = /^\/api\/midias\/([^/]+)$/.exec(pathname);
    if (midiaMatch) {
      const nome = decodeURIComponent(midiaMatch[1]);
      if (!NOME_MIDIA.test(nome) || !tipoMidia(nome)) return sendJson(res, 400, { error: 'Nome inválido' });
      const arquivo = path.join(MIDIAS_DIR, nome);
      if (req.method === 'GET') return serveStaticFile(req, res, arquivo);
      if (req.method === 'DELETE') {
        fs.rmSync(arquivo, { force: true });
        return sendJson(res, 200, { ok: true, midias: listarMidias() });
      }
    }

    // Reaper
    if (pathname === '/api/reaper/estado' && req.method === 'GET') {
      const porta = portaReaper(urlObj.searchParams.get('porta'));
      try {
        return sendJson(res, 200, await estadoReaper(porta));
      } catch (err) {
        const motivo = err.name === 'AbortError' || err.cause?.code === 'ECONNREFUSED'
          ? `Nada respondendo na porta ${porta}.`
          : err.message;
        return sendJson(res, 200, { conectado: false, erro: motivo });
      }
    }
    if (pathname === '/api/reaper/comando' && req.method === 'POST') {
      const body = await readJson(req);
      const porta = portaReaper(body.porta);
      const cmds = [];
      if (Number.isFinite(Number(body.pos)) && body.pos !== null) cmds.push(`SET/POS/${Math.max(0, Number(body.pos)).toFixed(3)}`);
      if (body.acao === 'tocar') cmds.push('1007');      // Transport: Play
      else if (body.acao === 'parar') cmds.push('1016'); // Transport: Stop
      if (!cmds.length) return sendJson(res, 400, { error: 'Comando vazio' });
      try {
        await reaper.comando(body);
        return sendJson(res, 200, { ok: true });
      } catch (err) {
        return sendJson(res, 200, { ok: false, erro: err.message });
      }
    }

    // Marcação automática
    if (pathname === '/api/ia/estado' && req.method === 'GET') {
      return sendJson(res, 200, iaEstado());
    }
    if (pathname === '/api/ia/instalar' && req.method === 'POST') {
      iaInstalar();
      return sendJson(res, 200, iaEstado());
    }
    if (pathname === '/api/ia/alinhar' && req.method === 'POST') {
      if (!iaEstado().instalado) return sendJson(res, 409, { error: 'A marcação automática não está instalada.' });
      // Corpo: [4 bytes: tamanho do JSON][JSON {texto, fonte}][áudio float32 mono 16 kHz]
      const corpo = await readBodyBuffer(req, 256 * 1024 * 1024);
      const n = corpo.length >= 4 ? corpo.readUInt32BE(0) : 0;
      if (!n || 4 + n > corpo.length) return sendJson(res, 400, { error: 'Pedido mal formado' });
      const meta = JSON.parse(corpo.subarray(4, 4 + n).toString('utf8'));
      const pcm = corpo.subarray(4 + n);
      if (!String(meta.texto || '').trim()) return sendJson(res, 400, { error: 'Sem letra' });
      if (pcm.length < 16000 * 4 || pcm.length % 4) return sendJson(res, 400, { error: 'Áudio inválido' });
      fs.mkdirSync(IA_TMP, { recursive: true });
      const id = crypto.randomBytes(6).toString('hex');
      const audio = path.join(IA_TMP, `${id}.f32`);
      fs.writeFileSync(audio, pcm);
      const t = { id, estado: 'na_fila', etapa: 'na_fila', progresso: 0, texto: String(meta.texto).slice(0, 20000), fonte: meta.fonte === 'voz' ? 'voz' : 'mix', audio };
      iaTrabalhos.set(id, t);
      iaFila.push(t);
      iaProximo();
      return sendJson(res, 200, iaPublico(t));
    }
    const iaMatch = /^\/api\/ia\/trabalho\/([a-f0-9]+)(\/cancelar)?$/.exec(pathname);
    if (iaMatch) {
      const t = iaTrabalhos.get(iaMatch[1]);
      if (!t) return sendJson(res, 404, { error: 'Trabalho não encontrado' });
      if (iaMatch[2] && req.method === 'POST') {
        t.cancelado = true;
        const naFila = iaFila.indexOf(t);
        if (naFila >= 0) { iaFila.splice(naFila, 1); t.estado = 'cancelado'; fs.rm(t.audio, { force: true }, () => {}); }
        if (t.proc) t.proc.kill('SIGKILL');
      }
      return sendJson(res, 200, iaPublico(t));
    }

    if (pathname === '/api/exports' && req.method === 'GET') {
      return sendJson(res, 200, { exportsDir: EXPORTS_DIR, files: listExports() });
    }

    if (pathname.startsWith('/api/exports/') && req.method === 'DELETE') {
      const filename = path.basename(decodeURIComponent(pathname.slice('/api/exports/'.length)));
      const full = path.join(EXPORTS_DIR, filename);
      if (fs.existsSync(full)) fs.unlinkSync(full);
      return sendJson(res, 200, { ok: true, files: listExports() });
    }

    if (pathname === '/api/open-exports' && req.method === 'POST') {
      const body = await readJson(req).catch(() => ({}));
      const target = body.filename
        ? path.join(EXPORTS_DIR, path.basename(body.filename))
        : EXPORTS_DIR;
      const args = body.filename && fs.existsSync(target) ? ['-R', target] : [EXPORTS_DIR];
      const child = spawn('open', args, { detached: true, stdio: 'ignore' });
      child.unref();
      return sendJson(res, 200, { ok: true, opened: target });
    }

    // -------------------------------------------------------------------------
    // Native Hardware H.264 MP4 Streaming Render API
    // -------------------------------------------------------------------------
    if (pathname === '/api/render/start' && req.method === 'POST') {
      ensureEncoder();
      const body = await readJson(req);
      // H.264 requires even dimensions
      const width = Math.max(320, Math.min(4096, Math.round((Number(body.width) || 1920) / 2) * 2));
      const height = Math.max(240, Math.min(4096, Math.round((Number(body.height) || 1080) / 2) * 2));
      const fps = Math.max(15, Math.min(60, Math.round(Number(body.fps) || 60)));
      const bitrate = Math.max(4_000_000, Math.min(60_000_000, Math.round(Number(body.bitrate) || 24_000_000)));
      const filename = sanitizeFilename(body.filename);
      const outPath = path.join(EXPORTS_DIR, filename);
      const jobId = crypto.randomBytes(8).toString('hex');

      const proc = spawn(MP4_WRITER_BIN, [
        outPath, String(width), String(height), String(fps), String(bitrate)
      ], { stdio: ['pipe', 'pipe', 'pipe'] });

      let stdout = '';
      let stderr = '';
      proc.stdout.on('data', d => { stdout += d.toString(); });
      proc.stderr.on('data', d => { stderr += d.toString(); });

      const job = {
        jobId, proc, exitPromise: null, failedError: null,
        filename, outPath, width, height, fps, bitrate, frames: 0,
        headerBuf: Buffer.alloc(4)
      };

      const exitPromise = new Promise((resolve, reject) => {
        proc.on('close', code => {
          if (code === 0) resolve({ stdout, stderr });
          else {
            const err = new Error(stderr.trim() || `mp4writer falhou (código ${code})`);
            job.failedError = err;
            reject(err);
          }
        });
        proc.on('error', err => {
          job.failedError = err;
          reject(err);
        });
      });
      // Prevent unhandled rejection if encoder fails before /finish is called
      exitPromise.catch(() => {});
      job.exitPromise = exitPromise;

      activeJobs.set(jobId, job);

      return sendJson(res, 200, { jobId, filename, width, height, fps });
    }

    const frameMatch = /^\/api\/render\/([a-f0-9]+)\/frame$/.exec(pathname);
    if (frameMatch && req.method === 'POST') {
      const job = activeJobs.get(frameMatch[1]);
      if (!job) return sendJson(res, 404, { error: 'Job de renderização não encontrado' });
      if (job.failedError) return sendJson(res, 500, { error: job.failedError.message });
      const imgBuf = await readBodyBuffer(req, 16 * 1024 * 1024);
      if (!imgBuf.length) return sendJson(res, 400, { error: 'Frame vazio' });

      job.headerBuf.writeUInt32BE(imgBuf.length, 0);
      await writePipe(job.proc.stdin, Buffer.from(job.headerBuf));
      await writePipe(job.proc.stdin, imgBuf);
      job.frames += 1;

      return sendJson(res, 200, { ok: true, frames: job.frames });
    }

    const finishMatch = /^\/api\/render\/([a-f0-9]+)\/finish$/.exec(pathname);
    if (finishMatch && req.method === 'POST') {
      const jobId = finishMatch[1];
      const job = activeJobs.get(jobId);
      if (!job) return sendJson(res, 404, { error: 'Job não encontrado' });
      activeJobs.delete(jobId);

      const zero = Buffer.alloc(4);
      zero.writeUInt32BE(0, 0);
      job.proc.stdin.end(zero);

      await job.exitPromise;
      const stat = fs.statSync(job.outPath);
      return sendJson(res, 200, {
        ok: true,
        filename: job.filename,
        path: job.outPath,
        frames: job.frames,
        sizeBytes: stat.size,
        url: `/visual/exports/${encodeURIComponent(job.filename)}`
      });
    }

    const cancelMatch = /^\/api\/render\/([a-f0-9]+)\/cancel$/.exec(pathname);
    if (cancelMatch && req.method === 'POST') {
      const jobId = cancelMatch[1];
      const job = activeJobs.get(jobId);
      if (job) {
        activeJobs.delete(jobId);
        try { job.proc.kill('SIGKILL'); } catch {}
        try { if (fs.existsSync(job.outPath)) fs.unlinkSync(job.outPath); } catch {}
      }
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/favicon.ico') {
      res.writeHead(301, { Location: '/favicon.svg' });
      res.end();
      return;
    }

    // Serve exported MP4 files
    if (pathname.startsWith('/exports/')) {
      const filename = path.basename(decodeURIComponent(pathname.slice('/exports/'.length)));
      return serveStaticFile(req, res, path.join(EXPORTS_DIR, filename));
    }

    return sendJson(res, 404, { error: 'Rota visual não encontrada' });
  } catch (err) {
    console.error('[server error]', err);
    if (!res.headersSent) {
      sendJson(res, err.status || 500, { error: err.message || 'Erro interno no servidor' });
    }
  }
}

return {
  atender,
  atualizar: luz => vivo.atualizar(luz, reaper),
  telas: () => vivo.telas(),
  apagado: () => vivo.apagado(),
  gravar: () => vivo.gravar(),
  recarregar: () => vivo.recarregar(),
  parar() {
    vivo.parar();
    iaFila.length = 0;
    iaInstalacao?.kill();
    iaRodando?.proc?.kill();
    for (const job of activeJobs.values()) job.proc.kill();
    activeJobs.clear();
  }
};
}
