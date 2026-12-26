// O que mandar para a pedaleira, e quando. Só a lógica: recebe onde o show está e devolve mensagens com hora.
// Não sabe de porta MIDI nem de relógio (testável). Quem liga na saída é o pedaleira.mjs.
//
// Tocando: cada troca sai na hora dela, menos a antecipação. Pulo, loop ou play: manda o que vale ali, uma vez.
// Parou ou pausou: a pedaleira fica como está; parado numa música, o patch dela entra depois de ESPERA_PARADO.
import * as gp from '../public/gp200.js';
import { FOLGA_SEG } from '../public/mapa.js';

const JANELA = 0.04;        // s: olha até aqui à frente (o quadro é de 25 ms e pode atrasar)
const PULO = 0.15;          // s: andou diferente disso = pulou de lugar (a tremida do clock fica abaixo)
const PASSO = 0.05;         // s entre os números de um valor que anda (20 por segundo)
const ESPERA_PARADO = 3;    // s parado até carregar o patch dali, pra não cortar o acorde final
const SOLUCO = 1;           // s: parou e voltou antes disso no mesmo lugar = soluço da conexão, não um play novo

const chaveDe = t => `${t.tipo}:${t.alvo}`;

function bytesDe(chave, v, canal) {
  if (chave === 'bpm') return gp.bpm(v, canal);
  const [tipo, alvo] = chave.split(':');
  if (tipo === 'ctrl') return gp.ctrl(alvo, v, canal);
  if (tipo === 'modulo') return gp.modulo(alvo, v, canal);
  return gp.valor(alvo, v, canal);
}

/** O preset programado que vale em seg (null = nenhum ainda, ou um trecho que não manda nada). */
export const trocaEm = (musica, seg) => musica.patches.filter(p => p.tempo <= seg + FOLGA_SEG).at(-1) || null;

export function criarSequencia() {
  let cfg = null;             // { presets: Map, canal, antecipacao (s), espera (s) }
  let saida = [];             // as mensagens deste quadro: { em, bytes }
  let programado = null;      // { id, em }: o último preset que mandamos
  let mexidos = new Map();    // chave → { valor, em, solto }: o que mandamos depois dele
  let livreEm = -Infinity;    // antes disso a pedaleira ainda está carregando o patch
  let pendente = -Infinity;   // a hora da última mensagem agendada
  let antes = null;           // { t, id, seg } do quadro anterior, tocando
  let cursor = 0;             // até onde a música já foi mandada
  let adiantou = null;        // { id, ate }: a próxima, já começada antes da emenda
  let parou = null;           // { t, id, seg }
  let parado = null;          // { id, desde }: o preset esperando o show ficar parado
  let forcar = true;

  const por = (msgs, em) => { for (const bytes of msgs) saida.push({ em, bytes }); pendente = Math.max(pendente, em); };

  function enviar(chave, valor, em, solto) {
    if (mexidos.get(chave)?.valor === valor) return;
    const quando = Math.max(em, livreEm);
    por(bytesDe(chave, valor, cfg.canal), quando);
    mexidos.set(chave, { valor, em: quando, solto });
  }
  function enviarBpm(v, em) {
    const n = Math.round(v);
    if (programado && n >= 40 && n <= 250) enviar('bpm', n, em);
  }

  /** O valor de um CTRL, módulo ou controle em seg: o toque ativo que começou por último; sem nenhum, como o último acabou. */
  function valorEm({ musica, dur }, chave, seg) {
    let ativo = null, acabou = null;
    for (const x of musica.toques) {
      if (chaveDe(x) !== chave || x.tempo > seg + 0.0005) continue;
      const fim = Math.min(x.fim, dur);
      if (seg < fim - 0.0005) ativo = x;
      else if (!acabou || fim >= Math.min(acabou.fim, dur)) acabou = x;
    }
    const x = ativo || acabou;
    if (x.tipo !== 'valor') return ativo ? x.liga : !x.liga;
    return ativo ? Math.round(x.de + (x.ate - x.de) * Math.max(0, seg - x.tempo) / Math.max(0.001, x.fim - x.tempo)) : x.ate;
  }
  const soltoDe = x => (x.tipo === 'valor' ? undefined : !x.liga);

  function trocar(id, em) {
    const preset = cfg.presets.get(id);
    if (!preset?.patch) return false; // apagado ou sem patch: não manda nada
    por(gp.trocarPatch(preset.patch, cfg.canal), em);
    programado = { id, em };
    mexidos = new Map(); // o patch novo começa como foi salvo nele
    livreEm = em + cfg.espera;
    return true;
  }

  /** Os toques que valem em seg, contando de quando o patch dali entrou. */
  function repor(onde, seg, desde, em) {
    const chaves = new Map(onde.musica.toques.filter(x => x.tempo <= seg + 0.0005 && Math.min(x.fim, onde.dur) > desde + 0.0005).map(x => [chaveDe(x), soltoDe(x)]));
    for (const [chave, solto] of chaves) enviar(chave, valorEm(onde, chave, seg), em, solto);
    return chaves;
  }

  /** Cancela o que ainda não saiu, e esquece que mandou. */
  function cancelar(t) {
    if (pendente <= t) return false;
    if (programado?.em > t) { programado = null; livreEm = -Infinity; } // se já saiu, ainda está carregando
    for (const m of mexidos.values()) if (m.em > t) m.valor = undefined;
    pendente = -Infinity;
    return true;
  }

  /** Põe a pedaleira como ela tem que estar em seg. Sem forcar, não repete o patch que já está (loop não corta o som). */
  function assentar(onde, seg, t, repetir) {
    const troca = trocaEm(onde.musica, seg);
    const desde = troca?.tempo ?? 0;
    const chaves = new Set(onde.musica.toques.filter(x => x.tempo <= seg + 0.0005 && Math.min(x.fim, onde.dur) > desde + 0.0005).map(chaveDe));
    const sobrou = [...mexidos].filter(([k]) => k !== 'bpm' && !chaves.has(k));
    // Um valor que andou não tem volta conhecida: só recarregando o patch
    const recarrega = troca?.preset && (repetir || programado?.id !== troca.preset || sobrou.some(([, m]) => m.solto === undefined));
    if (!recarrega || !trocar(troca.preset, t)) {
      for (const [k, m] of sobrou) if (m.solto !== undefined) enviar(k, m.solto, t, m.solto);
    }
    if (onde.musica.patches.length) enviarBpm(onde.mapa.bpmEm(onde.mapa.qnDe(seg)), t);
    repor(onde, seg, desde, t);
  }

  /** Tudo que acontece em [de, ate) da música. hora(seg) = quando mandar. */
  function trecho(onde, de, ate, hora) {
    const { musica, mapa, dur } = onde;
    const dentro = s => s >= de && s < ate;
    const ev = [];
    for (const p of musica.patches) if (p.preset && dentro(p.tempo) && p.tempo < dur) ev.push({ seg: p.tempo, ordem: 1, patch: p });
    if (musica.patches.length) for (const [, seg, bpm] of mapa.tempo) if (dentro(seg) && seg < dur) ev.push({ seg, ordem: 2, bpm });
    for (const x of musica.toques) {
      if (x.tempo >= dur) continue;
      const fim = Math.min(x.fim, dur);
      if (dentro(x.tempo)) ev.push({ seg: x.tempo, ordem: 3, x });
      if (dentro(fim)) ev.push({ seg: fim, ordem: 0, x });
      if (x.tipo !== 'valor') continue;
      for (let k = Math.max(1, Math.ceil((de - x.tempo) / PASSO)); x.tempo + k * PASSO < Math.min(fim, ate); k++) ev.push({ seg: x.tempo + k * PASSO, ordem: 3, x });
    }
    ev.sort((a, b) => a.seg - b.seg || a.ordem - b.ordem);
    for (const e of ev) {
      const em = hora(e.seg);
      if (e.patch) {
        if (!trocar(e.patch.preset, em)) continue;
        enviarBpm(mapa.bpmEm(mapa.qnDe(e.seg)), em);
        repor(onde, e.seg, e.seg, em);
      } else if (e.x) enviar(chaveDe(e.x), valorEm(onde, chaveDe(e.x), e.seg), em, soltoDe(e.x));
      else enviarBpm(e.bpm, em);
    }
  }

  function tocando({ t, musica, mapa, seg, dur, segue }) {
    const onde = { musica, mapa, dur };
    const seguiu = antes?.id === musica.id && Math.abs(seg - (antes.seg + t - antes.t)) < PULO;
    let limpar = false;
    if (seguiu && !forcar) { /* segue de onde estava */ }
    else if (!forcar && antes && adiantou?.id === musica.id && antes.id !== musica.id && seg < 0.3) cursor = adiantou.ate; // a emenda já tinha saído
    else {
      const soluco = parou && parou.id === musica.id && t - parou.t < SOLUCO && Math.abs(seg - parou.seg) < SOLUCO;
      const mesma = antes ? antes.id === musica.id : soluco;
      limpar = cancelar(t);
      const p = Math.min(dur, seg + cfg.antecipacao);
      assentar(onde, p, t, forcar || !mesma);
      cursor = Math.min(dur, p + FOLGA_SEG + 0.0001);
    }
    if (antes?.id !== musica.id || !seguiu) adiantou = null;
    forcar = false;
    parou = parado = null;
    const ate = seg + cfg.antecipacao + JANELA;
    const hora = desloc => s => Math.max(t, t + desloc + s - cfg.antecipacao - seg);
    if (ate > cursor) {
      if (cursor <= dur) trecho(onde, cursor, ate, hora(0));
      if (segue && ate > dur && segue.musica.id !== musica.id) {
        trecho(segue, adiantou ? adiantou.ate : 0, ate - dur, hora(dur));
        adiantou = { id: segue.musica.id, ate: ate - dur };
      }
      cursor = ate;
    }
    antes = { t, id: musica.id, seg };
    return limpar;
  }

  function semTocar({ t, musica, mapa, seg, pausado, previa }) {
    let limpar = false;
    if (antes) {
      limpar = cancelar(t);
      parou = antes;
      antes = adiantou = null;
    }
    if (pausado || previa || !musica) { parado = null; return limpar; }
    const troca = trocaEm(musica, seg) || musica.patches.find(p => p.preset);
    const id = troca?.preset || null;
    if (parado?.id !== id) parado = { id, desde: t };
    else if (id && t - parado.desde >= ESPERA_PARADO && programado?.id !== id && trocar(id, t)) enviarBpm(mapa.bpmEm(mapa.qnDe(Math.max(seg, troca.tempo))), t);
    return limpar;
  }

  return {
    /**
     * Um quadro. e: { t (s), tocando, pausado, previa, musica, mapa, seg, dur, segue: { musica, mapa, dur } | null }.
     * Devolve { limpar, mensagens: [{ em (s), bytes }] }; com limpar, cancela o que estava agendado antes de mandar.
     */
    quadro(e, config) {
      cfg = config;
      saida = [];
      const limpar = e.tocando && e.musica ? tocando(e) : semTocar(e);
      return { limpar, mensagens: saida };
    },
    /** A pedaleira pode ter perdido o que mandamos (a porta voltou, trocou de saída): manda tudo de novo. */
    reafirmar() {
      programado = null;
      mexidos = new Map();
      livreEm = pendente = -Infinity;
      parado = adiantou = null;
      forcar = true;
    },
    get preset() { return programado?.id ?? null; }
  };
}
