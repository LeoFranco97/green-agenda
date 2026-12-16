/* Green Agenda, módulo agenda: src/hoje-linha.js
   A linha do tempo de hoje, o bloco desenhado da tela Hoje (pedido do dono em 16/12/2026: "uma timeline para ficar bem
   lúdico os horários dos serviços a serem feitos"). Mostra os serviços que a pessoa já vê no feed, na ordem do dia,
   num eixo horizontal de horas: a fita de cada serviço fica no horário dele, com a cor do estado, o ícone do setor, o
   tipo, o cliente, as bolinhas da equipe e o carro. O fio do agora corta o eixo e o que já passou fica apagado.

   Contrato com a tela Hoje (src/agenda.js, telaHoje):
   - linhaDoDiaHTML(iso, lista, usuario) devolve a string do bloco. A lista chega pronta (listaDoFeed, já filtrada por
     área e sem cancelado); este módulo não consulta visibilidade.
   - ligarLinhaDoDia(raiz) vem depois do render: rola o trilho até o agora no celular, devolve a rolagem no render de
     minuto em minuto e liga o "Ver como lista".
   - Toda fita é <button data-acao="abrir" data-id="...">: a delegação que o telaHoje já tem cai em
     agendamento.executarAcao('abrir'), que abre #/servico/<id>. O botão da lista usa data-hl, sem data-acao, para a
     delegação da tela não o ver.

   Convenções: classes com o prefixo hl- (css/hoje-linha.css); a mesma régua da Visão geral para o eixo e para a
   posição em porcentagem, e a mesma convenção de "sem hora marcada" de grade.js (fita tracejada cobrindo o período).
   Sem efeito colateral na importação: nenhum acesso a window ou document fora de ligarLinhaDoDia. */

import * as util from './util.js';
import * as dados from './dados.js';
import * as regras from './regras.js';
import * as ui from './ui.js';
import { icone } from './icones.js';
import { semHoraMarcada } from './grade.js';

const { esc } = util;

/** O expediente que o eixo mostra sempre: 07h às 19h. Serviço fora disso alarga o eixo até a hora cheia dele. */
export const EIXO_PADRAO = { ini: 7 * 60, fim: 19 * 60 };
/**
 * O teto do rótulo de uma fita, em minutos do eixo. A régua tem cerca de 1 px por minuto (64 px por hora no celular,
 * 60 no desktop), então minuto e pixel andam juntos: o rótulo é medido pelo texto (larguraDoRotulo) e nunca passa
 * disso; o que sobra o CSS corta com reticências no fim, nunca no começo.
 */
export const RESERVA_ROTULO_MIN = 250;
/** O piso do rótulo, em minutos: mesmo "Loja" curto guarda lugar para a hora embaixo. */
const ROTULO_MIN = 84;
/** O medalhão do setor mais o respiro, quando o rótulo vai dentro da fita. */
const ICONE_NA_FITA = 32;
/** A partir desta duração a fita leva o texto dentro, cortando o fim do título se precisar. */
const FITA_LONGA_MIN = 200;
/** Folga entre o fim da fita e o rótulo que vai ao lado dela, em minutos. */
const VAO_ROTULO_MIN = 6;
/** Folga entre duas fitas na mesma faixa, em minutos. */
const VAO_ENTRE_FITAS_MIN = 4;
/**
 * Faixas à vista antes do "Mostrar mais": com a gerência vendo o dia de todo mundo o bloco chegava a 8 faixas e
 * empurrava os cartões para a segunda tela. O que é a realizar entra primeiro (faixasDasFitas), então o que fica
 * para o "Mostrar mais" é quase sempre o que já fechou.
 */
export const LIMITE_FAIXAS = 4;
/** Bolinhas de equipe à vista por fita; o resto vira "+N". */
const MAX_BOLINHAS = 3;
/** A rolagem guardada vale para o render de minuto em minuto; depois disso, abrir a tela volta a mostrar o agora. */
const VALIDADE_ROLAGEM_MS = 90 * 1000;

const ROTULO_ESTADO = { agendado: 'A realizar', em_andamento: 'Em andamento', concluido: 'Concluído', nao_realizado: 'Não realizado' };
const ICONE_ESTADO = { em_andamento: 'play', concluido: 'check', nao_realizado: 'x' };
/* Primeira palavra que diz que o nome é de lugar ou empresa, e não de pessoa: esse nome não é abreviado. */
const NAO_E_PESSOA = new Set(['ed', 'edificio', 'condominio', 'cond', 'residencial', 'res', 'loja', 'hotel', 'pousada', 'restaurante',
  'clinica', 'casa', 'apto', 'apartamento', 'construtora', 'imobiliaria', 'escritorio', 'studio', 'estudio', 'espaco', 'galpao',
  'green', 'grupo', 'instituto', 'colegio', 'escola', 'igreja', 'sala', 'predio', 'bar', 'cafe', 'mercado', 'farmacia']);
const PARTICULAS = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

/* O que não mora no serviço: a escolha do "Ver como lista", o "Mostrar mais", a última rolagem do trilho, se a pessoa
   já rolou com a mão (aí girar a tela não mexe), e o reposicionar do bloco que está na tela (para o resize). */
const estado = { lista: false, todas: false, rolagem: null, mexeu: false, reposicionar: null, ouvindoResize: false };

const min = (hora) => util.horaParaMin(hora);
const maiusculaInicial = (t) => { const s = String(t || ''); return s.charAt(0).toUpperCase() + s.slice(1); };
const minusculaInicial = (t) => { const s = String(t || ''); return /^[A-ZÀ-Ý]/.test(s) && !/^[A-ZÀ-Ý]{2}/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; };
const noCarro = (nome) => (/^\d/.test(nome) || /a$/i.test(nome) ? 'na ' : 'no ') + nome;
const porInicio = (x, y) => x.iniMin - y.iniMin || x.fimMin - y.fimMin || String(x.id).localeCompare(String(y.id));

/* ================================================================== */
/* Funções puras (testáveis em Node)                                   */
/* ================================================================== */

/**
 * O eixo do dia: 07h às 19h, alargado até a hora cheia de qualquer serviço que comece antes ou termine depois.
 * @param {{iniMin:number, fimMin:number}[]} itens @returns {{iniMin:number, fimMin:number, horas:number[]}}
 */
export function eixoDaLinha(itens) {
  let ini = EIXO_PADRAO.ini;
  let fim = EIXO_PADRAO.fim;
  for (const it of itens || []) {
    if (!it) continue;
    ini = Math.min(ini, it.iniMin);
    fim = Math.max(fim, it.fimMin);
  }
  const hIni = Math.max(0, Math.floor(ini / 60));
  const hFim = Math.min(24, Math.max(hIni + 1, Math.ceil(fim / 60)));
  const horas = [];
  for (let h = hIni; h < hFim; h++) horas.push(h);
  return { iniMin: hIni * 60, fimMin: hFim * 60, horas };
}

/**
 * Posição no eixo em porcentagem, presa aos limites (a mesma régua de posicaoNoEixo da Visão geral).
 * @param {number} iniMin @param {number} fimMin @param {{iniMin:number, fimMin:number}} eixo @returns {{left:number, width:number}}
 */
export function posicaoNoEixo(iniMin, fimMin, eixo) {
  const total = Math.max(1, eixo.fimMin - eixo.iniMin);
  const ini = util.clamp(iniMin, eixo.iniMin, eixo.fimMin);
  const fim = util.clamp(fimMin, ini, eixo.fimMin);
  const p = (v) => Math.round((v / total) * 100000) / 1000;
  return { left: p(ini - eixo.iniMin), width: p(fim - ini) };
}

/**
 * A largura do rótulo pelo texto, em minutos do eixo (cerca de 1 px por minuto): a linha de cima (tipo e "Você") e a
 * de baixo (hora, cliente, bolinhas e carro), a maior das duas, entre o piso e o teto. A conta é larga de propósito
 * (Inter 13 px semibold dá entre 6 e 7 px por letra): sobrar um pouco é melhor que cortar "Instalação de tril...".
 * @param {{titulo?:string, quando?:string, cliente?:string, voce?:boolean, nBolinhas?:number, carro?:{nome:string}|null}} it
 * @returns {{largura:number, bolinhas:boolean, comBolinhas:number}} `bolinhas`: elas cabem sem alargar o rótulo (a
 *   linha de cima já é mais larga); senão saem, a não ser que a fita tenha espaço (`comBolinhas`, a largura com elas)
 */
export function larguraDoRotulo(it) {
  const texto = (t, px) => String(t || '').length * px;
  const l1 = texto(it.titulo, 6.6) + (it.voce ? 46 : 0);
  const cliente = clienteCurto(it.cliente);
  const n = Math.min(it.nBolinhas || 0, MAX_BOLINHAS);
  const bolinhas = n ? 8 + n * 15 + 5 + ((it.nBolinhas || 0) > MAX_BOLINHAS ? 18 : 0) : 0;
  const carro = it.carro ? 8 + 30 + texto(it.carro.nome, 7) : 0;
  const l2sem = texto(it.quando, 7) + (cliente ? 8 + texto(cliente, 6.2) : 0) + carro;
  /* As bolinhas só entram de graça: alargar o rótulo por elas empurra fita para outra faixa e o bloco cresce. */
  const largura = Math.round(util.clamp(Math.max(l1, l2sem) + 14, ROTULO_MIN, RESERVA_ROTULO_MIN));
  const comBolinhas = Math.round(Math.max(l1, l2sem + bolinhas) + 14);
  return { largura, bolinhas: bolinhas > 0 && comBolinhas <= largura, comBolinhas };
}

/**
 * A caixa de uma fita no eixo e onde vai o rótulo (`modo`):
 * - 'dentro': a fita é larga o bastante e o texto vai dentro dela, com o medalhão do setor;
 * - 'depois': a fita é curta, fica só com o medalhão, e o texto vai logo depois do fim dela, fora da moldura;
 * - 'antes': o mesmo, mas perto do fim do dia o texto vai antes do começo da fita e termina junto dela.
 * Assim a borda da fita nunca passa no meio do texto. `item.rotulo` é a largura do rótulo em minutos (larguraDoRotulo).
 * @param {{iniMin:number, fimMin:number, rotulo?:number}} item @param {{iniMin:number, fimMin:number}} eixo
 * @returns {{ini:number, fim:number, direita:boolean, modo:'dentro'|'depois'|'antes'}}
 */
export function caixaDaFita(item, eixo) {
  const rot = item.rotulo || RESERVA_ROTULO_MIN;
  const barra = item.fimMin - item.iniMin;
  /* Fita longa (a manhã inteira, três horas de serviço) leva o texto dentro mesmo que ele não caiba todo: o fim do
     título sai com reticências, e jogar o rótulo para fora dela alargaria a caixa por meio dia, uma faixa a mais. */
  if (barra >= rot + ICONE_NA_FITA || barra >= FITA_LONGA_MIN) return { ini: item.iniMin, fim: item.fimMin, direita: false, modo: 'dentro' };
  const fimDepois = item.fimMin + VAO_ROTULO_MIN + rot;
  if (fimDepois <= eixo.fimMin || item.iniMin - VAO_ROTULO_MIN - rot < eixo.iniMin) {
    return { ini: item.iniMin, fim: Math.min(fimDepois, Math.max(eixo.fimMin, item.fimMin)), direita: false, modo: 'depois' };
  }
  /* No fim do dia o rótulo fica à esquerda e termina junto com o começo da fita ("Depois das 17:30"). */
  return { ini: item.iniMin - VAO_ROTULO_MIN - rot, fim: item.fimMin, direita: true, modo: 'antes' };
}

/**
 * As faixas (linhas) das fitas: cada fita vai para a primeira faixa em que a caixa dela não encosta na anterior. Hora
 * marcada entra primeiro e o que não tem hora ocupa o que sobrou. Quando isso passa de LIMITE_FAIXAS, a arrumação é
 * refeita com o que ainda vai acontecer na frente, para ele ficar em cima e à vista antes do "Mostrar mais".
 * @param {{id:string, aproximado:boolean, ativo?:boolean, caixa:{ini:number, fim:number}}[]} itens
 * @returns {{porId:Map<string, number>, total:number}}
 */
export function faixasDasFitas(itens) {
  const cronologica = arrumarFaixas(itens, (x) => (x.aproximado ? 1 : 0));
  if (cronologica.total <= LIMITE_FAIXAS) return cronologica;
  return arrumarFaixas(itens, (x) => (x.ativo === false ? 2 : 0) + (x.aproximado ? 1 : 0));
}

/** A arrumação gulosa das faixas, na ordem do `grupo` e depois do começo da caixa. */
function arrumarFaixas(itens, grupo) {
  const ordem = (itens || []).slice().sort((x, y) =>
    grupo(x) - grupo(y) || x.caixa.ini - y.caixa.ini || x.caixa.fim - y.caixa.fim || String(x.id).localeCompare(String(y.id)));
  const ocupadas = [];
  const porId = new Map();
  const livre = (faixa, c) => faixa.every((o) => o.fim + VAO_ENTRE_FITAS_MIN <= c.ini || c.fim + VAO_ENTRE_FITAS_MIN <= o.ini);
  for (const it of ordem) {
    let faixa = ocupadas.findIndex((f) => livre(f, it.caixa));
    if (faixa < 0) { faixa = ocupadas.length; ocupadas.push([]); }
    ocupadas[faixa].push(it.caixa);
    porId.set(it.id, faixa);
  }
  return { porId, total: Math.max(1, ocupadas.length) };
}

/**
 * "Larissa P." para nome de pessoa; nome de lugar ou empresa ("Ed. Mirante do Atlântico", "Hotel Sol") fica inteiro e
 * o CSS corta com reticências.
 * @param {string} nome @returns {string}
 */
export function clienteCurto(nome) {
  /* "Construtora Horizonte Sul - Renata": a fita mostra a empresa; o contato fica no aria-label e no detalhe. */
  const texto = String(nome || '').trim().replace(/\s+/g, ' ').split(' - ')[0].trim();
  const partes = texto.split(' ').filter(Boolean);
  if (partes.length < 2 || /\d/.test(texto)) return texto;
  if (NAO_E_PESSOA.has(util.normalizar(partes[0]).replace(/\.$/, ''))) return texto;
  if (partes.some((p) => /\./.test(p) || (p.length > 1 && p === p.toUpperCase() && /[A-Z]/.test(p)))) return texto;
  const nomes = partes.filter((p) => !PARTICULAS.has(p.toLowerCase()));
  if (nomes.length < 2) return texto;
  return nomes[0] + ' ' + nomes[nomes.length - 1].charAt(0).toUpperCase() + '.';
}

/* ================================================================== */
/* Modelo                                                              */
/* ================================================================== */

/** O carro do serviço para a fita: o reservado, o da carona ou o texto solto; null sem carro. */
function carroDe(a) {
  const carona = dados.carroDaCarona(a);
  if (carona) {
    const nome = String(carona.apelido || carona.nome || '').trim();
    return { nome: nome || 'Carona', classe: util.classeCarro(carona), carona: true, texto: dados.textoDaCarona(a) };
  }
  const id = dados.veiculoReservado(a);
  const v = id ? dados.veiculoPorId(id) : null;
  if (v) {
    const nome = String(v.apelido || v.nome || '').trim();
    return { nome, classe: util.classeCarro(v), carona: false, texto: noCarro(nome) };
  }
  const livre = String(a.veiculoTexto || '').trim();
  return livre ? { nome: livre, classe: '', carona: false, texto: 'carro ' + livre } : null;
}

/** Os minutos do serviço no eixo. Sem hora marcada, a fita cobre o período gravado, ou o expediente do dia. */
function minutosDe(a) {
  let iniMin;
  let fimMin;
  if (a.horaInicio) {
    iniMin = min(a.horaInicio);
    fimMin = a.horaFim ? min(a.horaFim) : iniMin + 60;
    if (!a.horaFim && dados.quandoDe(a) === 'depois_das') {
      const h = regras.horarioDoDia(a.data);
      if (h && min(h.ate) > iniMin) fimMin = min(h.ate);
    }
  } else {
    const h = a.data ? regras.horarioDoDia(a.data) : null;
    iniMin = h ? min(h.de) : 8 * 60;
    fimMin = h ? min(h.ate) : 18 * 60;
  }
  if (fimMin <= iniMin) fimMin = iniMin + 30;
  return { iniMin, fimMin };
}

/** O quando sem hora marcada na medida da fita (a mesma da pílula da grade): "Manhã", "1º horário", "Após 17:30", "Cerca de 14:00". */
function quandoCurto(a) {
  const q = dados.quandoDe(a);
  if (q === 'primeiro_horario') return '1º horário';
  if (q === 'depois_das') return a.horaInicio ? 'Após ' + a.horaInicio : 'Depois';
  if (q === 'manha' || q === 'tarde' || q === 'dia_todo') return dados.QUANDOS[q].rotulo;
  return a.horaInicio ? 'Cerca de ' + a.horaInicio : 'Sem hora';
}

/** O mesmo quando por extenso, para o leitor de tela e a lista: "tarde", "depois das 17:30", "cerca de 14:00". */
function quandoPorExtenso(a) {
  const q = dados.quandoDe(a);
  if (q === 'hora' || q === 'agora') return a.horaInicio ? 'cerca de ' + a.horaInicio : 'sem hora marcada';
  return minusculaInicial(dados.rotuloQuando(a)) || 'sem hora marcada';
}

/**
 * Um serviço pronto para desenhar.
 * @param {object} a @param {object|null} usuario @param {number} agoraMs
 */
function itemDe(a, usuario, agoraMs) {
  const { iniMin, fimMin } = minutosDe(a);
  const chave = dados.statusSimples(a.status);
  const pessoas = dados.equipeDoServico(a).map((id) => dados.usuarioPorId(id)).filter((p) => p && !p.contaCompartilhada);
  const cientes = dados.cientesDe(a);
  const livre = String(a.responsavelTexto || '').trim();
  const setor = dados.setorPorId(a.setorId);
  return {
    a, id: a.id, chave, iniMin, fimMin,
    aproximado: semHoraMarcada(a),
    titulo: dados.nomeDoServico(a),
    cliente: dados.nomeDoCliente(a),
    quando: semHoraMarcada(a) ? quandoCurto(a) : a.horaInicio,
    quandoLongo: semHoraMarcada(a) ? quandoPorExtenso(a) : util.fmtIntervalo(a.horaInicio, a.horaFim),
    setor: { id: a.setorId || '', nome: setor.nome, icone: setor.icone || 'grade' },
    pessoas, livre,
    equipeTexto: dados.juntarNomes(cientes.map((c) => c.nome).concat(livre ? [livre] : [])),
    carro: carroDe(a),
    voce: !!usuario && regras.expandirPessoas(a).has(usuario.id),
    atraso: regras.atrasoDe(a, agoraMs),
    ativo: regras.statusAtivo(a.status)
  };
}

/** Mede o rótulo do item (larguraDoRotulo) e guarda a largura e se as bolinhas cabem. */
function medirRotulo(it) {
  const m = larguraDoRotulo({ titulo: it.titulo, quando: it.quando, cliente: it.cliente, voce: it.voce, nBolinhas: it.pessoas.length + (it.livre ? 1 : 0), carro: it.carro });
  it.rotulo = m.largura;
  it.comBolinhas = m.bolinhas;
  it.larguraComBolinhas = m.comBolinhas;
  return it;
}

/**
 * O modelo do bloco: itens com caixa e faixa, o eixo, o agora e o próximo. Puro quando `opcoes.agoraMs` vem.
 * @param {string} iso @param {object[]} lista @param {object|null} usuario @param {{agoraMs?:number, hoje?:string}} [opcoes]
 */
export function modeloDaLinha(iso, lista, usuario, opcoes = {}) {
  const agoraMs = opcoes.agoraMs != null ? opcoes.agoraMs : Date.now();
  const data = new Date(agoraMs);
  const hoje = opcoes.hoje || util.isoDe(data);
  const agoraMin = data.getHours() * 60 + data.getMinutes();
  const itens = (lista || []).filter((a) => a && a.status !== 'cancelado').map((a) => medirRotulo(itemDe(a, usuario, agoraMs))).sort(porInicio);
  const eixo = eixoDaLinha(itens);
  for (const it of itens) {
    it.caixa = caixaDaFita(it, eixo);
    /* Fita larga com o texto dentro: as bolinhas cabem nela sem custar faixa. */
    if (!it.comBolinhas && it.caixa.modo === 'dentro' && it.fimMin - it.iniMin >= it.larguraComBolinhas + ICONE_NA_FITA) it.comBolinhas = true;
  }
  const faixas = faixasDasFitas(itens);
  for (const it of itens) it.faixa = faixas.porId.get(it.id) || 0;
  const ehHoje = iso === hoje;
  const comAgora = ehHoje && agoraMin >= eixo.iniMin && agoraMin <= eixo.fimMin;
  for (const it of itens) it.alem = it.faixa >= LIMITE_FAIXAS;
  return {
    iso, itens, eixo, faixas: faixas.total, ehHoje, agoraMin, comAgora,
    alem: itens.filter((it) => it.alem).length,
    xAgora: comAgora ? posicaoNoEixo(eixo.iniMin, agoraMin, eixo).width : null,
    destaque: destaqueDe(itens, ehHoje ? agoraMin : -1),
    concluidos: itens.filter((it) => it.chave === 'concluido').length
  };
}

/**
 * A frase do cabeçalho: o próximo serviço que ainda vai começar; sem ele, o que está em andamento; depois, o que
 * passou da hora sem começar; com tudo fechado, o dia resolvido. Em outro dia que não hoje, o primeiro a realizar.
 * @returns {{rotulo:string, item:object|null}|null}
 */
function destaqueDe(itens, agoraMin) {
  if (!itens.length) return null;
  const aRealizar = itens.filter((it) => it.chave === 'agendado');
  const futuro = aRealizar.filter((it) => it.iniMin >= agoraMin);
  const proximo = futuro.filter((it) => !it.aproximado)[0] || futuro[0];
  if (proximo) return { rotulo: 'Próximo', item: proximo };
  const andando = itens.filter((it) => it.chave === 'em_andamento')[0];
  if (andando) return { rotulo: 'Em andamento', item: andando };
  if (aRealizar.length) return { rotulo: 'Falta começar', item: aRealizar[0] };
  if (itens.every((it) => !it.ativo)) return { rotulo: 'Dia resolvido', item: null };
  return null;
}

/* ================================================================== */
/* HTML                                                                */
/* ================================================================== */

/** A frase inteira de uma fita, para o aria-label: hora, tipo, cliente, estado, equipe, carro e o "você". */
function textoDaFita(it) {
  const estadoTexto = [ROTULO_ESTADO[it.chave] || dados.rotuloSimples(it.a.status)];
  if (it.atraso) estadoTexto.push(it.atraso.tipo === 'fim' ? 'passou ' + util.fmtDuracao(it.atraso.minutos) + ' do fim' : 'atrasado ' + util.fmtDuracao(it.atraso.minutos));
  return [
    maiusculaInicial(it.quandoLongo),
    it.titulo,
    it.cliente,
    estadoTexto.join(', ').toLowerCase(),
    it.equipeTexto ? 'com ' + it.equipeTexto : 'sem equipe',
    it.carro ? it.carro.texto : '',
    it.voce ? 'você está neste serviço' : ''
  ].filter(Boolean).join(', ');
}

/** As bolinhas com as iniciais da equipe (até três e "+N"); quem é de fora do cadastro entra como bolinha neutra. */
function bolinhasHTML(it) {
  const extras = it.livre ? 1 : 0;
  const total = it.pessoas.length + extras;
  if (!total) return '';
  const vistas = it.pessoas.slice(0, MAX_BOLINHAS).map((p) => ui.avatar(p, { tamanho: 'pq' }));
  if (it.livre && vistas.length < MAX_BOLINHAS) vistas.push('<span class="avatar avatar-pq hl-bolinha-livre" aria-hidden="true" title="' + esc(it.livre) + '">' + esc(util.iniciais(it.livre) || '?') + '</span>');
  const resto = total - vistas.length;
  return '<span class="hl-bolinhas" aria-hidden="true">' + vistas.join('') + (resto > 0 ? '<span class="hl-mais">+' + resto + '</span>' : '') + '</span>';
}

/** O chip do carro: o círculo na cor do carro e o nome; carona vem tracejada. */
function carroHTML(it) {
  const c = it.carro;
  if (!c) return '';
  return '<span class="hl-carro' + (c.classe ? ' ' + c.classe : ' hl-carro-livre') + (c.carona ? ' hl-carro-carona' : '') + '" aria-hidden="true">' +
    icone('carro', 12) + '<span>' + esc(c.nome) + '</span></span>';
}

/** Uma fita: a caixa no eixo (fita mais rótulo), a fita na largura exata do serviço e o rótulo por cima. */
function fitaHTML(it, m) {
  const eixo = m.eixo;
  /* A caixa pode passar do eixo (o rótulo de uma fita que começa às 07:00 e vai antes dela); a posição vale sem prender. */
  const total = Math.max(1, eixo.fimMin - eixo.iniMin);
  const pctEixo = (v) => Math.round((v / total) * 100000) / 1000;
  const caixa = { left: pctEixo(it.caixa.ini - eixo.iniMin), width: pctEixo(it.caixa.fim - it.caixa.ini) };
  const larguraCaixa = Math.max(1, it.caixa.fim - it.caixa.ini);
  const pct = (v) => Math.round(v * 100000) / 1000;
  const ini = util.clamp(it.iniMin, it.caixa.ini, it.caixa.fim);
  const fim = util.clamp(it.fimMin, ini, it.caixa.fim);
  const barraIni = pct((ini - it.caixa.ini) / larguraCaixa);
  const barraLarg = pct((fim - ini) / larguraCaixa);
  const modo = it.caixa.modo || 'dentro';
  let rotIni = barraIni;
  let rotLarg = barraLarg;
  if (modo === 'depois') { rotIni = pct((fim + VAO_ROTULO_MIN - it.caixa.ini) / larguraCaixa); rotLarg = Math.max(0, pct(1) - rotIni); }
  if (modo === 'antes') { rotIni = 0; rotLarg = Math.max(0, pct((ini - VAO_ROTULO_MIN - it.caixa.ini) / larguraCaixa)); }
  let progresso = '';
  if (it.chave === 'em_andamento' && m.ehHoje && m.agoraMin > it.iniMin) {
    const feito = Math.min(100, Math.round(((m.agoraMin - it.iniMin) / Math.max(1, it.fimMin - it.iniMin)) * 100));
    progresso = '<span class="hl-progresso" style="width:' + feito + '%"></span>';
  }
  const cls = ['hl-fita', 'hl-e-' + it.chave, 'hl-m-' + modo];
  if (it.alem) cls.push('hl-alem');
  if (it.aproximado) cls.push('hl-aprox');
  if (it.caixa.direita) cls.push('hl-dir');
  if (it.voce) cls.push('hl-voce');
  if (it.atraso) cls.push('hl-atrasado');
  const marcaEstado = ICONE_ESTADO[it.chave] ? '<span class="hl-estado">' + icone(ICONE_ESTADO[it.chave], 10) + '</span>' : '';
  const setorCls = it.setor.id ? ' setor-' + esc(it.setor.id) : '';
  const cliente = clienteCurto(it.cliente);
  /* O medalhão do setor: dentro do rótulo quando o texto vai na fita; na própria fita quando o texto vai ao lado. */
  const medalhao = '<span class="hl-icone' + setorCls + '">' + icone(it.setor.icone, 14) + marcaEstado + '</span>';
  return '<button type="button" class="' + cls.join(' ') + '" data-acao="abrir" data-id="' + esc(it.id) + '" id="hl-f-' + esc(it.id) + '"' +
    ' data-hl-rot="' + it.rotulo + '"' +
    ' style="left:' + caixa.left + '%;width:' + caixa.width + '%;--f:' + it.faixa + ';--b-ini:' + barraIni + '%;--b-larg:' + barraLarg + '%;--r-ini:' + rotIni + '%;--r-larg:' + rotLarg + '%"' +
    ' aria-label="' + esc(textoDaFita(it)) + '">' +
    '<span class="hl-barra" aria-hidden="true">' + progresso + (modo === 'dentro' ? '' : medalhao) + '</span>' +
    '<span class="hl-rotulo" aria-hidden="true">' +
      '<span class="hl-l1">' +
        (modo === 'dentro' ? medalhao : '') +
        '<span class="hl-titulo">' + esc(it.titulo) + '</span>' +
        (it.voce ? '<span class="hl-tag-voce">Você</span>' : '') +
      '</span>' +
      '<span class="hl-l2">' +
        '<span class="hl-quando">' + esc(it.quando) + '</span>' +
        (cliente ? '<span class="hl-cliente">' + esc(cliente) + '</span>' : '') +
        (it.comBolinhas === false ? '' : bolinhasHTML(it)) + carroHTML(it) +
      '</span>' +
    '</span></button>';
}

/** O cabeçalho: título, contagem e o próximo. */
function cabecalhoHTML(m, comLista) {
  const n = m.itens.length;
  /* "3 concluídos" leva ao Histórico, onde o fechado se acha e se corrige. */
  const conta = n ? esc(util.plural(n, 'serviço', 'serviços')) +
    (m.concluidos ? ', <a class="hl-conta-link" href="#/servicos/historico" aria-label="' + esc(util.plural(m.concluidos, 'concluído', 'concluídos') + ', ver no histórico') + '">' + esc(util.plural(m.concluidos, 'concluído', 'concluídos')) + '</a>' : '') : '';
  let frase = '';
  const d = m.destaque;
  if (d && d.item) {
    const it = d.item;
    /* it.quando já é a forma curta com maiúscula ('Tarde', 'Após 17:30'): 'Próximo: tarde, Loja' lia como frase quebrada. */
    const partes = [it.quando, it.titulo, it.carro ? it.carro.texto : ''].filter(Boolean);
    frase = '<span class="hl-proximo hl-proximo-' + esc(it.chave) + '"><span>' + esc(d.rotulo) + ':</span> <b>' + esc(partes[0]) + '</b>' +
      (partes.length > 1 ? ', ' + esc(partes.slice(1).join(', ')) : '') + '</span>';
  } else if (d) {
    frase = '<span class="hl-proximo hl-proximo-concluido">' + icone('checkduplo', 14) + '<span>' + esc(d.rotulo) + '</span></span>';
  }
  const lista = estado.lista;
  return '<header class="hl-cab">' +
    '<div class="hl-cab-linha"><h2 id="hl-titulo">' + esc(m.ehHoje ? 'Linha do tempo de hoje' : 'Linha do tempo do dia') + '</h2>' +
      (comLista ? '<button type="button" class="hl-link" data-hl="lista" aria-pressed="' + (lista ? 'true' : 'false') + '">' + (lista ? 'Ver a linha' : 'Ver como lista') + '</button>' : '') +
    '</div>' +
    (conta || frase ? '<p class="hl-resumo">' + (conta ? '<span class="hl-conta">' + conta + '</span>' : '') + frase + '</p>' : '') +
    '</header>';
}

/** A legenda pequena das cores; o tracejado só aparece quando há serviço sem hora marcada. */
function legendaHTML(m) {
  const amostra = (chave) => '<span class="hl-leg"><i class="hl-leg-cor hl-e-' + chave + '"></i>' + esc(ROTULO_ESTADO[chave]) + '</span>';
  return '<div class="hl-legenda" aria-hidden="true">' +
    amostra('agendado') + amostra('em_andamento') + amostra('concluido') + amostra('nao_realizado') +
    (m.itens.some((it) => it.aproximado) ? '<span class="hl-leg"><i class="hl-leg-cor hl-leg-aprox"></i>Sem hora marcada</span>' : '') +
    '</div>';
}

/** A alternativa em lista: os mesmos serviços em ordem, com o texto inteiro, cada um abrindo o detalhe. */
function listaHTML(m, escondida) {
  return '<ol class="hl-lista"' + (escondida ? ' hidden' : '') + '>' + m.itens.map((it) =>
    '<li><button type="button" class="hl-lista-item hl-e-' + esc(it.chave) + '" data-acao="abrir" data-id="' + esc(it.id) + '">' +
      '<span class="hl-lista-quando">' + esc(maiusculaInicial(it.quandoLongo)) + '</span>' +
      '<span class="hl-lista-texto"><span><b>' + esc(it.titulo) + '</b>' + (it.cliente ? ', ' + esc(it.cliente) : '') + '</span>' +
        '<small>' + esc([ROTULO_ESTADO[it.chave], it.equipeTexto || 'sem equipe', it.carro ? it.carro.texto : ''].filter(Boolean).join(' · ')) + '</small></span>' +
      (it.voce ? '<span class="hl-tag-voce">Você</span>' : '') +
    '</button></li>').join('') + '</ol>';
}

/** O trilho desenhado: horas, o apagado do passado, o fio de cada hora, as fitas e o fio do agora. */
function trilhoHTML(m, escondido) {
  const eixo = m.eixo;
  const nHoras = eixo.horas.length;
  const horas = eixo.horas.map((h, i) => {
    const passou = m.ehHoje && (h + 1) * 60 <= m.agoraMin;
    return '<span class="hl-hora' + (passou ? ' hl-hora-passou' : '') + '" style="left:' + (Math.round((i / nHoras) * 100000) / 1000) + '%">' + h + 'h</span>';
  }).join('');
  let passado = '';
  if (m.ehHoje && m.agoraMin > eixo.iniMin) {
    const largura = m.comAgora ? m.xAgora : 100;
    passado = '<i class="hl-passado" style="width:' + largura + '%"></i>';
  }
  const agora = m.comAgora
    ? '<div class="hl-agora' + (m.xAgora < 6 ? ' hl-agora-ini' : m.xAgora > 94 ? ' hl-agora-fim' : '') + '" style="left:' + m.xAgora + '%" aria-hidden="true"><span>' + util.minParaHora(m.agoraMin) + '</span></div>'
    : '';
  const ordem = m.itens.slice().sort((x, y) => x.iniMin - y.iniMin || x.faixa - y.faixa);
  const visiveis = estado.todas ? m.faixas : Math.min(m.faixas, LIMITE_FAIXAS);
  return '<div class="hl-rolagem"' + (escondido ? ' hidden' : '') + '>' +
    '<div class="hl-trilho" style="--horas:' + nHoras + ';--faixas:' + m.faixas + ';--faixas-vis:' + visiveis + '">' +
      '<div class="hl-horas" aria-hidden="true">' + horas + '</div>' +
      '<div class="hl-pista">' +
        '<div class="hl-fundo" aria-hidden="true">' + passado + '</div>' +
        ordem.map((it) => fitaHTML(it, m)).join('') +
      '</div>' +
      agora +
    '</div></div>';
}

/**
 * O bloco "Linha do tempo de hoje".
 * @param {string} iso o dia (normalmente util.hojeISO())
 * @param {object[]} lista os serviços do feed (listaDoFeed(iso, u)); cancelado é ignorado
 * @param {object|null} usuario quem está vendo, para a marca "Você"
 * @param {{agoraMs?:number, hoje?:string}} [opcoes] relógio fixo, para teste
 * @returns {string} HTML
 */
export function linhaDoDiaHTML(iso, lista, usuario, opcoes = {}) {
  const m = modeloDaLinha(iso, lista, usuario, opcoes);
  const abre = '<section class="hl" aria-labelledby="hl-titulo" data-hl-dia="' + esc(iso) + '">';
  if (!m.itens.length) {
    return abre + cabecalhoHTML(m) +
      '<div class="hl-vazio">' + icone('sol', 20) + '<p><b>' + (m.ehHoje ? 'Nenhum serviço na linha de hoje.' : 'Nenhum serviço neste dia.') + '</b> Quando alguém agendar, ele aparece aqui no horário dele.</p></div>' +
      '</section>';
  }
  const lista_ = estado.lista;
  const mais = m.alem
    ? '<button type="button" class="hl-link hl-mais-faixas" data-hl="todas" aria-expanded="' + (estado.todas ? 'true' : 'false') + '" data-hl-n="' + m.alem + '"' + (lista_ ? ' hidden' : '') + '>' +
      esc(estado.todas ? 'Mostrar menos' : 'Mostrar mais ' + util.plural(m.alem, 'serviço', 'serviços')) + '</button>'
    : '';
  return abre.replace('class="hl"', 'class="hl' + (estado.todas ? ' hl-todas' : '') + '"') + cabecalhoHTML(m, true) +
    legendaHTML(m) +
    trilhoHTML(m, lista_) +
    mais +
    listaHTML(m, !lista_) +
    '</section>';
}

/* ================================================================== */
/* Depois do render                                                    */
/* ================================================================== */

/**
 * Onde o trilho abre: o agora a um terço da largura (sem agora, o primeiro serviço a realizar), recuado o bastante
 * para nenhum rótulo começar cortado na borda esquerda ("arede verde"). Rótulo dentro de fita longa gruda na borda
 * (sticky) e só conta quando o pedaço à vista não cabe o texto. O recuo para antes de jogar o agora para fora da tela.
 * @param {Element} bloco @param {Element} rolagem @returns {number|null} o scrollLeft, ou null quando não rola
 */
function alvoDaRolagem(bloco, rolagem) {
  const sobra = rolagem.scrollWidth - rolagem.clientWidth;
  if (sobra <= 0) return null;
  const fio = bloco.querySelector('.hl-agora');
  let ancora = null;
  if (fio) ancora = fio.offsetLeft;
  else {
    const primeira = bloco.querySelector('.hl-fita.hl-e-agendado:not(.hl-alem), .hl-fita.hl-e-em_andamento:not(.hl-alem)') || bloco.querySelector('.hl-fita');
    if (primeira) ancora = primeira.offsetLeft;
  }
  if (ancora == null) return null;
  const respiro = 8;
  /* A janela em que o agora pode ficar: entre a borda esquerda (com folga) e dois terços da largura. Fora dela, o que
     vem pela frente sumiria da tela, e isso vale mais que um rótulo inteiro do que já passou. */
  const cw = rolagem.clientWidth;
  const minimo = fio ? ancora - Math.round(cw * 0.66) : -Infinity;
  const maximo = fio ? ancora - 24 : Infinity;
  const cabe = (x) => x >= minimo && x <= maximo;
  let alvo = Math.round(ancora - cw / 3);
  const rotulos = [];
  bloco.querySelectorAll('.hl-fita').forEach((f) => {
    if (!f.offsetParent) return;
    const r = f.querySelector('.hl-rotulo');
    if (!r) return;
    const ini = f.offsetLeft + r.offsetLeft;
    rotulos.push({ ini, fim: ini + r.offsetWidth, gruda: f.classList.contains('hl-m-dentro'), precisa: Number(f.getAttribute('data-hl-rot')) || 120 });
  });
  /* Candidatas: a posição de base e, para cada rótulo, recuar até o começo dele ou avançar até ele sair inteiro. Fica
     a que corta menos rótulos na borda esquerda, dentro da janela do agora; no empate, a mais perto da base. */
  const cortados = (x0) => {
    const borda = x0 + respiro;
    return rotulos.filter((x) => x.ini < borda && borda < x.fim && !(x.gruda && x.fim - borda >= x.precisa)).length;
  };
  const base = alvo;
  const candidatas = [base];
  for (const x of rotulos) candidatas.push(Math.round(x.ini - respiro), Math.round(x.fim - respiro + 2));
  let melhor = { x: base, n: cortados(base) };
  for (const c of candidatas) {
    if (!cabe(c) || c < 0 || c > sobra) continue;
    const n = cortados(c);
    if (n < melhor.n || (n === melhor.n && Math.abs(c - base) < Math.abs(melhor.x - base))) melhor = { x: c, n };
  }
  alvo = melhor.x;
  return util.clamp(alvo, 0, sobra);
}

/**
 * Liga o bloco depois do render: posiciona o trilho com o agora à vista (no celular, onde ele rola), devolve a rolagem
 * do render de minuto em minuto, liga o "Ver como lista" e o "Mostrar mais", e volta para o agora quando a janela
 * muda de largura (girar o celular) se a pessoa ainda não rolou o trilho com a mão. Pode receber a raiz da tela ou o
 * próprio bloco.
 * @param {Element} raiz
 */
export function ligarLinhaDoDia(raiz) {
  if (!raiz || typeof raiz.querySelector !== 'function') return;
  const bloco = raiz.matches && raiz.matches('.hl') ? raiz : raiz.querySelector('.hl');
  if (!bloco) return;
  const dia = bloco.getAttribute('data-hl-dia') || '';
  const rolagem = bloco.querySelector('.hl-rolagem');
  const trilho = bloco.querySelector('.hl-trilho');
  const lista = bloco.querySelector('.hl-lista');
  const botao = bloco.querySelector('[data-hl="lista"]');
  const mais = bloco.querySelector('[data-hl="todas"]');

  /* A rolagem guardada é a do render anterior (o de minuto em minuto, ou a volta do detalhe logo depois): vale enquanto
     a tela continua sendo desenhada, e cada render a renova. Passou do prazo, abrir a tela volta a mostrar o agora. */
  const r = estado.rolagem;
  const salvo = r && r.dia === dia && Date.now() - r.quando < VALIDADE_ROLAGEM_MS ? r.x : null;
  if (salvo != null) estado.rolagem = { dia, x: salvo, quando: Date.now() };
  else estado.mexeu = false;

  const posicionar = (soAgora) => {
    if (!rolagem || !trilho || rolagem.hidden) return;
    const sobra = rolagem.scrollWidth - rolagem.clientWidth;
    if (sobra <= 0) return;
    if (salvo != null && !soAgora) { rolagem.scrollLeft = Math.min(sobra, salvo); return; }
    const alvo = alvoDaRolagem(bloco, rolagem);
    if (alvo != null) rolagem.scrollLeft = alvo;
  };

  if (rolagem) {
    posicionar(false);
    /* No primeiro quadro o layout pode não ter a largura final (fonte, barra lateral): mede de novo no próximo. */
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => posicionar(false));
    rolagem.addEventListener('scroll', () => { estado.rolagem = { dia, x: rolagem.scrollLeft, quando: Date.now() }; }, { passive: true });
    /* Rolar com a mão (dedo, roda, teclado) marca que a posição é da pessoa: o resize não a tira de lá. */
    const marcar = () => { estado.mexeu = true; };
    ['pointerdown', 'wheel', 'keydown'].forEach((ev) => rolagem.addEventListener(ev, marcar, { passive: true }));
  }

  estado.reposicionar = () => {
    if (!bloco.isConnected || estado.mexeu) return;
    posicionar(true);
  };
  if (!estado.ouvindoResize && typeof window !== 'undefined') {
    estado.ouvindoResize = true;
    let espera = null;
    const aoMudar = () => {
      clearTimeout(espera);
      espera = setTimeout(() => { if (estado.reposicionar) estado.reposicionar(); }, 150);
    };
    window.addEventListener('resize', aoMudar, { passive: true });
    window.addEventListener('orientationchange', aoMudar, { passive: true });
  }

  if (mais) {
    mais.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      estado.todas = !estado.todas;
      bloco.classList.toggle('hl-todas', estado.todas);
      if (trilho) trilho.style.setProperty('--faixas-vis', estado.todas ? trilho.style.getPropertyValue('--faixas') : String(LIMITE_FAIXAS));
      mais.setAttribute('aria-expanded', estado.todas ? 'true' : 'false');
      const n = Number(mais.getAttribute('data-hl-n')) || 0;
      mais.textContent = estado.todas ? 'Mostrar menos' : 'Mostrar mais ' + util.plural(n, 'serviço', 'serviços');
    });
  }

  if (botao) {
    botao.addEventListener('click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      estado.lista = !estado.lista;
      if (rolagem) rolagem.hidden = estado.lista;
      if (lista) lista.hidden = !estado.lista;
      if (mais) mais.hidden = estado.lista;
      botao.setAttribute('aria-pressed', estado.lista ? 'true' : 'false');
      botao.textContent = estado.lista ? 'Ver a linha' : 'Ver como lista';
      if (!estado.lista) posicionar(true);
    });
  }
}
