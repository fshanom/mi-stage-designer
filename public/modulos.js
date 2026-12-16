const frame = document.querySelector('#modulo-visual');
let aba = 'luz';
function selecionar(nome) {
  aba = nome;
  frame.hidden = nome === 'luz';
  if (!frame.src && nome !== 'luz') frame.src = '/visual/';
  if (nome !== 'luz') frame.contentWindow?.postMessage({ tipo: 'aba-visual', aba: nome === 'letras' ? 'letras' : 'cena' }, location.origin);
  document.querySelectorAll('[data-modulo]').forEach(b => b.classList.toggle('ativo', b.dataset.modulo === nome));
}
document.querySelectorAll('[data-modulo]').forEach(b => b.onclick = () => selecionar(b.dataset.modulo));
frame.onload = () => selecionar(aba);
document.querySelector('#abrir-telao').onclick = () => window.open('/visual/?saida=1', 'mi-telao');
