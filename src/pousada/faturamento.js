/* Green, parte Pousada: src/pousada/faturamento.js
   Faturamento (#/pousada/faturamento?de=AAAA-MM&ate=AAAA-MM): números do período (receita, ocupação, ADR, RevPAR,
   reservas e noites), receita por mês em barras (HTML e CSS, sem biblioteca), participação por canal, e a tabela mês a
   mês com a comparação contra o mês anterior e contra o mesmo mês do ano anterior quando há dado.

   Cada mês usa o relatório do HMAX quando o arquivo traz a linha dele (faturamento.porMes); sem ela, a estimativa pelas
   reservas, contada pela noite dormida (ver modelo.js), com a etiqueta "estimativa". Mês depois do mês de hoje é
   receita já reservada, "na carteira", e pode mudar com cancelamento. Mês estimado que a leitura não cobre inteiro é
   medido só no trecho coberto e não entra em comparação.

   O resumo do topo (16/12/2026) soma cada reserva uma vez quando o período tem vários meses (modelo.resumoDoPeriodo):
   o relatório do HMAX conta a reserva inteira em cada mês que ela toca, e somar os meses repetia reserva. */

import * as util from '../util.js';
import * as ui from '../ui.js';
import { icone } from '../icones.js';
import * as modelo from './modelo.js';
import * as comum from './comum.js';

const { esc } = util;
const MES_VALIDO = /^\d{4}-(0[1-9]|1[0-2])$/;
const ORDEM = modelo.ORDEM_CANAIS;

/** Período da rota, preso aos meses que a base tem. Sem pedido: todos os meses da base. */
function periodoDe(query, meses) {
  const primeiro = meses[0], ultimo = meses[meses.length - 1];
  let de = MES_VALIDO.test(query.de || '') ? query.de : primeiro;
  let ate = MES_VALIDO.test(query.ate || '') ? query.ate : ultimo;
  if (de < primeiro) de = primeiro;
  if (ate > ultimo) ate = ultimo;
  if (de > ultimo) de = ultimo;
  if (ate < primeiro) ate = primeiro;
  if (ate < de) { const t = de; de = ate; ate = t; }
  return { de, ate, tudo: de === primeiro && ate === ultimo };
}

function filtroHTML(meses, periodo) {
  const opcoes = (sel) => meses.map((m) => '<option value="' + m + '"' + (m === sel ? ' selected' : '') + '>' + esc(util.MESES_ABR[Number(m.slice(5, 7)) - 1] + ' de ' + m.slice(0, 4)) + '</option>').join('');
  return '<form class="pz-filtro" aria-label="Período">' +
    '<div class="pz-filtro-campo"><label class="campo-rotulo" for="pz-fat-de">De</label>' +
      '<select class="selecao" id="pz-fat-de" data-acao="pz:de">' + opcoes(periodo.de) + '</select></div>' +
    '<div class="pz-filtro-campo"><label class="campo-rotulo" for="pz-fat-ate">Até</label>' +
      '<select class="selecao" id="pz-fat-ate" data-acao="pz:ate">' + opcoes(periodo.ate) + '</select></div>' +
    '<button type="button" class="btn btn-fantasma btn-pq pz-filtro-tudo" data-acao="pz:tudo"' + (periodo.tudo ? ' disabled' : '') + '>Todos os meses</button>' +
    '</form>';
}

function resumoHTML(r, linhas) {
  const temFuturo = linhas.some((l) => l.futuro || l.atual);
  const perdidas = r.canceladas + r.noShow;
  const item = (rotulo, valor, sub) => '<div class="pz-numero"><span class="pz-numero-rotulo">' + esc(rotulo) + '</span>' +
    '<span class="pz-numero-valor">' + esc(valor) + '</span>' + (sub ? '<span class="pz-numero-sub">' + esc(sub) + '</span>' : '') + '</div>';
  return '<section class="pz-numeros pz-numeros-6" aria-label="Resumo do período">' +
    item('Receita', comum.moeda(r.receita), temFuturo ? 'inclui o que já está reservado' : 'noites já dormidas') +
    item('Ocupação', comum.pct(r.ocupacao), comum.numero(r.noitesNoPeriodo != null ? r.noitesNoPeriodo : r.noites) + ' de ' + comum.numero(r.capacidade) + ' noites') +
    item('Diária média', comum.moeda(r.adr), 'por noite vendida') +
    item('Receita por quarto', comum.moeda(r.revpar), 'por quarto e dia disponível') +
    item('Reservas', comum.numero(r.reservas), perdidas ? util.plural(perdidas, 'cancelada ou falta à parte', 'canceladas ou faltas à parte') : 'com entrada no período') +
    item('Noites vendidas', comum.numero(r.noites), r.metodo === 'reserva-unica' ? 'estadias inteiras das reservas somadas' : util.plural(r.dias, 'dia', 'dias') + ' no período') +
    '</section>' + metodoHTML(r, linhas);
}

/* A regra da soma, dita na tela (16/12/2026): o mês isolado segue o método da casa do HMAX, em que a reserva entra
   inteira em cada mês que toca; o período de vários meses soma cada reserva uma vez. */
function metodoHTML(r, linhas) {
  const doHmax = linhas.some((l) => l.fonte === 'hmax');
  if (r.metodo === 'mes') {
    return doHmax ? '<p class="pz-nota pz-metodo">Mês do relatório do HMAX, pelo método da casa: cada reserva que encosta no mês entra com o valor inteiro, mesmo a que começa no mês anterior ou termina no seguinte.</p>' : '';
  }
  if (r.metodo === 'reserva-unica') {
    const dif = r.somaDosMeses - r.receita;
    return '<p class="pz-nota pz-metodo">' + icone('info', 16) + '<span>Período de ' + util.plural(linhas.length, 'mês', 'meses') + ': cada reserva somada uma vez. ' +
      (r.repetidas
        ? esc(util.plural(r.repetidas, 'reserva toca', 'reservas tocam') + ' mais de um mês e ' + (r.repetidas === 1 ? 'aparece' : 'aparecem') + ' em cada um deles na tabela mês a mês, que segue o método da casa do HMAX. Somar os meses daria ' + comum.moeda(r.somaDosMeses) + (dif > 0.5 ? ', ' + comum.moeda(dif) + ' a mais.' : '.'))
        : 'Nenhuma reserva do período toca dois meses.') +
      '</span></p>';
  }
  return '<p class="pz-nota pz-metodo">' + icone('alerta', 16) + '<span>Soma dos meses. O relatório do HMAX de algum mês não bate com as reservas da leitura, então não deu para tirar as reservas que aparecem em dois meses: o total do período pode contar a mesma reserva duas vezes.</span></p>';
}

function graficoHTML(linhas) {
  const maximo = linhas.reduce((m, l) => Math.max(m, l.receita), 0) || 1;
  const descricao = linhas.map((l) => comum.nomeDoMes(l.mes) + ' ' + comum.moedaCurta(l.receita)).join(', ');
  return '<section class="pz-bloco" aria-labelledby="pz-graf-titulo">' +
    '<h2 class="pz-titulo" id="pz-graf-titulo">Receita por mês <span class="pz-mudo pz-titulo-sub">em reais</span></h2>' +
    '<div class="pz-barras" role="img" aria-label="' + esc('Receita por mês: ' + descricao + '. Os valores estão também na tabela abaixo.') + '">' +
    linhas.map((l) => {
      const altura = Math.max(1, Math.round((l.receita / maximo) * 100));
      const cls = 'pz-barras-col' + (l.futuro ? ' pz-futuro' : '') + (l.atual ? ' pz-atual' : '') + (l.parcial ? ' pz-parcial' : '') + (l.fonte !== 'hmax' ? ' pz-estimado' : '');
      const marca = l.futuro ? 'na carteira' : l.atual ? 'em curso' : l.parcial ? 'parcial' : '';
      const est = l.fonte !== 'hmax';
      return '<div class="' + cls + '">' +
        '<span class="pz-barras-valor">' + esc(comum.moedaCurta(l.receita).replace(/^R\$\s/, '')) + (est ? '<span class="pz-barras-est" aria-hidden="true">*</span>' : '') + '</span>' +
        '<span class="pz-barras-trilho"><span class="pz-barras-barra" style="height:' + altura + '%"></span></span>' +
        '<span class="pz-barras-mes">' + esc(comum.nomeDoMes(l.mes, true)) + '</span>' +
        '<span class="pz-barras-ocup">' + esc(comum.pct(l.ocupacao)) + '</span>' +
        (marca ? '<span class="pz-barras-marca">' + esc(marca) + '</span>' : '<span class="pz-barras-marca"></span>') +
        '</div>';
    }).join('') +
    '</div>' +
    '<p class="pz-nota">Abaixo de cada mês, a ocupação. Listrado: receita já reservada para meses que ainda não chegaram.' +
      (linhas.some((l) => l.fonte !== 'hmax') ? ' Com asterisco: estimativa pelas reservas, porque a leitura não trouxe o relatório do HMAX para o mês.' : '') + '</p>' +
    '</section>';
}

function canaisHTML(r) {
  const total = Object.keys(r.porCanal).reduce((s, c) => s + (r.porCanal[c].receita || 0), 0);
  const lista = Object.keys(r.porCanal).map((c) => Object.assign({ canal: c }, r.porCanal[c]))
    .filter((x) => x.receita > 0 || x.reservas > 0 || x.noites > 0)
    .sort((a, b) => b.receita - a.receita || ORDEM.indexOf(a.canal) - ORDEM.indexOf(b.canal));
  if (!lista.length) return '';
  const semNoites = lista.some((x) => x.noites == null);
  const pilha = '<div class="pz-pilha" aria-hidden="true">' + lista.map((x) =>
    '<span class="pz-pilha-parte pz-canal-' + (modelo.CANAIS[x.canal] || modelo.CANAIS.outros).cls + '" style="flex-grow:' + Math.max(0.0001, x.receita) + '"></span>').join('') + '</div>';
  const linhas = lista.map((x) => {
    const parte = total ? x.receita / total : 0;
    return '<tr><th scope="row">' + comum.chipCanal(x.canal) + '</th>' +
      '<td>' + esc(comum.moeda(x.receita)) + '</td>' +
      '<td><span class="pz-parte"><span class="pz-parte-barra" style="width:' + Math.round(parte * 100) + '%"></span></span>' + esc(comum.pct(parte)) + '</td>' +
      '<td>' + esc(comum.numero(x.reservas)) + '</td>' +
      (semNoites ? '' : '<td>' + esc(comum.numero(x.noites)) + '</td><td>' + esc(x.noites ? comum.moeda(x.receita / x.noites) : '') + '</td>') + '</tr>';
  }).join('');
  const f = r.canalFontes;
  const fonteNota = f.reservas ? 'Por canal, cada reserva uma vez, pelo canal da ficha no HMAX (as mesmas reservas do relatório do HMAX, sem repetir a que toca dois meses).'
    : f.hmax && !f.estimativa ? 'Números por canal do relatório do HMAX.'
    : f.hmax ? 'Parte dos meses com o relatório por canal do HMAX, parte estimada pelas reservas.'
    : 'Estimativa pelas reservas: a leitura não trouxe o relatório por canal do HMAX.';
  return '<section class="pz-bloco" aria-labelledby="pz-canal-titulo">' +
    '<h2 class="pz-titulo" id="pz-canal-titulo">Por canal</h2>' + pilha +
    '<div class="pz-tabela-rolagem" role="region" aria-label="Receita por canal" tabindex="0"><table class="pz-tabela">' +
    '<thead><tr><th scope="col">Canal</th><th scope="col">Receita</th><th scope="col">Participação</th><th scope="col">Reservas</th>' +
    (semNoites ? '' : '<th scope="col">Noites</th><th scope="col">Diária média</th>') + '</tr></thead>' +
    '<tbody>' + linhas + '</tbody></table></div>' +
    '<p class="pz-nota">' + esc(fonteNota) + ' O canal vem do HMAX como a Bukly entrega; texto que a Pousada não reconhece cai em Outros.</p>' +
    '</section>';
}

function variacaoCelula(v, semTexto) {
  if (v == null) return '<td class="pz-mudo">' + esc(semTexto) + '</td>';
  return '<td><span class="pz-var pz-var-' + comum.tomVariacao(v) + '">' + esc(comum.variacaoTexto(v)) + '</span></td>';
}

function tabelaHTML(linhas) {
  const corpo = linhas.map((l) => {
    const r = l;
    const fonteEt = l.fonte === 'hmax' ? '' : ' <span class="pz-etiqueta pz-etiqueta-estimativa">estimativa</span>';
    const marca = l.futuro ? ' <span class="pz-etiqueta">na carteira</span>' : l.atual ? ' <span class="pz-etiqueta">em curso</span>' : '';
    const parcial = l.parcial && l.trecho ? ' <span class="pz-etiqueta pz-etiqueta-parcial" title="O relatório cobre só parte do mês">' + esc(Number(l.trecho.de.slice(8)) + ' a ' + Number(util.addDias(l.trecho.ate, -1).slice(8))) + '</span>' : '';
    const etiquetas = marca + parcial + fonteEt;
    return '<tr><th scope="row">' + esc(comum.nomeDoMes(l.mes)) + (etiquetas ? '<span class="pz-mes-etiquetas">' + etiquetas + '</span>' : '') + '</th>' +
      '<td>' + esc(comum.moeda(r.receita)) + '</td>' +
      '<td>' + esc(comum.pct(r.ocupacao)) + '</td>' +
      '<td>' + esc(comum.moeda(r.adr)) + '</td>' +
      '<td class="pz-col-sec">' + esc(comum.moeda(r.revpar)) + '</td>' +
      '<td>' + esc(comum.numero(r.reservas)) + '</td>' +
      '<td class="pz-col-sec">' + esc(comum.numero(r.noites)) + '</td>' +
      variacaoCelula(l.vsAnterior, l.parcial ? 'mês parcial' : 'sem dado') +
      variacaoCelula(l.vsAnoAnterior, l.parcial ? 'mês parcial' : 'sem dado') +
      '</tr>';
  }).join('');
  return '<section class="pz-bloco" aria-labelledby="pz-tab-titulo">' +
    '<h2 class="pz-titulo" id="pz-tab-titulo">Mês a mês</h2>' +
    '<div class="pz-tabela-rolagem" role="region" aria-label="Tabela mês a mês, role para os lados no celular" tabindex="0"><table class="pz-tabela pz-tabela-meses">' +
    '<thead><tr><th scope="col">Mês</th><th scope="col">Receita</th><th scope="col">Ocupação</th><th scope="col">Diária média</th><th scope="col" class="pz-col-sec">Receita por quarto</th>' +
    '<th scope="col">Reservas</th><th scope="col" class="pz-col-sec">Noites</th><th scope="col">Contra o mês anterior</th><th scope="col">Contra o ano anterior</th></tr></thead>' +
    '<tbody>' + corpo + '</tbody></table></div>' +
    '<p class="pz-nota">Mês sem etiqueta: números do relatório do HMAX, pelo método da casa (a reserva entra inteira em cada mês que ela toca, então a mesma reserva pode estar em dois meses; o resumo do período, no topo, soma cada uma só uma vez). Estimativa: receita contada pela noite dormida (uma estadia que atravessa a virada do mês entra em cada mês pela parte das noites), reservas pela data de entrada; cancelada e falta (hóspede que não veio) não entram.</p>' +
    '</section>';
}

/**
 * A tela. @param {{alvo:HTMLElement, usuario:object, query:object}} ctx
 */
export function telaFaturamento(ctx) {
  comum.comBase(ctx, 'faturamento', (est, op) => desenhar(ctx, est, op));
}

function desenhar(ctx, est, op) {
  const hoje = util.hojeISO();
  const base = est.base;
  comum.cabecalho('faturamento');
  const meses = modelo.mesesDaBase(base);

  let corpo;
  if (!meses.length) {
    corpo = ui.estadoVazio({ icone: 'calendario', titulo: 'Ainda não há faturamento para mostrar', texto: 'A leitura do HMAX não tem reservas nem relatório de faturamento. Peça ao assistente para ler o HMAX de novo.' });
  } else {
    const periodo = periodoDe(ctx.query || {}, meses);
    const linhas = modelo.porMes(base, periodo.de, periodo.ate, hoje);
    const resumo = modelo.resumoDoPeriodo(base, linhas);
    const primeira = linhas[0], ultima = linhas[linhas.length - 1];
    const ini = primeira.fonte === 'estimativa' && primeira.trecho ? primeira.trecho.de : modelo.inicioDoMes(periodo.de);
    const fimExcl = ultima.fonte === 'estimativa' && ultima.trecho ? ultima.trecho.ate : modelo.inicioDoMes(modelo.mesSeguinte(periodo.ate));
    const fontes = resumo.fontes.estimativa === 0 ? 'Fonte: relatório do HMAX.'
      : resumo.fontes.hmax === 0 ? 'Fonte: estimativa pelas reservas (a leitura não trouxe o relatório de faturamento do HMAX).'
      : 'Fonte: relatório do HMAX em ' + util.plural(resumo.fontes.hmax, 'mês', 'meses') + ', estimativa pelas reservas em ' + util.plural(resumo.fontes.estimativa, 'mês', 'meses') + '.';
    corpo = filtroHTML(meses, periodo) +
      '<p class="pz-periodo-texto">' + esc(util.fmtData(ini) + ' a ' + util.fmtData(util.addDias(fimExcl, -1))) + '. ' + esc(fontes) + '</p>' +
      resumoHTML(resumo, linhas) +
      '<div class="pz-fat-grade">' + graficoHTML(linhas) + canaisHTML(resumo) + '</div>' +
      tabelaHTML(linhas);
  }

  const html = '<div class="pz pz-faturamento" data-pz-tela="faturamento">' + comum.seloHTML(est) + corpo + '</div>';
  ui.renderizar(ctx.alvo, html, (raiz) => {
    ui.delegar(raiz, '[data-acao="pz:tudo"]', 'click', () => ui.irPara(comum.ROTAS.faturamento));
    comum.ligarComuns(raiz, () => telaFaturamento(ctx));
    ui.delegar(raiz, 'select[data-acao]', 'change', () => {
      const de = raiz.querySelector('#pz-fat-de'), ate = raiz.querySelector('#pz-fat-ate');
      if (!de || !ate) return;
      let a = de.value, b = ate.value;
      if (b < a) { const t = a; a = b; b = t; }
      ui.irPara(comum.ROTAS.faturamento + ui.montarQuery({ de: a, ate: b }));
    });
    const form = raiz.querySelector('.pz-filtro');
    if (form) form.addEventListener('submit', (ev) => ev.preventDefault());
  }, { manterRolagem: op.deNovo ? true : undefined });
  ui.esconderFab();
}
