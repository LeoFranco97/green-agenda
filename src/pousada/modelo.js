/* Green, parte Pousada: src/pousada/modelo.js
   Constantes e contas puras da Pousada Green Beach: canais, status, estado de uma reserva no dia, ocupação, chegadas e
   saídas, receita por noite, ADR, RevPAR, resumo por período e por mês (do HMAX quando o arquivo traz, estimado pelas
   reservas quando não traz). Sem DOM, sem storage, sem estado: recebe a base e devolve números. Roda igual no navegador
   e no Node (o validador scripts/pousada-validar.mjs usa este arquivo).

   A base (o que contrato.normalizar devolve) tem esta forma:
     { origem: 'hmax'|'demo', totalQuartos, quartos: [{numero, tipo, capacidade, obs}], reservas: [Reserva],
       cobertura: {de, ate} (ISO, ate EXCLUSIVO: o dia seguinte à última noite lida), extraidoEm (ms ou 0),
       faturamento: { porMes: {'AAAA-MM': {...}}, porCanal: {'AAAA-MM': {canal: {...}}} }, lacunas, problemas }
   Reserva normalizada:
     { id, quarto, hospede, checkin, checkout (ISO, checkout é o dia da saída, sem noite), valor (total da estadia em
       reais, ou null), canal (chave de CANAIS), canalTexto (o texto do HMAX), status (um de STATUS), adultos, criancas,
       obs }

   Regras de conta (as do mercado hoteleiro, ditas aqui para não haver dúvida):
   - a noite de um dia D é ocupada pela reserva com checkin <= D < checkout;
   - só reserva VENDIDA ocupa e fatura: confirmada, hospedado e checkout. Cancelada e no-show não ocupam nem faturam
     (são contadas à parte). Bloqueio (manutenção) tira o quarto da venda naquela noite, sem receita;
   - a receita entra na noite em que o hóspede dorme: valor da reserva dividido pelas noites, uma parcela por noite;
   - ocupação = noites vendidas / (quartos x dias); ADR (diária média) = receita / noites vendidas;
     RevPAR = receita / (quartos x dias). O quarto bloqueado continua no denominador (critério simples e fixo; o HMAX,
     quando manda o número dele, manda com o critério dele, e a tela usa o do HMAX). */

import * as util from '../util.js';

/** Quartos da Pousada Green Beach quando o arquivo não lista os quartos. */
export const TOTAL_QUARTOS_PADRAO = 18;

/** Canais de venda, na ordem da legenda. `cls` é o sufixo da classe de cor em css/pousada.css (pz-canal-*). */
export const CANAIS = {
  direto: { rotulo: 'Direto', cls: 'direto' },
  booking: { rotulo: 'Booking', cls: 'booking' },
  expedia: { rotulo: 'Expedia', cls: 'expedia' },
  airbnb: { rotulo: 'Airbnb', cls: 'airbnb' },
  decolar: { rotulo: 'Decolar', cls: 'decolar' },
  outros: { rotulo: 'Outros', cls: 'outros' }
};
export const ORDEM_CANAIS = ['direto', 'booking', 'expedia', 'airbnb', 'decolar', 'outros'];

/** Os status que o arquivo do HMAX pode ter, com o texto da tela. */
export const STATUS = {
  confirmada: { rotulo: 'Confirmada' },
  hospedado: { rotulo: 'Hospedado' },
  checkout: { rotulo: 'Check-out feito' },
  cancelada: { rotulo: 'Cancelada' },
  'no-show': { rotulo: 'Não veio' },
  bloqueio: { rotulo: 'Bloqueio' }
};
export const LISTA_STATUS = Object.keys(STATUS);
const VENDIDOS = ['confirmada', 'hospedado', 'checkout'];

/** O estado de uma reserva visto de um dia (o que o mapa e a ficha mostram). */
export const ESTADOS = {
  a_chegar: { rotulo: 'A chegar' },
  chega_hoje: { rotulo: 'Chega hoje' },
  hospedado: { rotulo: 'Hospedado' },
  sai_hoje: { rotulo: 'Sai hoje' },
  saiu: { rotulo: 'Saiu' },
  cancelada: { rotulo: 'Cancelada' },
  no_show: { rotulo: 'Não veio' },
  bloqueio: { rotulo: 'Bloqueio' }
};

/** Palavras que identificam o canal no texto do HMAX ou da Bukly. A ordem importa: a primeira que casar vence. */
const PALAVRAS_CANAL = [
  ['booking', ['booking']],
  ['expedia', ['expedia', 'hotels.com', 'hotelscom', 'vrbo']],
  ['airbnb', ['airbnb']],
  ['decolar', ['decolar', 'despegar']],
  ['direto', ['direto', 'direta', 'balcao', 'recepcao', 'telefone', 'whatsapp', 'site', 'motor', 'walk', 'email', 'e-mail', 'proprio', 'propria', 'particular']]
];

/**
 * Canal a partir do texto livre. Vazio ou desconhecido cai em 'outros'.
 * @param {string} texto @returns {string} chave de CANAIS
 */
export function canalDoTexto(texto) {
  const t = util.normalizar(texto).replace(/\s+/g, ' ').trim();
  if (!t) return 'outros';
  for (const [canal, palavras] of PALAVRAS_CANAL) {
    if (palavras.some((p) => t.includes(p))) return canal;
  }
  return 'outros';
}

/**
 * Status a partir do texto. Os seis do contrato passam como estão; sinônimos comuns do HMAX são aceitos.
 * @param {string} texto @returns {string|null} um de LISTA_STATUS, ou null quando não reconhece
 */
export function statusDoTexto(texto) {
  const bruto = util.normalizar(texto).trim();
  if (LISTA_STATUS.includes(bruto)) return bruto;
  const t = bruto.replace(/[\s_-]+/g, '');
  if (!t) return null;
  if (t.includes('noshow') || t.includes('naocompareceu')) return 'no-show';
  if (t.includes('cancel') || t.includes('desist')) return 'cancelada';
  if (t.includes('bloque') || t.includes('manutenc') || t.includes('interdit')) return 'bloqueio';
  if (t.includes('checkout') || t.includes('encerr') || t.includes('finaliz') || t.includes('saiu')) return 'checkout';
  if (t.includes('checkin') || t.includes('hosped') || t.includes('inhouse') || t.includes('nacasa')) return 'hospedado';
  if (t.includes('confirm') || t.includes('reservad') || t.includes('garantid')) return 'confirmada';
  return null;
}

/** Dias entre duas ISO (b menos a), imune a horário de verão. @param {string} a @param {string} b @returns {number} */
export function diasEntre(a, b) {
  const [a1, m1, d1] = String(a).split('-').map(Number);
  const [a2, m2, d2] = String(b).split('-').map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86400000);
}

/** Noites de uma reserva (no mínimo 0). @param {object} r @returns {number} */
export function noites(r) {
  return r && r.checkin && r.checkout ? Math.max(0, diasEntre(r.checkin, r.checkout)) : 0;
}

/** Reserva vendida (ocupa e fatura). @param {object} r @returns {boolean} */
export function ativa(r) {
  return !!r && VENDIDOS.includes(r.status) && noites(r) > 0;
}

/** Bloqueio de manutenção com pelo menos uma noite. @param {object} r @returns {boolean} */
export function ehBloqueio(r) {
  return !!r && r.status === 'bloqueio' && noites(r) > 0;
}

/** Aparece no mapa: vendida ou bloqueio. @param {object} r @returns {boolean} */
export function noMapa(r) {
  return ativa(r) || ehBloqueio(r);
}

/** A reserva vendida ocupa a noite do dia iso. @param {object} r @param {string} iso @returns {boolean} */
export function ocupaNoite(r, iso) {
  return ativa(r) && r.checkin <= iso && iso < r.checkout;
}

/** A parcela da receita de uma noite. @param {object} r @returns {number} */
export function valorPorNoite(r) {
  const n = noites(r);
  return n ? (Number(r.valor) || 0) / n : 0;
}

/**
 * O estado da reserva visto do dia `hoje`.
 * @param {object} r @param {string} hoje ISO @returns {string} chave de ESTADOS
 */
export function estadoDe(r, hoje) {
  if (!r || r.status === 'cancelada') return 'cancelada';
  if (r.status === 'no-show') return 'no_show';
  if (r.status === 'bloqueio') return 'bloqueio';
  if (r.checkout < hoje) return 'saiu';
  if (r.checkout === hoje) return r.status === 'checkout' ? 'saiu' : 'sai_hoje';
  if (r.checkin > hoje) return 'a_chegar';
  if (r.checkin === hoje) return r.status === 'hospedado' ? 'hospedado' : 'chega_hoje';
  return 'hospedado';
}

/** Pessoas na reserva (adultos mais crianças; sem dado, 1). @param {object} r @returns {number} */
export function pessoas(r) {
  const n = (Number(r.adultos) || 0) + (Number(r.criancas) || 0);
  return n > 0 ? n : 1;
}

/** Compara números de quarto: numéricos em ordem numérica, depois texto, e "sem quarto" por último. */
export function compararQuartos(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (!x || !y) return x ? -1 : y ? 1 : 0;
  const nx = Number(x), ny = Number(y);
  const numx = x.trim() !== '' && Number.isFinite(nx), numy = y.trim() !== '' && Number.isFinite(ny);
  if (numx && numy) return nx - ny;
  if (numx !== numy) return numx ? -1 : 1;
  return x.localeCompare(y, 'pt-BR', { numeric: true });
}

/* ------------------------------------------------------------------ */
/* O dia                                                               */
/* ------------------------------------------------------------------ */

const totalDe = (base) => Math.max(1, Number(base && base.totalQuartos) || TOTAL_QUARTOS_PADRAO);
const reservasDe = (base) => (base && Array.isArray(base.reservas) ? base.reservas : []);

/**
 * Ocupação da noite do dia.
 * @param {object} base @param {string} iso
 * @returns {{ocupados:number, bloqueados:number, livres:number, total:number, pct:number, pessoas:number, reservas:object[]}}
 */
export function ocupacaoDoDia(base, iso) {
  const lista = reservasDe(base).filter((r) => ocupaNoite(r, iso));
  /* Duas reservas no mesmo quarto (sobreposição no arquivo) contam um quarto só; reserva sem quarto conta um. */
  const quartos = new Set();
  let semQuarto = 0;
  lista.forEach((r) => { if (r.quarto) quartos.add(r.quarto); else semQuarto++; });
  const bloq = new Set();
  reservasDe(base).forEach((r) => {
    if (ehBloqueio(r) && r.checkin <= iso && iso < r.checkout && !quartos.has(r.quarto)) bloq.add(r.quarto || '?');
  });
  const total = totalDe(base);
  const ocupados = quartos.size + semQuarto;
  return {
    ocupados,
    bloqueados: bloq.size,
    livres: Math.max(0, total - ocupados - bloq.size),
    total,
    pct: Math.round((Math.min(ocupados, total) / total) * 100),
    pessoas: lista.reduce((s, r) => s + pessoas(r), 0),
    reservas: lista.sort((a, b) => compararQuartos(a.quarto, b.quarto))
  };
}

/** Chegadas do dia (vendidas com checkin no dia), por quarto. @param {object} base @param {string} iso @returns {object[]} */
export function chegadasDe(base, iso) {
  return reservasDe(base).filter((r) => ativa(r) && r.checkin === iso).sort((a, b) => compararQuartos(a.quarto, b.quarto));
}

/** Saídas do dia (vendidas com checkout no dia), por quarto. @param {object} base @param {string} iso @returns {object[]} */
export function saidasDe(base, iso) {
  return reservasDe(base).filter((r) => ativa(r) && r.checkout === iso).sort((a, b) => compararQuartos(a.quarto, b.quarto));
}

/** Quem dorme na casa esta noite e não chegou hoje (os que continuam). @param {object} base @param {string} iso @returns {object[]} */
export function continuamDe(base, iso) {
  return reservasDe(base).filter((r) => ocupaNoite(r, iso) && r.checkin !== iso).sort((a, b) => compararQuartos(a.quarto, b.quarto));
}

/**
 * Ocupação de n dias a partir de iso.
 * @param {object} base @param {string} iso @param {number} n
 * @returns {{data:string, ocupados:number, bloqueados:number, livres:number, total:number, pct:number, chegadas:number, saidas:number}[]}
 */
export function proximosDias(base, iso, n) {
  const saida = [];
  for (let i = 0; i < n; i++) {
    const d = util.addDias(iso, i);
    const o = ocupacaoDoDia(base, d);
    saida.push({ data: d, ocupados: o.ocupados, bloqueados: o.bloqueados, livres: o.livres, total: o.total, pct: o.pct,
      chegadas: chegadasDe(base, d).length, saidas: saidasDe(base, d).length });
  }
  return saida;
}

/** O dia está dentro do período que o arquivo cobre. @param {object} base @param {string} iso @returns {boolean} */
export function cobreDia(base, iso) {
  const c = base && base.cobertura;
  return !!(c && c.de && c.ate) && iso >= c.de && iso < c.ate;
}

/* ------------------------------------------------------------------ */
/* Período, estimado pelas reservas                                    */
/* ------------------------------------------------------------------ */

const vazioCanal = () => ({ receita: 0, noites: 0, reservas: 0 });

/**
 * Resumo de um período de noites [de, ateExclusivo), calculado pelas reservas.
 * `reservas` conta as vendidas com check-in no período; `canceladas` e `noShow`, as perdidas com check-in nele.
 * @param {object} base @param {string} de ISO @param {string} ateExclusivo ISO
 * @returns {{de:string, ate:string, dias:number, receita:number, noites:number, capacidade:number, ocupacao:number, adr:number, revpar:number, reservas:number, canceladas:number, noShow:number, semValor:number, porCanal:Object<string,{receita:number, noites:number, reservas:number}>}}
 */
export function resumoPeriodo(base, de, ateExclusivo) {
  const dias = Math.max(0, diasEntre(de, ateExclusivo));
  const capacidade = dias * totalDe(base);
  const porCanal = {};
  ORDEM_CANAIS.forEach((c) => { porCanal[c] = vazioCanal(); });
  let receita = 0, noitesVendidas = 0, reservas = 0, canceladas = 0, noShow = 0, semValor = 0;
  for (const r of reservasDe(base)) {
    if (r.checkin >= de && r.checkin < ateExclusivo) {
      if (r.status === 'cancelada') canceladas++;
      else if (r.status === 'no-show') noShow++;
      else if (ativa(r)) {
        reservas++;
        (porCanal[r.canal] || porCanal.outros).reservas++;
        if (r.valor == null) semValor++;
      }
    }
    if (!ativa(r) || r.checkout <= de || r.checkin >= ateExclusivo) continue;
    const ini = r.checkin > de ? r.checkin : de;
    const fim = r.checkout < ateExclusivo ? r.checkout : ateExclusivo;
    const n = diasEntre(ini, fim);
    if (n <= 0) continue;
    const valor = valorPorNoite(r) * n;
    receita += valor;
    noitesVendidas += n;
    const c = porCanal[r.canal] || porCanal.outros;
    c.receita += valor;
    c.noites += n;
  }
  return {
    de, ate: ateExclusivo, dias, receita, noites: noitesVendidas, capacidade,
    ocupacao: capacidade ? noitesVendidas / capacidade : 0,
    adr: noitesVendidas ? receita / noitesVendidas : 0,
    revpar: capacidade ? receita / capacidade : 0,
    reservas, canceladas, noShow, semValor, porCanal
  };
}

/** Variação relativa de b para a (0,15 = +15%); null quando b é zero. @param {number} a @param {number} b @returns {number|null} */
export function variacao(a, b) {
  if (!b) return null;
  return (a - b) / b;
}

/** 'AAAA-MM' de uma ISO. @param {string} iso @returns {string} */
export const mesDe = (iso) => String(iso).slice(0, 7);
/** Primeiro dia de 'AAAA-MM'. @param {string} mes @returns {string} */
export const inicioDoMes = (mes) => mes + '-01';
/** Mês seguinte de 'AAAA-MM'. @param {string} mes @returns {string} */
export const mesSeguinte = (mes) => mesDe(util.addMeses(inicioDoMes(mes), 1));
/** Mês anterior de 'AAAA-MM'. @param {string} mes @returns {string} */
export const mesAnterior = (mes) => mesDe(util.addMeses(inicioDoMes(mes), -1));

/**
 * O trecho de um mês que a base cobre, como [de, ateExclusivo). Null quando a base não tem noite nesse mês.
 * @param {object} base @param {string} mes 'AAAA-MM' @returns {{de:string, ate:string, inteiro:boolean}|null}
 */
export function trechoCoberto(base, mes) {
  const cob = (base && base.cobertura) || {};
  const ini = inicioDoMes(mes), fim = inicioDoMes(mesSeguinte(mes));
  if (!cob.de || !cob.ate) return null;
  const de = cob.de > ini ? cob.de : ini;
  const ate = cob.ate < fim ? cob.ate : fim;
  if (ate <= de) return null;
  return { de, ate, inteiro: de === ini && ate === fim };
}

/* ------------------------------------------------------------------ */
/* Mês: do HMAX quando há, estimado quando não há                       */
/* ------------------------------------------------------------------ */

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/**
 * Os meses que a base tem: os do período lido e os que o faturamento do HMAX traz, em ordem.
 * @param {object} base @returns {string[]}
 */
export function mesesDaBase(base) {
  const meses = new Set();
  const cob = base && base.cobertura;
  if (cob && cob.de && cob.ate && cob.ate > cob.de) {
    let m = mesDe(cob.de);
    const ultimo = mesDe(util.addDias(cob.ate, -1));
    let guarda = 0;
    while (m <= ultimo && guarda++ < 240) { meses.add(m); m = mesSeguinte(m); }
  }
  const fat = (base && base.faturamento) || {};
  Object.keys(fat.porMes || {}).forEach((m) => meses.add(m));
  Object.keys(fat.porCanal || {}).forEach((m) => meses.add(m));
  return Array.from(meses).sort();
}

/**
 * O resumo de um mês. Com a linha do HMAX para o mês, os números são os do HMAX (o campo que faltar é deduzido dos
 * outros ou, em último caso, estimado); sem ela, tudo sai das reservas, só no trecho que o arquivo cobre.
 * @param {object} base @param {string} mes 'AAAA-MM'
 * @returns {{mes:string, fonte:'hmax'|'estimativa', parcial:boolean, trecho:object|null, receita:number, noites:number, capacidade:number, ocupacao:number, adr:number, revpar:number, reservas:number, canceladas:number, noShow:number, semValor:number, dias:number, porCanal:Object<string,{receita:number, noites:number|null, reservas:number}>, canalFonte:'hmax'|'estimativa'}}
 */
export function resumoMes(base, mes) {
  const fat = (base && base.faturamento) || {};
  const h = (fat.porMes || {})[mes] || null;
  const trecho = trechoCoberto(base, mes);
  const est = trecho ? resumoPeriodo(base, trecho.de, trecho.ate) : resumoPeriodo(base, inicioDoMes(mes), inicioDoMes(mes));
  let saida;
  if (h) {
    const dias = util.diasNoMes(inicioDoMes(mes));
    const capacidade = dias * totalDe(base);
    const ocupH = num(h.ocupacao);
    const noitesV = num(h.noites) != null ? h.noites : ocupH != null ? Math.round(ocupH * capacidade) : est.noites;
    let receita = num(h.receita);
    if (receita == null) receita = num(h.revpar) != null ? h.revpar * capacidade : num(h.adr) != null ? h.adr * noitesV : est.receita;
    saida = {
      mes, fonte: 'hmax', parcial: false, trecho, dias, capacidade, receita, noites: noitesV,
      ocupacao: ocupH != null ? ocupH : capacidade ? noitesV / capacidade : 0,
      adr: num(h.adr) != null ? h.adr : noitesV ? receita / noitesV : 0,
      revpar: num(h.revpar) != null ? h.revpar : capacidade ? receita / capacidade : 0,
      reservas: num(h.reservas) != null ? h.reservas : est.reservas,
      canceladas: est.canceladas, noShow: est.noShow, semValor: 0
    };
  } else {
    saida = Object.assign({ mes, fonte: 'estimativa', parcial: !trecho || !trecho.inteiro, trecho }, est);
    delete saida.porCanal;
    delete saida.de;
    delete saida.ate;
  }
  const canaisH = (fat.porCanal || {})[mes];
  if (canaisH && Object.keys(canaisH).length) {
    const porCanal = {};
    Object.keys(canaisH).forEach((c) => {
      porCanal[c] = { receita: num(canaisH[c].receita) || 0, noites: null, reservas: num(canaisH[c].reservas) || 0 };
    });
    saida.porCanal = porCanal;
    saida.canalFonte = 'hmax';
  } else {
    saida.porCanal = est.porCanal;
    saida.canalFonte = 'estimativa';
  }
  return saida;
}

/**
 * Soma de vários meses (o resumo de um período escolhido na tela de faturamento).
 * @param {object[]} lista resultados de resumoMes
 * @returns {{receita:number, noites:number, capacidade:number, ocupacao:number, adr:number, revpar:number, reservas:number, canceladas:number, noShow:number, dias:number, porCanal:object, fontes:{hmax:number, estimativa:number}, canalFontes:{hmax:number, estimativa:number}}}
 */
export function somarMeses(lista) {
  const t = { receita: 0, noites: 0, capacidade: 0, reservas: 0, canceladas: 0, noShow: 0, dias: 0, porCanal: {}, fontes: { hmax: 0, estimativa: 0 }, canalFontes: { hmax: 0, estimativa: 0 } };
  (lista || []).forEach((m) => {
    t.receita += m.receita; t.noites += m.noites; t.capacidade += m.capacidade; t.reservas += m.reservas;
    t.canceladas += m.canceladas || 0; t.noShow += m.noShow || 0; t.dias += m.dias || 0;
    t.fontes[m.fonte]++;
    t.canalFontes[m.canalFonte]++;
    Object.keys(m.porCanal || {}).forEach((c) => {
      const x = m.porCanal[c];
      const alvo = t.porCanal[c] || (t.porCanal[c] = { receita: 0, noites: 0, reservas: 0 });
      alvo.receita += x.receita || 0;
      alvo.reservas += x.reservas || 0;
      if (alvo.noites != null) alvo.noites = x.noites == null ? null : alvo.noites + x.noites;
    });
  });
  t.ocupacao = t.capacidade ? t.noites / t.capacidade : 0;
  t.adr = t.noites ? t.receita / t.noites : 0;
  t.revpar = t.capacidade ? t.receita / t.capacidade : 0;
  return t;
}

/* ------------------------------------------------------------------ */
/* Método da casa e o período sem repetir reserva                       */
/* ------------------------------------------------------------------ */

/* O faturamento por mês que o HMAX dá (o "método da casa", lido na tela Reserva > Filtrar com o critério
   "Entrada - Saída") pega toda reserva cuja estadia encosta no mês, bordas incluídas, e soma o valor CHEIO dela. Entra
   quem sai no dia 1 do mês e quem entra no dia 1 do mês seguinte (o HMAX compara a data em UTC). Pré-reserva,
   reservado, na casa, saiu e no-show entram; cancelado, limpeza e interditado não. Conferido contra a leitura de
   16/12/2026: a lista refeita com este critério bate, mês a mês, em quantidade e valor com o Total Geral do HMAX.
   Consequência: a mesma reserva conta em cada mês que toca, então somar meses repete reserva. O resumo de um período
   de vários meses soma cada reserva uma vez (resumoDoPeriodo). */
export const STATUS_METODO_CASA = ['confirmada', 'hospedado', 'checkout', 'no-show'];

/**
 * A lista do método da casa para o mês: as reservas que o relatório do HMAX soma nele.
 * @param {object} base @param {string} mes 'AAAA-MM' @returns {object[]}
 */
export function listaMetodoCasa(base, mes) {
  const ini = inicioDoMes(mes), proximo = inicioDoMes(mesSeguinte(mes));
  return reservasDe(base).filter((r) => STATUS_METODO_CASA.includes(r.status) && r.checkin && r.checkout && r.checkout >= ini && r.checkin <= proximo);
}

/**
 * A lista refeita pelas reservas da leitura bate com a linha do HMAX para o mês (valor a menos de R$ 1 e, quando a
 * linha traz, a mesma quantidade). Só assim dá para somar o período sem repetir reserva com segurança.
 * @param {object} base @param {string} mes @returns {boolean}
 */
export function metodoCasaConfere(base, mes) {
  const h = (((base && base.faturamento) || {}).porMes || {})[mes];
  if (!h || num(h.receita) == null) return false;
  const lista = listaMetodoCasa(base, mes);
  const soma = lista.reduce((s, r) => s + (Number(r.valor) || 0), 0);
  if (Math.abs(soma - h.receita) > 1) return false;
  return num(h.reservas) == null || h.reservas === lista.length;
}

/**
 * O resumo de um período escolhido (vários meses), somando cada reserva uma vez.
 * - Um mês só: os números do próprio mês (somarMeses), do jeito que o HMAX dá.
 * - Vários meses com o relatório do HMAX: a união das listas do método da casa desses meses, cada reserva com o valor
 *   cheio uma vez só. Diária média pelas noites inteiras dessas reservas (o mesmo critério do mês). Ocupação pelas
 *   noites dormidas dentro do período, que não se repetem entre meses.
 * - Meses estimados entram pela noite dormida, sem a reserva que já está na união (não conta duas vezes).
 * - Se algum mês do HMAX não confere com as reservas da leitura, não dá para tirar a repetição: soma os meses, como
 *   antes, e avisa (metodo 'soma').
 * @param {object} base @param {object[]} linhas resultado de porMes
 * @returns {object} o mesmo formato de somarMeses, mais metodo ('mes'|'reserva-unica'|'soma'), noitesNoPeriodo,
 *   somaDosMeses (a receita somando os meses, para mostrar a diferença) e repetidas (reservas que tocam mais de um mês)
 */
export function resumoDoPeriodo(base, linhas) {
  const lista = linhas || [];
  const somado = somarMeses(lista);
  const noitesNoPeriodo = lista.reduce((s, m) => s + (m.fonte === 'hmax' ? Math.round((m.ocupacao || 0) * (m.capacidade || 0)) : (m.noites || 0)), 0);
  const fim = (t, metodo, extra) => Object.assign(t, {
    metodo, noitesNoPeriodo, somaDosMeses: somado.receita, repetidas: 0,
    ocupacao: t.capacidade ? noitesNoPeriodo / t.capacidade : 0
  }, extra || {});
  if (lista.length <= 1) return fim(somado, 'mes');
  const doHmax = lista.filter((m) => m.fonte === 'hmax');
  if (doHmax.some((m) => !metodoCasaConfere(base, m.mes))) return fim(somado, 'soma');

  const uniao = new Map();
  let somaQuantidades = 0;
  doHmax.forEach((m) => {
    const l = listaMetodoCasa(base, m.mes);
    somaQuantidades += l.length;
    l.forEach((r) => uniao.set(r.id, r));
  });
  const porCanal = {};
  ORDEM_CANAIS.forEach((c) => { porCanal[c] = vazioCanal(); });
  let receita = 0, noitesV = 0, reservas = 0, semValor = 0;
  uniao.forEach((r) => {
    const v = Number(r.valor) || 0;
    const n = noites(r);
    receita += v;
    noitesV += n;
    reservas++;
    if (r.valor == null) semValor++;
    const c = porCanal[r.canal] || porCanal.outros;
    c.receita += v; c.noites += n; c.reservas++;
  });
  /* Meses estimados: pela noite dormida, sem as reservas que a união já somou inteiras. */
  lista.filter((m) => m.fonte !== 'hmax' && m.trecho).forEach((m) => {
    const ini = m.trecho.de, ateExcl = m.trecho.ate;
    reservasDe(base).forEach((r) => {
      if (uniao.has(r.id) || !ativa(r)) return;
      if (r.checkin >= ini && r.checkin < ateExcl) { reservas++; (porCanal[r.canal] || porCanal.outros).reservas++; if (r.valor == null) semValor++; }
      if (r.checkout <= ini || r.checkin >= ateExcl) return;
      const n = diasEntre(r.checkin > ini ? r.checkin : ini, r.checkout < ateExcl ? r.checkout : ateExcl);
      if (n <= 0) return;
      const v = valorPorNoite(r) * n;
      receita += v; noitesV += n;
      const c = porCanal[r.canal] || porCanal.outros;
      c.receita += v; c.noites += n;
    });
  });
  const t = Object.assign({}, somado, {
    receita, noites: noitesV, reservas, semValor, porCanal,
    adr: noitesV ? receita / noitesV : 0,
    revpar: somado.capacidade ? receita / somado.capacidade : 0,
    canalFontes: { hmax: 0, estimativa: 0, reservas: lista.length }
  });
  return fim(t, 'reserva-unica', { repetidas: Math.max(0, somaQuantidades - uniao.size) });
}

/**
 * Resumo mês a mês de deMes até ateMes (inclusive), com as comparações.
 * Mês estimado que o arquivo não cobre inteiro (`parcial`) não entra em comparação.
 * `futuro`: mês depois do mês de hoje (receita na carteira). `atual`: é o mês de hoje.
 * @param {object} base @param {string} deMes @param {string} ateMes @param {string} hoje ISO
 * @returns {object[]} resumoMes de cada mês, mais futuro, atual, vsAnterior, vsAnoAnterior
 */
export function porMes(base, deMes, ateMes, hoje) {
  const mesHoje = mesDe(hoje);
  const comparavel = (m) => {
    const r = resumoMes(base, m);
    return !r.parcial && (r.noites > 0 || r.receita > 0) ? r : null;
  };
  const saida = [];
  let m = deMes, guarda = 0;
  while (m <= ateMes && guarda++ < 240) {
    const r = resumoMes(base, m);
    const ant = r.parcial ? null : comparavel(mesAnterior(m));
    const anoAnt = r.parcial ? null : comparavel((Number(m.slice(0, 4)) - 1) + m.slice(4));
    saida.push(Object.assign(r, {
      futuro: m > mesHoje,
      atual: m === mesHoje,
      vsAnterior: ant ? variacao(r.receita, ant.receita) : null,
      vsAnoAnterior: anoAnt ? variacao(r.receita, anoAnt.receita) : null
    }));
    m = mesSeguinte(m);
  }
  return saida;
}

/**
 * O mês de hoje contra o mês anterior, os dois inteiros (o de hoje inclui o que já está reservado até o fim dele).
 * @param {object} base @param {string} hoje ISO
 * @returns {{atual:object, anterior:object, comparavel:boolean, variacaoReceita:number|null}}
 */
export function mesContraAnterior(base, hoje) {
  const mes = mesDe(hoje);
  const atual = resumoMes(base, mes);
  const anterior = resumoMes(base, mesAnterior(mes));
  const comparavel = !anterior.parcial && (anterior.noites > 0 || anterior.receita > 0);
  return { atual, anterior, comparavel, variacaoReceita: comparavel ? variacao(atual.receita, anterior.receita) : null };
}

/* ------------------------------------------------------------------ */
/* Mapa                                                                */
/* ------------------------------------------------------------------ */

/**
 * Quartos para o mapa, agrupados por tipo na ordem em que o tipo aparece, cada grupo por número.
 * Quarto que aparece só nas reservas entra num grupo sem tipo; reserva sem quarto ganha a linha "Sem quarto".
 * @param {object} base @returns {{tipo:string, quartos:{numero:string, tipo:string}[]}[]}
 */
export function quartosPorTipo(base) {
  const lista = (base && Array.isArray(base.quartos) ? base.quartos : []).slice();
  const conhecidos = new Set(lista.map((q) => q.numero));
  reservasDe(base).forEach((r) => {
    if (r.quarto && !conhecidos.has(r.quarto)) { conhecidos.add(r.quarto); lista.push({ numero: r.quarto, tipo: '' }); }
  });
  const temSemQuarto = reservasDe(base).some((r) => noMapa(r) && !r.quarto);
  const grupos = util.agrupar(lista.sort((a, b) => compararQuartos(a.numero, b.numero)), (q) => q.tipo || '');
  const saida = [];
  grupos.forEach((quartos, tipo) => saida.push({ tipo, quartos }));
  saida.sort((a, b) => (a.tipo ? 0 : 1) - (b.tipo ? 0 : 1));
  if (temSemQuarto) saida.push({ tipo: 'Sem quarto definido', quartos: [{ numero: '', tipo: '' }] });
  return saida;
}

/**
 * As reservas e bloqueios de um quarto no intervalo [de, ateExclusivo), separados em raias quando se sobrepõem.
 * @param {object} base @param {string} quarto ('' para sem quarto) @param {string} de @param {string} ateExclusivo
 * @returns {object[][]} uma lista de raias, cada uma com reservas que não se sobrepõem
 */
export function raiasDoQuarto(base, quarto, de, ateExclusivo) {
  const lista = reservasDe(base)
    .filter((r) => noMapa(r) && (r.quarto || '') === quarto && r.checkout > de && r.checkin < ateExclusivo)
    .sort((a, b) => (a.checkin < b.checkin ? -1 : a.checkin > b.checkin ? 1 : 0));
  const raias = [];
  for (const r of lista) {
    const raia = raias.find((x) => x[x.length - 1].checkout <= r.checkin);
    if (raia) raia.push(r); else raias.push([r]);
  }
  return raias.length ? raias : [[]];
}

/**
 * Pares de reservas (ou bloqueios) que se sobrepõem no mesmo quarto.
 * @param {object} base @returns {{quarto:string, a:object, b:object}[]}
 */
export function sobreposicoes(base) {
  const porQuarto = util.agrupar(reservasDe(base).filter((r) => noMapa(r) && r.quarto), (r) => r.quarto);
  const saida = [];
  porQuarto.forEach((lista, quarto) => {
    const ord = lista.slice().sort((a, b) => (a.checkin < b.checkin ? -1 : a.checkin > b.checkin ? 1 : 0));
    for (let i = 0; i < ord.length; i++) {
      for (let k = i + 1; k < ord.length && ord[k].checkin < ord[i].checkout; k++) saida.push({ quarto, a: ord[i], b: ord[k] });
    }
  });
  return saida;
}
