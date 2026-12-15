// Gera build/icon.icns a partir de build/icone.svg (roda com: npm run build:icone).
// Usa o próprio Electron pra desenhar o SVG com fundo transparente.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

app.dock?.hide();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, 'icone.svg'), 'utf8');
  const pasta = path.join(__dirname, 'icon.iconset');
  fs.rmSync(pasta, { recursive: true, force: true });
  fs.mkdirSync(pasta);
  const tamanhos = [16, 32, 64, 128, 256, 512, 1024];
  const win = new BrowserWindow({ show: false, width: 1024, height: 1024, transparent: true, frame: false, webPreferences: { offscreen: true } });
  const pngs = {};
  for (const t of tamanhos) {
    const html = `<html><body style="margin:0;background:transparent">${svg.replace('width="1024" height="1024"', `width="${t}" height="${t}"`)}</body></html>`;
    win.setContentSize(t, t);
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise(r => setTimeout(r, 150));
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: t, height: t });
    pngs[t] = img.resize({ width: t, height: t }).toPNG();
  }
  const nomes = { 16: ['16x16'], 32: ['16x16@2x', '32x32'], 64: ['32x32@2x'], 128: ['128x128'], 256: ['128x128@2x', '256x256'], 512: ['256x256@2x', '512x512'], 1024: ['512x512@2x'] };
  for (const [t, lista] of Object.entries(nomes)) for (const n of lista) fs.writeFileSync(path.join(pasta, `icon_${n}.png`), pngs[t]);
  execFileSync('iconutil', ['-c', 'icns', pasta, '-o', path.join(__dirname, 'icon.icns')]);
  fs.writeFileSync(path.join(__dirname, 'icon.png'), pngs[1024]);
  fs.rmSync(pasta, { recursive: true, force: true });
  console.log('build/icon.icns pronto');
  app.quit();
});
