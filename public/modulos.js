// Visual e Letras: rodam num quadro por cima da tela de luz. Os botões ficam na mesma barra das abas (app.js).
const frame = document.querySelector('#modulo-visual');
let aba = 'luz';
let regiaoPedida = null;
const avisar = () => {
  if (aba !== 'luz') frame.contentWindow?.postMessage({ tipo: 'aba-visual', aba: aba === 'letras' ? 'letras' : 'cena', regiao: aba === 'letras' ? regiaoPedida : null }, location.origin);
};

/** 'visual', 'letras' ou 'luz' (volta pra aba que estava por baixo). */
export function abrirModulo(nome) {
  const mudou = aba !== nome;
  aba = nome;
  frame.hidden = nome === 'luz';
  if (!frame.src && nome !== 'luz') frame.src = '/visual/';
  avisar();
  pintarMenu();
  if (mudou) document.dispatchEvent(new CustomEvent('modulo', { detail: nome }));
}

let abaDeBaixo = 'show';
export function pintarMenu(nome = abaDeBaixo) {
  abaDeBaixo = nome;
  document.querySelectorAll('#menu button').forEach(b => {
    const ativo = aba === 'luz' ? b.dataset.tab === abaDeBaixo : b.dataset.modulo === aba;
    b.classList.toggle('active', ativo);
    if (ativo) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}

document.addEventListener('abrir-letra', e => { regiaoPedida = e.detail; abrirModulo('letras'); });
document.querySelectorAll('[data-modulo]').forEach(b => { b.onclick = () => { regiaoPedida = null; abrirModulo(b.dataset.modulo); }; });
frame.onload = avisar;
document.querySelector('#abrir-telao').onclick = () => window.open('/visual/?saida=1', 'mi-telao');
