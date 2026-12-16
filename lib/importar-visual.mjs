import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

/** Importação aditiva: nunca substitui presets, letras, áudios ou vídeos existentes. */
export async function importarVisual(origem, destino) {
  const raiz = path.resolve(String(origem).replace(/^~(?=\/)/, os.homedir()));
  const fonte = path.join(raiz, 'data');
  const presets = JSON.parse(await fs.readFile(path.join(fonte, 'presets.json'), 'utf8'));
  if (!Array.isArray(presets)) throw new Error('Esta pasta não contém um projeto MI Visual Studio válido.');
  let atuais = [];
  try { atuais = JSON.parse(await fs.readFile(path.join(destino, 'presets.json'), 'utf8')); }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  const ids = new Set(atuais.map(p => p.id));
  const novos = presets.filter(p => !ids.has(p.id));
  await fs.mkdir(destino, { recursive: true });
  await fs.writeFile(path.join(destino, 'presets.json.tmp'), JSON.stringify([...atuais, ...novos], null, 2));
  await fs.rename(path.join(destino, 'presets.json.tmp'), path.join(destino, 'presets.json'));
  for (const [de, para] of [
    [path.join(fonte, 'letras'), 'letras'], [path.join(fonte, 'audio'), 'audio'],
    [path.join(raiz, 'exports'), 'exports'], [path.join(raiz, 'ia', 'modelos'), 'ia/modelos']
  ]) {
    try { await fs.cp(de, path.join(destino, para), { recursive: true, force: false, errorOnExist: false }); }
    catch (err) { if (err.code !== 'ENOENT') throw err; }
  }
  return { presetsNovos: novos.length, pasta: destino };
}
