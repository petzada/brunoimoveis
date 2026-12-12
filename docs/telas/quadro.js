// Só para os mockups: gera as partes repetidas das telas (barra de status, navegação, topo da ficha, cards).
// Não é parte do produto. Carregar depois de icones.js.
(function () {
  const I = n => `<svg class="ico"><use href="#i-${n}"/></svg>`;
  window.I = I;
  const SEL = { cabe: ['s-cabe','check','Cabe'], apertado: ['s-apertado','alerta','Apertado'], naocabe: ['s-naocabe','menos','Não cabe'], pend: ['s-pendente','relogio','Analisando'], enc: ['s-neutro','x','Encerrado'] };
  const meta = (q,b,v,a) => `<span>${I('cama')}${q}</span><span>${I('banho')}${b}</span><span>${I('carro')}${v}</span><span>${a} m²</span>`;
  function card(o) {
    const s = SEL[o.r];
    const foto = o.f === 'mapa' ? `<div class="foto foto-mapa"><span class="foto-legenda">Sem foto · ${o.bairro}</span>` : `<div class="foto foto-${o.f}">`;
    const h = o.h ? ' imovel-h' : '';
    return `<a class="card imovel${o.enc ? ' is-encerrado' : ''}" href="#"><div class="${o.h ? 'imovel-h' : ''}">${foto}<div class="sobre-foto"${o.h ? ' style="top:6px;left:6px;right:6px"' : ''}><span class="selo selo-sm ${s[0]}">${I(s[1])}${s[2]}</span>${o.h ? '' : `<button class="redondo${o.fav ? ' is-on' : ''}">${I('coracao')}</button>`}</div></div>
      <div class="imovel-corpo"><div class="imovel-preco"><strong>${o.p}</strong><span>${o.m || ''}</span></div>
      <p class="imovel-titulo">${o.t}</p><p class="imovel-local">${I('pin')}${o.bairro}, São Paulo</p>
      ${o.motivo ? `<p class="imovel-motivo ${o.mc || ''}">${I(o.mi || 'info')}${o.motivo}</p>` : o.d ? `<div class="imovel-meta">${o.meta ? meta(...o.meta.split(',')) : ''}<span style="margin-left:auto">${o.d}</span></div>` : ''}</div></div></a>`;
  }
  const NAV = [['casa','Início'],['upload','Analisar'],['coracao','Favoritos'],['usuario','Conta']];
  const NAVD = ['Início','Analisar edital','Favoritos','Conta'];
  const gen = {
    'x-status': () => `<div class="status"><span>9:41</span><span>●●● ▮</span></div>`,
    'x-nav': el => `<nav class="nav-inf">${NAV.map((n, i) => `<a class="nav-item${+el.getAttribute('sel') === i ? ' is-sel' : ''}">${I(n[0])}${n[1]}</a>`).join('')}</nav>`,
    'x-topo': el => `<header class="topo" style="position:static;background:#fff"><button class="redondo cinza">${I(el.getAttribute('icone') || 'esquerda')}</button><span class="titulo-tela">${el.getAttribute('t')}</span>${el.hasAttribute('sem-acao') ? '<span style="width:40px"></span>' : `<button class="redondo cinza${el.hasAttribute('fav') ? ' is-on' : ''}">${I(el.getAttribute('acao') || 'coracao')}</button>`}</header>`,
    'x-secoes': el => { const l = (el.getAttribute('lista') || 'Resumo,Custos,Riscos,Documentos,Pergunte').split(','); return `<div class="secoes" style="padding:0 16px">${l.map(s => `<button class="secao${s === el.getAttribute('sel') ? ' is-sel' : ''}">${s}</button>`).join('')}</div>`; },
    'x-desktopo': el => `<div class="barra-nav"><i></i><i></i><i></i><span>${el.getAttribute('url')}</span></div><header class="topo" style="position:static;padding:0 32px;height:72px"><span class="logo"><i></i>leilões</span><nav class="nav-topo" style="display:flex">${NAVD.map((n, i) => `<a class="${+el.getAttribute('sel') === i ? 'is-sel' : ''}">${n}</a>`).join('')}</nav><button class="redondo">${I('sino')}</button></header>`,
    'x-sitetopo': el => `<div class="barra-nav"><i></i><i></i><i></i><span>${el.getAttribute('url')}</span></div><header class="topo" style="position:static;padding:0 40px;height:72px;border-bottom:1px solid var(--color-divider)"><span class="logo"><i></i>leilões</span><nav style="display:flex;gap:28px;font-size:14px;font-weight:500;color:var(--color-text-muted)"><span>Como funciona</span><span>Glossário</span><span>Sobre o robô</span></nav><a class="btn btn-secondary btn-sm">Entrar</a></header>`,
    'x-lateral': el => {
      const sel = el.getAttribute('sel'), fund = el.getAttribute('papel') !== 'especialista';
      const G = [['Operação', [['pulso','Saúde',''],['camadas','Fila e lotes',''],['alerta','Revisões','7'],['atualizar','Reprocessar','']]],
                 ['Conteúdo', [['ajuste','Premissas',''],['livro','Regras de modalidade',''],['livro','Glossário','']]],
                 ['Pessoas', [['usuarios','Convites e lista','412']]],
                 ['Números', [['grafico','Custos',''],['grafico','Métricas','']]]];
      if (fund) G.push(['Só fundador', [['bandeira','Flags','']]]);
      const al = el.getAttribute('alerta') || '';
      return `<aside class="int-lateral"><span class="logo"><i></i>leilões <span class="caption muted" style="font-weight:500">interno</span></span>${G.map(g => `<p class="grupo-rot">${g[0]}</p>` + g[1].map(i => `<a class="int-item${i[1] === sel ? ' is-sel' : ''}">${I(i[0])}${i[1]}${i[1] === al ? `<span class="cont alerta">!</span>` : i[2] ? `<span class="cont">${i[2]}</span>` : ''}</a>`).join('')).join('')}<div class="int-quem"><b>${fund ? 'Fundador' : 'Especialista'}</b>${fund ? 'fundador@exemplo.com' : 'especialista@exemplo.com'}</div></aside>`;
    },
    'x-aviso-legal': () => `<div class="aviso a-info">${I('info')}<div>Análise automática; não substitui advogado. Confira o edital oficial antes de dar lance.</div></div>`,
  };
  function montar() {
    document.querySelectorAll('[data-card]').forEach(el => el.outerHTML = card(JSON.parse(el.dataset.card.replace(/'/g, '"'))));
    document.querySelectorAll('[data-meta]').forEach(el => el.outerHTML = meta(...el.dataset.meta.split(',')));
    Object.keys(gen).forEach(t => document.querySelectorAll(t).forEach(el => el.outerHTML = gen[t](el)));
    document.querySelectorAll('[data-i]').forEach(el => el.outerHTML = I(el.dataset.i));
  }
  addEventListener('DOMContentLoaded', montar);
})();
