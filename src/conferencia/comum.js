/* Green, parte Conferência: src/conferencia/comum.js
   O que as três telas da Conferência dividem: rotas, menu, quem vê, o usuário da tela, a faixa que diz de onde vêm
   os dados (arquivo do Claude ou demonstração), a barrinha das etapas, a faixa de cores do resumo, os ícones que o
   app não tem e o "Copiar pendências para o Claude". Classes com o prefixo cf- (css/conferencia.css).
   Sem efeito colateral na importação. */

import * as util from '../util.js';
import * as dados from '../dados.js';
import * as ui from '../ui.js';
import { icone } from '../icones.js';
import * as modelo from './modelo.js';
import * as local from './local.js';
import * as fonte from './fonte.js';
import { fmtReais } from './valores.js';

const { esc } = util;

export const ROTAS = {
  lista: '#/conferencia',
  nova: '#/conferencia/nova',
  detalhe: (id) => '#/conferencia/' + encodeURIComponent(id)
};

/** As entradas da parte no menu, na ordem. `icone` é chave de src/icones.js ou de ICONES_CF; `curto` é o rótulo da
    barra inferior do celular, onde "Avisar nova conferência" não cabe. */
export const MENU = [
  { rota: ROTAS.lista, rotulo: 'Conferências', icone: 'prancheta' },
  { rota: ROTAS.nova, rotulo: 'Nova conferência', curto: 'Avisar nova', icone: 'mais' }
];

/* Ícones que src/icones.js não tem, no mesmo traço (24 x 24, contorno 2). O integrador pode movê-los para lá. */
const ICONES_CF = {
  externo: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  arquivo: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  pergunta: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>'
};

/** Ícone da parte: os próprios primeiro, depois os do app. @param {string} nome @param {number} [tamanho] @returns {string} */
export function iconeCf(nome, tamanho = 20) {
  if (!ICONES_CF[nome]) return icone(nome, tamanho);
  return '<svg class="icone" width="' + tamanho + '" height="' + tamanho + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + ICONES_CF[nome] + '</svg>';
}

/* ================================================================== */
/* Usuário e acesso                                                    */
/* ================================================================== */

let provedorUsuario = null;

/**
 * Troca a origem do usuário corrente (padrão: a sessão do app). Serve à página de teste e, depois, a uma sessão
 * vinda da nuvem. @param {{usuario?:()=>object|null}} opcoes
 */
export function configurar(opcoes) {
  const op = opcoes || {};
  provedorUsuario = typeof op.usuario === 'function' ? op.usuario : null;
}

/** O usuário da tela: o do contexto da rota, senão o do provedor, senão a sessão. @param {{usuario?:object}} [ctx] @returns {object|null} */
export function usuarioAtual(ctx) {
  return (ctx && ctx.usuario) || (provedorUsuario ? provedorUsuario() : null) || dados.sessao.usuario();
}

/**
 * Quem vê a Conferência: a gerência (dados.ehGerencia: administrador, diretor, gerente e supervisor), atendimento e
 * vendas (perfil atendente) e financeiro (perfil financeiro). Entrega e instalação (campo) não vê. Quem tiver
 * 'conferencia' em usuario.partes vê, seja qual for o perfil (a porta para liberar alguém a mais sem mexer em
 * perfil). Pessoa inativa não vê; conta compartilhada só com a liberação individual, porque a etapa marcada tem de
 * dizer quem marcou.
 * @param {object|null} usuario @returns {boolean}
 */
export function podeVer(usuario) {
  const u = usuario;
  if (!u || u.ativo === false) return false;
  if (Array.isArray(u.partes) && u.partes.includes('conferencia')) return true;
  if (u.contaCompartilhada) return false;
  if (dados.ehGerencia(u)) return true;
  return u.perfil === 'atendente' || u.perfil === 'financeiro';
}

/** Como um nome de quem marcou aparece na tela: o assistente (gravado como "Claude" no arquivo) com esse nome. @param {string} quem @returns {string} */
export function nomeVisivel(quem) {
  return /^\s*claude\s*$/i.test(String(quem || '')) ? 'assistente' : String(quem || '');
}

/** O nome que vai no "marcado por". @param {object} usuario @returns {string} */
export function nomeDe(usuario) {
  const u = usuario || {};
  return util.nomeCurto(u.nome || '') || 'Sem nome';
}

/** A tela de sem acesso. @param {HTMLElement} alvo */
export function semAcesso(alvo) {
  ui.montarCabecalho({ titulo: 'Conferência' });
  ui.renderizar(alvo, '<div class="cf">' + ui.estadoVazio({
    icone: 'cadeado',
    titulo: 'A Conferência não está liberada para você',
    texto: 'Ela é do atendimento, das vendas, do financeiro e da gerência. Se precisar, peça a liberação à gerência.'
  }) + '</div>');
}

/* ================================================================== */
/* Pedaços de tela                                                     */
/* ================================================================== */

/**
 * A faixa de origem dos dados: demonstração, arquivo com problema, ou a data da última listagem do Claude.
 * @param {object} leitura o que fonte.carregar() devolveu @returns {string}
 */
export function faixaFonteHTML(leitura) {
  const partes = [];
  if (leitura.problema) {
    partes.push('<div class="cf-faixa cf-faixa-erro" role="alert">' + icone('alerta', 18) + '<p>' + esc(leitura.problema.texto) + '</p></div>');
  }
  if (leitura.modo === 'demo') {
    partes.push('<div class="cf-faixa cf-faixa-demo" role="note">' + icone('info', 18) +
      '<p><strong>Demonstração.</strong> Clientes, grupos e valores são inventados. As conferências de verdade aparecem quando o assistente gravar as listagens.</p></div>');
  } else {
    const quando = leitura.arquivo.atualizadoEm ? modelo.fmtDataHora(leitura.arquivo.atualizadoEm) : '';
    partes.push('<p class="cf-fonte">' + iconeCf('arquivo', 16) + '<span>' +
      (quando ? 'Listagens atualizadas em ' + esc(quando) : 'Listagens do assistente') + '</span></p>');
  }
  if (!local.persistente()) {
    partes.push('<div class="cf-faixa cf-faixa-erro" role="alert">' + icone('alerta', 18) +
      '<p>Este navegador não deixou gravar. O que você marcar some ao fechar a aba; copie as pendências para o assistente antes.</p></div>');
  }
  return partes.join('');
}

/**
 * A barrinha das 7 etapas (cada traço é uma etapa; cheio = feita).
 * @param {object} conf @returns {string}
 */
export function barraEtapasHTML(conf) {
  const p = modelo.progresso(conf);
  return '<div class="cf-barra" role="img" aria-label="' + p.feitas + ' de ' + p.total + ' etapas feitas">' +
    conf.etapas.map((e) => '<span class="cf-barra-passo' + (e.feito ? ' cf-feito' : '') + (e.pendente ? ' cf-local' : '') + '"></span>').join('') +
    '</div>';
}

/** O selo da etapa atual, com a cor da situação. @param {object} conf @returns {string} */
export function seloEtapaHTML(conf) {
  const s = modelo.situacao(conf);
  return '<span class="cf-selo" data-situacao="' + s + '">' + esc(modelo.textoEtapaAtual(conf)) + '</span>';
}

/**
 * A faixa de cores do resumo, proporcional às peças (branco, amarelo, vermelho, azul), e a legenda com as contagens.
 * @param {object} resumo normalizado @param {{compacta?:boolean}} [op] @returns {string}
 */
export function faixaCoresHTML(resumo, op = {}) {
  if (!resumo) return '';
  const total = modelo.CORES.reduce((s, c) => s + (resumo[c.id] || 0), 0);
  if (!total) return '';
  const rotulo = modelo.CORES.map((c) => (resumo[c.id] || 0) + ' ' + c.rotulo.toLowerCase()).join(', ');
  const barra = '<div class="cf-cores" role="img" aria-label="Peças por cor: ' + esc(rotulo) + '">' +
    modelo.CORES.filter((c) => resumo[c.id] > 0).map((c) =>
      '<span class="cf-cor" data-cor="' + c.id + '" style="flex-grow:' + resumo[c.id] + '"></span>').join('') +
    '</div>';
  if (op.compacta) return barra;
  return barra + '<ul class="cf-legenda">' + modelo.CORES.map((c) =>
    '<li><span class="cf-ponto" data-cor="' + c.id + '" aria-hidden="true"></span><span class="cf-legenda-num">' + (resumo[c.id] || 0) + '</span> ' + esc(c.rotulo) + '</li>').join('') + '</ul>';
}

/** 'R$ 84.676,58' ou 'a definir'. @param {number|null} v @returns {string} */
export function reais(v) {
  return fmtReais(v, 'a definir');
}

/* ================================================================== */
/* Copiar pendências para o Claude                                     */
/* ================================================================== */

function mostrarTextoParaCopiar(texto) {
  const id = 'cf-copiar-texto';
  const s = ui.abrirSheet({
    titulo: 'Pendências para o assistente',
    classe: 'cf-sheet',
    corpo: '<p class="cf-mudo">O navegador não deixou copiar sozinho. Selecione o texto abaixo, copie e cole na conversa com o assistente.</p>' +
      '<label class="visualmente-oculto" for="' + id + '">Texto das pendências</label>' +
      '<textarea class="areatexto cf-copiar-area" id="' + id + '" rows="12" readonly>' + esc(texto) + '</textarea>',
    rodape: '<button type="button" class="btn btn-primario" data-acao="ui:fechar-sheet">Pronto</button>'
  });
  const area = s.el.querySelector('textarea');
  if (area) { area.focus(); area.select(); }
}

/**
 * Monta o texto das pendências e copia. Sem pendência, avisa e não copia.
 * @param {object} leitura @param {object} usuario
 */
export async function copiarPendencias(leitura, usuario) {
  const pend = modelo.pendencias(leitura.arquivo, local.ler(leitura.modo));
  if (!pend.total) {
    ui.toast('Nada pendente: o assistente já tem tudo o que foi feito aqui.', 'info', 3600);
    return;
  }
  const texto = modelo.textoPendencias(pend, {
    agoraIso: modelo.isoLocal(new Date()),
    quem: nomeDe(usuario),
    atualizadoEm: leitura.modo === 'real' ? leitura.arquivo.atualizadoEm : '',
    demonstracao: leitura.modo === 'demo'
  });
  try {
    if (!navigator.clipboard || !navigator.clipboard.writeText) throw new Error('sem área de transferência');
    await navigator.clipboard.writeText(texto);
    ui.toast('Copiado: ' + pend.total + (pend.total === 1 ? ' pendência' : ' pendências') + '. Cole na conversa com o assistente.', 'ok', 4200);
  } catch (erro) {
    mostrarTextoParaCopiar(texto);
  }
}

/** O botão "Copiar pendências", com o contador. @param {number} total @returns {string} */
export function botaoPendenciasHTML(total) {
  return '<button type="button" class="btn btn-secundario cf-btn-pendencias" data-acao="cf:copiar"' +
    (total ? '' : ' aria-describedby="cf-sem-pendencias"') + '>' + icone('copiar', 18) +
    '<span>Copiar pendências</span>' +
    (total ? '<span class="cf-contador" aria-label="' + total + (total === 1 ? ' pendência' : ' pendências') + '">' + total + '</span>' : '') +
    '</button>' + (total ? '' : '<span class="visualmente-oculto" id="cf-sem-pendencias">Nada pendente agora</span>');
}

/** O texto "carregando" enquanto o arquivo chega. @returns {string} */
export function carregandoHTML() {
  return '<div class="cf">' + ui.esqueleto(3) + '</div>';
}

export { fonte, local, modelo };
