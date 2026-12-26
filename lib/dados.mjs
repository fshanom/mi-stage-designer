// Tudo que o app guarda, em JSON dentro de data/. Um arquivo por assunto
// (fica fácil de ver no git o que mudou), gravado inteiro ou nada.
import { limparPalco } from '../public/torres.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MAX_MUSICAS } from './repertorio.mjs';
import { EFEITOS, camadaPadrao, normalizarPerfil } from '../public/comum.js';
import { VALORES, MODULOS, nomeDoPatch, numeroDoPatch } from '../public/gp200.js';
import { limparMapa, posicionar } from '../public/mapa.js';
import { limparTransicao, limparVisual } from '../public/telao.js';

const ID = /^[a-z0-9-]{1,40}$/;
const HEX = /^#[0-9a-f]{6}$/i;

const num = (v, padrao, min, max) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return padrao;
  return Math.max(min, Math.min(max, n));
};
const texto = (v, padrao, max = 80) => {
  const s = String(v ?? '').trim().slice(0, max);
  return s || padrao;
};
const cor = (v, padrao) => (HEX.test(String(v)) ? String(v).toLowerCase() : padrao);
const id = v => (typeof v === 'string' && ID.test(v) ? v : null);
/** Flash e strobo podem ter a cor ou a cena deles (uma das duas); sem nada, vale a cor do flash dos Ajustes. */
function luzDoAcento(a) {
  if (a.tipo === 'blackout') return {};
  if (typeof a.cor === 'string' && /^#[0-9a-f]{6}$/i.test(a.cor)) return { cor: a.cor.toLowerCase() };
  return id(a.cena) ? { cena: a.cena } : {};
}

// ---------- Limpeza (o que vem da interface passa por aqui antes de gravar) ----------
export function limparPatch(body) {
  const perfis = (Array.isArray(body?.perfis) ? body.perfis : [])
    .filter(p => id(p?.id) && !p.padrao)
    .slice(0, 100)
    .map(p => ({ ...normalizarPerfil(p), padrao: undefined }));
  const grupos = (Array.isArray(body?.grupos) ? body.grupos : [])
    .filter(g => id(g?.id))
    .slice(0, 50)
    .map(g => ({ id: g.id, nome: texto(g.nome, 'Grupo', 40) }));
  const idsGrupo = new Set(grupos.map(g => g.id));
  const fixtures = (Array.isArray(body?.fixtures) ? body.fixtures : [])
    .filter(f => id(f?.id))
    .slice(0, 200)
    .map(f => ({
      id: f.id,
      nome: texto(f.nome, 'Refletor', 60),
      perfil: String(f.perfil || 'par-rgb-3').slice(0, 40),
      endereco: Math.round(num(f.endereco, 1, 1, 512)),
      // Um refletor pode estar em vários grupos (o formato antigo tinha só "grupo")
      grupos: [...new Set(Array.isArray(f.grupos) ? f.grupos : f.grupo ? [f.grupo] : [])].filter(g => idsGrupo.has(g))
    }));
  return { perfis, grupos, fixtures, palco: limparPalco(body?.palco, fixtures.map(f => f.id)) };
}

export function limparCamada(c) {
  const p = camadaPadrao();
  return {
    // 'todos', o id de um grupo ou 'fx:<id do refletor>'
    alvo: c?.alvo === 'todos' || id(c?.alvo) || /^fx:[a-z0-9-]{1,40}$/.test(String(c?.alvo)) ? c.alvo : 'todos',
    efeito: EFEITOS[c?.efeito] ? c.efeito : 'fixo',
    corA: cor(c?.corA, p.corA),
    corB: cor(c?.corB, p.corB),
    cores: (() => {
      const lista = (Array.isArray(c?.cores) ? c.cores : []).map(x => cor(x, null)).filter(Boolean).slice(0, 8);
      return lista.length ? lista : p.cores;
    })(),
    ritmo: num(c?.ritmo, p.ritmo, 0, 64), // 0 = parado (só gradiente e arco-íris usam)
    intensidade: num(c?.intensidade, p.intensidade, 0, 1),
    fundo: num(c?.fundo, p.fundo, 0, 1),
    espalhar: num(c?.espalhar, p.espalhar, 0, 1),
    rastro: Math.round(num(c?.rastro, p.rastro, 0, 16)),
    direcao: ['ida', 'volta', 'vaivem'].includes(c?.direcao) ? c.direcao : 'ida',
    duracao: num(c?.duracao, p.duracao, 0.02, 0.9),
    densidade: num(c?.densidade, p.densidade, 0, 1),
    transicao: num(c?.transicao, p.transicao, 0, 1),
    saturacao: num(c?.saturacao, p.saturacao, 0, 1),
    ordem: c?.ordem === 'centro' ? 'centro' : 'normal',
    unidade: c?.unidade === 'refletor' ? 'refletor' : 'segmento'
  };
}

export function limparCenas(body) {
  return {
    cenas: (Array.isArray(body?.cenas) ? body.cenas : [])
      .filter(c => id(c?.id))
      .slice(0, 200)
      .map(c => ({
        id: c.id,
        nome: texto(c.nome, 'Cena', 40),
        fade: num(c.fade, 1, 0, 20),
        camadas: (Array.isArray(c.camadas) ? c.camadas : []).slice(0, 24).map(limparCamada)
      }))
  };
}

const GUID = /^\{[0-9A-Za-z-]{1,60}\}$/;

/** O setlist do MI Playback, do jeito que chegou por último (só o servidor grava). */
export function limparSetlist(body) {
  return {
    nome: String(body?.nome || '').slice(0, 120),
    projeto: String(body?.projeto || '').slice(0, 200),
    itens: (Array.isArray(body?.itens) ? body.itens : [])
      .filter(i => id(i?.musica))
      .slice(0, 500)
      .map(i => ({
        musica: i.musica,
        uid: /^[a-z0-9]{1,40}$/i.test(String(i.uid)) ? i.uid : null, // o item no MI Playback
        pular: Boolean(i.pular),
        nota: String(i.nota || '').slice(0, 300),
        fim: i.fim === 'segue' ? 'segue' : 'para',
        dur: Number.isFinite(i.dur) ? Math.round(i.dur * 1000) / 1000 : null
      }))
  };
}

export const ACENTOS = ['flash', 'blackout', 'strobo'];

/** Onde a luz está presa: a parte (marker do Reaper) e quantas semínimas depois do começo dela. */
function limparPreso(p) {
  if (!p || !Number.isFinite(p.desloc)) return null;
  return { guid: GUID.test(String(p.guid)) ? p.guid : null, nome: String(p.nome || '').slice(0, 80), vez: Math.round(num(p.vez, 1, 1, 999)), desloc: num(p.desloc, 0, -16, 36000) };
}
const limparLugar = q => ({
  qn: Number.isFinite(q.qn) ? num(q.qn, 0, -600, 36000) : undefined, // semínimas desde o começo da região (o que vale)
  tempo: num(q.tempo, 0, 0, 36000),                                  // em segundos, refeito pelo mapa
  preso: limparPreso(q.preso)
});

/** Um toque na pedaleira: CTRL ou módulo ligado enquanto dura, ou um valor que anda de um número a outro. null = não vale. */
function limparToque(t) {
  const comum = { id: t.id, tipo: t.tipo, dur: num(t.dur, 1, 0.125, 36000), ...limparLugar(t) };
  if (t.tipo === 'ctrl' && [1, 2, 3, 4].includes(t.alvo)) return { ...comum, alvo: t.alvo, liga: t.liga !== false };
  if (t.tipo === 'modulo' && MODULOS.includes(t.alvo)) return { ...comum, alvo: t.alvo, liga: t.liga !== false };
  if (t.tipo === 'valor' && VALORES.includes(t.alvo)) {
    const de = Math.round(num(t.de, 0, 0, 100));
    return { ...comum, alvo: t.alvo, de, ate: Math.round(num(t.ate, de, 0, 100)) };
  }
  return null;
}

export function limparMusicas(body) {
  return {
    musicas: (Array.isArray(body?.musicas) ? body.musicas : [])
      .filter(m => id(m?.id))
      .slice(0, MAX_MUSICAS)
      .map(m => ({
        id: m.id,
        nome: texto(m.nome, 'Música', 80),
        regiao: texto(m.regiao, texto(m.nome, 'Música', 80), 200),
        guid: GUID.test(String(m.guid)) ? m.guid : null,          // a região no Reaper (o nome é a reserva)
        bpm: num(m.bpm, 120, 30, 300),
        bpmRegiao: m.bpmRegiao ? num(m.bpmRegiao, null, 30, 300) : null, // o BPM que o Reaper mandou
        offset: num(m.offset, 0, -60, 600),
        mapa: limparMapa(m.mapa), // partes, compassos e andamento do Reaper
        cues: (Array.isArray(m.cues) ? m.cues : [])
          .filter(q => id(q?.id) && (id(q?.cena) || q.cena === null)) // cena null: sem luz dali em diante
          .slice(0, 500)
          .map(q => ({ id: q.id, cena: q.cena, ...limparLugar(q) })),
        acentos: (Array.isArray(m.acentos) ? m.acentos : [])
          .filter(a => id(a?.id) && ACENTOS.includes(a?.tipo))
          .slice(0, 1000)
          .map(a => ({ id: a.id, tipo: a.tipo, dur: num(a.dur, 1, 0.125, 36000), ...luzDoAcento(a), ...limparLugar(a) })),
        telao: (Array.isArray(m.telao) ? m.telao : [])
          .filter(v => id(v?.id))
          .slice(0, 300)
          .map(v => {
            const transicao = limparTransicao(v.transicao);
            const saida = limparTransicao(v.saida);
            return { id: v.id, ...limparVisual(v), ...(transicao ? { transicao } : {}), ...(saida ? { saida } : {}), ...limparLugar(v) };
          }),
        // Pedaleira: qual preset vale dali em diante (null = não manda nada) e os toques por cima
        patches: (Array.isArray(m.patches) ? m.patches : [])
          .filter(p => id(p?.id) && (id(p?.preset) || p.preset === null))
          .slice(0, 500)
          .map(p => ({ id: p.id, preset: p.preset, ...limparLugar(p) })),
        toques: (Array.isArray(m.toques) ? m.toques : [])
          .filter(t => id(t?.id))
          .slice(0, 1000)
          .map(limparToque)
          .filter(Boolean)
      }))
      .map(posicionar)
  };
}

/** Paleta própria: as cores que você guardou, com nome. */
export function limparCores(body) {
  const vistos = new Set();
  return {
    cores: (Array.isArray(body?.cores) ? body.cores : [])
      .filter(c => id(c?.id) && HEX.test(String(c?.hex)) && !vistos.has(c.id) && vistos.add(c.id))
      .slice(0, 200)
      .map(c => ({ id: c.id, nome: texto(c.nome, String(c.hex).toLowerCase(), 40), hex: String(c.hex).toLowerCase() }))
  };
}

/** Os presets da pedaleira: o nome, o patch na GP-200 e o que cada CTRL e knob faz nele. */
export function limparPedaleira(body) {
  const vistos = new Set();
  const nomes = (v, n) => Array.from({ length: n }, (_, i) => texto(Array.isArray(v) ? v[i] : '', '', 40));
  return {
    presets: (Array.isArray(body?.presets) ? body.presets : [])
      .filter(p => id(p?.id) && !vistos.has(p.id) && vistos.add(p.id))
      .slice(0, 256)
      .map(p => {
        const n = numeroDoPatch(p.patch);
        // Patch errado não apaga o preset: fica sem patch, e nada é mandado
        return { id: p.id, nome: texto(p.nome, 'Preset', 40), patch: n === null ? null : nomeDoPatch(n), ctrl: nomes(p.ctrl, 4), knobs: nomes(p.knobs, 3) };
      })
  };
}

/** A saída MIDI da pedaleira. As IAC são internas do Mac (é por elas que o Reaper fala com o app): nunca são a pedaleira. */
function limparSaidaPedaleira(p) {
  const porta = v => (typeof v === 'string' && v.trim() && !/\bIAC\b/i.test(v) ? v.trim().slice(0, 120) : null);
  const saida = porta(p?.saida);
  const reserva = porta(p?.reserva);
  const ms = (v, padrao, max) => Math.round(num(v, padrao, 0, max));
  return {
    ativa: p?.ativa !== false,
    saida,                                          // null = nenhuma: nada é mandado
    reserva: reserva === saida ? null : reserva,
    canal: Math.round(num(p?.canal, 1, 1, 16)),
    antecipacao: ms(p?.antecipacao, 0, 1000),       // ms antes da hora, pela saída principal
    antecipacaoReserva: ms(p?.antecipacaoReserva, 0, 1000),
    espera: ms(p?.espera, 50, 2000)                 // ms entre trocar o patch e mexer nele
  };
}

// Código de acesso do painel pela rede (iPad): 6 caracteres fáceis de ler (sem 0/O, 1/I/L)
const ALFABETO_CODIGO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODIGO = /^[A-Z2-9]{6}$/;
export function novoCodigo() {
  return Array.from(crypto.randomBytes(6), b => ALFABETO_CODIGO[b % ALFABETO_CODIGO.length]).join('');
}

const ACOES_MIDI = ['cena', 'go', 'voltar', 'auto', 'blackout', 'flash', 'strobo', 'tap', 'master'];

export function limparAjustes(body) {
  const dmx = body?.dmx || {};
  const reaper = body?.reaper || {};
  return {
    dmx: {
      porta: typeof dmx.porta === 'string' && (dmx.porta === 'auto' || dmx.porta === 'nenhuma' || /^\/dev\/cu\.[\w.-]+$/.test(dmx.porta)) ? dmx.porta : 'auto',
      quebraBaud: Boolean(dmx.quebraBaud)
    },
    reaper: {
      ativo: reaper.ativo !== false,
      porta: Math.round(num(reaper.porta, 8080, 1, 65535)),
      midi: reaper.midi !== false, // MI Show (MIDI do MI Playback); a interface web fica de reserva
      entradaMidi: typeof reaper.entradaMidi === 'string' && reaper.entradaMidi.trim() ? reaper.entradaMidi.trim().slice(0, 120) : 'Driver IAC MI Show'
    },
    pedaleira: limparSaidaPedaleira(body?.pedaleira),
    cenaEspera: id(body?.cenaEspera),             // com o show parado; null = apaga
    telaoEspera: body?.telaoEspera && !body.telaoEspera.preto ? limparVisual(body.telaoEspera) : null, // o telão com o show parado; null = preto
    pausaMantem: body?.pausaMantem === true,      // na pausa a cena da música fica acesa
    rede: {
      ativo: body?.rede?.ativo !== false, // painel pelo iPad/celular na mesma Wi-Fi
      codigo: CODIGO.test(String(body?.rede?.codigo)) ? body.rede.codigo : novoCodigo()
    },
    corFlash: cor(body?.corFlash, '#e8e3d1'),
    midi: (Array.isArray(body?.midi) ? body.midi : [])
      .filter(m => id(m?.id) && ACOES_MIDI.includes(m?.acao?.tipo))
      .slice(0, 128)
      .map(m => ({
        id: m.id,
        tipo: m.tipo === 'cc' ? 'cc' : 'nota',
        canal: Math.round(num(m.canal, 0, 0, 15)),
        numero: Math.round(num(m.numero, 0, 0, 127)),
        acao: m.acao.tipo === 'cena' ? { tipo: 'cena', id: id(m.acao.id) } : { tipo: m.acao.tipo }
      }))
  };
}

// ---------- Exemplo pra primeira vez (dá pra apagar tudo no app) ----------
function exemploPatch() {
  return {
    perfis: [],
    grupos: [
      { id: 'frente', nome: 'Frente' },
      { id: 'fundo', nome: 'Fundo' },
      { id: 'ribalta', nome: 'Ribalta' }
    ],
    fixtures: [
      { id: 'par-frente-1', nome: 'PAR Frente 1', perfil: 'par-d-rgbw-8', endereco: 1, grupos: ['frente'] },
      { id: 'par-frente-2', nome: 'PAR Frente 2', perfil: 'par-d-rgbw-8', endereco: 9, grupos: ['frente'] },
      { id: 'par-fundo-1', nome: 'PAR Fundo 1', perfil: 'par-d-rgbw-8', endereco: 17, grupos: ['fundo'] },
      { id: 'par-fundo-2', nome: 'PAR Fundo 2', perfil: 'par-d-rgbw-8', endereco: 25, grupos: ['fundo'] },
      { id: 'ribalta-1', nome: 'Ribalta 1', perfil: 'barra-8x-rgb-24', endereco: 33, grupos: ['ribalta'] },
      { id: 'ribalta-2', nome: 'Ribalta 2', perfil: 'barra-8x-rgb-24', endereco: 57, grupos: ['ribalta'] }
    ]
  };
}

function exemploCenas() {
  const c = camadaPadrao;
  const creme = '#e8e3d1';
  return {
    cenas: [
      { id: 'funeral', nome: 'Funeral', fade: 2, camadas: [
        c({ alvo: 'frente', corA: creme, intensidade: 0.8 }),
        c({ alvo: 'fundo', corA: '#1f3358', intensidade: 0.5 }),
        c({ alvo: 'ribalta', efeito: 'respirar', corA: creme, ritmo: 8, fundo: 0.15, espalhar: 0.5 })
      ] },
      { id: 'diagnostico', nome: 'Diagnóstico', fade: 1.5, camadas: [
        c({ efeito: 'respirar', corA: creme, ritmo: 8, fundo: 0.25, espalhar: 0.6 })
      ] },
      { id: 'omissao', nome: 'Omissão', fade: 2, camadas: [
        c({ efeito: 'onda', corA: '#1f3358', corB: '#5d7093', ritmo: 8, espalhar: 1 })
      ] },
      { id: 'ouro-na-mata', nome: 'Ouro na mata', fade: 1, camadas: [
        c({ alvo: 'frente', corA: '#e0ad47', intensidade: 0.6 }),
        c({ alvo: 'fundo', corA: '#475f44', intensidade: 0.7 }),
        c({ alvo: 'ribalta', efeito: 'perseguir', corA: '#e0ad47', corB: '#475f44', ritmo: 0.5, fundo: 0.3, rastro: 2, ordem: 'centro' })
      ] },
      { id: 'terracota', nome: 'Terracota', fade: 0.5, camadas: [
        c({ efeito: 'pulso', corA: '#d27c41', corB: '#ae8039', ritmo: 1, fundo: 0.25, espalhar: 0 })
      ] },
      { id: 'faiscas', nome: 'Faíscas', fade: 1, camadas: [
        c({ alvo: 'frente', corA: '#1f3358', intensidade: 0.4 }),
        c({ alvo: 'fundo', corA: '#5d7093', intensidade: 0.3 }),
        c({ alvo: 'ribalta', efeito: 'faiscas', corA: creme, ritmo: 0.5, densidade: 0.25 })
      ] },
      { id: 'refrao', nome: 'Refrão', fade: 0, camadas: [
        c({ alvo: 'frente', corA: creme }),
        c({ alvo: 'fundo', efeito: 'alternar', corA: '#e0ad47', corB: '#d27c41', ritmo: 1, unidade: 'refletor' }),
        c({ alvo: 'ribalta', efeito: 'perseguir', corA: creme, ritmo: 0.25, rastro: 3, direcao: 'vaivem' })
      ] },
      { id: 'strobo', nome: 'Strobo', fade: 0, camadas: [
        c({ efeito: 'strobo', corA: '#ffffff', ritmo: 0.25, duracao: 0.3 })
      ] },
      { id: 'escuro', nome: 'Escuro', fade: 1.5, camadas: [] }
    ]
  };
}

function exemploAjustes() {
  return limparAjustes({});
}

// ---------- Leitura e gravação ----------
export function criarDados(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const arquivos = {
    patch: { arquivo: path.join(dir, 'patch.json'), limpar: limparPatch, exemplo: exemploPatch },
    cenas: { arquivo: path.join(dir, 'cenas.json'), limpar: limparCenas, exemplo: exemploCenas },
    musicas: { arquivo: path.join(dir, 'musicas.json'), limpar: limparMusicas, exemplo: () => ({ musicas: [] }) },
    setlist: { arquivo: path.join(dir, 'setlist.json'), limpar: limparSetlist, exemplo: () => ({}) },
    ajustes: { arquivo: path.join(dir, 'ajustes.json'), limpar: limparAjustes, exemplo: exemploAjustes },
    cores: { arquivo: path.join(dir, 'cores.json'), limpar: limparCores, exemplo: () => ({ cores: [] }) },
    pedaleira: { arquivo: path.join(dir, 'pedaleira.json'), limpar: limparPedaleira, exemplo: () => ({ presets: [] }) }
  };

  const atual = {};
  let versao = 1;

  function gravar(chave, valor) {
    const { arquivo } = arquivos[chave];
    const tmp = `${arquivo}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(valor, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, arquivo); // inteiro ou nada
  }

  for (const [chave, a] of Object.entries(arquivos)) {
    let valor;
    try {
      const lido = JSON.parse(fs.readFileSync(a.arquivo, 'utf8'));
      valor = a.limpar(lido);
      // Formato antigo convertido ou campo novo (ex.: o código do painel): grava já, pra não mudar a cada abertura
      if (JSON.stringify(valor) !== JSON.stringify(lido)) gravar(chave, valor);
    } catch (err) {
      if (fs.existsSync(a.arquivo)) {
        // Arquivo estragado: guarda uma cópia antes de começar do zero
        const copia = `${a.arquivo}.estragado-${Date.now()}`;
        fs.copyFileSync(a.arquivo, copia);
        console.warn(`  ${path.basename(a.arquivo)} não abriu (${err.message}). Cópia em ${path.basename(copia)}.`);
      }
      valor = a.limpar(a.exemplo());
      gravar(chave, valor);
    }
    atual[chave] = valor;
  }

  return {
    chaves: Object.keys(arquivos),
    get versao() { return versao; },
    tudo() {
      return { versao, patch: atual.patch, cenas: atual.cenas.cenas, musicas: atual.musicas.musicas, setlist: atual.setlist, ajustes: atual.ajustes, cores: atual.cores.cores, pedaleira: atual.pedaleira.presets };
    },
    get patch() { return atual.patch; },
    get cenas() { return atual.cenas.cenas; },
    get musicas() { return atual.musicas.musicas; },
    get setlist() { return atual.setlist; },
    get ajustes() { return atual.ajustes; },
    get pedaleira() { return atual.pedaleira.presets; },
    limpar: (chave, body) => arquivos[chave].limpar(body),
    /**
     * ⌘S: guarda uma cópia do show inteiro em copias/AAAA-MM-DD_HH-MM-SS (as 30 mais novas ficam).
     * Igual à última, não repete: devolve a que já existe.
     */
    copiaDeSeguranca(agora = new Date()) {
      const pasta = path.join(dir, 'copias');
      fs.mkdirSync(pasta, { recursive: true });
      const conteudo = Object.fromEntries(Object.keys(arquivos).map(c => [c, JSON.stringify(atual[c], null, 2) + '\n']));
      const antigas = fs.readdirSync(pasta).filter(n => /^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d/.test(n)).sort();
      const ultima = antigas.at(-1);
      if (ultima && Object.entries(conteudo).every(([c, txt]) => {
        try { return fs.readFileSync(path.join(pasta, ultima, path.basename(arquivos[c].arquivo)), 'utf8') === txt; } catch { return false; }
      })) return { nome: ultima, nova: false };
      const p2 = n => String(n).padStart(2, '0');
      let nome = `${agora.getFullYear()}-${p2(agora.getMonth() + 1)}-${p2(agora.getDate())}_${p2(agora.getHours())}-${p2(agora.getMinutes())}-${p2(agora.getSeconds())}`;
      if (antigas.includes(nome)) nome += `-${antigas.filter(n => n.startsWith(nome)).length + 1}`;
      fs.mkdirSync(path.join(pasta, nome));
      for (const [c, txt] of Object.entries(conteudo)) fs.writeFileSync(path.join(pasta, nome, path.basename(arquivos[c].arquivo)), txt, 'utf8');
      for (const velha of [...antigas, nome].slice(0, -30)) fs.rmSync(path.join(pasta, velha), { recursive: true, force: true });
      return { nome, nova: true };
    },
    salvar(chave, body) {
      if (!arquivos[chave]) throw Object.assign(new Error('Não existe'), { status: 404 });
      const valor = arquivos[chave].limpar(body);
      gravar(chave, valor);
      atual[chave] = valor;
      versao++;
      return valor;
    }
  };
}
