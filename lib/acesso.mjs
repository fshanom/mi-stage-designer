// Usuário e senha da interface web do Reaper. Ficam num arquivo à parte, só deste Mac e só pra este
// usuário: não entram nos ajustes (que vão pra tela e pro iPad), nem no show exportado, nem no git.
import fs from 'node:fs';
import path from 'node:path';

const arquivo = dir => path.join(dir, 'acesso-reaper.json');

/** { usuario, senha } válido, ou null. O Reaper separa os dois por ":", então o usuário não pode ter. */
export function limparAcesso(a) {
  const usuario = String(a?.usuario ?? '').trim().slice(0, 100);
  const senha = String(a?.senha ?? '').slice(0, 200);
  return usuario && !usuario.includes(':') ? { usuario, senha } : null;
}

export function lerAcesso(dir) {
  try { return limparAcesso(JSON.parse(fs.readFileSync(arquivo(dir), 'utf8'))); } catch { return null; }
}

export function gravarAcesso(dir, acesso) {
  if (!acesso) { fs.rmSync(arquivo(dir), { force: true }); return; }
  const tmp = `${arquivo(dir)}.tmp`;
  fs.rmSync(tmp, { force: true });
  fs.writeFileSync(tmp, JSON.stringify(acesso), { mode: 0o600 });
  fs.renameSync(tmp, arquivo(dir));
}
