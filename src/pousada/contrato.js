/* Green, parte Pousada: src/pousada/contrato.js
   O contrato do arquivo pousada-hmax.json, que o Claude grava depois de ler o HMAX no Chrome do Leonardo (só leitura)
   e que a parte Pousada mostra. Formato completo, com exemplo, em docs/partes/POUSADA.md.

   Duas funções puras, sem DOM e sem storage, usadas pelo app e pelo validador (scripts/pousada-validar.mjs):
   - normalizar(json): tolerante. Transforma o arquivo na base que modelo.js entende, descartando só o que não dá para
     usar (reserva sem data válida, por exemplo) e anotando cada descarte em `problemas`. Nunca lança.
   - validar(json, {hoje}): rigorosa. Diz, em português, cada erro (o arquivo está fora do contrato) e cada aviso (está
     no contrato, mas tem algo estranho), e devolve a base normalizada para o resumo.

   Privacidade: o arquivo nunca leva CPF, telefone, email, documento nem endereço de hóspede. Hóspede é nome e inicial do
   sobrenome ("Ana S."). Mesmo que o arquivo venha com o nome inteiro, normalizar() reduz para nome e inicial, e uma
   observação que pareça ter dado pessoal é escondida. O validador trata as duas coisas como erro. */

import * as util from '../util.js';
import * as modelo from './modelo.js';

/** Nome do arquivo dentro de dados-locais/. */
export const ARQUIVO = 'pousada-hmax.json';

/** Horas até o dado ser considerado desatualizado (2 dias). */
export const HORAS_DESATUALIZADO = 48;

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
/* Data e hora ISO com fuso: 2026-12-16T15:20:00-03:00 (segundos e fuso opcionais para a leitura, o validador avisa). */
const DATA_HORA = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/;
const RE_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
/* Oito ou mais algarismos seguidos, admitindo espaço, ponto, hífen e parênteses entre eles: telefone, CPF, RG,
   passaporte. A barra fica de fora de propósito, para "20/12/2026" numa observação não ser confundida. */
const RE_DIGITOS = /(?:\d[\s.()-]{0,2}){8,}/;
const CAMPO_PESSOAL = /cpf|rg\b|^rg|telefone|celular|fone|whats|e-?mail|documento|passaporte|nascimento|endereco|cep\b/;

const CAMPOS_RAIZ = ['fonte', 'extraidoEm', 'extraidoPor', 'periodo', 'quartos', 'reservas', 'faturamento', 'lacunas', 'enderecoHmax'];
const CAMPOS_QUARTO = ['numero', 'tipo', 'capacidade', 'observacao'];
const CAMPOS_RESERVA = ['id', 'quarto', 'hospede', 'checkin', 'checkout', 'adultos', 'criancas', 'valorTotal', 'canal', 'status', 'observacao'];
const CAMPOS_MES = ['mes', 'receita', 'noitesVendidas', 'ocupacao', 'adr', 'revpar', 'reservas'];
const CAMPOS_CANAL = ['mes', 'canal', 'receita', 'reservas'];

const ehObjeto = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const texto = (v) => (v == null ? '' : String(v)).trim();
const ehNumero = (v) => typeof v === 'number' && Number.isFinite(v);
const ehInteiro = (v) => ehNumero(v) && Math.floor(v) === v;

/** Tem cara de dado pessoal (email ou sequência longa de algarismos). @param {string} t @returns {boolean} */
export function pareceDadoPessoal(t) {
  const s = String(t || '');
  return RE_EMAIL.test(s) || RE_DIGITOS.test(s);
}

/**
 * Nome do hóspede reduzido a nome e inicial do sobrenome: "Ana Souza Lima" vira "Ana L.", "Ana S." fica, "Ana" fica.
 * Texto com algarismo ou arroba vira vazio (não é nome).
 * @param {string} nome @returns {string}
 */
export function nomeCurto(nome) {
  const t = texto(nome).replace(/\s+/g, ' ');
  if (!t || /[\d@]/.test(t)) return '';
  const partes = t.split(' ');
  if (partes.length === 1) return partes[0];
  const ultimo = partes[partes.length - 1].replace(/\.$/, '');
  return partes[0] + ' ' + ultimo.charAt(0).toUpperCase() + '.';
}

/** Já está no formato de nome e inicial (ou só o nome). @param {string} nome @returns {boolean} */
function nomeJaCurto(nome) {
  return texto(nome) === nomeCurto(nome);
}

/**
 * Instante de extraidoEm em ms, ou 0 quando não dá para ler.
 * @param {string} v @returns {number}
 */
export function instanteDe(v) {
  const t = texto(v);
  const m = DATA_HORA.exec(t);
  if (!m || !util.dataValida(m[1]) || Number(m[2]) > 23 || Number(m[3]) > 59) return 0;
  /* Forma canônica que o Safari também lê: segundos sempre, fuso com dois pontos; sem fuso, vale a hora local. */
  let fuso = m[6] || '';
  if (fuso && fuso !== 'Z' && fuso.indexOf(':') < 0) fuso = fuso.slice(0, 3) + ':' + fuso.slice(3);
  const ms = Date.parse(m[1] + 'T' + m[2] + ':' + m[3] + (m[4] ? m[4].slice(0, 3) : ':00') + fuso);
  return Number.isFinite(ms) ? ms : 0;
}

/** Número de um campo (aceita número e texto numérico com ponto decimal). @returns {number|null} */
function numeroOuNulo(v) {
  if (ehNumero(v)) return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return null;
}

/* ------------------------------------------------------------------ */
/* Normalizar (tolerante, para o app)                                  */
/* ------------------------------------------------------------------ */

/**
 * O arquivo do HMAX como base do modelo.
 * @param {*} json o conteúdo do arquivo, já com JSON.parse
 * @param {{origem?:'hmax'|'demo'}} [opcoes]
 * @returns {{base:object|null, erroFatal:string}} erroFatal quando o arquivo não serve de jeito nenhum
 */
export function normalizar(json, opcoes = {}) {
  if (!ehObjeto(json)) return { base: null, erroFatal: 'o arquivo não é um objeto JSON' };
  if (!Array.isArray(json.reservas)) return { base: null, erroFatal: 'o arquivo não tem a lista "reservas"' };
  const problemas = [];

  /* Quartos */
  const quartos = [];
  const vistos = new Set();
  (Array.isArray(json.quartos) ? json.quartos : []).forEach((q, i) => {
    const numero = ehObjeto(q) ? texto(q.numero) : '';
    if (!numero) { problemas.push('Quarto ' + (i + 1) + ' da lista sem número, ignorado.'); return; }
    if (vistos.has(numero)) { problemas.push('Quarto ' + numero + ' repetido na lista, considerado uma vez.'); return; }
    vistos.add(numero);
    const cap = numeroOuNulo(q.capacidade);
    quartos.push({ numero, tipo: texto(q.tipo), capacidade: cap != null && cap > 0 ? Math.round(cap) : null, obs: pareceDadoPessoal(q.observacao) ? '' : texto(q.observacao) });
  });

  /* Reservas */
  const reservas = [];
  const ids = new Set();
  json.reservas.forEach((r, i) => {
    const onde = 'Reserva ' + (ehObjeto(r) && texto(r.id) ? texto(r.id) : 'número ' + (i + 1));
    if (!ehObjeto(r)) { problemas.push(onde + ' não é um objeto, ignorada.'); return; }
    const checkin = texto(r.checkin), checkout = texto(r.checkout);
    if (!util.dataValida(checkin) || !util.dataValida(checkout)) { problemas.push(onde + ' sem data de entrada ou de saída válida, ignorada.'); return; }
    if (checkout <= checkin) { problemas.push(onde + ' com saída antes ou no dia da entrada, ignorada.'); return; }
    let status = modelo.statusDoTexto(r.status);
    if (!status) { problemas.push(onde + ' com status "' + texto(r.status) + '" que a Pousada não conhece, tratada como confirmada.'); status = 'confirmada'; }
    let id = texto(r.id) || 'linha-' + (i + 1);
    if (ids.has(id)) { problemas.push(onde + ' com id repetido; as duas aparecem.'); id = id + '~' + (i + 1); }
    ids.add(id);
    const quarto = texto(r.quarto);
    if (quarto && quartos.length && !vistos.has(quarto)) problemas.push(onde + ' no quarto ' + quarto + ', que não está na lista de quartos.');
    const valor = numeroOuNulo(r.valorTotal);
    const canalTexto = texto(r.canal);
    const obsBruta = texto(r.observacao);
    const adultos = numeroOuNulo(r.adultos), criancas = numeroOuNulo(r.criancas);
    reservas.push({
      id,
      quarto,
      hospede: nomeCurto(r.hospede),
      checkin,
      checkout,
      valor: valor != null && valor >= 0 ? valor : null,
      canal: status === 'bloqueio' ? 'outros' : modelo.canalDoTexto(canalTexto),
      canalTexto,
      status,
      adultos: adultos != null && adultos >= 0 ? Math.round(adultos) : null,
      criancas: criancas != null && criancas >= 0 ? Math.round(criancas) : null,
      obs: pareceDadoPessoal(obsBruta) ? '' : obsBruta,
      obsEscondida: !!obsBruta && pareceDadoPessoal(obsBruta)
    });
  });

  /* Período: o lido do HMAX, com "ate" inclusivo no arquivo e exclusivo na base. */
  let cobertura = null;
  const p = ehObjeto(json.periodo) ? json.periodo : null;
  if (p && util.dataValida(texto(p.de)) && util.dataValida(texto(p.ate)) && texto(p.ate) >= texto(p.de)) {
    cobertura = { de: texto(p.de), ate: util.addDias(texto(p.ate), 1) };
  } else {
    let de = '', ate = '';
    reservas.forEach((r) => {
      if (!de || r.checkin < de) de = r.checkin;
      if (!ate || r.checkout > ate) ate = r.checkout;
    });
    cobertura = de ? { de, ate } : { de: '', ate: '' };
    if (reservas.length) problemas.push('O arquivo não diz o período lido; a Pousada usou da primeira entrada à última saída.');
  }

  /* Faturamento do HMAX */
  const porMes = {};
  const porCanal = {};
  const fat = ehObjeto(json.faturamento) ? json.faturamento : {};
  (Array.isArray(fat.porMes) ? fat.porMes : []).forEach((m) => {
    if (!ehObjeto(m) || !MES.test(texto(m.mes))) return;
    let ocup = numeroOuNulo(m.ocupacao);
    if (ocup != null && ocup > 1 && ocup <= 100) ocup = ocup / 100;
    porMes[texto(m.mes)] = {
      receita: numeroOuNulo(m.receita),
      noites: numeroOuNulo(m.noitesVendidas),
      ocupacao: ocup,
      adr: numeroOuNulo(m.adr),
      revpar: numeroOuNulo(m.revpar),
      reservas: numeroOuNulo(m.reservas)
    };
  });
  (Array.isArray(fat.porCanal) ? fat.porCanal : []).forEach((c) => {
    if (!ehObjeto(c) || !MES.test(texto(c.mes))) return;
    const mes = texto(c.mes);
    const chave = modelo.canalDoTexto(c.canal);
    const alvo = porCanal[mes] || (porCanal[mes] = {});
    const x = alvo[chave] || (alvo[chave] = { receita: 0, reservas: 0 });
    x.receita += numeroOuNulo(c.receita) || 0;
    x.reservas += numeroOuNulo(c.reservas) || 0;
  });

  const enderecoHmax = texto(json.enderecoHmax);
  const base = {
    origem: opcoes.origem === 'demo' ? 'demo' : 'hmax',
    fonte: texto(json.fonte),
    extraidoEm: instanteDe(json.extraidoEm),
    extraidoEmTexto: texto(json.extraidoEm),
    extraidoPor: texto(json.extraidoPor),
    totalQuartos: quartos.length || modelo.TOTAL_QUARTOS_PADRAO,
    quartosListados: quartos.length > 0,
    quartos,
    reservas,
    cobertura,
    faturamento: { porMes, porCanal },
    lacunas: (Array.isArray(json.lacunas) ? json.lacunas : []).map(texto).filter(Boolean),
    enderecoHmax: /^https?:\/\//i.test(enderecoHmax) ? enderecoHmax : '',
    problemas
  };
  return { base, erroFatal: '' };
}

/* ------------------------------------------------------------------ */
/* Validar (rigoroso, para o Claude conferir antes de gravar)           */
/* ------------------------------------------------------------------ */

function camposDesconhecidos(obj, conhecidos, onde, erros, avisos) {
  Object.keys(obj).forEach((k) => {
    if (conhecidos.includes(k)) return;
    if (CAMPO_PESSOAL.test(util.normalizar(k))) erros.push(onde + ': o campo "' + k + '" parece dado pessoal e não pode estar no arquivo.');
    else avisos.push(onde + ': o campo "' + k + '" não faz parte do contrato e será ignorado.');
  });
}

function conferirNumero(v, onde, campo, erros, opcoes = {}) {
  if (v === undefined || v === null) return false;
  if (!ehNumero(v)) { erros.push(onde + ': "' + campo + '" tem que ser número (sem aspas, com ponto decimal), veio ' + JSON.stringify(v) + '.'); return false; }
  if (v < 0) { erros.push(onde + ': "' + campo + '" não pode ser negativo (' + v + ').'); return false; }
  if (opcoes.inteiro && !ehInteiro(v)) { erros.push(onde + ': "' + campo + '" tem que ser número inteiro (' + v + ').'); return false; }
  return true;
}

/**
 * Confere o arquivo contra o contrato.
 * @param {*} json @param {{hoje?:string, agora?:number}} [opcoes]
 * @returns {{erros:string[], avisos:string[], base:object|null}}
 */
export function validar(json, opcoes = {}) {
  const erros = [], avisos = [];
  const agora = opcoes.agora || Date.now();
  if (!ehObjeto(json)) return { erros: ['O arquivo tem que ser um objeto JSON ({ ... }).'], avisos, base: null };

  camposDesconhecidos(json, CAMPOS_RAIZ, 'Raiz do arquivo', erros, avisos);
  if (json.fonte !== 'HMAX') avisos.push('"fonte" deveria ser "HMAX", veio ' + JSON.stringify(json.fonte) + '.');

  /* Quando foi lido */
  const lidoEm = instanteDe(json.extraidoEm);
  if (!json.extraidoEm) erros.push('Falta "extraidoEm", a data e hora da leitura no HMAX (ex.: "2026-12-16T15:20:00-03:00").');
  else if (!lidoEm) erros.push('"extraidoEm" não é data e hora ISO válida: ' + JSON.stringify(json.extraidoEm) + '. Use "2026-12-16T15:20:00-03:00".');
  else {
    const m = DATA_HORA.exec(texto(json.extraidoEm));
    if (!m[6]) avisos.push('"extraidoEm" sem fuso; acrescente -03:00 no fim para não haver dúvida.');
    if (lidoEm > agora + 3600000) erros.push('"extraidoEm" está no futuro (' + json.extraidoEm + ').');
  }
  if (!texto(json.extraidoPor)) avisos.push('Falta "extraidoPor" (ex.: "Claude, leitura no Chrome").');
  const diaLeitura = lidoEm ? util.isoDe(new Date(lidoEm)) : (opcoes.hoje || util.hojeISO());

  /* Período */
  const p = json.periodo;
  let periodoOk = false;
  if (!ehObjeto(p)) erros.push('Falta "periodo" com "de" e "ate" (as datas que a leitura cobriu).');
  else {
    if (!util.dataValida(texto(p.de))) erros.push('"periodo.de" não é data válida (AAAA-MM-DD): ' + JSON.stringify(p.de) + '.');
    if (!util.dataValida(texto(p.ate))) erros.push('"periodo.ate" não é data válida (AAAA-MM-DD): ' + JSON.stringify(p.ate) + '.');
    if (util.dataValida(texto(p.de)) && util.dataValida(texto(p.ate))) {
      if (p.ate < p.de) erros.push('"periodo.ate" (' + p.ate + ') vem antes de "periodo.de" (' + p.de + ').');
      else periodoOk = true;
    }
  }

  /* Quartos */
  const numeros = new Set();
  if (json.quartos === undefined) avisos.push('Sem a lista "quartos": a Pousada vai supor ' + modelo.TOTAL_QUARTOS_PADRAO + ' quartos e montar o mapa pelos quartos das reservas.');
  else if (!Array.isArray(json.quartos)) erros.push('"quartos" tem que ser uma lista.');
  else {
    if (!json.quartos.length) avisos.push('A lista "quartos" está vazia.');
    json.quartos.forEach((q, i) => {
      const onde = 'Quarto ' + (ehObjeto(q) && texto(q.numero) ? texto(q.numero) : 'na posição ' + (i + 1));
      if (!ehObjeto(q)) { erros.push(onde + ': tem que ser um objeto.'); return; }
      camposDesconhecidos(q, CAMPOS_QUARTO, onde, erros, avisos);
      if (typeof q.numero !== 'string' || !q.numero.trim()) erros.push(onde + ': "numero" tem que ser texto, ex.: "101".');
      else if (numeros.has(q.numero.trim())) erros.push(onde + ': número repetido na lista.');
      else numeros.add(q.numero.trim());
      if (!texto(q.tipo)) avisos.push(onde + ': sem "tipo" (ex.: "Standard").');
      if (q.capacidade === undefined) avisos.push(onde + ': sem "capacidade".');
      else conferirNumero(q.capacidade, onde, 'capacidade', erros, { inteiro: true });
      if (pareceDadoPessoal(q.observacao)) erros.push(onde + ': a observação parece ter telefone, documento ou email.');
    });
  }

  /* Reservas */
  if (!Array.isArray(json.reservas)) erros.push('Falta a lista "reservas" (pode ser vazia: []).');
  const ids = new Set();
  (Array.isArray(json.reservas) ? json.reservas : []).forEach((r, i) => {
    const onde = 'Reserva ' + (ehObjeto(r) && texto(r.id) ? texto(r.id) : 'na posição ' + (i + 1));
    if (!ehObjeto(r)) { erros.push(onde + ': tem que ser um objeto.'); return; }
    camposDesconhecidos(r, CAMPOS_RESERVA, onde, erros, avisos);
    if (!texto(r.id)) erros.push(onde + ': sem "id" (use o número da reserva no HMAX, ex.: "hmax-123").');
    else if (ids.has(texto(r.id))) erros.push(onde + ': "id" repetido.');
    else ids.add(texto(r.id));

    const status = texto(r.status);
    if (!modelo.LISTA_STATUS.includes(status)) erros.push(onde + ': "status" tem que ser um de ' + modelo.LISTA_STATUS.join(', ') + '; veio ' + JSON.stringify(r.status) + '.');
    const bloqueio = status === 'bloqueio';

    if (!texto(r.quarto)) { if (!bloqueio && status !== 'cancelada' && status !== 'no-show') avisos.push(onde + ': sem "quarto"; aparece na linha "Sem quarto" do mapa.'); }
    else if (typeof r.quarto !== 'string') erros.push(onde + ': "quarto" tem que ser texto, ex.: "101".');
    else if (numeros.size && !numeros.has(r.quarto.trim())) erros.push(onde + ': o quarto "' + r.quarto + '" não está na lista de quartos.');

    const ci = texto(r.checkin), co = texto(r.checkout);
    const ciOk = util.dataValida(ci), coOk = util.dataValida(co);
    if (!ciOk) erros.push(onde + ': "checkin" não é data válida (AAAA-MM-DD): ' + JSON.stringify(r.checkin) + '.');
    if (!coOk) erros.push(onde + ': "checkout" não é data válida (AAAA-MM-DD): ' + JSON.stringify(r.checkout) + '.');
    if (ciOk && coOk && co <= ci) erros.push(onde + ': "checkout" (' + co + ') tem que ser depois do "checkin" (' + ci + ').');
    if (ciOk && coOk && co > ci && periodoOk && (co <= p.de || ci > p.ate)) avisos.push(onde + ': fica inteira fora do período lido (' + p.de + ' a ' + p.ate + ').');

    if (!bloqueio) {
      const h = texto(r.hospede);
      if (!h) avisos.push(onde + ': sem "hospede".');
      else if (/[\d@]/.test(h)) erros.push(onde + ': "hospede" tem algarismo ou arroba; só nome e inicial do sobrenome (ex.: "Ana S.").');
      else if (!nomeJaCurto(h)) erros.push(onde + ': "hospede" com sobrenome inteiro ("' + h + '"); grave só nome e inicial: "' + nomeCurto(h) + '".');
    } else if (texto(r.hospede) && pareceDadoPessoal(r.hospede)) erros.push(onde + ': "hospede" parece ter dado pessoal.');

    ['adultos', 'criancas'].forEach((c) => {
      if (r[c] === undefined || r[c] === null) { if (!bloqueio) avisos.push(onde + ': sem "' + c + '".'); }
      else conferirNumero(r[c], onde, c, erros, { inteiro: true });
    });
    if (r.valorTotal === undefined || r.valorTotal === null) { if (!bloqueio && status !== 'cancelada' && status !== 'no-show') avisos.push(onde + ': sem "valorTotal"; a receita estimada conta zero para ela.'); }
    else conferirNumero(r.valorTotal, onde, 'valorTotal', erros);

    if (!bloqueio) {
      if (!texto(r.canal)) avisos.push(onde + ': sem "canal"; cai em Outros.');
      else if (modelo.canalDoTexto(r.canal) === 'outros' && !/outro/i.test(r.canal)) avisos.push(onde + ': o canal "' + r.canal + '" não é reconhecido e cai em Outros.');
    }
    if (pareceDadoPessoal(r.observacao)) erros.push(onde + ': a "observacao" parece ter telefone, documento ou email; tire o dado pessoal.');

    /* Coerência do status com o dia da leitura */
    if (ciOk && coOk && co > ci) {
      if (status === 'hospedado' && co < diaLeitura) avisos.push(onde + ': está como hospedado, mas a saída (' + co + ') foi antes da leitura; deveria ser checkout?');
      if (status === 'hospedado' && ci > diaLeitura) avisos.push(onde + ': está como hospedado, mas a entrada (' + ci + ') é depois da leitura.');
      if (status === 'checkout' && ci > diaLeitura) avisos.push(onde + ': está como checkout, mas a entrada (' + ci + ') é depois da leitura.');
      if (status === 'confirmada' && co < diaLeitura) avisos.push(onde + ': ainda confirmada com saída (' + co + ') antes da leitura; deveria ser checkout ou no-show?');
    }
  });

  /* Faturamento */
  const totalQuartos = numeros.size || modelo.TOTAL_QUARTOS_PADRAO;
  const receitaMes = {};
  if (json.faturamento === undefined) avisos.push('Sem "faturamento": a tela calcula pelas reservas e mostra como estimativa.');
  else if (!ehObjeto(json.faturamento)) erros.push('"faturamento" tem que ser um objeto com "porMes" e "porCanal".');
  else {
    const fat = json.faturamento;
    camposDesconhecidos(fat, ['porMes', 'porCanal'], 'faturamento', erros, avisos);
    if (fat.porMes !== undefined && !Array.isArray(fat.porMes)) erros.push('"faturamento.porMes" tem que ser uma lista.');
    const mesesVistos = new Set();
    (Array.isArray(fat.porMes) ? fat.porMes : []).forEach((m, i) => {
      const onde = 'faturamento.porMes ' + (ehObjeto(m) && texto(m.mes) ? texto(m.mes) : 'na posição ' + (i + 1));
      if (!ehObjeto(m)) { erros.push(onde + ': tem que ser um objeto.'); return; }
      camposDesconhecidos(m, CAMPOS_MES, onde, erros, avisos);
      if (!MES.test(texto(m.mes))) { erros.push(onde + ': "mes" tem que ser AAAA-MM, veio ' + JSON.stringify(m.mes) + '.'); return; }
      if (mesesVistos.has(m.mes)) erros.push(onde + ': mês repetido.');
      mesesVistos.add(m.mes);
      const okR = conferirNumero(m.receita, onde, 'receita', erros);
      const okN = conferirNumero(m.noitesVendidas, onde, 'noitesVendidas', erros, { inteiro: true });
      conferirNumero(m.reservas, onde, 'reservas', erros, { inteiro: true });
      const okA = conferirNumero(m.adr, onde, 'adr', erros);
      const okV = conferirNumero(m.revpar, onde, 'revpar', erros);
      if (conferirNumero(m.ocupacao, onde, 'ocupacao', erros) && m.ocupacao > 1) erros.push(onde + ': "ocupacao" é fração de 0 a 1 (0.73 para 73%), veio ' + m.ocupacao + '.');
      if (okR) receitaMes[m.mes] = m.receita;
      const dias = util.diasNoMes(m.mes + '-01');
      if (okR && okN && okA && m.noitesVendidas > 0 && Math.abs(m.receita / m.noitesVendidas - m.adr) > Math.max(1, m.adr * 0.05)) avisos.push(onde + ': ADR (' + m.adr + ') não bate com receita / noites (' + (m.receita / m.noitesVendidas).toFixed(2) + ').');
      if (okR && okV && Math.abs(m.receita / (dias * totalQuartos) - m.revpar) > Math.max(1, m.revpar * 0.05)) avisos.push(onde + ': RevPAR (' + m.revpar + ') não bate com receita / (' + totalQuartos + ' quartos x ' + dias + ' dias) = ' + (m.receita / (dias * totalQuartos)).toFixed(2) + '. Pode ser o critério do HMAX; confira.');
    });
    if (fat.porCanal !== undefined && !Array.isArray(fat.porCanal)) erros.push('"faturamento.porCanal" tem que ser uma lista.');
    const somaCanal = {};
    (Array.isArray(fat.porCanal) ? fat.porCanal : []).forEach((c, i) => {
      const onde = 'faturamento.porCanal ' + (ehObjeto(c) ? texto(c.mes) + ' ' + texto(c.canal) : 'na posição ' + (i + 1)).trim();
      if (!ehObjeto(c)) { erros.push(onde + ': tem que ser um objeto.'); return; }
      camposDesconhecidos(c, CAMPOS_CANAL, onde, erros, avisos);
      if (!MES.test(texto(c.mes))) { erros.push(onde + ': "mes" tem que ser AAAA-MM.'); return; }
      if (!texto(c.canal)) erros.push(onde + ': sem "canal".');
      else if (modelo.canalDoTexto(c.canal) === 'outros' && !/outro/i.test(c.canal)) avisos.push(onde + ': o canal "' + c.canal + '" não é reconhecido e cai em Outros.');
      if (conferirNumero(c.receita, onde, 'receita', erros)) somaCanal[c.mes] = (somaCanal[c.mes] || 0) + c.receita;
      conferirNumero(c.reservas, onde, 'reservas', erros, { inteiro: true });
    });
    Object.keys(somaCanal).forEach((mes) => {
      const r = receitaMes[mes];
      if (r != null && Math.abs(somaCanal[mes] - r) > Math.max(1, r * 0.02)) avisos.push('faturamento ' + mes + ': a soma por canal (' + somaCanal[mes].toFixed(2) + ') não bate com a receita do mês (' + r.toFixed(2) + ').');
    });
  }

  if (json.lacunas !== undefined && (!Array.isArray(json.lacunas) || json.lacunas.some((l) => typeof l !== 'string'))) erros.push('"lacunas" tem que ser uma lista de textos.');
  if (json.enderecoHmax !== undefined && !/^https?:\/\//i.test(texto(json.enderecoHmax))) erros.push('"enderecoHmax" tem que começar com https:// (ou ficar fora do arquivo).');

  const { base } = normalizar(json);
  if (base) {
    modelo.sobreposicoes(base).forEach((s) => {
      avisos.push('Quarto ' + s.quarto + ': ' + s.a.id + ' (' + s.a.checkin + ' a ' + s.a.checkout + ') e ' + s.b.id + ' (' + s.b.checkin + ' a ' + s.b.checkout + ') se sobrepõem.');
    });
  }
  return { erros, avisos, base };
}
