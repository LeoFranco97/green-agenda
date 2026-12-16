/* Green, parte Conferência: src/conferencia/lista.js
   A tela #/conferencia: um cartão por conferência (cliente, orçamento, vendedor, a etapa atual em destaque, a
   barrinha das etapas, valores a cobrar e a recolher, dúvidas em aberto), os filtros Em andamento, Encerradas e
   Todas, a busca por cliente ou orçamento, o botão "Avisar nova conferência" e o "Copiar pendências para o Claude".
   Sem efeito colateral na importação. */

import * as util from '../util.js';
import * as ui from '../ui.js';
import { icone } from '../icones.js';
import * as comum from './comum.js';

const { esc } = util;
const { modelo, fonte, local } = comum;
const CHAVE_FILTRO = 'cf_pref_filtro';

let filtro = null;
let busca = '';

function filtroInicial() {
  if (filtro) return filtro;
  let salvo = null;
  try { salvo = window.localStorage.getItem(CHAVE_FILTRO); } catch (erro) { salvo = null; }
  filtro = modelo.FILTROS.some((f) => f.id === salvo) ? salvo : 'andamento';
  return filtro;
}

function guardarFiltro(valor) {
  filtro = valor;
  try { window.localStorage.setItem(CHAVE_FILTRO, valor); } catch (erro) { /* só conveniência */ }
}

function valoresHTML(conf) {
  const r = conf.resumo;
  if (!r) return '';
  const itens = [];
  if (r.valorCobrar != null) itens.push('<span><span class="cf-mudo">A cobrar</span> <strong class="num">' + esc(comum.reais(r.valorCobrar)) + '</strong></span>');
  if (r.valorRecolher != null) itens.push('<span><span class="cf-mudo">A recolher</span> <strong class="num">' + esc(comum.reais(r.valorRecolher)) + '</strong></span>');
  if (!itens.length) itens.push('<span class="cf-mudo">Valores a cobrar e a recolher a definir</span>');
  return '<span class="cf-cartao-valores">' + itens.join('') + '</span>';
}

function cartaoHTML(conf) {
  const abertas = modelo.duvidasAbertas(conf).length;
  const meta = [
    conf.orcamento ? 'Orçamento ' + conf.orcamento : 'Sem número de orçamento',
    conf.vendedor ? 'Vendedor ' + conf.vendedor : '',
    conf.abertaEm ? 'aberta em ' + modelo.fmtDataCurta(conf.abertaEm) : ''
  ].filter(Boolean).join(' · ');
  return '<li><a class="cf-cartao" href="' + comum.ROTAS.detalhe(conf.id) + '" data-situacao="' + modelo.situacao(conf) + '">' +
    '<span class="cf-cartao-topo">' +
      '<span class="cf-cartao-cliente">' + esc(conf.cliente) + '</span>' +
      comum.seloEtapaHTML(conf) +
    '</span>' +
    '<span class="cf-cartao-meta">' + esc(meta) + '</span>' +
    comum.barraEtapasHTML(conf) +
    (conf.resumo ? comum.faixaCoresHTML(conf.resumo, { compacta: true }) : '') +
    valoresHTML(conf) +
    ((abertas || conf.pendente || conf.origem === 'aviso') ? '<span class="cf-cartao-rodape">' +
      (abertas ? '<span class="cf-aviso-duvida">' + comum.iconeCf('pergunta', 16) + abertas + (abertas === 1 ? ' dúvida em aberto' : ' dúvidas em aberto') + '</span>' : '') +
      (conf.origem === 'aviso' ? '<span class="cf-mudo">Avisada no site por ' + esc(conf.avisadaPor || 'sem nome') + ', o assistente ainda não viu</span>'
        : conf.pendente ? '<span class="cf-mudo">Marcado no site, falta o assistente registrar</span>' : '') +
    '</span>' : '') +
  '</a></li>';
}

function cartoesHTML(todas) {
  const lista = modelo.filtrar(todas, filtro, busca);
  if (lista.length) return '<ul class="cf-cartoes">' + lista.map(cartaoHTML).join('') + '</ul>';
  if (busca) return ui.estadoVazio({ icone: 'busca', titulo: 'Nada encontrado', texto: 'Nenhuma conferência com "' + busca + '" no cliente, no orçamento, no vendedor ou no grupo.' });
  if (filtro === 'encerradas') return ui.estadoVazio({ icone: 'prancheta', titulo: 'Nenhuma conferência encerrada' });
  return ui.estadoVazio({ icone: 'prancheta', titulo: 'Nenhuma conferência em andamento', texto: 'Quando a loja criar o grupo do WhatsApp com as fotos, avise aqui para o assistente fazer a listagem.' });
}

function filtrosHTML(todas) {
  const n = modelo.contarFiltros(todas);
  return '<div class="abas-pilula cf-filtros" role="tablist" aria-label="Filtrar conferências">' + modelo.FILTROS.map((f) =>
    '<button type="button" class="aba-pilula" role="tab" aria-selected="' + (f.id === filtro ? 'true' : 'false') + '" data-acao="cf:filtro" data-valor="' + f.id + '">' +
      esc(f.rotulo) + ' <span class="cf-filtro-num">' + n[f.id] + '</span></button>').join('') +
  '</div>';
}

/**
 * Renderiza a lista.
 * @param {{alvo:HTMLElement, usuario?:object}} ctx
 */
export function telaLista(ctx) {
  const alvo = ctx.alvo;
  const u = comum.usuarioAtual(ctx);
  if (!comum.podeVer(u)) { comum.semAcesso(alvo); return; }
  filtroInicial();
  const hashInicio = location.hash;
  ui.montarCabecalho({ titulo: 'Conferências', subtitulo: 'Listagens dos grupos do WhatsApp' });
  ui.renderizar(alvo, comum.carregandoHTML());

  const desenhar = (leitura) => {
    if (location.hash !== hashInicio) return;
    const todas = fonte.conferencias(leitura);
    const pend = modelo.pendencias(leitura.arquivo, local.ler(leitura.modo));
    ui.renderizar(alvo,
      '<div class="cf cf-lista">' +
        comum.faixaFonteHTML(leitura) +
        '<div class="cf-acoes-topo">' +
          '<a class="btn btn-primario" href="' + comum.ROTAS.nova + '">' + icone('mais', 18) + '<span>Avisar nova conferência</span></a>' +
          comum.botaoPendenciasHTML(pend.total) +
        '</div>' +
        filtrosHTML(todas) +
        '<div class="busca cf-busca"><span class="busca-icone" aria-hidden="true">' + icone('busca', 18) + '</span>' +
          '<input class="entrada" type="search" id="cf-busca" value="' + esc(busca) + '" placeholder="Buscar cliente ou orçamento" aria-label="Buscar cliente ou orçamento" autocomplete="off" spellcheck="false"></div>' +
        '<div class="cf-resultado" aria-live="polite">' + cartoesHTML(todas) + '</div>' +
      '</div>',
      (raiz) => {
        ui.delegar(raiz, '[data-acao]', 'click', (acao, el) => {
          if (acao === 'cf:filtro') {
            guardarFiltro(el.getAttribute('data-valor'));
            desenhar(leitura);
          } else if (acao === 'cf:copiar') {
            comum.copiarPendencias(leitura, u);
          }
        });
        const campo = raiz.querySelector('#cf-busca');
        if (campo) {
          campo.addEventListener('input', () => {
            busca = campo.value;
            const caixa = raiz.querySelector('.cf-resultado');
            if (caixa) caixa.innerHTML = cartoesHTML(todas);
          });
        }
      });
  };

  fonte.carregar().then(desenhar, (erro) => {
    console.error(erro);
    ui.renderizar(alvo, '<div class="cf">' + ui.estadoVazio({ icone: 'alerta', titulo: 'Não consegui abrir as conferências', texto: 'Recarregue a página. Se continuar, avise o Leonardo.' }) + '</div>');
  });
}
