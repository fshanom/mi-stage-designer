// Modo navegador (npm start): sobe o servidor e você abre http://127.0.0.1:4322 no Chrome.
// O jeito normal de usar é o app (npm run app, ou o MI Stage Designer.app).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { iniciarServidor } from './lib/servidor.mjs';

const raiz = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4322);

let srv;
try {
  srv = await iniciarServidor({
    porta: PORT,
    dataDir: process.env.MI_DATA_DIR || path.join(raiz, 'data'), // MI_DATA_DIR: testar com outra pasta de show
    nativeDir: path.join(raiz, 'native'),
    publicDir: path.join(raiz, 'public')
  });
} catch (err) {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  A porta ${PORT} já está em uso. O MI Stage Designer já está aberto (no app ou em outra janela)?\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
}

console.log(`\n  MI STAGE DESIGNER rodando em ${srv.url}`);
console.log(`  Show guardado em: ${srv.dataDir}\n`);

let saindo = false;
function encerrar() {
  if (saindo) return;
  saindo = true;
  srv.parar().finally(() => process.exit(0)); // apaga a luz antes de sair
}
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
process.on('SIGHUP', encerrar); // fechou a janela do Terminal
