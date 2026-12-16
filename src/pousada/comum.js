/* Green, parte Pousada: src/pousada/comum.js
   O que as três telas da Pousada dividem: rotas, abas da parte, cabeçalho com "Abrir o HMAX", o selo que diz de onde
   vêm os números e quantos dias eles têm ("Dados do HMAX lidos em 16/12 às 15:20", "Desatualizado", "Demonstração"),
   a espera pelo arquivo, formatos de moeda e porcentagem, o chip de canal, a folha com o detalhe de uma reserva, a
   folha do endereço do HMAX, o bloco "Mais opções" e a tela de sem acesso.
   Classes com o prefixo pz-. Sem efeito colateral na importação. */

import * as util from '../util.js';
import * as ui from '../ui.js';
import { icone } from '../icones.js';
import * as fonte from './fonte.js';
import * as contrato from './contrato.js';
import * as modelo from './modelo.js';

const { esc } = util;

export const ROTAS = {
  painel: '#/pousada',
  mapa: '#/pousada/mapa',
  faturamento: '#/pousada/faturamento'
};

/** As telas da parte, na ordem (o menu do app). `icone` é chave de src/icones.js ou de ICONES_PZ. */
export const MENU = [
  { chave: 'painel', rota: ROTAS.painel, rotulo: 'Painel', icone: 'casa' },
  { chave: 'mapa', rota: ROTAS.mapa, rotulo: 'Mapa', icone: 'grade' },
  { chave: 'faturamento', rota: ROTAS.faturamento, rotulo: 'Faturamento', icone: 'grafico' }
];

/* Ícones que src/icones.js não tem, no mesmo traço (24 x 24, contorno de 2). 'cama' e 'grafico' foram para
   src/icones.js no encaixe (16/12/2026), porque o menu de partes e a barra do app desenham os dois. */
const ICONES_PZ = {
  externo: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  entrada: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M14 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5"/>'
};

/** Ícone da parte: os próprios primeiro, depois os do app. @param {string} nome @param {number} [tamanho] @returns {string} */
export function iconePz(nome, tamanho = 20) {
  if (!ICONES_PZ[nome]) return icone(nome, tamanho);
  return '<svg class="icone" width="' + tamanho + '" height="' + tamanho + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + ICONES_PZ[nome] + '</svg>';
}

/* ------------------------------------------------------------------ */
/* Formatos                                                            */
/* ------------------------------------------------------------------ */

let fmtMoedaInteira = null;
let fmtNumero = null;

/** 'R$ 12.340'. @param {number} v @returns {string} */
export function moeda(v) {
  if (!fmtMoedaInteira) fmtMoedaInteira = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0, minimumFractionDigits: 0 });
  return fmtMoedaInteira.format(Math.round(Number(v) || 0)).replace(/ /g, ' ');
}

/** 'R$ 98 mil', 'R$ 1,2 mi', 'R$ 850'. @param {number} v @returns {string} */
export function moedaCurta(v) {
  const n = Math.round(Number(v) || 0);
  if (Math.abs(n) >= 1000000) return 'R$ ' + numero(n / 1000000, 1) + ' mi';
  if (Math.abs(n) >= 10000) return 'R$ ' + numero(n / 1000, 0) + ' mil';
  if (Math.abs(n) >= 1000) return 'R$ ' + numero(n / 1000, 1) + ' mil';
  return 'R$ ' + numero(n, 0);
}

/** Número no padrão brasileiro. @param {number} v @param {number} [casas] @returns {string} */
export function numero(v, casas = 0) {
  if (!fmtNumero || fmtNumero.casas !== casas) {
    fmtNumero = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: casas, minimumFractionDigits: 0 });
    fmtNumero.casas = casas;
  }
  return fmtNumero.format(Number(v) || 0);
}

/** '83%'. @param {number} fracao 0 a 1 @returns {string} */
export function pct(fracao) {
  return Math.round((Number(fracao) || 0) * 100) + '%';
}

/** '+12%' ou '-8%'; '' sem comparação. @param {number|null} v @returns {string} */
export function variacaoTexto(v) {
  if (v == null || !Number.isFinite(v)) return '';
  const p = Math.round(v * 100);
  return (p > 0 ? '+' : p < 0 ? '-' : '') + Math.abs(p) + '%';
}

/** Tom da variação para a classe pz-var-*. @param {number|null} v @returns {'sobe'|'desce'|'igual'} */
export function tomVariacao(v) {
  if (v == null || Math.abs(v) < 0.005) return 'igual';
  return v > 0 ? 'sobe' : 'desce';
}

/** 'dezembro de 2026' ou 'dez 2026'. @param {string} mes 'AAAA-MM' @param {boolean} [curto] @returns {string} */
export function nomeDoMes(mes, curto) {
  const i = Number(mes.slice(5, 7)) - 1;
  return curto ? util.MESES_ABR[i] + ' ' + mes.slice(2, 4) : util.MESES[i] + ' de ' + mes.slice(0, 4);
}

/** '2 adultos e 1 criança'. @param {object} r @returns {string} */
export function textoPessoas(r) {
  const partes = [];
  if (r.adultos) partes.push(util.plural(r.adultos, 'adulto', 'adultos'));
  if (r.criancas) partes.push(util.plural(r.criancas, 'criança', 'crianças'));
  return partes.length ? partes.join(' e ') : 'Sem dado de hóspedes';
}

/** '20 a 23 dez' ou '30 dez a 2 jan'. @param {string} de @param {string} ate @returns {string} */
export function intervaloCurto(de, ate) {
  const d1 = util.dataDe(de), d2 = util.dataDe(ate);
  if (d1.getMonth() === d2.getMonth() && d1.getFullYear() === d2.getFullYear()) return d1.getDate() + ' a ' + util.fmtDataCurta(ate);
  return util.fmtDataCurta(de) + ' a ' + util.fmtDataCurta(ate);
}

/* ------------------------------------------------------------------ */
/* Pedaços de tela                                                     */
/* ------------------------------------------------------------------ */

/** Ponto e nome do canal. @param {string} canal @param {{so?:boolean}} [opcoes] so: só o ponto @returns {string} */
export function chipCanal(canal, opcoes = {}) {
  const c = modelo.CANAIS[canal] || modelo.CANAIS.outros;
  return '<span class="pz-canal pz-canal-' + c.cls + '"><span class="pz-canal-ponto" aria-hidden="true"></span>' +
    (opcoes.so ? '<span class="visualmente-oculto">' + esc(c.rotulo) + '</span>' : '<span>' + esc(c.rotulo) + '</span>') + '</span>';
}

/* As abas da parte (pz-abas) saíram no encaixe (16/12/2026): o menu lateral e a barra inferior do app já mostram
   Painel, Mapa e Faturamento. */

/** '16/12 às 15:20'. @param {number} ms @returns {string} */
export function diaEHora(ms) {
  const d = new Date(ms);
  return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + ' às ' + util.fmtHora(ms);
}

/** 'hoje', 'ontem', 'há 3 dias', 'há 5 h'. @param {number} ms @returns {string} */
function idade(ms) {
  const horas = (Date.now() - ms) / 3600000;
  if (horas < 1) return 'há menos de 1 hora';
  if (horas < 24) return 'há ' + Math.floor(horas) + ' h';
  const dias = Math.floor(horas / 24);
  return dias === 1 ? 'há 1 dia' : 'há ' + dias + ' dias';
}

/**
 * O selo que diz de onde vêm os números, no topo de cada tela.
 * - arquivo do HMAX em dia: "Dados do HMAX lidos em 16/12 às 15:20", com o período lido;
 * - mais de 2 dias: âmbar, "Desatualizado: peça ao Claude para atualizar a pousada";
 * - sem arquivo: "Demonstração, ainda sem leitura do HMAX";
 * - arquivo com problema: vermelho, com o motivo, e a demonstração por baixo.
 * @param {{base:object, motivo:string, erro:string}} est @returns {string}
 */
export function seloHTML(est) {
  const base = est.base;
  const acao = '<button type="button" class="btn btn-fantasma btn-pq pz-selo-acao" data-acao="pz:reler">' + icone('historico', 16) + '<span>Ler de novo</span></button>';
  if (!base || base.origem !== 'hmax') {
    if (est.motivo === 'erro') {
      return '<div class="pz-selo pz-selo-erro" role="note">' +
        '<span class="pz-selo-marca">' + icone('alerta', 18) + '</span>' +
        '<div class="pz-selo-corpo"><p class="pz-selo-titulo">A leitura da pousada está com problema</p>' +
        '<p class="pz-selo-texto">' + esc(primeiraMaiuscula(est.erro)) + '. Abaixo, a demonstração. Peça ao assistente para conferir a leitura do HMAX.</p></div>' +
        acao + '</div>';
    }
    return '<div class="pz-selo pz-selo-demo" role="note">' +
      '<span class="pz-selo-marca">' + icone('info', 18) + '</span>' +
      '<div class="pz-selo-corpo"><p class="pz-selo-titulo">Demonstração, ainda sem leitura do HMAX</p>' +
      '<p class="pz-selo-texto">Quartos, hóspedes e valores são fictícios. Quando o assistente ler o HMAX, os números reais aparecem aqui.</p></div>' +
      '</div>';
  }
  const lido = base.extraidoEm;
  const horas = lido ? (Date.now() - lido) / 3600000 : Infinity;
  const velho = horas > contrato.HORAS_DESATUALIZADO;
  const periodo = base.cobertura && base.cobertura.de
    ? 'Período lido: ' + util.fmtData(base.cobertura.de) + ' a ' + util.fmtData(util.addDias(base.cobertura.ate, -1)) + '.'
    : '';
  const quando = lido ? 'Dados do HMAX lidos em ' + diaEHora(lido) : 'Dados do HMAX sem data de leitura';
  if (velho) {
    return '<div class="pz-selo pz-selo-velho" role="note">' +
      '<span class="pz-selo-marca">' + icone('alerta', 18) + '</span>' +
      '<div class="pz-selo-corpo"><p class="pz-selo-titulo">Desatualizado: peça ao assistente para atualizar a pousada</p>' +
      '<p class="pz-selo-texto">' + esc(quando + (lido ? ', ' + idade(lido) : '') + '. ' + periodo) + '</p></div>' +
      acao + '</div>';
  }
  return '<div class="pz-selo pz-selo-ok" role="note">' +
    '<span class="pz-selo-marca">' + icone('historico', 18) + '</span>' +
    '<div class="pz-selo-corpo"><p class="pz-selo-titulo">' + esc(quando) + '</p>' +
    '<p class="pz-selo-texto">' + esc(periodo + (base.extraidoPor ? ' ' + base.extraidoPor + '.' : '')) + '</p></div>' +
    acao + '</div>';
}

function primeiraMaiuscula(t) {
  const s = String(t || '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** O esqueleto enquanto o arquivo chega (primeira abertura da aba). @param {string} chave aba ativa @returns {string} */
function esperaHTML(chave) {
  return '<div class="pz pz-espera" data-pz-tela="' + esc(chave) + '">' +
    '<p class="pz-espera-texto" role="status">Lendo os dados da pousada...</p>' + ui.esqueleto(3) + '</div>';
}

let contadorRender = 0;

/**
 * Desenha a tela com a base da Pousada: na hora, se já está na memória; senão mostra a espera e desenha quando o
 * arquivo chegar. Se a memória tem mais de 20 s, busca de novo por trás e redesenha só se o conteúdo mudou.
 * O redesenho só acontece se a tela ainda for a mesma (outra navegação no meio cancela).
 * @param {{alvo:HTMLElement}} ctx @param {string} chave aba ativa
 * @param {(est:{base:object, motivo:string, erro:string, versao:number}, opcoes:{deNovo:boolean})=>void} desenhar
 */
export function comBase(ctx, chave, desenhar) {
  const marca = String(++contadorRender);
  if (ctx.alvo) ctx.alvo.setAttribute('data-pz-render', marca);
  const est = fonte.estado();
  const reler = fonte.precisaReler();
  /* Só desenha na hora o que é leitura de verdade (ou a demonstração que não precisa de nova busca). Demonstração na
     memória com busca pendente espera a busca: se a leitura existir, ela aparece direto, sem piscar a demonstração
     (16/12/2026: a primeira abertura por troca de hash mostrava a demonstração até recarregar). */
  const desenhaJa = !!est.base && (est.base.origem === 'hmax' || !reler);
  if (desenhaJa) desenhar(est, { deNovo: false });
  else {
    cabecalho(chave);
    ui.renderizar(ctx.alvo, esperaHTML(chave));
  }
  if (!reler) return;
  const versaoAntes = desenhaJa ? est.versao : -1;
  fonte.carregar().then((novo) => {
    if (!ctx.alvo || !ctx.alvo.isConnected || ctx.alvo.getAttribute('data-pz-render') !== marca) return;
    if (novo.versao !== versaoAntes) desenhar(novo, { deNovo: desenhaJa });
  });
}

/**
 * Liga as ações que toda tela da Pousada tem: ler de novo, Mais opções.
 * @param {HTMLElement} raiz @param {()=>void} redesenhar
 */
export function ligarComuns(raiz, redesenhar) {
  ui.delegar(raiz, '[data-acao^="pz:"]', 'click', (acao) => {
    if (acao === 'pz:reler') {
      fonte.carregar().then((est) => {
        redesenhar();
        ui.toast(est.base && est.base.origem === 'hmax' ? 'Leitura do HMAX carregada de novo' : 'Ainda sem leitura do HMAX', 'ok');
      });
    } else if (acao === 'pz:endereco') abrirConfigHmax();
    else if (acao === 'pz:hmax') abrirHmax();
  });
}

/* O título de cada tela. Desde o encaixe (16/12/2026) as abas saíram e o menu do app diz em que tela a pessoa está;
   o título acompanha, com a pousada no subtítulo. */
const TITULOS = {
  painel: { titulo: 'Painel', subtitulo: 'Pousada Green Beach' },
  mapa: { titulo: 'Mapa de ocupação', subtitulo: 'Pousada Green Beach' },
  faturamento: { titulo: 'Faturamento', subtitulo: 'Pousada Green Beach' }
};

/**
 * Monta o cabeçalho do app com o título da tela e o botão "Abrir o HMAX".
 * @param {string} [chave] 'painel', 'mapa' ou 'faturamento' @returns {void}
 */
export function cabecalho(chave) {
  const t = TITULOS[chave] || TITULOS.painel;
  const botao = '<button type="button" class="btn btn-secundario btn-pq pz-hmax" data-acao="pz:hmax" aria-label="Abrir o HMAX em nova aba">' +
    iconePz('externo', 16) + '<span class="pz-hmax-longo">Abrir o HMAX</span><span class="pz-hmax-curto" aria-hidden="true">HMAX</span></button>';
  const cab = ui.montarCabecalho({ titulo: t.titulo, subtitulo: t.subtitulo, acoes: botao });
  if (cab) ui.delegar(cab, '[data-acao="pz:hmax"]', 'click', () => abrirHmax());
}

/** Abre o HMAX em nova aba, ou pede o endereço quando ainda não há. */
export function abrirHmax() {
  const { url } = fonte.enderecoHmax();
  if (url) { ui.abrirJanela(url); return; }
  abrirConfigHmax();
}

/** Folha para configurar o endereço do HMAX neste aparelho. Sem endereço padrão: quem sabe o endereço é a pousada. */
export function abrirConfigHmax() {
  const atual = fonte.enderecoHmax();
  const nota = atual.origem === 'arquivo'
    ? 'Hoje o botão usa o endereço que veio com a leitura do HMAX. Se preencher aqui, este aparelho passa a usar o seu.'
    : 'Cole o endereço que a recepção usa para entrar no HMAX. Ele fica guardado só neste aparelho, e o botão passa a abrir o HMAX numa aba nova.';
  const corpo = '<form class="pz-form-hmax" novalidate>' +
    '<p class="pz-texto">' + esc(nota) + '</p>' +
    ui.campo({ id: 'pz-url-hmax', rotulo: 'Endereço do HMAX', tipo: 'url', valor: atual.origem === 'aparelho' ? atual.url : '', atributos: 'inputmode="url" autocomplete="url" spellcheck="false" placeholder="https://"' }) +
    '<div class="btn-grupo-direita">' +
      (atual.origem === 'aparelho' ? '<button type="button" class="btn btn-fantasma" data-acao="pz:limpar-url">Apagar</button>' : '') +
      '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Cancelar</button>' +
      '<button type="submit" class="btn btn-primario">Salvar</button>' +
    '</div></form>';
  const { el, fechar } = ui.abrirSheet({ titulo: 'Endereço do HMAX', corpo });
  const form = el.querySelector('form');
  if (!form) return;
  ui.delegar(el, '[data-acao="pz:limpar-url"]', 'click', () => {
    const r = fonte.salvarEnderecoHmax('');
    if (!r.ok) { ui.toast(r.erro, 'erro', 6000); return; }
    fechar();
    ui.toast('Endereço apagado deste aparelho', 'ok');
  });
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const entrada = form.querySelector('#pz-url-hmax');
    const url = fonte.normalizarUrl(entrada.value);
    if (!url) {
      marcarErro(entrada, 'Não parece um endereço. Exemplo de formato: https://endereco-do-hmax/');
      return;
    }
    const r = fonte.salvarEnderecoHmax(url);
    if (!r.ok) { ui.toast(r.erro, 'erro', 6000); return; }
    fechar();
    ui.toastAcao('Endereço do HMAX salvo', { rotulo: 'Abrir', aoClicar: () => ui.abrirJanela(url) });
  });
}

/**
 * O bloco "Mais opções" do fim do painel: como os dados chegam, ler de novo e o endereço do HMAX.
 * @param {object} base @returns {string}
 */
export function maisOpcoesHTML(base) {
  const end = fonte.enderecoHmax();
  const endTexto = end.url ? (end.origem === 'aparelho' ? 'Configurado neste aparelho.' : 'Veio com a leitura do HMAX.') : 'Ainda não configurado.';
  return '<details class="pz-mais">' +
    '<summary class="pz-mais-resumo">' + icone('info', 18) + '<span>Mais opções</span></summary>' +
    '<div class="pz-mais-corpo">' +
      '<p class="pz-texto">O sistema da pousada continua sendo o HMAX. Estas telas só leem: o assistente abre o HMAX, sem mudar nada, e guarda uma leitura com quartos, reservas e faturamento. Para atualizar, peça ao assistente "atualiza a pousada".</p>' +
      '<div class="pz-mais-linha"><div><p class="pz-mais-rotulo">Leitura da pousada</p><p class="pz-mudo">' +
        esc(base && base.origem === 'hmax' && base.extraidoEm ? 'Lido do HMAX em ' + diaEHora(base.extraidoEm) + '.' : 'Ainda sem leitura do HMAX.') + '</p></div>' +
        '<button type="button" class="btn btn-secundario btn-pq" data-acao="pz:reler">Ler de novo</button></div>' +
      '<div class="pz-mais-linha"><div><p class="pz-mais-rotulo">Endereço do HMAX</p><p class="pz-mudo">' + esc(endTexto) + '</p></div>' +
        '<button type="button" class="btn btn-secundario btn-pq" data-acao="pz:endereco">' + (end.url ? 'Trocar' : 'Configurar') + '</button></div>' +
    '</div></details>';
}

/**
 * O que não deu para ler no HMAX (lacunas que o Claude anotou) e o que a Pousada ignorou do arquivo (problemas).
 * @param {object} base @returns {string} '' quando não há nada
 */
export function lacunasHTML(base) {
  if (!base || base.origem !== 'hmax') return '';
  const lac = base.lacunas || [];
  const prob = base.problemas || [];
  if (!lac.length && !prob.length) return '';
  const n = lac.length + prob.length;
  return '<details class="pz-lacunas">' +
    '<summary class="pz-lacunas-resumo">' + icone('alerta', 18) + '<span>' + esc(n === 1 ? '1 ponto que não deu para ler' : n + ' pontos que não deu para ler') + '</span></summary>' +
    (lac.length ? '<p class="pz-lacunas-titulo">Anotado na leitura do HMAX</p><ul class="pz-lacunas-lista">' + lac.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' : '') +
    (prob.length ? '<p class="pz-lacunas-titulo">Ajustado ao carregar a leitura</p><ul class="pz-lacunas-lista">' + prob.map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' : '') +
    '</details>';
}

/** Mostra o erro abaixo de um campo montado por ui.campo, com aria-invalid e foco. */
export function marcarErro(entrada, mensagem) {
  if (!entrada) return;
  const caixa = entrada.closest('.campo');
  const id = entrada.id + '-erro';
  let p = caixa ? caixa.querySelector('#' + id) : null;
  if (!p && caixa) {
    p = document.createElement('p');
    p.className = 'msg-erro-campo';
    p.id = id;
    caixa.appendChild(p);
  }
  if (p) p.innerHTML = icone('alerta', 14) + '<span>' + esc(mensagem) + '</span>';
  if (caixa) caixa.classList.add('campo-erro');
  entrada.setAttribute('aria-invalid', 'true');
  entrada.setAttribute('aria-describedby', id);
  entrada.focus();
  ui.anunciar(mensagem);
}

/**
 * Folha com o detalhe de uma reserva (leitura: quem muda reserva é o HMAX).
 * @param {object} r @param {string} hoje ISO @param {object} base
 */
export function abrirReserva(r, hoje, base) {
  if (!r) return;
  const n = modelo.noites(r);
  const quarto = r.quarto ? (base.quartos || []).find((q) => q.numero === r.quarto) : null;
  const chaveEstado = modelo.estadoDe(r, hoje);
  const estado = modelo.ESTADOS[chaveEstado] || modelo.ESTADOS.a_chegar;
  const canal = modelo.CANAIS[r.canal] || modelo.CANAIS.outros;
  const bloqueio = r.status === 'bloqueio';
  const linha = (rotulo, valor, extra) => '<div class="pz-ficha-linha"><dt>' + esc(rotulo) + '</dt><dd>' + valor + (extra ? '<span class="pz-ficha-extra">' + extra + '</span>' : '') + '</dd></div>';
  const canalExtra = r.canalTexto && util.normalizar(r.canalTexto) !== util.normalizar(canal.rotulo) ? 'No HMAX: ' + esc(r.canalTexto) : '';
  const obs = r.obs ? esc(r.obs) : r.obsEscondida ? '<span class="pz-mudo">Escondida: parecia ter dado pessoal.</span>' : '';
  const corpo = '<div class="pz-ficha">' +
    '<p class="pz-ficha-estado pz-est-' + esc(chaveEstado) + '">' + esc(estado.rotulo) + '</p>' +
    '<dl class="pz-ficha-lista">' +
      linha('Quarto', r.quarto ? esc(r.quarto) : 'Sem quarto definido', quarto && quarto.tipo ? esc(quarto.tipo) : '') +
      linha(bloqueio ? 'Desde' : 'Entrada', esc(util.fmtDataMedia(r.checkin))) +
      linha(bloqueio ? 'Libera em' : 'Saída', esc(util.fmtDataMedia(r.checkout))) +
      linha('Noites', esc(String(n))) +
      (bloqueio ? '' : linha('Hóspedes', esc(textoPessoas(r)))) +
      (bloqueio ? '' : linha('Valor total', r.valor == null ? '<span class="pz-mudo">Sem valor no HMAX</span>' : '<strong>' + esc(moeda(r.valor)) + '</strong>', r.valor != null && n ? esc(moeda(modelo.valorPorNoite(r))) + ' por noite' : '')) +
      (bloqueio ? '' : linha('Canal', chipCanal(r.canal), canalExtra)) +
      linha('Status no HMAX', esc((modelo.STATUS[r.status] || modelo.STATUS.confirmada).rotulo)) +
      (r.id && !/^linha-/.test(r.id) ? linha('Reserva', esc(r.id)) : '') +
      (obs ? linha(bloqueio ? 'Motivo' : 'Observação', obs) : '') +
    '</dl>' +
    '<p class="pz-ficha-nota">Esta tela só lê. Para mudar a reserva, use o HMAX.</p>' +
    '</div>';
  const rodape = '<button type="button" class="btn btn-secundario" data-acao="pz:hmax">' + iconePz('externo', 18) + '<span>Abrir o HMAX</span></button>' +
    '<button type="button" class="btn btn-primario" data-acao="ui:fechar-sheet">Fechar</button>';
  const titulo = bloqueio ? 'Quarto ' + (r.quarto || '') + ' bloqueado' : r.hospede || 'Reserva sem nome';
  const { el } = ui.abrirSheet({ titulo, corpo, rodape, classe: 'pz-sheet' });
  ui.delegar(el, '[data-acao="pz:hmax"]', 'click', () => abrirHmax());
}

/** A tela para quem não tem acesso (defesa dentro da tela; a guarda de rota é do integrador). @param {HTMLElement} alvo */
export function semAcesso(alvo) {
  ui.montarCabecalho({ titulo: 'Pousada' });
  ui.renderizar(alvo, '<div class="pz">' + ui.estadoVazio({
    icone: 'cadeado',
    titulo: 'A Pousada ainda não está liberada para você',
    texto: 'Esta parte mostra faturamento, então por enquanto só a direção vê. Se precisar, peça a liberação ao Leonardo.'
  }) + '</div>');
}
