/* Green, parte Conferência: src/conferencia/local.js
   Onde fica gravado o que a loja faz no site (marcar etapa, responder dúvida, avisar conferência nova) enquanto o
   Claude não passa isso para o arquivo conferencias.json. Hoje é o localStorage do aparelho, com o prefixo cf_; é
   o único módulo que toca no armazenamento, para trocar por Firebase depois sem mexer nas telas (o formato do
   estado e as regras de mescla ficam em modelo.js e não mudam).

   Dois espaços separados: 'real' (por cima do arquivo de verdade) e 'demo' (por cima da demonstração), para nada
   do que se testa na demonstração virar pendência real.

   Se o navegador recusar o armazenamento (aba privada, site bloqueado), o estado fica na memória da aba e
   `persistente()` devolve false, para a tela avisar. Sem efeito colateral na importação. */

import { estadoLocalVazio, normalizarEstadoLocal } from './modelo.js';

/** Chaves no localStorage, uma por espaço. */
export const CHAVES = { real: 'cf_v1_loja', demo: 'cf_v1_demo' };

/** Evento disparado no document a cada gravação (detail: { modo }). */
export const EVENTO = 'cf:mudou';

const memoria = {};
let semArmazenamento = false;

function chave(modo) {
  return modo === 'demo' ? CHAVES.demo : CHAVES.real;
}

/**
 * O estado local do espaço.
 * @param {'real'|'demo'} modo @returns {object}
 */
export function ler(modo) {
  const k = chave(modo);
  if (memoria[k]) return normalizarEstadoLocal(memoria[k]);
  try {
    const bruto = window.localStorage.getItem(k);
    return bruto ? normalizarEstadoLocal(JSON.parse(bruto)) : estadoLocalVazio();
  } catch (erro) {
    return estadoLocalVazio();
  }
}

/**
 * Grava o estado do espaço e avisa as telas.
 * @param {'real'|'demo'} modo @param {object} estado
 */
export function gravar(modo, estado) {
  const k = chave(modo);
  const limpo = normalizarEstadoLocal(estado);
  try {
    window.localStorage.setItem(k, JSON.stringify(limpo));
    delete memoria[k];
    semArmazenamento = false;
  } catch (erro) {
    memoria[k] = limpo;
    semArmazenamento = true;
  }
  try { document.dispatchEvent(new CustomEvent(EVENTO, { detail: { modo } })); } catch (erro) { /* fora do navegador */ }
}

/** false quando o navegador recusou gravar e o que se faz some ao fechar a aba. @returns {boolean} */
export function persistente() {
  return !semArmazenamento;
}
