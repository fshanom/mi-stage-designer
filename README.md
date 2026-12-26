# MI Stage Designer

## Luz, visual e letras no mesmo app

A barra de cima tem todos os menus: **Show**, **Músicas**, **Cenas**, **Visual**, **Letras**, **Patch** e **Ajustes**. *Músicas*, *Patch* e *Ajustes* usam a tela inteira. À direita ficam o que serve em qualquer tela: conexões, *Painel*, *Blackout* e *Abrir telão*. O módulo visual
inclui as 16 cenas WebGL do MI Visual Studio, logos, presets e exportação MP4 H.264.

- **Abrir telão** abre uma janela dedicada. No app, ela vai para a segunda tela em
  tela cheia; com uma tela só, abre em janela. O menu **Show → Tela do telão** permite
  escolher a saída. Fechar o telão mantém o controle de luz funcionando.
- **Reaper compartilhado:** configure a conexão em **Ajustes**. Luz e letras
  usam a mesma conexão e posição. O visual da letra entra ao mudar de região.
- **BPM:** em **Visual → Cena → Show integrado**, ative **Seguir BPM da luz** e
  escolha quantas batidas completam um loop. Desativado, vale a duração em segundos.
- **GO conjunto:** vincule uma cena de luz a um preset visual nesse mesmo card.
  A cena dispara o preset ao entrar, inclusive via cues, GO, MIDI ou iPad.
  Cada cena de luz tem um vínculo; para visuais distintos em cues com a mesma luz,
  use cenas de luz distintas. Uma cena sem vínculo mantém o visual atual.
- **iPad:** o painel também oferece presets visuais, letra ligada/desligada e
  blackout do telão, independente do blackout da luz.
- **MP4:** exportação usa um pipeline separado da prévia e da janela de projeção.
  Ambos compartilham o hardware do Mac; valide a resolução final antes do show.

### Letra no telão: tipografia, destaques, IA e mídia

Na tela de cada música (aba **Letra**):

- **Tipografia no telão:** fonte da letra, fonte do destaque 1 (`*palavra*`) e do
  destaque 2 (`**palavra**`), e maiúsculas (como digitei, MAIÚSCULAS, minúsculas,
  1ª maiúscula). Fica guardada na música e vale para a prévia, o telão e o MP4.
- **Destaques:** clique numa linha em *No telão* e depois nas palavras dela.
  Cada clique troca: normal → destaque 1 → destaque 2. O texto ganha os `*` sozinho.
- **Casar com o áudio (IA):** o Whisper roda no Mac e acha onde cada linha e palavra
  é cantada. Na primeira vez ele instala (~1,4 GB). Se a música já tem tempos, o botão
  pede um segundo clique. *Mais opções → Voltar aos tempos de antes* desfaz.
- **Logo e imagens entre as frases:** clique num logo ou numa imagem/vídeo da biblioteca
  e ele entra depois da linha selecionada. Ou arraste uma imagem ou vídeo: o arquivo fica em
  `show/visual/midias/` e pode ser usado nas outras músicas. No texto, isso é uma linha
  `[logo]`, `[logo: Empilhada]`, `[imagem: foto.jpg]` ou `[video: clipe.mp4]`. Com
  `, cheia` no fim, ocupa a tela toda. A mídia fica até a próxima linha. Use ← → ou a
  marcação na mão para acertar o tempo. O vídeo entra sem som e acompanha a música.

### Trazer o projeto do MI Visual Studio

Em **Visual → Cena → Show integrado**, informe a pasta do projeto antigo
(por padrão `~/DEV/mi-visual-studio`) e clique **Importar dados existentes**.
Presets novos são adicionados; letras, áudios e vídeos existentes não são sobrescritos.
A pasta original continua intacta. Essa operação é feita no Mac.

Os dados importados ficam em `show/visual/` dentro da pasta de dados do Stage Designer.
Em desenvolvimento, ficam em `data/visual/` (fora do git). A importação também copia
os modelos de IA, mas não copia o ambiente Python: use **Instalar** em Letras para
criar o ambiente próprio do novo app. Letras já marcadas funcionam sem reinstalar IA.
Preferências antigas guardadas no navegador (por exemplo, atraso da letra) devem ser
conferidas na primeira utilização.

### Desenvolvimento e validação

```sh
npm test
npm run check
npm run app
npm run build:app
```

Para testar sem disputar a interface DMX com o app instalado, use `MI_DATA_DIR` com
uma pasta de show de teste cujo `ajustes.json` tenha `dmx.porta: "nenhuma"`.
`MI_PORT` escolhe a porta no Electron; `PORT` escolhe a porta em `npm start`.
O perfil Electron de desenvolvimento também fica isolado quando `MI_DATA_DIR` é usado.

Os serviços visuais ficam em `lib/visual.mjs` e `lib/visual-vivo.mjs`; a interface,
em `public/visual/`. O encoder é compilado por `npm run build:encoder` e acompanha
o app empacotado. Os scripts Python e logos iniciais ficam em `visual/`.

A programação de luz do show da **Memórias Idôneas**: patch dos refletores, cenas com efeitos no tempo da música, cues por música sincronizadas com o Reaper e saída DMX pela **Enttec Open DMX** (ou clone FTDI).

Faz parte da família `mi-*` (com o `mi-content-manager`, o `mi-studio-manager` e o `mi-visual-studio`), com a mesma identidade visual. Roda **só no Mac, sem login e sem banco**.

## Como abrir

É um app de Mac: **MI Stage Designer** em `/Applications` (Launchpad, Spotlight ou Dock). Não precisa de navegador nem de Node instalado.

- Fechar o app pede confirmação, porque **a luz apaga quando ele fecha**.
- Abre uma cópia só (duas não podem mandar luz pela mesma interface).
- O Mac não suspende o app enquanto ele estiver aberto, mesmo com a janela atrás de outras.

### Onde fica o show

No app instalado, o show (patch, cenas, músicas, ajustes) fica em `~/Library/Application Support/MI Stage Designer/show/`. O menu **Show → Mostrar a pasta do show no Finder** abre a pasta. Na primeira vez, o app começa com o show que estava em `data/` quando ele foi gerado.

Rodando do projeto (`npm run app`), o app usa o `data/` do projeto.

### Levar o show pra outro Mac

Em **Ajustes → Levar o show**:

- **Exportar show** gera um arquivo `.mishow` com patch, cenas, luz e telão das músicas, setlist, cores, presets, letras, áudios e mídias. Ficam de fora a IA das letras e os MP4 exportados.
- **Importar show** mostra o que tem no arquivo, pede confirmação, guarda o show atual em `backups/` (na pasta do show) e troca tudo. Pra voltar, é só importar o backup. Não importa com o Reaper tocando.
- A porta DMX, a ligação com o Reaper e o código do painel são de cada computador e não mudam. Os botões do controlador MIDI vêm do arquivo, se ele tiver algum.
- **Conferir com o Reaper** lista as músicas e partes programadas que não existem no projeto aberto. A ligação é pelo GUID (mesmo `.RPP`) ou, em outro projeto, pelo nome da região e da parte.

O `.mishow` é um `.tar.gz` comum (`lib/pacote.mjs`). O passo a passo completo, com os dois apps, vem a seguir.

<!-- kit:começo -->
## Passo a passo: o show em outro Mac

O outro Mac precisa de chip Apple (M1 ou mais novo), macOS 13 ou mais novo e Reaper 7 instalado.

### 1. Neste Mac, junta quatro coisas num pendrive (ou AirDrop)

1. **O kit** (`Kit MI Show.zip`), com os dois apps e o instalador. No Terminal, `cd ~/DEV/mi-stage-designer && npm run kit`; ele sai na pasta `dist/`.
2. **O show:** no Stage Designer, *Ajustes → Levar o show → Exportar show*. Sai um arquivo `.mishow`.
3. **O projeto do Reaper com os áudios:** *File → Save project as*, marcando a opção de copiar as mídias pra pasta do projeto. Leva a pasta inteira. O setlist do MI Playback vai dentro do projeto.
4. **A interface DMX e o cabo do telão.**

### 2. No outro Mac, instala

1. Abre o Reaper uma vez e fecha.
2. Descompacta o kit e dá duplo clique em `instalar.command`. Se o Mac bloquear: *Ajustes do Sistema → Privacidade e Segurança → Abrir Mesmo Assim*.
3. Ele instala o Stage Designer e o MI Playback e, no fim, diz o que falta. Se faltar o ReaPack ou o ReaImGui, os passos 1 e 2 de `mi-playback-manager/INSTALAR-MAC.md` mostram como instalar.

Pra ver de novo o que falta, sem instalar nada: `bash instalar.command --conferir`.

### 3. Cria a porta MIDI (uma vez só)

1. Abre o app *Configuração de Áudio e MIDI* → menu *Janela → Mostrar Estúdio MIDI* → duplo clique em *Driver IAC*.
2. Marca *Dispositivo está online* e, em *Portas*, adiciona uma com o nome exato **MI Show**.

### 4. Ajusta o Reaper (uma vez só)

1. *Settings → MIDI*: habilita a **saída** MI Show com *Send clock/SPP*. A **entrada** MI Show fica desligada.
2. *Settings → Control/OSC/web → Add → Web browser interface*: porta **8080**, com usuário e senha.
3. *Settings → Audio → Device*: escolhe a placa de som desse Mac.

### 5. Traz o show

1. Abre o projeto do show no Reaper e a janela do MI Playback Manager. Confere as saídas de áudio das tracks: a placa pode ser outra.
2. Abre o Stage Designer. Se o Mac bloquear, é o mesmo *Abrir Mesmo Assim*.
3. *Ajustes → Importar show* e escolhe o `.mishow`. O show que estava ali vira um backup.
4. Em *Ajustes*, escolhe a interface DMX e digita o usuário e a senha do Reaper. Esses ajustes são de cada Mac e não vão no arquivo.
5. *Show → Tela do telão*: escolhe a tela certa.

### 6. Confere antes do show

- *Ajustes → Conferir com o Reaper* não pode listar nada faltando.
- No alto da tela, Reaper e DMX ligados.
- *Patch → Montagem do palco*: clica em cada ribalta e vê se a certa pisca.
- Toca uma música inteira e uma emenda, com as ribaltas e o telão ligados.

### Depois

Os dois Macs não ficam sincronizados. Mudou a luz em um, exporta e importa de novo no outro: o importar troca o show inteiro. Pra atualizar os apps, monta outro kit e roda o `instalar.command` dele; o show de cada Mac continua.
<!-- kit:fim -->

### Mudar o app

O código continua aqui em `~/DEV/mi-stage-designer`. O `.app` é só ele empacotado:

```bash
cd ~/DEV/mi-stage-designer
npm install          # só na primeira vez (baixa o Electron)
npm run app          # abre a versão do projeto, pra testar as mudanças
npm run instalar     # gera o .app de novo e troca o que está em /Applications
```

Fecha o app instalado antes de rodar o `npm run app` (só abre uma cópia). Gerar o app de novo **não mexe no show** guardado no Application Support.

### Modo navegador (opcional)

`npm start` (ou duplo clique em `Iniciar MI Stage Designer.command`) sobe só o servidor; abre `http://127.0.0.1:4322` no **Chrome**. Serve pra quem quiser usar sem o app. Não abre junto com o app (a interface DMX é de um só).

A saída DMX (`native/dmxout`) é compilada pelo `clang` das Command Line Tools (`xcode-select --install`).

## O fluxo

1. **Patch:** cadastra os refletores, o perfil de cada um (quantos canais e em que ordem), o endereço DMX e o grupo (Frente, Fundo, Ribalta…). Vem um exemplo pronto pra apagar ou ajustar. Se o perfil do seu refletor não estiver nos genéricos, copia um parecido e ajusta pelo manual dele.
2. **Cenas:** cada cena tem camadas; cada camada acende um grupo com um efeito e as cores da identidade. A ordem da lista é a ordem dos botões no palco (teclas `1` a `0`).
3. **Músicas:** com o MI Playback Manager aberto, o setlist dele aparece aqui sozinho, na mesma ordem, com BPM, duração e o aviso *Sem luz* no que falta programar. A ordem e as músicas só mudam no MI Playback; as cues são daqui e ficam presas à música (pelo identificador da região): reordenar, trocar de setlist ou renomear a região não apaga a luz. Quem sai do setlist vai pra *Fora do setlist*, com as cues. O BPM acompanha o Reaper até você mudar ele aqui. *Sincronizar* busca o setlist na hora e avisa se o MI Playback não responder. Sem o MI Playback, *Do Reaper* cria as músicas a partir das regiões.
4. **Linha do tempo:** clica na música. Ela abre na tela de show, com as partes, os compassos e o BPM do Reaper (veja abaixo); você escolhe a luz e o telão de cada parte e põe os acentos.
5. **No show:** modo **Automático**. O Reaper toca, cada região puxa a sua música e a luz e o telão entram sozinhos, no tempo dela. Trecho sem luz programada fica sem cena.

## Tela de show

É a tela que abre com o app.

- **No alto:** música, parte, compasso, o que vem a seguir, tempo e quanto falta. Os avisos (Reaper desconectado, DMX com erro, blackout ligado, janela do telão fechada) aparecem ali.
- **Setlist:** à esquerda. A tela segue sozinha a música que toca. Clicar noutra abre ela pra preparar, sem mexer no que está no ar; *← No ar* volta.
- **Ajustar tocando:** clica numa parte ou num bloco. A música continua e o cursor não pula; o que está no ar só muda se você editar o trecho que está tocando. `Esc` ou *Fechar edição* volta pra operação.
- **Na mão:** os botões de cena, telão, GO, flash e strobo ficam no **Manual** (e aparecem no *Gravar*); no Automático a tela é só da programação, e as teclas continuam valendo. Tocando no Automático, uma cena ou um visual do telão escolhido na mão vale até a próxima troca programada, e o programa volta sozinho. *Guardar nessa parte* põe no programa; *Soltar* volta na hora. O *GO* adianta a próxima luz. Pra segurar de vez, aperta **Manual** (`A` volta pro Automático).
- **Parado:** uma cena na mão fica até o próximo play.

### Tocar o Reaper daqui

Os botões do alto da tela de show mandam no MI Playback: **anterior**, **do começo**, **Play / Pausar / Continuar**, **parar** e **próxima**. O setlist, as emendas e o loop continuam com ele. Tocando, *anterior* e *próxima* mudam só qual vem depois.

Com tudo parado, clicar numa música do setlist já deixa ela pronta no Reaper. Tocando ou pausado, clicar só abre a música pra ver; pra mexer no show tem o botão **Tocar em seguida** (ou **Deixar pronta**, na pausa).

Precisa da janela do MI Playback aberta, com a MI Show, e da interface web do Reaper ligada (veja *Ligar o Reaper*). Se faltar algo, os botões ficam apagados e dizem o quê. O `Espaço` também toca, pausa e continua; pra ele voltar a adiantar a cue, troca **Espaço: Playback / Cue** na barra de cima. `GO` e `Voltar` são só da luz. Os botões só funcionam no próprio Mac, não pelo iPad.

### Montagem do palco

No **Patch**, o card *Montagem do palco* diz em que torre e em que altura fica cada refletor, e o preview da luz passa a mostrar o palco como a plateia vê. *Montar em torres de 2* monta na ordem do patch (a primeira dupla na direita, debaixo pra cima); depois é clicar num refletor e no lugar novo. Muda só o desenho: endereços, grupos, cenas e a ordem dos efeitos continuam iguais.

## Linha do tempo

**No Reaper:** um *marker* no começo de cada parte, dentro da região da música. `Shift + M` cria o marker e já pede o nome: `Intro`, `Verso`, `Refrão 1`, `Refrão 2`… Nomes iguais, com ou sem número, são a mesma parte. Com o MI Playback aberto, elas aparecem aqui sozinhas; *Ler do Reaper*, na linha do tempo, busca na hora e diz o que mudou. Markers que começam com `!` ou `=` (ações e início/fim do render) são ignorados.

- **Luz da parte:** clica na parte e escolhe a cena (ou teclas `1` a `0`). *Valer pras N partes* aplica nas outras de mesmo nome. Sem cena, a parte segue com a luz de antes.
- **Trocar no meio:** clique duplo na faixa Luz, ou *Trocar a luz no cursor*. Arrasta o começo do bloco pra mudar de lugar.
- **Telão da parte:** com a parte selecionada, escolhe do lado da luz: um preset, uma das 16 cenas, imagem ou vídeo (*Trazer arquivo*) ou preto. A prévia do telão fica ao lado dos refletores. Trocar no meio, arrastar, repetir nas partes iguais e desfazer funcionam como na luz.
- **Ajustar o telão:** cores, logo, velocidade (em batidas) e intensidade daquela parte. O preset original não muda; *Guardar preset* cria outro. Na imagem e no vídeo: tela cheia, quanto escurece atrás da letra, **Movimento** (deriva lenta, aproximar, afastar, pulsa na batida ou glitch na batida; imagem nova já entra com deriva) e **Cena por cima** (a cena da parte desenhada sobre a imagem, clareando: chuva, partículas e ondas passam por cima da capa). O vídeo entra do começo, sem som, e repete.
- **Letra:** mostra onde cada linha entra. Clicar abre a letra na aba Letras.
- **Acentos:** flash, blackout e strobo por cima da luz (o telão não muda). Escolhe o tipo ao lado do nome da faixa e clica na faixa. Arrasta pra mover; a duração fica no painel, nos botões ou no campo de tamanho. O clique gruda no começo da parte ou do compasso; com `Shift`, encaixa em 1/4 de batida.
- **Tamanho:** com um acento, uma luz ou um telão selecionado, digita o número e escolhe *compassos* ou *batidas* (aceita 1,5). Na luz e no telão, que duram até a próxima troca: encurtar faz voltar o que estava antes (ou *Sem luz*, se não havia nada); aumentar empurra a próxima troca e tira as que ficarem no meio.
- **Com som:** com tudo parado ou pausado, clicar na linha do tempo (ou andar com as setas) leva o cursor do Reaper pro mesmo ponto, e mexer no cursor do Reaper traz o daqui. O botão *Tocar* (ou `Espaço`) toca o VS dali; de novo, para. Com o Reaper tocando, o clique só marca o ponto: *Tocar daqui* pula pra ele (o som corta por um instante). Se o play veio do Reaper ou dos botões do show, o `Espaço` pausa em vez de parar. Precisa do MI Playback aberto e da interface web do Reaper, e a música tem que estar no setlist.
- **Prévia:** o botão *Prévia* toca dali só a luz e o telão, sem o Reaper (e sem som). Abrindo pela aba Músicas com o Reaper parado, a luz já vai pro ponto em que você clica. A luz sai também pelo DMX. O Reaper tocando, o GO ou o Automático tiram a prévia do ar.
- **Gravar:** com o Reaper ou a prévia tocando, cada cena, visual do telão, flash, strobo ou blackout que você tocar entra na batida mais próxima.
- **Apagar:** `Delete` (ou *Apagar*) deixa um espaço vazio no lugar: sem luz, ou o visual da música no telão, até a próxima troca. *Limpar* faz isso com a parte inteira. Pra preencher, clica no espaço e escolhe outra cena, ou *Continuar a luz de antes*.
- `←` `→` andam uma batida (com `Shift`, um compasso), `Delete` apaga, `⌘Z` desfaz, `⌘` + rolagem aproxima.

**Mudança de compasso e de BPM:** vale a do Reaper, inclusive no meio da música e gradual. A luz é guardada em batidas e presa à parte: mudar o BPM, mover ou renomear o marker não desfaz nada. Marker apagado: a luz fica onde estava. Efeitos de 1 compasso ou mais contam o compasso de verdade (num 5/4, 5 batidas).

Nos acentos programados, o master, o blackout e o flash da mão ganham sempre.

**Quem manda no telão:** a troca da linha do tempo que vale naquele ponto. Antes da primeira, vale o visual da música (aba Letras). Escolher um preset na mão, no Mac ou no iPad, vale até a próxima troca. O vínculo *cena de luz → preset* (aba Visual) só age nas músicas sem nada na faixa Telão. A prévia não muda o visual do show: ao fechar, ele volta como estava.

## Efeitos

Todos andam no tempo da música (BPM da música no Reaper, ou o tap quando ele está parado). São 15, em quatro grupos:

| Grupo | Efeito | O que faz |
|---|---|---|
| Básicos | Fixo | Cor parada |
| | Respirar | Sobe e desce devagar |
| | Pulso | Acende na batida e apaga |
| | Strobo | Pisca no tempo (1/16, 1/8…) |
| Movimento | Perseguição | A luz corre pelas células (ida, volta ou vai e vem, com rastro) |
| | Encher | Acende uma célula por vez até encher, depois esvazia |
| | Alternar | Par e ímpar trocam de cor na batida |
| | Onda de cor | Passa de uma cor pra outra, defasada entre as células |
| Várias cores | Ciclo de cores | Passa pelas cores da lista, uma de cada vez (corte seco ou passagem suave) |
| | Gradiente | As cores da lista espalhadas pelas células, andando (ou parado) |
| | Cores sorteadas | Cada célula pega uma cor da lista a cada ciclo |
| | Arco-íris | Todas as cores, girando (com saturação ajustável) |
| Textura | Faíscas | Células aleatórias piscam |
| | Tremular | Oscila sem parar, como vela ou fogo (uma ou duas cores) |
| | Relâmpago | Clarões soltos, como raio |

Opções que valem pra quase todos: **ritmo** (1/16 até 8 compassos por ciclo; *Parado* no gradiente e no arco-íris), **ordem** (em fila ou do centro pras pontas), **cada célula é um** segmento da ribalta ou o refletor inteiro, e **intensidade**. Quando duas camadas pegam o mesmo refletor, ganha a de baixo.

## Cores

No editor da camada, os chips em cima escolhem **qual cor** você está editando (A e Fundo, ou 1, 2, 3… nos efeitos de várias cores, até 8, com ‹ › pra mudar a ordem). Embaixo, a cor sai de:

- **Manual:** as cores do guia (Diagnóstico, Anedonia, Omissão, Ouro na mata, Ocre, Terracota, Mata, Verde profundo), mais o branco e o apagado.
- **Palco:** cores clássicas saturadas (vermelho, laranja, âmbar, amarelo, verde, ciano, azul, azul congo, roxo, magenta, rosa, branco quente e frio).
- **Suas cores:** a sua paleta, com nome. O **+** ao lado do código guarda a cor atual nela; a lista fica no fim da aba Cenas. **Mudar uma cor da paleta muda também nas cenas que usam ela.**
- **Qualquer cor:** o seletor do Mac (o círculo grande) ou o código digitado: `#e8e3d1`, `e8e3d1`, `#abc`, `rgb(232, 227, 209)` ou `232 227 209`.

Na luz, a cor define o **tom** e a intensidade define o **brilho**: toda cor vai pro refletor no brilho máximo, então o navy da Omissão vira um azul de palco, e não um quase apagado. A bolinha **na luz** mostra como a cor sai no refletor. O branco (W) e o âmbar (A) dos refletores RGBW/RGBWA são calculados sozinhos a partir da cor; nas ribaltas W08 (só RGB), os brancos e cremes saem da mistura de R, G e B.

## Painel ao vivo (iPad, celular)

Pra operar a luz na mão, do palco ou da mesa: botão **Painel** na barra de cima (ou ⌘P no app), ou pelo **iPad/celular na mesma Wi-Fi**.

- **Cenas:** toca qualquer cena.
- **Ajuste ao vivo:** escolhe *onde* (Todos, um grupo ou uma ribalta) e toca numa **cor** (Cor 1 ou Cor 2/fundo), num **efeito**, no **ritmo** ou na **intensidade**. Entra **por cima** da cena que está rodando, só ali (um pontinho marca onde tem ajuste). *Soltar este* / *Soltar tudo* voltam pra cena; tocar uma cena também solta. *Salvar como cena* transforma o que está no ar (cena + ajustes) numa cena nova.
- **Botões gerais:** GO, Voltar, Flash e Strobo (enquanto segura), Blackout, Soltar tudo, Master (fader), Tap, Automático/Manual.

**No iPad:** em *Ajustes → Painel ao vivo* aparecem o **código**, os endereços e um **QR code**. Aponta a câmera do iPad pro QR (já entra com o código) ou abre o endereço no Safari e digita o código. Pra virar app: *Compartilhar → Adicionar à Tela de Início*. No show, deixa o iPad com o *Bloqueio Automático* em *Nunca*.

**Segurança:** só este Mac e quem tem o código controlam a luz. *Trocar código* desconecta os aparelhos; desmarcar *Deixar abrir pela rede Wi-Fi* fecha o acesso de fora. Se o macOS perguntar se o app pode aceitar conexões da rede, é *Permitir* (senão o iPad não acha o Mac). O endereço com IP pode mudar quando o Mac troca de rede: o QR de Ajustes sempre mostra o atual.

## Atalhos (palco)

| Tecla | O que faz |
|---|---|
| `1`–`9`, `0` | toca a cena (editando, troca a luz do que está selecionado; com *Gravar* e o Reaper tocando, grava a cue) |
| `Espaço` | play / pause do playback no Reaper (ou GO, com *Espaço: Cue*) |
| `→` | GO: próxima cue da música |
| `←` | cue anterior |
| `F` (segurando) | flash |
| `S` (segurando) | strobo |
| `B` | blackout |
| `T` | tap tempo |
| `A` | volta pro automático |

## Controlador MIDI

Em **Ajustes → Controlador MIDI**: escolhe a ação (uma cena, GO, voltar, blackout, flash, strobo, tap, automático ou master), clica em *Aprender* e aperta o pad/tecla/pedal (ou mexe no fader, pro master). Funciona com qualquer controlador USB-MIDI, com a página aberta no Chrome.

## Ligar o Reaper (uma vez)

**Pela MI Show (MIDI), com o MI Playback Manager aberto.** É o jeito principal: o Reaper manda o clock e o MI Playback conta a música, a próxima e a pausa.

1. *Configuração de Áudio e MIDI → Estúdio MIDI → Driver IAC*: cria a porta **MI Show**.
2. Reaper, *Preferences → MIDI Devices*: saída MI Show habilitada com *Send clock/SPP*; entrada MI Show desligada.

Parou ou pausou, a luz **apaga** (ou entra a cena escolhida em **Ajustes → No show → Luz quando o show para**); no play ela volta sozinha. O telão apaga junto, ou mostra o que estiver em **Telão quando o show para**, ali do lado: um preset, uma imagem ou um vídeo em loop, sem letra. Entra sozinho na parada, sai no play e não aparece nas emendas; um visual escolhido na mão entra por cima. Dá pra manter os dois na pausa, no mesmo lugar. Antes do primeiro play o telão mostra o visual normal, e se a conexão com o Reaper cair tudo fica como estava. O status e o liga/desliga ficam em **Ajustes → Reaper**.

**Pela interface web, de reserva.** Entra sozinha quando o MI Playback não está aberto (aqui pausa e parada são iguais). Ela também é quem manda o play e a posição a partir da aba Letras. *Preferences → Control/OSC/web → Add → Web browser interface*, porta 8080. Vale pôr usuário e senha (sem eles, quem estiver no mesmo Wi-Fi mexe no Reaper) e digitar os mesmos em **Ajustes → Reaper**; ficam só neste Mac, em `acesso-reaper.json` (é a mesma configuração do MI Visual Studio, e os dois funcionam juntos). Cada música do show é uma **região** com o nome dela. As cues contam a partir do começo da região; se a primeira batida não cai bem no começo, ajusta o *Tempo 1* da música.

## Interface DMX (Enttec Open DMX)

A Open DMX não tem processador: é um conversor USB-serial (chip FTDI), e quem monta o sinal DMX quadro a quadro é o computador. Quem faz isso é o `native/dmxout.c` (BREAK, MAB e os 512 canais a 250000 baud, ~40 quadros por segundo).

- O macOS reconhece o FTDI sozinho; a interface aparece como `cu.usbserial-…`. Em **Ajustes**, *Automático* pega a primeira que achar.
- Pode plugar e tirar com o app aberto: ele reconecta sozinho.
- Sem interface, tudo funciona igual e a luz aparece só no palco da tela (simulação).
- Se a interface aparece como “mandando” mas os refletores não respondem, liga *Outro jeito de fazer o BREAK* nos Ajustes (alguns clones precisam).
- Os refletores precisam estar em **modo DMX** (no display: `A001`, `d001`…), com o número de canais igual ao do perfil.

## Estrutura

```
electron/main.mjs     o app: janela, menu, confirmação ao fechar, sobe o servidor por dentro
build/                ícone do app (icone.svg → icon.icns com npm run build:icone)
server.mjs            modo navegador (npm start)
lib/servidor.mjs      servidor local: guarda o show, API, ao vivo (SSE), serve a tela
lib/motor.mjs         motor de luz: 40 quadros/s, cenas, fades, cues, master/blackout/flash/strobo
lib/dmx.mjs           cuida do native/dmxout: acha a interface, reconecta
lib/fonte-show.mjs    escolhe de onde vem o show: MI Show (MIDI) ou interface web
lib/midi-show.mjs     lê a MI Show: clock, SPP e as mensagens do MI Playback
lib/repertorio.mjs    o setlist do MI Playback vira o repertório (nunca apaga música nem cue)
lib/reaper.mjs        lê posição e regiões da interface web do Reaper (~20×/s)
lib/dados.mjs         lê, valida e grava data/*.json (exemplo na primeira vez)
native/midiin.c       entrada MIDI (CoreMIDI)
native/midiout.c      saída MIDI (CoreMIDI), para a pedaleira
lib/sequencia-pedaleira.mjs  o que mandar pra pedaleira, e quando
lib/pedaleira.mjs     liga a sequência na saída MIDI, com a reserva
public/pedaleira.js   faixas Patch e Toques, nomes e situação da saída
public/painel-pedaleira.js   patch atual e troca na mão, na tela de show
public/ajustes-pedaleira.js  saída MIDI e lista de presets, em Ajustes
scripts/espiar-midi.mjs  mostra o que chega na MI Show (npm run espiar-midi)
native/dmxout.c       saída Open DMX (FTDI) no macOS; recebe os 512 canais pelo stdin
public/comum.js       perfis, cores, efeitos e a conta cena → DMX (servidor e tela usam o mesmo)
public/app.js         tela: palco, botoeira, barra ao vivo, teclado
public/aba-*.js       abas Show, Cenas, Músicas, Patch, Ajustes
public/midi.js        controlador MIDI (Web MIDI)
public/painel.*       painel ao vivo (iPad, celular, janela do app)
public/vendor/        qrcode.mjs (QR code do painel, MIT)
public/styles.css     tokens e componentes da identidade (iguais aos do mi-visual-studio)
data/patch.json       refletores, grupos e perfis
data/cenas.json       cenas (a ordem é a da botoeira)
data/musicas.json     repertório e cues
data/setlist.json     o último setlist recebido do MI Playback
data/ajustes.json     interface DMX, Reaper, cena de espera, mapa MIDI
data/cores.json       a sua paleta de cores
```

O motor roda no **servidor**, não no navegador: assim a luz não engasga se a aba do Chrome ficar em segundo plano. A tela só mostra e manda comandos.

## Identidade visual

Segue o guia em `~/memorias-idoneas-identidade/GUIA-DE-IDENTIDADE.md`, com os mesmos tokens e componentes do `mi-visual-studio`: fundo Funeral, texto Diagnóstico, rótulos em Avant Garde Demi caixa alta, títulos com letras misturadas e destaque por inversão creme/preto.

> ⚠️ **Licença da fonte:** a ITC Avant Garde é comercial. Aqui ela só roda localmente, para uso da banda.
