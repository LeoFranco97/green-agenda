/* Green, parte Pousada: src/pousada/painel.js
   O painel (#/pousada): o selo com a idade do dado, a ocupação da noite de hoje, chegadas e saídas com hóspede,
   quarto e canal, quem continua na casa, os próximos 7 dias em barras, e o faturamento do mês contra o mês anterior,
   com diária média (ADR) e RevPAR. Os números do mês são os do relatório do HMAX quando o arquivo traz; senão, a
   estimativa pelas reservas, dita na tela. Só leitura: o HMAX continua sendo o sistema. */

import * as util from '../util.js';
import * as ui from '../ui.js';
import { icone } from '../icones.js';
import * as modelo from './modelo.js';
import * as comum from './comum.js';

const { esc } = util;

/** Uma linha de chegada, saída ou estadia, como botão que abre a reserva. */
function linhaReservaHTML(r, tipo) {
  const n = modelo.noites(r);
  let sub;
  if (tipo === 'saida') sub = 'Entrou ' + util.fmtDataCurta(r.checkin) + ', ' + util.plural(n, 'noite', 'noites');
  else if (tipo === 'casa') sub = 'Sai ' + util.fmtDataCurta(r.checkout) + '. ' + comum.textoPessoas(r);
  else sub = util.plural(n, 'noite', 'noites') + ', até ' + util.fmtDataCurta(r.checkout) + '. ' + comum.textoPessoas(r);
  const rotulo = (r.hospede || 'Reserva sem nome') + ', quarto ' + (r.quarto || 'sem quarto definido') + ', ' +
    (modelo.CANAIS[r.canal] || modelo.CANAIS.outros).rotulo + '. ' + sub;
  return '<li><button type="button" class="pz-linha" data-acao="pz:reserva" data-id="' + esc(r.id) + '" aria-label="' + esc(rotulo) + '">' +
    '<span class="pz-linha-quarto" aria-hidden="true">' + esc(r.quarto || '?') + '</span>' +
    '<span class="pz-linha-corpo" aria-hidden="true">' +
      '<span class="pz-linha-nome">' + esc(r.hospede || 'Reserva sem nome') + '</span>' +
      '<span class="pz-linha-sub">' + esc(sub) + '</span>' +
    '</span>' +
    '<span class="pz-linha-fim" aria-hidden="true">' + comum.chipCanal(r.canal) + '</span>' +
    '</button></li>';
}

function listaHTML(titulo, lista, tipo, vazio, opcoes = {}) {
  const id = 'pz-lista-' + tipo;
  const conteudo = lista.length
    ? '<ul class="pz-linhas">' + lista.map((r) => linhaReservaHTML(r, tipo)).join('') + '</ul>'
    : '<p class="pz-vazio-linha">' + esc(vazio) + '</p>';
  if (opcoes.recolhido && lista.length) {
    return '<details class="pz-bloco pz-bloco-recolhe">' +
      '<summary class="pz-titulo" id="' + id + '">' + esc(titulo) + ' <span class="pz-contagem">' + lista.length + '</span></summary>' +
      conteudo + '</details>';
  }
  return '<section class="pz-bloco" aria-labelledby="' + id + '">' +
    '<h2 class="pz-titulo" id="' + id + '">' + esc(titulo) + ' <span class="pz-contagem">' + lista.length + '</span></h2>' +
    conteudo + '</section>';
}

function numerosHTML(ocup, chegadas, saidas) {
  const item = (rotulo, valor, sub, extra) => '<div class="pz-numero">' +
    '<span class="pz-numero-rotulo">' + esc(rotulo) + '</span>' +
    '<span class="pz-numero-valor">' + valor + '</span>' +
    '<span class="pz-numero-sub">' + esc(sub) + '</span>' + (extra || '') + '</div>';
  const medidor = '<span class="pz-medidor" role="progressbar" aria-label="Ocupação de hoje" aria-valuemin="0" aria-valuemax="' + ocup.total + '" aria-valuenow="' + Math.min(ocup.ocupados, ocup.total) + '">' +
    '<span class="pz-medidor-barra" style="width:' + ocup.pct + '%"></span></span>';
  const subOcup = ocup.pct + '% dos quartos' + (ocup.bloqueados ? ', ' + util.plural(ocup.bloqueados, 'bloqueado', 'bloqueados') : '');
  return '<section class="pz-numeros" aria-label="Hoje em números">' +
    item('Ocupação hoje', esc(String(ocup.ocupados)) + '<span class="pz-numero-de"> de ' + ocup.total + '</span>', subOcup, medidor) +
    item('Chegadas', esc(String(chegadas.length)), chegadas.length === 1 ? 'reserva entra hoje' : 'reservas entram hoje') +
    item('Saídas', esc(String(saidas.length)), saidas.length === 1 ? 'reserva sai hoje' : 'reservas saem hoje') +
    item('Hóspedes na casa', esc(String(ocup.pessoas)), util.plural(ocup.reservas.length, 'quarto ocupado', 'quartos ocupados') + ' esta noite') +
    '</section>';
}

/* Por que a ocupação daqui não bate com a do HMAX (conferência de 16/12/2026): o app conta quartos ocupados sobre os
   quartos da leitura; a linha Total do mapa do HMAX conta reservas (duas no mesmo quarto contam duas) e soma a Conta
   passante, um quarto virtual que fica fora da leitura. */
function notaOcupacaoHTML(ocup) {
  return '<p class="pz-nota pz-nota-ocupacao">' + icone('info', 16) + '<span>' +
    esc('A ocupação aqui conta quartos: ' + ocup.ocupados + ' ocupados de ' + ocup.total + '. O mapa do HMAX conta reservas e soma a Conta passante, por isso o número dele pode ser outro.') +
    '</span></p>';
}

function semanaHTML(dias, hoje) {
  return '<section class="pz-bloco" aria-labelledby="pz-semana-titulo">' +
    '<div class="pz-bloco-cab"><h2 class="pz-titulo" id="pz-semana-titulo">Próximos 7 dias</h2>' +
      '<a class="pz-link" href="' + comum.ROTAS.mapa + '">Ver o mapa</a></div>' +
    '<ol class="pz-semana">' + dias.map((d) => {
      const nome = d.data === hoje ? 'Hoje' : util.DIAS_ABR[util.diaSemana(d.data)];
      const rotulo = (d.data === hoje ? 'Hoje' : util.fmtDataMedia(d.data)) + ': ' + d.ocupados + ' de ' + d.total + ' quartos, ' + d.pct + '%, ' +
        util.plural(d.chegadas, 'chegada', 'chegadas') + ', ' + util.plural(d.saidas, 'saída', 'saídas');
      const nivel = d.pct >= 90 ? 'cheio' : d.pct >= 60 ? 'alto' : 'baixo';
      return '<li class="pz-semana-dia' + (d.data === hoje ? ' pz-hoje' : '') + '" aria-label="' + esc(rotulo) + '">' +
        '<span class="pz-semana-pct" aria-hidden="true">' + d.pct + '%</span>' +
        '<span class="pz-semana-trilho" aria-hidden="true"><span class="pz-semana-barra pz-nivel-' + nivel + '" style="height:' + Math.max(2, d.pct) + '%"></span></span>' +
        '<span class="pz-semana-nome" aria-hidden="true">' + esc(nome) + '</span>' +
        '<span class="pz-semana-data" aria-hidden="true">' + esc(util.fmtDataCurta(d.data)) + '</span>' +
        '<span class="pz-semana-qtd" aria-hidden="true">' + d.ocupados + '/' + d.total + '</span>' +
        '</li>';
    }).join('') + '</ol></section>';
}

/** O selo de fonte de um número de faturamento. */
function fonteTexto(m) {
  if (m.fonte === 'hmax') return 'relatório do HMAX';
  return m.parcial ? 'estimativa pelas reservas, mês lido em parte' : 'estimativa pelas reservas';
}

function faturamentoHTML(mc, hoje) {
  const mes = util.MESES[Number(hoje.slice(5, 7)) - 1];
  const mesAnt = util.MESES[(Number(hoje.slice(5, 7)) + 10) % 12];
  const a = mc.atual, b = mc.anterior;
  const tom = comum.tomVariacao(mc.variacaoReceita);
  const comparacao = mc.comparavel
    ? '<p class="pz-fat-comp">' +
        '<span class="pz-var pz-var-' + tom + '">' + esc(comum.variacaoTexto(mc.variacaoReceita) || 'igual') + '</span> ' +
        'contra ' + esc(comum.moeda(b.receita)) + ' em ' + esc(mesAnt) + ' <span class="pz-mudo">(' + esc(fonteTexto(b)) + ')</span></p>'
    : '<p class="pz-fat-comp pz-mudo">Sem ' + esc(mesAnt) + ' inteiro nos dados para comparar.</p>';
  const mini = (rotulo, valor, antes, dica) => '<div class="pz-mini">' +
    '<dt>' + esc(rotulo) + (dica ? ' <span class="pz-mudo">' + esc(dica) + '</span>' : '') + '</dt>' +
    '<dd><span class="pz-mini-valor">' + esc(valor) + '</span>' +
    (mc.comparavel ? '<span class="pz-mini-antes">' + esc(mesAnt.slice(0, 3)) + ': ' + esc(antes) + '</span>' : '') + '</dd></div>';
  const estimativa = a.fonte !== 'hmax';
  return '<section class="pz-bloco pz-fat" aria-labelledby="pz-fat-titulo">' +
    '<div class="pz-bloco-cab"><h2 class="pz-titulo" id="pz-fat-titulo">Faturamento de ' + esc(mes) + '</h2>' +
      '<a class="pz-link" href="' + comum.ROTAS.faturamento + '">Ver faturamento</a></div>' +
    '<p class="pz-fat-valor">' + esc(comum.moeda(a.receita)) + (estimativa ? ' <span class="pz-etiqueta pz-etiqueta-estimativa">estimativa</span>' : '') + '</p>' +
    '<p class="pz-fat-sub">Mês inteiro, com o que já está reservado até o dia ' + util.diasNoMes(hoje) + '. Fonte: ' + esc(fonteTexto(a)) + '.</p>' +
    comparacao +
    '<dl class="pz-minis">' +
      mini('Diária média', comum.moeda(a.adr), comum.moeda(b.adr)) +
      mini('Receita por quarto', comum.moeda(a.revpar), comum.moeda(b.revpar)) +
      mini('Ocupação', comum.pct(a.ocupacao), comum.pct(b.ocupacao)) +
      mini('Noites vendidas', comum.numero(a.noites), comum.numero(b.noites)) +
    '</dl></section>';
}

/**
 * A tela. @param {{alvo:HTMLElement, usuario:object, query:object}} ctx
 */
export function telaPainel(ctx) {
  comum.comBase(ctx, 'painel', (est, op) => desenhar(ctx, est, op));
}

function desenhar(ctx, est, op) {
  const hoje = util.hojeISO();
  const base = est.base;
  comum.cabecalho('painel');
  const ocup = modelo.ocupacaoDoDia(base, hoje);
  const chegadas = modelo.chegadasDe(base, hoje);
  const saidas = modelo.saidasDe(base, hoje);
  const continuam = modelo.continuamDe(base, hoje);

  let corpo;
  if (!base.reservas.length) {
    corpo = ui.estadoVazio({
      icone: 'calendario',
      titulo: 'A leitura do HMAX não tem reservas',
      texto: 'Peça ao assistente para ler o HMAX de novo, com o período de hoje.'
    });
  } else {
    const fora = !modelo.cobreDia(base, hoje);
    corpo = (fora ? '<p class="pz-aviso" role="note">' + icone('alerta', 18) + '<span>A leitura do HMAX vai de ' + esc(util.fmtData(base.cobertura.de)) + ' a ' + esc(util.fmtData(util.addDias(base.cobertura.ate, -1))) + ' e não cobre hoje. Os números de hoje podem estar zerados.</span></p>' : '') +
      numerosHTML(ocup, chegadas, saidas) +
      (base.origem === 'hmax' ? notaOcupacaoHTML(ocup) : '') +
      '<div class="pz-painel-grade">' +
        '<div class="pz-painel-col">' +
          listaHTML('Chegadas de hoje', chegadas, 'chegada', 'Nenhuma chegada hoje.') +
          listaHTML('Saídas de hoje', saidas, 'saida', 'Nenhuma saída hoje.') +
          listaHTML('Continuam na casa', continuam, 'casa', 'Ninguém continua na casa esta noite.', { recolhido: true }) +
        '</div>' +
        '<div class="pz-painel-col">' +
          semanaHTML(modelo.proximosDias(base, hoje, 7), hoje) +
          faturamentoHTML(modelo.mesContraAnterior(base, hoje), hoje) +
        '</div>' +
      '</div>';
  }

  const html = '<div class="pz pz-painel" data-pz-tela="painel">' + comum.seloHTML(est) + comum.lacunasHTML(base) +
    corpo + comum.maisOpcoesHTML(base) + '</div>';
  ui.renderizar(ctx.alvo, html, (raiz) => {
    ui.delegar(raiz, '[data-acao="pz:reserva"]', 'click', (acao, el) => {
      comum.abrirReserva(base.reservas.find((r) => r.id === el.getAttribute('data-id')), hoje, base);
    });
    comum.ligarComuns(raiz, () => telaPainel(ctx));
  }, { manterRolagem: op.deNovo ? true : undefined });
  ui.esconderFab();
}
