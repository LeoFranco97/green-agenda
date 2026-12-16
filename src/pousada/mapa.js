/* Green, parte Pousada: src/pousada/mapa.js
   O mapa de ocupação (#/pousada/mapa e #/pousada/mapa/:data): quartos nas linhas, dias nas colunas, cada reserva como
   uma barra contínua do meio do dia de entrada ao meio do dia de saída (o jeito de PMS: a saída de um e a entrada do
   outro dividem o mesmo dia sem se cobrir). Cor pelo canal, forma pelo estado (a chegar em contorno, hospedado cheio,
   sai hoje cheio com a marca de saída, saiu apagada). Bloqueio de manutenção é uma barra listrada. Cancelada e
   no-show não aparecem. 14 dias no celular, rolando na horizontal só dentro do bloco; 30 no desktop. Toque na barra
   abre a reserva.

   A grade é um CSS grid: coluna 1 é o quarto, e cada dia ocupa duas meias colunas, para a barra poder começar e
   terminar no meio do dia. */

import * as util from '../util.js';
import * as ui from '../ui.js';
import { icone } from '../icones.js';
import * as modelo from './modelo.js';
import * as comum from './comum.js';

const { esc } = util;

/** A partir desta largura o mapa mostra 30 dias; abaixo, 14 (mesma faixa em que o roteador refaz a tela). */
const LARGURA_TRINTA = 1024;

/** Quantos dias a grade mostra na largura atual. @returns {number} */
export function diasVisiveis() {
  return typeof window !== 'undefined' && window.innerWidth >= LARGURA_TRINTA ? 30 : 14;
}

/** Primeiro dia padrão: ontem, para a saída de hoje aparecer inteira. @param {string} hoje @returns {string} */
const inicioPadrao = (hoje) => util.addDias(hoje, -1);

/** Rota do mapa começando em `data` (sem data, o início padrão). @param {string} [data] @returns {string} */
export function rotaMapa(data) {
  const hoje = util.hojeISO();
  if (!data || data === inicioPadrao(hoje)) return comum.ROTAS.mapa;
  return comum.ROTAS.mapa + '/' + data;
}

/** Rótulo de leitura de uma barra. */
function rotuloBarra(r, estado) {
  const n = modelo.noites(r);
  if (estado === 'bloqueio') {
    return 'Quarto ' + (r.quarto || 'sem quarto') + ' bloqueado, ' + comum.intervaloCurto(r.checkin, r.checkout) + (r.obs ? ', ' + r.obs : '');
  }
  return 'Quarto ' + (r.quarto || 'sem quarto') + ', ' + (r.hospede || 'reserva sem nome') + ', ' +
    comum.intervaloCurto(r.checkin, r.checkout) + ', ' + util.plural(n, 'noite', 'noites') + ', ' +
    (modelo.CANAIS[r.canal] || modelo.CANAIS.outros).rotulo + ', ' + modelo.ESTADOS[estado].rotulo.toLowerCase();
}

/**
 * O HTML da grade.
 * @param {object} base @param {string} inicio ISO @param {number} nDias @param {string} hoje
 * @returns {{html:string, total:number}}
 */
function gradeHTML(base, inicio, nDias, hoje) {
  const fimExcl = util.addDias(inicio, nDias);
  const ultimaLinha = 2 + nDias * 2; /* linha de grade depois da última meia coluna */
  const dias = [];
  for (let i = 0; i < nDias; i++) dias.push(util.addDias(inicio, i));
  const grupos = modelo.quartosPorTipo(base);
  let linha = 1;
  const partes = [];
  let barras = 0;

  /* Cabeçalho: dias e quartos livres. */
  partes.push('<div class="pz-g-canto" style="grid-row:1 / span 2" aria-hidden="true"><span>Quarto</span><span class="pz-g-canto-livres">Livres</span></div>');
  dias.forEach((d, i) => {
    const col = 2 + i * 2;
    const ds = util.diaSemana(d);
    const cls = 'pz-g-dia' + (d === hoje ? ' pz-hoje' : '') + (ds === 0 || ds === 6 ? ' pz-fds' : '') + (d.slice(8) === '01' ? ' pz-mes-novo' : '');
    const livres = modelo.ocupacaoDoDia(base, d).livres;
    partes.push('<div class="' + cls + '" style="grid-column:' + col + ' / span 2;grid-row:1" aria-hidden="true">' +
      '<span class="pz-g-dia-sem">' + esc(d === hoje ? 'hoje' : util.DIAS_ABR[ds]) + '</span>' +
      '<span class="pz-g-dia-num">' + Number(d.slice(8)) + (d.slice(8) === '01' || i === 0 ? '<small> ' + esc(util.MESES_ABR[Number(d.slice(5, 7)) - 1]) + '</small>' : '') + '</span></div>');
    partes.push('<div class="pz-g-livres' + (livres === 0 ? ' pz-lotado' : '') + (d === hoje ? ' pz-hoje' : '') + '" style="grid-column:' + col + ' / span 2;grid-row:2" aria-hidden="true">' + livres + '</div>');
  });
  linha = 3;
  /* A altura de cada linha da grade, na ordem: grupo é uma faixa baixa, quarto (e cada raia extra) tem a altura da barra. */
  const trilhos = ['auto', 'auto'];

  const corpo = [];
  grupos.forEach((g) => {
    corpo.push('<div class="pz-g-grupo" style="grid-row:' + linha + ';grid-column:1 / ' + ultimaLinha + '" role="presentation">' +
      '<span class="pz-g-grupo-nome">' + esc(g.tipo || 'Quartos') + '</span>' +
      (g.quartos.length > 1 || g.quartos[0].numero ? '<span class="pz-g-grupo-qtd">' + util.plural(g.quartos.length, 'quarto', 'quartos') + '</span>' : '') +
      '</div>');
    linha++;
    trilhos.push('var(--pz-linha-grupo)');
    g.quartos.forEach((q) => {
      const raias = modelo.raiasDoQuarto(base, q.numero, inicio, fimExcl);
      const span = raias.length;
      const rotuloQuarto = q.numero ? 'Quarto ' + q.numero : 'Sem quarto definido';
      corpo.push('<div class="pz-g-quarto" style="grid-row:' + linha + ' / span ' + span + '"' + (span > 1 ? ' data-sobreposto' : '') + '>' +
        '<span class="pz-g-quarto-num">' + esc(q.numero || 'Sem quarto') + '</span>' +
        (span > 1 && q.numero ? '<span class="pz-g-quarto-aviso" title="Reservas sobrepostas neste quarto">' + icone('alerta', 14) + '<span class="visualmente-oculto">Reservas sobrepostas</span></span>' : '') +
        '</div>');
      corpo.push('<div class="pz-g-faixa" style="grid-row:' + linha + ' / span ' + span + ';grid-column:2 / ' + ultimaLinha + '" aria-hidden="true"></div>');
      raias.forEach((raia, k) => {
        raia.forEach((r) => {
          const iIni = modelo.diasEntre(inicio, r.checkin);
          const iFim = modelo.diasEntre(inicio, r.checkout);
          const cortaIni = iIni < 0;
          const cortaFim = iFim >= nDias;
          const colIni = cortaIni ? 2 : 3 + iIni * 2;
          const colFim = cortaFim ? ultimaLinha : 3 + iFim * 2;
          if (colFim <= colIni) return;
          const estado = modelo.estadoDe(r, hoje);
          const canal = estado === 'bloqueio' ? 'bloqueio' : (modelo.CANAIS[r.canal] || modelo.CANAIS.outros).cls;
          const cls = 'pz-barra pz-canal-' + canal + ' pz-est-' + estado + (cortaIni ? ' pz-corta-ini' : '') + (cortaFim ? ' pz-corta-fim' : '');
          const nome = estado === 'bloqueio' ? 'Bloqueio' + (r.obs ? ': ' + r.obs : '') : r.hospede || 'Sem nome';
          barras++;
          corpo.push('<button type="button" class="' + cls + '" style="grid-row:' + (linha + k) + ';grid-column:' + colIni + ' / ' + colFim + '" data-acao="pz:reserva" data-id="' + esc(r.id) + '" aria-label="' + esc(rotuloBarra(r, estado)) + '">' +
            '<span class="pz-barra-nome">' + esc(nome) + '</span>' +
            (estado === 'sai_hoje' ? '<span class="pz-barra-marca">' + icone('sair', 12) + '</span>' : '') +
            '</button>');
        });
      });
      linha += span;
      for (let k = 0; k < span; k++) trilhos.push('var(--pz-linha)');
    });
  });

  /* As colunas de dia por trás de tudo: fio, fim de semana e hoje. */
  const fundo = dias.map((d, i) => {
    const ds = util.diaSemana(d);
    const cls = 'pz-g-col' + (d === hoje ? ' pz-hoje' : '') + (ds === 0 || ds === 6 ? ' pz-fds' : '') + (d.slice(8) === '01' ? ' pz-mes-novo' : '');
    return '<div class="' + cls + '" style="grid-column:' + (2 + i * 2) + ' / span 2;grid-row:1 / ' + linha + '" aria-hidden="true"></div>';
  }).join('');

  /* As colunas vão no estilo da própria grade: repeat() com calc() no número de colunas não é seguro no Safari. */
  const html = '<div class="pz-grade" style="--pz-dias:' + nDias + ';grid-template-columns:var(--pz-col-quarto) repeat(' + (nDias * 2) + ', var(--pz-meio));grid-template-rows:' + trilhos.join(' ') + '">' +
    fundo + partes.join('') + corpo.join('') + '</div>';
  return { html, total: barras };
}

function legendaHTML() {
  const canais = modelo.ORDEM_CANAIS.map((c) => '<li>' + comum.chipCanal(c) + '</li>').join('');
  const estado = (chave, texto) => '<li class="pz-leg-estado"><span class="pz-leg-amostra pz-est-' + chave + '" aria-hidden="true">' +
    (chave === 'sai_hoje' ? icone('sair', 10) : '') + '</span><span>' + esc(texto) + '</span></li>';
  return '<div class="pz-legenda">' +
    '<div><h3 class="pz-legenda-titulo">Canal</h3><ul class="pz-legenda-lista">' + canais + '</ul></div>' +
    '<div><h3 class="pz-legenda-titulo">Estado</h3><ul class="pz-legenda-lista">' +
      estado('a_chegar', 'A chegar') + estado('hospedado', 'Hospedado') + estado('sai_hoje', 'Sai hoje') + estado('saiu', 'Saiu') +
      '<li class="pz-leg-estado"><span class="pz-leg-amostra pz-canal-bloqueio" aria-hidden="true"></span><span>Bloqueio</span></li>' +
    '</ul></div>' +
    '<p class="pz-legenda-nota">Canceladas e faltas (hóspede que não veio) não aparecem. A barra vai do meio do dia de entrada ao meio do dia de saída. Na linha Livres, os quartos vendáveis de cada noite.</p>' +
    '</div>';
}

/**
 * A tela. @param {{alvo:HTMLElement, usuario:object, params:{data?:string}}} ctx
 */
export function telaMapa(ctx) {
  const pedido = ctx.params && ctx.params.data;
  if (pedido && !util.dataValida(pedido)) { ui.irPara(comum.ROTAS.mapa, { substituir: true }); return; }
  comum.comBase(ctx, 'mapa', (est, op) => desenhar(ctx, est, op));
}

function desenhar(ctx, est, op) {
  const hoje = util.hojeISO();
  const pedido = ctx.params && ctx.params.data;
  const inicio = pedido || inicioPadrao(hoje);
  const nDias = diasVisiveis();
  const fim = util.addDias(inicio, nDias - 1);
  const base = est.base;
  comum.cabecalho('mapa');

  const { html: grade, total } = gradeHTML(base, inicio, nDias, hoje);
  const ehPadrao = inicio === inicioPadrao(hoje);
  const periodo = comum.intervaloCurto(inicio, fim);
  const controles = '<div class="pz-mapa-controles">' +
    '<div class="pz-mapa-nav">' +
      '<button type="button" class="btn-icone" data-acao="pz:periodo" data-valor="-1" aria-label="' + nDias + ' dias para trás">' + icone('voltar', 22) + '</button>' +
      '<p class="pz-mapa-periodo" aria-live="polite"><span class="visualmente-oculto">Mostrando </span>' + esc(periodo) + '</p>' +
      '<button type="button" class="btn-icone" data-acao="pz:periodo" data-valor="1" aria-label="' + nDias + ' dias para a frente">' + icone('direita', 22) + '</button>' +
    '</div>' +
    '<button type="button" class="btn btn-secundario btn-pq" data-acao="pz:hoje"' + (ehPadrao ? ' disabled' : '') + '>Hoje</button>' +
    '</div>';

  const cob = base.cobertura || {};
  const foraDaLeitura = cob.de && (fim < cob.de || inicio >= cob.ate);
  let aviso = '';
  if (foraDaLeitura) {
    aviso = '<p class="pz-aviso" role="note">' + icone('alerta', 18) + '<span>Este período está fora da leitura do HMAX, que vai de ' + esc(util.fmtData(cob.de)) + ' a ' + esc(util.fmtData(util.addDias(cob.ate, -1))) + '.</span></p>';
  } else if (total === 0) {
    aviso = '<p class="pz-aviso" role="note">' + icone('info', 18) + '<span>Nenhuma reserva entre ' + esc(util.fmtData(inicio)) + ' e ' + esc(util.fmtData(fim)) + '.</span></p>';
  }

  const corpo = !base.reservas.length
    ? ui.estadoVazio({ icone: 'calendario', titulo: 'A leitura do HMAX não tem reservas', texto: 'Peça ao assistente para ler o HMAX de novo, com o período que quer ver no mapa.' })
    : controles + aviso +
      '<div class="pz-mapa-rolagem" role="region" aria-label="Mapa de ocupação de ' + esc(periodo) + '. No celular, role para os lados." tabindex="0">' + grade + '</div>' +
      legendaHTML();

  const html = '<div class="pz pz-mapa" data-pz-tela="mapa">' + comum.seloHTML(est) + corpo + '</div>';
  ui.renderizar(ctx.alvo, html, (raiz) => {
    ui.delegar(raiz, '[data-acao]', 'click', (acao, el) => {
      if (acao === 'pz:reserva') comum.abrirReserva(base.reservas.find((r) => r.id === el.getAttribute('data-id')), hoje, base);
      else if (acao === 'pz:periodo') ui.irPara(rotaMapa(util.addDias(inicio, Number(el.getAttribute('data-valor')) * nDias)));
      else if (acao === 'pz:hoje') ui.irPara(rotaMapa());
    });
    comum.ligarComuns(raiz, () => telaMapa(ctx));
    /* Setas do teclado dentro do mapa: esquerda e direita rolam um dia. */
    const rolagem = raiz.querySelector('.pz-mapa-rolagem');
    if (rolagem) {
      rolagem.addEventListener('keydown', (ev) => {
        if (ev.target !== rolagem) return;
        const passo = rolagem.scrollWidth / (nDias + 2);
        if (ev.key === 'ArrowRight') { rolagem.scrollLeft += passo; ev.preventDefault(); }
        if (ev.key === 'ArrowLeft') { rolagem.scrollLeft -= passo; ev.preventDefault(); }
      });
    }
  }, { manterRolagem: op.deNovo ? true : undefined });
  ui.esconderFab();
}
