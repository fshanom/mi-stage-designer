// MI Show: o show contado por MIDI, sem perguntar nada pro Reaper (a entrada IAC "MI Show").
//   - o Reaper manda clock + SPP: o tempo;
//   - o MI Playback Manager manda SysEx: a música, a próxima, pausa ou parada, e as regiões.
// Formato em mi-playback-manager/PROTOCOLO-MI-SHOW.md (v1).
//
// criarLeitor()   só a lógica: recebe bytes com a hora e responde onde o show está (testável).
// criarMidiShow() liga o leitor no native/midiin.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { qnDosPontos, segDosPontos } from '../public/mapa.js';

export const ENTRADA_PADRAO = 'Driver IAC MI Show';

const VOLTA = 4096;          // semínimas em que o SPP dá a volta
const ESPERA_STOP = 100;     // ms: STOP sozinho pode ser pulo (vem CONTINUE junto) ou pausa (o estado conta)
const ESTADO_VELHO = 80;     // ms depois de um pulo em que um estado que discorda ainda é de antes dele
const SEM_BATIDA = 3000;     // ms sem estado = MI Playback fechado ou travado
const SEM_CLOCK = 500;       // ms sem clock = o clock parou
const FOLGA_FIM = 0.15;      // s
const AVISO_CLOCK = 1000;    // ms tocando sem clock até avisar (no play ele chega um pouco depois do estado)
const PERTO = 0.75;          // semínimas: até aqui, clock e estado falam do mesmo lugar
const GRADE = 0.35;          // o SPP só anda de 1/4 em 1/4 de semínima

const volta = q => ((q % VOLTA) + VOLTA) % VOLTA;
/** Diferença entre duas posições que podem ter dado a volta (-2048 a 2048). */
const diferenca = (a, b) => volta(a - b + VOLTA / 2) - VOLTA / 2;

/** Pontos [qn, seg, bpm] da região, com o fim dela junto. Sem eles (MI Playback antigo), uma reta só. */
function pontosDe(r) {
  const medio = (r.qn[1] - r.qn[0]) * 60 / (r.seg[1] - r.seg[0]);
  const pontos = (Array.isArray(r.tempo) ? r.tempo : [])
    .filter(p => Array.isArray(p) && p.every(Number.isFinite) && p[2] > 0 && p[0] < r.qn[1] && p[1] < r.seg[1]);
  if (!pontos.length) pontos.push([r.qn[0], r.seg[0], medio]);
  const bpm = pontos[pontos.length - 1][2];
  return [...pontos, [r.qn[1], r.seg[1], bpm]];
}

export function criarLeitor() {
  let regioes = [];
  let setlist = null;
  let setlistEm = -Infinity;  // hora em que o último chegou (mesmo repetido)
  let ultimo = null;          // último estado do MI Playback
  let ultimoEm = -Infinity;

  let transporte = 'parado';  // tocando | pausado | parado
  let pararEm = null;         // STOP sozinho: vira parada nessa hora
  let regiao = null;
  let ancora = null;          // { seg, t }: onde o projeto estava na hora t (null = não sabe)

  let semClockDesde = null;   // tocando, mas sem clock
  let repouso = null;         // segundo exato em que está (ou estava) parado ou pausado

  const clock = { rodando: false, n: 0, ultimo: -Infinity, vale: false, desvio: 0, spp: -Infinity };
  let sysex = null;           // SysEx chegando
  let spp = null;             // bytes do SPP chegando
  const pedacos = new Map();  // id → { n, partes }

  const qnDoClock = () => clock.n / 24 + clock.desvio;
  // Pelos pontos de andamento da região: o BPM pode mudar no meio da música
  const segDe = (r, q) => segDosPontos(r.pontos, q);
  const qnDe = (r, s) => qnDosPontos(r.pontos, s);
  const porGuid = m => (m && regioes.find(r => r.guid === m.guid)) || null;
  const regiaoEm = seg => regioes.find(r => seg >= r.inicio && seg < r.fim) || null;

  function posicao(t) {
    if (!ancora) return null;
    if (transporte !== 'tocando') return ancora.seg;
    // Sem clock, anda pelo relógio entre uma batida do MI Playback e outra
    const limite = clock.rodando && clock.vale ? 0.5 : 1.5;
    const seg = ancora.seg + Math.min(limite, Math.max(0, t - ancora.t) / 1000);
    // O clock passa uns ms do fim antes do pulo da emenda chegar: segura na música até ele vir
    if (regiao && seg >= regiao.fim && seg < regiao.fim + FOLGA_FIM && !regiaoEm(seg)) return regiao.fim - 0.001;
    return seg;
  }

  /** A região de uma posição do SPP: a atual, a próxima, o setlist e por fim o projeto inteiro. */
  function acharPorQn(q) {
    const ordem = [porGuid(ultimo?.atual), porGuid(ultimo?.proxima), ...(setlist?.itens || []).map(porGuid), ...regioes].filter(Boolean);
    const dentro = ordem.find(r => volta(q - r.qn[0]) < r.qn[1] - r.qn[0]);
    // Região que não começa na grade: o SPP cai um tiquinho antes dela
    return dentro || ordem.find(r => volta(q - r.qn[0]) > VOLTA - GRADE) || null;
  }

  /** Põe a âncora onde o clock está, dentro da região atual. */
  function ancorarNoClock(t) {
    if (!regiao) { ancora = null; return; }
    let rel = diferenca(qnDoClock(), regiao.qn[0]);
    if (rel < -1) rel += VOLTA;
    const q = regiao.qn[0] + rel;
    if (q >= regiao.qn[1]) {
      // Emenda contígua: a próxima começa onde esta acaba, e o clock só muda de andamento
      const seguinte = regioes.find(r => Math.abs(r.qn[0] - regiao.qn[1]) < 0.01);
      if (seguinte) { regiao = seguinte; ancora = { seg: segDe(regiao, q), t }; return; }
    }
    ancora = { seg: segDe(regiao, q), t };
  }

  function aoSpp(semis, t) {
    const q = semis / 4;
    const onde = posicao(t);
    const perto = onde !== null && regiao && Math.abs(diferenca(q, qnDe(regiao, onde))) < GRADE;
    Object.assign(clock, { n: semis * 6, desvio: 0, vale: true, spp: t });
    // O SPP arredonda pra semicolcheia: se já sabemos a posição exata ali do lado, ela vale mais
    if (perto) return;
    regiao = acharPorQn(q);
    ancorarNoClock(t);
  }

  function aoTempoReal(b, t) {
    if (b === 0xf8) {
      clock.ultimo = t;
      if (!clock.rodando) return;
      clock.n++;
      if (clock.vale) ancorarNoClock(t);
    } else if (b === 0xfa || b === 0xfb) {
      if (b === 0xfa) aoSpp(0, t);
      // O SPP vem arredondado: se o show estava parado ali do lado, sai da posição exata
      if (regiao && clock.vale) {
        const d = repouso === null ? 0 : diferenca(qnDe(regiao, repouso), clock.n / 24);
        clock.desvio = Math.abs(d) < GRADE ? d : 0;
        ancorarNoClock(t);
      } else if (ancora) ancora = { seg: posicao(t), t };
      repouso = null;
      clock.rodando = true;
      clock.ultimo = t;
      transporte = 'tocando';
      pararEm = null;
    } else if (b === 0xfc) {
      const onde = posicao(t);
      if (ancora) ancora = { seg: onde, t };
      clock.rodando = false;
      if (transporte === 'tocando') pararEm = t + ESPERA_STOP;
    }
  }

  function aoEstado(e, t) {
    if (!Number.isFinite(e.n) || !Number.isFinite(e.seg) || !Number.isFinite(e.qn)) return;
    if (e.n <= (ultimo?.n ?? -1) && t - ultimoEm < SEM_BATIDA) return;
    ultimo = e;
    ultimoEm = t;
    const r = regiaoEm(e.seg);
    if (e.transporte === 'tocando' && clock.rodando && clock.vale) {
      const d = diferenca(e.qn, clock.n / 24);
      if (Math.abs(d) < PERTO) {
        regiao = r;
        // Diferença grande (voltou da pausa fora da grade): acerta já. Pequena: só a tremida.
        clock.desvio = Math.abs(d - clock.desvio) > 0.06 ? d : clock.desvio + (d - clock.desvio) * 0.3;
        if (!ancora || !regiao) ancora = { seg: e.seg, t };
        transporte = 'tocando';
        pararEm = null;
        return;
      }
      if (t - clock.spp < ESTADO_VELHO) return; // escrito antes do pulo, chegou depois
      clock.vale = false;                       // o estado manda, até o próximo SPP
    }
    transporte = ['tocando', 'pausado'].includes(e.transporte) ? e.transporte : 'parado';
    pararEm = null;
    regiao = r;
    ancora = { seg: e.seg, t };
    if (transporte !== 'tocando') repouso = e.seg;
  }

  function aoSetlist(s, t) {
    setlistEm = t;
    const lista = (Array.isArray(s.regioes) ? s.regioes : [])
      .filter(r => Array.isArray(r.qn) && Array.isArray(r.seg) && r.qn[1] > r.qn[0] && r.seg[1] > r.seg[0])
      .map(r => ({
        nome: String(r.nome || `Região ${r.num}`), id: String(r.num), guid: r.guid || null,
        inicio: r.seg[0], fim: r.seg[1], qn: r.qn, bpm: Number(r.bpm) || null, pontos: pontosDe(r)
      }))
      .sort((a, b) => a.inicio - b.inicio);
    setlist = s;
    regioes = lista;
    const onde = ancora?.seg;
    regiao = onde === undefined ? null : regiaoEm(onde);
  }

  function aoSysex(b, t) {
    // F0 7D 'M' 'I' 01 <json | 7E id i n pedaço> F7
    if (b[1] !== 0x7d || b[2] !== 0x4d || b[3] !== 0x49 || b[4] !== 1) return;
    let corpo = b.slice(5, -1);
    if (corpo[0] === 0x7e) {
      const [, id, i, n] = corpo;
      let p = pedacos.get(id);
      if (!p || p.n !== n || i === 0) { p = { n, partes: [] }; pedacos.set(id, p); }
      if (i !== p.partes.length) { pedacos.delete(id); return; } // faltou um: descarta
      p.partes.push(corpo.slice(4));
      if (p.partes.length < n) return;
      pedacos.delete(id);
      corpo = p.partes.flat();
    }
    let m;
    try { m = JSON.parse(Buffer.from(corpo).toString('latin1')); } catch { return; }
    if (m?.t === 'estado') aoEstado(m, t);
    else if (m?.t === 'setlist') aoSetlist(m, t);
  }

  return {
    /** Bytes MIDI que chegaram na hora t (ms, do performance.now()). */
    receber(bytes, t) {
      this.atualizar(t);
      for (const b of bytes) {
        if (b >= 0xf8) { aoTempoReal(b, t); continue; } // pode vir no meio do SysEx
        if (b & 0x80) {
          if (b === 0xf7 && sysex) { sysex.push(b); const s = sysex; sysex = null; aoSysex(s, t); continue; }
          sysex = b === 0xf0 ? [b] : null;
          spp = b === 0xf2 ? [] : null;
          continue;
        }
        if (sysex) { if (sysex.length < 70000) sysex.push(b); continue; }
        if (spp) { spp.push(b); if (spp.length === 2) { aoSpp(spp[0] | (spp[1] << 7), t); spp = null; } }
      }
    },
    atualizar(t) {
      if (pararEm !== null && t >= pararEm) { transporte = 'parado'; pararEm = null; }
      // O clock sumiu sem STOP (Reaper fechou): não fica tocando sozinho
      if (clock.rodando && t - clock.ultimo > SEM_CLOCK) {
        clock.rodando = false;
        if (t - ultimoEm > SEM_BATIDA) transporte = 'parado';
      }
      if (transporte === 'tocando' && !clock.rodando && pararEm === null && t - ultimoEm > SEM_BATIDA) transporte = 'parado';
    },
    /** A entrada MIDI sumiu: o que vier depois começa de novo (as regiões ficam guardadas). */
    desligar() {
      Object.assign(clock, { rodando: false, ultimo: -Infinity, vale: false, desvio: 0 });
      transporte = 'parado';
      pararEm = null;
      ultimoEm = -Infinity;
      sysex = null;
      spp = null;
      pedacos.clear();
    },
    estado(t) {
      this.atualizar(t);
      const temPlayback = t - ultimoEm < SEM_BATIDA;
      const temClock = clock.rodando && t - clock.ultimo < SEM_CLOCK;
      const faltaClock = temPlayback && transporte === 'tocando' && !temClock && pararEm === null;
      semClockDesde = faltaClock ? semClockDesde ?? t : null;
      let aviso = null;
      if (temClock && !temPlayback) aviso = 'O MI Playback parou de responder: seguindo só o clock.';
      else if (faltaClock && t - semClockDesde >= AVISO_CLOCK) aviso = 'O Reaper não está mandando o clock (Preferences → MIDI Devices → MI Show → Send clock/SPP).';
      return {
        vivo: regioes.length > 0 && (temPlayback || temClock),
        playback: temPlayback,                          // a janela do MI Playback está aberta
        comandos: temPlayback ? Number(ultimo.comandos) || 0 : 0, // os comandos que ela aceita (2: ir pra um ponto)
        tocando: transporte === 'tocando',
        pausado: transporte === 'pausado',
        posicao: posicao(t),
        regioes,
        proxima: temPlayback ? ultimo.proxima?.nome ?? null : null,
        // A próxima entra sem parar (a emenda): dá pra adiantar o que ela manda no começo
        segue: Boolean(temPlayback && ultimo.atual?.fim === 'segue' && ['emenda', 'contigua'].includes(ultimo.proxima?.entrada)),
        proximaGuid: temPlayback ? ultimo.proxima?.guid ?? null : null,
        setlist,
        setlistEm,
        aviso
      };
    }
  };
}

export function criarMidiShow(nativeDir, inicial = {}) {
  const BIN = path.join(nativeDir, 'midiin');
  const SRC = path.join(nativeDir, 'midiin.c');
  const leitor = criarLeitor();
  let config = { ativo: false, entrada: ENTRADA_PADRAO };
  let proc = null;
  let parando = false;
  let achou = false;
  let erro = null;

  function compilar() {
    if (fs.existsSync(BIN) && (!fs.existsSync(SRC) || fs.statSync(BIN).mtimeMs >= fs.statSync(SRC).mtimeMs)) return true;
    if (!fs.existsSync(SRC)) { erro = 'A entrada MIDI (native/midiin) não veio junto com o app.'; return false; }
    try {
      console.log('  Compilando a entrada MIDI (native/midiin.c)…');
      execFileSync('clang', ['-O2', SRC, '-o', BIN, '-framework', 'CoreMIDI', '-framework', 'CoreFoundation'], { stdio: 'inherit' });
      return true;
    } catch {
      erro = 'Não deu pra compilar a entrada MIDI. Instala as Command Line Tools: xcode-select --install';
      return false;
    }
  }

  function conectar() {
    if (proc || parando || !config.ativo || !compilar()) return;
    const p = spawn(BIN, [config.entrada], { stdio: ['pipe', 'pipe', 'pipe'] });
    proc = p;
    let resto = '';
    let erroTxt = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => {
      if (proc !== p) return;
      const agora = performance.now();
      const linhas = (resto + d).split('\n');
      resto = linhas.pop();
      for (const l of linhas) {
        const tok = l.split('\t');
        if (tok[0] === 'm') leitor.receber(tok[2].split(' ').map(h => parseInt(h, 16)), agora - Number(tok[1]) / 1000);
        else if (tok[0] === 'fonte') { achou = true; erro = null; }
        else if (tok[0] === 'sumiu') { achou = false; leitor.desligar(); }
      }
    });
    p.stderr.on('data', d => { erroTxt = (erroTxt + d).slice(-500); });
    p.stdin.on('error', () => {});
    p.on('error', err => { erroTxt = err.message; });
    p.on('close', () => {
      if (proc !== p) return;
      proc = null;
      achou = false;
      leitor.desligar();
      erro = erroTxt.trim().split('\n').pop() || 'A entrada MIDI parou.';
    });
  }

  function desconectar() {
    const p = proc;
    proc = null;
    achou = false;
    leitor.desligar();
    if (p) p.stdin.end(); // o helper sai sozinho
  }

  const vigia = setInterval(conectar, 2000); // helper que caiu volta sozinho
  vigia.unref();

  function configurar(novo) {
    const proximo = { ativo: novo.ativo !== false, entrada: novo.entrada || ENTRADA_PADRAO };
    if (proximo.ativo === config.ativo && proximo.entrada === config.entrada) return;
    config = proximo;
    erro = null;
    desconectar();
    conectar();
  }
  configurar(inicial);

  return {
    configurar,
    estado() {
      const e = leitor.estado(performance.now());
      return {
        ...e,
        erro: e.vivo ? null : erro || (achou ? 'Nada chegando do MI Playback.' : `A entrada MIDI "${config.entrada}" não apareceu.`)
      };
    },
    reconectar() { erro = null; desconectar(); conectar(); },
    parar() { parando = true; clearInterval(vigia); desconectar(); }
  };
}
