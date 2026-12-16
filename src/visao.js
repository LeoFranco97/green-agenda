/* Green Agenda, módulo agenda: src/visao.js
   A aba Visão geral (#/visao, #/visao/dia/:data e #/visao/semana/:data): o dia de todo mundo em uma tela, para quem
   dirige. Direção em docs/redesign/VISAO-GERAL.md (15/12/2026). A tela só lê: toda ação abre o detalhe do serviço
   ou leva para a tela que já resolve aquilo (Hoje, Carros). Nada aqui grava em coleção, só dados.salvarPrefs.

   Convenções deste módulo:
   - classes de estilo com o prefixo geral- (o prefixo visao- é do Calendário, em css/agenda.css);
   - cor tem um trabalho só, o estado do serviço (classes geral-p-*), e a forma diz se é hora marcada (bloco) ou
     período (fita);
   - o período e a data moram na rota; o eixo (pessoa ou carro), em dados.prefs; filtros, sanfona e rolagem, em
     estadoTela, seguido de ui.rerender();
   - todo controle tem id único, porque o roteador devolve o foco pelo id e o mesmo serviço aparece em mais de
     uma linha;
   - gráficos em HTML e CSS, sem SVG de gráfico e sem biblioteca. */

import * as util from './util.js';
import * as dados from './dados.js';
import * as regras from './regras.js';
import * as ui from './ui.js';
import { icone } from './icones.js';
import { semHoraMarcada } from './grade.js';
import { rotaCarros } from './agenda.js';

const { esc } = util;

/** Os controles de período sobem para o cabeçalho a partir desta largura (a mesma faixa em que o roteador refaz a tela). */
const LARGURA_CONTROLES_NO_CABECALHO = 1200;
/** Abaixo disto a linha do tempo tem largura fixa por hora e rola na horizontal. */
const LARGURA_CELULAR = 720;
/** Largura de uma hora no trilho do celular, em px. */
const PX_POR_HORA_CELULAR = 56;
/** Ordem fixa dos grupos de "Por pessoa": o setor principal de cada um. */
const ORDEM_GRUPOS = ['ent', 'cor', 'mov', 'dec', 'flo', 'pai', 'pos', 'com', 'fin'];
/** As quatro chaves de dados.STATUS_SIMPLES que a tela pinta, na ordem do medidor. Cancelado não aparece. */
const ESTADOS = ['concluido', 'em_andamento', 'agendado', 'nao_realizado'];
const ROTULO_ESTADO = { agendado: 'A realizar', em_andamento: 'Em andamento', concluido: 'Concluído', nao_realizado: 'Não realizado', aberto: 'Ficou aberto' };
const ROTULO_FOCO = {
  em_andamento: 'Em andamento', agendado: 'A realizar', concluido: 'Concluídos', nao_realizado: 'Não realizados',
  resolver: 'Para resolver', ficou_aberto: 'Ficou aberto', sem_ciente: 'Sem ciente'
};

/* O que não mora na rota nem nas preferências (seção 6 da direção). */
const estadoTela = {
  chave: '',          /* modo e data da última montagem: mudou, o filtro de estado e a rolagem voltam ao começo */
  pessoaId: null,     /* filtro de pessoa: acompanha a troca de dia */
  foco: null,         /* filtro de estado, pelo número clicado */
  pendAberta: null,   /* linha aberta em Para resolver */
  lista: false,       /* "Ver como lista" no lugar do desenho */
  todosG2: false,     /* "Mostrar todos" do gráfico de carga */
  agoraTodos: false,  /* "Mais N" do bloco Agora */
  rolagemX: null,     /* scrollLeft da linha do tempo, para sobreviver ao render de minuto em minuto */
  focoId: null,       /* id do controle em foco antes do render */
  focarDepois: null,  /* id de um bloco que deve receber o foco no próximo render (Para resolver) */
  focoPedido: null,   /* id do controle clicado, para o foco voltar a ele depois do rerender que o clique provocou */
  voltarY: null,      /* rolagem vertical no momento em que um detalhe foi aberto em tela cheia, para o voltar cair na mesma altura */
  tabelas: new Set()  /* os "Ver em tabela" abertos, para sobreviverem ao render de minuto em minuto */
};

/* ================================================================== */
/* Rotas                                                               */
/* ================================================================== */

/** Registra #/visao, #/visao/dia/:data e #/visao/semana/:data, com relogio: true e requer: ['visaoGeral']. */
export function registrarTelasVisao() {
  const tela = (modo) => ({ render: (ctx) => telaVisao(Object.assign({}, ctx, { modo })), titulo: 'Visão geral', relogio: true, requer: ['visaoGeral'] });
  ui.registrarRota('#/visao', tela('dia'));
  ui.registrarRota('#/visao/dia/:data', tela('dia'));
  ui.registrarRota('#/visao/semana/:data', tela('semana'));
}

/**
 * '#/visao' para o dia de hoje; senão '#/visao/dia/<iso>' ou '#/visao/semana/<iso>'.
 * @param {'dia'|'semana'} modo @param {string} [data] ISO @returns {string}
 */
export function rotaVisao(modo, data) {
  const hoje = util.hojeISO();
  const iso = util.dataValida(data) ? data : hoje;
  if (modo === 'semana') return '#/visao/semana/' + iso;
  return iso === hoje ? '#/visao' : '#/visao/dia/' + iso;
}

/* ================================================================== */
/* Leitura e modelo                                                    */
/* ================================================================== */

const min = (hora) => util.horaParaMin(hora);
const porInicio = (x, y) => x.iniMin - y.iniMin || x.fimMin - y.fimMin || String(x.id).localeCompare(String(y.id));
const minusculaInicial = (t) => { const s = String(t || ''); return /^[A-ZÀ-Ý]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s; };
const maiusculaInicial = (t) => { const s = String(t || ''); return s.charAt(0).toUpperCase() + s.slice(1); };
/** "no Bongô", "na 02", "na Strada": a mesma regra de dados.textoDaCarona. */
const noCarro = (nome) => (/^\d/.test(nome) || /a$/i.test(nome) ? 'na ' : 'no ') + nome;
const nomeDoVeiculo = (v) => String((v && (v.apelido || v.nome)) || '').trim();
const inicialDoVeiculo = (v) => String((v && (v.inicial || (v.apelido || v.nome || '?')[0])) || '?').toUpperCase();

/** { modo:'dia'|'semana', data, tempo:'passado'|'hoje'|'futuro'|'semana', hoje, valida } a partir da rota. */
function periodoDaRota(ctx) {
  const hoje = util.hojeISO();
  const modo = ctx && ctx.modo === 'semana' ? 'semana' : 'dia';
  const pedido = ctx && ctx.params ? ctx.params.data : null;
  const valida = pedido == null || util.dataValida(pedido);
  const data = pedido != null && valida ? pedido : hoje;
  const tempo = modo === 'semana' ? 'semana' : data < hoje ? 'passado' : data > hoje ? 'futuro' : 'hoje';
  return { modo, data, tempo, hoje, valida, pedido };
}

/** { eixo:'pessoa'|'carro', area:string } a partir de dados.prefs. `area` é o id do setor do filtro de área, ou '' (Todas). */
function estadoVisao(usuario) {
  const p = usuario ? dados.prefs(usuario.id) : {};
  const area = p.visao && typeof p.visao.area === 'string' && dados.SETORES.some((x) => x.id === p.visao.area) ? p.visao.area : '';
  return { eixo: p.visao && p.visao.eixo === 'carro' ? 'carro' : 'pessoa', area };
}

/* ---- Filtro de área (visibilidade por área, 16/12/2026) ----
   "Todas" e uma opção por setor que tenha serviço no período. A área do serviço é dados.areaDoServico (o setor, ou a
   área de quem está nele quando não tem setor). Filtra números, linha do tempo, blocos e gráficos; a linha do tempo
   continua agrupada pelo setor principal da pessoa. */

/** O serviço passa no filtro de área? '' passa tudo. @param {object} a @param {string} area */
const passaNaArea = (a, area) => !area || dados.areaDoServico(a).includes(area);

/** Os setores que têm serviço no conjunto de itens, na ordem dos grupos da linha do tempo. @param {object[]} itens @returns {string[]} */
function areasDosItens(itens) {
  const achadas = new Set();
  for (const it of itens || []) for (const s of dados.areaDoServico(it.a)) achadas.add(s);
  return ORDEM_GRUPOS.filter((s) => achadas.has(s));
}

function salvarEstadoVisao(usuario, mudancas) {
  if (!usuario) return;
  dados.salvarPrefs(usuario.id, { visao: Object.assign({}, estadoVisao(usuario), mudancas || {}) });
}

/**
 * regras.faixaGrade vira { iniMin, fimMin, horas:number[], faixas } (as faixas de funcionamento, para sombrear o resto).
 * A faixa da grade traz meia hora de folga de cada lado, que no Calendário dá ar ao bloco. Aqui cada hora vazia custa
 * largura de todas as barras (em 1280 px a hora tem pouco mais de 40 px), então o eixo fica justo: da hora cheia em que
 * o dia abre (ou do primeiro serviço) à hora cheia em que fecha (ou do último), sem sair da faixa da grade e com o
 * mínimo de 8 horas.
 */
function eixoDoDia(iso, servicos) {
  const f = regras.faixaGrade(iso, servicos);
  let hIni = f.hIni;
  let hFim = f.hFim;
  const horario = regras.horarioDoDia(iso);
  const comHora = (servicos || []).filter((a) => a && a.horaInicio && a.horaFim);
  if (horario || comHora.length) {
    let ini = horario ? min(horario.de) : 24 * 60;
    let fim = horario ? min(horario.ate) : 0;
    for (const a of comHora) {
      ini = Math.min(ini, min(a.horaInicio));
      fim = Math.max(fim, min(a.horaFim), min(a.horaInicio) + 30);
    }
    let justoIni = Math.max(f.hIni, Math.floor(ini / 60));
    let justoFim = Math.min(f.hFim, Math.ceil(fim / 60));
    if (justoFim - justoIni < 8) justoFim = Math.min(f.hFim, justoIni + 8);
    if (justoFim - justoIni < 8) justoIni = Math.max(f.hIni, justoFim - 8);
    if (justoFim > justoIni) { hIni = justoIni; hFim = justoFim; }
  }
  const horas = [];
  for (let h = hIni; h < hFim; h++) horas.push(h);
  return { iniMin: hIni * 60, fimMin: hFim * 60, horas, faixas: regras.faixasDoDia(iso) };
}

let cacheVeiculos = null;
function veiculoDe(id) {
  if (!id) return null;
  if (!cacheVeiculos) cacheVeiculos = new Map(dados.veiculosAtivos().map((v) => [v.id, v]));
  if (!cacheVeiculos.has(id)) cacheVeiculos.set(id, dados.veiculoPorId(id));
  return cacheVeiculos.get(id);
}

/**
 * Um serviço pronto para desenhar: o estado em quatro rótulos, a forma do quando, os minutos no eixo e os sinais.
 * @returns {{a:object, id:string, chave:string, aproximado:boolean, iniMin:number, fimMin:number, atraso:object|null,
 *   ficouAberto:boolean, semCiente:boolean, semEquipe:boolean, ativo:boolean, cientes:object[], equipe:Set<string>,
 *   veiculo:object|null, carona:object|null}}
 */
function itemDoServico(a, agoraMs, hoje) {
  let iniMin;
  let fimMin;
  if (a.horaInicio) {
    iniMin = min(a.horaInicio);
    fimMin = a.horaFim ? min(a.horaFim) : iniMin + 60;
  } else {
    const h = regras.horarioDoDia(a.data);
    iniMin = h ? min(h.de) : 8 * 60;
    fimMin = h ? min(h.ate) : 18 * 60;
  }
  if (fimMin <= iniMin) fimMin = iniMin + 30;
  const ativo = regras.statusAtivo(a.status);
  const cientes = dados.cientesDe(a);
  const equipe = regras.expandirPessoas(a);
  return {
    a, id: a.id, chave: dados.statusSimples(a.status), aproximado: semHoraMarcada(a), iniMin, fimMin,
    atraso: regras.atrasoDe(a, agoraMs),
    ficouAberto: a.data < hoje && ativo,
    semCiente: ativo && cientes.some((p) => !p.ciente),
    semEquipe: dados.equipeDoServico(a).length === 0,
    ativo, cientes, equipe,
    veiculo: veiculoDe(dados.veiculoReservado(a)),
    carona: dados.carroDaCarona(a)
  };
}

/** Os serviços de um dia que a pessoa enxerga (como o feed de Hoje), sem cancelados, já como itens; com `area`, só os dela. */
function itensDoDia(iso, usuario, agoraMs, hoje, area) {
  return dados.agendamentosDoDia(iso)
    .filter((a) => a.status !== 'cancelado' && dados.visivelNoFeed(a, usuario) && passaNaArea(a, area))
    .map((a) => itemDoServico(a, agoraMs, hoje))
    .sort(porInicio);
}

let cachePessoas = null;
function pessoaDe(id) {
  if (!cachePessoas) cachePessoas = new Map(dados.usuariosAtivos().map((p) => [p.id, p]));
  if (!cachePessoas.has(id)) cachePessoas.set(id, dados.usuarioPorId(id));
  const p = cachePessoas.get(id);
  return p && !p.contaCompartilhada ? p : null;
}

/** Quem tem serviço no conjunto de itens, sem conta compartilhada, por nome. */
function pessoasDaVisao(iso, itens) {
  const ids = new Set();
  for (const it of itens) for (const id of it.equipe) ids.add(id);
  const saida = [];
  for (const id of ids) { const p = pessoaDe(id); if (p) saida.push(p); }
  return saida.sort(util.porNome);
}

/** regras.pessoasDeTurno menos quem tem serviço no dia. Não é regras.pessoasSemAviso (seção 3.7 da direção). */
function pessoasSemServico(iso, itens) {
  const ids = new Set();
  for (const it of itens) for (const id of it.equipe) ids.add(id);
  return regras.pessoasDeTurno(iso).filter((p) => !ids.has(p.id));
}

/** { id, nome, ordem } pelo setor principal, ou "Sem setor". */
function grupoDaPessoa(p) {
  const setor = p && Array.isArray(p.setores) ? p.setores[0] : null;
  const ordem = ORDEM_GRUPOS.indexOf(setor);
  if (ordem < 0) return { id: 'sem', nome: 'Sem setor', ordem: 99 };
  return { id: setor, nome: dados.setorPorId(setor).nome, ordem };
}

/** regras.lanes vira { porId:Map<id, raia>, total }. No celular a barra tem 44 px no mínimo, então o serviço curto pede mais tempo de raia. */
function raiasDe(itens) {
  const minimo = typeof window !== 'undefined' && window.innerWidth < LARGURA_CELULAR ? 50 : 15;
  const mapa = regras.lanes((itens || []).map((it) => ({
    id: it.id, horaInicio: util.minParaHora(it.iniMin), horaFim: util.minParaHora(Math.max(it.fimMin, it.iniMin + minimo))
  })));
  const porId = new Map();
  let total = 1;
  for (const [id, v] of mapa) { porId.set(id, v.lane); total = Math.max(total, v.lane + 1); }
  return { porId, total };
}

/** As linhas de "Por pessoa": [{ chave, grupo, pessoa, itens, raias }], na ordem dos grupos e do primeiro serviço. */
function linhasPorPessoa(modelo, filtro) {
  const pessoaId = filtro && filtro.pessoaId;
  let pessoas = modelo.pessoas;
  if (pessoaId) {
    pessoas = pessoas.filter((p) => p.id === pessoaId);
    if (!pessoas.length) { const p = pessoaDe(pessoaId); if (p) pessoas = [p]; }
  }
  const linhas = pessoas.map((p) => {
    const itens = modelo.itens.filter((it) => it.equipe.has(p.id));
    return { chave: p.id, grupo: grupoDaPessoa(p), pessoa: p, itens, raias: raiasDe(itens) };
  });
  const inicio = (l) => (l.itens.length ? l.itens[0].iniMin : 9999);
  linhas.sort((x, y) => x.grupo.ordem - y.grupo.ordem || inicio(x) - inicio(y) || util.porNome(x.pessoa, y.pessoa));
  if (!pessoaId) {
    const sem = modelo.itens.filter((it) => it.semEquipe);
    if (sem.length) linhas.push({ chave: 'sem-equipe', grupo: { id: 'sem-equipe', nome: '', ordem: 100 }, pessoa: null, itens: sem, raias: raiasDe(sem) });
  }
  return linhas;
}

/** As linhas de "Por carro": [{ chave, veiculo, itens, raias, total, indisponibilidades }], os cinco carros e "Sem carro". */
function linhasPorCarro(iso, modelo, filtro) {
  const porId = new Map(modelo.itens.map((it) => [it.id, it]));
  const pessoaId = filtro && filtro.pessoaId;
  const passa = (it) => !!it && (!pessoaId || it.equipe.has(pessoaId));
  const frota = dados.veiculosAtivos();
  const ativos = new Set(frota.map((v) => v.id));
  const linhas = frota.map((v) => {
    const rota = regras.rotaDoCarro(v.id, iso);
    const trechos = [];
    for (const t of rota) {
      const it = porId.get(t.agendamento.id);
      if (passa(it)) trechos.push(Object.assign({}, it, { posicao: t.posicao, equipeTexto: t.equipeTexto }));
    }
    const caronas = [];
    for (const c of regras.caronasDoCarro(v.id, iso)) {
      const it = porId.get(c.agendamento.id);
      if (passa(it)) caronas.push(Object.assign({}, it, { ehCarona: true, equipeTexto: c.equipeTexto }));
    }
    /* A carona entra na raia de baixo: as raias dela começam depois das dos trechos. */
    const r1 = raiasDe(trechos);
    const r2 = raiasDe(caronas);
    const base = trechos.length ? r1.total : 0;
    const raias = { porId: new Map(r1.porId), total: Math.max(1, base + (caronas.length ? r2.total : 0)) };
    for (const [id, raia] of r2.porId) raias.porId.set(id, base + raia);
    return {
      chave: v.id, veiculo: v, itens: trechos.concat(caronas), raias, total: modelo.filtro && modelo.filtro.area ? trechos.length : rota.length,
      caronas: caronas.length, indisponibilidades: dados.indisponibilidadesDoVeiculo(v.id, iso, iso)
    };
  });
  const sem = modelo.itens.filter((it) => passa(it) && !it.carona && !(it.veiculo && ativos.has(it.veiculo.id)));
  linhas.push({ chave: 'sem-carro', veiculo: null, itens: sem, raias: raiasDe(sem), total: sem.length, caronas: 0, indisponibilidades: [] });
  return linhas;
}

/** Contagem por estado de um conjunto de itens: { total, concluido, em_andamento, agendado, nao_realizado }. */
function contagensDe(itens) {
  const c = { total: 0, concluido: 0, em_andamento: 0, agendado: 0, nao_realizado: 0 };
  for (const it of itens || []) { c.total += 1; if (c[it.chave] != null) c[it.chave] += 1; }
  return c;
}

/** O serviço entra no filtro de estado? @param {object} item @param {string|null} foco */
function casaNoFoco(item, foco) {
  if (!foco) return true;
  if (foco === 'resolver') return !!item.atraso || item.ficouAberto || item.semCiente || (item.semEquipe && item.ativo);
  if (foco === 'ficou_aberto') return item.ficouAberto;
  if (foco === 'sem_ciente') return item.semCiente;
  return item.chave === foco;
}

/** O próximo dia em que a loja abre depois de `iso`, até 14 dias. */
function proximoDiaAberto(iso) {
  let d = util.addDias(iso, 1);
  for (let n = 0; n < 14 && regras.diaFechado(d); n++) d = util.addDias(d, 1);
  return d;
}

/** Os dias da semana que contém a data: segunda a sábado, e o domingo só quando tem serviço. */
function diasDaSemana(iso, usuario) {
  const seg = util.inicioSemana(iso);
  const dias = [];
  for (let i = 0; i < 6; i++) dias.push(util.addDias(seg, i));
  const dom = util.addDias(seg, 6);
  if (dados.agendamentosDoDia(dom).some((a) => a.status !== 'cancelado' && dados.visivelNoFeed(a, usuario))) dias.push(dom);
  return dias;
}

/**
 * As linhas de Para resolver do período (seção 3.7 e tabela da seção 5), cada uma { id, rotulo, titulo, unidade, itens }.
 * Em `sem_ciente`, `grupos` traz a lista por pessoa que deve o ciente; em `sem_servico`, `itens` são pessoas com `lugar`.
 * Linha vazia não entra. `modelo` precisa de { tempo, hoje, agoraMs, itensF, semServico, filtro } e, na semana, { dias }.
 */
function pendenciasDe(iso, modelo, usuario) {
  const { tempo, hoje, agoraMs } = modelo;
  const pessoaId = modelo.filtro && modelo.filtro.pessoaId;
  const area = (modelo.filtro && modelo.filtro.area) || '';
  const daPessoa = (it) => !pessoaId || it.equipe.has(pessoaId);
  const linhas = [];
  if (tempo === 'passado') return linhas;

  const dias = tempo === 'semana' ? modelo.dias : [iso];
  const contemHoje = dias.includes(hoje);
  const itensDe = (dia) => (dia === iso && tempo !== 'semana' ? modelo.itens : itensDoDia(dia, usuario, agoraMs, hoje, area)).filter(daPessoa);

  /* Atrasados: só existem para hoje. */
  if (contemHoje) {
    const atrasados = itensDe(hoje).filter((it) => it.atraso);
    if (atrasados.length) linhas.push({ id: 'atrasados', rotulo: 'Atrasados', titulo: 'Atrasados', unidade: 'servico', itens: atrasados });
  }

  /* De dias anteriores: a mesma lista da faixa Fechar o dia de Hoje. Na semana, só os dias da semana que já passaram. */
  if (tempo === 'hoje' || tempo === 'semana') {
    let abertos = regras.servicosParaFecharODia(hoje, { diasAtras: 7 }).filter((a) => a.data < hoje && dados.visivelNoFeed(a, usuario) && passaNaArea(a, area));
    if (tempo === 'semana') abertos = contemHoje || dias[dias.length - 1] < hoje ? dados.agendamentosEntre(dias[0], dias[dias.length - 1]).filter((a) => a.data < hoje && regras.statusAtivo(a.status) && dados.visivelNoFeed(a, usuario) && passaNaArea(a, area)) : [];
    const itens = abertos.map((a) => itemDoServico(a, agoraMs, hoje)).filter(daPessoa);
    if (itens.length) linhas.push({ id: 'anteriores', rotulo: 'De dias anteriores', titulo: 'De dias anteriores', unidade: 'servico', itens });
  }

  /* Sem ciente: hoje e amanhã (em Hoje), o próprio dia (dia futuro) ou de hoje até o fim da semana. */
  const diasCiente = tempo === 'hoje' ? [hoje, util.addDias(hoje, 1)] : tempo === 'futuro' ? [iso] : dias.filter((d) => d >= hoje);
  const semCiente = [];
  for (const dia of diasCiente) for (const it of itensDe(dia)) if (it.semCiente) semCiente.push(it);
  if (semCiente.length) {
    const porPessoa = new Map();
    for (const it of semCiente) {
      for (const c of it.cientes) {
        if (c.ciente) continue;
        if (!porPessoa.has(c.usuarioId)) porPessoa.set(c.usuarioId, { usuarioId: c.usuarioId, nome: c.nome, itens: [] });
        porPessoa.get(c.usuarioId).itens.push(it);
      }
    }
    const nHoje = semCiente.filter((it) => it.a.data === hoje).length;
    const nAmanha = semCiente.filter((it) => it.a.data === util.addDias(hoje, 1)).length;
    const partes = [];
    if (tempo === 'hoje') {
      if (nHoje) partes.push(nHoje + ' hoje');
      if (nAmanha) partes.push(nAmanha + ' amanhã');
    }
    linhas.push({
      id: 'sem_ciente', rotulo: 'Sem ciente', titulo: 'Sem ciente' + (partes.length ? ': ' + partes.join(', ') : ''), unidade: 'servico', itens: semCiente,
      grupos: Array.from(porPessoa.values()).sort((x, y) => String(x.nome).localeCompare(String(y.nome), 'pt-BR'))
    });
  }

  /* Sem equipe: serviços ativos sem ninguém. */
  const diasEquipe = tempo === 'semana' ? dias.filter((d) => d >= hoje) : [iso];
  const semEquipe = [];
  if (!pessoaId) for (const dia of diasEquipe) for (const it of itensDe(dia)) if (it.semEquipe && it.ativo) semEquipe.push(it);
  if (semEquipe.length) linhas.push({ id: 'sem_equipe', rotulo: 'Sem equipe', titulo: 'Sem equipe', unidade: 'servico', itens: semEquipe });

  /* Pessoas sem serviço: conta pessoas, fica separada e não entra no número. */
  if (tempo !== 'semana') {
    const presencas = dados.presencasDoDia(iso);
    const pessoas = (modelo.semServico || []).filter((p) => !pessoaId || p.id === pessoaId).map((p) => {
      const onde = tempo === 'hoje' ? regras.presencaEfetiva(p.id, iso, agoraMs, { usuario: p, agendamentos: modelo.itens.map((it) => it.a), presencas }) : null;
      return { pessoa: p, lugar: onde && onde.lugar !== 'servico' ? minusculaInicial(dados.nomeDoLugar(onde)) : '' };
    });
    if (pessoas.length) linhas.push({ id: 'sem_servico', rotulo: 'Pessoas sem serviço', titulo: 'Pessoas sem serviço', unidade: 'pessoa', itens: pessoas });
  }
  return linhas;
}

/** Os serviços distintos das linhas de serviço de Para resolver (a de pessoas não entra). */
function servicosParaResolver(pendencias) {
  const ids = new Set();
  for (const l of pendencias) if (l.unidade === 'servico') for (const it of l.itens) ids.add(it.id);
  return ids;
}

/** "2 atrasados, 2 de ontem, 3 sem ciente": as três maiores parcelas de Para resolver. */
function parcelasDeResolver(pendencias, hoje) {
  const ontem = util.addDias(hoje, -1);
  const texto = (l) => {
    const n = l.itens.length;
    if (l.id === 'atrasados') return util.plural(n, 'atrasado', 'atrasados');
    if (l.id === 'anteriores') return n + (l.itens.every((it) => it.a.data === ontem) ? ' de ontem' : ' de dias anteriores');
    if (l.id === 'sem_ciente') return n + ' sem ciente';
    return n + ' sem equipe';
  };
  return pendencias.filter((l) => l.unidade === 'servico')
    .map((l, i) => ({ l, i })).sort((x, y) => y.l.itens.length - x.l.itens.length || x.i - y.i)
    .slice(0, 3).map((x) => texto(x.l)).join(', ');
}

/** O motivo de não realizado mais comum de um conjunto de itens, pelo rótulo de dados.MOTIVOS_NAO_REALIZADO. */
function rotuloDoMotivo(a) {
  const m = a && a.motivoNaoRealizado;
  const opcao = m && m.opcao ? dados.MOTIVOS_NAO_REALIZADO.find((x) => x.id === m.opcao) : null;
  return opcao ? opcao.rotulo : 'Sem motivo';
}

/**
 * As quatro células do período (seção 3.3 e tabela da seção 5). Cada uma:
 * { chave, rotulo, valor, sufixo, marca, foco, eixo, tom, apoio:{texto, pessoas, carros, medidor}, aria }.
 * `foco` é o filtro de estado que o clique liga (null limpa o filtro); `eixo` troca a linha do tempo de eixo.
 */
function numerosDe(modelo, periodo, filtro) {
  const itens = modelo.itensF;
  const c = contagensDe(itens);
  const tempo = periodo.tempo;
  const pessoasDe = (lista) => pessoasDaVisao(modelo.iso, lista);
  const dica = 'Toque para filtrar a linha do tempo';
  const numeros = [];
  const por = (n) => numeros.push(Object.assign({ sufixo: '', foco: null, eixo: null, tom: '', apoio: {} }, n));
  const medidor = () => {
    const partes = [c.concluido + ' de ' + c.total];
    if (c.nao_realizado) partes.push(util.plural(c.nao_realizado, 'não realizado', 'não realizados'));
    return { texto: partes.join(', '), medidor: c };
  };
  const ariaFeito = 'Feito: ' + c.concluido + ' de ' + util.plural(c.total, 'serviço', 'serviços') + '. ' + c.em_andamento + ' em andamento, ' + c.agendado + ' a realizar, ' + c.nao_realizado + ' não realizado' + (c.nao_realizado === 1 ? '' : 's') + '.';
  const resolver = () => {
    const n = servicosParaResolver(modelo.pendencias).size;
    por({
      chave: 'resolver', rotulo: 'Para resolver', valor: n, marca: 'alerta', foco: 'resolver', tom: n ? 'erro' : '',
      apoio: { texto: n ? parcelasDeResolver(modelo.pendencias, modelo.hoje) : 'Nada pendente' },
      aria: 'Para resolver: ' + util.plural(n, 'serviço', 'serviços') + (n ? ', ' + parcelasDeResolver(modelo.pendencias, modelo.hoje) : '') + '. ' + dica
    });
  };

  if (tempo === 'hoje') {
    const emAndamento = itens.filter((it) => it.chave === 'em_andamento');
    const gente = pessoasDe(emAndamento);
    por({
      chave: 'agora', rotulo: 'Agora', valor: c.em_andamento, marca: 'em_andamento', foco: 'em_andamento',
      apoio: c.em_andamento ? { texto: util.plural(gente.length, 'pessoa em serviço', 'pessoas em serviço'), pessoas: gente } : { texto: 'Ninguém em serviço agora' },
      aria: 'Agora: ' + util.plural(c.em_andamento, 'serviço em andamento', 'serviços em andamento') + ', ' + util.plural(gente.length, 'pessoa', 'pessoas') + '. ' + dica
    });
    const aRealizar = itens.filter((it) => it.chave === 'agendado');
    const agoraMin = modelo.agoraMin;
    const marcados = aRealizar.filter((it) => !it.aproximado);
    const proximo = marcados.find((it) => it.iniMin >= agoraMin);
    const porPeriodo = aRealizar.find((it) => it.aproximado);
    let apoio = 'Nada mais para hoje';
    if (proximo) apoio = 'Próximo: ' + dados.rotuloQuando(proximo.a) + ', ' + dados.nomeDoServico(proximo.a);
    else if (porPeriodo) apoio = dados.rotuloQuando(porPeriodo.a) + ': ' + dados.nomeDoServico(porPeriodo.a);
    else if (marcados.length) apoio = 'Marcado para ' + dados.rotuloQuando(marcados[0].a) + ': ' + dados.nomeDoServico(marcados[0].a);
    por({
      chave: 'frente', rotulo: 'Pela frente', valor: c.agendado, marca: 'agendado', foco: 'agendado', apoio: { texto: apoio },
      aria: 'Pela frente: ' + util.plural(c.agendado, 'serviço a realizar', 'serviços a realizar') + '. ' + apoio + '. ' + dica
    });
    por({ chave: 'feito', rotulo: 'Feito', valor: c.concluido, marca: 'concluido', foco: 'concluido', apoio: medidor(), aria: ariaFeito + ' ' + dica });
    resolver();
  } else if (tempo === 'passado') {
    por({ chave: 'feito', rotulo: 'Feito', valor: c.concluido, marca: 'concluido', foco: 'concluido', apoio: medidor(), aria: ariaFeito + ' ' + dica });
    const naoFeitos = itens.filter((it) => it.chave === 'nao_realizado');
    const porMotivo = util.agrupar(naoFeitos, (it) => rotuloDoMotivo(it.a));
    let maisComum = '';
    for (const [rotulo, lista] of porMotivo) if (!maisComum || lista.length > porMotivo.get(maisComum).length) maisComum = rotulo;
    por({
      chave: 'nao_realizado', rotulo: 'Não realizado', valor: c.nao_realizado, marca: 'nao_realizado', foco: 'nao_realizado',
      apoio: { texto: c.nao_realizado ? maisComum : 'Nenhum neste dia' },
      aria: 'Não realizado: ' + util.plural(c.nao_realizado, 'serviço', 'serviços') + (maisComum ? ', motivo mais comum: ' + maisComum : '') + '. ' + dica
    });
    const abertos = itens.filter((it) => it.ficouAberto).length;
    por({
      chave: 'ficou_aberto', rotulo: 'Ficou aberto', valor: abertos, marca: 'alerta', foco: 'ficou_aberto', tom: abertos ? 'erro' : '',
      apoio: { texto: abertos ? 'Ninguém fechou' : 'Tudo fechado neste dia' },
      aria: 'Ficou aberto: ' + util.plural(abertos, 'serviço que ninguém fechou', 'serviços que ninguém fechou') + '. ' + dica
    });
    const carros = new Set(itens.map((it) => (it.veiculo ? it.veiculo.id : it.carona ? it.carona.id : null)).filter(Boolean));
    const apoioDia = util.plural(pessoasDe(itens).length, 'pessoa', 'pessoas') + ', ' + util.plural(carros.size, 'carro', 'carros');
    por({ chave: 'dia', rotulo: 'No dia', valor: c.total, marca: 'calendario', apoio: { texto: apoioDia }, aria: 'No dia: ' + util.plural(c.total, 'serviço', 'serviços') + ', ' + apoioDia + '. Toque para tirar o filtro' });
  } else if (tempo === 'futuro') {
    const primeiroMarcado = itens.find((it) => !it.aproximado);
    const primeiro = itens.find((it) => dados.quandoDe(it.a) === 'primeiro_horario') || itens[0];
    const apoioAg = !itens.length ? 'Nada agendado' : primeiroMarcado && (!primeiro || primeiroMarcado.iniMin <= primeiro.iniMin || dados.quandoDe(primeiro.a) !== 'primeiro_horario')
      ? 'Primeiro às ' + primeiroMarcado.a.horaInicio
      : 'Começa: ' + minusculaInicial(dados.rotuloQuando(primeiro.a));
    por({
      chave: 'agendados', rotulo: 'Agendados', valor: c.total, marca: 'agendado', foco: 'agendado', apoio: { texto: apoioAg },
      aria: 'Agendados: ' + util.plural(c.total, 'serviço', 'serviços') + '. ' + apoioAg + '. ' + dica
    });
    const gente = pessoasDe(itens);
    por({
      chave: 'pessoas', rotulo: 'Pessoas', valor: gente.length, marca: 'usuarios', eixo: 'pessoa',
      apoio: gente.length ? { texto: '', pessoas: gente } : { texto: 'Ninguém com serviço' },
      aria: 'Pessoas: ' + util.plural(gente.length, 'pessoa com serviço', 'pessoas com serviço') + '. Toque para ver a linha do tempo por pessoa'
    });
    const frota = dados.veiculosAtivos();
    const emUso = frota.filter((v) => itens.some((it) => (it.veiculo && it.veiculo.id === v.id) || (it.carona && it.carona.id === v.id)));
    por({
      chave: 'carros', rotulo: 'Carros', valor: emUso.length, sufixo: ' de ' + frota.length, marca: 'carro', eixo: 'carro',
      apoio: emUso.length ? { texto: '', carros: emUso } : { texto: 'Nenhum carro reservado' },
      aria: 'Carros: ' + emUso.length + ' de ' + frota.length + ' em uso. Toque para ver a linha do tempo por carro'
    });
    const semCiente = itens.filter((it) => it.semCiente);
    const nomes = util.unicos([].concat(...semCiente.map((it) => it.cientes.filter((p) => !p.ciente).map((p) => p.nome))));
    por({
      chave: 'sem_ciente', rotulo: 'Sem ciente', valor: semCiente.length, marca: 'ciente', foco: 'sem_ciente',
      apoio: { texto: semCiente.length ? 'Falta: ' + dados.juntarNomes(nomes) : 'Todo mundo ciente' },
      aria: 'Sem ciente: ' + util.plural(semCiente.length, 'serviço', 'serviços') + (nomes.length ? '. Falta ' + dados.juntarNomes(nomes) : '') + '. ' + dica
    });
  } else {
    const porDia = util.agrupar(itens, (it) => it.a.data);
    let cheio = '';
    for (const [dia, lista] of porDia) if (!cheio || lista.length > porDia.get(cheio).length) cheio = dia;
    const apoioSem = cheio ? 'Mais cheio: ' + util.DIAS_ABR[util.diaSemana(cheio)] + ' ' + util.dataDe(cheio).getDate() + ', com ' + porDia.get(cheio).length : 'Nada agendado';
    por({ chave: 'semana', rotulo: 'Na semana', valor: c.total, marca: 'calendario', apoio: { texto: apoioSem }, aria: 'Na semana: ' + util.plural(c.total, 'serviço', 'serviços') + '. ' + apoioSem + '. Toque para tirar o filtro' });
    por({ chave: 'feito', rotulo: 'Feito', valor: c.concluido, marca: 'concluido', foco: 'concluido', apoio: medidor(), aria: ariaFeito + ' ' + dica });
    const frente = itens.filter((it) => it.chave === 'agendado' && it.a.data >= modelo.hoje);
    const deHoje = frente.filter((it) => it.a.data === modelo.hoje).length;
    const apoioFrente = !frente.length ? 'Nada mais na semana' : deHoje ? deHoje + ' hoje, ' + (frente.length - deHoje) + ' nos próximos dias' : 'Nos próximos dias';
    por({
      chave: 'frente', rotulo: 'Pela frente', valor: frente.length, marca: 'agendado', foco: 'agendado', apoio: { texto: apoioFrente },
      aria: 'Pela frente: ' + util.plural(frente.length, 'serviço a realizar', 'serviços a realizar') + ' de hoje em diante. ' + dica
    });
    resolver();
  }
  return numeros;
}

/**
 * Uma leitura só do dia, sem DOM. Exportada para conferir no console.
 * @param {string} iso @param {object} [usuario] padrão: sessão @param {number} [agoraMs] padrão: agora
 * @param {{pessoaId?:string|null, area?:string}} [filtro] filtro de pessoa: os números e as pendências contam só os serviços
 *   dela; `area` (id de setor) deixa só os serviços daquela área, e é ignorada quando o período não tem serviço dela
 * @returns {{ iso:string, hoje:string, tempo:'passado'|'hoje'|'futuro', eixo:{iniMin:number, fimMin:number, horas:number[], faixas:object[]},
 *   itens:object[], itensF:object[], pessoas:object[], semServico:object[], numeros:object[], pendencias:object[],
 *   fechado:object|null, agoraMs:number, agoraMin:number, areas:string[], area:string }}
 */
export function dadosDaVisao(iso, usuario, agoraMs, filtro) {
  const u = usuario || dados.sessao.usuario();
  const agora = agoraMs == null ? Date.now() : agoraMs;
  const d = new Date(agora);
  const hoje = util.isoDe(d);
  const dia = util.dataValida(iso) ? iso : hoje;
  cacheVeiculos = null;
  cachePessoas = null;
  const tempo = dia < hoje ? 'passado' : dia > hoje ? 'futuro' : 'hoje';
  const todos = itensDoDia(dia, u, agora, hoje);
  const areas = areasDosItens(todos);
  const f = Object.assign({}, filtro || {});
  f.area = f.area && areas.includes(f.area) ? f.area : '';
  const itens = f.area ? todos.filter((it) => passaNaArea(it.a, f.area)) : todos;
  const modelo = {
    iso: dia, hoje, tempo, agoraMs: agora, agoraMin: d.getHours() * 60 + d.getMinutes(), filtro: f,
    eixo: eixoDoDia(dia, itens.map((it) => it.a)),
    itens,
    itensF: f.pessoaId ? itens.filter((it) => it.equipe.has(f.pessoaId)) : itens,
    pessoas: pessoasDaVisao(dia, itens),
    semServico: pessoasSemServico(dia, itens).filter((p) => !f.area || (p.setores || []).includes(f.area)),
    fechado: regras.motivoDiaFechado(dia),
    areas, area: f.area
  };
  modelo.pendencias = pendenciasDe(dia, modelo, u);
  modelo.numeros = numerosDe(modelo, { modo: 'dia', data: dia, tempo, hoje }, f);
  return modelo;
}

/**
 * A semana que contém a data: dias, serviços por dia e por status, carga por pessoa, frota.
 * @param {string} iso @param {object} [usuario] padrão: sessão @param {number} [agoraMs] @param {{pessoaId?:string|null, area?:string}} [filtro]
 * @returns {{ iso:string, hoje:string, tempo:'semana', dias:string[], itens:object[], itensF:object[], pessoas:object[],
 *   porDia:{iso:string, total:number, contagens:object}[], carga:object[], frota:object[], numeros:object[], pendencias:object[],
 *   areas:string[], area:string }}
 */
export function dadosDaSemana(iso, usuario, agoraMs, filtro) {
  const u = usuario || dados.sessao.usuario();
  const agora = agoraMs == null ? Date.now() : agoraMs;
  const d = new Date(agora);
  const hoje = util.isoDe(d);
  const base = util.dataValida(iso) ? iso : hoje;
  cacheVeiculos = null;
  cachePessoas = null;
  const dias = diasDaSemana(base, u);
  const todos = [];
  for (const dia of dias) todos.push(...itensDoDia(dia, u, agora, hoje));
  const areas = areasDosItens(todos);
  const f = Object.assign({}, filtro || {});
  f.area = f.area && areas.includes(f.area) ? f.area : '';
  const itens = f.area ? todos.filter((it) => passaNaArea(it.a, f.area)) : todos;
  const itensF = f.pessoaId ? itens.filter((it) => it.equipe.has(f.pessoaId)) : itens;

  /* G1: por dia e por estado. Em dia que já passou, o que continua ativo vira "Ficou aberto". */
  const porDia = dias.map((dia) => {
    const contagens = { concluido: 0, em_andamento: 0, agendado: 0, aberto: 0, nao_realizado: 0 };
    let total = 0;
    for (const it of itensF) {
      if (it.a.data !== dia) continue;
      total += 1;
      contagens[it.ficouAberto ? 'aberto' : it.chave] += 1;
    }
    return { iso: dia, total, contagens };
  });

  /* G2: horas agendadas por pessoa, separadas em feito e a fazer, contra a jornada da semana. */
  const carga = pessoasDaVisao(base, itens).map((p) => {
    let feitoMin = 0;
    let fazerMin = 0;
    let servicos = 0;
    for (const it of itens) {
      if (!it.equipe.has(p.id) || it.chave === 'nao_realizado') continue;
      servicos += 1;
      if (it.chave === 'concluido') feitoMin += regras.duracaoMin(it.a); else fazerMin += regras.duracaoMin(it.a);
    }
    let jornadaMin = 0;
    for (const dia of dias) for (const faixa of regras.faixasEscalaDoDia(p, dia)) jornadaMin += Math.max(0, min(faixa.ate) - min(faixa.de));
    return { pessoa: p, feitoMin, fazerMin, totalMin: feitoMin + fazerMin, jornadaMin, servicos };
  }).filter((x) => x.servicos > 0).sort((x, y) => y.totalMin - x.totalMin || util.porNome(x.pessoa, y.pessoa));

  /* G4: trechos por carro por dia, caronas e dia inteiro fora. */
  const frota = dados.veiculosAtivos().map((v) => {
    let total = 0;
    const porCarro = dias.map((dia) => {
      const n = regras.rotaDoCarro(v.id, dia).filter((t) => passaNaArea(t.agendamento, f.area)).length;
      total += n;
      const expediente = regras.horarioDoDia(dia);
      const fora = !!expediente && dados.indisponibilidadesDoVeiculo(v.id, dia, dia).some((i) => i.de <= dia + 'T' + expediente.de && i.ate >= dia + 'T' + expediente.ate);
      return { iso: dia, n, caronas: regras.caronasDoCarro(v.id, dia).filter((c) => passaNaArea(c.agendamento, f.area)).length, fora };
    });
    return { veiculo: v, dias: porCarro, total };
  });

  const modelo = {
    iso: base, hoje, tempo: 'semana', agoraMs: agora, agoraMin: d.getHours() * 60 + d.getMinutes(), filtro: f,
    dias, itens, itensF, pessoas: pessoasDaVisao(base, itens), semServico: [], porDia, carga, frota, areas, area: f.area
  };
  modelo.pendencias = pendenciasDe(base, modelo, u);
  modelo.numeros = numerosDe(modelo, { modo: 'semana', data: base, tempo: 'semana', hoje }, f);
  return modelo;
}

/* ================================================================== */
/* HTML: controles, filtros e números                                  */
/* ================================================================== */

/** "14 a 19 de dez", ou "28 de dez a 2 de jan" quando a semana vira o mês. */
function rotuloDaSemana(iso) {
  const seg = util.dataDe(util.inicioSemana(iso));
  const sab = util.dataDe(util.addDias(util.inicioSemana(iso), 5));
  if (seg.getMonth() === sab.getMonth()) return seg.getDate() + ' a ' + sab.getDate() + ' de ' + util.MESES_ABR[sab.getMonth()];
  return seg.getDate() + ' de ' + util.MESES_ABR[seg.getMonth()] + ' a ' + sab.getDate() + ' de ' + util.MESES_ABR[sab.getMonth()];
}

/** O período: o segmento Ontem, Hoje, Amanhã, Esta semana e o navegador de data (ou "Outro dia", no celular). */
function controlesHTML(periodo) {
  const { modo, data, hoje } = periodo;
  const semana = modo === 'semana';
  const estaSemana = semana && util.inicioSemana(data) === util.inicioSemana(hoje);
  const atalho = (valor, rotulo, ligado) => '<button type="button" class="geral-periodo" id="geral-c-' + valor + '" data-acao="geral-periodo" data-valor="' + valor +
    '" aria-pressed="' + (ligado ? 'true' : 'false') + '">' + esc(rotulo) + '</button>';
  const ontem = util.addDias(hoje, -1);
  const amanha = util.addDias(hoje, 1);
  const rotulo = semana ? rotuloDaSemana(data) : util.fmtDataMedia(data);
  const outro = semana ? !estaSemana : ![ontem, hoje, amanha].includes(data);
  return '<div class="geral-controles">' +
    '<div class="geral-seg" role="group" aria-label="Período">' +
      atalho('ontem', 'Ontem', !semana && data === ontem) +
      atalho('hoje', 'Hoje', !semana && data === hoje) +
      atalho('amanha', 'Amanhã', !semana && data === amanha) +
      atalho('semana', 'Esta semana', estaSemana) +
      '<button type="button" class="geral-periodo geral-outro-dia" id="geral-c-outro" data-acao="geral-data" aria-pressed="' + (outro ? 'true' : 'false') +
        '" aria-label="' + esc(outro ? rotulo + '. Ir para outra data' : 'Ir para outra data') + '">' + icone('calendario', 16) + '<span>' + esc(outro ? rotulo : 'Outro dia') + '</span></button>' +
    '</div>' +
    '<div class="geral-nav-data">' +
      '<button type="button" class="btn-icone" id="geral-c-anterior" data-acao="geral-anterior" aria-label="' + (semana ? 'Semana anterior' : 'Dia anterior') + '">' + icone('voltar', 20) + '</button>' +
      '<button type="button" class="geral-data-rotulo" id="geral-c-data" data-acao="geral-data" aria-label="' + esc(rotulo + '. Ir para uma data') + '" title="Ir para uma data">' + esc(rotulo) + '</button>' +
      '<button type="button" class="btn-icone" id="geral-c-seguinte" data-acao="geral-seguinte" aria-label="' + (semana ? 'Semana seguinte' : 'Dia seguinte') + '">' + icone('direita', 20) + '</button>' +
    '</div></div>';
}

/**
 * O filtro de área (16/12/2026): "Todas" e um botão por setor que tem serviço no período, com o nome curto do setor
 * ("Móveis", "Entrega"). Sem serviço nenhum no período, não aparece.
 * @param {string[]} areas @param {string} area a ligada, ou ''
 */
function areasHTML(areas, area) {
  if (!areas || !areas.length) return '';
  const botao = (valor, rotulo) => '<button type="button" id="geral-a-' + esc(valor || 'todas') + '" data-acao="geral-area" data-valor="' + esc(valor) +
    '" aria-pressed="' + ((area || '') === valor ? 'true' : 'false') + '">' + esc(rotulo) + '</button>';
  return '<div class="geral-areas"><span class="geral-areas-rotulo" id="geral-areas-rotulo">Área</span>' +
    '<div class="geral-seg geral-seg-area" role="group" aria-labelledby="geral-areas-rotulo">' +
      botao('', 'Todas') + areas.map((id) => botao(id, dados.setorPorId(id).nome.split(' e ')[0])).join('') +
    '</div></div>';
}

/** Os chips "Só Ryan" e "Em andamento", cada um com o x que tira o filtro. Vazio sem filtro. */
function chipsDeFiltroHTML(filtro) {
  const chips = [];
  const chip = (valor, texto) => '<button type="button" class="geral-chip" id="geral-f-' + valor + '" data-acao="geral-tirar-filtro" data-valor="' + valor +
    '" aria-label="' + esc(texto + '. Tirar o filtro') + '"><span>' + esc(texto) + '</span>' + icone('x', 14) + '</button>';
  if (filtro.pessoaId) {
    const p = pessoaDe(filtro.pessoaId);
    chips.push(chip('pessoa', 'Só ' + (p ? dados.nomeNaEquipe(p) : 'uma pessoa')));
  }
  if (filtro.foco) chips.push(chip('foco', ROTULO_FOCO[filtro.foco] || 'Filtro'));
  return chips.length ? '<div class="geral-filtros" role="group" aria-label="Filtros ligados">' + chips.join('') + '</div>' : '';
}

/** A marca de 12 px de um estado (anel, play, check, x), do alerta e dos rótulos sem estado. */
function marcaHTML(tipo) {
  if (tipo === 'agendado') return '<span class="geral-marca geral-m-agendado" aria-hidden="true"><i></i></span>';
  if (tipo === 'ciente') return '<span class="geral-marca geral-m-ciente" aria-hidden="true"><i></i></span>';
  const nomes = { em_andamento: 'play', concluido: 'check', nao_realizado: 'x', alerta: 'alerta', aberto: 'alerta', calendario: 'calendario', usuarios: 'usuarios', carro: 'carro' };
  return '<span class="geral-marca geral-m-' + esc(tipo) + '" aria-hidden="true">' + icone(nomes[tipo] || 'info', 12) + '</span>';
}

/** O círculo de 16 px com a inicial do carro: cheio quando o serviço vai no carro, tracejado quando vai de carona. */
function circuloCarroHTML(veiculo, carona) {
  if (!veiculo) return '';
  return '<span class="geral-carro ' + util.classeCarro(veiculo) + (carona ? ' geral-carro-carona' : '') + '" aria-hidden="true">' + esc(inicialDoVeiculo(veiculo)) + '</span>';
}

/** Pilha de avatares de 24 px, até `maximo`. */
function avataresHTML(pessoas, maximo) {
  const lista = (pessoas || []).slice(0, maximo || 5);
  return lista.length ? '<span class="avatares geral-avatares">' + lista.map((p) => ui.avatar(p, { tamanho: 'pq' })).join('') + '</span>' : '';
}

/** G3, o medidor do dia: uma barra de 8 px com um segmento por estado, na ordem concluído, em andamento, a realizar, não realizado. */
function medidorHTML(contagens) {
  const c = contagens || {};
  if (!c.total) return '<span class="geral-medidor geral-medidor-vazio" aria-hidden="true"></span>';
  return '<span class="geral-medidor" aria-hidden="true">' +
    ESTADOS.filter((e) => c[e] > 0).map((e) => '<i class="geral-p-' + e + '" style="flex-grow:' + c[e] + '"></i>').join('') + '</span>';
}

/** A faixa dos quatro números. Cada célula é um botão: filtra a linha do tempo, limpa o filtro ou troca o eixo. */
function numerosHTML(numeros, foco) {
  return '<div class="geral-numeros" role="group" aria-label="Números do período">' + numeros.map((n) => {
    const ligado = !!n.foco && n.foco === foco;
    const apoio = n.apoio || {};
    return '<button type="button" class="geral-numero" id="geral-n-' + esc(n.chave) + '" data-acao="geral-foco" data-valor="' + esc(n.foco || '') + '"' +
      (n.eixo ? ' data-eixo="' + esc(n.eixo) + '"' : '') + (n.valor ? '' : ' data-zero') + (n.tom ? ' data-tom="' + esc(n.tom) + '"' : '') +
      (n.foco ? ' aria-pressed="' + (ligado ? 'true' : 'false') + '"' : '') + ' aria-label="' + esc(n.aria || n.rotulo) + '">' +
      '<span class="geral-numero-rotulo">' + marcaHTML(n.marca) + '<span>' + esc(n.rotulo) + '</span></span>' +
      '<span class="geral-numero-valor">' + esc(n.valor) + (n.sufixo ? '<small>' + esc(n.sufixo) + '</small>' : '') + '</span>' +
      '<span class="geral-numero-apoio">' +
        (apoio.medidor ? medidorHTML(apoio.medidor) : '') +
        avataresHTML(apoio.pessoas, 5) +
        (apoio.carros ? '<span class="geral-carros">' + apoio.carros.map((v) => circuloCarroHTML(v, false)).join('') + '</span>' : '') +
        (apoio.texto ? '<span class="geral-numero-texto">' + esc(apoio.texto) + '</span>' : '') +
      '</span></button>';
  }).join('') + '</div>';
}

/* ================================================================== */
/* HTML: a linha do tempo de todos                                     */
/* ================================================================== */

/** "Eder e Ryan", com o texto livre de quem não é do cadastro no fim. Vazio sem ninguém. */
function equipeTextoDe(item) {
  const nomes = item.cientes.map((c) => c.nome);
  const texto = String(item.a.responsavelTexto || '').trim();
  if (texto) nomes.push(texto);
  return dados.juntarNomes(nomes);
}

/** "no Bongô", "carona na 02", "carro strada" ou vazio. */
function carroTextoDe(item) {
  if (item.carona) return dados.textoDaCarona(item.a);
  if (item.veiculo) return noCarro(nomeDoVeiculo(item.veiculo));
  const texto = String(item.a.veiculoTexto || '').trim();
  return texto ? 'carro ' + texto : '';
}

/** "08:30 às 10:00" para hora marcada; "manhã", "depois das 17:30" para período. */
function quandoTextoDe(item) {
  if (!item.aproximado) return util.fmtIntervalo(item.a.horaInicio, item.a.horaFim);
  return minusculaInicial(dados.rotuloQuando(item.a)) || 'sem hora';
}

/** O estado por extenso, com os sinais: "em andamento, atrasado 25 min", "a realizar, falta ciente de Ryan". */
function estadoTextoDe(item) {
  const partes = [minusculaInicial(dados.rotuloSimples(item.a.status))];
  if (item.atraso) partes.push((item.atraso.tipo === 'fim' ? 'passou ' + util.fmtDuracao(item.atraso.minutos) + ' do fim' : 'início atrasado ' + util.fmtDuracao(item.atraso.minutos)));
  if (item.ficouAberto) partes.push('ficou aberto');
  if (item.semCiente) partes.push('falta ciente de ' + dados.juntarNomes(item.cientes.filter((c) => !c.ciente).map((c) => c.nome)));
  return partes.join(', ');
}

/**
 * A frase inteira de um serviço, para o aria-label da barra: "Instalação de trilhos, 08:30 às 10:00, Larissa Pacheco,
 * Ed. Mirante do Atlântico e mais 2 locais, no Bongô, com Eder e Ryan, concluído".
 */
function textoDaBarra(item) {
  const a = item.a;
  const locais = dados.paradasDe(a).map((p) => p.localTexto).filter(Boolean);
  const equipe = equipeTextoDe(item);
  return [
    (item.ehCarona ? 'Carona: ' : '') + dados.nomeDoServico(a),
    quandoTextoDe(item),
    dados.nomeDoCliente(a),
    locais.length ? locais[0] + (locais.length > 1 ? ' e mais ' + util.plural(locais.length - 1, 'local', 'locais') : '') : '',
    carroTextoDe(item),
    equipe ? 'com ' + equipe : 'sem equipe',
    estadoTextoDe(item)
  ].filter(Boolean).join(', ');
}

/** 'geral-p-agendado geral-s-atrasado geral-s-sem-ciente': a pintura do estado e os sinais por cima dela. */
function classesDaPintura(item) {
  const cls = ['geral-p-' + item.chave];
  if (item.atraso || item.ficouAberto) cls.push('geral-s-atrasado');
  if (item.semCiente) cls.push('geral-s-sem-ciente');
  return cls.join(' ');
}

/** A marca do item: a do estado, ou o alerta quando há atraso ou o serviço ficou aberto. */
const marcaDoItem = (item) => marcaHTML(item.atraso || item.ficouAberto ? 'alerta' : item.chave);

/** Posição no eixo em porcentagem, presa aos limites: { left, width }. */
function posicaoNoEixo(iniMin, fimMin, eixo) {
  const total = eixo.fimMin - eixo.iniMin;
  const ini = util.clamp(iniMin, eixo.iniMin, eixo.fimMin);
  const fim = util.clamp(fimMin, ini, eixo.fimMin);
  const p = (v) => Math.round((v / total) * 100000) / 1000;
  return { left: p(ini - eixo.iniMin), width: p(fim - ini) };
}

/**
 * Uma barra: bloco (hora marcada) ou fita (período), com a pintura, os sinais, o rótulo e o aria-label.
 * @param {object} item @param {object} eixo @param {number} raia
 * @param {{linha:string, porCarro:boolean, foco:string|null, semEquipe:boolean}} contexto
 */
function barraHTML(item, eixo, raia, contexto) {
  const a = item.a;
  const pos = posicaoNoEixo(item.iniMin, item.fimMin, eixo);
  const fora = !casaNoFoco(item, contexto.foco);
  const servico = (item.ehCarona ? 'Carona: ' : '') + dados.nomeDoServico(a);
  const quando = item.aproximado ? dados.rotuloQuando(a) : '';
  let apoio;
  if (contexto.porCarro) apoio = item.equipeTexto || equipeTextoDe(item);
  else if (contexto.semEquipe) apoio = String(a.responsavelTexto || '').trim() || dados.nomeDoCliente(a) || dados.localDe(a);
  else apoio = dados.nomeDoCliente(a) || dados.localDe(a);
  const carro = contexto.porCarro
    ? (item.ehCarona ? '<span class="geral-carro geral-carro-carona ' + util.classeCarro(item.carona) + '" aria-hidden="true">' + esc(inicialDoVeiculo(item.carona)) + '</span>' : '')
    : circuloCarroHTML(item.carona || item.veiculo, !!item.carona);
  const rotulo = marcaDoItem(item) +
    (contexto.porCarro && item.posicao ? '<span class="geral-b-num" aria-hidden="true">' + item.posicao + '</span>' : '') +
    '<span class="geral-b-txt">' + (quando ? '<b class="geral-b-quando">' + esc(quando) + '</b> ' : '') +
      '<span class="geral-b-serv">' + esc(servico) + '</span>' + (apoio ? '<span class="geral-b-cli"> · ' + esc(apoio) + '</span>' : '') + '</span>' +
    carro;
  const folga = item.aproximado && contexto.folga ? contexto.folga : null;
  return '<button type="button" class="geral-barra ' + (item.aproximado ? 'geral-fita ' : 'geral-bloco ') + (folga && folga.direita ? 'geral-fita-dir ' : '') + classesDaPintura(item) + (fora ? ' geral-fora' : '') +
    '" id="geral-b-' + esc(contexto.linha) + '-' + esc(item.id) + '" data-acao="geral-abrir" data-id="' + esc(item.id) + '" data-dica' + (fora ? ' tabindex="-1"' : '') +
    ' style="left:' + pos.left + '%;width:' + pos.width + '%;--i:' + raia + (folga && folga.fator > 1 ? ';--folga:' + folga.fator : '') + '" aria-label="' + esc(textoDaBarra(item)) + '">' +
    '<span class="geral-b-corpo">' +
      (item.aproximado ? '<span class="geral-b-area"><span class="geral-b-rotulo">' + rotulo + '</span></span><span class="geral-b-faixa"></span>' : rotulo) +
    '</span></button>';
}

/**
 * Quanto o rótulo de cada fita pode passar da própria fita. O texto do período fica em cima, direto na superfície, e
 * por isso pode correr sobre o trecho livre da mesma raia: até o começo da barra seguinte (ou o fim do eixo). Fita no
 * fim do dia ("Depois das 17:30"), sem espaço à direita, ancora o rótulo pela direita e corre para a esquerda. Entre
 * um rótulo que corre para a direita e outro que corre para a esquerda, o vão é dividido ao meio.
 * @param {object[]} itens @param {Map<string, number>} raias @param {{iniMin:number, fimMin:number}} eixo
 * @returns {Map<string, {fator:number, direita:boolean}>} fator é a largura do rótulo em fitas (1 é a própria fita)
 */
function folgasDasFitas(itens, raias, eixo) {
  const porRaia = new Map();
  for (const it of itens || []) {
    const r = raias.get(it.id) || 0;
    if (!porRaia.has(r)) porRaia.set(r, []);
    porRaia.get(r).push(it);
  }
  const corta = (v) => util.clamp(v, eixo.iniMin, eixo.fimMin);
  const saida = new Map();
  for (const lista of porRaia.values()) {
    const geo = lista.slice().sort(porInicio).map((it) => {
      const ini = corta(it.iniMin);
      return { it, ini, fim: Math.max(corta(it.fimMin), ini) };
    });
    const lado = geo.map((g, i) => {
      if (!g.it.aproximado) return null;
      const direita = (i + 1 < geo.length ? geo[i + 1].ini : eixo.fimMin) - g.ini;
      const esquerda = g.fim - (i > 0 ? geo[i - 1].fim : eixo.iniMin);
      return direita < 240 && esquerda > direita ? 'dir' : 'esq';
    });
    geo.forEach((g, i) => {
      const largura = g.fim - g.ini;
      if (!lado[i] || largura <= 0) return;
      let livre;
      if (lado[i] === 'esq') {
        let limite = i + 1 < geo.length ? geo[i + 1].ini : eixo.fimMin;
        if (i + 1 < geo.length && lado[i + 1] === 'dir') limite = (g.fim + geo[i + 1].ini) / 2;
        livre = limite - g.ini;
      } else {
        let limite = i > 0 ? geo[i - 1].fim : eixo.iniMin;
        if (i > 0 && lado[i - 1] === 'esq') limite = (geo[i - 1].fim + g.ini) / 2;
        livre = g.fim - limite;
      }
      saida.set(g.it.id, { fator: Math.max(1, Math.round((livre / largura) * 1000) / 1000), direita: lado[i] === 'dir' });
    });
  }
  return saida;
}

/** As duas amostras da forma do quando: bloco é hora marcada, fita é período. */
const formaDaLegendaHTML = () => '<span class="geral-leg-item geral-leg-forma"><i class="geral-leg-amostra geral-p-agendado"></i>Hora marcada</span>' +
  '<span class="geral-leg-item geral-leg-forma"><i class="geral-leg-fita geral-p-agendado"></i>Período</span>';

/** A legenda de 28 px: os quatro estados, e depois a forma do quando, o tracejado do ciente e o círculo da carona. */
function legendaHTML() {
  const estado = (chave) => '<span class="geral-leg-item"><i class="geral-leg-amostra geral-p-' + chave + '">' + marcaHTML(chave) + '</i>' + esc(ROTULO_ESTADO[chave]) + '</span>';
  return '<div class="geral-legenda" aria-hidden="true">' +
    estado('agendado') + estado('em_andamento') + estado('concluido') + estado('nao_realizado') +
    '<span class="geral-leg-fio"></span>' +
    formaDaLegendaHTML() +
    '<span class="geral-leg-item"><i class="geral-leg-amostra geral-p-agendado geral-s-sem-ciente"></i>Falta ciente</span>' +
    '<span class="geral-leg-item"><i class="geral-carro geral-carro-carona"></i>Carona</span>' +
    '</div>';
}

/** O cabeçalho da linha do tempo: título e data, o segmento Por pessoa | Por carro e "Ver como lista". */
function cabecalhoDaLinhaHTML(titulo, subtitulo, eixo, nota, comLista, comDesenho) {
  const seg = (valor, rotulo) => '<button type="button" id="geral-e-' + valor + '" data-acao="geral-eixo" data-valor="' + valor + '" aria-pressed="' + (eixo === valor ? 'true' : 'false') + '">' + rotulo + '</button>';
  return '<header class="geral-tl-cab' + (comDesenho ? ' geral-tl-cab-desenho' : '') + '">' +
    '<div class="geral-tl-titulo"><h2>' + esc(titulo) + '</h2><span>' + esc(subtitulo) + '</span>' + (nota ? '<span class="geral-tl-nota">' + esc(nota) + '</span>' : '') + '</div>' +
    '<div class="geral-seg geral-seg-eixo" role="group" aria-label="Linhas">' + seg('pessoa', 'Por pessoa') + seg('carro', 'Por carro') + '</div>' +
    /* Entre 1280 e 1439 px a legenda inteira não cabe em uma linha: as duas amostras de forma sobem para cá, no lugar da data. */
    (comDesenho ? '<div class="geral-tl-forma" aria-hidden="true">' + formaDaLegendaHTML() + '</div>' : '') +
    (comLista ? '<button type="button" class="geral-link geral-tl-lista" id="geral-lista" data-acao="geral-lista" aria-pressed="' + (estadoTela.lista ? 'true' : 'false') + '">' + (estadoTela.lista ? 'Ver o desenho' : 'Ver como lista') + '</button>' : '') +
    '</header>';
}

/** A célula de nome de uma linha: a pessoa (botão que filtra), o carro, "Sem equipe" ou "Sem carro". */
function nomeDaLinhaHTML(linha, porCarro, filtro) {
  if (porCarro) {
    if (!linha.veiculo) {
      return '<div class="geral-tl-nome geral-tl-nome-carro"><span class="geral-tl-nome-txt">Sem carro</span><small>' +
        esc(linha.itens.length ? util.plural(linha.itens.length, 'serviço', 'serviços') : 'Nenhum') + '</small></div>';
    }
    const conta = linha.total ? util.plural(linha.total, 'serviço', 'serviços') : linha.caronas ? 'Só carona' : 'Livre';
    return '<div class="geral-tl-nome geral-tl-nome-carro">' + ui.chipCarro(linha.veiculo) + '<small>' + esc(conta) + '</small></div>';
  }
  if (!linha.pessoa) {
    return '<div class="geral-tl-nome"><span class="geral-avatar-vazio" aria-hidden="true"></span><span class="geral-tl-nome-txt">Sem equipe</span></div>';
  }
  const nome = dados.nomeNaEquipe(linha.pessoa) || linha.pessoa.nome;
  const ligado = filtro.pessoaId === linha.pessoa.id;
  return '<button type="button" class="geral-tl-nome" id="geral-p-' + esc(linha.pessoa.id) + '" data-acao="geral-pessoa" data-id="' + esc(linha.pessoa.id) +
    '" aria-pressed="' + (ligado ? 'true' : 'false') + '" title="' + esc(ligado ? 'Tirar o filtro' : 'Ver só ' + nome) + '">' +
    ui.avatar(linha.pessoa, { tamanho: 'pq' }) + '<span class="geral-tl-nome-txt">' + esc(nome) + '</span></button>';
}

/** Os retângulos de fora do expediente (antes de abrir, o almoço e depois de fechar), atrás das barras. */
function foraDoExpedienteHTML(eixo) {
  const faixas = eixo.faixas || [];
  const vaos = [];
  let cursor = eixo.iniMin;
  for (const f of faixas) {
    if (min(f.de) > cursor) vaos.push([cursor, min(f.de)]);
    cursor = Math.max(cursor, min(f.ate));
  }
  if (cursor < eixo.fimMin) vaos.push([cursor, eixo.fimMin]);
  return vaos.map(([ini, fim]) => {
    const pos = posicaoNoEixo(ini, fim, eixo);
    return pos.width > 0 ? '<i class="geral-tl-fechado" style="left:' + pos.left + '%;width:' + pos.width + '%"></i>' : '';
  }).join('');
}

/** A indisponibilidade de um carro no dia, como retângulo hachurado com o motivo. */
function indisponibilidadesHTML(linha, iso, eixo) {
  return (linha.indisponibilidades || []).map((i) => {
    const ini = String(i.de).slice(0, 10) < iso ? 0 : min(String(i.de).slice(11, 16));
    const fim = String(i.ate).slice(0, 10) > iso ? 24 * 60 : min(String(i.ate).slice(11, 16));
    const pos = posicaoNoEixo(ini, fim, eixo);
    if (pos.width <= 0) return '';
    const motivo = (dados.MOTIVOS_INDISPONIBILIDADE.find((m) => m.id === i.motivo) || { rotulo: 'Indisponível' }).rotulo;
    return '<div class="geral-tl-fora" style="left:' + pos.left + '%;width:' + pos.width + '%" title="' + esc(motivo + (i.detalhe ? ': ' + i.detalhe : '')) + '"><span>' + esc(motivo) + '</span></div>';
  }).join('');
}

/** O que ocupa o lugar das linhas quando o dia não tem serviço: o motivo do dia fechado ou o convite para agendar. */
function vazioHTML(periodo, usuario, motivo) {
  const iso = periodo.data;
  if (motivo) {
    const proximo = proximoDiaAberto(iso);
    return '<div class="geral-tl-vazio">' +
      '<p class="geral-tl-vazio-titulo">' + esc(motivo.texto) + '</p>' +
      '<button type="button" class="btn btn-secundario btn-pq" id="geral-proximo" data-acao="geral-dia" data-valor="' + esc(proximo) + '"><span>Ir para ' +
        esc(util.DIAS_SEM[util.diaSemana(proximo)].replace('-feira', '') + ', ' + util.fmtDataCurta(proximo).replace(' ', ' de ')) + '</span></button></div>';
  }
  return ui.estadoVazio({
    icone: 'calendario', titulo: 'Nenhum serviço em ' + util.fmtDataExtensa(iso).replace('-feira', ''),
    acao: dados.pode('criarServico', usuario) ? { rotulo: 'Agendar para este dia', acao: 'registrar', valor: iso } : null
  });
}

/** A faixa de rodapé: quem está de turno e não tem serviço no dia. Cada pessoa é um botão que filtra a tela por ela. */
function rodapeSemServicoHTML(modelo, filtro) {
  if (filtro.pessoaId || !modelo.semServico.length) return '';
  return '<footer class="geral-tl-rodape"><span class="geral-tl-rodape-titulo">Sem serviço neste dia</span>' +
    modelo.semServico.map((p) => '<button type="button" class="geral-pessoa" id="geral-s-' + esc(p.id) + '" data-acao="geral-pessoa" data-id="' + esc(p.id) + '" title="Ver só ' + esc(dados.nomeNaEquipe(p)) + '">' +
      ui.avatar(p, { tamanho: 'pq' }) + '<span>' + esc(dados.nomeNaEquipe(p)) + '</span></button>').join('') +
    '</footer>';
}

/** A tabela do "Ver como lista": as mesmas linhas do desenho, com Quando, Serviço, Cliente e local, Carro e Status. */
function listaAlternativaHTML(modelo, linhas, porCarro, foco) {
  const corpo = linhas.map((linha) => {
    const nome = porCarro ? (linha.veiculo ? nomeDoVeiculo(linha.veiculo) : 'Sem carro') : (linha.pessoa ? dados.nomeNaEquipe(linha.pessoa) : 'Sem equipe');
    const itens = linha.itens.slice().sort(porInicio);
    if (!itens.length) return '<tr><th scope="row">' + esc(nome) + '</th><td colspan="5" class="geral-lista-vazio">' + (porCarro ? 'Livre' : 'Sem serviço') + '</td></tr>';
    return itens.map((item, i) => {
      const a = item.a;
      const local = dados.paradasDe(a).map((p) => p.localTexto).filter(Boolean);
      const onde = [dados.nomeDoCliente(a), local[0] ? local[0] + (local.length > 1 ? ' e mais ' + (local.length - 1) : '') : ''].filter(Boolean).join(', ');
      return '<tr' + (casaNoFoco(item, foco) ? '' : ' class="geral-fora"') + '>' +
        (i === 0 ? '<th scope="rowgroup" rowspan="' + itens.length + '">' + esc(nome) + '</th>' : '') +
        '<td class="geral-lista-quando">' + esc(maiusculaInicial(quandoTextoDe(item))) + '</td>' +
        '<td><button type="button" class="geral-link" id="geral-l-' + esc(linha.chave) + '-' + esc(item.id) + '" data-acao="geral-abrir" data-id="' + esc(item.id) + '">' + esc((item.ehCarona ? 'Carona: ' : '') + dados.nomeDoServico(a)) + '</button></td>' +
        '<td>' + esc(onde || 'Sem cliente') + '</td>' +
        '<td>' + esc(porCarro ? (item.equipeTexto || equipeTextoDe(item) || 'Sem equipe') : (maiusculaInicial(dados.nomeDoCarro(item.a)) || 'Sem carro')) + '</td>' +
        '<td class="geral-lista-estado"><span class="geral-lista-status ' + classesDaPintura(item) + '">' + marcaDoItem(item) + esc(maiusculaInicial(estadoTextoDe(item))) + '</span></td></tr>';
    }).join('');
  }).join('');
  return '<div class="geral-lista-rolagem"><table class="geral-tabela geral-lista">' +
    '<thead><tr><th scope="col">' + (porCarro ? 'Carro' : 'Pessoa') + '</th><th scope="col">Quando</th><th scope="col">Serviço</th><th scope="col">Cliente e local</th><th scope="col">' +
    (porCarro ? 'Equipe' : 'Carro') + '</th><th scope="col">Status</th></tr></thead><tbody>' + corpo + '</tbody></table></div>';
}

/**
 * A linha do tempo de todos (seção 3.4): cabeçalho, legenda, eixo de horas, uma linha por pessoa ou por carro, o fio
 * do agora e o rodapé de quem está sem serviço. Na semana, vira a matriz pessoa por dia.
 */
function linhaDoTempoHTML(modelo, periodo, estado, filtro, usuario) {
  if (periodo.modo === 'semana') return matrizSemanaHTML(modelo, estado.eixo, filtro, usuario);
  const iso = modelo.iso;
  const porCarro = estado.eixo === 'carro';
  const eixo = modelo.eixo;
  const linhas = porCarro ? linhasPorCarro(iso, modelo, filtro) : linhasPorPessoa(modelo, filtro);
  const extensa = util.fmtDataExtensa(iso);
  const nota = modelo.fechado && modelo.itens.length ? modelo.fechado.texto : '';
  const cab = cabecalhoDaLinhaHTML('Linha do tempo', maiusculaInicial(extensa), estado.eixo, nota, modelo.itens.length > 0, modelo.itens.length > 0 && !estadoTela.lista);
  const abre = '<section class="geral-tl" aria-label="' + esc('Linha do tempo de ' + extensa + (porCarro ? ', por carro' : ', por pessoa')) + '">';

  if (!modelo.itens.length) {
    return abre + cab + vazioHTML(periodo, usuario, modelo.fechado) + rodapeSemServicoHTML(modelo, filtro) + '</section>';
  }
  const pessoaFiltrada = filtro.pessoaId ? pessoaDe(filtro.pessoaId) : null;
  const semResultado = pessoaFiltrada && !modelo.itensF.length
    ? '<div class="geral-tl-aviso"><span>Nenhum serviço de ' + esc(dados.nomeNaEquipe(pessoaFiltrada)) + ' em ' + esc(extensa.replace('-feira', '')) + '</span>' +
      '<button type="button" class="geral-link" id="geral-tirar" data-acao="geral-tirar-filtro" data-valor="pessoa">Tirar o filtro</button></div>'
    : '';
  if (estadoTela.lista) {
    return abre + cab + semResultado + listaAlternativaHTML(modelo, linhas, porCarro, filtro.foco) + rodapeSemServicoHTML(modelo, filtro) + '</section>';
  }

  /* Eixo: um rótulo por hora cheia e, hoje, a pílula com a hora do fio. */
  const nHoras = eixo.horas.length;
  const horas = eixo.horas.map((h, i) => {
    const hh = String(h).padStart(2, '0');
    return '<span class="geral-tl-hora" style="left:' + (Math.round((i / nHoras) * 100000) / 1000) + '%"><b>' + hh + ':00</b><i>' + hh + '</i></span>';
  }).join('');
  const comFio = periodo.tempo === 'hoje' && modelo.agoraMin >= eixo.iniMin && modelo.agoraMin <= eixo.fimMin;
  const xAgora = comFio ? Math.round(((modelo.agoraMin - eixo.iniMin) / (eixo.fimMin - eixo.iniMin)) * 100000) / 1000 : 0;
  const pilula = comFio
    ? '<span class="geral-tl-pilula' + (xAgora < 6 ? ' geral-tl-pilula-ini' : xAgora > 94 ? ' geral-tl-pilula-fim' : '') + '" style="left:' + xAgora + '%">' + util.minParaHora(modelo.agoraMin) + '<i></i></span>'
    : '';

  /* Linhas, com o título de grupo antes da primeira pessoa de cada setor. */
  let grupoAtual = null;
  const corpo = linhas.map((linha) => {
    let titulo = '';
    if (!porCarro && linha.pessoa && !filtro.pessoaId && linha.grupo.id !== grupoAtual) {
      grupoAtual = linha.grupo.id;
      const n = linhas.filter((l) => l.pessoa && l.grupo.id === grupoAtual).length;
      titulo = '<div class="geral-tl-grupo"><span>' + esc(linha.grupo.nome + ', ' + util.plural(n, 'pessoa', 'pessoas')) + '</span></div>';
    }
    const nome = porCarro ? (linha.veiculo ? nomeDoVeiculo(linha.veiculo) : 'Sem carro') : (linha.pessoa ? dados.nomeNaEquipe(linha.pessoa) : 'Sem equipe');
    const contexto = { linha: linha.chave, porCarro, foco: filtro.foco, semEquipe: linha.chave === 'sem-equipe' };
    const folgas = folgasDasFitas(linha.itens, linha.raias.porId, eixo);
    const barras = linha.itens.map((item) => barraHTML(item, eixo, linha.raias.porId.get(item.id) || 0, Object.assign({ folga: folgas.get(item.id) }, contexto))).join('');
    const conta = porCarro && linha.veiculo
      ? util.plural(linha.total, 'serviço', 'serviços') + (linha.caronas ? ', ' + util.plural(linha.caronas, 'carona', 'caronas') : '')
      : util.plural(linha.itens.length, 'serviço', 'serviços');
    return titulo + '<div class="geral-tl-linha" role="group" aria-label="' + esc(nome + ', ' + conta) + '" style="--raias:' + linha.raias.total + '">' +
      nomeDaLinhaHTML(linha, porCarro, filtro) +
      '<div class="geral-tl-trilho">' + (porCarro ? indisponibilidadesHTML(linha, iso, eixo) : '') + barras + '</div></div>';
  }).join('');
  const linkCarros = porCarro
    ? '<div class="geral-tl-linha geral-tl-linha-link"><div class="geral-tl-nome"><button type="button" class="geral-link" id="geral-ver-carros" data-acao="geral-carros" data-valor="' + esc(iso) + '">Ver em Carros</button></div><div class="geral-tl-trilho"></div></div>'
    : '';

  return abre + cab + legendaHTML() + semResultado +
    '<div class="geral-tl-rolagem"><div class="geral-tl-grade" style="--horas:' + nHoras + '">' +
      '<div class="geral-tl-eixo" aria-hidden="true"><div class="geral-tl-canto"></div><div class="geral-tl-horas">' + horas + pilula + '</div></div>' +
      '<div class="geral-tl-corpo">' +
        '<div class="geral-tl-fundo" aria-hidden="true">' + foraDoExpedienteHTML(eixo) + '</div>' +
        corpo + linkCarros +
        (comFio ? '<div class="geral-tl-frente" aria-hidden="true"><i class="geral-tl-agora" style="left:' + xAgora + '%"></i></div>' : '') +
      '</div>' +
    '</div></div>' +
    rodapeSemServicoHTML(modelo, filtro) + '</section>';
}

/* ================================================================== */
/* A dica ao passar o mouse e ao focar                                 */
/* ================================================================== */

/** O conteúdo da dica de um serviço: serviço, quando e estado, cliente e locais, carro e a equipe com o ciente de cada um. */
function dicaHTML(item) {
  const a = item.a;
  const paradas = dados.paradasDe(a).slice(0, 3).map((p) => [p.clienteNome, p.localTexto].filter(Boolean).join(', ')).filter(Boolean);
  const carro = dados.nomeDoCarro(a);
  /* O ciente só é cobrado em serviço que ainda vai acontecer: em serviço concluído ou não realizado a dica lista só os nomes. */
  const equipe = item.cientes.map((c) => {
    if (!item.ativo) return '<li><span>' + esc(c.nome) + '</span></li>';
    return '<li class="' + (c.ciente ? 'geral-dica-ok' : 'geral-dica-falta') + '">' + icone(c.ciente ? 'check' : 'relogio', 12) +
      '<span>' + esc(c.nome) + (c.ciente ? '' : ', falta ciente') + '</span></li>';
  }).join('');
  const texto = String(a.responsavelTexto || '').trim();
  return '<strong>' + esc(dados.nomeDoServico(a)) + '</strong>' +
    '<span class="geral-dica-linha">' + esc(maiusculaInicial(quandoTextoDe(item))) + ' · ' + esc(maiusculaInicial(estadoTextoDe({ a: item.a, atraso: item.atraso, ficouAberto: item.ficouAberto, semCiente: false, cientes: [] }))) + '</span>' +
    paradas.map((p) => '<span class="geral-dica-linha">' + esc(p) + '</span>').join('') +
    (carro ? '<span class="geral-dica-linha">' + esc(maiusculaInicial(carro)) + '</span>' : '') +
    (equipe || texto ? '<ul class="geral-dica-equipe">' + equipe + (texto ? '<li><span>' + esc(texto) + '</span></li>' : '') + '</ul>' : '<span class="geral-dica-linha">Sem equipe</span>');
}

/**
 * Liga a dica única da tela: aparece acima da barra ao passar o mouse e ao focar (só onde há mouse), some ao sair,
 * ao rolar e no Esc. @param {HTMLElement} raiz o elemento .geral @param {Map<string, object>} mapaDeServicos id para item
 */
function ligarDica(raiz, mapaDeServicos) {
  if (!raiz || typeof window.matchMedia !== 'function' || !window.matchMedia('(hover: hover)').matches) return;
  const dica = document.createElement('div');
  dica.className = 'geral-dica';
  dica.setAttribute('role', 'tooltip');
  dica.hidden = true;
  raiz.appendChild(dica);
  const alvoDe = (ev) => (ev.target instanceof Element ? ev.target.closest('[data-dica]') : null);
  const esconder = () => { dica.hidden = true; };
  const mostrar = (el) => {
    const texto = el.getAttribute('data-dica');
    const item = texto ? null : mapaDeServicos.get(el.getAttribute('data-id'));
    if (!texto && !item) return;
    /* Barra e marca de serviço têm a dica completa; os gráficos trazem a frase no próprio atributo, uma linha por quebra. */
    dica.innerHTML = item ? dicaHTML(item) : texto.split('\n').map((l, i) => (i === 0 ? '<strong>' + esc(l) + '</strong>' : '<span class="geral-dica-linha">' + esc(l) + '</span>')).join('');
    dica.hidden = false;
    const r = el.getBoundingClientRect();
    const d = dica.getBoundingClientRect();
    const margem = 8;
    let x = r.left + Math.min(r.width / 2, 120) - d.width / 2;
    x = util.clamp(x, margem, window.innerWidth - d.width - margem);
    let y = r.top - d.height - 6;
    if (y < margem) y = r.bottom + 6;
    dica.style.left = Math.round(x) + 'px';
    dica.style.top = Math.round(y) + 'px';
  };
  raiz.addEventListener('mouseover', (ev) => { const el = alvoDe(ev); if (el) mostrar(el); });
  raiz.addEventListener('mouseout', (ev) => { const el = alvoDe(ev); if (el && !(ev.relatedTarget instanceof Node && el.contains(ev.relatedTarget))) esconder(); });
  raiz.addEventListener('focusin', (ev) => { const el = alvoDe(ev); if (el && el.matches(':focus-visible')) mostrar(el); else esconder(); });
  raiz.addEventListener('focusout', esconder);
  raiz.addEventListener('click', esconder);
  raiz.addEventListener('scroll', esconder, true);
  /* A rolagem da página e o Esc vivem fora da .geral, que é refeita a cada render: ligam uma vez só. */
  const esconderQualquer = () => { document.querySelectorAll('.geral-dica').forEach((d) => { d.hidden = true; }); };
  const conteudo = raiz.parentElement;
  if (conteudo && !dicaLigadaEm.has(conteudo)) {
    dicaLigadaEm.add(conteudo);
    conteudo.addEventListener('scroll', esconderQualquer, { passive: true });
  }
  if (!dicaLigadaEm.has(document)) {
    dicaLigadaEm.add(document);
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') esconderQualquer(); });
  }
}
const dicaLigadaEm = new WeakSet();
/* ================================================================== */
/* HTML: Agora, A seguir e Para resolver                               */
/* ================================================================== */

/** "desde 14:05": a hora em que o status mudou quando foi no próprio dia, senão a hora marcada (a mesma aproximação do Quadro). */
function desdeDe(item) {
  const a = item.a;
  if (a.alteradoEm && util.isoDe(new Date(a.alteradoEm)) === a.data) return util.fmtHora(a.alteradoEm);
  return a.horaInicio || '';
}

/** "hoje", "amanhã", "ontem" ou "14 de dez", para dizer de que dia é um serviço numa lista que mistura dias. */
function diaCurto(iso) {
  const r = util.rotuloDia(iso);
  return ['Hoje', 'Amanhã', 'Ontem'].includes(r) ? r.toLowerCase() : util.fmtDataCurta(iso).replace(' ', ' de ');
}

/**
 * Um serviço em duas linhas (56 px, 64 no celular), botão que abre o detalhe: a equipe em cima, com os avatares, e
 * embaixo o serviço, o cliente ou o local e o carro. À direita, o que o bloco pedir ("desde 14:05", o quando, o atraso).
 */
function itemServicoHTML(item, opcoes) {
  const op = opcoes || {};
  const a = item.a;
  const pessoas = Array.from(item.equipe).map(pessoaDe).filter(Boolean);
  const nomes = equipeTextoDe(item) || 'Sem equipe';
  const l2 = op.linha2 != null ? op.linha2 : [dados.nomeDoServico(a), dados.nomeDoCliente(a) || dados.localDe(a), dados.nomeDoCarro(a)].filter(Boolean).join(' · ');
  const l1 = op.linha1 != null
    ? '<b>' + esc(op.linha1) + '</b>'
    : (pessoas.length ? '<span class="avatares geral-avatares">' + pessoas.slice(0, 3).map((p) => ui.avatar(p, { tamanho: 'pq' })).join('') + '</span>' : '') + '<b>' + esc(nomes) + '</b>';
  return '<button type="button" class="geral-item ' + classesDaPintura(item) + '" id="' + esc(op.id || 'geral-i-' + item.id) + '" data-acao="geral-abrir" data-id="' + esc(item.id) +
    '" aria-label="' + esc(textoDaBarra(item)) + '">' +
    '<span class="geral-item-l1">' + l1 + '</span>' +
    '<span class="geral-item-l2">' + esc(l2) + '</span>' +
    (op.direita ? '<span class="geral-item-dir' + (op.direitaEmbaixo ? ' geral-item-dir-baixo' : '') + '">' + op.direita + '</span>' : '') +
    '</button>';
}

/** O título de um bloco da coluna da direita: 12 px, caixa alta, com o fio em cima. */
const tituloDeBloco = (texto, extra) => '<h2 class="geral-bloco-titulo">' + esc(texto) + (extra ? '<span>' + esc(extra) + '</span>' : '') + '</h2>';

/** "Você foi marcado em N serviços", para a direção que não cai mais em Hoje ao abrir o app. */
function marcadoHTML(usuario) {
  const n = usuario ? regras.pendentesDeCiente(usuario.id).length : 0;
  if (!n) return '';
  return '<p class="geral-marcado">' + marcaHTML('ciente') + '<span>Você foi marcado em ' + esc(util.plural(n, 'serviço', 'serviços')) + '.</span>' +
    '<button type="button" class="geral-link" id="geral-ciente" data-acao="geral-ir" data-rota="#/hoje">Dar ciente em Hoje</button></p>';
}

/** O primeiro bloco da direita: "Agora" (hoje), "Ficou aberto" (dia passado) ou "Começa o dia" (dia futuro). Não aparece na semana. */
function agoraHTML(modelo, periodo, estado, usuario) {
  const marcado = marcadoHTML(usuario);
  const tempo = periodo.tempo;
  const abre = '<section class="geral-agora" aria-label="' + (tempo === 'hoje' ? 'Agora' : tempo === 'passado' ? 'Ficou aberto' : 'Começa o dia') + '">';
  if (tempo === 'semana') return marcado ? '<section class="geral-agora" aria-label="Avisos">' + marcado + '</section>' : '';
  const itens = modelo.itensF;

  if (tempo === 'passado') {
    const abertos = itens.filter((it) => it.ficouAberto);
    return abre + marcado + tituloDeBloco('Ficou aberto') +
      (abertos.length
        ? abertos.map((it) => itemServicoHTML(it, { id: 'geral-a-' + it.id, direita: '<span class="geral-item-hora">' + esc(dados.rotuloQuando(it.a)) + '</span>' })).join('')
        : '<p class="geral-bloco-vazio">Tudo fechado neste dia.</p>') +
      '</section>';
  }
  if (tempo === 'futuro') {
    const ordem = itens.slice().sort((x, y) => Number(dados.quandoDe(y.a) === 'primeiro_horario') - Number(dados.quandoDe(x.a) === 'primeiro_horario') || porInicio(x, y));
    return abre + marcado + tituloDeBloco('Começa o dia') +
      (ordem.length
        ? ordem.slice(0, 4).map((it) => itemServicoHTML(it, { id: 'geral-a-' + it.id, direita: '<span class="geral-item-hora">' + esc(dados.rotuloQuando(it.a)) + '</span>' })).join('')
        : '<p class="geral-bloco-vazio">Nada agendado para este dia.</p>') +
      '</section>';
  }
  /* Hoje: quem está fazendo o quê, os atrasados na frente. */
  const emAndamento = itens.filter((it) => it.chave === 'em_andamento')
    .sort((x, y) => Number(!!y.atraso) - Number(!!x.atraso) || porInicio(x, y));
  const visiveis = estado.agoraTodos ? emAndamento : emAndamento.slice(0, 3);
  const resto = emAndamento.length - 3;
  /* O atraso é texto vermelho com o ícone, não chip cheio: três chips empilhados gritavam mais que o resto da tela, e a
     borda vermelha do item e a linha "Atrasados" de Para resolver já dizem o mesmo. */
  const direita = (it) => (it.atraso
    ? '<span class="geral-item-atraso">' + icone('alerta', 12) + '<span>Atrasado ' + esc(util.fmtDuracao(it.atraso.minutos)) + '</span></span>'
    : '<span class="geral-item-hora">desde ' + esc(desdeDe(it)) + '</span>');
  return abre + marcado + tituloDeBloco('Agora, ', util.minParaHora(modelo.agoraMin)) +
    (emAndamento.length
      ? visiveis.map((it) => itemServicoHTML(it, { id: 'geral-a-' + it.id, direita: direita(it), direitaEmbaixo: !!it.atraso })).join('') +
        (resto > 0 ? '<button type="button" class="geral-link geral-mais" id="geral-mais-agora" data-acao="geral-mais-agora" aria-expanded="' + (estado.agoraTodos ? 'true' : 'false') + '">' + (estado.agoraTodos ? 'Mostrar menos' : 'Mais ' + resto) + '</button>' : '')
      : '<p class="geral-bloco-vazio">Ninguém em serviço agora.</p>') +
    '<p class="geral-bloco-rodape">Onde está cada pessoa: <button type="button" class="geral-link" id="geral-quadro" data-acao="geral-ir" data-rota="#/hoje?ver=quadro">ver o Quadro</button></p>' +
    '</section>';
}

/** O terceiro bloco da direita: "A seguir" (hoje) ou "Não realizados" (dia passado). Vazio, não aparece. */
function seguirHTML(modelo, periodo) {
  const itens = modelo.itensF;
  if (periodo.tempo === 'hoje') {
    const aRealizar = itens.filter((it) => it.chave === 'agendado');
    const proximos = aRealizar.filter((it) => !it.aproximado && it.iniMin >= modelo.agoraMin).sort(porInicio)
      .concat(aRealizar.filter((it) => it.aproximado).sort(porInicio)).slice(0, 3);
    if (!proximos.length) return '';
    return '<section class="geral-seguir" aria-label="A seguir">' + tituloDeBloco('A seguir') +
      proximos.map((it) => '<button type="button" class="geral-linha ' + classesDaPintura(it) + '" id="geral-g-' + esc(it.id) + '" data-acao="geral-abrir" data-id="' + esc(it.id) + '" aria-label="' + esc(textoDaBarra(it)) + '">' +
        '<span class="geral-linha-quando">' + esc(dados.rotuloQuando(it.a)) + '</span>' +
        '<span class="geral-linha-txt"><b>' + esc(dados.nomeDoServico(it.a)) + '</b>' + (equipeTextoDe(it) ? ' · ' + esc(equipeTextoDe(it)) : '') + '</span>' +
        circuloCarroHTML(it.carona || it.veiculo, !!it.carona) + '</button>').join('') +
      '</section>';
  }
  if (periodo.tempo === 'passado') {
    const naoFeitos = itens.filter((it) => it.chave === 'nao_realizado');
    if (!naoFeitos.length) return '';
    return '<section class="geral-seguir" aria-label="Não realizados">' + tituloDeBloco('Não realizados') +
      naoFeitos.map((it) => {
        const m = it.a.motivoNaoRealizado || {};
        return itemServicoHTML(it, { id: 'geral-g-' + it.id, linha1: dados.nomeDoServico(it.a), linha2: rotuloDoMotivo(it.a) + (m.texto ? ': ' + m.texto : '') });
      }).join('') + '</section>';
  }
  return '';
}

/** Os itens de uma linha aberta de Para resolver. */
function itensDaPendenciaHTML(linha) {
  const item = (it, id, titulo, apoio) => '<button type="button" class="geral-pend-item" id="' + esc(id) + '" data-acao="geral-abrir" data-id="' + esc(it.id) + '" aria-label="' + esc(textoDaBarra(it)) + '">' +
    '<span class="geral-pend-item-txt">' + titulo + '</span>' + (apoio ? '<small>' + esc(apoio) + '</small>' : '') + '</button>';
  const servEquipe = (it) => '<b>' + esc(dados.nomeDoServico(it.a)) + '</b>' + (equipeTextoDe(it) ? ' · ' + esc(equipeTextoDe(it)) : '');
  if (linha.id === 'atrasados') {
    return linha.itens.map((it) => item(it, 'geral-ri-atrasados-' + it.id, servEquipe(it),
      it.atraso.tipo === 'fim' ? 'passou ' + util.fmtDuracao(it.atraso.minutos) + ' do fim' : 'início atrasado ' + util.fmtDuracao(it.atraso.minutos))).join('');
  }
  if (linha.id === 'anteriores') {
    return linha.itens.map((it) => item(it, 'geral-ri-anteriores-' + it.id, servEquipe(it), util.fmtDataMedia(it.a.data) + ', ' + minusculaInicial(dados.rotuloQuando(it.a)))).join('') +
      '<p class="geral-pend-rodape"><button type="button" class="geral-link" id="geral-fechar-hoje" data-acao="geral-ir" data-rota="#/hoje">Fechar em Hoje</button></p>';
  }
  if (linha.id === 'sem_ciente') {
    return (linha.grupos || []).map((g) => '<div class="geral-pend-grupo" role="group" aria-label="' + esc(g.nome) + '">' +
      '<span class="geral-pend-quem">' + esc(g.nome) + '</span>' +
      g.itens.map((it) => item(it, 'geral-ri-sem_ciente-' + g.usuarioId + '-' + it.id, '<b>' + esc(dados.nomeDoServico(it.a)) + '</b> <span class="geral-pend-dia">(' + esc(diaCurto(it.a.data)) + ')</span>', '')).join('') +
      '</div>').join('');
  }
  if (linha.id === 'sem_equipe') {
    return linha.itens.map((it) => item(it, 'geral-ri-sem_equipe-' + it.id, '<b>' + esc(dados.nomeDoServico(it.a)) + '</b>' + (dados.nomeDoCliente(it.a) ? ' · ' + esc(dados.nomeDoCliente(it.a)) : ''),
      (it.a.data === util.hojeISO() ? '' : diaCurto(it.a.data) + ', ') + minusculaInicial(dados.rotuloQuando(it.a)))).join('');
  }
  return linha.itens.map((x) => '<button type="button" class="geral-pend-item geral-pend-pessoa" id="geral-ri-sem_servico-' + esc(x.pessoa.id) + '" data-acao="geral-pessoa" data-id="' + esc(x.pessoa.id) +
    '" title="Ver só ' + esc(dados.nomeNaEquipe(x.pessoa)) + '">' + ui.avatar(x.pessoa, { tamanho: 'pq' }) +
    '<span class="geral-pend-item-txt"><b>' + esc(dados.nomeNaEquipe(x.pessoa)) + '</b></span>' + (x.lugar ? '<small>' + esc(x.lugar) + '</small>' : '') + '</button>').join('');
}

/** Para resolver: uma sanfona, uma linha aberta de cada vez. Linha com zero não aparece; a de pessoas fica separada por um fio. */
function resolverHTML(pendencias, estado, periodo) {
  if (periodo.tempo === 'passado') return '';
  const marcas = { atrasados: 'alerta', anteriores: 'aberto', sem_ciente: 'ciente', sem_equipe: 'usuarios', sem_servico: 'usuarios' };
  const corpo = pendencias.map((l) => {
    const aberta = estado.pendAberta === l.id;
    return '<div class="geral-pend' + (l.unidade === 'pessoa' ? ' geral-pend-pessoas' : '') + '" data-pend="' + esc(l.id) + '">' +
      '<button type="button" class="geral-pend-linha" id="geral-r-' + esc(l.id) + '" data-acao="geral-pend" data-valor="' + esc(l.id) + '" aria-expanded="' + (aberta ? 'true' : 'false') + '" aria-controls="geral-rc-' + esc(l.id) + '">' +
        marcaHTML(marcas[l.id] || 'alerta') + '<span class="geral-pend-rotulo">' + esc(l.titulo) + '</span>' +
        '<span class="geral-pend-n">' + l.itens.length + '</span>' + icone(aberta ? 'cima' : 'baixo', 16) + '</button>' +
      (aberta ? '<div class="geral-pend-corpo" id="geral-rc-' + esc(l.id) + '">' + itensDaPendenciaHTML(l) + '</div>' : '') +
      '</div>';
  }).join('');
  return '<section class="geral-resolver" id="geral-resolver" tabindex="-1" aria-label="Para resolver">' + tituloDeBloco('Para resolver') +
    (pendencias.length ? corpo : '<p class="geral-bloco-vazio geral-tudo-certo">' + icone('check', 16) + '<span>Nada para resolver agora.</span></p>') +
    '</section>';
}

/* ================================================================== */
/* HTML: a matriz da semana                                            */
/* ================================================================== */

/** O que a célula tocada no celular (e o "+N") mostra numa folha: chave "linha|dia" para { titulo, itens }. Refeito a cada render. */
let folhasDaMatriz = new Map();

/** As linhas da matriz: as mesmas pessoas (ou carros) da linha do tempo, com os serviços separados por dia. */
function linhasDaSemana(semana, eixo, filtro) {
  const pessoaId = filtro && filtro.pessoaId;
  const porDiaDe = (itens) => {
    const mapa = new Map(semana.dias.map((d) => [d, []]));
    for (const it of itens) if (mapa.has(it.a.data)) mapa.get(it.a.data).push(it);
    return mapa;
  };
  if (eixo === 'carro') {
    const passa = (it) => !pessoaId || it.equipe.has(pessoaId);
    const frota = dados.veiculosAtivos();
    const ativos = new Set(frota.map((v) => v.id));
    const linhas = frota.map((v) => {
      const itens = semana.itens.filter((it) => passa(it) && ((it.veiculo && it.veiculo.id === v.id) || (it.carona && it.carona.id === v.id)))
        .map((it) => (it.carona ? Object.assign({}, it, { ehCarona: true }) : it));
      return { chave: v.id, veiculo: v, nome: nomeDoVeiculo(v), porDia: porDiaDe(itens), total: itens.filter((it) => !it.ehCarona).length };
    });
    const sem = semana.itens.filter((it) => passa(it) && !it.carona && !(it.veiculo && ativos.has(it.veiculo.id)));
    linhas.push({ chave: 'sem-carro', veiculo: null, nome: 'Sem carro', porDia: porDiaDe(sem), total: sem.length });
    return linhas;
  }
  return linhasPorPessoa(semana, filtro).map((l) => ({
    chave: l.chave, grupo: l.grupo, pessoa: l.pessoa, nome: l.pessoa ? dados.nomeNaEquipe(l.pessoa) : 'Sem equipe', porDia: porDiaDe(l.itens), total: l.itens.length
  }));
}

/** Uma marca da matriz: quadrado para hora marcada, pílula para período, na pintura do estado. Botão que abre o detalhe. */
function marcaDaMatrizHTML(item, linha, foco) {
  const fora = !casaNoFoco(item, foco);
  return '<button type="button" class="geral-mz-marca ' + (item.aproximado ? 'geral-mz-fita ' : 'geral-mz-bloco ') + classesDaPintura(item) + (item.ehCarona ? ' geral-mz-carona' : '') + (fora ? ' geral-fora' : '') +
    '" id="geral-m-' + esc(linha) + '-' + esc(item.id) + '" data-acao="geral-abrir" data-id="' + esc(item.id) + '" data-dica' + (fora ? ' tabindex="-1"' : '') +
    ' aria-label="' + esc(textoDaBarra(item)) + '"></button>';
}

/**
 * A matriz pessoa por dia (seção 5), no lugar da linha do tempo quando o período é a semana: uma coluna por dia, uma
 * marca por serviço, o total da semana na ponta. No celular quem recebe o toque é a célula, que abre a lista do dia.
 */
function matrizSemanaHTML(semana, eixo, filtro, usuario) {
  const porCarro = eixo === 'carro';
  const hoje = semana.hoje;
  const linhas = linhasDaSemana(semana, eixo, filtro);
  const titulo = 'Semana de ' + rotuloDaSemana(semana.iso).replace(/ de (\S+)$/, (t, m) => ' de ' + util.MESES[util.MESES_ABR.indexOf(m)]);
  const cab = cabecalhoDaLinhaHTML('Semana', maiusculaInicial(rotuloDaSemana(semana.iso)), eixo, '', false, semana.itens.length > 0);
  const abre = '<section class="geral-tl geral-tl-semana" aria-label="' + esc(titulo + (porCarro ? ', por carro' : ', por pessoa')) + '">';
  folhasDaMatriz = new Map();
  if (!semana.itens.length) {
    return abre + cab + ui.estadoVazio({
      icone: 'calendario', titulo: 'Nenhum serviço nesta semana',
      acao: dados.pode('criarServico', usuario) ? { rotulo: 'Agendar', acao: 'registrar', valor: semana.dias[0] >= hoje ? semana.dias[0] : '' } : null
    }) + '</section>';
  }
  const pessoaFiltrada = filtro.pessoaId ? pessoaDe(filtro.pessoaId) : null;
  const semResultado = pessoaFiltrada && !semana.itensF.length
    ? '<div class="geral-tl-aviso"><span>Nenhum serviço de ' + esc(dados.nomeNaEquipe(pessoaFiltrada)) + ' nesta semana</span>' +
      '<button type="button" class="geral-link" id="geral-tirar" data-acao="geral-tirar-filtro" data-valor="pessoa">Tirar o filtro</button></div>'
    : '';
  const rotuloDia = (d) => util.DIAS_ABR[util.diaSemana(d)] + ' ' + util.dataDe(d).getDate();
  const cabDias = semana.dias.map((d) => '<th scope="col" class="geral-mz-dia' + (d === hoje ? ' geral-mz-hoje' : '') + '"><button type="button" id="geral-md-' + d + '" data-acao="geral-dia" data-valor="' + d +
    '" aria-label="' + esc(util.fmtDataExtensa(d) + (d === hoje ? ', hoje' : '') + '. Ver o dia') + '">' + esc(rotuloDia(d)) + '</button></th>').join('');

  let grupoAtual = null;
  const colunas = semana.dias.length + 2;
  const corpo = linhas.map((linha) => {
    let grupo = '';
    if (!porCarro && linha.pessoa && !filtro.pessoaId && linha.grupo.id !== grupoAtual) {
      grupoAtual = linha.grupo.id;
      const n = linhas.filter((l) => l.pessoa && l.grupo.id === grupoAtual).length;
      grupo = '<tr class="geral-mz-grupo"><th colspan="' + colunas + '" scope="colgroup"><span>' + esc(linha.grupo.nome + ', ' + util.plural(n, 'pessoa', 'pessoas')) + '</span></th></tr>';
    }
    let nome;
    if (porCarro) nome = linha.veiculo ? ui.chipCarro(linha.veiculo, { pequeno: true }) : '<span class="geral-tl-nome-txt">Sem carro</span>';
    else if (!linha.pessoa) nome = '<span class="geral-avatar-vazio" aria-hidden="true"></span><span class="geral-tl-nome-txt">Sem equipe</span>';
    else {
      const ligado = filtro.pessoaId === linha.pessoa.id;
      nome = '<button type="button" class="geral-mz-pessoa" id="geral-p-' + esc(linha.pessoa.id) + '" data-acao="geral-pessoa" data-id="' + esc(linha.pessoa.id) + '" aria-pressed="' + (ligado ? 'true' : 'false') +
        '" title="' + esc(ligado ? 'Tirar o filtro' : 'Ver só ' + linha.nome) + '">' + ui.avatar(linha.pessoa, { tamanho: 'pq' }) + '<span class="geral-tl-nome-txt">' + esc(linha.nome) + '</span></button>';
    }
    const celulas = semana.dias.map((d) => {
      const itens = (linha.porDia.get(d) || []).slice().sort(porInicio);
      const chave = linha.chave + '|' + d;
      if (itens.length) folhasDaMatriz.set(chave, { titulo: linha.nome + ', ' + util.fmtDataMedia(d), itens });
      const cabem = itens.length > 6 ? 5 : 6;
      const marcas = itens.slice(0, cabem).map((it) => marcaDaMatrizHTML(it, linha.chave, filtro.foco)).join('') +
        (itens.length > cabem ? '<button type="button" class="geral-mz-mais" id="geral-mm-' + esc(linha.chave) + '-' + d + '" data-acao="geral-celula" data-valor="' + esc(chave) + '" aria-label="Mais ' + (itens.length - cabem) + ' serviços">+' + (itens.length - cabem) + '</button>' : '');
      return '<td class="geral-mz-cel' + (d === hoje ? ' geral-mz-hoje' : '') + '">' +
        (itens.length
          ? '<div class="geral-mz-marcas">' + marcas + '</div>' +
            '<button type="button" class="geral-mz-toque" id="geral-mc-' + esc(linha.chave) + '-' + d + '" data-acao="geral-celula" data-valor="' + esc(chave) + '" aria-label="' + esc(linha.nome + ', ' + rotuloDia(d) + ': ' + util.plural(itens.length, 'serviço', 'serviços')) + '"></button>'
          : '') +
        '</td>';
    }).join('');
    return grupo + '<tr class="geral-mz-linha"><th scope="row" class="geral-mz-nome">' + nome + '</th>' + celulas + '<td class="geral-mz-total">' + (linha.total || '') + '</td></tr>';
  }).join('');

  return abre + cab + legendaHTML() + semResultado +
    '<div class="geral-tl-rolagem"><table class="geral-mz" style="--dias:' + semana.dias.length + '">' +
      '<thead><tr><th scope="col" class="geral-mz-canto"><span class="visualmente-oculto">' + (porCarro ? 'Carro' : 'Pessoa') + '</span></th>' + cabDias + '<th scope="col" class="geral-mz-total">Total</th></tr></thead>' +
      '<tbody>' + corpo + '</tbody></table></div></section>';
}

/** Abre a folha com a lista do dia de uma linha da matriz (o toque na célula, no celular, e o "+N"). */
function abrirFolhaDaMatriz(chave) {
  const folha = folhasDaMatriz.get(chave);
  if (!folha) return;
  const corpo = '<div class="geral-folha">' + folha.itens.map((it) => itemServicoHTML(it, {
    id: 'geral-fs-' + it.id, direita: '<span class="geral-item-hora">' + esc(dados.rotuloQuando(it.a)) + '</span>',
    linha1: dados.nomeDoServico(it.a), linha2: [equipeTextoDe(it) || 'Sem equipe', dados.nomeDoCliente(it.a) || dados.localDe(it.a), maiusculaInicial(estadoTextoDe(it))].filter(Boolean).join(' · ')
  })).join('') + '</div>';
  const { el } = ui.abrirSheet({ titulo: maiusculaInicial(folha.titulo), corpo });
  ui.delegar(el, '[data-acao="geral-abrir"]', 'click', (acao, alvo) => { abrirDetalhe(alvo.getAttribute('data-id')); });
}

/* ================================================================== */
/* HTML: os gráficos da semana (seção 4)                               */
/* ================================================================== */

/** "ter 15". */
const diaCurtoDaSemana = (iso) => util.DIAS_ABR[util.diaSemana(iso)] + ' ' + util.dataDe(iso).getDate();
/** Um total de minutos por extenso: "31 h", "7 h 30", "45 min"; zero vira "0 h". */
const horasDe = (minutos) => (minutos ? util.fmtDuracao(minutos) : '0 h');

/** "Ver em tabela": um <details> com a tabela de verdade de um gráfico. O aberto e o fechado sobrevivem ao render. */
function tabelaAlternativaHTML(titulo, cabecalho, linhas, chave) {
  const aberta = estadoTela.tabelas.has(chave);
  return '<details class="geral-g-tabela" data-tabela="' + esc(chave) + '"' + (aberta ? ' open' : '') + '><summary id="geral-t-' + esc(chave) + '">Ver em tabela</summary>' +
    '<div class="geral-lista-rolagem"><table class="geral-tabela"><caption class="visualmente-oculto">' + esc(titulo) + '</caption>' +
    '<thead><tr>' + cabecalho.map((c) => '<th scope="col">' + esc(c) + '</th>').join('') + '</tr></thead>' +
    '<tbody>' + linhas.map((l) => '<tr>' + l.map((c, i) => (i === 0 ? '<th scope="row">' + esc(c) + '</th>' : '<td>' + esc(c) + '</td>')).join('') + '</tr>').join('') + '</tbody></table></div></details>';
}

/** O cabeçalho de um gráfico: o título é a pergunta, o subtítulo diz a medida. */
const cabecalhoDoGrafico = (titulo, subtitulo) => '<header class="geral-g-cab"><h3>' + esc(titulo) + '</h3><p>' + esc(subtitulo) + '</p></header>';

/** A legenda de um gráfico: a amostra com a pintura e o rótulo, só das categorias presentes. */
const legendaDoGrafico = (chaves) => '<p class="geral-g-legenda" aria-hidden="true">' + chaves.map((c) =>
  '<span class="geral-leg-item"><i class="geral-leg-amostra geral-p-' + c + '"></i>' + esc(ROTULO_ESTADO[c]) + '</span>').join('') + '</p>';

/** G1. Qual dia está cheio? Uma coluna por dia, empilhada por estado. Clicar leva para o dia. */
function graficoSemanaHTML(semana, filtro) {
  const ordem = ['concluido', 'em_andamento', 'agendado', 'aberto', 'nao_realizado'];
  const maior = Math.max(0, ...semana.porDia.map((d) => d.total));
  const topo = Math.max(2, maior + (maior % 2));
  const pessoa = filtro.pessoaId ? pessoaDe(filtro.pessoaId) : null;
  const frase = (d) => {
    const plurais = { concluido: ['concluído', 'concluídos'], em_andamento: ['em andamento', 'em andamento'], agendado: ['a realizar', 'a realizar'], aberto: ['ficou aberto', 'ficaram abertos'], nao_realizado: ['não realizado', 'não realizados'] };
    const partes = ordem.filter((c) => d.contagens[c] > 0).map((c) => util.plural(d.contagens[c], plurais[c][0], plurais[c][1]));
    return maiusculaInicial(util.fmtDataExtensa(d.iso)) + (d.iso === semana.hoje ? ', hoje' : '') + ': ' + util.plural(d.total, 'serviço', 'serviços') + (partes.length ? '\n' + partes.join(', ') : '');
  };
  const colunas = semana.porDia.map((d) => {
    const altura = d.total ? Math.max(6, Math.round((d.total / topo) * 140)) : 2;
    const pilha = d.total
      ? ordem.slice().reverse().filter((c) => d.contagens[c] > 0).map((c) => '<i class="geral-p-' + c + '" style="flex-grow:' + d.contagens[c] + '"></i>').join('')
      : '';
    return '<button type="button" class="geral-g1-col' + (d.iso === semana.hoje ? ' geral-g1-hoje' : '') + (d.total ? '' : ' geral-g1-zero') + '" id="geral-g1-' + d.iso + '" data-acao="geral-dia" data-valor="' + d.iso +
      '" data-dica="' + esc(frase(d)) + '" aria-label="' + esc(frase(d).replace('\n', '. ') + '. Ver o dia') + '">' +
      '<span class="geral-g1-total">' + d.total + '</span>' +
      '<span class="geral-g1-area"><span class="geral-g1-pilha" style="height:' + altura + 'px">' + pilha + '</span></span>' +
      '<span class="geral-g1-rot">' + esc(diaCurtoDaSemana(d.iso)) + '</span></button>';
  }).join('');
  const presentes = ordem.filter((c) => semana.porDia.some((d) => d.contagens[c] > 0));
  const tabela = tabelaAlternativaHTML('Serviços por dia na semana', ['Dia', 'Total'].concat(ordem.map((c) => ROTULO_ESTADO[c])),
    semana.porDia.map((d) => [diaCurtoDaSemana(d.iso), d.total].concat(ordem.map((c) => d.contagens[c]))), 'g1');
  return '<figure class="geral-g geral-g1" aria-label="Serviços por dia na semana">' +
    cabecalhoDoGrafico('Qual dia está cheio?', 'Serviços por dia na semana' + (pessoa ? ', só de ' + dados.nomeNaEquipe(pessoa) : '') + '.') +
    (maior
      ? '<div class="geral-g1-plot" style="--dias:' + semana.porDia.length + '">' +
          '<div class="geral-g1-grade" aria-hidden="true"><span class="geral-g1-max">' + topo + '</span><span class="geral-g1-meio">' + (topo / 2) + '</span><span class="geral-g1-base">0</span></div>' +
          '<div class="geral-g1-cols">' + colunas + '</div></div>' + legendaDoGrafico(presentes) + tabela
      : '<p class="geral-bloco-vazio">Nenhum serviço nesta semana.</p>') +
    '</figure>';
}

/** G2. Quem está carregado? Horas agendadas por pessoa na semana, feito e a fazer, contra a jornada. Clicar filtra pela pessoa. */
function graficoCargaHTML(semana, estado, filtro) {
  const carga = semana.carga;
  const escala = Math.max(60, ...carga.map((c) => Math.max(c.totalMin, c.jornadaMin)));
  const pct = (m) => Math.round((m / escala) * 10000) / 100;
  let visiveis = estado.todosG2 ? carga : carga.slice(0, 8);
  /* Com pessoa filtrada, a linha dela aparece mesmo fora das oito primeiras: é ela que ganha o destaque. */
  if (!estado.todosG2 && filtro.pessoaId && !visiveis.some((c) => c.pessoa.id === filtro.pessoaId)) {
    const dela = carga.find((c) => c.pessoa.id === filtro.pessoaId);
    if (dela) visiveis = visiveis.concat(dela);
  }
  const linhas = visiveis.map((c) => {
    const nome = dados.nomeNaEquipe(c.pessoa);
    const frase = nome + ': ' + horasDe(c.totalMin) + ' agendadas na semana, ' + horasDe(c.feitoMin) + ' feitas e ' + horasDe(c.fazerMin) + ' a fazer, em ' + util.plural(c.servicos, 'serviço', 'serviços') +
      (c.jornadaMin ? '. Jornada de ' + horasDe(c.jornadaMin) + (c.totalMin > c.jornadaMin ? ', acima da jornada' : '') : '');
    const ligado = filtro.pessoaId === c.pessoa.id;
    return '<button type="button" class="geral-g2-linha" id="geral-g2-' + esc(c.pessoa.id) + '" data-acao="geral-pessoa" data-id="' + esc(c.pessoa.id) + '" aria-pressed="' + (ligado ? 'true' : 'false') +
      '" data-dica="' + esc(frase.replace(': ', '\n').replace('. ', '\n')) + '" aria-label="' + esc(frase + '. ' + (ligado ? 'Tirar o filtro' : 'Ver só ' + nome)) + '">' +
      '<span class="geral-avatares">' + ui.avatar(c.pessoa, { tamanho: 'pq' }) + '</span><span class="geral-g2-nome">' + esc(nome) + '</span>' +
      '<span class="geral-g2-trilho">' +
        '<span class="geral-g2-barra" style="width:' + pct(c.totalMin) + '%">' +
          (c.feitoMin ? '<i class="geral-p-concluido" style="flex-grow:' + c.feitoMin + '"></i>' : '') +
          (c.fazerMin ? '<i class="geral-p-agendado" style="flex-grow:' + c.fazerMin + '"></i>' : '') + '</span>' +
        (c.jornadaMin ? '<i class="geral-g2-jornada" style="left:' + pct(c.jornadaMin) + '%"></i>' : '') +
      '</span>' +
      '<span class="geral-g2-valor"><b>' + esc(horasDe(c.totalMin)) + '</b><small>' + esc(util.plural(c.servicos, 'serviço', 'serviços')) + '</small></span></button>';
  }).join('');
  const tabela = tabelaAlternativaHTML('Carga por pessoa na semana', ['Pessoa', 'Feito', 'A fazer', 'Total', 'Jornada', 'Serviços'],
    carga.map((c) => [dados.nomeNaEquipe(c.pessoa), horasDe(c.feitoMin), horasDe(c.fazerMin), horasDe(c.totalMin), c.jornadaMin ? horasDe(c.jornadaMin) : 'sem escala', c.servicos]), 'g2');
  return '<figure class="geral-g geral-g2" aria-label="Carga por pessoa na semana">' +
    cabecalhoDoGrafico('Quem está carregado?', 'Horas agendadas na semana. Serviço por período conta a faixa inteira, então é aproximado.') +
    (carga.length
      ? '<div class="geral-g2-linhas">' + linhas + '</div>' +
        (carga.length > 8 ? '<button type="button" class="geral-link geral-mais" id="geral-todos" data-acao="geral-todos" aria-expanded="' + (estado.todosG2 ? 'true' : 'false') + '">' + (estado.todosG2 ? 'Mostrar só os 8 primeiros' : 'Mostrar todos (' + carga.length + ')') + '</button>' : '') +
        '<p class="geral-g-legenda" aria-hidden="true"><span class="geral-leg-item"><i class="geral-leg-amostra geral-p-concluido"></i>Feito</span>' +
          '<span class="geral-leg-item"><i class="geral-leg-amostra geral-p-agendado"></i>A fazer</span>' +
          '<span class="geral-leg-item"><i class="geral-g2-jornada geral-g2-jornada-leg"></i>Jornada da semana</span></p>' + tabela
      : '<p class="geral-bloco-vazio">Ninguém com serviço nesta semana.</p>') +
    '</figure>';
}

/** G4. Qual carro sobra e qual falta? Uma tabela de verdade: carros nas linhas, dias nas colunas, o número sempre escrito. */
function graficoFrotaHTML(semana) {
  const dias = semana.dias;
  /* No celular a coluna do dia tem cerca de 40 px: o rótulo quebra em duas linhas ("seg" em cima, "14" embaixo). */
  const cab = dias.map((d) => '<th scope="col" class="' + (d === semana.hoje ? 'geral-g4-hoje' : '') + '">' + esc(diaCurtoDaSemana(d)).replace(' ', ' <br class="geral-g4-quebra">') + '</th>').join('');
  const corpo = semana.frota.map((f) => {
    const nome = nomeDoVeiculo(f.veiculo);
    const celulas = f.dias.map((c) => {
      const nivel = c.fora ? 'fora' : 'n' + Math.min(4, c.n);
      const frase = nome + ', ' + diaCurtoDaSemana(c.iso) + ': ' + (c.fora ? 'fora o dia todo' : util.plural(c.n, 'serviço', 'serviços')) + (c.caronas ? ', ' + util.plural(c.caronas, 'carona', 'caronas') : '');
      return '<td class="geral-g4-cel"><button type="button" class="geral-g4-' + nivel + '" id="geral-g4-' + esc(f.veiculo.id) + '-' + c.iso + '" data-acao="geral-carros" data-valor="' + c.iso +
        '" data-dica="' + esc(frase.replace(': ', '\n')) + '" aria-label="' + esc(frase + '. Abrir Carros neste dia') + '">' +
        (c.fora ? 'fora' : c.n ? String(c.n) : '<i class="geral-g4-ponto" aria-hidden="true"></i>') +
        (c.caronas ? '<i class="geral-g4-carona" aria-hidden="true"></i>' : '') + '</button></td>';
    }).join('');
    return '<tr><th scope="row">' + ui.chipCarro(f.veiculo, { pequeno: true }) + '<small class="geral-g4-soma" aria-hidden="true">' + f.total + ' na semana</small></th>' + celulas +
      '<td class="geral-g4-total">' + f.total + '</td></tr>';
  }).join('');
  return '<figure class="geral-g geral-g4" aria-label="Uso da frota na semana">' +
    cabecalhoDoGrafico('Qual carro sobra e qual falta?', 'Serviços de cada carro por dia da semana.') +
    '<div class="geral-lista-rolagem"><table class="geral-g4-tabela" style="--dias:' + dias.length + '"><caption class="visualmente-oculto">Uso da frota na semana</caption>' +
    '<thead><tr><th scope="col"><span class="visualmente-oculto">Carro</span></th>' + cab + '<th scope="col" class="geral-g4-total">Total</th></tr></thead><tbody>' + corpo + '</tbody></table></div>' +
    '<p class="geral-g-legenda" aria-hidden="true">' +
      '<span class="geral-leg-item"><i class="geral-g4-amostra geral-g4-n1"></i>1</span><span class="geral-leg-item"><i class="geral-g4-amostra geral-g4-n2"></i>2</span>' +
      '<span class="geral-leg-item"><i class="geral-g4-amostra geral-g4-n3"></i>3</span><span class="geral-leg-item"><i class="geral-g4-amostra geral-g4-n4"></i>4 ou mais</span>' +
      '<span class="geral-leg-item"><i class="geral-g4-carona geral-g4-carona-leg"></i>Leva carona</span></p>' +
    '</figure>';
}

/** G5. Por que não aconteceu? Não realizados dos últimos 30 dias por motivo, e os mais recentes. */
function graficoMotivosHTML(iso, usuario, area) {
  const hoje = util.hojeISO();
  const ate = iso && iso < hoje ? iso : hoje;
  const lista = dados.agendamentosEntre(util.addDias(ate, -29), ate).filter((a) => a.status === 'nao_realizado' && dados.visivelNoFeed(a, usuario) && passaNaArea(a, area));
  const cab = cabecalhoDoGrafico('Por que não aconteceu?', 'Serviços não realizados nos últimos 30 dias' + (ate === hoje ? '.' : ', até ' + util.fmtDataCurta(ate).replace(' ', ' de ') + '.'));
  if (!lista.length) return '<figure class="geral-g geral-g5" aria-label="Não realizados por motivo">' + cab + '<p class="geral-bloco-vazio">Nenhum serviço não realizado em 30 dias.</p></figure>';
  const grupos = Array.from(util.agrupar(lista, (a) => rotuloDoMotivo(a))).map(([rotulo, itens]) => ({ rotulo, n: itens.length })).sort((x, y) => y.n - x.n || x.rotulo.localeCompare(y.rotulo, 'pt-BR'));
  const maior = grupos[0].n;
  const linhas = grupos.map((g) => '<div class="geral-g5-linha" tabindex="0" data-dica="' + esc(g.rotulo + '\n' + util.plural(g.n, 'serviço não realizado', 'serviços não realizados')) + '" aria-label="' + esc(g.rotulo + ': ' + util.plural(g.n, 'serviço não realizado', 'serviços não realizados')) + '">' +
    '<span class="geral-g5-rot">' + esc(g.rotulo) + '</span><span class="geral-g5-trilho"><i class="geral-p-nao_realizado" style="width:' + (Math.round((g.n / maior) * 10000) / 100) + '%"></i></span>' +
    '<b class="geral-g5-n">' + g.n + '</b></div>').join('');
  const recentes = lista.slice().sort((x, y) => util.compararISO(y.data, x.data) || String(y.horaInicio || '').localeCompare(String(x.horaInicio || ''))).slice(0, 3).map((a) => {
    const m = a.motivoNaoRealizado || {};
    const motivo = rotuloDoMotivo(a) + (m.texto ? ': ' + m.texto : '');
    return '<button type="button" class="geral-pend-item" id="geral-g5-' + esc(a.id) + '" data-acao="geral-abrir" data-id="' + esc(a.id) + '">' +
      '<span class="geral-pend-item-txt"><b>' + esc(util.fmtData(a.data).slice(0, 5) + ', ' + dados.nomeDoServico(a)) + '</b></span><small>' + esc(motivo) + '</small></button>';
  }).join('');
  return '<figure class="geral-g geral-g5" aria-label="Não realizados por motivo">' + cab +
    '<div class="geral-g5-linhas">' + linhas + '</div>' +
    tabelaAlternativaHTML('Não realizados por motivo nos últimos 30 dias', ['Motivo', 'Quantidade'], grupos.map((g) => [g.rotulo, g.n]), 'g5') +
    '<h4 class="geral-g-sub">Os mais recentes</h4><div class="geral-g5-recentes">' + recentes + '</div>' +
    '</figure>';
}

/** O bloco dos gráficos: a semana que contém a data (G1, G2 e G4) e os não realizados de 30 dias (G5). */
function semanaHTML(modelo, periodo, filtro, usuario) {
  const semana = periodo.modo === 'semana' ? modelo : dadosDaSemana(periodo.data, usuario, modelo.agoraMs, { pessoaId: filtro.pessoaId, area: filtro.area });
  const titulo = 'Semana de ' + rotuloDaSemana(semana.iso).replace(/ de (\S+)$/, (t, m) => ' de ' + util.MESES[util.MESES_ABR.indexOf(m)]);
  return '<section class="geral-semana" aria-label="' + esc(titulo) + '"><h2 class="geral-semana-titulo">' + esc(titulo) + '</h2>' +
    '<div class="geral-graficos">' + graficoSemanaHTML(semana, filtro) + graficoCargaHTML(semana, estadoTela, filtro) + graficoFrotaHTML(semana) + graficoMotivosHTML(periodo.modo === 'dia' ? periodo.data : null, usuario, filtro.area) + '</div></section>';
}

/* ================================================================== */
/* Comportamento                                                       */
/* ================================================================== */

/** Antes do render: guarda a rolagem horizontal da linha do tempo e o id do controle em foco (seção 6, atualização automática). */
function guardarRolagemEFoco(alvo, chave) {
  const raiz = alvo ? alvo.querySelector('.geral') : null;
  estadoTela.focoId = null;
  if (!raiz || raiz.getAttribute('data-chave') !== chave) return;
  const rolagem = raiz.querySelector('.geral-tl-rolagem');
  if (rolagem) estadoTela.rolagemX = rolagem.scrollLeft;
  const ativo = document.activeElement;
  if (ativo && ativo.id && ativo.id.startsWith('geral-') && (raiz.contains(ativo) || (ativo.closest && ativo.closest('#cabecalho')))) estadoTela.focoId = ativo.id;
}

/** Depois do render: devolve a rolagem horizontal (ou faz a rolagem inicial do dia) e o foco, sem a página andar. */
function devolverRolagemEFoco(raiz, periodo, modelo) {
  const rolagem = raiz.querySelector('.geral-tl-rolagem');
  if (rolagem && rolagem.scrollWidth > rolagem.clientWidth + 1) {
    if (estadoTela.rolagemX != null) rolagem.scrollLeft = estadoTela.rolagemX;
    else {
      const trilho = rolagem.querySelector('.geral-tl-horas');
      const nomes = rolagem.querySelector('.geral-tl-canto');
      const largura = trilho ? trilho.getBoundingClientRect().width : 0;
      const coluna = nomes ? nomes.getBoundingClientRect().width : 0;
      const eixo = modelo && modelo.eixo;
      if (largura && eixo) {
        const px = (m) => ((m - eixo.iniMin) / (eixo.fimMin - eixo.iniMin)) * largura;
        const visivel = rolagem.clientWidth - coluna;
        let alvoX = 0;
        if (periodo.tempo === 'hoje' && modelo.agoraMin >= eixo.iniMin && modelo.agoraMin <= eixo.fimMin) alvoX = px(modelo.agoraMin) - visivel / 3;
        else if (modelo.itens.length) alvoX = px(modelo.itens[0].iniMin) - 28;
        rolagem.scrollLeft = Math.max(0, Math.round(alvoX));
      }
      estadoTela.rolagemX = rolagem.scrollLeft;
    }
  }
  /* A rolagem que a pessoa fizer fica guardada na hora, para valer também quando ela sai para um detalhe e volta. */
  if (rolagem) rolagem.addEventListener('scroll', () => { estadoTela.rolagemX = rolagem.scrollLeft; }, { passive: true });
  const idFoco = estadoTela.focarDepois || estadoTela.focoId || estadoTela.focoPedido;
  if (idFoco) {
    const el = document.getElementById(idFoco);
    if (el && typeof el.focus === 'function') { try { el.focus({ preventScroll: !estadoTela.focarDepois }); } catch (e) { /* ignora */ } }
  }
  estadoTela.focoId = null;
  estadoTela.focarDepois = null;
  estadoTela.focoPedido = null;
}

/** Abre o detalhe do serviço, guardando a altura da página: abaixo de 1200 px ele abre em tela cheia e o voltar refaz a tela. */
function abrirDetalhe(id) {
  const conteudo = document.getElementById('conteudo');
  estadoTela.voltarY = conteudo ? { chave: estadoTela.chave, topo: conteudo.scrollTop } : null;
  ui.irPara('#/servico/' + id);
}

/** Uma delegação só para a tela, e a mesma para os controles quando eles estão no cabeçalho. */
function aoAgir(acao, el, periodo, usuario) {
  if (acao.startsWith('ui:')) return;
  const valor = el.getAttribute('data-valor');
  const id = el.getAttribute('data-id');
  const { modo, data, hoje } = periodo;
  const passo = modo === 'semana' ? 7 : 1;
  estadoTela.focoPedido = el.id || null;
  switch (acao) {
    case 'geral-periodo':
      if (valor === 'ontem') ui.irPara(rotaVisao('dia', util.addDias(hoje, -1)));
      else if (valor === 'amanha') ui.irPara(rotaVisao('dia', util.addDias(hoje, 1)));
      else if (valor === 'semana') ui.irPara(rotaVisao('semana', hoje));
      else ui.irPara(rotaVisao('dia', hoje));
      break;
    case 'geral-anterior': ui.irPara(rotaVisao(modo, util.addDias(data, -passo))); break;
    case 'geral-seguinte': ui.irPara(rotaVisao(modo, util.addDias(data, passo))); break;
    case 'geral-data': ui.seletorMes(data, (iso) => ui.irPara(rotaVisao(modo, iso))); break;
    case 'geral-dia': ui.irPara(rotaVisao('dia', valor)); break;
    case 'geral-carros': ui.irPara(rotaCarros(valor)); break;
    case 'geral-ir': ui.irPara(el.getAttribute('data-rota') || '#/hoje'); break;
    case 'geral-abrir': if (id) abrirDetalhe(id); break;
    case 'registrar': ui.irPara(ui.rotaRegistrar() + ui.montarQuery({ data: valor && util.dataValida(valor) ? valor : '' })); break;
    case 'geral-eixo':
      salvarEstadoVisao(usuario, { eixo: valor === 'carro' ? 'carro' : 'pessoa' });
      estadoTela.rolagemX = null;
      ui.rerender();
      break;
    case 'geral-foco': {
      const eixo = el.getAttribute('data-eixo');
      if (eixo) { salvarEstadoVisao(usuario, { eixo }); estadoTela.lista = false; }
      estadoTela.foco = valor && estadoTela.foco !== valor ? valor : null;
      if (estadoTela.foco === 'resolver') estadoTela.focarDepois = 'geral-resolver';
      ui.rerender();
      break;
    }
    case 'geral-pessoa':
      estadoTela.pessoaId = id && estadoTela.pessoaId !== id ? id : null;
      ui.rerender();
      break;
    case 'geral-area':
      salvarEstadoVisao(usuario, { area: valor && dados.SETORES.some((x) => x.id === valor) ? valor : '' });
      estadoTela.foco = null;
      estadoTela.rolagemX = null;
      ui.rerender();
      break;
    case 'geral-tirar-filtro':
      if (valor === 'pessoa' || valor === 'tudo') estadoTela.pessoaId = null;
      if (valor === 'foco' || valor === 'tudo') estadoTela.foco = null;
      ui.rerender();
      break;
    case 'geral-pend':
      estadoTela.pendAberta = estadoTela.pendAberta === valor ? null : valor;
      ui.rerender();
      break;
    case 'geral-lista': estadoTela.lista = !estadoTela.lista; ui.rerender(); break;
    case 'geral-todos': estadoTela.todosG2 = !estadoTela.todosG2; ui.rerender(); break;
    case 'geral-mais-agora': estadoTela.agoraTodos = !estadoTela.agoraTodos; ui.rerender(); break;
    case 'geral-celula': abrirFolhaDaMatriz(valor); break;
    default: break;
  }
}

/* ================================================================== */
/* A tela                                                              */
/* ================================================================== */

/**
 * A tela. @param {{params:{data?:string}, query:object, alvo:HTMLElement, usuario:object, modo?:'dia'|'semana'}} ctx
 */
export function telaVisao(ctx) {
  const u = (ctx && ctx.usuario) || dados.sessao.usuario();
  const alvo = ctx.alvo;
  if (!u) { ui.irPara('#/entrar', { substituir: true }); return; }
  const periodo = periodoDaRota(ctx);
  /* Data inválida volta para #/visao; o dia de hoje tem o endereço curto. */
  if (!periodo.valida || (periodo.modo === 'dia' && periodo.pedido === periodo.hoje)) { ui.irPara('#/visao', { substituir: true }); return; }

  const chave = periodo.modo + ':' + periodo.data;
  /* Durante o render o roteador ainda aponta a rota que está sendo deixada: é assim que se sabe de onde a pessoa vem. */
  const rotaAnterior = String(ui.rotaAtual().rota || '');
  /* Só vale quando a tela está sendo montada de novo: com o detalhe em painel lateral, a Visão geral continua em pé atrás dele. */
  const telaNova = !alvo.querySelector('.geral');
  const vindoDoDetalhe = telaNova && rotaAnterior.startsWith('#/servico/');
  guardarRolagemEFoco(alvo, chave);
  if (estadoTela.chave !== chave) {
    estadoTela.chave = chave;
    estadoTela.foco = null;
    estadoTela.pendAberta = null;
    estadoTela.agoraTodos = false;
    estadoTela.rolagemX = null;
  }
  /* Chegando de outra tela (Hoje, Carros, Conta), vale de novo a rolagem inicial: no celular o fio do agora volta a
     ficar à vista, em vez de a linha do tempo abrir onde tinha ficado horas antes. Voltando do detalhe de um serviço,
     não: ali a pessoa quer cair no mesmo lugar. */
  if (telaNova && !vindoDoDetalhe) estadoTela.rolagemX = null;
  const estado = estadoVisao(u);
  const filtro = { pessoaId: estadoTela.pessoaId, foco: estadoTela.foco, area: estado.area };
  const agoraMs = Date.now();
  const semana = periodo.modo === 'semana';
  const modelo = semana ? dadosDaSemana(periodo.data, u, agoraMs, filtro) : dadosDaVisao(periodo.data, u, agoraMs, filtro);
  if (filtro.pessoaId && !pessoaDe(filtro.pessoaId)) { estadoTela.pessoaId = null; filtro.pessoaId = null; }
  /* A área lembrada vale só se o período tem serviço dela; sem, a tela mostra Todas e a preferência fica guardada. */
  filtro.area = modelo.area;

  const controles = controlesHTML(periodo);
  const noCabecalho = window.innerWidth >= LARGURA_CONTROLES_NO_CABECALHO;
  const semBase = dados.repo.listar('agendamentos').length === 0;
  /* Com os controles no cabeçalho, os chips de filtro vão junto deles: ligar um filtro não empurra mais a página (o
     número clicado saía de baixo do cursor). Abaixo de 1200 px ficam logo abaixo dos controles, no conteúdo. */
  const chips = semBase ? '' : chipsDeFiltroHTML(filtro);
  const cab = ui.montarCabecalho({ titulo: 'Visão geral', acoesSecundarias: noCabecalho ? controles + chips : '' });
  if (cab) ui.delegar(cab, '[data-acao]', 'click', (acao, el) => aoAgir(acao, el, periodo, u));

  let corpo;
  if (semBase) {
    corpo = ui.estadoVazio({
      icone: 'calendario', titulo: 'Ainda não há serviços na agenda', texto: 'Quando alguém agendar, o dia aparece desenhado aqui.',
      acao: dados.pode('criarServico', u) ? { rotulo: 'Agendar', acao: 'registrar', valor: '' } : null
    });
  } else {
    corpo = areasHTML(modelo.areas, modelo.area) + (noCabecalho ? '' : chips) +
      numerosHTML(modelo.numeros, filtro.foco) +
      '<div class="geral-palco">' +
        agoraHTML(modelo, periodo, estadoTela, u) +
        resolverHTML(modelo.pendencias, estadoTela, periodo) +
        linhaDoTempoHTML(modelo, periodo, estado, filtro, u) +
        seguirHTML(modelo, periodo) +
      '</div>' +
      semanaHTML(modelo, periodo, filtro, u);
  }

  const html = '<div class="geral" data-chave="' + esc(chave) + '" data-tempo="' + esc(periodo.tempo) + '" data-eixo="' + esc(estado.eixo) + '">' +
    (noCabecalho ? '' : controles) + corpo + '</div>';
  ui.renderizar(alvo, html, (raiz) => {
    ui.delegar(raiz, '[data-acao]', 'click', (acao, el) => aoAgir(acao, el, periodo, u));
    /* Voltando de um detalhe aberto em tela cheia, a página cai na mesma altura em que estava. */
    if (vindoDoDetalhe && estadoTela.voltarY && estadoTela.voltarY.chave === chave) raiz.scrollTop = estadoTela.voltarY.topo;
    if (telaNova) estadoTela.voltarY = null;
    devolverRolagemEFoco(raiz, periodo, modelo);
    const geral = raiz.querySelector('.geral');
    ligarDica(geral, new Map(modelo.itens.map((it) => [it.id, it])));
    /* O evento toggle não borbulha: a escuta é na captura, na própria .geral, que morre com o render. */
    if (geral) geral.addEventListener('toggle', (ev) => {
      const chaveTabela = ev.target instanceof Element ? ev.target.getAttribute('data-tabela') : null;
      if (!chaveTabela) return;
      if (ev.target.open) estadoTela.tabelas.add(chaveTabela); else estadoTela.tabelas.delete(chaveTabela);
    }, true);
  });
  ui.esconderFab();
}
