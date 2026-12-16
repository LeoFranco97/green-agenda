/* Green, módulo partes: src/partes.js
   O app do Grupo Green é um só, com o mesmo login, distribuído em partes (16/12/2026): a Agenda (a de sempre), a
   Pousada (src/pousada/) e a Conferência (src/conferencia/). Este módulo é o registro delas e a regra que a casca
   (src/ui.js) e a guarda de rota (src/app.js) usam:
   - qual parte uma rota é (parteDaRota), pelo ehRotaDaParte de cada parte; o que não é de nenhuma é da Agenda, salvo
     as telas comuns a todas (Conta, Notificações, Cadastros, Auditoria, Sincronização), que não mudam de parte;
   - quais partes a pessoa vê (visiveis), pelo podeVer de cada parte; a Agenda todo mundo com sessão vê;
   - a última rota usada em cada parte, por pessoa, nas preferências do dados.js (seção rotasDasPartes), para trocar
     de parte voltar aonde ela estava;
   - a parte atual, por pessoa (preferência parteAtual), para recarregar numa tela comum manter a parte.
   Não importa ui.js nem as partes: app.js registra as partes aqui, e ui.js lê. Assim não há importação circular. */

import * as dados from './dados.js';

/** A Agenda, descrita como as outras partes. A rota inicial dela vem do app (definirRotaInicialAgenda). */
export const AGENDA = {
  id: 'agenda',
  nome: 'Agenda',
  icone: 'calendario',
  resumo: 'Serviços, equipes e carros do dia',
  descricao: 'Agenda de operação: o dia de hoje, os serviços agendados, os carros e o calendário.'
};

/* Telas da casca que valem para todas as partes: abrir uma delas não troca a parte atual nem vira a "última rota"
   da parte. */
const ROTAS_COMUNS = ['#/conta', '#/notificacoes', '#/sincronizacao', '#/cadastros', '#/auditoria', '#/entrar'];

const SECAO_PREFS = 'rotasDasPartes';
/* A parte em que a pessoa estava, para recarregar numa tela comum (Conta, Notificações) não voltar para a Agenda. */
const CHAVE_PARTE_ATUAL = 'parteAtual';

/** @type {{PARTE:object, podeVer:(u:object)=>boolean, ehRotaDaParte:(r:string)=>boolean}[]} */
const registradas = [];
let rotaInicialAgenda = () => '#/hoje';

/**
 * Registra uma parte (o módulo src/<parte>/index.js inteiro ou um objeto com PARTE, podeVer e ehRotaDaParte).
 * @param {{PARTE:object, podeVer:Function, ehRotaDaParte:Function}} modulo
 */
export function registrar(modulo) {
  if (!modulo || !modulo.PARTE || typeof modulo.podeVer !== 'function' || typeof modulo.ehRotaDaParte !== 'function') return;
  const i = registradas.findIndex((p) => p.PARTE.id === modulo.PARTE.id);
  const reg = { PARTE: modulo.PARTE, podeVer: modulo.podeVer, ehRotaDaParte: modulo.ehRotaDaParte };
  if (i >= 0) registradas[i] = reg; else registradas.push(reg);
}

/** A rota inicial da Agenda para a pessoa (a mesma de depois do login). @param {(usuario:object)=>string} fn */
export function definirRotaInicialAgenda(fn) {
  if (typeof fn === 'function') rotaInicialAgenda = fn;
}

function caminhoDe(rota) {
  return String(rota || '').split('?')[0];
}

/** A rota é uma tela comum a todas as partes. @param {string} rota @returns {boolean} */
export function ehRotaComum(rota) {
  const c = caminhoDe(rota);
  return ROTAS_COMUNS.some((r) => c === r || c.startsWith(r + '/'));
}

/**
 * A parte da rota (hash ou padrão): o id da parte que a reconhece, 'agenda' para o resto, ou null nas telas comuns.
 * @param {string} rota @returns {string|null}
 */
export function parteDaRota(rota) {
  const r = String(rota || '');
  if (!r) return null;
  const achada = registradas.find((p) => p.ehRotaDaParte(r));
  if (achada) return achada.PARTE.id;
  return ehRotaComum(r) ? null : AGENDA.id;
}

/** A descrição da parte (PARTE, ou AGENDA). @param {string} id @returns {object|null} */
export function porId(id) {
  if (id === AGENDA.id) return AGENDA;
  const p = registradas.find((x) => x.PARTE.id === id);
  return p ? p.PARTE : null;
}

/** A pessoa vê a parte. @param {string} id @param {object|null} usuario @returns {boolean} */
export function podeVer(id, usuario) {
  if (!usuario) return false;
  if (id === AGENDA.id) return true;
  const p = registradas.find((x) => x.PARTE.id === id);
  return !!(p && p.podeVer(usuario));
}

/** As partes que a pessoa vê, Agenda primeiro e as outras na ordem de registro. @param {object|null} usuario @returns {object[]} */
export function visiveis(usuario) {
  if (!usuario) return [];
  return [AGENDA].concat(registradas.filter((p) => p.podeVer(usuario)).map((p) => p.PARTE));
}

/** As partes registradas (sem a Agenda), para o cadastro de pessoas. @returns {object[]} */
export function registradasLista() {
  return registradas.map((p) => p.PARTE);
}

function lembradas(usuario) {
  if (!usuario || !usuario.id) return {};
  const p = dados.prefs(usuario.id) || {};
  const s = p[SECAO_PREFS];
  return s && typeof s === 'object' ? s : {};
}

/**
 * Guarda a rota como a última usada na parte dela (telas comuns e login não contam).
 * @param {object|null} usuario @param {string} hash
 */
export function lembrar(usuario, hash) {
  const h = String(hash || '');
  if (!usuario || !usuario.id || !h.startsWith('#/')) return;
  const id = parteDaRota(h);
  if (!id || lembradas(usuario)[id] === h) return;
  dados.salvarPrefs(usuario.id, { [SECAO_PREFS]: { [id]: h } });
}

/**
 * Guarda a parte atual da pessoa (só grava quando muda).
 * @param {object|null} usuario @param {string} id
 */
export function lembrarParteAtual(usuario, id) {
  if (!usuario || !usuario.id || typeof id !== 'string' || !porId(id)) return;
  const p = dados.prefs(usuario.id) || {};
  if (p[CHAVE_PARTE_ATUAL] === id) return;
  dados.salvarPrefs(usuario.id, { [CHAVE_PARTE_ATUAL]: id });
}

/**
 * A parte em que a pessoa estava da última vez, se ela ainda vê essa parte; senão null.
 * @param {object|null} usuario @returns {string|null}
 */
export function parteLembrada(usuario) {
  if (!usuario || !usuario.id) return null;
  const id = (dados.prefs(usuario.id) || {})[CHAVE_PARTE_ATUAL];
  return typeof id === 'string' && podeVer(id, usuario) ? id : null;
}

/**
 * Para onde ir ao trocar para a parte: a última rota usada nela, se ainda for dela, senão a rota inicial da parte.
 * @param {string} id @param {object|null} usuario @returns {string}
 */
export function destino(id, usuario) {
  const guardada = lembradas(usuario)[id];
  if (typeof guardada === 'string' && guardada.startsWith('#/') && parteDaRota(guardada) === id) return guardada;
  return rotaInicial(id, usuario);
}

/** A rota inicial da parte. @param {string} id @param {object|null} usuario @returns {string} */
export function rotaInicial(id, usuario) {
  if (id === AGENDA.id) return rotaInicialAgenda(usuario);
  const p = porId(id);
  return (p && p.rotaInicial) || rotaInicialAgenda(usuario);
}
