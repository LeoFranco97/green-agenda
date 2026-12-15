/* Green Agenda, módulo dados: src/whatsapp.js
   A ponte com o grupo AGENDA GREEN do WhatsApp (docs/redesign/DIRECAO-2.md,
   seção 5, e docs/redesign/DIRECAO-3.md, seções 2.6, 4.3 e 5): o texto que
   sai para o grupo a partir de um registro (mensagemDoServico), o resumo do
   dia para a gerência (resumoDoDia) e a gramática tolerante que lê mensagens
   coladas do grupo (lerMensagens), com o check-in de uma palavra
   (lerPresenca) e a assinatura de dupla (lerAssinatura).
   Rodada de dezembro de 2026 (docs/redesign/GRUPO-DEZ-2026.md, seções 2, 3
   e 5): a mensagem sai na variante mais completa do grupo (a hora vai na
   linha da Data, Local com uma linha por parada, Veículo ou "carona na 02",
   linha Equipe) e o leitor entende as três variantes em uso: hora e quando
   na linha da Data (lerQuando), campo Equipe, menções com @, lista de nomes
   solta, "Status: a realizar", carona, Local em várias linhas e a ordem na
   rota escrita como "na sequência de".
   Ajustes do teste com as mensagens reais (GRUPO-DEZ-2026, seção 6, pontos 1
   a 4): quem escreveu a mensagem é o remetente (o cabeçalho copiado ou a
   linha com o nome antes do título), e é ele o "eu" e quem agendou; quem
   cola nunca entra na equipe; e a mensagem que termina sem as caixas de
   status não engole o cabeçalho da seguinte.
   Funções puras sobre o modelo: sem DOM, sem localStorage e sem importar
   dados.js. Tudo que precisam saber vem no contexto (ctx) que o chamador
   monta, então o módulo roda fora do navegador e testa em Node.
   Regras de escrita: nenhum travessão, nenhuma meia risca e nenhum emoji no
   que o módulo gera, com uma única exceção decidida pelo dono: o pino no
   título da mensagem, porque é assim que o grupo reconhece o formato. A
   regra "sem emoji" vale para a interface do app, não para o WhatsApp.
   A leitura aceita o pino presente ou ausente. */

import * as util from './util.js';

/* ------------------------------------------------------------------ */
/* Modelo                                                              */
/* ------------------------------------------------------------------ */

/** O pino da mensagem fixada. Única exceção à regra "sem emoji"; para tirar, é só aqui. */
export const PINO = '\u{1F4CC}';
export const TITULO = 'AGENDAMENTO DE SERVIÇO';

/** Rótulos dos campos. `periodo` continua sendo lido (variante do consultor), mas a mensagem gerada não o escreve mais: a hora vai na linha da Data. `equipe` entrou em dezembro de 2026. */
export const ROTULOS = { data: 'Data', cliente: 'Cliente', periodo: 'Período', tipo: 'Tipo de serviço', local: 'Local', veiculo: 'Veículo', equipe: 'Equipe', status: 'Status' };

/** As três caixas de status do grupo, na ordem do fixado. O "não marcado" é o A realizar (o primeiro estado). */
export const CAIXAS_STATUS = [
  { chave: 'concluido', rotulo: 'Concluído' },
  { chave: 'nao_realizado', rotulo: 'Não realizado' },
  { chave: 'em_andamento', rotulo: 'Em andamento' }
];

/** Rótulo de cada período como o grupo escreve. */
export const PERIODO_TEXTO = { manha: 'manhã', tarde: 'tarde', dia: 'dia todo' };

/**
 * As sete formas de "quando" (GRUPO-DEZ-2026, seção 5), com o texto que vai depois da data na mensagem do grupo.
 * Espelho das chaves de dados.QUANDOS, repetido aqui porque este módulo não importa dados.js. `hora`, `agora` e
 * `depois_das` levam a hora do registro: "15/12 às 08:30", "15/12, depois das 17:30".
 */
export const QUANDO_TEXTO = { agora: 'agora', primeiro_horario: 'primeiro horário', manha: 'manhã', tarde: 'tarde', dia_todo: 'dia todo', hora: 'às', depois_das: 'depois das' };

/** Período antigo (esquema 3) para o quando novo, e a volta. O mesmo mapa de dados.periodoParaQuando e dados.quandoParaPeriodo. */
const QUANDO_DO_PERIODO = { manha: 'manha', tarde: 'tarde', dia: 'dia_todo', hora: 'hora' };
const PERIODO_DO_QUANDO = { agora: 'hora', primeiro_horario: 'manha', manha: 'manha', tarde: 'tarde', dia_todo: 'dia', hora: 'hora', depois_das: 'hora' };

/* Status interno para a chave simples. Espelho de dados.STATUS_SIMPLES, repetido aqui porque este módulo não importa
   dados.js; quem chama pode passar ctx.statusSimples para sobrepor. */
const SIMPLES_PADRAO = {
  aguardando_conf: 'agendado', confirmado: 'agendado', reagendado: 'agendado',
  a_caminho: 'em_andamento', em_andamento: 'em_andamento',
  concluido: 'concluido', nao_realizado: 'nao_realizado', cancelado: 'cancelado'
};

/* Horas de cada período quando o chamador não passa ctx.horasDoPeriodo (as faixas do seed: 08:00 às 12:00 e 13:30 às
   18:30 de segunda a sexta; sábado 08:30 às 12:30, com a tarde na metade final). */
function horasPadrao(iso, periodo) {
  const sabado = util.diaSemana(iso) === 6;
  if (periodo === 'manha') return sabado ? { horaInicio: '08:30', horaFim: '12:30' } : { horaInicio: '08:00', horaFim: '12:00' };
  if (periodo === 'tarde') return sabado ? { horaInicio: '10:30', horaFim: '12:30' } : { horaInicio: '13:30', horaFim: '18:30' };
  return sabado ? { horaInicio: '08:30', horaFim: '12:30' } : { horaInicio: '08:00', horaFim: '18:30' };
}

const DURACAO_SEM_TIPO_MIN = 60;

/** Texto do modelo, para a tela de ajuda e para quem quiser copiar o formulário vazio. */
export const MODELO_MENSAGEM = [
  PINO + ' *' + TITULO + '*', '',
  '• *' + ROTULOS.data + ':*', '• *' + ROTULOS.cliente + ':*', '• *' + ROTULOS.tipo + ':*',
  '• *' + ROTULOS.local + ':*', '• *' + ROTULOS.veiculo + ':*', '• *' + ROTULOS.equipe + ':*', '',
  '• *' + ROTULOS.status + ':*'
].concat(CAIXAS_STATUS.map((c) => '( ) ' + c.rotulo)).join('\n');

/* Os avisos que a conferência mostra, exportados para quem quiser reconhecê-los pelo texto. */
export const AVISO_STATUS_SOLTO = 'Encontrei um bloco de status sem título e sem data. Cole a mensagem inteira, ou escolha o registro que você quer atualizar';
export const AVISO_CITACAO = 'Tirei a mensagem citada; li só a resposta';
export const AVISO_LEITURA_LIVRE = 'Li por conta própria, confira antes de gravar';
export const AVISO_SEM_DATA = 'Sem data: escreva a data como dd/mm antes de gravar';
export const AVISO_NADA = 'Não encontrei nenhuma mensagem de agendamento no texto colado';
export const AVISO_SEQUENCIA = 'Entra na sequência de outro serviço: escolha qual, para a ordem da rota';
export const AVISO_CAIXA_FUTURA = 'A caixa Em andamento veio marcada, mas o serviço ainda não começou: ficou A realizar';
export const AVISO_AGORA_SEM_HORA = 'A mensagem dizia "agora" e a data não é hoje: confira a hora';
export const AVISO_EU_SEM_REMETENTE = 'A mensagem diz "eu" e não veio com o nome de quem escreveu: diga quem é';
/** O "eu" escrito por uma conta que não é pessoa do cadastro: o nome da conta fica na equipe até alguém dizer quem foi. */
export const avisoEuDeConta = (nome) => '"Eu" é quem escreveu por ' + nome + ': diga quem foi';

/* ------------------------------------------------------------------ */
/* Apoio                                                               */
/* ------------------------------------------------------------------ */

const primeiroTexto = (...valores) => { for (const v of valores) { const t = v == null ? '' : String(v).trim(); if (t) return t; } return ''; };

/** Sem travessão nem meia risca em nada que sai daqui, mesmo quando veio digitado assim. */
const semTravessao = (texto) => String(texto || '').replace(/[\u{2013}\u{2014}]/gu, '-');

/** Minúsculas, sem acento, sem marcadores e sem espaços: é a forma em que o título é reconhecido. */
const chaveDeLinha = (linha) => util.normalizar(linha).replace(/[*•\-◦>·\s]/g, '');

const EMOJI = /[\u{1F000}-\u{1FAFF}\u{1F900}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{FE0F}\u{200D}]/gu;
const LARGURA_ZERO = /[\u{200B}-\u{200F}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{FEFF}\u{2060}]/gu;
const CHECKS = /[\u{2713}\u{2714}\u{2705}\u{2611}]/gu;

/** Passo 1 da gramática: quebras de linha, espaço não separável, largura zero e emoji. Os vistos viram "(x)" antes de sair. */
function limpar(texto) {
  return String(texto || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u{A0}/gu, ' ')
    .replace(LARGURA_ZERO, '')
    .replace(CHECKS, '(x)')
    .replace(EMOJI, '');
}

/** Tira os marcadores de lista do começo da linha, inclusive combinações como "*•" e "•*". */
const semMarcador = (linha) => String(linha || '').replace(/^[\s*•\-◦>·]+/, '').trim();

/** Tira os asteriscos do negrito do WhatsApp. */
const semNegrito = (texto) => String(texto || '').replace(/\*/g, '').trim();

/** Espaço duplo vira simples; pontas limpas. */
const compactar = (texto) => String(texto || '').replace(/\s+/g, ' ').trim();

/** A linha começa com marcador de lista ("• Andry", "- Ângela", "1. Fulano"). */
const ehMarcadorDeLista = (linha) => /^\s*(?:[•\-◦>·*]+|\d{1,2}[.)])\s*\S/.test(String(linha || ''));

/* Rótulos aceitos, normalizados, do mais longo para o mais curto (para "tipo de servico" ganhar de "tipo"). */
const ROTULOS_ACEITOS = [
  ['tipo de servico', 'tipo'], ['tipo do servico', 'tipo'], ['servico', 'tipo'], ['tipo', 'tipo'],
  ['endereco', 'local'], ['lugar', 'local'], ['local', 'local'],
  ['periodo', 'periodo'], ['horario', 'periodo'], ['hora', 'periodo'],
  ['veiculo', 'veiculo'], ['carro', 'veiculo'],
  ['cliente', 'cliente'],
  ['equipe', 'equipe'], ['quem vai', 'equipe'], ['responsaveis', 'equipe'], ['responsavel', 'equipe'],
  ['status', 'status'],
  ['observacoes', 'obs'], ['observacao', 'obs'], ['obs', 'obs'],
  ['data', 'data'], ['dia', 'data']
].sort((a, b) => b[0].length - a[0].length);

/**
 * Passo 3: separa rótulo e valor. Primeiro tenta casar o começo da linha com um rótulo conhecido (com ou sem dois
 * pontos, o que resolve "• Cliente  Fabiana"); senão, o primeiro dois pontos separa um rótulo desconhecido, desde que
 * não seja o dois pontos de uma hora ("Atendimento hoje 09:30" não é campo).
 * @returns {{campo:string|null, rotulo:string, valor:string}|null} null quando a linha não tem cara de campo
 */
function lerCampo(linha) {
  const limpa = semNegrito(semMarcador(linha));
  if (!limpa) return null;
  const norm = util.normalizar(limpa);
  for (const [rotulo, campo] of ROTULOS_ACEITOS) {
    if (!norm.startsWith(rotulo)) continue;
    const resto = limpa.slice(rotulo.length);
    /* O rótulo precisa terminar ali: "datas" não é "data". */
    if (resto && /^[a-z0-9À-ÿ]/i.test(resto)) continue;
    const valor = resto.replace(/^\s*:?\s*/, '').replace(/\s*:\s*$/, '').trim();
    return { campo, rotulo, valor };
  }
  const pos = limpa.indexOf(':');
  if (pos > 0 && pos <= 30 && !/\d$/.test(limpa.slice(0, pos))) return { campo: null, rotulo: limpa.slice(0, pos).trim(), valor: limpa.slice(pos + 1).trim() };
  return null;
}

const STATUS_LINHA = /^[(\[]\s*([xX]?)\s*[)\]]\s*(.+)$/;
const STATUS_POR_TEXTO = [['concluido', 'concluido'], ['nao realizado', 'nao_realizado'], ['em andamento', 'em_andamento'], ['a realizar', 'confirmado'], ['agendado', 'confirmado'], ['confirmado', 'confirmado']];
/* Mais de uma caixa marcada: vence o mais avançado. */
const PESO_STATUS = { concluido: 3, nao_realizado: 2, em_andamento: 1, confirmado: 0 };

/** Linha de caixa de status: "( x ) Concluído", "(x) Não realizado", "[ ] Em andamento". */
function lerLinhaStatus(linha) {
  const m = STATUS_LINHA.exec(semNegrito(semMarcador(linha)));
  if (!m) return null;
  const norm = util.normalizar(m[2]).trim();
  const par = STATUS_POR_TEXTO.find(([texto]) => norm.startsWith(texto));
  if (!par) return null;
  return { status: par[1], marcado: !!m[1] };
}

/** Status escrito solto, sem caixa (defeito 6 da DIRECAO-3): "Em andamento", "concluído", "não realizado". */
function statusPorTexto(texto) {
  const norm = util.normalizar(semNegrito(semMarcador(texto))).replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!norm) return null;
  const par = STATUS_POR_TEXTO.find(([t]) => new RegExp('(^|\\s)' + t + '(\\s|$)').test(norm));
  return par ? par[1] : null;
}

/* Saudações e palavras de conversa que nunca são assinatura nem lugar. Do mais longo para o mais curto, para o corte
   do começo pegar "boa tarde" antes de "boa". */
const SAUDACOES_LISTA = ['bom dia a todos', 'bom dia a todas', 'bom dia pessoal', 'bom dia gente', 'bom dia galera', 'boa tarde pessoal', 'bom diaa', 'bom dia', 'boa tarde', 'boa noite', 'obrigado', 'obrigada', 'pessoal', 'galera', 'gente', 'valeu', 'ola', 'oi', 'ok'];
const SAUDACOES = new Set(['bom dia', 'boa tarde', 'boa noite', 'oi', 'ola', 'obrigado', 'obrigada', 'ok', 'valeu', 'pessoal', 'gente', 'galera']);
/* Palavras que têm cara de nome mas são estado ou ritual: nunca viram assinatura. */
const NAO_ASSINATURA = new Set(['cancelado', 'cancelada', 'concluido', 'agendado', 'a realizar', 'confirmado', 'em andamento', 'nao realizado', 'agenda', 'status', 'obs']);

/**
 * Corta as saudações do começo de um texto já normalizado e sem pontuação ("bom dia galpao" vira "galpao").
 * @returns {{resto:string, cortadas:number}} o que sobrou e quantas palavras saíram
 */
function cortarSaudacao(norm) {
  let resto = norm;
  let cortadas = 0;
  let cortou = true;
  while (cortou && resto) {
    cortou = false;
    for (const s of SAUDACOES_LISTA) {
      if (resto === s) { cortadas += s.split(' ').length; resto = ''; cortou = true; break; }
      if (resto.startsWith(s + ' ')) { cortadas += s.split(' ').length; resto = resto.slice(s.length + 1); cortou = true; break; }
    }
  }
  return { resto, cortadas };
}

/** Linha inteira é só saudação ("Bom dia!!!", "Bom dia a todos"). */
function ehSaudacao(linha) {
  const norm = util.normalizar(semNegrito(semMarcador(linha))).replace(/[!.,;?]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!norm) return false;
  return !cortarSaudacao(norm).resto;
}

/** Linha solta que pode ser assinatura: até 24 caracteres, com letras, sem dois pontos e sem ser saudação. */
function pareceAssinatura(linha) {
  const limpa = semNegrito(semMarcador(linha));
  if (!limpa || limpa.length > 24 || limpa.includes(':')) return false;
  if (!/[a-zÀ-ÿ]/i.test(limpa)) return false;
  if (/\d{1,2}[\/\-.]\d{1,2}/.test(limpa)) return false;
  const norm = util.normalizar(limpa).replace(/[!.,]/g, '').trim();
  if (SAUDACOES.has(norm) || NAO_ASSINATURA.has(norm)) return false;
  return !ehSaudacao(limpa);
}

const DIAS_NOME = { domingo: 0, dom: 0, segunda: 1, seg: 1, terca: 2, ter: 2, quarta: 3, qua: 3, quinta: 4, qui: 4, sexta: 5, sex: 5, sabado: 6, sab: 6 };

/**
 * Passo 6: data em dd/mm, dd/mm/aa, dd/mm/aaaa, com "-" ou "." no lugar da barra; hoje, amanhã, depois de amanhã e nome
 * de dia da semana (próxima ocorrência, contando hoje). Sem ano, o ano corrente; caindo mais de 180 dias no passado,
 * soma um ano (o "30/12" colado em janeiro). @returns {string|null} ISO local
 */
export function lerData(valor, hoje) {
  const norm = util.normalizar(valor).trim();
  if (!norm) return null;
  if (/^hoje\b/.test(norm)) return hoje;
  if (/^depois de amanha\b/.test(norm)) return util.addDias(hoje, 2);
  if (/^amanha\b/.test(norm)) return util.addDias(hoje, 1);
  const numerica = /(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?/.exec(norm);
  if (numerica) {
    const d = Number(numerica[1]);
    const m = Number(numerica[2]);
    let ano = numerica[3] ? Number(numerica[3]) : Number(hoje.slice(0, 4));
    if (numerica[3] && numerica[3].length === 2) ano += 2000;
    let iso = ano + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    if (!util.dataValida(iso)) return null;
    if (!numerica[3] && iso < util.addDias(hoje, -180)) {
      const proximo = (ano + 1) + iso.slice(4);
      if (util.dataValida(proximo)) iso = proximo;
    }
    return iso;
  }
  const palavra = norm.replace(/-feira\b/, '').split(/[\s,]+/)[0];
  if (palavra in DIAS_NOME) {
    const alvo = DIAS_NOME[palavra];
    const atual = util.diaSemana(hoje);
    return util.addDias(hoje, (alvo - atual + 7) % 7);
  }
  return null;
}

const DATA_NUMERICA = /\d{1,2}[\/\-.]\d{1,2}(?:[\/\-.]\d{2,4})?/;
const DATA_PALAVRA = /\b(depois de amanha|hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo)(-feira)?\b/;

/** O que sobra da linha da data depois de tirar a data em si ("24/09 - 11:30" vira "- 11:30"). */
function restoSemData(valor) {
  return String(valor || '')
    .replace(DATA_NUMERICA, ' ')
    .replace(/\b(depois de amanh[aã]|hoje|amanh[aã])\b/i, ' ')
    .replace(/(^|[^a-zà-ÿ])(segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo)(\s*-?\s*feira)?(?![a-zà-ÿ])/gi, '$1 ')
    .trim();
}

/** Linha que é só uma data, sem rótulo ("24/09/26", "24/09 quarta"): abre uma lista de tarefas. */
function ehLinhaSoDeData(linha, hoje) {
  const limpa = semNegrito(String(linha || '').trim());
  if (!limpa || ehMarcadorDeLista(limpa) || limpa.includes(':')) return false;
  if (!lerData(limpa, hoje)) return false;
  return restoSemData(limpa).replace(/[^a-zÀ-ÿ]/gi, '').length <= 3;
}

const HORA = /(\d{1,2})\s*(?:[:h.]\s*(\d{2})|h)?\s*(?:hrs|hr|hs|horas|h)?\b/gi;

/**
 * Passo 7: "manhã", "tarde", "dia todo" ou uma hora ("11:00 hrs", "11h", "11 horas", "11:00"). Duas horas na mesma
 * linha viram início e fim. @returns {{periodo:'manha'|'tarde'|'dia'|'hora', horaInicio?:string, horaFim?:string}|null}
 */
export function lerPeriodo(valor) {
  const norm = util.normalizar(valor).trim();
  if (!norm) return null;
  if (/\bmanha\b/.test(norm) && !/\d/.test(norm)) return { periodo: 'manha' };
  if (/\btarde\b/.test(norm) && !/\d/.test(norm)) return { periodo: 'tarde' };
  if (/\b(dia todo|o dia|dia inteiro|integral|dia todo)\b/.test(norm)) return { periodo: 'dia' };
  const horas = [];
  HORA.lastIndex = 0;
  let m;
  while ((m = HORA.exec(norm)) && horas.length < 2) {
    const h = Number(m[1]);
    const mm = m[2] != null ? Number(m[2]) : 0;
    if (h > 23 || mm > 59) continue;
    /* Um número solto sem ":" nem "h" ("2 caixas") não é hora. */
    if (m[2] == null && !/h/i.test(m[0])) continue;
    horas.push(util.minParaHora(h * 60 + mm));
  }
  if (!horas.length) {
    if (/\bmanha\b/.test(norm)) return { periodo: 'manha' };
    if (/\btarde\b/.test(norm)) return { periodo: 'tarde' };
    return null;
  }
  if (horas.length === 2 && util.horaParaMin(horas[1]) > util.horaParaMin(horas[0])) return { periodo: 'hora', horaInicio: horas[0], horaFim: horas[1] };
  return { periodo: 'hora', horaInicio: horas[0] };
}

const SUFIXO_HORA = '(?:hrs|hr|hs|horas|h)?';
const NUMERO_HORA = '(\\d{1,2})(?:\\s*[:h.]\\s*(\\d{2}))?\\s*' + SUFIXO_HORA + '(?![a-z0-9])';
const RE_SEQUENCIA = /(?:^|[^a-z])(?:na|em|logo na)\s+sequencia(?![a-z])\s*(?:d[aeo]s?\s+)?(.*)$/;
const RE_ATE = new RegExp('(?:^|[^a-z])ate\\s+(?:as\\s+|a\\s+)?' + NUMERO_HORA);
const RE_DEPOIS = new RegExp('(?:^|[^a-z])(?:apos|depois|a partir)\\s+(?:d?[ae]s?\\s+)?' + NUMERO_HORA);
const RE_AS = new RegExp('(?:^|[^a-z])(?:as|a)\\s+' + NUMERO_HORA);
const RE_PRIMEIRO = /(?:^|[^a-z0-9])(?:primeir[oa]|1[oa\u{BA}\u{B0}]?)\s+hor(?:ario|a)(?![a-z])/u;

/** "8", "30" vira "08:30"; null fora da faixa de um relógio. */
function horaValida(h, m) {
  const hh = Number(h);
  const mm = m == null || m === '' ? 0 : Number(m);
  if (!(hh >= 0 && hh <= 23) || !(mm >= 0 && mm <= 59)) return null;
  return util.minParaHora(hh * 60 + mm);
}

/**
 * O "quando" como o grupo escreve (GRUPO-DEZ-2026, seção 3), a partir do que sobra da linha da Data depois de tirar a
 * data, ou do campo Período: "as 08:30", "13:30", "as 18", "manhã", "de manhã", "dia todo", "agora", "agora pela
 * manhã", "após 17:30hs", "depois das 17:30", "primeiro horário", "é tarde até 16:30" e "na sequência da entrega de
 * BC" (ordem na rota, não hora). Nada aqui inventa hora: "na sequência" só devolve o texto, e "agora" só diz que era
 * agora; quem tem relógio (lerMensagens, com o cabeçalho da mensagem ou ctx.agoraMin) é que transforma em hora.
 * @param {string} valor
 * @returns {{quando:'agora'|'primeiro_horario'|'manha'|'tarde'|'dia_todo'|'hora'|'depois_das'|null, hora:string|null,
 *   horaFim:string|null, ate:string|null, turno:'manha'|'tarde'|null, naSequencia:boolean, sequencia:string}|null}
 *   `hora` em 'hora' e 'depois_das'; `horaFim` só quando vieram duas horas; `ate` é o "até 16:30"; `turno` é o
 *   "pela manhã" que acompanha um "agora"; `naSequencia` diz que o texto pede ordem na rota e `sequencia` é o que
 *   veio depois de "na sequência de" ("entrega de BC"). `quando` fica null quando só veio a sequência ou o "até".
 *   null quando não há nada disso no texto.
 */
export function lerQuando(valor) {
  const original = compactar(semNegrito(String(valor || '')));
  if (!original) return null;
  let norm = alinhado(original);
  const saida = { quando: null, hora: null, horaFim: null, ate: null, turno: null, naSequencia: false, sequencia: '' };
  let achou = false;
  const seq = RE_SEQUENCIA.exec(norm);
  if (seq) {
    achou = true;
    saida.naSequencia = true;
    saida.sequencia = original.slice(seq.index + seq[0].length - seq[1].length).replace(/[.;,\s]+$/, '').trim();
    norm = norm.slice(0, seq.index).trim();
  }
  const cortar = (m) => { norm = (norm.slice(0, m.index) + ' ' + norm.slice(m.index + m[0].length)).replace(/\s+/g, ' ').trim(); };
  const ate = RE_ATE.exec(norm);
  if (ate && horaValida(ate[1], ate[2])) { achou = true; saida.ate = horaValida(ate[1], ate[2]); cortar(ate); }
  const depois = RE_DEPOIS.exec(norm);
  if (depois && horaValida(depois[1], depois[2])) {
    saida.quando = 'depois_das';
    saida.hora = horaValida(depois[1], depois[2]);
    cortar(depois);
  }
  if (/(?:^|[^a-z])manha(?![a-z])/.test(norm)) saida.turno = 'manha';
  else if (/(?:^|[^a-z])tarde(?![a-z])/.test(norm)) saida.turno = 'tarde';
  if (!saida.quando) {
    /* Hora escrita inteira ("08:30", "13:30", "11h") vence; só sem ela vale o número solto depois de "as" ("as 18"). */
    let p = lerPeriodo(norm);
    if (!p || p.periodo !== 'hora') {
      const as = RE_AS.exec(norm);
      if (as && horaValida(as[1], as[2])) p = { periodo: 'hora', horaInicio: horaValida(as[1], as[2]) };
    }
    if (p && p.periodo === 'hora') { saida.quando = 'hora'; saida.hora = p.horaInicio; saida.horaFim = p.horaFim || null; }
    else if (RE_PRIMEIRO.test(norm)) saida.quando = 'primeiro_horario';
    else if (/(?:^|[^a-z])agora(?![a-z])/.test(norm)) saida.quando = 'agora';
    else if (p && p.periodo === 'dia') saida.quando = 'dia_todo';
    else if (saida.turno) saida.quando = saida.turno;
  }
  if (saida.quando !== 'agora') saida.turno = saida.quando === 'manha' || saida.quando === 'tarde' ? saida.quando : null;
  return saida.quando || achou ? saida : null;
}

/* Dois períodos numa linha só (caso 2 da DIRECAO-3 5.1): "separar peça de manhã e decoracao à tarde". Sem \b depois de
   "manhã", porque o \b do JavaScript não enxerga o "ã" como letra; o lookahead faz o papel dele. */
const DOIS_PERIODOS = /(.+?)\s+(?:de |pela |na )?manh[aã](?![a-zà-ÿ])\s*(?:e|,)\s*(.+?)\s+(?:à |a |de |na )?tarde(?![a-zà-ÿ])/i;

/**
 * Casa o texto com um cadastro pelo nome ou apelido normalizados: igualdade e, se `exato` não foi pedido, inclusão
 * com resultado único.
 */
function casarCadastro(valor, lista, campos, opcoes = {}) {
  const norm = util.normalizar(valor).trim();
  if (!norm || !Array.isArray(lista)) return null;
  const nomes = (item) => campos.map((c) => util.normalizar(item[c] || '').trim()).filter(Boolean);
  const exato = lista.find((item) => nomes(item).includes(norm));
  if (exato || opcoes.exato) return exato || null;
  const parciais = lista.filter((item) => nomes(item).some((n) => n.includes(norm) || norm.includes(n)));
  return parciais.length === 1 ? parciais[0] : null;
}

/** Só letras e espaços, sem acento, para comparar nome de gente. */
const chaveDeNome = (texto) => util.normalizar(texto).replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Passo 9: candidatos a uma assinatura entre os usuários ativos. Casa por nome completo, primeiro nome e apelidos
 * (DIRECAO-3 4.3), tudo normalizado sem acento; sem casamento exato, por prefixo de 4 caracteres ou mais quando o
 * resultado é único ("dani" casa com "Daniela"). Mais de um exato é ambiguidade, e quem chama decide o que fazer.
 * @returns {object[]} usuários candidatos (vazio, um, ou vários quando ambíguo)
 */
function candidatosUsuario(assinatura, usuarios) {
  const norm = chaveDeNome(assinatura);
  if (!norm || !Array.isArray(usuarios)) return [];
  const primeiro = norm.split(' ')[0];
  const ativos = usuarios.filter((u) => u && u.ativo !== false && u.nome);
  const formas = (u) => {
    const apelidos = Array.isArray(u.apelidos) ? u.apelidos : [];
    return util.unicos([chaveDeNome(u.nome), chaveDeNome(util.primeiroNome(u.nome))].concat(apelidos.map(chaveDeNome)));
  };
  const primeiros = (u) => formas(u).map((f) => f.split(' ')[0]);
  /* Nome ou apelido inteiro vence ("Green Cortinas" é uma conta só); só depois o primeiro nome ("ryan santos" é o Ryan). */
  const inteiros = ativos.filter((u) => formas(u).includes(norm));
  if (inteiros.length) return inteiros;
  /* Dois nomes ("João Vitor", "Maria Eduarda") são o começo do nome completo de uma pessoa só: resolve sem perguntar,
     mesmo quando o primeiro nome sozinho seria de mais de uma. */
  if (norm.includes(' ')) {
    const peloComeco = ativos.filter((u) => chaveDeNome(u.nome).startsWith(norm + ' '));
    if (peloComeco.length === 1) return peloComeco;
  }
  const exatos = ativos.filter((u) => primeiros(u).includes(primeiro));
  if (exatos.length) return exatos;
  if (primeiro.length < 4) return [];
  const prefixo = ativos.filter((u) => primeiros(u).some((p) => p.startsWith(primeiro)));
  return prefixo.length === 1 ? prefixo : [];
}

/** Um usuário só, ou null quando não casa ou quando é ambíguo. */
function casarUsuario(assinatura, usuarios) {
  const c = candidatosUsuario(assinatura, usuarios);
  return c.length === 1 ? c[0] : null;
}

/* Palavras do nome da empresa que aparecem no nome do contato e não dizem quem é ("Fulana Green", "Green Decor - Fulano"). */
const PALAVRAS_DA_EMPRESA = new Set(['green', 'decor', 'moveis', 'flores', 'grupo']);

/**
 * Casa o remetente de uma mensagem com o cadastro. O nome do contato no WhatsApp não é assinatura: vem com o nome da
 * empresa junto ("Fulana Green", "Green Decor - Consultor Fulano", "Natal Green Decor"). Tenta o nome inteiro, depois
 * cada lado do traço e o nome sem as palavras da empresa; só vale quando sobra uma pessoa só. Sem pessoa, a conta
 * compartilhada que tem o mesmo miolo ("Natal Green Decor" é a "Green Natal"). Nunca casa no chute: nome que
 * não bate com ninguém devolve null, e quem chama guarda o nome em texto.
 * @param {string} nome o nome como veio no cabeçalho
 * @param {object[]} usuarios os usuários do cadastro, com `apelidos` e `contaCompartilhada`
 * @returns {object|null} a pessoa, a conta compartilhada (`contaCompartilhada` verdadeiro) ou null
 */
export function casarRemetente(nome, usuarios) {
  const limpo = compactar(semNegrito(String(nome || '')).replace(/[~@]/g, ' '));
  if (!limpo || !Array.isArray(usuarios)) return null;
  const inteiro = candidatosUsuario(limpo, usuarios);
  if (inteiro.length === 1) return inteiro[0];
  const miolo = (t) => chaveDeNome(t).split(' ').filter((p) => p && !PALAVRAS_DA_EMPRESA.has(p)).join(' ');
  const tentativas = util.unicos(limpo.split(/\s+[-|]\s+|[()]/).map(compactar).concat(miolo(limpo)).filter(Boolean));
  const pessoas = [];
  const contas = [];
  for (const t of tentativas) {
    const c = candidatosUsuario(t, usuarios);
    if (c.length !== 1) continue;
    const lista = c[0].contaCompartilhada ? contas : pessoas;
    if (!lista.includes(c[0])) lista.push(c[0]);
  }
  if (pessoas.length) return pessoas.length === 1 ? pessoas[0] : null;
  const m = miolo(limpo);
  const peloMiolo = usuarios.filter((u) => u && u.ativo !== false && u.contaCompartilhada && m && miolo(u.nome) === m);
  if (peloMiolo.length === 1) return peloMiolo[0];
  return contas.length === 1 ? contas[0] : null;
}

/**
 * A assinatura lida do grupo (DIRECAO-3 4.3): "Felipe/Eber", "Éber e Felipe", "Maria/ryan", "Eu e o Ryan",
 * "@~ryan santos", "Rafa". Limpa arroba, til, negrito e pontuação; quebra por "/", ",", "&", "+" e pela palavra
 * isolada " e "; cada pedaço casa por nome, primeiro nome e apelido. Ambiguidade não casa sozinha, e conta
 * compartilhada nunca é responsável sozinha (6.2).
 * "Eu" é quem ESCREVEU a mensagem, nunca quem está colando (GRUPO-DEZ-2026 6.1): vira `ctx.usuario` quando o chamador
 * sabe quem escreveu; senão, com `ctx.euTexto` (o nome do remetente que não é pessoa do cadastro, como uma conta
 * compartilhada), esse nome fica no texto e sai um aviso; sem nenhum dos dois, só o aviso.
 * @param {string} texto a linha da assinatura
 * @param {object[]} usuarios os usuários do cadastro, com `apelidos` e `contaCompartilhada`
 * @param {{usuario?:{id:string}|null, euTexto?:string}} [ctx] quem escreveu a mensagem, para o "Eu"
 * @returns {{ids:string[], texto:string, ambiguos:{pedaco:string, candidatos:string[]}[], avisos:string[], eu:boolean}}
 *   ids na ordem da assinatura; texto é o que não casou, separado por vírgula (vira responsavelTexto); `eu` diz que a
 *   assinatura trazia "eu", ou seja, que quem assina é quem escreveu
 */
export function lerAssinatura(texto, usuarios, ctx = {}) {
  const c = ctx || {};
  const limpo = compactar(semNegrito(semMarcador(String(texto || ''))).replace(/[@~]/g, ' ')).replace(/[.!;:]+$/, '').trim();
  const ids = [];
  const ambiguos = [];
  const sobras = [];
  const avisos = [];
  let eu = false;
  const escritos = {};
  if (!limpo) return { ids, texto: '', ambiguos, avisos, eu };
  const pedacos = limpo.split(/\s*[\/,&+]\s*|\s+e\s+/i).map((p) => p.trim()).filter(Boolean);
  for (const bruto of pedacos) {
    const pedaco = bruto.replace(/^(?:o|a|os|as|com|e)\s+/i, '').trim();
    if (!pedaco) continue;
    if (chaveDeNome(pedaco) === 'eu') {
      eu = true;
      const euTexto = compactar(c.euTexto);
      if (c.usuario && c.usuario.id) { if (!ids.includes(c.usuario.id)) ids.push(c.usuario.id); }
      else if (euTexto) {
        if (!sobras.includes(euTexto)) sobras.push(euTexto);
        avisos.push(avisoEuDeConta(euTexto));
      } else avisos.push(AVISO_EU_SEM_REMETENTE);
      continue;
    }
    const cand = candidatosUsuario(pedaco, usuarios);
    if (cand.length === 1) {
      if (cand[0].contaCompartilhada) {
        sobras.push(pedaco);
        avisos.push('"' + pedaco + '" é uma conta compartilhada: diga quem foi');
      } else if (!ids.includes(cand[0].id)) { ids.push(cand[0].id); escritos[cand[0].id] = pedaco; }
      else if (escritos[cand[0].id] && chaveDeNome(escritos[cand[0].id]) !== chaveDeNome(pedaco)) {
        /* "Mari/Maria Eduarda": dois nomes escritos que o cadastro leva para a mesma pessoa podem ser duas pessoas. */
        avisos.push('"' + escritos[cand[0].id] + '" e "' + pedaco + '" casaram com a mesma pessoa (' + util.nomeCurto(cand[0].nome) + '): confira se são duas');
      }
    } else if (cand.length > 1) {
      ambiguos.push({ pedaco, candidatos: cand.map((u) => u.id) });
    } else {
      sobras.push(pedaco);
    }
  }
  return { ids, texto: sobras.join(', '), ambiguos, avisos, eu };
}

/* ------------------------------------------------------------------ */
/* Lugares                                                             */
/* ------------------------------------------------------------------ */

/**
 * Taquigrafia de lugar (DIRECAO-3 5.1, caso 8): só o que apareceu nas capturas e as cidades que o seed já usa.
 * A normalização vale só quando a taquigrafia é o valor inteiro do campo Local: endereço de cliente nunca é reescrito.
 * "Centro" sozinho é ambíguo; adotamos Itapema, a cidade da loja, e a conferência mostra a suposição.
 */
export const LUGARES_CURTOS = [
  { escritos: ['bc', 'balneario', 'camboriu', 'balneario camboriu'], texto: 'Balneário Camboriú, SC' },
  { escritos: ['itapema'], texto: 'Itapema, SC' },
  { escritos: ['centro'], texto: 'Centro, Itapema, SC', suposicao: 'Supus Itapema para "centro"' },
  { escritos: ['itapema centro', 'centro itapema', 'centro de itapema'], texto: 'Centro, Itapema, SC' },
  { escritos: ['porto belo', 'pb'], texto: 'Porto Belo, SC' },
  { escritos: ['meia praia', 'meia praia itapema'], texto: 'Meia Praia, Itapema, SC' },
  /* Dezembro de 2026: as duas que o grupo passou a escrever sozinhas no Local. */
  { escritos: ['floripa', 'florianopolis'], texto: 'Florianópolis, SC' },
  { escritos: ['morretes', 'morretes itapema'], texto: 'Morretes, Itapema, SC' }
];

/** Casa um valor inteiro de Local com a taquigrafia. @returns {{texto:string, suposicao?:string}|null} */
export function lugarCurto(valor) {
  const norm = util.normalizar(valor).replace(/[\/\-,.()]+/g, ' ').replace(/\bsc\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (!norm) return null;
  const achado = LUGARES_CURTOS.find((l) => l.escritos.includes(norm));
  return achado ? { texto: achado.texto, suposicao: achado.suposicao || '' } : null;
}

/* O check-in de uma ou duas palavras (DIRECAO-3 2.6), por igualdade depois de normalizar. */
const PRESENCA_POR_TEXTO = [
  { lugar: 'galpao', escritos: ['galpao', 'no galpao', 'galpao hoje', 'hoje galpao', 'deposito', 'no deposito'] },
  { lugar: 'loja', escritos: ['loja', 'em loja', 'na loja', 'loja hoje', 'hoje loja', 'showroom'] },
  { lugar: 'rua', escritos: ['na rua', 'rua', 'a caminho', 'saindo', 'em rota', 'na estrada'] },
  { lugar: 'folga', escritos: ['folga', 'de folga', 'folga hoje', 'hoje folga', 'atestado', 'ferias', 'de ferias'] },
  { lugar: 'outro', escritos: ['fora', 'externo'] }
];
const PREFIXOS_PRESENCA = /^(?:eu\s+)?(?:to|estou|hoje|ja)\s+/;

/**
 * Check-in de uma palavra (DIRECAO-3 2.6): "Galpão", "Bom dia  galpão", "Em loja". Tira saudação, pontuação repetida e
 * espaço duplo; o que sobra precisa ter até 4 palavras, sem data, sem dois pontos e sem caixa de status. Casa contra a
 * tabela fixa (e contra ctx.lugares, quando vier); qualquer outra coisa curta vira "outro" com confiança média, a não
 * ser que seja o nome de alguém do cadastro, que aí é assinatura e não lugar.
 * @param {string} texto
 * @param {{usuarios?:object[], lugares?:{id:string, rotulo?:string, curto?:string}[]}} [ctx]
 * @returns {{lugar:string, lugarTexto:string, confianca:'alta'|'media'}|null}
 */
export function lerPresenca(texto, ctx = {}) {
  const c = ctx || {};
  const linhas = limpar(texto).split('\n').map((l) => l.trim()).filter(Boolean);
  if (!linhas.length) return null;
  const junto = compactar(linhas.join(' '));
  if (junto.includes(':') || DATA_NUMERICA.test(junto)) return null;
  if (linhas.some((l) => lerLinhaStatus(l))) return null;
  if (chaveDeLinha(junto).includes('agendamentodeservico')) return null;
  const palavrasOriginais = junto.replace(/[!?.,;]+/g, ' ').split(/\s+/).filter(Boolean);
  const corte = cortarSaudacao(util.normalizar(palavrasOriginais.join(' ')));
  const norm = corte.resto;
  const cortadas = corte.cortadas;
  if (!norm || !/[a-z]/.test(norm)) return null;
  const palavras = norm.split(' ');
  if (palavras.length > 4) return null;
  const original = palavrasOriginais.slice(cortadas).join(' ');
  const semPrefixo = norm.replace(PREFIXOS_PRESENCA, '');
  for (const par of PRESENCA_POR_TEXTO) {
    if (par.escritos.includes(norm) || par.escritos.includes(semPrefixo)) {
      return { lugar: par.lugar, lugarTexto: par.lugar === 'outro' ? original.slice(0, 40) : '', confianca: 'alta' };
    }
  }
  for (const l of (Array.isArray(c.lugares) ? c.lugares : [])) {
    if (!l || l.id === 'servico') continue;
    const formas = [l.id, l.rotulo, l.curto].filter(Boolean).map((f) => util.normalizar(f));
    if (formas.includes(norm) || formas.includes(semPrefixo)) return { lugar: l.id, lugarTexto: l.id === 'outro' ? original.slice(0, 40) : '', confianca: 'alta' };
  }
  /* "Dani" sozinho é gente, não lugar. */
  const gente = lerAssinatura(original, c.usuarios || [], c);
  if (gente.ids.length || gente.ambiguos.length) return null;
  return { lugar: 'outro', lugarTexto: original.slice(0, 40), confianca: 'media' };
}

/* ------------------------------------------------------------------ */
/* Registro para o grupo                                               */
/* ------------------------------------------------------------------ */

/** O quando de um registro: o campo novo quando existe, senão o período antigo (esquema 3 a 5). */
function quandoDoRegistro(a) {
  if (a && QUANDO_TEXTO[a.quando]) return a.quando;
  if (a && QUANDO_DO_PERIODO[a.periodo]) return a.periodo === 'hora' && !a.horaInicio ? '' : QUANDO_DO_PERIODO[a.periodo];
  return a && a.horaInicio ? 'hora' : '';
}

/**
 * A linha da Data com o quando por extenso, como o grupo escreve (GRUPO-DEZ-2026, seção 3): "15/12 às 08:30",
 * "16/12, dia todo", "12/12, primeiro horário", "15/12, depois das 17:30", "15/12, manhã". "Agora" sai como a hora em
 * que foi marcado, porque quem lê a mensagem mais tarde não sabe quando era agora.
 * @param {object} a agendamento @returns {string}
 */
export function textoDaData(a) {
  if (!a) return '';
  const dia = a.data ? util.fmtData(a.data).slice(0, 5) : '';
  const quando = quandoDoRegistro(a);
  let resto = '';
  if ((quando === 'hora' || quando === 'agora') && a.horaInicio) return (dia ? dia + ' ' : '') + 'às ' + a.horaInicio;
  if (quando === 'depois_das' && a.horaInicio) resto = QUANDO_TEXTO.depois_das + ' ' + a.horaInicio;
  else if (quando === 'primeiro_horario' || quando === 'manha' || quando === 'tarde' || quando === 'dia_todo') resto = QUANDO_TEXTO[quando];
  return dia && resto ? dia + ', ' + resto : dia || resto;
}

/** "carona na 02", "carona no Bongô": número e nome terminado em "a" pedem "na". */
function textoDaCarona(nome) {
  const n = String(nome || '').trim();
  if (!n) return 'carona';
  return 'carona ' + (/^\d/.test(n) || /a$/i.test(n) ? 'na' : 'no') + ' ' + n;
}

/** Uma parada numa linha: o local e, quando o cliente é outro, "(cliente Fulano)" no fim, que o leitor sabe ler de volta. */
function textoDaParada(p) {
  if (!p) return '';
  const local = compactar(p.localTexto);
  const cliente = compactar(p.clienteNome);
  if (local && cliente) return local + ' (cliente ' + cliente + ')';
  return local || (cliente ? '(cliente ' + cliente + ')' : '');
}

const comoLista = (valor) => (Array.isArray(valor) ? valor : valor ? [valor] : []).map((v) => compactar(v)).filter(Boolean);

/** O nome de uma pessoa na linha Equipe: o nome curto, ou os dois primeiros nomes quando o curto se repete no cadastro ("João Vitor" e "João Marcelo"), para o leitor não precisar perguntar quem é. */
function nomeNaEquipe(u, usuarios) {
  const curto = util.nomeCurto(u.nome);
  const chave = util.normalizar(curto);
  const repetido = usuarios.some((x) => x && x.id !== u.id && x.ativo !== false && !x.contaCompartilhada && util.normalizar(util.nomeCurto(x.nome)) === chave);
  return repetido ? String(u.nome).trim().split(/\s+/).slice(0, 2).join(' ') : curto;
}

/**
 * O registro na variante mais completa do grupo (GRUPO-DEZ-2026, seções 2 e 5): título com o pino, depois Data (com o
 * quando por extenso), Cliente, Tipo de serviço, Local (o principal na linha do rótulo e uma linha por parada),
 * Veículo (ou "carona na 02"), Equipe (nomes separados por barra) e o bloco de Status com as três caixas. Campo vazio
 * sai com o rótulo e nada depois. A realizar e Cancelado saem com as três caixas vazias; Cancelado ganha a linha
 * "Cancelado." no fim. A linha Período deixou de ser escrita (a hora vai na Data); o leitor continua aceitando.
 * @param {object} a agendamento (lê `quando`, `paradas`, `carona`, `responsaveis` e `responsavelTexto` quando existem)
 * @param {{nomeServico?:string, nomeCliente?:string, nomeCarro?:string, nomeCarona?:string, local?:string,
 *   equipe?:string[]|string, assinatura?:string, tipo?:object|null, cliente?:object|null, veiculo?:object|null,
 *   veiculos?:object[], usuarios?:object[], autor?:object|null, statusSimples?:Object<string,string>, pino?:boolean}} [ctx]
 *   os textos já resolvidos vencem (dados.nomeDoServico e companhia). `equipe` são os nomes de quem vai, na ordem; sem
 *   ela o módulo resolve `a.responsaveis` em `ctx.usuarios` (nome curto, ou dois nomes quando o curto se repete) mais `a.responsavelTexto`, e só o chamador
 *   antigo, que não manda nem `equipe` nem `usuarios`, usa `assinatura`. Equipe vazia sai vazia. `nomeCarona` é o apelido do carro da carona; sem ele, `a.carona.veiculoId` é
 *   procurado em `ctx.veiculos`.
 * @returns {string}
 */
export function mensagemDoServico(a, ctx = {}) {
  const c = ctx || {};
  const nomeServico = primeiroTexto(c.nomeServico, c.tipo && c.tipo.nome, a.tipoLivre);
  const nomeCliente = primeiroTexto(c.nomeCliente, c.cliente && c.cliente.nome, a.clienteNome);
  const local = primeiroTexto(c.local, util.enderecoCurto(a.endereco), a.localTexto);
  const carroDaCarona = a.carona && a.carona.veiculoId ? porId(c.veiculos, a.carona.veiculoId) : null;
  const nomeCarona = a.carona ? primeiroTexto(c.nomeCarona, carroDaCarona && (carroDaCarona.apelido || carroDaCarona.nome)) : '';
  const carroProprio = a.veiculoId ? porId(c.veiculos, a.veiculoId) : null;
  /* Carona: o carro resolvido aqui; sem ele, o texto que o chamador antigo já traz pronto em nomeCarro (dados.nomeDoCarro devolve "carona na 02"). */
  const nomeCarro = a.carona
    ? (nomeCarona || !/^carona/i.test(String(c.nomeCarro || '').trim()) ? textoDaCarona(nomeCarona) : String(c.nomeCarro).trim())
    : primeiroTexto(c.nomeCarro, c.veiculo && (c.veiculo.apelido || c.veiculo.nome), carroProprio && (carroProprio.apelido || carroProprio.nome), a.veiculoTexto);
  let equipe = comoLista(c.equipe);
  if (!equipe.length && Array.isArray(c.usuarios)) {
    equipe = (a.responsaveis || []).map((id) => { const u = porId(c.usuarios, id); return u ? nomeNaEquipe(u, c.usuarios) : ''; }).filter(Boolean);
    if (compactar(a.responsavelTexto)) equipe.push(compactar(a.responsavelTexto));
  }
  /* Só o chamador antigo, que não manda `equipe` nem `usuarios`, cai na assinatura. Quem manda a equipe vazia quer a
     linha vazia: `autorTexto` é quem agendou (o remetente da mensagem colada), não quem vai. */
  if (!equipe.length && c.equipe === undefined && !Array.isArray(c.usuarios)) equipe = comoLista(primeiroTexto(c.assinatura, c.autor && util.nomeCurto(c.autor.nome), a.autorTexto));
  const simples = (c.statusSimples || SIMPLES_PADRAO)[a.status] || 'agendado';
  const campo = (rotulo, valor) => ('• *' + rotulo + ':* ' + semTravessao(valor)).trimEnd();
  const titulo = (c.pino === false ? '' : PINO + ' ') + '*' + TITULO + '*';
  const linhas = [
    titulo, '',
    campo(ROTULOS.data, textoDaData(a)),
    campo(ROTULOS.cliente, nomeCliente),
    campo(ROTULOS.tipo, nomeServico),
    campo(ROTULOS.local, local)
  ];
  for (const p of (Array.isArray(a.paradas) ? a.paradas : [])) { const t = textoDaParada(p); if (t) linhas.push(semTravessao(t)); }
  linhas.push(campo(ROTULOS.veiculo, nomeCarro), campo(ROTULOS.equipe, equipe.join('/')), '');
  linhas.push('• *' + ROTULOS.status + ':*');
  for (const caixa of CAIXAS_STATUS) linhas.push((simples === caixa.chave ? '( x ) ' : '( ) ') + caixa.rotulo);
  if (simples === 'cancelado') linhas.push('', 'Cancelado.');
  return linhas.join('\n');
}

/* ------------------------------------------------------------------ */
/* Resumo do dia                                                       */
/* ------------------------------------------------------------------ */

const GRUPOS_RESUMO = [['manha', 'Manhã'], ['tarde', 'Tarde'], ['dia', 'Dia todo'], ['sem_hora', 'Sem hora definida']];

function grupoDoResumo(a) {
  if (a.periodo === 'manha' || a.periodo === 'tarde' || a.periodo === 'dia') return a.periodo;
  if (!a.horaInicio) return 'sem_hora';
  return util.horaParaMin(a.horaInicio) < 13 * 60 ? 'manha' : 'tarde';
}

const porId = (lista, id) => (id && Array.isArray(lista) ? lista.find((x) => x && x.id === id) : null) || null;

/**
 * O dia inteiro em texto, para "Copiar o dia para o grupo" (DIRECAO-2 5.4): ordem do feed, nome curto primeiro, sem
 * telefone e sem endereço. Cancelados ficam de fora; concluído e não realizado levam o estado no fim da linha.
 * @param {object[]} lista agendamentos do dia
 * @param {string} iso a data
 * @param {{hoje:string, tipos?:object[], veiculos?:object[], usuarios?:object[], clientes?:object[], semRegistro?:string[]}} ctx
 *   semRegistro: nomes de quem está de turno e não registrou nada (a faixa de ausências do lote 3)
 * @returns {string}
 */
export function resumoDoDia(lista, iso, ctx = {}) {
  const c = ctx || {};
  const hoje = c.hoje || iso;
  const quando = iso === hoje ? 'HOJE' : iso === util.addDias(hoje, 1) ? 'AMANHÃ' : util.DIAS_SEM[util.diaSemana(iso)].toUpperCase();
  const linhas = ['*AGENDA DE ' + quando + ', ' + util.fmtData(iso).slice(0, 5) + '*'];
  const itens = (lista || []).filter((a) => a && a.status !== 'cancelado');
  /* Quem posta é quem faz (F8): o primeiro responsável assina, como o feed mostra; quem cadastrou só sem responsável. */
  const nomeDe = (a) => {
    const u = porId(c.usuarios, (a.responsaveis || [])[0]) || porId(c.usuarios, a.criadoPor);
    return u ? util.nomeCurto(u.nome) : primeiroTexto(a.autorTexto, 'Equipe');
  };
  const servicoDe = (a) => {
    const t = porId(c.tipos, a.tipoId);
    if (t) return t.nome.charAt(0).toLowerCase() + t.nome.slice(1);
    return primeiroTexto(a.tipoLivre, 'serviço');
  };
  const clienteDe = (a) => { const cl = porId(c.clientes, a.clienteId); return cl ? cl.nome : primeiroTexto(a.clienteNome); };
  const carroDe = (a) => { const v = porId(c.veiculos, a.veiculoId); return v ? (v.apelido || v.nome) : primeiroTexto(a.veiculoTexto); };
  const estadoDe = (a) => (a.status === 'concluido' ? 'concluído' : a.status === 'nao_realizado' ? 'não realizado' : '');
  for (const [chave, rotulo] of GRUPOS_RESUMO) {
    const doGrupo = itens.filter((a) => grupoDoResumo(a) === chave).sort((x, y) => (x.horaInicio || '').localeCompare(y.horaInicio || ''));
    if (!doGrupo.length) continue;
    linhas.push('', rotulo);
    for (const a of doGrupo) {
      const partes = [nomeDe(a), servicoDe(a), clienteDe(a), a.periodo === 'hora' || (!a.periodo && a.horaInicio) ? a.horaInicio : '', carroDe(a), estadoDe(a)];
      linhas.push('• ' + semTravessao(partes.filter(Boolean).join(', ')));
    }
  }
  if (!itens.length) linhas.push('', 'Nenhum registro.');
  const ausentes = (c.semRegistro || []).filter(Boolean);
  if (ausentes.length) linhas.push('', 'Sem registro ' + (iso === hoje ? 'hoje' : 'neste dia') + ': ' + ausentes.join(', '));
  return linhas.join('\n');
}

/* ------------------------------------------------------------------ */
/* Leitura do texto colado: cortar em blocos                           */
/* ------------------------------------------------------------------ */

/* O cabeçalho que o WhatsApp põe na frente de cada mensagem quando se copiam várias de uma vez:
   "[24/09/2026, 08:53:12] Marilene Cordeiro: Bom dia  galpão", "[08:53, 24/09/2026] Marilene: ..." ou
   "24/09/2026 08:53 - Marilene: ...". Não é fato das capturas, é o formato do próprio aplicativo. */
const CABECALHO = /^\s*\[?\s*(?:(\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(\d{1,2}:\d{2})(?::\d{2})?|(\d{1,2}:\d{2})(?::\d{2})?,?\s+(\d{1,2}\/\d{1,2}\/\d{2,4}))\s*\]?\s*-?\s*([^:]{1,60}?):\s?(.*)$/;

const horaCheia = (h) => { const [hh, mm] = String(h).split(':'); return String(hh).padStart(2, '0') + ':' + String(mm || '00').padStart(2, '0'); };

/** @returns {{data:string, hora:string, remetente:string, resto:string}|null} */
function lerCabecalho(linha) {
  const m = CABECALHO.exec(linha);
  if (!m) return null;
  return { data: m[1] || m[4], hora: horaCheia(m[2] || m[3]), remetente: compactar(m[5].replace(/^[~@\s]+/, '')), resto: m[6] };
}

const ehTitulo = (linha) => chaveDeLinha(linha).includes('agendamentodeservico');

/* ---- O cabeçalho sem data e hora: a linha com o nome de quem mandou ---- */

/** Número de telefone no lugar do nome: é como o WhatsApp mostra quem não está salvo nos contatos. */
const TELEFONE_DE_REMETENTE = /^\+?\d[\d\s().-]{7,}\d/;

/** Linha com separador de lista de gente ("Fulano/Beltrano", "Fulano e Beltrano"): é assinatura de dupla, não nome de contato. */
const ehListaDeGente = (linha) => /[\/,&+]|\s+e\s+/i.test(semNegrito(semMarcador(linha)));

/**
 * Linha solta que pode ser o nome de quem mandou a mensagem, como o WhatsApp mostra em cima dela ("Fulana Green",
 * "Green Decor - Consultor Fulano"): curta, com letras, sem número, sem dois pontos, sem arroba, sem marcador de lista,
 * e que não é campo, caixa de status, título nem palavra de estado.
 */
function pareceNomeDeRemetente(linha) {
  const crua = String(linha || '').trim();
  if (!crua || /^[•\-◦>·]/.test(crua) || ehTitulo(crua)) return false;
  const limpa = semNegrito(crua);
  if (limpa.length > 60 || limpa.includes(':') || limpa.includes('@') || /\d/.test(limpa) || !/[a-zÀ-ÿ]/i.test(limpa)) return false;
  if (limpa.split(/\s+/).length > 6 || lerLinhaStatus(crua) || lerCampo(crua)) return false;
  return !NAO_ASSINATURA.has(util.normalizar(limpa).replace(/[!.,]/g, '').trim());
}

/**
 * A linha tem cara de nome próprio: toda palavra começa com maiúscula ("Fulana Green"), ou alguma depois da primeira
 * começa ("fulana Gonzaga"). É o que separa o nome de um contato que não está no cadastro de uma observação solta
 * ("Levar escada"), que também é curta e sem número.
 */
function temCaraDeNomeProprio(linha) {
  const palavras = semNegrito(String(linha || '')).replace(/^[~\s]+/, '').split(/[\s\-|]+/).filter((p) => p && !/^(?:de|da|do|das|dos|e)$/i.test(p));
  const maiuscula = (p) => /^[A-ZÀ-Ý]/.test(p);
  return palavras.length > 0 && (palavras.every(maiuscula) || palavras.slice(1).some(maiuscula));
}

/** O nome solto é de alguém que mandou mensagem: o cadastro conhece, ou tem cara de nome próprio. */
const ehRemetenteProvavel = (linha, usuarios) => !!casarRemetente(linha, usuarios) || temCaraDeNomeProprio(linha);

/** Onde começa e onde termina a última corrida de linhas sem linha em branco no meio, ignorando as brancas do fim. */
function ultimaCorrida(linhas) {
  let fim = linhas.length;
  while (fim > 0 && !linhas[fim - 1].trim()) fim--;
  let ini = fim;
  while (ini > 0 && linhas[ini - 1].trim()) ini--;
  return { ini, fim };
}

/**
 * Tira do preâmbulo de uma mensagem a linha com o nome de quem mandou. Quando se copiam mensagens sem a data e a hora,
 * o que vem em cima de cada uma é o nome do contato, às vezes seguido da saudação e da assinatura ("Fulana Green",
 * "Bom dia", "Fulana"): o nome é a primeira linha da corrida colada no título. Corrida que começa por saudação não traz
 * remetente ("Bom dia", "Fulana" é saudação e assinatura, como nas capturas de setembro), e lista de gente é assinatura.
 * Número de telefone é remetente que não está salvo: vale o nome com til que o WhatsApp mostra ao lado, quando vier.
 * A linha só é remetente quando o cadastro conhece o nome ou ele tem cara de nome próprio; senão continua no
 * preâmbulo, como candidata a assinatura, que é o que ela era antes.
 * @param {string[]} preambulo as linhas antes do título
 * @param {object[]} [usuarios] o cadastro
 * @returns {{remetente:{nome:string}|null, resto:string[]}} resto é o preâmbulo sem a linha do nome
 */
function separarRemetente(preambulo, usuarios) {
  const { ini, fim } = ultimaCorrida(preambulo);
  if (ini === fim) return { remetente: null, resto: preambulo };
  const primeira = preambulo[ini];
  const semLinha = (quantas) => preambulo.slice(0, ini).concat(preambulo.slice(ini + quantas));
  const telefone = TELEFONE_DE_REMETENTE.exec(primeira.trim());
  if (telefone) {
    const naLinha = compactar(primeira.trim().slice(telefone[0].length).replace(/[~\s]+/g, ' '));
    const abaixo = !naLinha && ini + 1 < fim && /^~/.test(preambulo[ini + 1].trim()) ? compactar(preambulo[ini + 1].replace(/[~\s]+/g, ' ')) : '';
    return { remetente: { nome: semTravessao(naLinha || abaixo || 'número não salvo') }, resto: semLinha(abaixo ? 2 : 1) };
  }
  if (ehSaudacao(primeira) || ehListaDeGente(primeira) || !pareceNomeDeRemetente(primeira) || !ehRemetenteProvavel(primeira, usuarios)) return { remetente: null, resto: preambulo };
  return { remetente: { nome: semTravessao(compactar(semNegrito(primeira).replace(/^[~\s]+/, ''))) }, resto: semLinha(1) };
}

/**
 * Numa mensagem que termina sem as caixas de status (a variante com o campo Equipe no fim), acha onde começa o
 * cabeçalho da mensagem seguinte: a última corrida de linhas, separada do resto por uma linha em branco, feita só de
 * nome, saudação e assinatura ("Fulana Green", "Bom dia", "Fulana"). Para não levar embora a assinatura ou a
 * observação da própria mensagem, só vale com um sinal a mais: a corrida tem saudação, ou a primeira linha é um
 * remetente que o cadastro conhece, ou a mensagem já disse a equipe (campo Equipe ou menções) e a primeira linha tem
 * cara de nome próprio.
 * @returns {number} o índice da primeira linha do cabeçalho seguinte, ou -1
 */
function inicioDoCabecalhoSeguinte(linhas, usuarios) {
  const { ini, fim } = ultimaCorrida(linhas);
  if (ini === fim || ini === 0 || fim - ini > 4) return -1;
  const corrida = linhas.slice(ini, fim);
  const ehTelefone = (l) => TELEFONE_DE_REMETENTE.test(l.trim());
  if (!corrida.every((l) => ehSaudacao(l) || pareceNomeDeRemetente(l) || ehTelefone(l) || /^~/.test(l.trim()))) return -1;
  const antes = linhas.slice(0, ini);
  if (!antes.some((l) => { const c = lerCampo(l); return !!(c && c.campo); })) return -1;
  const temSaudacao = corrida.some(ehSaudacao);
  const primeira = corrida[0];
  if (!temSaudacao && ehListaDeGente(primeira)) return -1;
  const equipeDita = antes.some((l) => { const c = lerCampo(l); return !!(c && c.campo === 'equipe' && c.valor) || !!lerMencoes(l); });
  const conhecido = !ehSaudacao(primeira) && (ehTelefone(primeira) || !!casarRemetente(primeira, usuarios));
  return temSaudacao || conhecido || (equipeDita && temCaraDeNomeProprio(primeira)) ? ini : -1;
}

/**
 * Passo 2: corta o texto em blocos. Toda linha cuja chave contenha "agendamentodeservico" abre um bloco; o que vem
 * antes do primeiro título é preâmbulo do primeiro bloco (é onde estão o "Bom dia" e o "Dani" da captura). Uma linha
 * com cabeçalho de mensagem copiada também abre um bloco, porque é outra mensagem. Sem nenhum título, o texto inteiro
 * é um bloco sem título.
 * O cabeçalho de uma mensagem pertence a ela, não à anterior (GRUPO-DEZ-2026 6.4): o que vem depois da última caixa de
 * status, ou, na mensagem sem caixas, a corrida final de nome, saudação e assinatura (inicioDoCabecalhoSeguinte), é
 * preâmbulo do título seguinte. Desse preâmbulo sai o remetente (separarRemetente), que fica em `bloco.remetente`.
 * @param {string} texto o texto já limpo
 * @param {object[]} [usuarios] o cadastro, para reconhecer um remetente conhecido no fim de uma mensagem sem caixas
 */
function cortarBlocos(texto, usuarios) {
  const linhas = texto.split('\n');
  const blocos = [];
  let atual = null;
  let preambulo = [];
  /* Duas mensagens coladas juntas: o que vem depois da última caixa de status da anterior ("Bom dia", "Dani") é
     preâmbulo da próxima, não rabo da anterior. */
  const soltarRabo = (bloco) => {
    let ultimaCaixa = -1;
    bloco.linhas.forEach((l, i) => { if (lerLinhaStatus(l)) ultimaCaixa = i; });
    const corte = ultimaCaixa >= 0 ? ultimaCaixa + 1 : inicioDoCabecalhoSeguinte(bloco.linhas, usuarios);
    if (corte < 0) return [];
    const rabo = bloco.linhas.splice(corte);
    bloco.cru.splice(bloco.cru.length - rabo.length);
    return rabo;
  };
  const novoBloco = (titulo, pre, cru, cabecalho) => {
    const b = { titulo, preambulo: pre, linhas: [], cru, cabecalho: cabecalho || null, remetente: null };
    blocos.push(b);
    return b;
  };
  for (const bruta of linhas) {
    let linha = bruta;
    const cab = lerCabecalho(bruta);
    if (cab) {
      /* Outra mensagem começa aqui. O preâmbulo solto de antes fica com ela. */
      atual = novoBloco(false, [], preambulo.slice(), cab);
      atual.linhas = preambulo.filter((l) => l.trim());
      preambulo = [];
      linha = cab.resto;
    }
    if (ehTitulo(linha)) {
      if (atual && !atual.titulo) {
        /* A mensagem que começou sem título ("Bom dia", "Dani") era o preâmbulo deste título. */
        atual.titulo = true;
        atual.preambulo = atual.linhas;
        atual.linhas = [];
        atual.cru.push(linha);
        continue;
      }
      if (atual) preambulo = soltarRabo(atual).concat(preambulo);
      const cabecalho = separarRemetente(preambulo, usuarios);
      atual = novoBloco(true, cabecalho.resto, preambulo.concat(linha), null);
      atual.remetente = cabecalho.remetente;
      preambulo = [];
      continue;
    }
    if (!atual) { preambulo.push(linha); continue; }
    if (!cab || linha.trim()) {
      atual.linhas.push(linha);
      atual.cru.push(linha);
    }
  }
  if (!blocos.length && preambulo.some((l) => l.trim())) blocos.push({ titulo: false, preambulo: [], linhas: preambulo, cru: preambulo.slice(), cabecalho: null, remetente: null });
  return blocos.filter((b) => b.titulo || b.linhas.some((l) => l.trim()));
}

/* ------------------------------------------------------------------ */
/* Leitura do texto colado: status                                     */
/* ------------------------------------------------------------------ */

/**
 * Só o status de um texto colado (o bloco cortado da captura, F6), para atualizar um registro existente a partir da
 * conferência. Aceita as caixas e também o texto solto ("Status: Em andamento", defeito 6 da DIRECAO-3).
 * @returns {'concluido'|'nao_realizado'|'em_andamento'|'confirmado'|null} null sem nenhuma caixa nem texto de status
 */
export function lerStatus(texto) {
  let achou = false;
  let melhor = null;
  const linhas = limpar(texto).split('\n');
  for (const linha of linhas) {
    const s = lerLinhaStatus(linha);
    if (!s) continue;
    achou = true;
    if (s.marcado && (!melhor || PESO_STATUS[s.status] > PESO_STATUS[melhor])) melhor = s.status;
  }
  if (achou) return melhor || 'confirmado';
  for (const linha of linhas) {
    const s = statusPorTexto(linha);
    if (s) return s;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Leitura do texto colado: pessoas e horas de um registro             */
/* ------------------------------------------------------------------ */

/**
 * Entre as linhas candidatas (a última solta primeiro, depois o preâmbulo), a primeira que casa alguém ou fica
 * ambígua é a assinatura. Sem nenhuma casada, a primeira candidata vira texto de assinatura, como antes.
 * `ctx` aqui é o de contextoDoEu: o "eu" da assinatura é quem escreveu a mensagem.
 */
function escolherAssinatura(candidatas, ctx) {
  for (const cand of candidatas) {
    const r = lerAssinatura(cand, ctx.usuarios, ctx);
    if (r.ids.length || r.ambiguos.length) return { assinatura: cand, leitura: r };
  }
  const primeira = candidatas[0] || '';
  return { assinatura: primeira, leitura: primeira ? lerAssinatura(primeira, ctx.usuarios, ctx) : { ids: [], texto: '', ambiguos: [], avisos: [], eu: false } };
}

/**
 * Quem escreveu a mensagem de um bloco (GRUPO-DEZ-2026 6.1 e 6.3). É o remetente: o do cabeçalho copiado com data e
 * hora, ou a linha com o nome em cima da mensagem (`bloco.remetente`, que lerMensagens repete na mensagem seguinte do
 * mesmo remetente, como o WhatsApp mostra, e marca como `herdado`). Sem remetente nenhum, quem escreveu é `ctx.usuario`
 * só quando o texto foi digitado dentro do app (`ctx.escrita`); quem cola uma mensagem do grupo não é quem a escreveu.
 * @returns {{nome:string, pessoa:{id:string}|null, conta:boolean, herdado:boolean, ausente:boolean}} `pessoa` é o
 *   usuário do cadastro quando o remetente casa com uma pessoa; `conta` diz que casou com uma conta compartilhada;
 *   `ausente` diz que a mensagem veio sem remetente nenhum
 */
function quemEscreveu(bloco, ctx) {
  const cab = bloco.cabecalho;
  const rem = cab && cab.remetente ? { nome: cab.remetente, herdado: false } : (bloco.remetente || null);
  if (rem && rem.nome) {
    const u = casarRemetente(rem.nome, ctx.usuarios);
    return { nome: rem.nome, pessoa: u && !u.contaCompartilhada ? u : null, conta: !!(u && u.contaCompartilhada), herdado: !!rem.herdado, ausente: false };
  }
  if (ctx.escrita && ctx.usuario && ctx.usuario.id) return { nome: '', pessoa: ctx.usuario, conta: false, herdado: false, ausente: false };
  return { nome: '', pessoa: null, conta: false, herdado: false, ausente: true };
}

/** O contexto de lerAssinatura para um bloco: o "eu" é quem escreveu; sem pessoa, o nome do remetente fica em texto. */
const contextoDoEu = (quem, ctx) => Object.assign({}, ctx, { usuario: quem.pessoa ? { id: quem.pessoa.id } : null, euTexto: quem.pessoa ? '' : quem.nome });

/**
 * Quem agendou (GRUPO-DEZ-2026 6.3), na ordem:
 * 1. o remetente da própria mensagem: pessoa do cadastro vira `criadoPor`; conta compartilhada ou nome que não casa
 *    com ninguém fica em `autorTexto`, com `criadoPor` nulo (quem colou vai só para a auditoria);
 * 2. mensagem sem cabeçalho próprio: quem assinou dentro dela (a primeira pessoa da assinatura), depois o remetente
 *    herdado da mensagem anterior, pessoa ou texto;
 * 3. sem remetente nenhum: quem está com o app na mão (quem digitou, ou quem colou a mensagem sem nome), e a
 *    assinatura que não casou com ninguém fica em `autorTexto`, como antes.
 * @param {{nome:string, pessoa:object|null, herdado:boolean, ausente:boolean}} quem de quemEscreveu
 * @param {string[]} assinantes ids das pessoas que assinaram dentro da mensagem
 * @param {string} assinaturaSolta a assinatura que não casou com ninguém, ou ''
 * @returns {{criadoPor:string|null, autorTexto:string, autorDe:'remetente'|'remetente_anterior'|'assinatura'|'quem_escreve'|'quem_cola'}}
 */
function definirAutor(quem, assinantes, assinaturaSolta, ctx) {
  const naMao = ctx.usuario && ctx.usuario.id ? ctx.usuario.id : null;
  if (!quem.ausente && !quem.herdado) {
    if (quem.pessoa) return { criadoPor: quem.pessoa.id, autorTexto: '', autorDe: quem.nome ? 'remetente' : 'quem_escreve' };
    return { criadoPor: null, autorTexto: semTravessao(quem.nome), autorDe: 'remetente' };
  }
  if (assinantes.length) return { criadoPor: assinantes[0], autorTexto: '', autorDe: 'assinatura' };
  if (quem.herdado && quem.pessoa) return { criadoPor: quem.pessoa.id, autorTexto: '', autorDe: 'remetente_anterior' };
  if (quem.herdado) return { criadoPor: null, autorTexto: semTravessao(quem.nome), autorDe: 'remetente_anterior' };
  return { criadoPor: naMao, autorTexto: semTravessao(assinaturaSolta), autorDe: assinaturaSolta ? 'assinatura' : 'quem_cola' };
}

/**
 * Quem faz, a partir da assinatura lida (DIRECAO-2 5.2 e DIRECAO-3 4.3), e quem agendou (definirAutor).
 * A assinatura manda em "quem vai": casou alguém, os casados são os responsáveis e ninguém mais entra (5.2, caso C:
 * "Éber e Felipe" são só os dois, seja quem for que colou). Ficou ambígua ("Rafa"), ninguém entra até a conferência
 * responder. Sem assinatura, a equipe fica vazia: quem cola ou digita não entra na equipe por padrão (GRUPO-DEZ-2026
 * 6.2). O que não casou vira responsavelTexto.
 * @param {{assinatura:string, leitura:object}} sel de escolherAssinatura, já lida com o "eu" de quem escreveu
 * @param {object} quem de quemEscreveu
 */
function definirPessoas(sel, quem, ctx) {
  const ids = sel.leitura.ids;
  const ambigua = sel.leitura.ambiguos.length > 0;
  /* "Eu e o Ryan": quem assina é quem escreveu, não o Ryan. Sem saber quem é o "eu", a assinatura não diz quem agendou. */
  const assinantes = sel.leitura.eu ? (quem.pessoa ? [quem.pessoa.id] : []) : ids;
  const autor = definirAutor(quem, assinantes, ids.length || ambigua || sel.leitura.eu ? '' : sel.assinatura, ctx);
  return {
    criadoPor: autor.criadoPor, responsaveis: ids.slice(), autorTexto: autor.autorTexto, responsavelTexto: semTravessao(sel.leitura.texto),
    autorId: autor.autorDe === 'quem_cola' ? null : autor.criadoPor, autorDe: autor.autorDe, remetente: quem.nome,
    assinatura: sel.assinatura, ambiguos: sel.leitura.ambiguos, avisos: sel.leitura.avisos
  };
}

/** Linha só de menções: "@Éder  @ryan", "@dani @eu", "@lenilza". @returns {string[]|null} os nomes, sem o arroba */
function lerMencoes(linha) {
  const limpa = semNegrito(semMarcador(linha));
  if (!/^@/.test(limpa)) return null;
  const nomes = limpa.split('@').map((p) => compactar(p.replace(/[~,;]+/g, ' ')).replace(/\s+e$/i, '').trim()).filter(Boolean);
  return nomes.length ? nomes : null;
}

/**
 * Uma linha solta que é só gente ("Leni/Mari/Maria Eduarda", "Felipe,nena", "Felipe/Fran"): todo pedaço casa com
 * alguém do cadastro, ou sobra um nome curto só numa lista com separador. Serve para não confundir a lista de nomes
 * com uma parada do Local, e para aceitar como assinatura uma lista maior que os 24 caracteres de pareceAssinatura.
 * @returns {object|null} a leitura de lerAssinatura, ou null quando a linha não é só gente
 */
function linhaDeNomes(texto, ctx) {
  const limpa = semNegrito(semMarcador(texto));
  if (!limpa || limpa.length > 80 || limpa.includes(':') || /\d/.test(limpa)) return null;
  const r = lerAssinatura(limpa, ctx.usuarios, ctx);
  const casados = r.ids.length + r.ambiguos.length;
  if (!casados) return null;
  if (!r.texto) return r;
  const sobras = r.texto.split(', ');
  return /[\/,&+]/.test(limpa) && sobras.length === 1 && sobras[0].split(' ').length <= 2 ? r : null;
}

/**
 * A Equipe da rodada de dezembro: o campo "Equipe: Felipe/Fran" e as menções com @ ("@Éder @ryan"), juntos quando
 * vierem os dois. Diferente da assinatura antiga, aqui quem agenda pode não estar na equipe (despacho): os casados
 * são os responsáveis, e quem agendou sai de definirAutor (o remetente; sem ele, quem assinou dentro da mensagem).
 * "@eu" é quem escreveu a mensagem, nunca quem cola: remetente que é conta compartilhada ou que não casa com ninguém
 * deixa o próprio nome no texto da equipe. Pedaço que não é nome ("irei às 7:45") vai para as observações.
 * @param {string} textoEquipe o valor do campo Equipe
 * @param {string[]} mencoes os nomes marcados com @
 * @param {object} quem de quemEscreveu
 * @param {string[]} assinantes ids de quem assinou dentro da mensagem, para a autoria quando não há remetente
 */
function definirEquipe(textoEquipe, mencoes, quem, assinantes, ctx) {
  const partes = [];
  if (textoEquipe) partes.push(textoEquipe);
  if (mencoes.length) partes.push(mencoes.join('/'));
  const assinatura = partes.join('/');
  const ctxEu = contextoDoEu(quem, ctx);
  const r = lerAssinatura(assinatura, ctx.usuarios, ctxEu);
  const sobras = r.texto ? r.texto.split(', ') : [];
  const ehNome = (t) => (!/\d/.test(t) && t.split(' ').length <= 3) || (!!ctxEu.euTexto && t === compactar(ctxEu.euTexto));
  const autor = definirAutor(quem, assinantes || [], '', ctx);
  /* Sem remetente, sem assinatura e sem ninguém com o app na mão (o módulo rodando fora do app): o primeiro da equipe. */
  const criadoPor = autor.criadoPor || (autor.autorDe === 'quem_cola' ? (r.ids[0] || null) : null);
  return {
    criadoPor, responsaveis: r.ids.slice(), autorTexto: autor.autorTexto,
    responsavelTexto: semTravessao(sobras.filter(ehNome).join(', ')), autorId: autor.autorDe === 'quem_cola' ? null : criadoPor,
    autorDe: autor.autorDe, remetente: quem.nome,
    assinatura: compactar(assinatura), ambiguos: r.ambiguos, avisos: r.avisos, obs: sobras.filter((t) => !ehNome(t)), fonte: textoEquipe ? 'equipe' : 'mencoes'
  };
}

/**
 * Casa o texto do campo Veículo com a frota: apelido, nome e os apelidos de leitura do cadastro (`veiculo.apelidos`,
 * como "bongo", "onix", "a 02"), tudo sem acento. "a 02", "na 02" e "o bongô" perdem o artigo antes de comparar.
 * Igualdade vence; sem ela, inclusão com resultado único. @returns {object|null}
 */
function casarVeiculo(valor, ctx) {
  const lista = (ctx.veiculos || []).filter((v) => v && v.ativo !== false);
  const chave = (t) => util.normalizar(t).replace(/[.,;!]+/g, ' ').replace(/\s+/g, ' ').trim();
  const norm = chave(valor).replace(/^(?:com\s+)?(?:as?|os?|n[ao]s?|d[ao]s?|de)\s+/, '');
  if (!norm) return null;
  const nomes = (v) => util.unicos([v.apelido, v.nome].concat(Array.isArray(v.apelidos) ? v.apelidos : []).map(chave).filter(Boolean));
  const exatos = lista.filter((v) => nomes(v).includes(norm));
  if (exatos.length) return exatos.length === 1 ? exatos[0] : null;
  const parciais = lista.filter((v) => nomes(v).some((n) => n.includes(norm) || norm.includes(n)));
  return parciais.length === 1 ? parciais[0] : null;
}

const RE_CARONA = /^(?:(?:vou|vai|vamos|irei)\s+)?(?:de\s+)?carona(?![a-z])[\s,:]*(?:com\s+)?(?:(?:n[ao]s?|d[ao]s?|[ao]s?|em)\s+)?(.*)$/;

/** Uma linha de parada do Local: "Ed. Costa Esmeralda (Centro)", ou com o cliente no fim, "(cliente Otávio)". */
function lerParada(linha) {
  let texto = compactar(semNegrito(semMarcador(linha)));
  let clienteNome = '';
  const m = /\(\s*cliente\s+([^()]+)\)\s*$/i.exec(texto);
  if (m) { clienteNome = compactar(m[1]); texto = texto.slice(0, m.index).trim(); }
  const curto = texto ? lugarCurto(texto) : null;
  return { clienteNome: semTravessao(clienteNome), localTexto: semTravessao(curto ? curto.texto : texto) };
}

/**
 * O quando de um item, já com as horas (GRUPO-DEZ-2026, seção 5). `base.quando` vem de lerQuando; os caminhos antigos
 * (lista, texto livre, dois períodos) só trazem `base.periodo`, que cai no mesmo lugar de antes.
 * - hora: a hora lida, fim pela duração do tipo; depois_das: a hora como início aproximado; primeiro_horario: o começo
 *   da manhã do dia, aproximado; manha, tarde e dia_todo: as faixas do dia (ctx.horasDoPeriodo);
 * - agora: a hora da mensagem (cabeçalho copiado) ou do relógio de quem cola (ctx.agoraMin), arredondada para 5 min,
 *   quando a data é hoje e o "pela manhã" bate com o relógio; senão vira o turno escrito ou dia todo, com aviso;
 * - "até 16:30" encurta o fim.
 */
function resolverQuando(base, tipo, ctx) {
  const iso = base.data || ctx.hoje;
  const dur = tipo && Number(tipo.duracaoPadraoMin) > 0 ? Number(tipo.duracaoPadraoMin) : DURACAO_SEM_TIPO_MIN;
  const fimDe = (ini) => util.minParaHora(Math.min(util.horaParaMin(ini) + dur, 23 * 60 + 59));
  const avisos = [];
  let quando = QUANDO_TEXTO[base.quando] ? base.quando : (QUANDO_DO_PERIODO[base.periodo] || 'dia_todo');
  let horaInicio = base.horaInicio || null;
  let horaFim = base.horaFim || null;
  if (quando === 'agora') {
    const temRelogioDaMensagem = typeof base.relogio === 'number';
    const relogio = temRelogioDaMensagem ? base.relogio : (typeof ctx.agoraMin === 'number' ? ctx.agoraMin : util.agoraMin());
    const turnoDoRelogio = relogio < 13 * 60 ? 'manha' : 'tarde';
    if ((temRelogioDaMensagem || iso === ctx.hoje) && (!base.turno || base.turno === turnoDoRelogio)) {
      horaInicio = util.minParaHora(Math.min(util.arredondarMin(relogio, 5, 'perto'), 23 * 60 + 55));
      horaFim = null;
      quando = iso === ctx.hoje ? 'agora' : 'hora';
    } else if (base.turno) quando = base.turno;
    else { quando = 'dia_todo'; avisos.push(AVISO_AGORA_SEM_HORA); }
  }
  if ((quando === 'hora' || quando === 'depois_das') && !horaInicio) quando = 'dia_todo';
  let saida;
  if (quando === 'hora' || quando === 'agora') {
    saida = { quando, periodo: 'hora', horaInicio, horaFim: horaFim || fimDe(horaInicio), horaAproximada: false };
  } else if (quando === 'depois_das') {
    saida = { quando, periodo: 'hora', horaInicio, horaFim: fimDe(horaInicio), horaAproximada: true };
  } else if (quando === 'primeiro_horario') {
    const manha = horasDoRegistro(iso, 'manha', null, null, tipo, ctx);
    saida = { quando, periodo: 'manha', horaInicio: manha.horaInicio, horaFim: fimDe(manha.horaInicio), horaAproximada: true };
  } else {
    const periodo = PERIODO_DO_QUANDO[quando];
    const h = horasDoRegistro(iso, periodo, null, null, tipo, ctx);
    saida = { quando, periodo, horaInicio: h.horaInicio, horaFim: h.horaFim, horaAproximada: true };
  }
  if (base.ate && util.horaParaMin(base.ate) > util.horaParaMin(saida.horaInicio)) saida.horaFim = base.ate;
  saida.avisos = avisos;
  return saida;
}

/** Horas de início e fim conforme o período, o tipo e a data (as faixas de regras.horasDoPeriodo quando vierem). */
function horasDoRegistro(data, periodo, horaInicio, horaFim, tipo, ctx) {
  const iso = data || ctx.hoje;
  if (periodo === 'hora') {
    if (!horaFim) {
      const dur = tipo && Number(tipo.duracaoPadraoMin) > 0 ? Number(tipo.duracaoPadraoMin) : DURACAO_SEM_TIPO_MIN;
      horaFim = util.minParaHora(Math.min(util.horaParaMin(horaInicio) + dur, 23 * 60 + 59));
    }
    return { horaInicio, horaFim };
  }
  const h = typeof ctx.horasDoPeriodo === 'function' ? ctx.horasDoPeriodo(iso, periodo, tipo ? tipo.setorPadrao : null) : null;
  return h && h.horaInicio && h.horaFim ? { horaInicio: h.horaInicio, horaFim: h.horaFim } : horasPadrao(iso, periodo);
}

/** Cliente: nunca vincula sozinho; um resultado único vira sugestão. */
function sugerirCliente(nome, ctx) {
  if (!nome || !Array.isArray(ctx.clientes)) return null;
  const norm = util.normalizar(nome).trim();
  if (!norm) return null;
  const achados = ctx.clientes.filter((cl) => cl && cl.ativo !== false && util.normalizar(cl.nome).includes(norm));
  return achados.length === 1 ? { id: achados[0].id, nome: achados[0].nome, endereco: (achados[0].enderecos || [])[0] || null } : null;
}

/**
 * Monta um item da conferência a partir do que foi lido. `base` traz os campos já decididos; aqui entram as horas,
 * o tipo casado e a forma final no formato de `agendamentos`.
 */
function montarItem(base, ctx) {
  const tipos = (ctx.tipos || []).filter((t) => t && t.ativo !== false);
  /* Tipo de serviço no grupo é sempre texto livre ("entrega de banquetas", "natal e medidas"). Só o nome igual ao do
     cadastro vira o tipo cadastrado; um tipo parecido ("Entrega") empresta o setor e a duração, e o texto da pessoa
     fica inteiro, porque é nele que está o que vai ser feito. */
  const tipo = base.tipoTexto ? casarCadastro(base.tipoTexto, tipos, ['nome'], { exato: true }) : null;
  const parecido = !tipo && base.tipoTexto && !base.tipoExato ? casarCadastro(base.tipoTexto, tipos, ['nome']) : null;
  const avisos = base.avisos.slice();
  if (!base.tipoTexto) avisos.push('Sem tipo de serviço: escreva o que vai fazer antes de gravar');
  if (!base.data) avisos.push(AVISO_SEM_DATA);
  const horas = resolverQuando(base, tipo || parecido, ctx);
  for (const aviso of horas.avisos) avisos.push(aviso);
  /* Carona (GRUPO-DEZ-2026 1.5): a pessoa vai de passageira num carro que já está em outro serviço. O carro casado
     vai em `carona`, nunca em `veiculoId`, para não reservar o carro; sem casar, o texto inteiro fica no veículo. */
  const carroDaCarona = base.caronaTexto != null ? casarVeiculo(base.caronaTexto, ctx) : null;
  const ehCarona = base.caronaTexto != null;
  if (ehCarona && !carroDaCarona) avisos.push('Carona sem carro reconhecido: escolha em qual carro');
  const veiculo = !ehCarona && base.veiculoTexto ? casarVeiculo(base.veiculoTexto, ctx) : null;
  let status = base.status || 'confirmado';
  /* A caixa "Em andamento" já nasce marcada no grupo (GRUPO-DEZ-2026 1.7): serviço de data futura, ou de hoje com hora
     marcada que ainda não chegou (só com o relógio de ctx.agoraMin), é A realizar. */
  if (status === 'em_andamento' && base.data) {
    const futuro = base.data > ctx.hoje || (base.data === ctx.hoje && typeof ctx.agoraMin === 'number' && horas.periodo === 'hora' && util.horaParaMin(horas.horaInicio) > ctx.agoraMin);
    if (futuro) { status = 'confirmado'; avisos.push(AVISO_CAIXA_FUTURA); }
  }
  if (status === 'nao_realizado') avisos.push('Marcado como não realizado sem motivo: informe o motivo na conferência');
  if (base.sequencia) avisos.push(AVISO_SEQUENCIA);
  const pessoas = base.pessoas;
  const obs = base.obs.concat(pessoas.obs || []);
  const campos = {
    tipoId: tipo ? tipo.id : null, tipoLivre: tipo ? '' : semTravessao(base.tipoTexto), setorId: (tipo || parecido) ? ((tipo || parecido).setorPadrao || null) : null,
    data: base.data || null, quando: horas.quando, periodo: horas.periodo, horaInicio: horas.horaInicio, horaFim: horas.horaFim, horaAproximada: horas.horaAproximada,
    clienteId: null, clienteNome: semTravessao(base.clienteNome), endereco: null, localTexto: semTravessao(base.localTexto),
    paradas: (base.paradas || []).filter((p) => p && (p.localTexto || p.clienteNome)),
    veiculoId: veiculo ? veiculo.id : null,
    veiculoTexto: ehCarona ? (carroDaCarona ? '' : semTravessao(compactar('carona ' + base.caronaTexto))) : (veiculo ? '' : semTravessao(base.veiculoTexto)),
    carona: carroDaCarona ? { veiculoId: carroDaCarona.id } : null,
    responsaveis: pessoas.responsaveis, responsavelTexto: pessoas.responsavelTexto, equipeId: null, semCarroConfirmado: false,
    criadoPor: pessoas.criadoPor, autorTexto: pessoas.autorTexto,
    cientes: [], depoisDeId: null,
    status, motivoNaoRealizado: null,
    obs: semTravessao(obs.filter(Boolean).join('\n')),
    mensagemOriginal: base.mensagemOriginal,
    origem: 'whatsapp',
    confianca: base.confianca
  };
  return {
    campos, avisos: avisos.concat(pessoas.avisos), clienteSugerido: sugerirCliente(base.clienteNome, ctx),
    assinatura: pessoas.assinatura, autorId: pessoas.autorId, confianca: base.confianca,
    remetente: pessoas.remetente || '', autorDe: pessoas.autorDe || '',
    ambiguos: pessoas.ambiguos, suposicoes: base.suposicoes || [],
    equipeLidaDe: pessoas.fonte || (pessoas.assinatura ? 'assinatura' : ''),
    tipoParecido: parecido ? { id: parecido.id, nome: parecido.nome } : null,
    sequencia: base.sequencia ? { texto: base.sequencia } : null
  };
}

const vazio = () => ({ itens: [], presencas: [], avisos: [], statusSolto: null });

/* ------------------------------------------------------------------ */
/* Leitura do texto colado: o bloco com modelo                         */
/* ------------------------------------------------------------------ */

/**
 * A citação de resposta (DIRECAO-3 5.1, bônus): o texto copiado de uma resposta vem com a mensagem citada colada no
 * começo (título ou um ou dois rótulos, sem caixa de status) e depois um texto curto sem rótulo, com hora ou data
 * própria. A primeira parte é descartada e só a resposta é lida. Conservador de propósito: sempre com aviso.
 * @returns {string[]|null} as linhas da resposta, ou null quando não é citação
 */
function separarCitacao(bloco) {
  let rotulos = 0;
  let ultimoRotulo = -1;
  const linhas = bloco.linhas;
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    if (!l.trim()) continue;
    if (lerLinhaStatus(l)) return null;
    const campo = lerCampo(l);
    if (campo && campo.campo) { rotulos++; ultimoRotulo = i; }
  }
  if (rotulos > 2 || (!bloco.titulo && !rotulos)) return null;
  const corpo = linhas.slice(ultimoRotulo + 1).filter((l) => l.trim());
  if (!corpo.length || corpo.length > 3) return null;
  if (corpo.some((l) => { const c = lerCampo(l); return c && c.campo; })) return null;
  const temDadoProprio = corpo.some((l) => DATA_NUMERICA.test(l) || /\d{1,2}[:h]\d{2}\b|\d{1,2}\s*h\b/i.test(l) || DATA_PALAVRA.test(util.normalizar(l)));
  const temCorpo = corpo.some((l) => !pareceAssinatura(l) || /\d/.test(l));
  if (!temDadoProprio || !temCorpo) return null;
  const antes = linhas.slice(0, ultimoRotulo + 1).filter((l) => l.trim());
  return antes.length || bloco.titulo ? corpo : null;
}

function lerBloco(bloco, ctx, indice, opcoes = {}) {
  const hoje = ctx.hoje;
  if (!opcoes.semCitacao) {
    const corpo = separarCitacao(bloco);
    if (corpo) {
      const r = lerBloco({ titulo: false, preambulo: [], linhas: corpo, cru: bloco.cru, cabecalho: bloco.cabecalho, remetente: bloco.remetente || null }, ctx, indice, { semCitacao: true });
      r.avisos.unshift(AVISO_CITACAO);
      return r;
    }
  }
  const avisos = [];
  const campos = { data: '', cliente: '', periodo: '', tipo: '', local: '', veiculo: '', equipe: '' };
  const vistos = new Set();
  const obs = [];
  const soltas = [];
  const posStatus = [];
  const mencoes = [];
  const paradas = [];
  let rotulos = 0;
  let algumaCaixa = false;
  let statusMarcado = null;
  let statusEscrito = null;
  let dentroDoStatus = false;
  /* O campo da linha imediatamente anterior, sem linha em branco no meio: é o que permite ler o valor na linha de
     baixo ("Tipo de serviço:" e depois "Instalação de trilhos") e o Local em várias linhas (uma parada por linha). */
  let anterior = null;
  const tirarMencoes = (valor) => {
    const pos = String(valor || '').indexOf('@');
    if (pos < 0) return String(valor || '');
    for (const nome of (lerMencoes(valor.slice(pos)) || [])) mencoes.push(nome);
    return valor.slice(0, pos).trim();
  };

  for (const linha of bloco.linhas) {
    if (!linha.trim()) { anterior = null; continue; }
    const caixa = lerLinhaStatus(linha);
    if (caixa) {
      algumaCaixa = true;
      anterior = null;
      if (caixa.marcado && (!statusMarcado || PESO_STATUS[caixa.status] > PESO_STATUS[statusMarcado])) statusMarcado = caixa.status;
      continue;
    }
    /* Menções com @ (variantes de cortinas e da vendedora): quem foi marcado é a equipe, esteja a linha depois do
       veículo ou depois do "Status: a realizar". */
    const marcados = lerMencoes(linha);
    if (marcados) { for (const nome of marcados) mencoes.push(nome); anterior = null; continue; }
    const campo = lerCampo(linha);
    if (campo && campo.campo === 'status') {
      dentroDoStatus = true;
      anterior = null;
      rotulos++;
      /* "Status: Em andamento" ou "Status: a realizar" escrito no rótulo (defeito 6): o texto solto vale como a caixa. */
      const valor = tirarMencoes(campo.valor);
      if (valor) { const st = lerStatus(valor); if (st) statusEscrito = st; }
      continue;
    }
    if (campo && campo.campo === 'obs') { rotulos++; anterior = null; if (campo.valor) obs.push(campo.valor); continue; }
    if (campo && campo.campo) {
      rotulos++;
      dentroDoStatus = false;
      /* O mesmo rótulo duas vezes no mesmo bloco: o primeiro vale, o segundo vira observação. */
      if (vistos.has(campo.campo)) { anterior = null; if (campo.valor) obs.push(campo.rotulo + ': ' + campo.valor); continue; }
      vistos.add(campo.campo);
      campos[campo.campo] = campo.campo === 'veiculo' ? tirarMencoes(campo.valor) : campo.valor;
      anterior = campo.campo;
      continue;
    }
    if (campo) {
      anterior = null;
      avisos.push('Não entendi o campo "' + campo.rotulo + '", ficou nas observações');
      obs.push(campo.rotulo + ': ' + campo.valor);
      continue;
    }
    if (dentroDoStatus) { posStatus.push(linha); continue; }
    if (anterior && ['tipo', 'cliente', 'local'].includes(anterior) && !linhaDeNomes(linha, ctx)) {
      const texto = compactar(semNegrito(semMarcador(linha)));
      if (!campos[anterior]) { campos[anterior] = texto; continue; }
      if (anterior === 'local') { paradas.push(lerParada(linha)); continue; }
    }
    anterior = null;
    soltas.push(linha);
  }

  /* Sem título, sem rótulo e sem caixa: não é o modelo. Pode ser lista, check-in ou texto livre (5.1). */
  if (!bloco.titulo && !rotulos && !algumaCaixa) return lerSemModelo(bloco, ctx, indice);

  /* Só caixas, sem título e sem data: é o status de um registro que já existe (F6). */
  if (!bloco.titulo && !campos.data && algumaCaixa && !Object.values(campos).some(Boolean) && !obs.length) {
    return { itens: [], presencas: [], avisos: [AVISO_STATUS_SOLTO], statusSolto: statusMarcado || statusEscrito || 'confirmado' };
  }

  /* Status: a caixa marcada e o texto escrito, vence o mais avançado. Uma exceção, da variante da vendedora: "Status:
     a realizar" escrito vence a caixa Em andamento, que no grupo já nasce marcada (GRUPO-DEZ-2026 1.7). */
  let status = statusMarcado;
  if (statusEscrito && (!status || PESO_STATUS[statusEscrito] > PESO_STATUS[status] || (statusEscrito === 'confirmado' && status === 'em_andamento'))) status = statusEscrito;

  /* Data, e o resto da linha da data quando traz a hora ou o quando ("15/12 as 08:30", "16/12 quarta-feira dia todo",
     "15/12 terça - feira após 17:30hs"). O campo Período, quando existe, manda ("agora pela manhã"). */
  let data = campos.data ? lerData(campos.data, hoje) : null;
  if (campos.data && !data) avisos.push('A data "' + campos.data + '" não é uma data que eu entenda');
  const daData = data ? lerQuando(restoSemData(campos.data)) : null;
  let q = daData;
  if (campos.periodo) {
    const doPeriodo = lerQuando(campos.periodo);
    if (!doPeriodo) {
      avisos.push('Não entendi o período "' + campos.periodo + '", ficou como dia todo');
      obs.push(ROTULOS.periodo + ': ' + campos.periodo);
    } else {
      q = Object.assign({}, doPeriodo);
      if (daData && daData.naSequencia && !q.naSequencia) { q.naSequencia = true; q.sequencia = daData.sequencia; }
      if (!q.quando && daData && daData.quando) Object.assign(q, { quando: daData.quando, hora: daData.hora, horaFim: daData.horaFim, turno: daData.turno });
    }
  }
  const cab = bloco.cabecalho;
  /* "Agora" precisa de relógio: a hora do cabeçalho copiado vale quando a mensagem é do mesmo dia da data escrita. */
  const relogio = cab && cab.hora && data && lerData(cab.data, hoje) === data ? util.horaParaMin(cab.hora) : null;
  if (q && q.ate) obs.push('Até ' + q.ate);
  /* "Na sequência da entrega de BC" é ordem na rota, não hora: vira observação e sinaliza a sequência para a conferência. */
  if (q && q.naSequencia) obs.push(q.sequencia ? 'Na sequência de: ' + q.sequencia : 'Na sequência de outro serviço');
  const sequencia = q && q.naSequencia ? (q.sequencia || 'outro serviço') : '';

  /* Local: taquigrafia só quando é o valor inteiro (caso 8); endereço passa intocado. */
  const suposicoes = [];
  let localTexto = campos.local;
  const curto = campos.local ? lugarCurto(campos.local) : null;
  if (curto) {
    localTexto = curto.texto;
    if (curto.suposicao) { suposicoes.push(curto.suposicao); avisos.push(curto.suposicao); }
  }

  /* Veículo: "carona na 02" não é carro do serviço, é carona. */
  let veiculoTexto = campos.veiculo;
  let caronaTexto = null;
  const carona = veiculoTexto ? RE_CARONA.exec(util.normalizar(veiculoTexto).trim()) : null;
  if (carona) { caronaTexto = carona[1].trim(); veiculoTexto = ''; }

  /* Quem vai. Rodada de dezembro: o campo Equipe e as menções mandam, e quem agenda pode não estar na equipe. Sem
     nenhum dos dois vale a assinatura de antes: linhas soltas (a última primeiro), linhas depois do status que casam
     alguém, depois o preâmbulo; uma lista de nomes inteira ("Leni/Mari/Maria Eduarda") vale mesmo passando de 24
     caracteres. Sem assinatura nenhuma a equipe fica vazia. O "eu" e quem agendou saem de quem escreveu a mensagem. */
  const quem = quemEscreveu(bloco, ctx);
  const ctxEu = contextoDoEu(quem, ctx);
  const limpa = (l) => semNegrito(semMarcador(l));
  const assina = (l) => pareceAssinatura(l) || !!linhaDeNomes(l, ctx);
  const casaAlguem = (l) => { const r = lerAssinatura(l, ctx.usuarios, ctx); return r.ids.length > 0 || r.ambiguos.length > 0; };
  const candidatas = soltas.slice().reverse().map(limpa).filter(assina);
  const depoisDoStatus = posStatus.map(limpa).filter((l) => assina(l) && casaAlguem(l));
  const doPreambulo = bloco.preambulo.slice().reverse().map(limpa).filter(assina);
  let pessoas;
  let assinaturaUsada = '';
  if (campos.equipe || mencoes.length) {
    /* Com a equipe dita, uma linha solta que é só gente ainda diz quem escreveu, quando a mensagem veio sem remetente. */
    let assinantes = [];
    for (const cand of candidatas.concat(depoisDoStatus, doPreambulo)) {
      const r = lerAssinatura(cand, ctx.usuarios, ctxEu);
      if (r.ids.length && !r.texto && !r.ambiguos.length) { assinantes = r.ids; break; }
    }
    pessoas = definirEquipe(campos.equipe, mencoes, quem, assinantes, ctx);
  } else {
    const sel = escolherAssinatura(candidatas.concat(depoisDoStatus, doPreambulo), ctxEu);
    pessoas = definirPessoas(sel, quem, ctx);
    assinaturaUsada = sel.assinatura;
  }
  const ehAssinatura = (l, lista) => (assinaturaUsada ? l === assinaturaUsada || lista.includes(l) : false);
  for (const linha of soltas) {
    const l = limpa(linha);
    if (l && !ehAssinatura(l, candidatas)) obs.push(l);
  }
  for (const linha of posStatus) {
    const l = limpa(linha);
    if (l && !ehAssinatura(l, depoisDoStatus)) obs.push(l);
  }

  const base = {
    data, quando: q ? q.quando : null, turno: q ? q.turno : null, ate: q ? q.ate : null, relogio, sequencia,
    periodo: 'dia', horaInicio: q ? q.hora : null, horaFim: q ? q.horaFim : null,
    clienteNome: campos.cliente, localTexto, paradas, veiculoTexto, caronaTexto,
    status: status || 'confirmado', obs, pessoas, avisos, suposicoes, confianca: 'alta',
    mensagemOriginal: bloco.cru.join('\n').trim(), tipoTexto: campos.tipo, tipoExato: false
  };

  /* Dois períodos na mesma linha (caso 2): um registro de manhã e outro à tarde, cada um com o seu texto. */
  const dois = campos.tipo ? DOIS_PERIODOS.exec(campos.tipo) : null;
  if (dois && dois[1].trim() && dois[2].trim()) {
    const manha = Object.assign({}, base, { quando: 'manha', turno: null, ate: null, periodo: 'manha', horaInicio: null, horaFim: null, tipoTexto: dois[1].trim(), tipoExato: true });
    const tarde = Object.assign({}, base, { quando: 'tarde', turno: null, ate: null, periodo: 'tarde', horaInicio: null, horaFim: null, tipoTexto: dois[2].trim(), tipoExato: true, avisos: [] });
    return { itens: [montarItem(manha, ctx), montarItem(tarde, ctx)], presencas: [], avisos: [], statusSolto: null };
  }
  return { itens: [montarItem(base, ctx)], presencas: [], avisos: [], statusSolto: null };
}

/* ------------------------------------------------------------------ */
/* Leitura do texto colado: sem modelo (lista, check-in, texto livre)  */
/* ------------------------------------------------------------------ */

function lerSemModelo(bloco, ctx, indice) {
  const linhas = bloco.linhas.map((l) => l.trim()).filter(Boolean);
  if (!linhas.length) return Object.assign(vazio(), { avisos: [AVISO_NADA] });
  const cru = bloco.cru.join('\n').trim();

  /* Caso 1: lista de tarefas, primeira linha só com a data e linhas em marcador. */
  if (ehLinhaSoDeData(linhas[0], ctx.hoje) && linhas.slice(1).some(ehMarcadorDeLista)) return lerLista(bloco, linhas, cru, ctx);

  /* Caso 9: check-in de uma palavra. */
  const p = lerPresenca(linhas.join('\n'), ctx);
  if (p) {
    const cab = bloco.cabecalho;
    const remetente = cab ? casarUsuario(cab.remetente, ctx.usuarios) : null;
    return {
      itens: [], statusSolto: null, avisos: [],
      presencas: [{
        userId: remetente && !remetente.contaCompartilhada ? remetente.id : null,
        assinatura: cab ? cab.remetente : '',
        lugar: p.lugar, lugarTexto: p.lugarTexto, hora: cab ? cab.hora : null, confianca: p.confianca,
        mensagemOriginal: cru
      }]
    };
  }

  /* Caso 3: texto livre. */
  return lerTextoLivre(bloco, linhas, cru, ctx);
}

/** Caso 1 (DIRECAO-3 5.1): cada linha em marcador vira um registro com a mesma data e a mesma assinatura. */
function lerLista(bloco, linhas, cru, ctx) {
  const data = lerData(linhas[0], ctx.hoje);
  const marcadas = linhas.slice(1).filter(ehMarcadorDeLista);
  const outras = linhas.slice(1).filter((l) => !ehMarcadorDeLista(l) && !ehSaudacao(l));
  const limpa = (l) => semNegrito(semMarcador(l));
  const candidatas = outras.slice().reverse().map(limpa).filter(pareceAssinatura).concat(bloco.preambulo.slice().reverse().map(limpa).filter(pareceAssinatura));
  const quem = quemEscreveu(bloco, ctx);
  const sel = escolherAssinatura(candidatas, contextoDoEu(quem, ctx));
  const pessoas = definirPessoas(sel, quem, ctx);
  const obsComuns = outras.map(limpa).filter((l) => l && l !== sel.assinatura && !candidatas.includes(l));
  const itens = marcadas.map((linha) => {
    let texto = compactar(semNegrito(semMarcador(linha)));
    let periodo = 'dia';
    let horaInicio = null;
    let horaFim = null;
    const hora = /^(\d{1,2}[:h]\d{2}|\d{1,2}\s*h)\b\s*(?:hrs|hr|horas)?\s*[-:]?\s*/i.exec(texto);
    if (hora) {
      const p = lerPeriodo(hora[1]);
      if (p && p.periodo === 'hora') { periodo = 'hora'; horaInicio = p.horaInicio; horaFim = p.horaFim || null; texto = texto.slice(hora[0].length).trim(); }
    }
    let clienteNome = '';
    const sep = /(?:\s+-\s*|\s*-\s+)/.exec(texto);
    if (sep && sep.index > 0) {
      clienteNome = texto.slice(0, sep.index).trim();
      texto = texto.slice(sep.index + sep[0].length).trim();
    }
    let localTexto = '';
    const obs = [];
    const suposicoes = [];
    const parenteses = /\(([^()]*)\)\s*$/.exec(texto);
    if (parenteses) {
      const conteudo = parenteses[1].trim();
      const curto = lugarCurto(conteudo);
      if (curto) { localTexto = curto.texto; if (curto.suposicao) suposicoes.push(curto.suposicao); }
      else if (conteudo) obs.push(conteudo);
      texto = texto.slice(0, parenteses.index).trim();
    }
    return montarItem({
      data, periodo, horaInicio, horaFim, clienteNome, localTexto, veiculoTexto: '',
      status: 'confirmado', obs: obs.concat(obsComuns), pessoas, avisos: suposicoes.slice(), suposicoes, confianca: 'media',
      mensagemOriginal: cru, tipoTexto: texto, tipoExato: true
    }, ctx);
  });
  return { itens, presencas: [], avisos: [], statusSolto: null };
}

/** Texto igual em tamanho ao original, minúsculo e sem acento, para achar posições e cortar no original. */
function alinhado(texto) {
  return String(texto || '').split('').map((ch) => { const n = util.normalizar(ch); return n.length === 1 ? n : ch.toLowerCase(); }).join('');
}

/** Corta do original tudo o que a regex casa no texto alinhado. */
function cortarPor(texto, regex) {
  const norm = alinhado(texto);
  const re = new RegExp(regex.source, regex.flags.includes('g') ? regex.flags : regex.flags + 'g');
  let saida = '';
  let pos = 0;
  let m;
  while ((m = re.exec(norm))) {
    saida += texto.slice(pos, m.index) + ' ';
    pos = m.index + m[0].length;
    if (!m[0].length) re.lastIndex++;
  }
  return saida + texto.slice(pos);
}

const HORA_SOLTA = /\b\d{1,2}:\d{2}\s*(?:hrs|hr|horas|h)?\b|\b\d{1,2}\s*h(?:rs|oras)?\b/;
const FRASE_PERIODO = /\b(?:agora\s+)?(?:de\s+|pela\s+|a\s+|na\s+|no\s+)?(?:manha|tarde|dia todo|dia inteiro)\b\s*,?/;
const FRASE_CLIENTE = /\b(?:no|na|do|da|o|a)?\s*cliente\s+([^,.;]+)[,.;]?/i;
/* O dia da semana que acompanha a data escrita em número ("12/12 sábado", "15/12 terça - feira"): é redundante. */
const DIA_SEMANA_SOLTO = /(?:^|[^a-z])(?:segunda|terca|quarta|quinta|sexta|sabado|domingo)(?:\s*-?\s*feira)?(?![a-z])/;
const FRASE_AGORA = /(?:^|[^a-z])agora(?![a-z])/;
const FRASE_CARONA = /(?:^|[^a-z])(?:(?:vou|vai|vamos|irei)\s+)?(?:de\s+)?carona(?![a-z])(?:\s+com)?(?:\s+(?:n[ao]s?|d[ao]s?|[ao]s?|em))?(?:\s+([a-z0-9]+))?/;
/* Palavra antes de um número que faz dele endereço, e não o carro "02" ou "06". */
const ANTES_DE_NUMERO_DE_ENDERECO = /(?:rua|r|av|avenida|apto|ap|apartamento|sala|numero|n|casa|lote|bloco|quadra|km|sl)\.?$/;

/** Como cortarPor, mas só a primeira ocorrência. */
function cortarPrimeiro(texto, regex) {
  const m = new RegExp(regex.source, regex.flags.replace('g', '')).exec(alinhado(texto));
  return m ? texto.slice(0, m.index) + ' ' + texto.slice(m.index + m[0].length) : texto;
}

/**
 * O carro escrito no meio de uma linha solta ("... BC bongô", "... morretes carona na 02", "... floripa 06"). A carona
 * vem primeiro, porque "carona na 02" não reserva a 02. Carro chamado por número só vale com "na", "no" ou "com a" na
 * frente, ou no fim da linha sem palavra de endereço antes ("rua 02" continua sendo rua).
 * @returns {{corpo:string, veiculoTexto:string, caronaTexto:string|null}}
 */
function carroNoTexto(corpo, ctx) {
  const norm = alinhado(corpo);
  const carona = FRASE_CARONA.exec(norm);
  if (carona) {
    const carro = carona[1] ? casarVeiculo(carona[1], ctx) : null;
    const fim = carona.index + carona[0].length - (carona[1] && !carro ? carona[1].length : 0);
    return { corpo: corpo.slice(0, carona.index) + ' ' + corpo.slice(fim), veiculoTexto: '', caronaTexto: carro ? carona[1] : '' };
  }
  const chave = (t) => util.normalizar(t).replace(/\s+/g, ' ').trim();
  const nomes = [];
  for (const v of (ctx.veiculos || []).filter((x) => x && x.ativo !== false)) {
    for (const n of util.unicos([v.apelido, v.nome].concat(Array.isArray(v.apelidos) ? v.apelidos : []).map(chave).filter(Boolean))) nomes.push({ n, v });
  }
  nomes.sort((x, y) => y.n.length - x.n.length);
  for (const { n, v } of nomes) {
    const re = new RegExp('(?:^|[^a-z0-9])((?:com\\s+)?(?:n[ao]|[ao])\\s+)?' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z0-9])');
    const m = re.exec(norm);
    if (!m) continue;
    const artigo = m[1] || '';
    const inicio = m.index + m[0].length - n.length - artigo.length;
    const fim = m.index + m[0].length;
    if (/^\d+$/.test(n)) {
      const comPreposicao = /^(?:com\s+[ao]|n[ao])\s+$/.test(artigo);
      const noFim = !norm.slice(fim).replace(/[^a-z0-9]/g, '');
      const antes = norm.slice(0, inicio).trim();
      if (!comPreposicao && !(noFim && antes && !ANTES_DE_NUMERO_DE_ENDERECO.test(antes))) continue;
    }
    return { corpo: corpo.slice(0, inicio) + ' ' + corpo.slice(fim), veiculoTexto: v.apelido || v.nome || n, caronaTexto: null };
  }
  return { corpo, veiculoTexto: '', caronaTexto: null };
}

/**
 * Caso 3 (DIRECAO-3 5.1): texto corrido sem modelo, que é também a linha do "Escrever como no grupo" da tela Agendar
 * ("16/12 08:30 instalação de trilhos BC bongô"). Data por "hoje", "amanhã", dia da semana ou dd/mm (senão hoje); o
 * quando pelas formas da seção 3 de GRUPO-DEZ-2026 (lerQuando: hora, "as 18", manhã, tarde, dia todo, agora, primeiro
 * horário, "após 17:30hs", "até 16:30"); o carro pela frota ou "carona na 02"; a equipe pelas menções com @; "na
 * sequência de ..." no fim da linha; cliente só quando a palavra "cliente" está escrita certa; assinatura na última
 * linha; o resto vira o que vai ser feito. Confiança baixa, e sempre com o aviso para conferir.
 */
function lerTextoLivre(bloco, todas, cru, ctx) {
  const linhas = todas.filter((l) => !ehSaudacao(l));
  if (!linhas.length) return Object.assign(vazio(), { avisos: [AVISO_NADA] });
  let assinaturaLinha = '';
  const ultima = linhas[linhas.length - 1];
  if (linhas.length > 1 && (pareceAssinatura(ultima) || /^eu\s+e\b/.test(util.normalizar(ultima)))) {
    assinaturaLinha = semNegrito(semMarcador(ultima));
    linhas.pop();
  }
  let corpo = compactar(linhas.map((l) => semNegrito(semMarcador(l))).join(' '));
  if (!assinaturaLinha) {
    /* "Atendimento hoje 09:30 - rafa": o nome no fim da linha, depois do traço. */
    const m = /\s+-\s+([^-]{1,24})$/.exec(corpo);
    if (m && pareceAssinatura(m[1])) {
      const r = lerAssinatura(m[1], ctx.usuarios, ctx);
      if (r.ids.length || r.ambiguos.length) { assinaturaLinha = m[1].trim(); corpo = corpo.slice(0, m.index).trim(); }
    }
  }
  if (corpo.split(' ').filter((p) => /[a-zÀ-ÿ]/i.test(p)).length < 2 && !assinaturaLinha) return Object.assign(vazio(), { avisos: [AVISO_NADA] });

  let data = null;
  const norm = alinhado(corpo);
  const mNum = DATA_NUMERICA.exec(norm);
  if (mNum) data = lerData(mNum[0], ctx.hoje);
  if (data) corpo = cortarPrimeiro(cortarPor(corpo, DATA_NUMERICA), DIA_SEMANA_SOLTO);
  else {
    const mPal = DATA_PALAVRA.exec(norm);
    if (mPal) { data = lerData(mPal[1], ctx.hoje); if (data) corpo = cortarPor(corpo, new RegExp('\\b' + mPal[0] + '\\b')); }
  }
  if (!data) data = ctx.hoje;

  /* Menções com @ no meio da linha: são a equipe, e quem escreve pode não estar nela. */
  const mencoes = [];
  corpo = corpo.replace(/@([0-9A-Za-zÀ-ÿ]+)/g, (tudo, nome) => { mencoes.push(nome); return ' '; });

  const carro = carroNoTexto(corpo, ctx);
  corpo = carro.corpo;

  /* "Na sequência da entrega de BC" no fim da linha é ordem na rota. No começo, o que vem depois é o próprio serviço,
     e a frase fica no texto para a pessoa arrumar na conferência. */
  const obs = [];
  let sequencia = '';
  const seq = RE_SEQUENCIA.exec(alinhado(corpo));
  if (seq && /[a-z]{3}/.test(alinhado(corpo.slice(0, seq.index)).replace(DIA_SEMANA_SOLTO, ' '))) {
    const resto = corpo.slice(seq.index + seq[0].length - seq[1].length).replace(/[.;,\s]+$/, '').trim();
    sequencia = resto || 'outro serviço';
    obs.push(resto ? 'Na sequência de: ' + resto : 'Na sequência de outro serviço');
    corpo = corpo.slice(0, seq.index);
  }

  let q = seq && !sequencia ? null : lerQuando(corpo);
  if (q && q.quando === 'hora') {
    /* "a 3 clientes" não é hora: fora do modelo, número solto só vale depois de "as". */
    const n = alinhado(corpo);
    const p = lerPeriodo(n);
    if (!(p && p.periodo === 'hora') && !/(?:^|[^a-z])as\s+\d/.test(n)) q = Object.assign({}, q, { quando: q.turno, hora: null, horaFim: null });
  }
  if (q) {
    if (q.ate) { corpo = cortarPrimeiro(corpo, RE_ATE); obs.push('Até ' + q.ate); }
    if (q.quando === 'depois_das') corpo = cortarPrimeiro(corpo, RE_DEPOIS);
    if (q.quando === 'hora') corpo = HORA_SOLTA.test(alinhado(corpo)) ? cortarPor(corpo, HORA_SOLTA).replace(/(^|\s)[àa]s(?=\s|$)/gi, ' ') : cortarPrimeiro(corpo, RE_AS);
    if (q.quando === 'primeiro_horario') corpo = cortarPrimeiro(corpo, RE_PRIMEIRO);
    if (q.quando === 'agora') corpo = cortarPrimeiro(corpo, FRASE_AGORA);
    if (q.quando === 'manha' || q.quando === 'tarde' || q.quando === 'dia_todo' || q.turno) corpo = cortarPor(corpo, FRASE_PERIODO);
  }

  let clienteNome = '';
  const mCliente = FRASE_CLIENTE.exec(corpo);
  if (mCliente && mCliente[1].trim()) {
    clienteNome = compactar(mCliente[1]);
    corpo = corpo.slice(0, mCliente.index) + ' ' + corpo.slice(mCliente.index + mCliente[0].length);
  }

  /* O "é" de "amanhã é tarde" fica solto depois que a data e o turno saem. */
  const tipoTexto = compactar(corpo).replace(/^[\s,;:\-]+|[\s,;:\-]+$/g, '').replace(/^[éeÉE]\s+(?=\S)/, '');
  const quem = quemEscreveu(bloco, ctx);
  const ctxEu = contextoDoEu(quem, ctx);
  const assinaturas = assinaturaLinha ? [assinaturaLinha] : bloco.preambulo.slice().reverse().map((l) => semNegrito(semMarcador(l))).filter(pareceAssinatura);
  let pessoas;
  if (mencoes.length) {
    const r = assinaturaLinha ? lerAssinatura(assinaturaLinha, ctx.usuarios, ctxEu) : null;
    pessoas = definirEquipe('', mencoes, quem, r && r.ids.length && !r.texto && !r.ambiguos.length ? r.ids : [], ctx);
  } else pessoas = definirPessoas(escolherAssinatura(assinaturas, ctxEu), quem, ctx);
  const item = montarItem({
    data, quando: q ? q.quando : null, turno: q ? q.turno : null, ate: q ? q.ate : null, sequencia,
    periodo: 'dia', horaInicio: q ? q.hora : null, horaFim: q ? q.horaFim : null,
    clienteNome, localTexto: '', veiculoTexto: carro.veiculoTexto, caronaTexto: carro.caronaTexto,
    status: 'confirmado', obs, pessoas, avisos: [AVISO_LEITURA_LIVRE], suposicoes: [], confianca: 'baixa',
    mensagemOriginal: cru, tipoTexto, tipoExato: true
  }, ctx);
  return { itens: [item], presencas: [], avisos: [], statusSolto: null };
}

/* ------------------------------------------------------------------ */
/* Leitura do texto colado: a entrada                                  */
/* ------------------------------------------------------------------ */

/**
 * A gramática tolerante (DIRECAO-2 5.2 e DIRECAO-3 5): lê uma ou várias mensagens coladas e devolve os registros
 * entendidos, os check-ins de presença e os avisos, prontos para a tela de conferência. Nada é gravado aqui.
 * Desde dezembro de 2026 entende as três variantes em uso no grupo (GRUPO-DEZ-2026, seções 2 e 3): a hora e o quando na
 * linha da Data ou no Período (lerQuando), o valor do campo na linha de baixo, o Local em várias linhas (uma parada por
 * linha), o veículo pelos apelidos da frota e "carona na 02", a Equipe pelo campo ("Felipe/Fran", "Clebi e Nena"), pelas
 * menções com @ ("@Éder @ryan", "@eu" é quem escreveu) ou por uma lista de nomes solta, "Status: a realizar" escrito, e os
 * marcadores "-", "*", "*-" e "•" misturados.
 * Quem escreveu, quem vai e quem agendou (GRUPO-DEZ-2026, seção 6, pontos 1 a 4):
 * - o remetente de cada mensagem é o do cabeçalho copiado com data e hora, ou a linha com o nome do contato em cima do
 *   título ("Fulana Green", depois "Bom dia" e a assinatura); mensagem seguida do mesmo remetente herda o nome;
 * - "eu" é o remetente quando ele casa com uma pessoa; conta compartilhada ou nome que não casa deixa o próprio nome
 *   no texto da equipe, com aviso; quem cola nunca é o "eu", só quem digita dentro do app (`ctx.escrita`);
 * - equipe sem assinatura, sem campo Equipe e sem menção fica vazia: quem cola ou digita não entra por padrão;
 * - quem agendou é o remetente: pessoa vira `criadoPor`; conta compartilhada ou desconhecido fica em `autorTexto`, com
 *   `criadoPor` nulo. Sem cabeçalho próprio, vale quem assinou dentro da mensagem e depois o remetente herdado. Só a
 *   mensagem sem remetente nenhum fica com `ctx.usuario` em `criadoPor`.
 * @param {string} texto o que foi colado
 * @param {{hoje:string, tipos?:object[], veiculos?:object[], usuarios?:object[], clientes?:object[], lugares?:object[],
 *   usuario?:{id:string, perfil:string}|null, escrita?:boolean, criarServico?:boolean|number|string, horasDoPeriodo?:Function, agoraMin?:number}} ctx
 *   hoje é obrigatório (ISO local). usuarios deve trazer `apelidos` e `contaCompartilhada`, e incluir as contas
 *   compartilhadas para a ambiguidade de "Rafa" aparecer e para o remetente "Natal Green Decor" ser reconhecido como
 *   conta. veiculos deve trazer `apelidos` (dados.veiculosAtivos() já traz). usuario é quem está com o app na mão;
 *   escrita diz que foi ele quem digitou o texto ("Escrever como no grupo"), e então ele é quem escreveu; sem ela o texto
 *   foi colado e ele é só quem colou. criarServico não é mais lido (a regra que dependia dele saiu em dezembro de 2026).
 *   horasDoPeriodo(iso, periodo, setorId) é regras.horasDoPeriodo; sem ela, as faixas padrão
 *   do seed. agoraMin (util.agoraMin()) é o relógio de quem cola: dá a hora de um "agora" de hoje e deixa a caixa Em
 *   andamento de um serviço que ainda não começou virar A realizar; sem ele o "agora" usa o relógio do aparelho e a
 *   regra da caixa vale só para data futura. lugares é dados.LUGARES, opcional, para o check-in casar também pelo rótulo.
 * @returns {{registros:{campos:object, avisos:string[], clienteSugerido:{id:string, nome:string, endereco:object|null}|null,
 *   assinatura:string, autorId:string|null, remetente:string, autorDe:'remetente'|'remetente_anterior'|'assinatura'|'quem_escreve'|'quem_cola',
 *   confianca:'alta'|'media'|'baixa', ambiguos:{pedaco:string, candidatos:string[]}[],
 *   suposicoes:string[], equipeLidaDe:'equipe'|'mencoes'|'assinatura'|'', tipoParecido:{id:string, nome:string}|null,
 *   sequencia:{texto:string}|null}[], presencas:{userId:string|null, assinatura:string, lugar:string, lugarTexto:string, hora:string|null,
 *   confianca:'alta'|'media', mensagemOriginal:string}[], avisos:string[], statusSolto:string|null}}
 *   campos é o candidato no formato de `agendamentos` (data, quando, periodo, horaInicio, horaFim, horaAproximada, tipoId,
 *   tipoLivre, setorId, clienteNome, localTexto, paradas, veiculoId, veiculoTexto, carona, responsaveis, responsavelTexto,
 *   criadoPor, autorTexto, cientes, depoisDeId, status, obs, mensagemOriginal, origem), mais confianca; data fica null
 *   quando não veio, e o aviso pede para escrever. `paradas` são os locais além do principal; `carona` é `{veiculoId}` ou
 *   null (e então `veiculoId` é null). `sequencia` vem quando a mensagem dizia "na sequência de ...": o texto fica nas
 *   observações, `depoisDeId` nasce null e a conferência escolhe o serviço (regras.inserirNaSequencia), sem hora
 *   inventada. `tipoParecido` é o tipo do cadastro que emprestou setor e duração a um tipo escrito em texto livre.
 *   `remetente` é o nome de quem mandou a mensagem, como veio ('' quando não veio); `autorDe` diz de onde saiu quem
 *   agendou; `autorId` é a pessoa identificada como autora (null quando ficou em texto ou com quem colou).
 *   confianca: 'alta' veio do modelo, 'media' de uma lista, 'baixa' de texto livre. ambiguos: pedaços da assinatura que
 *   casaram com mais de uma pessoa; nada deve ser gravado com ambiguidade aberta. avisos (do topo) são os blocos que não
 *   viraram registro; statusSolto é o status de um bloco só de caixas, para atualizar um registro existente.
 */
export function lerMensagens(texto, ctx = {}) {
  const c = Object.assign({ hoje: util.hojeISO() }, ctx || {});
  const blocos = cortarBlocos(limpar(texto), c.usuarios);
  const registros = [];
  const presencas = [];
  const avisos = [];
  let statusSolto = null;
  if (!blocos.length) return { registros, presencas, avisos: ['Cole a mensagem do grupo na caixa de texto'], statusSolto };
  /* Mensagens seguidas do mesmo remetente: o WhatsApp só mostra o nome em cima da primeira. A que veio sem nome é de
     quem mandou a anterior, e fica marcada como herdada (uma assinatura dentro dela ainda vence, em definirAutor). */
  let ultimoRemetente = '';
  blocos.forEach((bloco, i) => {
    if (bloco.cabecalho && bloco.cabecalho.remetente) ultimoRemetente = bloco.cabecalho.remetente;
    else if (bloco.remetente) ultimoRemetente = bloco.remetente.nome;
    else if (bloco.titulo && ultimoRemetente) bloco.remetente = { nome: ultimoRemetente, herdado: true };
    const r = lerBloco(bloco, c, i);
    for (const item of r.itens) registros.push(item);
    for (const p of r.presencas) presencas.push(p);
    for (const a of r.avisos) avisos.push(a);
    if (r.statusSolto) statusSolto = r.statusSolto;
  });
  return { registros, presencas, avisos, statusSolto };
}
