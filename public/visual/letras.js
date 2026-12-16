// Letras: as regras puras (texto, tempos, o que aparece em cada instante).
// Não mexe na tela, então dá pra testar no Node (vm) sem navegador.
(function (root) {
  'use strict';

  const ENTRADA = 0.22;   // s: a linha surge e sobe
  const SAIDA = 0.15;     // s: a linha some antes da próxima
  const ACENDER = 0.12;   // s: a palavra cantada acende
  const SILABA = 0.3;     // s: duração média de uma sílaba cantada (pra distribuir palavras sem marcação)

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  /** Nome sem acento, minúsculo e sem espaço sobrando: liga a ficha à região do Reaper. */
  function normalizarNome(nome) {
    return String(nome || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function slug(nome) {
    return normalizarNome(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'musica';
  }

  /** Sílabas aproximadas (grupos de vogais). Só serve pra dividir o tempo entre as palavras. */
  function contarSilabas(palavra) {
    const grupos = String(palavra).toLowerCase().match(/[aeiouyáéíóúâêôãõàü]+/g);
    return grupos ? grupos.length : 1;
  }

  /**
   * Uma linha da letra vira palavras com trechos de estilo:
   * *assim* = Newsreader Italic · **assim** = Grenze Gotisch (guia, seção 4).
   */
  function analisarLinha(original) {
    const palavras = [];
    let ital = false;
    let got = false;
    let atual = null;
    let i = 0;
    while (i < original.length) {
      if (original.startsWith('**', i)) { got = !got; i += 2; continue; }
      if (original[i] === '*') { ital = !ital; i += 1; continue; }
      if (/\s/.test(original[i])) { atual = null; i += 1; continue; }
      const estilo = got ? 'gotica' : ital ? 'italica' : 'normal';
      if (!atual) { atual = { trechos: [] }; palavras.push(atual); }
      const ult = atual.trechos[atual.trechos.length - 1];
      if (ult && ult.estilo === estilo) ult.texto += original[i];
      else atual.trechos.push({ texto: original[i], estilo });
      i += 1;
    }
    // Destaques = trechos com estilo seguidos (palavras vizinhas no mesmo estilo contam uma vez)
    let destaques = 0;
    let anterior = 'normal';
    for (const p of palavras) {
      p.texto = p.trechos.map((t) => t.texto).join('');
      p.silabas = contarSilabas(p.texto);
      for (const t of p.trechos) {
        if (t.estilo !== 'normal' && t.estilo !== anterior) destaques += 1;
        anterior = t.estilo;
      }
    }
    const limpo = palavras.map((p) => p.texto).join(' ');
    return { original, texto: limpo, chave: normalizarNome(limpo), palavras, destaques };
  }

  /** Texto colado → linhas. Linha vazia separa estrofe; [Refrão] e afins são rótulos e não aparecem. */
  function analisarTexto(texto) {
    return String(texto || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^\[.*\]$/.test(l))
      .map(analisarLinha)
      .filter((l) => l.palavras.length > 0);
  }

  /**
   * Quando o texto muda, reaproveita os tempos já marcados:
   * casa as linhas pelo texto; uma linha só corrigida (erro de digitação) mantém o tempo.
   */
  function realinhar(linhas, antigos) {
    antigos = Array.isArray(antigos) ? antigos : [];
    const res = [];
    let j = 0;
    for (let i = 0; i < linhas.length; i++) {
      const chave = linhas[i].chave;
      let k = -1;
      for (let x = j; x < Math.min(antigos.length, j + 8); x++) {
        if (antigos[x] && antigos[x].chave === chave) { k = x; break; }
      }
      if (k >= 0) {
        res.push({ ...antigos[k], chave });
        j = k + 1;
      } else if (j < antigos.length && !linhas.slice(i + 1).some((l) => l.chave === antigos[j].chave)) {
        const a = antigos[j];
        const palavras = Array.isArray(a.palavras) && a.palavras.length === linhas[i].palavras.length ? a.palavras : null;
        res.push({ chave, inicio: a.inicio ?? null, fim: a.fim ?? null, palavras });
        j += 1;
      } else {
        res.push({ chave, inicio: null, fim: null, palavras: null });
      }
    }
    return res;
  }

  const marcado = (v) => typeof v === 'number' && Number.isFinite(v);

  /** Até quando a linha i fica na tela. */
  function fimDaLinha(tempos, i, duracao) {
    const t = tempos[i];
    let fim = Infinity;
    for (let x = 0; x < tempos.length; x++) {
      const o = tempos[x];
      if (x !== i && o && marcado(o.inicio) && o.inicio > t.inicio && o.inicio < fim) fim = o.inicio;
    }
    if (marcado(t.fim) && t.fim > t.inicio && t.fim < fim) fim = t.fim;
    if (marcado(duracao) && duracao > t.inicio && duracao < fim) fim = duracao;
    return fim;
  }

  /** Quando cada palavra é cantada: a marcação, ou dividida pelas sílabas. */
  function temposDasPalavras(linha, tempo, fim) {
    const n = linha.palavras.length;
    if (Array.isArray(tempo.palavras) && tempo.palavras.length === n && tempo.palavras.every(marcado)) {
      return tempo.palavras;
    }
    const total = linha.palavras.reduce((s, p) => s + p.silabas, 0);
    const disponivel = Number.isFinite(fim) ? (fim - tempo.inicio) * 0.9 : Infinity;
    const span = Math.max(0.2, Math.min(disponivel, total * SILABA));
    const out = [];
    let acum = 0;
    for (const p of linha.palavras) {
      out.push(tempo.inicio + (span * acum) / total);
      acum += p.silabas;
    }
    return out;
  }

  /**
   * O que aparece no instante t (segundos desde o início da música).
   * Retorna null se não há linha na tela.
   */
  function linhaNoTempo(linhas, tempos, t, duracao) {
    if (!Array.isArray(linhas) || !Array.isArray(tempos)) return null;
    let idx = -1;
    for (let i = 0; i < linhas.length; i++) {
      const tp = tempos[i];
      if (tp && marcado(tp.inicio) && tp.inicio <= t && (idx < 0 || tp.inicio >= tempos[idx].inicio)) idx = i;
    }
    if (idx < 0) return null;
    const tempo = tempos[idx];
    const fim = fimDaLinha(tempos, idx, duracao);
    if (t >= fim) return null;
    const linha = linhas[idx];
    const tp = temposDasPalavras(linha, tempo, fim);
    return {
      indice: idx,
      linha,
      inicio: tempo.inicio,
      fim,
      entrada: clamp01((t - tempo.inicio) / ENTRADA),
      saida: Number.isFinite(fim) ? clamp01((fim - t) / SAIDA) : 1,
      palavras: tp.map((tk) => clamp01((t - tk) / ACENDER)),
    };
  }

  /** Duração pro MP4: a da região; sem região, o fim da última linha + 3 s. */
  function duracaoDaMusica(musica, linhas) {
    if (marcado(musica.duracao) && musica.duracao > 0) return musica.duracao;
    let ultimo = 0;
    (musica.tempos || []).forEach((tp, i) => {
      if (!tp || !marcado(tp.inicio)) return;
      const fim = marcado(tp.fim) ? tp.fim : tp.inicio + Math.max(2, (linhas[i] ? linhas[i].palavras.length : 4) * 0.5);
      ultimo = Math.max(ultimo, fim);
    });
    return ultimo > 0 ? ultimo + 3 : 0;
  }

  // ---------------------------------------------------------------------------
  // Marcação automática: casar o que a IA devolveu com as palavras da letra
  // ---------------------------------------------------------------------------
  const soLetras = (s) => normalizarNome(s).replace(/[^a-z0-9]/g, '');

  /** Mapa de caracteres a→b pela maior subsequência comum (os textos quase sempre são iguais). */
  function mapearCaracteres(a, b) {
    const n = a.length;
    const m = b.length;
    const mapa = new Int32Array(n).fill(-1);
    if (!n || !m) return mapa;
    const W = m + 1;
    const dp = new Uint16Array((n + 1) * W);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * W + j] = a[i] === b[j]
          ? dp[(i + 1) * W + j + 1] + 1
          : Math.max(dp[(i + 1) * W + j], dp[i * W + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { mapa[i] = j; i++; j++; }
      else if (dp[(i + 1) * W + j] >= dp[i * W + j + 1]) i++;
      else j++;
    }
    return mapa;
  }

  /**
   * palavrasIA: [[texto, inicio, fim, probabilidade], ...] na ordem do áudio.
   * Devolve os tempos de cada linha (com as palavras) e a confiança (0 a 1).
   * Pausa maior que `pausa` segundos depois de uma linha limpa a tela (solo, fim).
   */
  function casarAlinhamento(linhas, palavrasIA, opcoes = {}) {
    const pausa = opcoes.pausa ?? 2.5;
    const nossas = [];
    let fluxoA = '';
    linhas.forEach((l, i) => l.palavras.forEach((p, k) => {
      const t = soLetras(p.texto);
      nossas.push({ i, k, ini: fluxoA.length, len: t.length });
      fluxoA += t;
    }));
    let fluxoB = '';
    const dono = [];
    palavrasIA.forEach((w, j) => {
      const t = soLetras(w[0]);
      for (let c = 0; c < t.length; c++) dono.push(j);
      fluxoB += t;
    });
    const mapa = fluxoA === fluxoB ? null : mapearCaracteres(fluxoA, fluxoB);
    const ia = (c) => (mapa ? mapa[c] : c);

    // Cada palavra da letra: a primeira e a última palavra da IA que ela cobre
    const casadas = nossas.map((w) => {
      let j0 = -1;
      let j1 = -1;
      for (let c = w.ini; c < w.ini + w.len; c++) {
        const b = ia(c);
        if (b < 0) continue;
        if (j0 < 0) j0 = dono[b];
        j1 = dono[b];
      }
      if (j0 < 0) return { ...w, inicio: null, fim: null, prob: null };
      const probs = [];
      for (let j = j0; j <= j1; j++) probs.push(palavrasIA[j][3]);
      let inicio = palavrasIA[j0][1];
      const fim = palavrasIA[j1][2];
      // Depois de uma pausa, o Whisper estica a 1ª palavra da linha pra trás até encostar na anterior
      // (ou no começo do áudio). Grudada + longa demais pras sílabas = o início real é perto do fim.
      if (w.k === 0) {
        const fimAnterior = j0 > 0 ? palavrasIA[j0 - 1][2] : 0;
        const grudada = inicio - fimAnterior < 0.1;
        const limite = 0.3 + 0.15 * linhas[w.i].palavras[0].silabas;
        if (grudada && fim - inicio > limite) inicio = fim - limite;
      }
      return { ...w, inicio, fim, prob: probs.reduce((s, x) => s + x, 0) / probs.length };
    });

    // Palavras sem par: tempo interpolado entre as vizinhas; sempre em ordem
    for (let x = 0; x < casadas.length; x++) {
      if (marcado(casadas[x].inicio)) continue;
      let a = x - 1;
      while (a >= 0 && !marcado(casadas[a].inicio)) a--;
      let b = x + 1;
      while (b < casadas.length && !marcado(casadas[b].inicio)) b++;
      const ta = a >= 0 ? casadas[a].fim : (b < casadas.length ? casadas[b].inicio : 0);
      const tb = b < casadas.length ? casadas[b].inicio : ta + 0.5 * (x - a);
      const frac = (x - a) / (b - a);
      casadas[x].inicio = ta + (tb - ta) * frac;
      casadas[x].fim = casadas[x].inicio;
      casadas[x].prob = 0;
    }
    for (let x = 1; x < casadas.length; x++) {
      if (casadas[x].inicio < casadas[x - 1].inicio) casadas[x].inicio = casadas[x - 1].inicio;
    }

    const tempos = linhas.map((l) => ({ chave: l.chave, inicio: null, fim: null, palavras: [], confianca: null }));
    const fins = linhas.map(() => 0);
    const somaProb = linhas.map(() => 0);
    for (const c of casadas) {
      const tp = tempos[c.i];
      tp.palavras[c.k] = c.inicio;
      if (c.k === 0) tp.inicio = c.inicio;
      fins[c.i] = Math.max(fins[c.i], c.fim ?? c.inicio);
      somaProb[c.i] += c.prob || 0;
    }
    tempos.forEach((tp, i) => {
      const n = linhas[i].palavras.length;
      tp.confianca = n ? Math.round((somaProb[i] / n) * 100) / 100 : null;
      const prox = tempos[i + 1];
      if (prox && marcado(prox.inicio) && prox.inicio - fins[i] > pausa) tp.fim = fins[i] + 0.8;
      else if (!prox) tp.fim = fins[i] + 1.5;
    });
    return tempos;
  }

  function formatarTempo(s, centesimos = true) {
    if (!marcado(s)) return '—';
    const neg = s < 0;
    s = Math.abs(s);
    const m = Math.floor(s / 60);
    const r = s - m * 60;
    const seg = centesimos ? r.toFixed(2).padStart(5, '0') : String(Math.floor(r)).padStart(2, '0');
    return `${neg ? '-' : ''}${m}:${seg}`;
  }

  root.MI_LETRA = {
    ENTRADA, SAIDA, ACENDER,
    normalizarNome, slug, contarSilabas,
    analisarLinha, analisarTexto, realinhar,
    temposDasPalavras, linhaNoTempo, fimDaLinha, duracaoDaMusica, formatarTempo, marcado,
    casarAlinhamento, mapearCaracteres,
  };
})(typeof window !== 'undefined' ? window : globalThis);
