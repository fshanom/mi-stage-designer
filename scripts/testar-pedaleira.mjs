// Testa a GP-200 pelo Terminal, sem o show. Só manda o que você pedir.
//
// Uso: npm run testar-pedaleira                 lista as saídas MIDI
//      npm run testar-pedaleira -- "SINCO"      usa essa saída (canal 1)
//      npm run testar-pedaleira -- "SINCO" 2    canal 2
//      npm run testar-pedaleira -- --simular    pedaleira falsa: mostra o que ela receberia
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { criarSaidaMidi, listarSaidas, compilarMidi } from '../lib/saida-midi.mjs';
import * as gp from '../public/gp200.js';

const NATIVE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'native');
const AJUDA = `
  p 01-A           troca de patch
  c 1 on|off       CTRL 1 a 4
  m DLY on|off     liga/desliga módulo (${gp.MODULOS.join(' ')})
  v 80             volume do patch (0 a 100)
  k 1 50           knob rápido 1 a 3 (0 a 100)
  e 50             expressão (0 a 100)
  bpm 120          andamento (40 a 250)
  afinador on|off
  banco 0|1        manda CC 0 com esse valor e PC 0: anote que patch apareceu
  carga 01-A DLY 50   troca de patch e, 50 ms depois, desliga o módulo: ele ficou desligado?
  andar 01-A 16 500   passa 16 patches seguidos, um a cada 500 ms: algum foi pulado?
  ajuda, sair
`;
let [porta, canalTxt] = process.argv.slice(2);
const canal = Number(canalTxt || 1);
if (!Number.isInteger(canal) || canal < 1 || canal > 16) { console.log('O canal vai de 1 a 16.'); process.exit(1); }

if (!porta) {
  const s = await listarSaidas(NATIVE);
  console.log(s.length ? `Saídas MIDI deste Mac:\n${s.map(x => `  ${x}`).join('\n')}` : 'Nenhuma saída MIDI neste Mac.');
  console.log('\nEscolhe uma:  npm run testar-pedaleira -- "nome da saída"');
  process.exit(0);
}
if (/\bIAC\b/i.test(porta)) { console.log('Essa saída é interna do Mac (é por ela que o Reaper fala com o Stage Designer), não a pedaleira.'); process.exit(1); }

let falsa = null;
if (porta === '--simular') {
  porta = 'GP-200 simulada';
  falsa = spawn(compilarMidi(NATIVE, 'pedaleira-falsa'), [porta], { stdio: ['pipe', 'pipe', 'inherit'] });
  falsa.stdout.on('data', d => { for (const l of String(d).trim().split('\n')) if (l.startsWith('m\t')) console.log(`      chegou: ${l.split('\t')[2]}`); });
}

const saida = criarSaidaMidi(NATIVE, porta, { aoMudar: e => console.log(e.ligada ? `✓ "${e.porta}" ligada` : `✗ ${e.erro}`) });
const liga = t => {
  if (/^(on|1|liga)$/i.test(t || '')) return true;
  if (/^(off|0|desliga)$/i.test(t || '')) return false;
  throw new RangeError('Diz on ou off.');
};
const inteiro = (t, min, max, nome) => {
  const n = Number(t);
  if (!Number.isInteger(n) || n < min || n > max) throw new RangeError(`${nome}: de ${min} a ${max}.`);
  return n;
};
function mandar(msgs, atraso = 0) {
  if (!saida.enviar(msgs, atraso)) throw new Error('Não mandado: a saída não está ligada.');
}

const COMANDOS = {
  p: ([x]) => mandar(gp.trocarPatch(x, canal)),
  c: ([n, x]) => mandar(gp.ctrl(n, liga(x), canal)),
  m: ([n, x]) => mandar(gp.modulo(n, liga(x), canal)),
  v: ([x]) => mandar(gp.valor('volume', x, canal)),
  k: ([n, x]) => mandar(gp.valor(`knob${n}`, x, canal)),
  e: ([x]) => mandar(gp.valor('expressao', x, canal)),
  bpm: ([x]) => mandar(gp.bpm(x, canal)),
  afinador: ([x]) => mandar(gp.afinador(liga(x), canal)),
  banco: ([x]) => mandar([[0xb0 | (canal - 1), 0, inteiro(x, 0, 1, 'Banco')], [0xc0 | (canal - 1), 0]]),
  carga: ([patch, mod, ms]) => {
    const depois = inteiro(ms, 0, 5000, 'Espera em ms');
    const troca = gp.trocarPatch(patch, canal), desliga = gp.modulo(mod, false, canal);
    mandar(troca); mandar(desliga, depois);
  },
  andar: async ([de, quantos, ms]) => {
    const ini = gp.numeroDoPatch(de);
    if (ini === null) throw new RangeError('Começa em que patch? Ex.: andar 01-A 16 500');
    const n = inteiro(quantos, 1, 256 - ini, 'Quantos'), passo = inteiro(ms, 20, 5000, 'Intervalo em ms');
    for (let i = 0; i < n; i++) {
      mandar(gp.trocarPatch(gp.nomeDoPatch(ini + i), canal));
      await new Promise(r => setTimeout(r, passo));
    }
    console.log(`  Mandei ${n}. A pedaleira tem que estar em ${gp.nomeDoPatch(ini + n - 1)}.`);
  },
  ajuda: () => console.log(AJUDA)
};

console.log(AJUDA);
const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'pedaleira> ' });
rl.prompt();
for await (const l of rl) {
  const [cmd, ...args] = l.trim().split(/\s+/);
  if (cmd === 'sair') break;
  if (cmd) {
    try {
      if (!Object.hasOwn(COMANDOS, cmd)) throw new Error('Não conheço esse comando. Escreve ajuda.');
      await COMANDOS[cmd](args);
      if (cmd !== 'ajuda') console.log('  mandado');
    } catch (e) { console.log(`  ${e.message}`); }
  }
  rl.prompt();
}
await saida.parar();
falsa?.stdin.end();
process.exit(0);
