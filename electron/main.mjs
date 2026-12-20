// MI Stage Designer como app de Mac (Electron).
// O servidor e o motor de luz rodam aqui dentro (o mesmo código do `npm start`);
// a janela é a mesma tela, num Chromium próprio (o Web MIDI continua funcionando).
import { app, BrowserWindow, Menu, dialog, powerSaveBlocker, screen, session, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { iniciarServidor } from '../lib/servidor.mjs';

const NOME = 'MI Stage Designer';
app.setName(NOME);
// Desenvolvimento com show isolado também isola cache e trava de instância.
if (!app.isPackaged && process.env.MI_DATA_DIR) {
  const perfil = path.join(path.resolve(process.env.MI_DATA_DIR), 'electron');
  fs.mkdirSync(perfil, { recursive: true });
  app.setPath('userData', perfil);
}

// Uma cópia só: duas não podem mandar luz pela mesma interface
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let janela = null;
let srv = null;
let saindo = false;
let confirmado = false;

// ---------- Onde ficam as coisas ----------
const raiz = app.getAppPath();
function pastas() {
  if (!app.isPackaged) {
    // Rodando do projeto (npm run app): usa o data/ e o native/ do projeto
    return { dataDir: process.env.MI_DATA_DIR || path.join(raiz, 'data'), nativeDir: path.join(raiz, 'native') };
  }
  // App instalado: o show fica em ~/Library/Application Support/MI Stage Designer/show.
  // Na primeira vez, começa com o show que veio junto com o app.
  const dataDir = path.join(app.getPath('userData'), 'show');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
    // O app se chamava "MI Light Designer": traz o show de lá (a pasta antiga fica como cópia de segurança)
    const antigo = path.join(app.getPath('appData'), 'MI Light Designer', 'show');
    const inicial = fs.existsSync(antigo) ? antigo : path.join(process.resourcesPath, 'data-inicial');
    if (fs.existsSync(inicial)) {
      for (const f of fs.readdirSync(inicial).filter(x => x.endsWith('.json'))) {
        fs.copyFileSync(path.join(inicial, f), path.join(dataDir, f));
      }
    }
  }
  return { dataDir, nativeDir: path.join(process.resourcesPath, 'native') };
}

// ---------- Janela ----------
function abrirJanela() {
  janela = new BrowserWindow({
    title: NOME,
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#111314',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false // MIDI e tela seguem rodando com a janela atrás de outras
    }
  });
  janela.once('ready-to-show', () => janela.show());
  janela.loadURL(srv.url);

  // Links do próprio app (o painel ao vivo) abrem numa janela do app; os de fora, no navegador padrão
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (new URL(url).origin === srv.url) {
      if (new URL(url).pathname.startsWith('/visual/')) abrirTelao();
      else abrirPainel(url);
      return { action: 'deny' };
    }
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  janela.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(srv.url)) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });
  // Se a tela travar ou cair, recarrega (a luz não para: o motor roda aqui no processo principal)
  janela.webContents.on('render-process-gone', () => {
    if (!saindo && janela && !janela.isDestroyed()) janela.loadURL(srv.url);
  });

  // Fechar a janela = fechar o app (com confirmação, porque a luz apaga)
  janela.on('close', e => {
    if (confirmado) return;
    e.preventDefault();
    app.quit();
  });
  janela.on('closed', () => { janela = null; });
}

let painel = null;
let telao = null;
let bloqueioTelao = null;
function abrirTelao(displayID) {
  const principal = screen.getPrimaryDisplay();
  const destino = screen.getAllDisplays().find(d => d.id === displayID)
    || screen.getAllDisplays().find(d => d.id !== principal.id) || principal;
  if (telao && !telao.isDestroyed()) {
    if (displayID !== undefined) { telao.setFullScreen(false); telao.setBounds(destino.bounds); telao.setFullScreen(true); }
    telao.focus();
    return;
  }
  telao = new BrowserWindow({
    title: 'MI Stage Designer · Telão',
    ...destino.bounds, backgroundColor: '#000000', show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  telao.setMenuBarVisibility(false);
  telao.loadURL(`${srv.url}/visual/?saida=1`);
  telao.once('ready-to-show', () => {
    telao.show();
    if (destino.id !== principal.id) telao.setFullScreen(true);
  });
  telao.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  telao.webContents.on('will-navigate', e => e.preventDefault());
  telao.webContents.on('render-process-gone', () => {
    if (!saindo && telao && !telao.isDestroyed()) telao.loadURL(`${srv.url}/visual/?saida=1`);
  });
  bloqueioTelao = powerSaveBlocker.start('prevent-display-sleep');
  telao.on('closed', () => {
    telao = null;
    if (bloqueioTelao !== null) powerSaveBlocker.stop(bloqueioTelao);
    bloqueioTelao = null;
  });
}
/** Painel ao vivo numa janela própria (a mesma página que abre no iPad). */
function abrirPainel(url = `${srv.url}/painel`) {
  if (painel && !painel.isDestroyed()) {
    painel.focus();
    return;
  }
  painel = new BrowserWindow({
    title: 'MI Painel ao vivo',
    width: 1180,
    height: 820,
    minWidth: 360,
    minHeight: 480,
    backgroundColor: '#111314',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  painel.loadURL(url);
  painel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  painel.on('closed', () => { painel = null; });
}

function confirmarSaida() {
  if (confirmado) return true;
  const r = dialog.showMessageBoxSync(janela || undefined, {
    type: 'question',
    buttons: ['Cancelar', 'Fechar e apagar a luz'],
    defaultId: 0,
    cancelId: 0,
    message: `Fechar o ${NOME}?`,
    detail: 'A luz apaga e a projeção encerra quando o app fecha.'
  });
  confirmado = r === 1;
  return confirmado;
}

// ---------- Menu ----------
function montarMenu() {
  const template = [
    {
      label: NOME,
      submenu: [
        { role: 'about', label: `Sobre o ${NOME}` },
        { type: 'separator' },
        { role: 'hide', label: `Ocultar ${NOME}` },
        { role: 'hideOthers', label: 'Ocultar outros' },
        { role: 'unhide', label: 'Mostrar tudo' },
        { type: 'separator' },
        { role: 'quit', label: `Fechar ${NOME}` }
      ]
    },
    {
      label: 'Editar',
      submenu: [
        { role: 'undo', label: 'Desfazer' },
        { role: 'redo', label: 'Refazer' },
        { type: 'separator' },
        { role: 'cut', label: 'Recortar' },
        { role: 'copy', label: 'Copiar' },
        { role: 'paste', label: 'Colar' },
        { role: 'selectAll', label: 'Selecionar tudo' }
      ]
    },
    {
      label: 'Show',
      submenu: [
        // A tecla fica com a tela (registerAccelerator: false): o menu só mostra o atalho e chama o mesmo salvar
        { label: 'Salvar o show', accelerator: 'CmdOrCtrl+S', registerAccelerator: false, click: () => janela?.webContents.executeJavaScript('window.salvarShow?.()') },
        { type: 'separator' },
        { label: 'Abrir telão', accelerator: 'CmdOrCtrl+Shift+P', click: () => abrirTelao() },
        { label: 'Tela do telão', submenu: screen.getAllDisplays().map((d, i) => ({
          label: `${i + 1} · ${d.label || 'Tela'} (${d.size.width} × ${d.size.height})`,
          click: () => abrirTelao(d.id)
        })) },
        { label: 'Fechar telão', click: () => telao?.close() },
        { label: 'Abrir o painel ao vivo', accelerator: 'CmdOrCtrl+P', click: () => abrirPainel() },
        { type: 'separator' },
        {
          label: 'Mostrar a pasta do show no Finder',
          click: () => shell.openPath(srv.dataDir)
        }
      ]
    },
    {
      label: 'Visualizar',
      submenu: [
        { role: 'reload', label: 'Recarregar a tela' },
        { role: 'togglefullscreen', label: 'Tela cheia' },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Tamanho real' },
        { role: 'zoomIn', label: 'Aumentar' },
        { role: 'zoomOut', label: 'Diminuir' },
        ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'toggleDevTools', label: 'Ferramentas de desenvolvedor' }])
      ]
    },
    {
      label: 'Janela',
      submenu: [
        { role: 'minimize', label: 'Minimizar' },
        { role: 'zoom', label: 'Zoom' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- Ciclo de vida ----------
app.on('second-instance', () => {
  if (!janela) return;
  if (janela.isMinimized()) janela.restore();
  janela.focus();
});

app.on('before-quit', e => {
  if (saindo) return;
  e.preventDefault();
  if (!confirmarSaida()) return;
  saindo = true;
  // Apaga a luz e solta a interface antes de sair de verdade
  Promise.resolve(srv?.parar()).finally(() => app.exit(0));
});

app.whenReady().then(async () => {
  app.setAboutPanelOptions({
    applicationName: NOME,
    applicationVersion: app.getVersion(),
    copyright: 'Memórias Idôneas'
  });

  const origemDoApp = url => { try { return new URL(url).origin === srv?.url; } catch { return false; } };
  session.defaultSession.setPermissionRequestHandler((wc, permissao, ok, detalhes) => {
    ok(origemDoApp(wc.getURL()) && (permissao === 'midi' || (permissao === 'media' && detalhes.mediaTypes?.every(t => t === 'audio'))));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permissao, origem, detalhes) =>
    origemDoApp(origem || wc?.getURL()) && (permissao === 'midi' || (permissao === 'media' && detalhes.mediaType === 'audio')));

  // O Mac não suspende o app (nem dorme) enquanto ele estiver aberto
  powerSaveBlocker.start('prevent-app-suspension');

  try {
    srv = await iniciarServidor({
      ...pastas(),
      publicDir: path.join(raiz, 'public'),
      porta: Number(process.env.MI_PORT) || 4322,
      portaLivre: true // se o modo navegador estiver aberto, usa outra porta
    });
  } catch (err) {
    dialog.showErrorBox(`${NOME} não abriu`, String(err?.message || err));
    saindo = true;
    app.exit(1);
    return;
  }

  montarMenu();
  screen.on('display-added', montarMenu);
  screen.on('display-removed', montarMenu);
  abrirJanela();

  app.on('activate', () => {
    if (!janela) abrirJanela();
  });
});
