// Gera public/brand/icone-app.png (180×180) pro "Adicionar à Tela de Início" do iPad.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.dock?.hide();
app.whenReady().then(async () => {
  const svg = fs.readFileSync(path.join(__dirname, 'icone-ios.svg'), 'utf8').replace('width="1024" height="1024"', 'width="180" height="180"');
  const win = new BrowserWindow({ show: false, width: 240, height: 240, frame: false, webPreferences: { offscreen: true } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<body style="margin:0;padding:30px;background:#111314">${svg}</body>`));
  await new Promise(r => setTimeout(r, 200));
  const img = await win.webContents.capturePage({ x: 30, y: 30, width: 180, height: 180 }) // longe dos cantos arredondados da janela;
  fs.writeFileSync(path.join(__dirname, '..', 'public', 'brand', 'icone-app.png'), img.resize({ width: 180, height: 180 }).toPNG());
  console.log('public/brand/icone-app.png pronto');
  app.quit();
});
