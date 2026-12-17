# Plano: MI Stage Designer no Windows

Plano pra fazer o MI Stage Designer rodar num PC com Windows 10/11, com luz (Enttec Open DMX),
show vindo do MI Playback (MIDI), telão e exportação de vídeo. Escrito em 2026-12-17, a partir do
código da `main` (commit `f975ac7`). Antes de começar, confira se algo mudou nos arquivos citados.

O MI Playback Manager **já roda no Windows** (`../mi-playback-manager/INSTALAR-WINDOWS.md`,
`instalar-windows.ps1`): o trabalho é só deste repositório.

---

## 1. O que já funciona e o que não funciona

**Já é multiplataforma (não precisa mexer):**

- Electron + servidor Node (`lib/servidor.mjs`, `lib/motor.mjs`, `lib/dados.mjs`): usam `path.join`
  e `fs`, sem caminho fixo de Mac.
- A interface (`public/`), a linha do tempo, o telão e o painel ao vivo pela rede.
- A ligação com o Reaper (`lib/reaper.mjs`): é HTTP na interface web do Reaper (`127.0.0.1`), igual
  no Windows.
- Exportar/importar o show (`lib/pacote.mjs`): tar + gzip feitos em Node puro.
- Pasta do show: `app.getPath('userData')/show` (no Windows vira `%APPDATA%\MI Stage Designer\show`).

**Só funciona no Mac hoje:**

| Parte | Onde | Por que é só Mac |
|---|---|---|
| Saída DMX | `native/dmxout.c`, `lib/dmx.mjs` | `termios`/`ioctl`/IOKit; procura portas em `/dev/cu.usbserial-*`; compila com `clang` |
| Entrada MIDI do MI Show | `native/midiin.c`, `lib/midi-show.mjs` | CoreMIDI; o nome padrão é `Driver IAC MI Show` (IAC só existe no Mac) |
| Exportar vídeo do telão (MP4) | `native/mp4writer.m`, `lib/visual.mjs` (`/api/render/*`) | AVFoundation (Objective-C) |
| Abrir a pasta dos vídeos | `lib/visual.mjs` (`/api/open-exports`) | chama o comando `open` do Mac |
| Alinhar letra com IA | `visual/ia/instalar.sh`, `lib/visual.mjs` (`IA_PY`) | script `zsh`; Python em `.venv/bin/python` (no Windows é `.venv\Scripts\python.exe`) |
| Gerar o app | `package.json` (`build:*`, `build:app`, `instalar`, `build.mac`) | só alvo `--mac`; `codesign`; ícone `.icns`; binários sem `.exe` |
| Kit pra outro computador | `scripts/montar-kit.sh`, `kit/instalar.command` | `ditto`, bash, `/Applications` |
| Textos e atalhos | vários em `public/` | dizem "⌘", "Mac", "Safari"; ex.: "Exportar e importar é só no Mac" em `public/aba-ajustes.js` |

Hoje, no Windows, o app até abriria (sem `clang` os helpers falham e ficam em estado de erro), mas
**sem luz, sem receber o show e sem exportar vídeo**.

---

## 2. Decisões (já pensadas; mude se achar melhor)

1. **Manter o desenho de "helper por stdin/stdout".** O Node continua falando com um programinha
   separado, com o **mesmo protocolo** de hoje. No Windows entram versões novas dos helpers
   (`dmxout.exe`, `midiin.exe`). Assim `lib/dmx.mjs` e `lib/midi-show.mjs` quase não mudam, e o
   motor de luz continua sem travar se o driver travar.
   - Alternativa considerada: o pacote npm `serialport` (DMX) e `@julusian/midi` (MIDI) direto no
     Node. Funcionam nos dois sistemas, mas têm módulo nativo pra recompilar a cada Electron e o
     BREAK do DMX fica menos preciso. Fica como plano B.
2. **MIDI virtual no Windows: loopMIDI** (Tobias Erichsen, grátis) com uma porta chamada `MI Show`.
   O MI Playback já procura qualquer saída que **contenha** "MI Show" (`lib/mishow.lua`,
   `nome:find(S.NOME, 1, true)`), então funciona sem mudar o Playback.
   - Se o Windows MIDI Services (Windows 11, 2025+) estiver disponível, ele tem portas de loopback
     próprias e dispensa o loopMIDI. Testar; se der, documentar as duas opções.
3. **Vídeo: ffmpeg** (binário `ffmpeg.exe` junto com o app, ex.: pacote `ffmpeg-static`) no lugar do
   `mp4writer`. No Mac pode continuar o `mp4writer` (é mais rápido, usa o hardware).
4. **Compilar os helpers do Windows no próprio Mac**, com `zig cc -target x86_64-windows-gnu` (ou
   `mingw-w64` do Homebrew). Assim dá pra gerar tudo daqui. Se preferir, um GitHub Actions com
   `windows-latest` compila e gera o instalador (ver etapa 7).
5. **Tudo que depende de sistema vai pra um lugar só:** um módulo novo `lib/plataforma.mjs`.

---

## 3. Etapas

Cada etapa termina com algo testável. Faça na ordem: as primeiras destravam o teste das outras.
Lembrete do jeito de trabalhar: **commit só depois de testar no app de verdade.**

### Etapa 0 — Preparar o PC de teste (½ dia)

- [ ] Windows 10 ou 11 (64 bits). Node 22 LTS, Git.
- [ ] Reaper + MI Playback Manager instalados pelo `instalar-windows.ps1` do outro repositório.
- [ ] Enttec Open DMX ligada. Driver FTDI **VCP** instalado (ftdichip.com → VCP Drivers). No
      Gerenciador de Dispositivos ela deve aparecer em "Portas (COM e LPT)" como `USB Serial Port (COMx)`.
      Em *Propriedades → Configurações da porta → Avançado*, pôr **Latency Timer = 1 ms**.
- [ ] loopMIDI instalado, com uma porta chamada `MI Show`. Deixar ele abrindo junto com o Windows.
- [ ] No Reaper: *Preferences → MIDI Outputs* → habilitar `MI Show`.
- [ ] Clonar este repositório, `npm install`, `npm start` e abrir `http://127.0.0.1:4322` no Chrome.
      **Pronto quando:** a interface abre e mostra as músicas (sem luz e sem MIDI ainda é o esperado).
      Anotar qualquer outro erro que aparecer no terminal: é coisa que este plano não previu.

### Etapa 1 — `lib/plataforma.mjs` (½ dia)

Criar o módulo e trocar os usos espalhados por ele:

```js
export const WIN = process.platform === 'win32';
export const exe = nome => (WIN ? `${nome}.exe` : nome);  // native/dmxout → native/dmxout.exe
export function abrirPasta(alvo, selecionar = false) { … } // Mac: open [-R]; Windows: explorer [/select,]
export const pythonDoVenv = dir => (WIN ? path.join(dir, '.venv', 'Scripts', 'python.exe') : path.join(dir, '.venv', 'bin', 'python'));
export const ENTRADA_MIDI_PADRAO = WIN ? 'MI Show' : 'Driver IAC MI Show';
```

- [ ] `lib/dmx.mjs`, `lib/midi-show.mjs`, `lib/visual.mjs`: usar `exe()`; no Windows, **não tentar
      compilar** (não tem `clang`): se o `.exe` não existir, mostrar erro claro.
- [ ] `lib/visual.mjs`: `/api/open-exports` usa `abrirPasta` (ou `shell.showItemInFolder` do Electron).
- [ ] `lib/midi-show.mjs`: `ENTRADA_PADRAO` vem de `plataforma.mjs`. Atenção: o valor fica salvo em
      `ajustes.json`; um show importado do Mac vai trazer `Driver IAC MI Show`. No Windows, se a
      entrada salva for a do IAC, trocar pela padrão.
- [ ] Teste em `test/plataforma.test.mjs` (dá pra simular `process.platform`).
- **Pronto quando:** `npm test` passa no Mac e no Windows, e no Mac nada muda.

### Etapa 2 — Saída DMX no Windows (1 a 2 dias, a mais importante)

Novo `native/win/dmxout.c` com **o mesmo protocolo** do `native/dmxout.c` (ler o comentário do topo
dele): argumento = porta (`COM3`), stdin = quadros de 512 bytes, stdout `pronto`, stderr = erro,
fechou o stdin → manda tudo apagado e sai, `--quebra-baud` opcional.

- Abrir: `CreateFileA("\\\\.\\COM3", GENERIC_WRITE, 0, NULL, OPEN_EXISTING, 0, NULL)` (o prefixo
  `\\.\` é obrigatório pra COM10+).
- Configurar: `GetCommState`/`SetCommState` com `BaudRate = 250000`, `ByteSize = 8`,
  `Parity = NOPARITY`, `StopBits = TWOSTOPBITS`, sem controle de fluxo; `SetCommTimeouts`.
- Cada quadro: `SetCommBreak` → esperar ≥ 100 µs → `ClearCommBreak` → esperar ≥ 12 µs (MAB) →
  `WriteFile` com start code `0` + 512 canais. Uns 40 quadros/s (igual ao Mac: `PERIODO_US 25000`).
- Esperas curtas: `QueryPerformanceCounter` em laço (o `Sleep` do Windows tem resolução de ~1 ms
  a ~15 ms). Pro intervalo entre quadros pode usar `Sleep` com `timeBeginPeriod(1)`.
- Thread de leitura do stdin: `CreateThread` + `ReadFile(GetStdHandle(STD_INPUT_HANDLE))`, com
  `CRITICAL_SECTION` no lugar do `pthread_mutex`.
- `--quebra-baud`: baixar pra ~76800 baud, mandar um byte `0` (faz o BREAK), voltar pra 250000.
- Compilar no Mac: `zig cc -O2 -target x86_64-windows-gnu native/win/dmxout.c -o native/win/dmxout.exe`
  (pôr em `package.json` como `build:win:dmx`).

Listar as portas em `lib/dmx.mjs` (`listarPortas`), no Windows:

- O jeito simples: `reg query HKLM\HARDWARE\DEVICEMAP\SERIALCOMM` (lista `COMx`).
- Pra achar **qual é a Enttec** no modo `auto`: a FTDI tem VID `0403`. Dá pra fazer o helper
  responder `dmxout.exe --listar` usando SetupAPI (`SetupDiGetClassDevs` com `GUID_DEVCLASS_PORTS`,
  ler `SPDRP_HARDWAREID` e o `PortName`), devolvendo `COM3\tFTDI` por linha. Preferir as FTDI,
  como hoje se prefere `cu.usbserial`.
- [ ] A aba Ajustes já lista portas e tem "auto": conferir que mostra `COM3` direito.
- **Pronto quando:** com a Enttec no PC, as cenas acendem os refletores de verdade, sem piscar, e
  tirar e pôr o cabo USB reconecta sozinho (como no Mac).
- Se piscar ou falhar: testar `--quebra-baud`; conferir o Latency Timer; plano B = `serialport`.

### Etapa 3 — Entrada MIDI do MI Show no Windows (1 dia)

Novo `native/win/midiin.c` com **o mesmo protocolo** do `native/midiin.c` (ver o comentário do topo):

- `--listar`: `midiInGetNumDevs` + `midiInGetDevCapsW` → nomes, um por linha (UTF-8).
- Escutar `"<nome>"`: achar o índice pelo nome **contendo** o texto (no Windows os nomes podem
  vir com sufixo); `midiInOpen` com `CALLBACK_FUNCTION`; `midiInStart`.
- Mensagens curtas (`MIM_DATA`): escrever `m\t<us>\t<bytes hex>`.
- **SysEx** (`MIM_LONGDATA`) é o principal: o MI Show manda o JSON por SysEx (`F0 7D 'M' 'I' 01 …`,
  pedaços de até ~1000 bytes). Preparar uns 4 buffers de 4 KB com `midiInPrepareHeader` +
  `midiInAddBuffer` e devolver cada um à fila depois de ler (`dwBytesRecorded`). Sem isso o
  setlist não chega.
- `<us>` = há quanto tempo chegou: o `dwParam2` do callback é ms desde o `midiInStart`; comparar
  com `timeGetTime()` na hora de escrever. Precisão de 1 ms basta (o Node desconta isso).
- `fonte`/`sumiu`: a cada 2 s, ver se o dispositivo ainda existe (o loopMIDI pode fechar); se
  sumiu, fechar e esperar voltar.
- Não escrever no stdout de dentro do callback: pôr numa fila e escrever na thread principal.
- [ ] `scripts/espiar-midi.mjs` também usa o helper: conferir que roda no Windows (ajuda a depurar).
- **Pronto quando:** com o MI Playback tocando no Reaper, a tela de show mostra a música, a parte
  e o compasso certos, e o setlist do Playback aparece. Usar `test/captura-mi-show.txt.gz` e
  `test/midi-show.test.mjs` como referência do que tem que chegar.

### Etapa 4 — Exportar vídeo do telão (½ a 1 dia)

Hoje o navegador manda, pra `/api/render/frame`, cada quadro como imagem com 4 bytes de tamanho na
frente, e o `mp4writer` monta o H.264.

- [ ] No Windows, trocar o `mp4writer` por `ffmpeg.exe`. Um `Transform` do Node tira os 4 bytes de
      tamanho e passa as imagens pro ffmpeg:
      `ffmpeg -f image2pipe -framerate <fps> -i - -c:v libx264 -pix_fmt yuv420p -b:v <bitrate> -movflags +faststart saida.mp4`
      (com placa NVIDIA dá pra usar `-c:v h264_nvenc`, bem mais rápido).
- [ ] Manter as mesmas respostas da API (`/api/render/start`, `frame`, `finish`) pra interface não mudar.
- [ ] O `ffmpeg.exe` vai em `extraResources` só no build do Windows.
- **Pronto quando:** exportar um vídeo de música inteira e ele abrir no player do Windows com o
  tempo certo.

### Etapa 5 — Alinhamento de letra com IA (½ dia, pode ficar pra depois)

- [ ] `visual/ia/instalar.ps1` fazendo o mesmo que `instalar.sh` (venv com `py -3 -m venv`, pip,
      baixar o modelo `small`, gravar `.instalado`, mesmas linhas `==>` de progresso).
- [ ] `lib/visual.mjs`: no Windows, chamar
      `powershell -ExecutionPolicy Bypass -File instalar.ps1 small` e usar `pythonDoVenv`.
- [ ] `alinhar.py` deve rodar igual (conferir caminhos com `/`).
- **Pronto quando:** "instalar IA" e "alinhar letra" funcionam na aba Letras.

### Etapa 6 — Textos, atalhos e detalhes (½ dia)

- [ ] Onde a interface diz "⌘", mostrar "Ctrl" no Windows (o código já aceita `ctrlKey` na maioria
      dos atalhos: conferir os 7 lugares com `metaKey` em `public/*.js`). Um `const MOD = /Win/.test(navigator.platform) ? 'Ctrl' : '⌘'` resolve.
- [ ] Trocar textos que falam de Mac quando valem pros dois (ex.: "Exportar e importar é só no
      Mac (no app)" → "só no app").
- [ ] Painel ao vivo pela rede: na primeira vez o Firewall do Windows pergunta. Avisar no LEIA-ME
      pra marcar **Redes privadas**.
- [ ] Telão em outra tela e `powerSaveBlocker` (`electron/main.mjs`): conferir com um segundo monitor.
- [ ] Menu do app: no Windows o menu fica na janela; conferir que os itens fazem sentido.

### Etapa 7 — Gerar o instalador `.exe` (1 dia)

- [ ] `build/icon.ico` (gerar a partir do ícone atual; `build/gerar-icone.cjs` pode ganhar essa saída).
- [ ] Em `package.json`, bloco `build.win`:
      ```json
      "win": {
        "target": [{ "target": "nsis", "arch": ["x64"] }],
        "icon": "build/icon.ico",
        "extraResources": [
          { "from": "native/win/dmxout.exe", "to": "native/dmxout.exe" },
          { "from": "native/win/midiin.exe", "to": "native/midiin.exe" },
          { "from": "node_modules/ffmpeg-static/ffmpeg.exe", "to": "native/ffmpeg.exe" }
        ]
      }
      ```
      e tirar os binários do Mac do `extraResources` geral (passar pra `build.mac.extraResources`),
      deixando só o `data-inicial` em comum.
- [ ] Scripts: `build:win` (compila os helpers com zig + `electron-builder --win`). Gerar a partir do
      Mac pode pedir o Wine; se der trabalho, usar um GitHub Actions com `runs-on: windows-latest`
      que roda `npm ci`, compila e sobe o instalador como artefato.
- [ ] Sem assinatura de código o Windows mostra o aviso do SmartScreen ("Mais informações →
      Executar assim mesmo"). Explicar no LEIA-ME; assinar é opcional e pago.
- **Pronto quando:** o instalador instala, o app abre pelo menu Iniciar e acha o show em
  `%APPDATA%\MI Stage Designer\show`.

### Etapa 8 — Kit pra Windows (½ dia)

- [ ] `scripts/montar-kit-windows.mjs` (Node, pra rodar em qualquer sistema): junta o instalador do
      Stage Designer, o zip do MI Playback (`empacotar.sh` do outro repositório já gera) e um
      `instalar.ps1` que confere loopMIDI, porta `MI Show`, driver FTDI e Reaper, como o
      `kit/instalar.command` faz no Mac.
- [ ] Passo a passo do Windows no README (seção própria, como a do kit do Mac).

### Etapa 9 — Ensaio de verdade (1 dia)

Fazer o show inteiro no PC, do jeito que seria no palco:

- [ ] Setlist inteiro tocando pelo MI Playback, a luz seguindo as cues e as partes.
- [ ] Flash, strobo, blackout e as teclas 1–0.
- [ ] Telão em segunda tela, com as capas animadas.
- [ ] Painel ao vivo no iPad pela Wi-Fi.
- [ ] Puxar e devolver o cabo da Enttec e fechar/abrir o loopMIDI no meio: tem que voltar sozinho.
- [ ] Deixar 1 hora ligado (sem o Windows dormir, sem a luz travar).
- [ ] Importar no PC um show exportado do Mac e vice-versa.

---

## 4. Riscos

- **Tempo do DMX no Windows.** A Open DMX depende do computador pra fazer o sinal. O Windows
  agenda pior que o macOS; se os refletores piscarem, a saída é o Latency Timer em 1 ms, rodar o
  helper com prioridade alta (`SetThreadPriority`) ou, em último caso, uma interface DMX com
  processador (Enttec DMX USB Pro), que precisaria de outro helper.
- **loopMIDI é um programa a mais** que precisa estar aberto. Se não estiver, o app mostra
  "A entrada MIDI "MI Show" não apareceu": o texto deveria lembrar do loopMIDI no Windows.
- **Gerar o instalador a partir do Mac** pode dar trabalho (Wine). O GitHub Actions resolve.
- **Antivírus** às vezes desconfia de `.exe` novos sem assinatura (os helpers). Se acontecer,
  assinar ou orientar a liberar a pasta do app.

## 5. Estimativa

Umas **6 a 9 dias de trabalho**, sendo DMX e MIDI (etapas 2 e 3) o centro. Com as etapas 0 a 3
já dá pra operar luz no Windows; 4 a 8 são o acabamento.
