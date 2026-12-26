# Plano: pedaleira Valeton GP-200 no MI Stage Designer

Trocar patch e mexer em parâmetros da GP-200 pela linha do tempo, junto com a luz e o telão. O MIDI
sai do Mac pelo transmissor sem fio M-Vave MS1. Escrito em 2026-12-22, a partir do código do commit
8a0e64e. Primeiro teste na pedaleira: 2026-12-25 (só troca de patch, por Bluetooth e USB).

**Andamento (2026-12-22, sem commit):** feito sem os aparelhos, contra uma pedaleira simulada.
- Etapa 1: saída MIDI, comandos e menu de teste. Falta responder às dúvidas na GP-200 e no M-Vave.
- Etapa 2: **feita**. O app guarda presets, trocas, toques e ajustes.
- Etapa 3: **feita**. O motor manda as trocas junto com a música quando há uma saída escolhida (hoje, nenhuma).
- Etapas 4 e 5: **feitas** (linha do tempo, Ajustes e tela de show), conferidas no navegador com a pedaleira simulada.
  Falta o Filipe usar, e testar na GP-200.
- **2026-12-25, na GP-200:** por Bluetooth (porta "MidiPortA Bluetooth", canal 1), a pedaleira troca de patch. **O banco é o contrário do
  manual:** CC 0 = 0 abre 01-A a 32-D e CC 0 = 1 abre 33-A a 64-D (lido no programa da Valeton: 01-A, 04-C, 04-D e 33-A).
  Corrigido em `public/gp200.js`, instalado, e o app abriu o 04-C certo sozinho.
  **Movediça tocada com o Reaper: Clean e Drive entraram certo** (relato do Filipe, 2026-12-25). O BPM também chegou. Falta testar toques, corte, carga e rádio.
  Pelo USB (porta "SINCO") também funciona. **Um ou outro, nunca os dois:** o Filipe relatou que o dongle
  para com o Bluetooth ativo, e com o dongle ligado o MidiPortA não ficou disponível para conectar (busca de ~35 s).
  Então a reserva automática por Bluetooth não assume na hora; falta medir quanto demora ao tirar o dongle.
- Próximas: responder às outras dúvidas no aparelho; depois a etapa 6 (opcional) e a 7 (ensaio).
- Cópia dos dados de antes: pasta `show - cópia antes da pedaleira 2026-12-22`, ao lado de `show`, em
  `~/Library/Application Support/MI Stage Designer/`.

- **2026-12-25, GP-200 por cabo USB:** aparece como porta MIDI "GP-200", junto com o SINCO (envio por ela ainda não
  testado). **O Filipe decidiu: no show é só o dongle** (saída SINCO, sem reserva, já escolhida no app); o cabo foi só para ler os patches. Também é placa de som (6 entradas, 4 saídas).
- **Patches lidos no programa da Valeton (só leitura; nomes com … estão cortados na tela).** Quatro grupos parecidos;
  **o do show é o 01 a 06**, já cadastrado no app (23 presets, 01-A a 06-C; falta marcar as trocas nas músicas):
  - 01-A Diezel Base, B Monopolio Clean, C Diezel Base, D Monopolio Cru… · 02 Diezel Base, MI Clean, MI Clean 1/8D, MI Crunch ·
    03 MI Base, Diezel Base, Culto Clean, Diezel Base · 04 Diezel Jam, Norte, Movedica Clean, Movedica Drive ·
    05 Anestesiado Ba…, Insensato Clean, Insensato Drive, Monopolio Drive · 06 Monopolio B…, Facesclean, Culto Base, (AC Sim)
  - 26 MI Clean, MI Clean 1/8D, MI Crunch, MI Base · 27 Norte Base, Insensato Cl…, Insensato Base, Insensato Gr… ·
    28 Anestesiado …, Culto Base, Culto Clean, Culto Riff · 29 Monopolio B…, Monopolio C…, Monopolio Vox, Monopolio Ri… ·
    30 Baixo Darkgl…, JCM800 + TS9, Monopolio B…, (vazio)
  - 31 Culto Base, Culto Clean, Culto Riff, Norte Base · 32 Insensato Cl…, Insensato Base, Insensato Gr…, Anestesiado … ·
    33 MI Clean, MI Clean 1/8D, MI Crunch, MI Base · 34 JCM800 Base, Monopolio C…, Monopolio B…, Monopolio Ri… ·
    35 Movedica Cle…, Movedica Drive, (vazio), (vazio)
  - 36 MI Clean, MI Clean 1/8D, MI Crunch, MI / Norte Base · 37 Insensato Cl…, Insensato Base, Insensato Gr…, Anestesiado … ·
    38 Movedica Cle…, Movedica Drive, Faces Clean, Faces Drive · 39 OQPF /Culto …, Culto Clean, Culto Riff, (vazio) ·
    40 Monopolio B…, Monopolio C…, Monopolio B…, (vazio)
- As trocas da Garagem (PC 0 a 13) não casam com nenhum grupo de hoje: servem para saber **onde** trocar, não para qual patch.

> Para retomar: *"Leia PLANO-PEDALEIRA.md e continue pela próxima etapa."*

## Como vai funcionar

- **Faixa Patch:** blocos com o nome do preset ("Limpo", "Solo"). Cada um vale até o próximo, como a luz.
- **Faixa Toques:** ações com começo e fim, como os acentos: CTRL 1–4, liga/desliga de módulo, e
  valor que anda (volume, knobs 1–3, expressão), por exemplo de 30 a 80 em 4 compassos.
- **Lista de presets** com nome, patch da GP-200 (01-A a 64-D) e o nome do que cada CTRL e knob faz nele.
- **Na tela de show:** patch atual e próximo, troca na mão, afinador e a chave **Automação**.
- O Reaper fica de reserva: a faixa MIDI dele deve estar **muda** quando o Stage Designer manda.

## Comandos que vamos usar

Do manual da GP-200LT, firmware 1.8.0, p. 74–76. O da GP-200 comum não abriu; conferir na etapa 1.

| Função | MIDI | Valores |
|---|---|---|
| Patch | CC 0 (banco), depois PC | ver a dúvida 1 |
| Volume do patch | CC 7 | 0–100 |
| Expressão 1 (até 3 parâmetros) | CC 11 | 0–100 |
| Expressão 1 A/B | CC 13 | 0–63 A, 64–127 B |
| Knobs rápidos 1, 2, 3 | CC 16, 18, 20 | 0–100 |
| PRE DST AMP NR CAB EQ MOD DLY RVB WAH | CC 48 a 57, nessa ordem | 0–63 desliga, 64–127 liga |
| Afinador | CC 58 | 0–63 desliga, 64–127 liga |
| CTRL 1 a 4 | CC 69 a 72 | 0–127 |
| BPM | CC 73 (0 ou 1) + CC 74 | 40–127: CC73=0, CC74=BPM · 128–250: CC73=1, CC74=BPM−128 |

Knobs, expressão e CTRL fazem o que estiver configurado **dentro de cada patch**.
Fora da primeira versão: looper, bateria e SysEx (não oficial, e sem informação de que passe pelo conector MIDI).

## Dúvidas que só a pedaleira responde

1. **Banco.** O manual diz CC 0 = 1 para 01-A a 32-D e CC 0 = 0 para 33-A a 64-D. O projeto do show da
   Garagem manda CC 0 = 0 com PC 0 a 13. O app vai guardar o patch pelo nome (01-A) e traduzir num lugar só.
2. **CTRL.** O valor define ligado/desligado ou cada mensagem inverte? No projeto da Garagem é CC 69 com
   74 e 0. Se inverter, pular para o meio da música pode deixar trocado: aí a faixa usa módulos (CC 48–57),
   que têm liga e desliga definidos.
3. **Corte de som** ao trocar de patch, e quanto dura.
4. **Tempo de carga:** quanto esperar depois do PC para um CC valer no patch novo.
5. **Porta do M-Vave no Mac.** A faixa "GTR MIDI" da Garagem sai no dispositivo 6 do Reaper, que na lista
   dele aparece como **SINCO**. Deve ser o M-Vave pelo dongle; a lista também tem uma porta **Bluetooth**
   ("sincoaudio ble device"), que deve ser ele por Bluetooth. Confirmar as duas.
6. **Rádio:** perde mensagem? Medir com o palco montado e o Wi-Fi ligado, **pelo dongle e por Bluetooth**:
   atraso, tremida, perda e quanto demora para voltar se cair.

## Dongle USB e Bluetooth

No Mac os dois viram portas MIDI do CoreMIDI, então o `midiout` é o mesmo; só muda o nome da porta.

- Ajustes guarda uma saída **principal** e uma **reserva** (sugestão: dongle principal, Bluetooth reserva).
- Só uma manda por vez. A principal sumiu: passa para a reserva, avisa na tela e manda o estado atual.
- A volta para a principal é **na mão** ou com o show parado, para não ficar alternando no meio da música.
- Porta presente não garante que a pedaleira recebeu: o app só percebe a queda se o Mac tirar a porta.
- Cada porta tem a sua antecipação, porque o atraso pode ser diferente.
- O Bluetooth é ligado no Mac em *Configuração de Áudio e MIDI → Estúdio MIDI → Bluetooth*; o app não pareia.
- A testar: se o transmissor aceita os dois ligados ao mesmo tempo. Se não, a reserva exige trocar a
  conexão na mão, e a troca automática sai do plano.

## Decisões (sugestão; mudar aqui se não concordar)

| Assunto | Sugestão |
|---|---|
| Parou ou pausou | Fica no patch que está |
| Show parado (não pausado) | 3 s depois, carrega o patch de onde o cursor está, ou o primeiro da música (no fim da música o MI Playback já vai para a próxima). No GO, manda de novo, na hora |
| Loop ou pulo dentro do mesmo patch | Não repete o patch, para não cortar o som; só acerta os toques |
| Começo ou pulo para o meio da música | Manda o patch e os toques que valem ali |
| Trocou no pé ou na mão | Vale até a próxima troca programada (igual à luz) |
| Patch igual ao anterior no bloco seguinte | Manda de novo: pode ter havido troca no pé |
| Trecho sem patch programado | Não manda nada |
| Fim de um toque | CTRL e módulo voltam ao contrário; valor que anda fica no final |
| BPM | Mandado depois de cada patch e quando o andamento muda (acerta o delay) |
| Prévia da linha do tempo | Só manda com "Ouvir na pedaleira" ligado; começa desligado |
| App novo ou outro computador | Saída MIDI em "nenhuma" até escolher |

## Etapas

Cada uma termina com `npm test` passando, app instalado e teste do Filipe **antes do commit**.

### 1. Saída MIDI e teste na pedaleira
- `native/midiout.c`, irmão do `midiin.c`: `--listar`; `midiout "<nome>"`; reconecta se a porta sumir e
  voltar; sai quando o stdin fecha. Entrada, uma linha por mensagem: `<atraso_us>\t<bytes hex>`, com o
  atraso entregue ao CoreMIDI como timestamp.
- O cancelamento é numa fila nossa: o `MIDIFlushOutput` do Mac entrega um `FF` (System Reset) no destino.
- `scripts/testar-pedaleira.mjs`: menu no Terminal para patch, CTRL, módulo, valores e BPM. `banco` responde à
  dúvida 1, `c` à 2, `p` à 3, `carga` à 4 e `andar` à 6 (a GP-200 não confirma: quem vê se pulou é a gente).
  Uso: `npm run testar-pedaleira` lista as saídas; `npm run testar-pedaleira -- "SINCO"` abre o menu;
  `-- --simular` abre sem aparelho.
- `native/pedaleira-falsa.c`: destino virtual, só para os testes; não vai no app.
- `package.json`: `build:midiout`, incluído em `app` e `build:app`; binário em `extraResources` e no
  `.gitignore`. Conferir o `scripts/montar-kit.sh`.
- **Pronto quando:** as 6 dúvidas estiverem respondidas aqui. Se o rádio perder mensagem, rever o plano.

### 2. Comandos e dados
- `public/gp200.js` (sem tela, usado pelo servidor e pela interface): patch ↔ banco/PC, tabela acima, BPM.
- `pedaleira.json` novo em `lib/dados.mjs`: `{ presets: [{ id, nome, patch, ctrl: [4 nomes], knobs: [3 nomes] }] }`.
  As cópias do ⌘S já pegam todo arquivo da lista.
- Em cada música: `patches: [{ id, preset, qn, tempo, preso }]` (preset `null` = não manda nada) e
  `toques: [{ id, tipo, alvo, qn, dur, tempo, fim, preso }]`: tipo `ctrl` (alvo 1–4) e `modulo` (alvo `DLY`…)
  com `liga`; tipo `valor` (alvo `volume`, `expressao`, `knob1`–`knob3`) com `de` e `ate`.
- `ajustes.json`: `pedaleira: { saida, reserva, canal, antecipacao, antecipacaoReserva, espera, ativa }`. É deste computador: não vai no `.mishow`.
- As listas novas têm que entrar em **todos** estes lugares, senão somem ao gravar:
  `limparMusicas` (dados), `posicionar` (mapa), `aplicar` (editar-luz), música nova em
  `repertorio.mjs` e `aba-musicas.js`, `programada` e `conferirMusicas` (pacote), `programadas` (servidor).
- `.mishow`: leva `pedaleira.json` só se houver pedaleira (o app antigo recusa arquivo com ele); ao importar um arquivo antigo sem ele, manter os presets daqui e avisar
  que as músicas dele vêm sem pedaleira.
- **Pronto quando:** testes cobrirem ida e volta pelo disco, pelo `.mishow` e pelo sincronizar.

### 3. Motor da pedaleira
- Ficou em dois: `lib/sequencia-pedaleira.mjs` (a lógica, sem MIDI) e `lib/pedaleira.mjs` (saída, reserva, ações).
  Já existem `POST /api/pedaleira/acao` (`patch`, `afinador`, `ouvir`, `principal`), `GET /api/pedaleira/saidas`
  e `pedaleira` no `/api/ao-vivo`. A rever no teste: repetir o patch no GO corta a primeira nota?
- `lib/pedaleira.mjs`, separado do `motor.mjs`: recebe a cada quadro música, posição, tocando, prévia e
  próxima; devolve mensagens. A lógica é uma função pura, testável sem MIDI, e o envio fica à parte.
  Erro aqui não pode derrubar a luz: `try/catch` no quadro.
- O quadro é de 25 ms: olhar até `posição + antecipação + 25 ms` e mandar com o atraso exato.
- **Antecipação na emenda:** se a música `segue` e a próxima começa com patch, ele sai antes do fim da atual.
- **Pulo, loop ou volta da pausa:** cancelar o pendente e mandar o estado que vale ali, uma vez.
- Ordem: banco, PC, espera, BPM, toques ativos. Valor que anda: no máximo 20 mensagens por segundo, só
  quando o número muda.
- **Pronto quando:** testes cobrirem pulo, loop, emenda contígua e com pulo, pausa, parada, GO e
  automação desligada, e a `captura-mi-show.txt.gz` tocar inteira sem troca repetida ou faltando.

### 4. Linha do tempo
- Faixas **Patch** e **Toques** em `linha-do-tempo.js`, com o que as outras já têm: arrastar, grade, lâmina,
  copiar e colar, partes iguais juntas, ⌘Z. As funções de `editar-luz.js` já recebem o nome da lista, mas
  têm desvios por `cues`/`telao`/`acentos` (`irmaos`, `vagoDe`, `copiar`, `colar`, `limparParte`): tratar cada um.
- Faixas recolhíveis: a tela tem que caber em 1024×640, 1212×720 e 1440×810.
- **Pronto quando:** der para programar uma música inteira sem digitar número de MIDI.
- Como ficou: `public/pedaleira.js` (nomes, blocos e painel) e as edições em `editar-luz.js`. Apagar uma troca de patch
  não deixa espaço vazio: segue o patch de antes. Copiar ou limpar uma parte vale só para a pedaleira quando a faixa
  dela está em uso, e só para a luz (e o telão, no limpar) nos outros casos. O botão do cabo, na barra da linha do tempo, esconde as duas faixas; elas aparecem de saída, mesmo sem presets.

### 5. Ajustes e tela de show
- Ajustes → Pedaleira: porta principal e reserva, canal, antecipação, lista de presets, botão Testar em cada um.
- Tela de show: patch atual e próximo, troca na mão, afinador, chave Automação, a porta em uso (USB ou Bluetooth), e aviso quando ela sumir.
- Aviso honesto: "mandado", nunca "trocou"; a GP-200 não confirma.
- Como ficou: `public/ajustes-pedaleira.js` e `public/painel-pedaleira.js`. O painel do iPad ainda não tem a pedaleira.

### 6. Trazer o show da Garagem (opcional)
- Script que **só lê** o `.RPP` e mostra as 28 trocas e os 8 toques por música, na posição dentro dela;
  grava só depois do ok. Em NORTE e MOVEDIÇA há duas trocas quase juntas no começo: vale a segunda.

### 7. Ensaio
- Passar o setlist inteiro com a banda, a pedaleira e o rádio, e ajustar a antecipação de ouvido.

## Riscos

- **App antigo apaga a pedaleira.** Ao abrir, o app regrava os dados e tira os campos que não conhece. Antes
  da etapa 2: cópia da pasta de dados, e nunca abrir versão antiga depois.
- **Servidor de teste:** saída "nenhuma" e Reaper desligado, sempre.
- **App ou rádio cai no show:** a pedaleira deve ficar no último patch; trocar no pé. Levar cabo MIDI.
- **Troca dobrada:** Reaper e Stage Designer mandando juntos. Deixar a faixa do Reaper muda.
- **Windows:** entra mais um helper nativo no `PLANO-WINDOWS.md`.
