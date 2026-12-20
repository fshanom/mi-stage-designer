// Cenas e paletas do telão, pro Visual e pra linha do tempo.
((root) => {
  'use strict';
  const SCENES = [
    { id: 0,  slug: 'halftone-led',       name: 'Halftone LED',      desc: 'Matriz quadrada LED' },
    { id: 1,  slug: 'bayer-dither',       name: 'Bayer Dither',      desc: 'Pontilhado 8×8 vinil' },
    { id: 2,  slug: 'tunel-infinito',     name: 'Túnel Oval',        desc: 'Anéis ovais contínuos' },
    { id: 3,  slug: 'mural-cinetico',     name: 'Mural Cinético',    desc: 'Parede infinita de logos' },
    { id: 4,  slug: 'topografia',         name: 'Topografia',        desc: 'Curvas densas de palco' },
    { id: 5,  slug: 'scanwave',           name: 'Ondas de Pulso',    desc: 'Camadas osciloscópio' },
    { id: 6,  slug: 'grade-3d',           name: 'Grade 3D',          desc: 'Horizonte infinito' },
    { id: 7,  slug: 'vortice',            name: 'Vórtice Radial',    desc: 'Feixes halftone girando' },
    { id: 8,  slug: 'chuva-led',          name: 'Chuva LED',         desc: 'Cascatas digitais em loop' },
    { id: 9,  slug: 'colunas-brutalistas',name: 'Colunas Vidro',     desc: 'Pilares canelados dither' },
    { id: 10, slug: 'onda-liquida',       name: 'Onda Líquida',      desc: 'Tinta fluida serigrafia' },
    { id: 11, slug: 'interferencia-moire',name: 'Moiré Óptico',      desc: 'Anéis de interferência' },
    { id: 12, slug: 'camara-cubica',      name: 'Câmara Cúbica',     desc: 'Corredor quadrado 3D' },
    { id: 13, slug: 'espectro-solido',    name: 'Espectro LED',      desc: 'Barras harmônicas palco' },
    { id: 14, slug: 'campo-estelar',      name: 'Campo Estelar',     desc: 'Partículas em dobra' },
    { id: 15, slug: 'xadrez-cinetico',    name: 'Xadrez Op-Art',     desc: 'Grade distorcida fluida' },
    { id: 16, slug: 'carregando',         name: 'Carregando',        desc: 'Barra que enche no tamanho do trecho' },
    { id: 17, slug: 'sangue',             name: 'Sangue',            desc: 'Células correndo no vaso, no pulso' },
    { id: 18, slug: 'cor-solida',         name: 'Cor sólida',        desc: 'Uma cor só, parada', cores: ['primary'] },
    { id: 19, slug: 'pulso',              name: 'Pulso',             desc: 'Acende a cada batida', cores: ['primary', 'bg', 'secondary'] },
    { id: 20, slug: 'degrade',            name: 'Degradê',           desc: 'Duas cores girando devagar', cores: ['primary', 'secondary', 'bg'] },
    { id: 21, slug: 'strobo',             name: 'Strobo',            desc: 'Clarão seco no tempo', cores: ['primary', 'bg'] },
    { id: 22, slug: 'feixes',             name: 'Feixes de luz',     desc: 'Canhões varrendo na fumaça' },
    { id: 23, slug: 'fumaca',             name: 'Fumaça',            desc: 'Névoa colorida subindo' },
    { id: 24, slug: 'estatica',           name: 'Estática',          desc: 'Chiado de TV e glitch' },
    { id: 25, slug: 'faixas',             name: 'Faixas',            desc: 'Listras largas de cor passando' },
    { id: 26, slug: 'chamas',             name: 'Chamas',            desc: 'Fogo subindo do chão do palco' },
    { id: 27, slug: 'faiscas',            name: 'Faíscas',           desc: 'Brasas subindo, pós-pirotecnia' },
    { id: 28, slug: 'tempestade',         name: 'Tempestade',        desc: 'Nuvens e raio na batida' },
    { id: 29, slug: 'contraluz',          name: 'Contraluz',         desc: 'Luz atrás da banda: silhueta' },
    { id: 30, slug: 'blinder',            name: 'Blinder',           desc: 'Lâmpadas estourando na batida' },
    { id: 31, slug: 'lasers',             name: 'Lasers',            desc: 'Leques varrendo e se cruzando' },
    { id: 32, slug: 'paredao',            name: 'Paredão',           desc: 'Caixas de guitarra socando' },
    { id: 33, slug: 'filme-velho',        name: 'Filme velho',       desc: 'Projeção riscada, pra balada' }
  ];

  // Paletas do manual (guia de identidade, seção 3). Os nomes das cores são músicas da banda.
  // bg = fundo · primary = gráfico · secondary = meio-tom · accent = vinheta · logo = logo e texto
  const PALETTE_GROUPS = [
    { id: 'tradicional', name: 'Tradicional · padrão' },
    { id: 'azuis', name: 'Azuis · uso pontual' },
    { id: 'oqpf', name: 'Era “O Que Posso Fazer?”' }
  ];
  const PALETTES = [
    { id: 'funeral', group: 'tradicional', name: 'Funeral da saudade', desc: 'Preto + creme', bg: '#111314', primary: '#e8e3d1', secondary: '#6f6c64', accent: '#050606', logo: '#e8e3d1' },
    { id: 'funeral-cinzas', group: 'tradicional', name: 'Funeral · cinzas', desc: 'Gráfico discreto, logo em creme', bg: '#111314', primary: '#a9a69d', secondary: '#6f6c64', accent: '#050606', logo: '#e8e3d1' },
    { id: 'diagnostico', group: 'tradicional', name: 'Diagnóstico', desc: 'Creme + preto (invertido)', bg: '#e8e3d1', primary: '#111314', secondary: '#a9a69d', accent: '#6f6c64', logo: '#111314' },
    { id: 'diagnostico-omissao', group: 'azuis', name: 'Diagnóstico + Omissão', desc: 'Creme com navy e ardósia', bg: '#e8e3d1', primary: '#1f3358', secondary: '#5d7093', accent: '#111314', logo: '#1f3358' },
    { id: 'omissao', group: 'azuis', name: 'Omissão', desc: 'Navy + creme', bg: '#1f3358', primary: '#e8e3d1', secondary: '#5d7093', accent: '#111314', logo: '#e8e3d1' },
    { id: 'oqpf-ouro', group: 'oqpf', name: 'Ouro na mata', desc: 'Escuro esverdeado + ouro', bg: '#181f1f', primary: '#e0ad47', secondary: '#475f44', accent: '#0b0f0f', logo: '#e0ad47' },
    { id: 'oqpf-verde', group: 'oqpf', name: 'Verde profundo', desc: 'Verde + ocre', bg: '#18433c', primary: '#ae8039', secondary: '#475f44', accent: '#181f1f', logo: '#e0ad47' },
    { id: 'oqpf-terracota', group: 'oqpf', name: 'Terracota', desc: 'Escuro + terracota + ouro', bg: '#181f1f', primary: '#d27c41', secondary: '#ae8039', accent: '#0b0f0f', logo: '#e0ad47' }
  ];

  root.MI_CATALOGO = { SCENES, PALETTE_GROUPS, PALETTES };
})(globalThis);
