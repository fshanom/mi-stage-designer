// Saída DMX pela Open DMX: cuida do helper nativo (native/dmxout), acha a
// interface e reconecta sozinho se o cabo sair e voltar.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';

const IGNORAR = /^cu\.(Bluetooth|debug-console|wlan-debug)/i;

/** Portas seriais do Mac. A Open DMX (FTDI) aparece como cu.usbserial-XXXX. */
export function listarPortas() {
  try {
    return fs.readdirSync('/dev')
      .filter(f => f.startsWith('cu.') && !IGNORAR.test(f))
      .sort((a, b) => Number(b.startsWith('cu.usbserial')) - Number(a.startsWith('cu.usbserial')) || a.localeCompare(b))
      .map(f => `/dev/${f}`);
  } catch {
    return [];
  }
}

export function criarDmx(nativeDir) {
  const BIN = path.join(nativeDir, 'dmxout');
  const SRC = path.join(nativeDir, 'dmxout.c');

  const estado = { estado: 'desligado', porta: null, erro: null };
  let config = { porta: 'auto', quebraBaud: false };
  let proc = null;
  let pronto = false;
  let parando = false;

  function compilar() {
    // No app empacotado só vem o binário pronto (sem o .c): usa ele
    if (fs.existsSync(BIN) && (!fs.existsSync(SRC) || fs.statSync(BIN).mtimeMs >= fs.statSync(SRC).mtimeMs)) return true;
    if (!fs.existsSync(SRC)) {
      estado.estado = 'erro';
      estado.erro = 'A saída DMX (native/dmxout) não veio junto com o app.';
      return false;
    }
    try {
      console.log('  Compilando a saída DMX (native/dmxout.c)…');
      execFileSync('clang', ['-O2', SRC, '-o', BIN, '-lpthread'], { stdio: 'inherit' });
      return true;
    } catch {
      estado.estado = 'erro';
      estado.erro = 'Não deu pra compilar a saída DMX. Instala as Command Line Tools: xcode-select --install';
      return false;
    }
  }

  function escolherPorta() {
    if (config.porta === 'nenhuma') return null;
    const portas = listarPortas();
    if (config.porta === 'auto') return portas.find(p => p.includes('usbserial')) || null;
    return portas.includes(config.porta) ? config.porta : null;
  }

  function conectar() {
    if (proc || parando) return;
    if (config.porta === 'nenhuma') {
      Object.assign(estado, { estado: 'desligado', porta: null, erro: null });
      return;
    }
    const porta = escolherPorta();
    if (!porta) {
      Object.assign(estado, {
        estado: 'procurando',
        porta: null,
        erro: config.porta === 'auto' ? 'Nenhuma interface USB-DMX ligada.' : `${config.porta} não está ligada.`
      });
      return;
    }
    if (!compilar()) return;
    Object.assign(estado, { estado: 'conectando', porta, erro: null });
    pronto = false;
    const args = [porta];
    if (config.quebraBaud) args.push('--quebra-baud');
    const p = spawn(BIN, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    proc = p;
    let erroTxt = '';
    p.stdout.on('data', d => {
      if (proc === p && String(d).includes('pronto')) {
        pronto = true;
        Object.assign(estado, { estado: 'enviando', erro: null });
      }
    });
    p.stderr.on('data', d => { erroTxt = (erroTxt + d).slice(-500); });
    p.stdin.on('error', () => {});
    p.on('error', err => { erroTxt = err.message; });
    p.on('close', code => {
      if (proc !== p) return;
      proc = null;
      pronto = false;
      if (parando) return;
      Object.assign(estado, {
        estado: 'erro',
        erro: erroTxt.trim().split('\n').pop() || `A saída DMX parou (código ${code}).`
      });
    });
  }

  /** Fecha o helper. Resolve quando ele terminou de apagar a luz e saiu. */
  function desconectar() {
    if (!proc) return Promise.resolve();
    const p = proc;
    proc = null;
    pronto = false;
    return new Promise(resolve => {
      const forca = setTimeout(() => { try { p.kill('SIGKILL'); } catch {} resolve(); }, 1500);
      p.once('close', () => { clearTimeout(forca); resolve(); });
      p.stdin.end(); // o helper apaga tudo e sai sozinho
    });
  }

  // Tenta (re)conectar de tempos em tempos: interface plugada depois, cabo que saiu…
  const vigia = setInterval(conectar, 2000);
  vigia.unref();

  return {
    estado,
    configurar(novo) {
      const mudou = novo.porta !== config.porta || Boolean(novo.quebraBaud) !== config.quebraBaud;
      config = { porta: novo.porta || 'auto', quebraBaud: Boolean(novo.quebraBaud) };
      if (mudou) {
        Object.assign(estado, { estado: 'desligado', porta: null, erro: null });
        desconectar().then(conectar); // espera soltar a porta antes de abrir de novo
      } else {
        conectar();
      }
    },
    /** Um quadro de 512 canais. Se a interface estiver atrasada, pula o quadro (vale sempre o mais novo). */
    enviar(dmx) {
      if (!proc || !pronto || proc.stdin.writableLength > 2048) return;
      proc.stdin.write(Buffer.from(dmx)); // cópia: o motor reaproveita o array no próximo quadro
    },
    parar() {
      parando = true;
      clearInterval(vigia);
      return desconectar();
    }
  };
}
