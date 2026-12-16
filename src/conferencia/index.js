/* Green, parte Conferência: src/conferencia/index.js
   Ponto de entrada da parte Conferência dentro do app do Grupo Green. É o contrato com o integrador: PARTE (o que a
   parte é e o menu dela), registrarRotas() (as telas, todas em #/conferencia...) e podeVer(usuario) (a regra de
   acesso). Passo a passo de encaixe em docs/partes/CONFERENCIA.md.

   Como funciona (decisão do dono em 16/12/2026): a conferência de orçamento condicional é feita num grupo de
   WhatsApp, um por conferência, com as fotos por cômodo. O Claude lê o grupo, faz a listagem por setor com as cores
   (branco confere, amarelo divergência, vermelho no orçamento e não no cliente, azul no cliente fora do orçamento) e
   grava o resultado em dados-locais/conferencias.json. O site é o checklist da loja: acompanha as etapas, mostra o
   resumo e os arquivos, recebe a resposta das dúvidas e o aviso de conferência nova.

   Sem efeito colateral na importação: nada é registrado, lido ou gravado até registrarRotas() ser chamada. */

import * as ui from '../ui.js';
import * as comum from './comum.js';
import { telaLista } from './lista.js';
import { telaDetalhe } from './detalhe.js';
import { telaNova } from './nova.js';

/** Perfis que veem a Conferência sem liberação individual (além da gerência, que vem de dados.ehGerencia). */
export const PERFIS_COM_ACESSO = ['admin', 'diretor', 'gerente', 'supervisor', 'atendente', 'financeiro'];

/** Desenha os ícones da parte ('externo', 'arquivo', 'pergunta') e, para os outros nomes, os de src/icones.js. */
export { iconeCf as icone } from './comum.js';

export const PARTE = {
  id: 'conferencia',
  nome: 'Conferência',
  icone: 'prancheta',
  descricao: 'Conferência de orçamento condicional: o assistente faz a listagem por setor a partir do grupo do WhatsApp e a loja acompanha as etapas, as dúvidas e os valores a cobrar e a recolher.',
  rotaInicial: comum.ROTAS.lista,
  resumo: 'Condicional, etapas e dúvidas',
  menu: comum.MENU.map((m) => ({ rota: m.rota, rotulo: m.rotulo, curto: m.curto, icone: m.icone })),
  quemVe: 'Gerência (administrador, diretor, gerente e supervisor), atendimento e vendas (perfil atendente) e financeiro (perfil financeiro). Entrega e instalação (campo) não vê. Qualquer pessoa com "conferencia" na lista partes do cadastro (usuario.partes) vê também. Conta compartilhada só com essa liberação, porque a etapa marcada tem de dizer quem marcou.'
};

/**
 * Quem vê a Conferência. Ver comum.podeVer.
 * @param {object|null} usuario @returns {boolean}
 */
export function podeVer(usuario) {
  return comum.podeVer(usuario);
}

/** Envolve a tela com a checagem de acesso (defesa dentro da tela, além da guarda de rota do app). */
function comAcesso(tela) {
  return (ctx) => {
    if (!podeVer(comum.usuarioAtual(ctx))) { comum.semAcesso(ctx.alvo); return; }
    tela(ctx);
  };
}

/**
 * Registra as telas da Conferência no roteador do app:
 * #/conferencia (lista), #/conferencia/nova (avisar nova) e #/conferencia/:id (uma conferência).
 * Todas com `parte: 'conferencia'`, para a guarda e o menu de partes. #/conferencia/nova vence #/conferencia/:id
 * porque o roteador casa primeiro o padrão com mais segmentos literais.
 */
export function registrarRotas() {
  const tela = (render, titulo) => ({ render: comAcesso(render), titulo, parte: PARTE.id });
  ui.registrarRota(comum.ROTAS.lista, tela(telaLista, 'Conferências'));
  ui.registrarRota(comum.ROTAS.nova, tela(telaNova, 'Avisar nova conferência'));
  ui.registrarRota(comum.ROTAS.lista + '/:id', tela(telaDetalhe, 'Conferência'));
}

/**
 * A rota pertence à Conferência (para a guarda de rota e para marcar o menu de partes).
 * @param {string} rota hash ou padrão @returns {boolean}
 */
export function ehRotaDaParte(rota) {
  const r = String(rota || '');
  return r === comum.ROTAS.lista || r.startsWith(comum.ROTAS.lista + '/') || r.startsWith(comum.ROTAS.lista + '?');
}

/* Para a página de teste e para o integrador trocar a origem do usuário (ver comum.configurar). */
export { configurar } from './comum.js';
export { telaLista, telaDetalhe, telaNova };
