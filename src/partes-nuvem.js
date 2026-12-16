/* Green, módulo partes-nuvem: src/partes-nuvem.js
   A porta das partes do sistema (Pousada e Conferência) para a nuvem. As partes não importam src/nuvem.js direto:
   falam com este módulo, que repassa para lá. Assim os testes em Node trocam o Firestore por um falso
   (configurar({ ativa, identidade, lerDocumento, lerColecao, escutarColecao, gravarLote })) sem carregar o SDK.

   ativa() diz se a parte deve ler e gravar no Firestore: a nuvem está ligada em src/config-nuvem.js e há alguém
   autenticado. Sem nuvem (modo local de demonstração, como hoje), as partes seguem com o arquivo de dados-locais/ e o
   localStorage do aparelho.

   As coleções das partes (docs/NUVEM.md, seção "As partes na nuvem"):
     pousada/leitura           a leitura do HMAX inteira num documento (cabe com folga em 1 MiB)
     conferencias/{id}         uma conferência por documento, como no conferencias.json
     conferenciasArquivo/atual a data da listagem e a ordem das conferências
     conferenciasLoja/{id}     o que a loja marca no site (etapa, resposta de dúvida, aviso), com quem e quando
   Sem efeito colateral na importação. */

import * as nuvem from './nuvem.js';

export const COLECOES = {
  pousada: 'pousada',
  conferencias: 'conferencias',
  conferenciasArquivo: 'conferenciasArquivo',
  conferenciasLoja: 'conferenciasLoja'
};

let falso = null;

/**
 * Troca a nuvem de verdade por outra implementação (testes). null volta para src/nuvem.js.
 * @param {object|null} adaptador
 */
export function configurar(adaptador) {
  falso = adaptador && typeof adaptador === 'object' ? adaptador : null;
}

function alvo() {
  return falso || nuvem;
}

/** As partes usam o Firestore: nuvem ligada e alguém autenticado. @returns {boolean} */
export function ativa() {
  if (falso) return !!(typeof falso.ativa === 'function' ? falso.ativa() : falso.ativa);
  return nuvem.ativa() && !!nuvem.uidAtual();
}

/** Quem está logado. @returns {{uid:string|null, usuarioId:string|null}} */
export function identidade() {
  const i = alvo().identidade ? alvo().identidade() : null;
  return { uid: (i && i.uid) || null, usuarioId: (i && i.usuarioId) || null };
}

/** @param {string} colecao @param {string} id @returns {Promise<object|null>} */
export function lerDocumento(colecao, id) {
  return alvo().lerDocumento(colecao, id);
}

/** @param {string} colecao @returns {Promise<object[]>} */
export function lerColecao(colecao) {
  return alvo().lerColecao(colecao);
}

/** @param {string} colecao @param {Function} aoMudar @param {Function} [aoErro] @returns {Promise<Function>} */
export function escutarColecao(colecao, aoMudar, aoErro) {
  return alvo().escutarColecao(colecao, aoMudar, aoErro);
}

/** @param {object[]} ops @returns {Promise<number>} */
export function gravarLote(ops) {
  return alvo().gravarLote(ops);
}

/** Texto em português para um erro da nuvem. @param {any} erro @returns {string} */
export function mensagemDeErro(erro) {
  const a = alvo();
  return typeof a.mensagemDeErro === 'function' ? a.mensagemDeErro(erro) : nuvem.mensagemDeErro(erro);
}

/** O erro é só demora (a gravação ficou no aparelho e sobe sozinha). @param {any} erro @returns {boolean} */
export function ehDemora(erro) {
  const c = String((erro && erro.code) || '');
  return c === 'tempo-esgotado' || c === 'unavailable' || /unavailable$/.test(c);
}
