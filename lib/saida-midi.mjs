// Saída MIDI: cuida do helper nativo (native/midiout) e reconecta sozinho se a porta sair e voltar.
// Serve para o dongle USB e para o Bluetooth: no Mac os dois são portas MIDI, só muda o nome.
// Uma saída por porta. "Mandado" quer dizer entregue ao Mac: a pedaleira não confirma.
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { execFile, spawn, execFileSync } from 'node:child_process';

/** Compila o helper se o .c for mais novo. No app pronto só vem o binário, e ele é usado direto. */
export function compilarMidi(nativeDir, nome) {
  const bin = path.join(nativeDir, nome);
  const src = `${bin}.c`;
  if (fs.existsSync(bin) && (!fs.existsSync(src) || fs.statSync(bin).mtimeMs >= fs.statSync(src).mtimeMs)) return bin;
  if (!fs.existsSync(src)) throw new Error(`A saída MIDI (native/${nome}) não veio junto com o app.`);
  try {
    execFileSync('clang', ['-O2', src, '-o', bin, '-framework', 'CoreMIDI', '-framework', 'CoreFoundation'], { stdio: 'inherit' });
  } catch {
    throw new Error('Não deu pra compilar a saída MIDI. Instala as Command Line Tools: xcode-select --install');
  }
  return bin;
}

/** Sem travar: pode ser pedido no meio do show, e a luz roda no mesmo processo. */
export async function listarSaidas(nativeDir) {
  const { stdout } = await promisify(execFile)(compilarMidi(nativeDir, 'midiout'), ['--listar'], { encoding: 'utf8', timeout: 5000 });
  return stdout.split('\n').filter(l => l.startsWith('saida\t')).map(l => l.slice(6));
}

export function criarSaidaMidi(nativeDir, nome, { aoMudar = () => {}, religarEm = 2000 } = {}) {
  const estado = { porta: nome || null, ligada: false, erro: null, perdidas: 0 };
  let proc = null;
  let parando = false;

  function mudar(ligada, erro) {
    const mudou = estado.ligada !== ligada || estado.erro !== erro;
    Object.assign(estado, { ligada, erro });
    if (mudou) aoMudar({ ...estado });
  }

  function conectar() {
    if (proc || parando || !nome) return;
    let bin;
    try { bin = compilarMidi(nativeDir, 'midiout'); } catch (e) { return mudar(false, e.message); }
    const p = spawn(bin, [nome], { stdio: ['pipe', 'pipe', 'pipe'] });
    proc = p;
    let resto = '';
    let erroTxt = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => {
      if (proc !== p) return;
      const linhas = (resto + d).split('\n');
      resto = linhas.pop();
      for (const l of linhas) {
        const tipo = l.split('\t')[0];
        if (tipo === 'destino') mudar(true, null);
        else if (tipo === 'sumiu') mudar(false, `A saída MIDI "${nome}" não apareceu.`);
        else if (tipo === 'perdeu') estado.perdidas++;
      }
    });
    p.stderr.on('data', d => { erroTxt = (erroTxt + d).slice(-500); });
    p.stdin.on('error', () => {});
    p.on('error', err => { erroTxt = err.message; });
    p.on('close', () => {
      if (proc !== p) return;
      proc = null;
      mudar(false, erroTxt.trim().split('\n').pop() || 'A saída MIDI parou.');
    });
  }

  const vigia = setInterval(conectar, religarEm); // helper que caiu volta sozinho
  vigia.unref();
  conectar();

  return {
    get estado() { return { ...estado }; },
    /** Manda uma lista de mensagens daqui a `atraso` ms. false = a porta não está lá, nada foi mandado. */
    enviar(mensagens, atraso = 0) {
      if (!proc || !estado.ligada) return false;
      const us = Math.max(0, Math.round(atraso * 1000));
      proc.stdin.write(mensagens.map(m => `${us}\t${m.map(b => b.toString(16).padStart(2, '0')).join(' ')}\n`).join(''));
      return true;
    },
    /** Cancela o que foi agendado e ainda não saiu. */
    limpar() { if (proc) proc.stdin.write('limpar\n'); },
    parar() {
      parando = true;
      clearInterval(vigia);
      const p = proc;
      proc = null;
      estado.ligada = false;
      if (!p) return Promise.resolve();
      return new Promise(resolve => { p.once('close', resolve); p.stdin.end(); });
    }
  };
}
