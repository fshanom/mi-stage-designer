// O setlist do MI Playback vira o repertório daqui. A ordem e as músicas são editadas só lá;
// as cues são só daqui e ficam presas à música (pelo GUID da região), não ao setlist.
//
// Regra principal: nunca apaga música nem cue. Música que saiu do setlist só vai pro fim da lista.
import crypto from 'node:crypto';
import { mapaDaRegiao } from '../public/mapa.js';

export const MAX_MUSICAS = 500;

export const normalizarNome = s => String(s || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * musicas: as daqui. recebido: a mensagem `setlist` do MI Playback.
 * Devolve { musicas, setlist } novos, sem mexer nos que recebeu. Pode rodar quantas vezes quiser.
 */
export function sincronizar(musicas, recebido) {
  const lista = musicas.map(m => ({ ...m }));
  const regioes = (recebido.regioes || []).filter(r => r.guid);
  const porGuid = new Map(regioes.map(r => [r.guid, r]));
  const livre = m => !m.guid || !porGuid.has(m.guid); // não está presa a outra região deste projeto
  const preferirComCues = achadas => achadas.find(m => m.cues.length || m.telao?.length || m.patches?.length || m.toques?.length) || achadas[0] || null;

  function ligar(m, r) {
    if (m.guid === r.guid && m.regiao !== r.nome && normalizarNome(m.nome) === normalizarNome(m.regiao)) {
      m.nome = r.nome; // renomeada no Reaper; nome escolhido à mão aqui fica
    }
    m.guid = r.guid;
    m.regiao = r.nome;
    const mapa = mapaDaRegiao(r);
    if (mapa) m.mapa = mapa;
    if (r.bpm) {
      // Com o mapa de tempo, quem manda é o Reaper. Sem ele (MI Playback antigo), o BPM acompanha o Reaper enquanto ninguém mudou ele aqui
      if (mapa || (m.bpmRegiao && m.bpm === m.bpmRegiao)) m.bpm = r.bpm;
      m.bpmRegiao = r.bpm;
    }
  }

  // 1) quem já está ligada a uma região do projeto
  for (const m of lista) if (porGuid.has(m.guid)) ligar(m, porGuid.get(m.guid));

  const itens = [];
  for (const it of recebido.itens || []) {
    const r = porGuid.get(it.guid) || null;
    const nome = normalizarNome(r?.nome ?? it.nome);
    let m = it.guid ? preferirComCues(lista.filter(x => x.guid === it.guid)) : null;
    // 2) mesma música de outro projeto (ou cadastrada à mão): liga pelo nome
    if (!m) {
      m = preferirComCues(lista.filter(x => livre(x) && normalizarNome(x.regiao) === nome))
        || preferirComCues(lista.filter(x => livre(x) && normalizarNome(x.nome) === nome));
      if (m && r) ligar(m, r);
    }
    // 3) música nova
    if (!m && r && lista.length < MAX_MUSICAS) {
      m = {
        id: crypto.randomBytes(5).toString('hex'), nome: r.nome, regiao: r.nome, guid: r.guid,
        bpm: r.bpm || 120, bpmRegiao: r.bpm || null, offset: 0, mapa: mapaDaRegiao(r), cues: [], acentos: [], telao: [], patches: [], toques: []
      };
      lista.push(m);
    }
    if (!m) continue;
    itens.push({
      musica: m.id, uid: it.uid || null, pular: Boolean(it.pular), nota: it.nota || '', fim: it.fim,
      dur: Array.isArray(it.seg) ? it.seg[1] - it.seg[0] : null
    });
  }

  const ordem = new Map();
  itens.forEach(i => { if (!ordem.has(i.musica)) ordem.set(i.musica, ordem.size); });
  const dentro = lista.filter(m => ordem.has(m.id)).sort((a, b) => ordem.get(a.id) - ordem.get(b.id));
  return {
    musicas: [...dentro, ...lista.filter(m => !ordem.has(m.id))],
    setlist: { nome: recebido.nome || '', projeto: recebido.proj || '', itens }
  };
}

/** A região de uma música: pelo GUID e, se não tiver, pelo nome dela ou da música. */
export function regiaoDaMusica(m, regioes) {
  const nomes = [normalizarNome(m.regiao), normalizarNome(m.nome)].filter(Boolean);
  return (m.guid && regioes.find(r => r.guid === m.guid)) || regioes.find(r => nomes.includes(normalizarNome(r.nome))) || null;
}

/** Aplica nos dados só quando algo mudou de fato. Devolve true se gravou. */
export function criarSincronia({ dados, reaper }) {
  let ultimo = null;
  function aplicar(recebido) {
    const novo = sincronizar(dados.musicas, recebido);
    let mudou = false;
    for (const [chave, valor, atual] of [
      ['musicas', { musicas: novo.musicas }, { musicas: dados.musicas }],
      ['setlist', novo.setlist, dados.setlist]
    ]) {
      if (JSON.stringify(dados.limpar(chave, valor)) === JSON.stringify(atual)) continue;
      dados.salvar(chave, valor);
      mudou = true;
    }
    return mudou;
  }
  // Setlist vazio também vale (acabou de ser criado): as músicas só vão pra "Fora do setlist"
  const valido = s => Array.isArray(s?.itens);
  return {
    /** A cada quadro da tela: só trabalha quando chega uma versão nova do setlist. */
    conferir() {
      const s = reaper.estado.setlist;
      if (!valido(s) || s.v === ultimo) return false;
      ultimo = s.v;
      return aplicar(s);
    },
    /** Botão Sincronizar: busca o setlist de novo e aplica, mesmo que a versão seja a mesma. */
    async forcar() {
      const antes = JSON.stringify([dados.setlist, dados.musicas]);
      const s = await reaper.buscarSetlist();
      ultimo = s.v;
      aplicar(s);
      return {
        // o automático pode ter aplicado enquanto esperava: vale a diferença desde o clique
        mudou: antes !== JSON.stringify([dados.setlist, dados.musicas]),
        nome: dados.setlist.nome, total: dados.setlist.itens.length
      };
    },
    /** A tela gravou a lista inteira: repõe o que ela ainda não sabia. */
    reconciliar() {
      const s = reaper.estado.setlist;
      return valido(s) ? aplicar(s) : false;
    }
  };
}
