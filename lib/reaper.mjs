// Reaper pela interface web (Preferences → Control/OSC/web → Web browser interface),
// do mesmo jeito que o mi-visual-studio. Só 127.0.0.1.
// Pergunta a posição ~20 vezes por segundo e, entre uma resposta e outra,
// anda o relógio sozinho enquanto o Reaper toca.

export function criarReaper(inicial = {}, acessoInicial = null) {
  const estado = {
    conectado: false,
    erro: null,
    tocando: false,
    posicao: 0,
    regioes: []
  };
  let config = { ativo: inicial.ativo !== false, porta: Number(inicial.porta) || 8080 };
  let acesso = acessoInicial; // { usuario, senha } da interface web, se ela tiver
  let lidoEm = 0; // performance.now() da última posição
  let regioesEm = 0;
  let parado = false;
  let timer = null;

  async function pedir(comandos, timeoutMs = 400, com = acesso) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(`http://127.0.0.1:${config.porta}/_/${comandos}`, {
        signal: ctrl.signal,
        headers: com ? { Authorization: `Basic ${Buffer.from(`${com.usuario}:${com.senha}`).toString('base64')}` } : {}
      });
      if (r.status === 401) {
        throw Object.assign(new Error(com ? 'O Reaper não aceitou o usuário e a senha. Confere em Ajustes → Reaper.' : 'O Reaper pede usuário e senha. Digita em Ajustes → Reaper.'), { recusou: true });
      }
      if (!r.ok) throw new Error(`O Reaper respondeu ${r.status}.`);
      return await r.text();
    } finally {
      clearTimeout(t);
    }
  }

  async function ler() {
    const precisaRegioes = Date.now() - regioesEm > 1000;
    const texto = await pedir(precisaRegioes ? 'TRANSPORT;REGION' : 'TRANSPORT');
    let transporte = null;
    const regioes = [];
    for (const linha of texto.split('\n')) {
      const tok = linha.split('\t');
      if (tok[0] === 'TRANSPORT') {
        transporte = { playstate: Number(tok[1]) || 0, posicao: Number(tok[2]) || 0 };
      } else if (tok[0] === 'REGION') {
        const inicio = Number(tok[3]);
        const fim = Number(tok[4]);
        if (Number.isFinite(inicio) && Number.isFinite(fim)) regioes.push({ nome: tok[1] || `Região ${tok[2]}`, id: tok[2], inicio, fim });
      }
    }
    if (!transporte) throw new Error('Isso não parece a interface web do Reaper.');
    estado.conectado = true;
    estado.erro = null;
    estado.recusou = false;
    estado.tocando = transporte.playstate === 1 || transporte.playstate === 5;
    estado.posicao = transporte.posicao;
    lidoEm = performance.now();
    if (precisaRegioes) {
      estado.regioes = regioes.sort((a, b) => a.inicio - b.inicio);
      regioesEm = Date.now();
    }
  }

  async function ciclo() {
    if (parado) return;
    let espera = 50;
    if (!config.ativo) {
      Object.assign(estado, { conectado: false, tocando: false, erro: null });
      espera = 1000;
    } else {
      try {
        await ler();
      } catch (err) {
        estado.conectado = false;
        estado.tocando = false;
        estado.recusou = Boolean(err.recusou);
        estado.erro = err.name === 'AbortError' || err.cause?.code === 'ECONNREFUSED'
          ? `Nada respondendo na porta ${config.porta}.`
          : err.message;
        espera = 1000;
      }
    }
    timer = setTimeout(ciclo, espera);
  }
  ciclo();

  return {
    estado,
    async comando(body) {
      const cmds = [];
      if (body.pos !== null && body.pos !== undefined && Number.isFinite(Number(body.pos))) {
        cmds.push(`SET/POS/${Math.max(0, Number(body.pos)).toFixed(3)}`);
      }
      if (body.acao === 'tocar') cmds.push('1007');
      else if (body.acao === 'parar') cmds.push('1016');
      if (!cmds.length) throw Object.assign(new Error('Comando vazio'), { status: 400 });
      await pedir(cmds.join(';'), 800);
    },
    temAcesso: () => Boolean(acesso),
    /** Troca o usuário e a senha. Recusados pelo Reaper, ficam os de antes. Devolve false se ele não respondeu. */
    async trocarAcesso(novo) {
      let respondeu = true;
      try { await pedir('TRANSPORT', 1500, novo); }
      catch (err) {
        if (err.recusou && novo) throw Object.assign(err, { message: 'O Reaper não aceitou esse usuário e senha.', status: 400 });
        respondeu = Boolean(err.recusou);
      }
      acesso = novo;
      return respondeu;
    },
    /** Põe um comando na fila do MI Playback (lib/comando.lua de lá). */
    comandoPlayback: cmd => pedir(`SET/EXTSTATE/MI_PLAYBACK/cmd/${cmd}`, 800),
    configurar(novo) {
      config = { ativo: novo.ativo !== false, porta: Number(novo.porta) || 8080 };
      regioesEm = 0;
    },
    /** Posição agora, contando o tempo desde a última resposta (se estiver tocando). */
    posicaoAgora() {
      if (!estado.conectado) return 0;
      if (!estado.tocando) return estado.posicao;
      return estado.posicao + Math.min(0.5, (performance.now() - lidoEm) / 1000);
    },
    regiaoEm(pos) {
      return estado.regioes.find(r => pos >= r.inicio && pos < r.fim) || null;
    },
    parar() {
      parado = true;
      clearTimeout(timer);
    }
  };
}
