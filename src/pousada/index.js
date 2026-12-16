/* Green, parte Pousada: src/pousada/index.js
   Ponto de entrada da parte Pousada (Pousada Green Beach) dentro do app do Grupo Green. É o contrato com o
   integrador: PARTE (o que a parte é e o menu dela), registrarRotas() (as telas, todas em #/pousada/...) e
   podeVer(usuario) (a regra de acesso). Passo a passo de encaixe em docs/partes/POUSADA.md.

   É um painel de leitura: o HMAX (o PMS da pousada, com a Bukly como channel manager) continua sendo o sistema. O
   Claude lê as telas do HMAX no Chrome do Leonardo, só leitura, e grava dados-locais/pousada-hmax.json; a Pousada
   mostra esse arquivo (painel do dia, mapa de ocupação e faturamento). Não há integração automática.

   Sem efeito colateral na importação: nada é registrado, buscado ou gravado até registrarRotas() ser chamada e uma
   tela da parte abrir. */

import * as ui from '../ui.js';
import * as comum from './comum.js';
import { telaPainel } from './painel.js';
import { telaMapa } from './mapa.js';
import { telaFaturamento } from './faturamento.js';

/** Perfis que veem a Pousada sem liberação individual: tem faturamento, então só a direção (Monica, Nico, Leonardo). */
export const PERFIS_COM_ACESSO = ['admin', 'diretor'];

/** Desenha os ícones da parte ('externo', 'entrada') e, para os outros nomes, os de src/icones.js ('cama' e 'grafico' moram lá). */
export { iconePz as icone } from './comum.js';

export const PARTE = {
  id: 'pousada',
  nome: 'Pousada',
  icone: 'cama',
  descricao: 'Pousada Green Beach: ocupação de hoje, mapa de quartos e faturamento, lidos do HMAX pelo assistente.',
  rotaInicial: comum.ROTAS.painel,
  resumo: 'Ocupação, mapa e faturamento',
  menu: comum.MENU.map((m) => ({ rota: m.rota, rotulo: m.rotulo, icone: m.icone })),
  quemVe: 'Administrador e diretor (Monica, Nico e Leonardo), porque mostra faturamento. Qualquer outra pessoa só com "pousada" na lista partes do cadastro dela (usuario.partes), para liberar a recepção depois.'
};

/**
 * Quem vê a Pousada. Por perfil (admin e diretor) ou por liberação individual: `usuario.partes` é uma lista opcional
 * de ids de parte ('pousada', 'conferencia'...) que ainda não existe no cadastro; quando existir, quem tiver 'pousada'
 * nela vê a parte mesmo sem ser da direção. Pessoa inativa ou conta compartilhada nunca vê.
 * Não usa dados.ehGerencia de propósito: gerência inclui gerente e supervisor, e faturamento é só da direção.
 * @param {object|null} usuario @returns {boolean}
 */
export function podeVer(usuario) {
  const u = usuario;
  if (!u || u.ativo === false || u.contaCompartilhada) return false;
  if (PERFIS_COM_ACESSO.includes(u.perfil)) return true;
  return Array.isArray(u.partes) && u.partes.includes(PARTE.id);
}

/** Envolve a tela com a checagem de acesso (defesa dentro da tela, além da guarda de rota do app). */
function comAcesso(tela) {
  return (ctx) => {
    if (!podeVer(ctx && ctx.usuario)) { comum.semAcesso(ctx.alvo); return; }
    tela(ctx);
  };
}

/**
 * Registra as telas da Pousada no roteador do app.
 * #/pousada (painel), #/pousada/mapa e #/pousada/mapa/:data (mapa a partir da data) e #/pousada/faturamento
 * (?de=AAAA-MM&ate=AAAA-MM). Todas com `parte: 'pousada'`, para a guarda e o menu de partes.
 */
export function registrarRotas() {
  const tela = (render, titulo) => ({ render: comAcesso(render), titulo, parte: PARTE.id });
  ui.registrarRota(comum.ROTAS.painel, tela(telaPainel, 'Pousada'));
  ui.registrarRota(comum.ROTAS.mapa, tela(telaMapa, 'Mapa de ocupação'));
  ui.registrarRota(comum.ROTAS.mapa + '/:data', tela(telaMapa, 'Mapa de ocupação'));
  ui.registrarRota(comum.ROTAS.faturamento, tela(telaFaturamento, 'Faturamento da pousada'));
}

/**
 * A rota pertence à Pousada (para a guarda de rota e para marcar o menu de partes).
 * @param {string} rota hash ou padrão @returns {boolean}
 */
export function ehRotaDaParte(rota) {
  const r = String(rota || '');
  return r === comum.ROTAS.painel || r.startsWith(comum.ROTAS.painel + '/') || r.startsWith(comum.ROTAS.painel + '?');
}

