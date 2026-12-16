/* Green, parte Conferência: src/conferencia/fonte.js
   De onde vêm as conferências: o arquivo dados-locais/conferencias.json, escrito pelo Claude a pedido do Leonardo
   (a pasta dados-locais é um link para a pasta privada do iCloud e nunca entra no git). Sem o arquivo, a
   demonstração fictícia de demo.js, com a faixa "Demonstração" na tela.

   carregar() lê sempre sem cache (cache: 'no-store'), confere o arquivo com o mesmo validador do script
   scripts/conferencia-validar.mjs e, quando o arquivo é real, limpa da camada local o que ele já absorveu.
   Sem efeito colateral na importação. */

import * as modelo from './modelo.js';
import * as local from './local.js';
import { arquivoDemonstracao } from './demo.js';

/** Caminho do arquivo, relativo à página do app. */
export const CAMINHO = 'dados-locais/conferencias.json';
/** Pasta base dos arquivos (PDF etc.) citados no campo `caminho`. */
export const PASTA = 'dados-locais/';

let ultimo = null;
let emCurso = null;

function hojeIso() {
  return modelo.isoLocal(new Date()).slice(0, 10);
}

function demonstracao(problema) {
  const bruto = arquivoDemonstracao(hojeIso());
  return { modo: 'demo', arquivo: modelo.normalizarArquivo(bruto), problema: problema || null, validacao: null };
}

async function buscar() {
  let resposta;
  try {
    resposta = await fetch(CAMINHO, { cache: 'no-store' });
  } catch (erro) {
    return demonstracao(null);
  }
  if (!resposta.ok) return demonstracao(null);
  let bruto;
  try {
    bruto = JSON.parse(await resposta.text());
  } catch (erro) {
    return demonstracao({ tipo: 'formato', texto: 'O arquivo de conferências existe, mas não abriu (erro de formato JSON). Mostrando a demonstração até o assistente corrigir.' });
  }
  const validacao = modelo.validar(bruto);
  const arquivo = modelo.normalizarArquivo(bruto);
  const problema = validacao.erros.length
    ? { tipo: 'validacao', texto: 'O arquivo de conferências tem ' + validacao.erros.length + (validacao.erros.length === 1 ? ' erro' : ' erros') + '. O que deu para ler está na tela; peça ao assistente para conferir o arquivo.' }
    : null;
  /* O que o arquivo já absorveu sai da camada local (avisos que viraram conferência, marcações já registradas). */
  const antes = local.ler('real');
  const depois = modelo.podar(antes, arquivo);
  if (JSON.stringify(antes) !== JSON.stringify(depois)) local.gravar('real', depois);
  return { modo: 'real', arquivo, problema, validacao };
}

/**
 * Lê as conferências. Com `cache: true`, devolve a última leitura desta aba se houver (para redesenhar a tela depois
 * de uma marcação sem pedir o arquivo de novo).
 * @param {{cache?:boolean}} [opcoes]
 * @returns {Promise<{modo:'real'|'demo', arquivo:{atualizadoEm:string, conferencias:Array}, problema:object|null, validacao:object|null}>}
 */
export async function carregar(opcoes = {}) {
  if (opcoes.cache && ultimo) return ultimo;
  if (!emCurso) {
    emCurso = buscar().then((r) => { ultimo = r; emCurso = null; return r; }, (erro) => { emCurso = null; throw erro; });
  }
  return emCurso;
}

/** A última leitura desta aba, ou null. @returns {object|null} */
export function ultimaLeitura() {
  return ultimo;
}

/**
 * As conferências da tela: o arquivo (ou a demonstração) com a camada local da loja por cima.
 * @param {object} leitura o que carregar() devolveu @returns {Array}
 */
export function conferencias(leitura) {
  return modelo.mesclar(leitura.arquivo, local.ler(leitura.modo));
}

/** O endereço de um arquivo citado na conferência, para abrir em nova aba. @param {string} caminho @returns {string} */
export function enderecoArquivo(caminho) {
  return PASTA + String(caminho || '').split('/').map(encodeURIComponent).join('/');
}
