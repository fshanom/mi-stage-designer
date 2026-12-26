// A pedaleira no show: liga a sequência (o que mandar) na saída MIDI (por onde), com a reserva.
// Só uma saída manda por vez. "Mandado" não é "trocou": a GP-200 não confirma nada.
import * as gp from '../public/gp200.js';
import { criarSaidaMidi } from './saida-midi.mjs';
import { criarSequencia, trocaEm } from './sequencia-pedaleira.mjs';

const TOLERANCIA = 0.5; // s sem a principal até passar para a reserva

export function criarPedaleira({ nativeDir, presets, abrir = criarSaidaMidi }) {
  const seq = criarSequencia();
  const saidas = { principal: null, reserva: null };
  let cfg = { ativa: false, saida: null, reserva: null };
  let emUso = 'principal';
  let falta = null;       // desde quando a que está em uso não aparece
  let valendo = false;    // estava mandando no quadro anterior
  let ouvir = false;      // a prévia da linha do tempo também manda (começa desligado)
  let naMao = null;       // preset escolhido na mão, até a próxima troca programada
  let ultimoMandado = null;
  let avisou = null;

  const aberta = qual => Boolean(saidas[qual]?.estado.ligada);

  function usar(qual) {
    if (emUso === qual) return;
    saidas[emUso]?.limpar();
    emUso = qual;
    falta = null;
    seq.reafirmar();
  }

  function escolher(t, tocando) {
    if (!aberta(emUso)) {
      if (falta === null) falta = t;
      const outra = emUso === 'principal' ? 'reserva' : 'principal';
      if (t - falta >= TOLERANCIA && aberta(outra)) usar(outra);
    } else {
      if (falta !== null) seq.reafirmar(); // sumiu e voltou: o que saiu nesse meio se perdeu
      falta = null;
      // Volta sozinha para a principal só com o show parado: no meio da música, ficaria alternando
      if (emUso === 'reserva' && !tocando && aberta('principal')) usar('principal');
    }
    return aberta(emUso);
  }

  function mandar(mensagens, t) {
    // Uma mensagem por vez, cada uma na sua hora
    for (const m of mensagens) if (!saidas[emUso].enviar([m.bytes], (m.em - t) * 1000)) return false;
    return true;
  }

  function quadro(e) {
    const tocando = Boolean(e.tocando && (!e.previa || ouvir));
    const pode = cfg.ativa && Boolean(cfg.saida || cfg.reserva) && escolher(e.t, tocando);
    if (!pode) {
      if (valendo) { saidas[emUso]?.limpar(); seq.reafirmar(); }
      valendo = false;
      return;
    }
    valendo = true;
    const r = seq.quadro({ ...e, tocando }, {
      presets: new Map(presets().map(p => [p.id, p])), canal: cfg.canal, espera: cfg.espera / 1000,
      antecipacao: (emUso === 'principal' ? cfg.antecipacao : cfg.antecipacaoReserva) / 1000
    });
    if (r.limpar) saidas[emUso].limpar();
    if (!r.mensagens.length) return;
    if (r.mensagens.some(m => (m.bytes[0] & 0xf0) === 0xc0)) { naMao = null; ultimoMandado = seq.preset; }
    mandar(r.mensagens, e.t);
  }

  function agora(mensagens) {
    // Sem automação ligada também vale: é a mão
    const qual = [emUso, 'principal', 'reserva'].find(aberta);
    if (!qual || !saidas[qual].enviar(mensagens)) throw Object.assign(new Error('A saída da pedaleira não está ligada. Vê em Ajustes.'), { status: 409 });
  }

  return {
    configurar(novo) {
      const antes = cfg;
      cfg = { ...novo };
      for (const [qual, porta] of [['principal', cfg.saida], ['reserva', cfg.reserva]]) {
        if ((saidas[qual]?.estado.porta ?? null) === porta) continue;
        saidas[qual]?.limpar();
        saidas[qual]?.parar();
        saidas[qual] = porta ? abrir(nativeDir, porta) : null;
        if (qual === emUso) { emUso = 'principal'; falta = null; }
        seq.reafirmar();
      }
      if (antes.canal !== undefined && antes.canal !== cfg.canal) seq.reafirmar();
    },
    /** A cada quadro do motor. Erro aqui nunca chega na luz. */
    quadro(e) {
      try { quadro(e); avisou = null; } catch (err) {
        if (avisou !== err.message) console.error('[pedaleira]', err);
        avisou = err.message;
      }
    },
    acao(a) {
      const erro = (msg, status = 400) => { throw Object.assign(new Error(msg), { status }); };
      switch (a?.tipo) {
        case 'patch': {
          const p = presets().find(x => x.id === a.id) || erro('Preset não encontrado', 404);
          if (!p.patch) erro('Esse preset está sem o patch da pedaleira.');
          agora(gp.trocarPatch(p.patch, cfg.canal));
          naMao = ultimoMandado = p.id;
          break;
        }
        case 'afinador': agora(gp.afinador(Boolean(a.valor), cfg.canal)); break;
        case 'ouvir': ouvir = Boolean(a.valor); break;
        case 'principal':
          if (!aberta('principal')) erro('A saída principal não está ligada.', 409);
          usar('principal');
          break;
        default: erro('Ação desconhecida');
      }
      return {};
    },
    publico({ musica, seg } = {}) {
      const s = saidas[emUso]?.estado;
      const proxima = musica && Number.isFinite(seg) ? musica.patches.find(p => p.preset && p.tempo > seg + 0.002) : null;
      return {
        ativa: cfg.ativa, saida: cfg.saida || cfg.reserva ? s?.porta ?? null : null, emUso, ligada: aberta(emUso),
        erro: avisou || (cfg.saida || cfg.reserva ? s?.erro ?? null : null),
        preset: ultimoMandado, naMao: Boolean(naMao), proximo: proxima?.preset ?? null,
        programado: musica && Number.isFinite(seg) ? trocaEm(musica, seg)?.preset ?? null : null, ouvir
      };
    },
    async parar() { await Promise.all(Object.values(saidas).map(s => s?.parar())); }
  };
}
