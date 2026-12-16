/* Green, parte Pousada: src/pousada/fonte.js
   De onde vêm os números da Pousada. O HMAX continua sendo o sistema; o Claude lê as telas dele no Chrome do Leonardo
   (só leitura) e grava dados-locais/pousada-hmax.json (contrato em contrato.js e docs/partes/POUSADA.md). Este módulo
   busca esse arquivo com fetch sem cache, normaliza, e guarda o resultado na memória da aba. Sem arquivo (404, sem
   servidor local, app nativo), a base é a demonstração do dia, com origem 'demo'. Arquivo quebrado também cai na
   demonstração, mas com o erro anotado, para a tela dizer que o arquivo tem problema em vez de fingir que não existe.

   Também guarda, só neste aparelho (localStorage, prefixo pz_v1_), o endereço do HMAX que o botão "Abrir o HMAX" usa,
   quando a pessoa configurou um. Sem configuração local, vale o enderecoHmax do arquivo.

   Sem efeito colateral na importação: nada é buscado nem lido até carregar() ou estado() serem chamados. */

import * as util from '../util.js';
import * as contrato from './contrato.js';
import { gerarDemonstracao } from './demo.js';

export const PREFIXO = 'pz_v1_';
export const CHAVE_CONFIG = PREFIXO + 'config';

/** Endereço do arquivo, relativo à página do app (index.html na raiz). */
export const URL_PADRAO = './dados-locais/' + contrato.ARQUIVO;

/** Depois de quanto tempo uma tela da Pousada busca o arquivo de novo ao abrir. */
const RELER_MS = 20000;

let url = URL_PADRAO;
let buscar = (endereco) => fetch(endereco, { cache: 'no-store', credentials: 'same-origin' });
/* estado: base (a que as telas usam), motivo ('arquivo' | 'sem-arquivo' | 'erro'), erro (texto), texto (o JSON lido,
   para saber se mudou), lidoEm (quando a aba buscou), versao (sobe a cada mudança de conteúdo). */
let atual = { base: null, motivo: '', erro: '', texto: null, lidoEm: 0, versao: 0 };
let emCurso = null;
let demo = { hoje: '', base: null };

/**
 * Troca o endereço do arquivo e o fetch (página de teste e testes no Node). Limpa o que estava na memória.
 * @param {{url?:string, buscar?:(endereco:string)=>Promise<Response>}} [opcoes]
 */
export function configurar(opcoes = {}) {
  if (opcoes.url) url = opcoes.url;
  if (opcoes.buscar) buscar = opcoes.buscar;
  atual = { base: null, motivo: '', erro: '', texto: null, lidoEm: 0, versao: atual.versao + 1 };
  emCurso = null;
}

/** A demonstração do dia, gerada uma vez por dia. @param {string} hoje @returns {object} */
function baseDemo(hoje) {
  if (demo.hoje !== hoje || !demo.base) {
    demo = { hoje, base: contrato.normalizar(gerarDemonstracao(hoje), { origem: 'demo' }).base };
  }
  return demo.base;
}

/**
 * O que está na memória agora (sem buscar). base é null até a primeira leitura terminar.
 * @returns {{base:object|null, motivo:string, erro:string, lidoEm:number, versao:number}}
 */
export function estado() {
  /* A demonstração desliza com o dia: aba aberta de um dia para o outro ganha a do dia novo. */
  if (atual.base && atual.base.origem === 'demo' && demo.hoje !== util.hojeISO()) {
    atual = Object.assign({}, atual, { base: baseDemo(util.hojeISO()), versao: atual.versao + 1 });
  }
  return { base: atual.base, motivo: atual.motivo, erro: atual.erro, lidoEm: atual.lidoEm, versao: atual.versao };
}

/** Já passou tempo bastante para buscar de novo. @returns {boolean} */
export function precisaReler() {
  return !atual.base || Date.now() - atual.lidoEm > RELER_MS;
}

function definir(base, motivo, erro, texto) {
  const mudou = texto !== atual.texto || motivo !== atual.motivo || erro !== atual.erro || !atual.base;
  atual = { base, motivo, erro, texto, lidoEm: Date.now(), versao: mudou ? atual.versao + 1 : atual.versao };
}

/**
 * Busca o arquivo (uma busca por vez; chamadas durante a busca esperam a mesma).
 * @returns {Promise<{base:object, motivo:string, erro:string, versao:number}>}
 */
export function carregar() {
  if (emCurso) return emCurso;
  emCurso = (async () => {
    const hoje = util.hojeISO();
    let resposta = null;
    try {
      resposta = await buscar(url);
    } catch (e) {
      resposta = null; /* sem servidor local (app nativo, site publicado): demonstração */
    }
    if (!resposta || resposta.status === 404 || !resposta.ok) {
      definir(baseDemo(hoje), 'sem-arquivo', '', null);
    } else {
      let texto = '';
      try {
        texto = await resposta.text();
        const json = JSON.parse(texto);
        const { base, erroFatal } = contrato.normalizar(json);
        if (base) definir(base, 'arquivo', '', texto);
        else definir(baseDemo(hoje), 'erro', erroFatal, texto);
      } catch (e) {
        definir(baseDemo(hoje), 'erro', 'o arquivo não é JSON válido (' + String(e && e.message ? e.message : e) + ')', texto);
      }
    }
    return estado();
  })();
  const p = emCurso;
  p.then(() => { emCurso = null; }, () => { emCurso = null; });
  return p;
}

/* ------------------------------------------------------------------ */
/* Endereço do HMAX (configuração deste aparelho)                       */
/* ------------------------------------------------------------------ */

function lerConfig() {
  try {
    const bruto = typeof localStorage !== 'undefined' ? localStorage.getItem(CHAVE_CONFIG) : null;
    const c = bruto ? JSON.parse(bruto) : null;
    return c && typeof c === 'object' ? c : {};
  } catch (e) {
    return {};
  }
}

/**
 * O endereço do HMAX que o botão abre: o configurado neste aparelho, senão o do arquivo, senão ''.
 * @returns {{url:string, origem:'aparelho'|'arquivo'|''}}
 */
export function enderecoHmax() {
  const local = typeof lerConfig().urlHmax === 'string' ? lerConfig().urlHmax : '';
  if (local) return { url: local, origem: 'aparelho' };
  const doArquivo = atual.base && atual.base.origem === 'hmax' ? atual.base.enderecoHmax : '';
  return doArquivo ? { url: doArquivo, origem: 'arquivo' } : { url: '', origem: '' };
}

/**
 * Grava o endereço neste aparelho ('' apaga e volta a valer o do arquivo).
 * @param {string} endereco @returns {{ok:boolean, erro?:string}}
 */
export function salvarEnderecoHmax(endereco) {
  try {
    const c = lerConfig();
    if (endereco) c.urlHmax = endereco; else delete c.urlHmax;
    localStorage.setItem(CHAVE_CONFIG, JSON.stringify(c));
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: 'Não foi possível guardar neste aparelho: ' + String(e && e.message ? e.message : e) };
  }
}

/**
 * Endereço digitado para o que o navegador abre: sem protocolo ganha https://; só http e https passam.
 * @param {string} entrada @returns {string} '' quando não é um endereço válido
 */
export function normalizarUrl(entrada) {
  let t = String(entrada || '').trim();
  if (!t) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) t = 'https://' + t;
  try {
    const u = new URL(t);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (!u.hostname || (!u.hostname.includes('.') && u.hostname !== 'localhost')) return '';
    return u.href;
  } catch (e) {
    return '';
  }
}
