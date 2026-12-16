// Montagem do palco: as torres, da esquerda pra direita de quem olha da plateia, com dois lugares cada
// ([em cima, embaixo], o id do refletor ou null). É só o desenho: não mexe em endereço, grupo nem cena.
// Usado pela tela e pelo servidor.
export const MAX_TORRES = 12;

/** Tira o que não existe mais no patch e o que está em dois lugares. */
export function limparPalco(palco, ids) {
  const livres = new Set(ids);
  const torres = (Array.isArray(palco?.torres) ? palco.torres : []).slice(0, MAX_TORRES)
    .map(t => [0, 1].map(i => (Array.isArray(t) && livres.delete(t[i]) ? t[i] : null)));
  return { emPe: palco?.emPe !== false, torres };
}

/** De 2 em 2, na ordem do patch: a primeira dupla na direita, debaixo pra cima. */
export function torresDePares(ids) {
  const torres = [];
  for (let i = 0; i < ids.length && torres.length < MAX_TORRES; i += 2) torres.unshift([ids[i + 1] ?? null, ids[i]]);
  return torres;
}

/** Quem não está em nenhuma torre. */
export const foraDasTorres = (palco, ids) => ids.filter(id => !palco.torres.some(t => t.includes(id)));

/** Põe o refletor num lugar. Se já tem um lá, os dois trocam. */
export function porNaTorre(palco, id, torre, lugar) {
  const de = palco.torres.find(t => t.includes(id));
  const antes = palco.torres[torre][lugar];
  if (de) de[de.indexOf(id)] = antes;
  palco.torres[torre][lugar] = id;
}
