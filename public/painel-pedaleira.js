// A pedaleira na tela de show: o último patch mandado, o próximo, e o painel de trocar na mão.
import { esc, estado, salvar } from './base.js';
import { icone } from './icones.js';
import { acaoPedaleira, corDoPreset, iconePedaleira, mandarPreset, nomeDoPreset, presets, situacao } from './pedaleira.js';

const chip = document.getElementById('as-pedaleira');
let afinando = false; // o que pedimos por último: a pedaleira não conta se está no afinador

const caixa = document.createElement('div');
caixa.className = 'modal-backdrop modal-cena modal-pedaleira';
caixa.innerHTML = `
  <div class="modal-card" role="dialog" aria-modal="true" aria-labelledby="pp-titulo">
    <div class="modal-head">
      <div class="mc-cabeca"><span class="rotulo">Valeton GP-200</span><strong id="pp-titulo">Pedaleira</strong></div>
      <button class="btn fantasma sm icone-so" data-pp="fechar" title="Fechar (Esc)" aria-label="Fechar">${icone('x', 14)}</button>
    </div>
    <div class="modal-corpo" id="pp-corpo"></div>
    <div class="modal-rodape"><span class="dica cresce">Trocar na mão vale até a próxima troca programada.</span><button class="btn primario sm" data-pp="fechar">Pronto</button></div>
  </div>`;
document.body.append(caixa);
const aberto = () => caixa.classList.contains('active');

function pintarCorpo(p) {
  const { texto, classe } = situacao(p);
  const html = `
    <div class="row"><i class="ponto ${classe}"></i><span class="dica">${esc(texto)}</span></div>
    <label class="check"><input type="checkbox" data-pp="ativa"${p.ativa ? ' checked' : ''} /><span>Automação<br><span class="dica">Manda as trocas e os toques da linha do tempo. Desligada, só o que você tocar aqui.</span></span></label>
    ${p.emUso === 'reserva' ? '<button class="btn secundario sm" data-pp="principal">Voltar pra saída principal</button>' : ''}
    <div class="pp-presets">${presets().map(x => `<button class="pp-preset${x.id === p.preset ? ' mandado' : ''}" data-pp="patch" data-v="${esc(x.id)}" style="--cor:${corDoPreset(x.id)}"${x.patch ? '' : ' disabled'}><strong>${esc(x.nome)}</strong><small>${x.patch || 'sem patch'}${x.id === p.preset ? ' · mandado' : x.id === p.proximo ? ' · a seguir' : ''}</small></button>`).join('')
      || '<div class="vazio" style="grid-column:1/-1">Nenhum preset ainda.<br><button class="btn secundario sm" data-ir="ajustes" style="margin-top:10px">Criar em Ajustes</button></div>'}</div>
    <button class="btn secundario sm${afinando ? ' ligado' : ''}" data-pp="afinador" aria-pressed="${afinando}">Afinador</button>
    <p class="dica">A pedaleira não confirma o que recebeu: “mandado” é o que saiu do Mac.</p>`;
  const corpo = caixa.querySelector('#pp-corpo');
  if (corpo._html === html) return;
  corpo._html = html;
  corpo.innerHTML = html;
}

/** A cada quadro da tela de show. */
export function pintarPedaleira(v) {
  const p = v.pedaleira;
  chip.hidden = !p || (!p.saida && !presets().length);
  if (chip.hidden) return;
  const { texto, classe } = situacao(p);
  const semSaida = classe === 'erro';
  const [rotulo, agora] = semSaida ? ['Pedaleira ', 'sem saída'] : !p.saida ? ['Pedaleira: ', 'escolher saída'] : !p.ativa ? ['Automação ', 'desligada']
    : ['Mandado: ', p.preset ? nomeDoPreset(p.preset) : '—'];
  const mao = rotulo === 'Mandado: ' && p.naMao ? ' (na mão)' : '';
  const depois = p.saida && p.ativa && !semSaida && p.proximo && p.proximo !== p.preset ? ` → ${nomeDoPreset(p.proximo)}` : '';
  const chave = JSON.stringify([rotulo, agora, mao, depois, texto, classe]);
  if (chip._chave !== chave) {
    chip._chave = chave;
    chip.classList.toggle('erro', semSaida);
    chip.title = `${rotulo}${agora}${mao}${depois}. ${texto} Clica pra trocar na mão.`;
    chip.innerHTML = `${iconePedaleira(12)}<span><span class="rotulo-longo">${rotulo}</span>${esc(agora)}<span class="rotulo-longo">${mao}</span>${esc(depois)}</span>`;
  }
  if (aberto()) pintarCorpo(p);
}

function fechar() { caixa.classList.remove('active'); }
chip.addEventListener('click', () => {
  if (!estado.vivo?.pedaleira) return;
  chip.blur();
  pintarCorpo(estado.vivo.pedaleira);
  caixa.classList.add('active');
});
caixa.addEventListener('click', async e => {
  if (e.target === caixa || e.target.closest('[data-ir]')) { fechar(); return; }
  const b = e.target.closest('[data-pp]');
  if (!b) return;
  switch (b.dataset.pp) {
    case 'fechar': fechar(); break;
    case 'patch': b.blur(); await mandarPreset(b.dataset.v); break;
    case 'principal': await acaoPedaleira('principal'); break;
    case 'afinador':
      if (await acaoPedaleira('afinador', { valor: !afinando })) afinando = !afinando;
      pintarCorpo(estado.vivo.pedaleira);
      break;
  }
});
caixa.addEventListener('change', e => {
  if (e.target.dataset.pp !== 'ativa') return;
  estado.dados.ajustes.pedaleira.ativa = e.target.checked;
  e.target.blur();
  salvar('ajustes', 0);
});
// Só o Esc é do painel: as teclas do show (GO, flash, blackout) continuam valendo com ele aberto
window.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !aberto()) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  fechar();
}, true);
