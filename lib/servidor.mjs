// O servidor local: guarda o show, roda o motor de luz, conversa com o Reaper e a
// interface DMX e serve a tela. Quem chama é o app (electron/main.mjs) ou o
// `npm start` (server.mjs), que abre no navegador.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gravarAcesso, lerAcesso, limparAcesso } from './acesso.mjs';
import { criarDados } from './dados.mjs';
import { criarDmx, listarPortas } from './dmx.mjs';
import { criarFonteShow } from './fonte-show.mjs';
import { criarPedaleira } from './pedaleira.mjs';
import { listarSaidas } from './saida-midi.mjs';
import { criarMotor } from './motor.mjs';
import { conferirMusicas, criarPacote, programada } from './pacote.mjs';
import { criarSincronia, regiaoDaMusica } from './repertorio.mjs';
import { criarVisual } from './visual.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2'
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readJson(req, maxBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', c => {
      total += c.length;
      if (total > maxBytes) { reject(Object.assign(new Error('Pedido grande demais'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(Object.assign(new Error('JSON inválido'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function escutar(server, porta) {
  return new Promise((resolve, reject) => {
    const erro = err => { server.off('listening', ok); reject(err); };
    const ok = () => { server.off('error', erro); resolve(server.address().port); };
    server.once('error', erro);
    server.once('listening', ok);
    // Escuta a rede local pro painel no iPad. Quem não é este Mac precisa do código (ver autorizado()).
    server.listen(porta, '0.0.0.0');
  });
}

// ---------- Quem pode mexer ----------
const LOCAIS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const ehLocal = req => LOCAIS.has(req.socket.remoteAddress || '');

/** Só aceita o app chamado por IP, localhost ou nome .local (barra o "DNS rebinding" de sites maliciosos). */
function hostValido(host) {
  const h = String(host || '').toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return h === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(':') || h.endsWith('.local');
}

function lerCookie(req, nome) {
  for (const parte of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = parte.trim().split('=');
    if (k === nome) return decodeURIComponent(v.join('='));
  }
  return null;
}

/** Endereços deste Mac na rede local (pro iPad). */
function enderecosNaRede(porta) {
  const ips = [];
  for (const lista of Object.values(os.networkInterfaces())) {
    for (const i of lista || []) if (i.family === 'IPv4' && !i.internal) ips.push(i.address);
  }
  const nome = os.hostname().replace(/\.local$/i, '');
  return [...ips.map(ip => `http://${ip}:${porta}`), ...(nome ? [`http://${nome}.local:${porta}`] : [])];
}

/**
 * Sobe tudo. Resolve com { porta, url, parar() }.
 * portaLivre: se a porta pedida estiver ocupada, usa outra qualquer (o app não liga pro número).
 */
export async function iniciarServidor({ porta = 4322, portaLivre = false, dataDir, nativeDir, publicDir }) {
  const dados = criarDados(dataDir);
  const reaper = criarFonteShow(nativeDir, dados.ajustes.reaper, lerAcesso(dataDir));
  const dmx = criarDmx(nativeDir);
  const pedaleira = criarPedaleira({ nativeDir, presets: () => dados.pedaleira });
  const motor = criarMotor({ dados, reaper, dmx, pedaleira });
  const visual = criarVisual({ dataDir, nativeDir, recursosDir: path.join(publicDir, '..', 'visual'), reaper, autorizado, musicas: () => dados.musicas, espera: () => dados.ajustes.telaoEspera });

  const repertorio = criarSincronia({ dados, reaper });
  const pacote = criarPacote({ dataDir, dados, visual });
  const semTocar = () => {
    if (reaper.estado.conectado && reaper.estado.tocando) throw Object.assign(new Error('O Reaper está tocando. Para a música antes de importar.'), { status: 409 });
  };

  /** Lê o Reaper e conta que músicas e partes programadas não acharam par no projeto aberto. */
  async function conferirComReaper() {
    if (!reaper.estado.conectado) return { conectado: false, faltas: [] };
    let recebido = null;
    try { await repertorio.forcar(); recebido = reaper.estado.setlist; } catch {} // só a interface web: confere as regiões
    const regioes = recebido?.regioes || motor.regioes() || [];
    return {
      conectado: true, comPartes: Boolean(recebido), regioes: regioes.length,
      programadas: dados.musicas.filter(programada).length,
      faltas: conferirMusicas(dados.musicas, regioes, regiaoDaMusica, Boolean(recebido))
    };
  }

  const ouvintes = new Map();
  const aoVivo = setInterval(() => {
    try { repertorio.conferir(); } catch (err) { console.error('[repertório]', err); }
    const vivo = motor.publico();
    visual.atualizar(vivo);
    if (!ouvintes.size) return;
    const msg = `data: ${JSON.stringify({ ...vivo, telaoAberto: visual.telas() > 0, telaoApagado: visual.apagado() })}\n\n`;
    for (const [res, req] of ouvintes) {
      if (!autorizado(req)) { res.end(); ouvintes.delete(res); }
      else if (res.writableLength < 1024 * 1024) res.write(msg);
    }
  }, 50);

  function serveStatic(res, pathname) {
    const rel = pathname === '/' ? '/index.html' : pathname;
    const full = path.join(publicDir, path.normalize(decodeURIComponent(rel)));
    if (!full.startsWith(publicDir + path.sep)) {
      res.writeHead(403);
      res.end('Acesso negado');
      return;
    }
    fs.stat(full, (err, st) => {
      if (err || !st.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Arquivo não encontrado');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream',
        'Content-Length': st.size,
        'Cache-Control': 'no-cache'
      });
      fs.createReadStream(full).pipe(res);
    });
  }

  // Tentativas de código erradas por endereço (contra quem tenta adivinhar)
  const tentativas = new Map();

  function autorizado(req) {
    if (ehLocal(req)) return true;
    const rede = dados.ajustes.rede;
    return Boolean(rede?.ativo) && lerCookie(req, 'mi_codigo') === rede.codigo;
  }

  function gravarCookie(res, codigo) {
    res.setHeader('Set-Cookie', `mi_codigo=${encodeURIComponent(codigo)}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict`);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const { pathname } = url;
      const local = ehLocal(req);

      // Proteções: nome de host estranho, outro site mandando comando, corpo que não é JSON
      if (!hostValido(req.headers.host)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Endereço não permitido');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        const origem = req.headers.origin;
        if (origem && origem !== 'null') {
          let hostOrigem = null;
          try { hostOrigem = new URL(origem).host; } catch {}
          if (hostOrigem !== req.headers.host) return sendJson(res, 403, { error: 'Origem não permitida' });
        }
        // O visual também recebe áudio, quadros JPEG e PCM binário.
        if (!pathname.startsWith('/visual/api/') && pathname !== '/api/show/importar' && !String(req.headers['content-type'] || '').includes('application/json')) {
          return sendJson(res, 415, { error: 'Mande JSON' });
        }
      }

      // De fora deste Mac: só com o painel pela rede ligado
      if (!local && !dados.ajustes.rede?.ativo) {
        res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end('<meta name="viewport" content="width=device-width"><body style="background:#111314;color:#e8e3d1;font:16px system-ui;padding:40px">O painel pela rede está desligado. No Mac: <b>Ajustes → Painel ao vivo</b>.</body>');
      }

      // Entrar com o código (painel no iPad)
      if (pathname === '/api/entrar' && req.method === 'POST') {
        const ip = req.socket.remoteAddress || '';
        const t = tentativas.get(ip) || { n: 0, desde: Date.now() };
        if (Date.now() - t.desde > 60_000) { t.n = 0; t.desde = Date.now(); }
        if (t.n >= 10) return sendJson(res, 429, { error: 'Muitas tentativas. Espera um minuto.' });
        const body = await readJson(req, 1024);
        const codigo = String(body.codigo || '').trim().toUpperCase();
        if (codigo && codigo === dados.ajustes.rede.codigo) {
          tentativas.delete(ip);
          gravarCookie(res, codigo);
          return sendJson(res, 200, { ok: true });
        }
        t.n++;
        tentativas.set(ip, t);
        await new Promise(r => setTimeout(r, 400));
        return sendJson(res, 401, { error: 'Código errado' });
      }

      // Painel: o QR code traz ?codigo=XXXXXX, que vira cookie (a próxima visita já entra direto)
      if (pathname === '/painel' && req.method === 'GET') {
        const codigo = String(url.searchParams.get('codigo') || '').toUpperCase();
        if (codigo && codigo === dados.ajustes.rede.codigo) {
          gravarCookie(res, codigo);
          res.writeHead(302, { Location: '/painel' });
          return res.end();
        }
        return serveStatic(res, '/painel.html');
      }

      if ((pathname.startsWith('/api/') || pathname.startsWith('/visual/api/') || pathname.startsWith('/visual/exports/')) && !autorizado(req)) {
        return sendJson(res, 401, { error: 'codigo' });
      }

      if (pathname === '/api/rede' && req.method === 'GET') {
        if (!local) return sendJson(res, 403, { error: 'Só no Mac' });
        const porta = server.address().port;
        return sendJson(res, 200, { ...dados.ajustes.rede, porta, enderecos: enderecosNaRede(porta) });
      }

      if (pathname === '/api/dados' && req.method === 'GET') {
        return sendJson(res, 200, dados.tudo());
      }

      if (pathname === '/api/reaper/estado' && req.method === 'GET') {
        return sendJson(res, 200, { ...reaper.estado, setlist: undefined, posicao: reaper.posicaoAgora(), porta: dados.ajustes.reaper.porta });
      }
      if (pathname === '/api/reaper/comando' && req.method === 'POST') {
        await reaper.comando(await readJson(req));
        return sendJson(res, 200, { ok: true });
      }
      // Usuário e senha da interface web do Reaper: entram por aqui e nunca voltam pra tela
      if (pathname === '/api/reaper/acesso') {
        if (!local) return sendJson(res, 403, { error: 'Só no Mac' });
        if (req.method === 'GET') return sendJson(res, 200, { tem: reaper.temAcesso() });
        if (req.method === 'POST') {
          const body = await readJson(req, 4096);
          const novo = body.esquecer ? null : limparAcesso(body);
          if (!novo && !body.esquecer) return sendJson(res, 400, { error: 'Digita o usuário (sem dois-pontos) e a senha.' });
          const respondeu = await reaper.trocarAcesso(novo);
          gravarAcesso(dataDir, novo);
          return sendJson(res, 200, { tem: Boolean(novo), respondeu });
        }
      }
      // Botões do show (play, parar, próxima…): só neste Mac, ninguém para o show pela rede
      if (pathname === '/api/reaper/show' && req.method === 'POST') {
        if (!local) return sendJson(res, 403, { error: 'Os controles do show são só no Mac.' });
        await reaper.comandoShow((await readJson(req, 1024)).cmd);
        return sendJson(res, 200, { ok: true });
      }
      if (pathname.startsWith('/visual/api/') || pathname.startsWith('/visual/exports/')) {
        if (!local && ['/visual/api/ia/instalar', '/visual/api/open-exports', '/visual/api/importar'].includes(pathname)) {
          return sendJson(res, 403, { error: 'Só no Mac' });
        }
        return visual.atender(req, res);
      }
      if (pathname === '/visual') {
        res.writeHead(302, { Location: `/visual/${url.search}` });
        return res.end();
      }
      if (pathname === '/visual/') return serveStatic(res, '/visual/index.html');

      // Levar o show pra outro computador (arquivo .mishow): só no Mac
      if (pathname.startsWith('/api/show/')) {
        if (!local) return sendJson(res, 403, { error: 'Só no Mac' });
        if (pathname === '/api/show/exportar' && req.method === 'GET') {
          const nome = pacote.nomeArquivo();
          res.writeHead(200, {
            'Content-Type': 'application/octet-stream',
            'Content-Disposition': `attachment; filename="show.mishow"; filename*=UTF-8''${encodeURIComponent(nome)}`,
            'Cache-Control': 'no-store'
          });
          // Se falhar no meio, a conexão cai e o download aparece como falho (não como um arquivo bom)
          return await pacote.exportar(res).catch(err => { console.error('[exportar]', err); res.destroy(); });
        }
        if (pathname === '/api/show/importar' && req.method === 'POST') {
          try {
            semTocar();
            return sendJson(res, 200, await pacote.receber(req));
          } catch (err) {
            // Termina de receber antes de responder, senão a tela vê queda de conexão em vez do motivo
            req.unpipe();
            if (!req.readableEnded && !req.destroyed) await new Promise(ok => { req.once('end', ok); req.once('close', ok); req.resume(); });
            throw err;
          }
        }
        if (pathname === '/api/show/aplicar' && req.method === 'POST') {
          const r = await pacote.aplicar((await readJson(req, 1024)).id, semTocar);
          motor.recarregar();
          repertorio.reconciliar();
          return sendJson(res, 200, { ...r, reaper: await conferirComReaper() });
        }
        if (pathname === '/api/show/descartar' && req.method === 'POST') {
          pacote.descartar();
          return sendJson(res, 200, { ok: true });
        }
        if (pathname === '/api/show/conferir' && req.method === 'POST') return sendJson(res, 200, await conferirComReaper());
      }

      const salvar = /^\/api\/(patch|cenas|musicas|ajustes|cores|pedaleira)$/.exec(pathname);
      if (salvar && req.method === 'PUT') {
        const body = await readJson(req);
        const valor = dados.salvar(salvar[1], body);
        motor.recarregar();
        // A versão respondida é a desta gravação: se o setlist repôs algo depois, a tela recarrega
        const versao = dados.versao;
        if (salvar[1] === 'musicas') repertorio.reconciliar();
        return sendJson(res, 200, { versao, valor });
      }

      if (pathname === '/api/copia' && req.method === 'POST') {
        return sendJson(res, 200, dados.copiaDeSeguranca());
      }

      if (pathname === '/api/sincronizar' && req.method === 'POST') {
        try {
          return sendJson(res, 200, await repertorio.forcar());
        } catch (err) {
          return sendJson(res, 503, { error: err.message });
        }
      }

      if (pathname === '/api/acao' && req.method === 'POST') {
        const body = await readJson(req, 64 * 1024);
        return sendJson(res, 200, { ok: true, ...motor.acao(body) });
      }

      if (pathname === '/api/pedaleira/acao' && req.method === 'POST') {
        return sendJson(res, 200, { ok: true, ...pedaleira.acao(await readJson(req, 1024)) });
      }
      if (pathname === '/api/pedaleira/saidas' && req.method === 'GET') {
        return sendJson(res, 200, { saidas: (await listarSaidas(nativeDir)).filter(s => !/\bIAC\b/i.test(s)) }); // as IAC são internas do Mac
      }

      if (pathname === '/api/ao-vivo' && req.method === 'GET') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          Connection: 'keep-alive'
        });
        res.write(`data: ${JSON.stringify(motor.publico())}\n\n`);
        ouvintes.set(res, req);
        req.on('close', () => ouvintes.delete(res));
        return;
      }

      if (pathname === '/api/portas' && req.method === 'GET') {
        return sendJson(res, 200, { portas: listarPortas() });
      }

      if (pathname === '/api/reaper/regioes' && req.method === 'GET') {
        return sendJson(res, 200, { regioes: motor.regioes() });
      }

      if (pathname === '/favicon.ico') {
        res.writeHead(301, { Location: '/favicon.svg' });
        return res.end();
      }

      if (req.method !== 'GET') return sendJson(res, 405, { error: 'Método não permitido' });
      serveStatic(res, pathname);
    } catch (err) {
      if (!err.status) console.error('[erro]', err);
      if (!res.headersSent) sendJson(res, err.status || 500, { error: err.message || 'Erro interno' });
    }
  });

  let parado = false;
  function parar() {
    if (parado) return Promise.resolve();
    parado = true;
    clearInterval(aoVivo);
    for (const res of ouvintes.keys()) res.end();
    motor.parar();
    reaper.parar();
    visual.parar();
    // O helper DMX apaga a luz antes de soltar a porta: dá um respiro pra isso
    return Promise.all([dmx.parar(), pedaleira.parar()]).then(() => new Promise(r => server.close(() => r())));
  }

  let portaUsada;
  try {
    portaUsada = await escutar(server, porta);
  } catch (err) {
    if (err.code === 'EADDRINUSE' && portaLivre) portaUsada = await escutar(server, 0);
    else {
      await parar();
      throw err;
    }
  }

  return { porta: portaUsada, url: `http://127.0.0.1:${portaUsada}`, dataDir, parar };
}
