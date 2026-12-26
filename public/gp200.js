// Comandos MIDI da Valeton GP-200. Sem tela e sem MIDI: devolve bytes. Usado pelo servidor e pela interface.
// Tabela do manual da GP-200LT, firmware 1.8.0, p. 74–76. Na pedaleira só foram conferidos patch, banco e BPM.

// Banco (CC 0) de 01-A a 32-D e de 33-A a 64-D. O manual diz o contrário (1 e 0); conferido na GP-200 do Filipe em 2026-12-25.
export const BANCO = [0, 1];

export const MODULOS = ['PRE', 'DST', 'AMP', 'NR', 'CAB', 'EQ', 'MOD', 'DLY', 'RVB', 'WAH']; // CC 48 a 57
const CONTINUOS = { volume: 7, expressao: 11, knob1: 16, knob2: 18, knob3: 20 };
export const VALORES = Object.keys(CONTINUOS);

function inteiro(v, min, max, nome) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new RangeError(`${nome} vai de ${min} a ${max} (veio ${v})`);
  return Math.round(n);
}
const status = (tipo, canal) => tipo | (inteiro(canal, 1, 16, 'Canal') - 1);
const cc = (numero, valor, canal) => [status(0xb0, canal), numero, valor];
const chave = ligado => (ligado ? 127 : 0);

/** "01-A" → 0, "64-D" → 255. null se não for um patch da GP-200. Aceita "1a", "01 A". */
export function numeroDoPatch(nome) {
  const m = /^\s*(\d{1,2})\s*-?\s*([A-D])\s*$/i.exec(String(nome ?? ''));
  const grupo = m ? Number(m[1]) : 0;
  return grupo >= 1 && grupo <= 64 ? (grupo - 1) * 4 + 'ABCD'.indexOf(m[2].toUpperCase()) : null;
}

/** 0 → "01-A", 255 → "64-D". */
export function nomeDoPatch(numero) {
  const n = inteiro(numero, 0, 255, 'Patch');
  return `${String(Math.floor(n / 4) + 1).padStart(2, '0')}-${'ABCD'[n % 4]}`;
}

/** Todas as funções abaixo devolvem uma lista de mensagens, na ordem em que têm que sair. */
export function trocarPatch(nome, canal = 1) {
  const n = numeroDoPatch(nome);
  if (n === null) throw new RangeError(`"${nome}" não é um patch da GP-200 (01-A a 64-D)`);
  return [cc(0, BANCO[n >> 7], canal), [status(0xc0, canal), n & 127]];
}

export function modulo(nome, ligado, canal = 1) {
  const i = MODULOS.indexOf(String(nome).toUpperCase());
  if (i < 0) throw new RangeError(`"${nome}" não é um módulo da GP-200`);
  return [cc(48 + i, chave(ligado), canal)];
}

/** CTRL 1 a 4. */
export const ctrl = (n, ligado, canal = 1) => [cc(68 + inteiro(n, 1, 4, 'CTRL'), chave(ligado), canal)];

/** volume, expressao, knob1, knob2 ou knob3, de 0 a 100. */
export function valor(alvo, v, canal = 1) {
  if (!Object.hasOwn(CONTINUOS, alvo)) throw new RangeError(`"${alvo}" não é um controle da GP-200`);
  return [cc(CONTINUOS[alvo], inteiro(v, 0, 100, alvo), canal)];
}

export const expressaoB = (usarB, canal = 1) => [cc(13, chave(usarB), canal)];
export const afinador = (ligado, canal = 1) => [cc(58, chave(ligado), canal)];

export function bpm(v, canal = 1) {
  const n = inteiro(v, 40, 250, 'BPM');
  return [cc(73, n >> 7, canal), cc(74, n & 127, canal)];
}
