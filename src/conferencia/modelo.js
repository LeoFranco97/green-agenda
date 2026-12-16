/* Green, parte Conferência: src/conferencia/modelo.js
   O modelo puro da Conferência (decisão do dono em 16/12/2026): a conferência de orçamento condicional acontece num
   grupo de WhatsApp (a loja cria um grupo por conferência e posta as fotos por cômodo), o Claude lê o grupo, faz a
   listagem por setor com as cores e grava o resultado no arquivo conferencias.json; o site é o checklist da loja.

   Este módulo tem tudo o que não depende de tela: as etapas, a leitura tolerante do arquivo (normalizarArquivo), o
   validador que o script scripts/conferencia-validar.mjs usa (validar), a camada local da loja (marcar etapa,
   responder dúvida, avisar conferência nova), a mescla do arquivo com essa camada (mesclar), as pendências que a
   loja copia para o Claude (pendencias e textoPendencias) e a limpeza do que o arquivo já absorveu (podar).

   Sem DOM, sem armazenamento, sem relógio escondido (o instante entra por parâmetro). Roda no navegador e no Node.
   O contrato do arquivo está em docs/partes/CONFERENCIA.md, seção 4. */

import { centavos, fmtReais, somar } from './valores.js';

export const VERSAO_ARQUIVO = 1;
export const VERSAO_LOCAL = 1;

/**
 * As etapas, nesta ordem. `quemMarca` diz quem costuma marcar: a listagem é do Claude (o site não deixa a loja
 * marcar), o resto é da loja. `curto` é o texto da etapa atual em destaque ("Aguardando listagem").
 */
export const ETAPAS = [
  { id: 'fotos', rotulo: 'Fotos no grupo', curto: 'Aguardando fotos', quemMarca: 'loja', ajuda: 'O grupo do WhatsApp foi criado e as fotos de cada cômodo estão lá.' },
  { id: 'listagem', rotulo: 'Listagem feita', curto: 'Aguardando listagem', quemMarca: 'claude', ajuda: 'O assistente leu o grupo e entregou a conferência por setor, com as cores.' },
  { id: 'revisada', rotulo: 'Conferida pela loja', curto: 'Conferir a listagem', quemMarca: 'loja', ajuda: 'Alguém da loja leu a listagem e respondeu as dúvidas.' },
  { id: 'enviada', rotulo: 'Enviada ao cliente', curto: 'Enviar ao cliente', quemMarca: 'loja', ajuda: 'O resultado foi mandado ao cliente.' },
  { id: 'cobranca', rotulo: 'Cobrança feita', curto: 'Fazer a cobrança', quemMarca: 'loja', ajuda: 'O que ficou no cliente foi cobrado.' },
  { id: 'recolhimento', rotulo: 'Peças recolhidas', curto: 'Recolher as peças', quemMarca: 'loja', ajuda: 'As peças que voltam para a loja foram buscadas.' },
  { id: 'encerrada', rotulo: 'Encerrada', curto: 'Encerrar', quemMarca: 'loja', ajuda: 'Nada mais a fazer nesta conferência.' }
];
export const IDS_ETAPAS = ETAPAS.map((e) => e.id);

/** As cores da listagem, na ordem do PDF "conferência por setor". */
export const CORES = [
  { id: 'branco', rotulo: 'Confere', longo: 'No cliente e confere' },
  { id: 'amarelo', rotulo: 'Divergência', longo: 'Divergência anotada' },
  { id: 'vermelho', rotulo: 'Não está', longo: 'No orçamento e não está no cliente' },
  { id: 'azul', rotulo: 'Fora do orçamento', longo: 'No cliente e fora do orçamento' }
];

export const FILTROS = [
  { id: 'andamento', rotulo: 'Em andamento' },
  { id: 'encerradas', rotulo: 'Encerradas' },
  { id: 'todas', rotulo: 'Todas' }
];

const CAMPOS_CONTAGEM = ['itens', 'branco', 'amarelo', 'vermelho', 'azul', 'azulSemPreco'];
const CAMPOS_VALOR = ['valorOrcamento', 'valorConfere', 'valorVermelho', 'valorAzul'];
const CAMPOS_VALOR_ACAO = ['valorCobrar', 'valorRecolher'];

/* ================================================================== */
/* Texto e datas                                                       */
/* ================================================================== */

/** Minúsculas sem acento, para busca e comparação. @param {string} texto @returns {string} */
export function normalizarTexto(texto) {
  return String(texto == null ? '' : texto).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Só os dígitos do número do orçamento, sem os zeros da frente ('0000002054' vira '2054'). @param {string} texto @returns {string} */
export function numeroOrcamento(texto) {
  return String(texto == null ? '' : texto).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

const RE_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_DATA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/** A data 'AAAA-MM-DD' existe no calendário. @param {string} texto @returns {boolean} */
export function dataValida(texto) {
  const m = RE_DATA.exec(String(texto || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Data e hora ISO com fuso ('2026-12-11T10:00:00-03:00'). @param {string} texto @returns {boolean} */
export function dataHoraValida(texto) {
  const t = String(texto || '');
  return RE_DATA_HORA.test(t) && dataValida(t.slice(0, 10)) && Number.isFinite(Date.parse(t));
}

/** Milissegundos de um instante ISO, ou -Infinity quando vazio ou inválido (perde de qualquer marcação). @param {string} iso @returns {number} */
export function instante(iso) {
  const n = Date.parse(String(iso || ''));
  return Number.isFinite(n) ? n : -Infinity;
}

/**
 * O instante em ISO com o fuso local ('2026-12-16T15:20:00-03:00'), que é o formato do arquivo.
 * @param {Date|number} [quando] @returns {string}
 */
export function isoLocal(quando) {
  const d = quando instanceof Date ? quando : new Date(quando == null ? Date.now() : quando);
  const p = (n) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const sinal = off >= 0 ? '+' : '-';
  const a = Math.abs(off);
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) +
    sinal + p(Math.floor(a / 60)) + ':' + p(a % 60);
}

/** '14/12/2026'. @param {string} iso data ou data e hora @returns {string} */
export function fmtData(iso) {
  const t = String(iso || '');
  if (!dataValida(t.slice(0, 10))) return '';
  return t.slice(8, 10) + '/' + t.slice(5, 7) + '/' + t.slice(0, 4);
}

/** '14/12' (sem o ano). @param {string} iso @returns {string} */
export function fmtDataCurta(iso) {
  const t = String(iso || '');
  if (!dataValida(t.slice(0, 10))) return '';
  return t.slice(8, 10) + '/' + t.slice(5, 7);
}

/** '14/12 às 18:46', no fuso de quem vê. @param {string} iso @returns {string} */
export function fmtDataHora(iso) {
  const n = instante(iso);
  if (n === -Infinity) return fmtDataCurta(iso);
  const d = new Date(n);
  const p = (x) => String(x).padStart(2, '0');
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + ' às ' + p(d.getHours()) + ':' + p(d.getMinutes());
}

function texto(v) { return v == null ? '' : String(v).trim(); }
function plural(n, um, varios) { return n + ' ' + (n === 1 ? um : varios); }

/* ================================================================== */
/* Leitura tolerante do arquivo                                        */
/* ================================================================== */

function numeroOuZero(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function valorOuNulo(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? centavos(n) / 100 : null;
}

/**
 * O resumo por cor, com todos os campos. null quando o arquivo não traz resumo (a listagem ainda não saiu).
 * @param {object|null} bruto @returns {object|null}
 */
export function normalizarResumo(bruto) {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return null;
  const r = {};
  CAMPOS_CONTAGEM.forEach((c) => { r[c] = Math.round(numeroOuZero(bruto[c])); });
  CAMPOS_VALOR.forEach((c) => { r[c] = centavos(numeroOuZero(bruto[c])) / 100; });
  CAMPOS_VALOR_ACAO.forEach((c) => { r[c] = valorOuNulo(bruto[c]); });
  return r;
}

/** Etapas sempre as 7, na ordem, com o que o arquivo trouxe por cima. @param {Array} bruto @returns {Array} */
export function normalizarEtapas(bruto) {
  const porId = {};
  (Array.isArray(bruto) ? bruto : []).forEach((e) => {
    if (e && typeof e === 'object' && IDS_ETAPAS.includes(e.id) && !porId[e.id]) porId[e.id] = e;
  });
  return ETAPAS.map((def) => {
    const e = porId[def.id] || {};
    return {
      id: def.id,
      rotulo: def.rotulo,
      quemMarca: def.quemMarca,
      feito: e.feito === true,
      quando: texto(e.quando),
      quem: texto(e.quem),
      nota: texto(e.nota),
      origem: 'arquivo'
    };
  });
}

/** Dúvidas com id garantido ('d1', 'd2'... quando o arquivo não trouxer). @param {Array} bruto @returns {Array} */
export function normalizarDuvidas(bruto) {
  const vistos = new Set();
  return (Array.isArray(bruto) ? bruto : []).filter((d) => d && typeof d === 'object' && texto(d.texto)).map((d, i) => {
    let id = texto(d.id) || 'd' + (i + 1);
    while (vistos.has(id)) id += '-' + (i + 1);
    vistos.add(id);
    return { id, texto: texto(d.texto), resposta: texto(d.resposta), respondidaPor: texto(d.respondidaPor), quando: texto(d.quando), origem: 'arquivo' };
  });
}

/** Caminho de arquivo seguro: relativo a dados-locais/, sem subir pasta. @param {string} caminho @returns {boolean} */
export function caminhoSeguro(caminho) {
  const c = String(caminho || '');
  if (!c || c.startsWith('/') || c.startsWith('\\') || /^[a-z]+:/i.test(c)) return false;
  return !c.split(/[\\/]/).some((parte) => parte === '..');
}

/**
 * Uma conferência do arquivo, completa e com tipos certos. Não lança: campo ruim vira vazio (o validador é quem
 * aponta o erro).
 * @param {object} bruto @param {number} [indice] @returns {object|null}
 */
export function normalizarConferencia(bruto, indice = 0) {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return null;
  const id = texto(bruto.id) || 'conferencia-' + (indice + 1);
  return {
    id,
    cliente: texto(bruto.cliente) || 'Cliente sem nome',
    orcamento: texto(bruto.orcamento),
    vendedor: texto(bruto.vendedor),
    grupo: texto(bruto.grupo),
    abertaEm: dataValida(texto(bruto.abertaEm)) ? texto(bruto.abertaEm) : '',
    avisoId: texto(bruto.avisoId),
    etapas: normalizarEtapas(bruto.etapas),
    resumo: normalizarResumo(bruto.resumo),
    arquivos: (Array.isArray(bruto.arquivos) ? bruto.arquivos : [])
      .filter((a) => a && typeof a === 'object' && caminhoSeguro(a.caminho))
      .map((a) => ({ rotulo: texto(a.rotulo) || texto(a.caminho).split('/').pop(), caminho: texto(a.caminho) })),
    duvidas: normalizarDuvidas(bruto.duvidas),
    observacoes: texto(bruto.observacoes),
    origem: 'arquivo'
  };
}

/**
 * O arquivo inteiro, tolerante: aceita a lista solta no lugar do objeto e ignora conferência repetida (fica a primeira).
 * @param {object|Array} bruto @returns {{versao:number, atualizadoEm:string, conferencias:Array}}
 */
export function normalizarArquivo(bruto) {
  const obj = Array.isArray(bruto) ? { conferencias: bruto } : (bruto && typeof bruto === 'object' ? bruto : {});
  const vistos = new Set();
  const conferencias = [];
  (Array.isArray(obj.conferencias) ? obj.conferencias : []).forEach((c, i) => {
    const n = normalizarConferencia(c, i);
    if (!n || vistos.has(n.id)) return;
    vistos.add(n.id);
    conferencias.push(n);
  });
  return { versao: Number(obj.versao) || VERSAO_ARQUIVO, atualizadoEm: texto(obj.atualizadoEm), conferencias };
}

/* ================================================================== */
/* Validador (o script scripts/conferencia-validar.mjs usa este)       */
/* ================================================================== */

const CAMPOS_CONFERENCIA = ['id', 'cliente', 'orcamento', 'vendedor', 'grupo', 'abertaEm', 'avisoId', 'etapas', 'resumo', 'arquivos', 'duvidas', 'observacoes'];

function tipoDe(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'lista';
  return typeof v === 'object' ? 'objeto' : typeof v;
}

function casasDecimais(n) {
  const s = String(n);
  const i = s.indexOf('.');
  return i < 0 || /e/i.test(s) ? 0 : s.length - i - 1;
}

/**
 * Confere o arquivo conferencias.json contra o contrato e diz, em português, o que está errado.
 * `erros` impedem o site de mostrar direito; `avisos` são coisas estranhas que podem estar certas.
 * @param {*} bruto o JSON já lido
 * @returns {{erros:string[], avisos:string[], resumo:string}}
 */
export function validar(bruto) {
  const erros = [];
  const avisos = [];
  const erro = (onde, msg) => erros.push(onde + ': ' + msg);
  const aviso = (onde, msg) => avisos.push(onde + ': ' + msg);

  if (!bruto || tipoDe(bruto) !== 'objeto') {
    erro('arquivo', 'tem que ser um objeto { "atualizadoEm": ..., "conferencias": [ ... ] }, veio ' + tipoDe(bruto) + '.');
    return { erros, avisos, resumo: 'arquivo inválido' };
  }
  Object.keys(bruto).forEach((k) => {
    if (!['versao', 'atualizadoEm', 'conferencias'].includes(k)) aviso('arquivo', 'campo "' + k + '" não faz parte do contrato e será ignorado.');
  });
  if (bruto.versao != null && bruto.versao !== VERSAO_ARQUIVO) erro('versao', 'este site lê a versão ' + VERSAO_ARQUIVO + ', o arquivo diz ' + JSON.stringify(bruto.versao) + '.');
  if (!dataHoraValida(bruto.atualizadoEm)) erro('atualizadoEm', 'falta ou está fora do formato. Use data e hora com fuso, por exemplo "2026-12-16T15:20:00-03:00".');
  if (!Array.isArray(bruto.conferencias)) {
    erro('conferencias', 'tem que ser uma lista (mesmo vazia: []).');
    return { erros, avisos, resumo: 'sem lista de conferências' };
  }

  const ids = new Map();
  const orcamentos = new Map();
  bruto.conferencias.forEach((c, i) => {
    const onde = 'conferencias[' + i + ']' + (c && c.id ? ' (' + c.id + ')' : '');
    if (tipoDe(c) !== 'objeto') { erro(onde, 'cada conferência é um objeto, veio ' + tipoDe(c) + '.'); return; }
    Object.keys(c).forEach((k) => { if (!CAMPOS_CONFERENCIA.includes(k)) aviso(onde, 'campo "' + k + '" não faz parte do contrato e será ignorado.'); });

    if (typeof c.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(c.id)) erro(onde + '.id', 'obrigatório, só letras minúsculas, números e hífen (ex.: "orc-2054").');
    else if (ids.has(c.id)) erro(onde + '.id', 'repetido: a conferência ' + ids.get(c.id) + ' já usa "' + c.id + '".');
    else ids.set(c.id, 'conferencias[' + i + ']');

    if (typeof c.cliente !== 'string' || !c.cliente.trim()) erro(onde + '.cliente', 'obrigatório (o nome que a loja reconhece).');
    if (c.orcamento != null && typeof c.orcamento !== 'string') erro(onde + '.orcamento', 'tem que ser texto, entre aspas ("2054"), para não perder zero.');
    else if (!texto(c.orcamento)) aviso(onde + '.orcamento', 'vazio. Sem o número a loja não acha o orçamento, e o aviso do site não casa com esta conferência.');
    else {
      const num = numeroOrcamento(c.orcamento);
      if (orcamentos.has(num)) aviso(onde + '.orcamento', 'o orçamento ' + num + ' também está em ' + orcamentos.get(num) + '. Se é a mesma conferência, junte as duas.');
      else orcamentos.set(num, 'conferencias[' + i + ']');
    }
    ['vendedor', 'grupo', 'observacoes', 'avisoId'].forEach((k) => {
      if (c[k] != null && typeof c[k] !== 'string') erro(onde + '.' + k, 'tem que ser texto.');
    });
    if (!texto(c.grupo)) aviso(onde + '.grupo', 'vazio. Escreva o nome do grupo do WhatsApp para a loja saber onde está a conversa.');
    if (!dataValida(c.abertaEm)) erro(onde + '.abertaEm', 'obrigatória, no formato "AAAA-MM-DD" (ex.: "2026-12-10").');

    /* Etapas */
    if (c.etapas != null && !Array.isArray(c.etapas)) erro(onde + '.etapas', 'tem que ser uma lista.');
    const vistasEtapas = new Set();
    (Array.isArray(c.etapas) ? c.etapas : []).forEach((e, j) => {
      const oe = onde + '.etapas[' + j + ']' + (e && e.id ? ' (' + e.id + ')' : '');
      if (tipoDe(e) !== 'objeto') { erro(oe, 'cada etapa é um objeto.'); return; }
      if (!IDS_ETAPAS.includes(e.id)) { erro(oe + '.id', 'etapa desconhecida. As etapas são: ' + IDS_ETAPAS.join(', ') + '.'); return; }
      if (vistasEtapas.has(e.id)) erro(oe + '.id', 'etapa repetida; fica valendo a primeira.');
      vistasEtapas.add(e.id);
      if (typeof e.feito !== 'boolean') erro(oe + '.feito', 'tem que ser true ou false, sem aspas.');
      if (e.quando != null && e.quando !== '' && !dataHoraValida(e.quando)) erro(oe + '.quando', 'fora do formato. Use "2026-12-11T10:00:00-03:00", ou "" quando não se sabe.');
      if (e.feito === true && !texto(e.quando)) aviso(oe + '.quando', 'etapa feita sem data e hora. Qualquer marcação da loja no site vai valer por cima dela.');
      ['quem', 'nota'].forEach((k) => { if (e[k] != null && typeof e[k] !== 'string') erro(oe + '.' + k, 'tem que ser texto.'); });
    });
    const feitas = new Set((Array.isArray(c.etapas) ? c.etapas : []).filter((e) => e && e.feito === true).map((e) => e.id));
    if (feitas.has('encerrada')) {
      const faltam = ETAPAS.filter((d) => d.id !== 'encerrada' && !feitas.has(d.id)).map((d) => d.rotulo);
      if (faltam.length) aviso(onde + '.etapas', 'encerrada com etapa por fazer (' + faltam.join(', ') + '). Pode estar certo, mas confira.');
    }

    /* Resumo */
    if (c.resumo != null) {
      if (tipoDe(c.resumo) !== 'objeto') erro(onde + '.resumo', 'tem que ser um objeto, ou null antes da listagem.');
      else {
        const r = c.resumo;
        Object.keys(r).forEach((k) => {
          if (!CAMPOS_CONTAGEM.includes(k) && !CAMPOS_VALOR.includes(k) && !CAMPOS_VALOR_ACAO.includes(k)) aviso(onde + '.resumo', 'campo "' + k + '" não faz parte do contrato e será ignorado.');
        });
        CAMPOS_CONTAGEM.forEach((k) => {
          if (r[k] == null) return;
          if (typeof r[k] !== 'number' || !Number.isInteger(r[k]) || r[k] < 0) erro(onde + '.resumo.' + k, 'tem que ser número inteiro de peças, 0 ou mais, sem aspas.');
        });
        CAMPOS_VALOR.concat(CAMPOS_VALOR_ACAO).forEach((k) => {
          if (r[k] == null) {
            if (CAMPOS_VALOR.includes(k) && r[k] === null) erro(onde + '.resumo.' + k, 'não aceita null; use 0.');
            return;
          }
          if (typeof r[k] !== 'number' || !Number.isFinite(r[k]) || r[k] < 0) erro(onde + '.resumo.' + k, 'tem que ser valor em reais, com ponto decimal e sem aspas (ex.: 84676.58).');
          else if (casasDecimais(r[k]) > 2) erro(onde + '.resumo.' + k, 'mais de 2 casas decimais (' + r[k] + ').');
        });
        const n = (k) => (typeof r[k] === 'number' ? r[k] : 0);
        if (n('itens') > 0 && n('branco') + n('amarelo') + n('vermelho') !== n('itens')) {
          aviso(onde + '.resumo', 'branco + amarelo + vermelho (' + (n('branco') + n('amarelo') + n('vermelho')) + ') não fecha com itens (' + n('itens') + '). O orçamento inteiro tem que cair em uma dessas três cores.');
        }
        if (n('azulSemPreco') > n('azul')) erro(onde + '.resumo.azulSemPreco', 'maior que o azul (' + n('azulSemPreco') + ' de ' + n('azul') + ').');
        if (n('valorOrcamento') > 0 && n('valorConfere') + n('valorVermelho') > 0 &&
          centavos(somar(n('valorConfere'), n('valorVermelho'))) !== centavos(n('valorOrcamento'))) {
          aviso(onde + '.resumo', 'valorConfere + valorVermelho (' + fmtReais(somar(n('valorConfere'), n('valorVermelho'))) + ') não fecha com valorOrcamento (' + fmtReais(n('valorOrcamento')) + ').');
        }
      }
    } else if (feitas.has('listagem')) {
      aviso(onde + '.resumo', 'a listagem está feita e não há resumo. O site vai mostrar "sem resumo".');
    }

    /* Arquivos */
    if (c.arquivos != null && !Array.isArray(c.arquivos)) erro(onde + '.arquivos', 'tem que ser uma lista.');
    (Array.isArray(c.arquivos) ? c.arquivos : []).forEach((a, j) => {
      const oa = onde + '.arquivos[' + j + ']';
      if (tipoDe(a) !== 'objeto') { erro(oa, 'cada arquivo é { "rotulo": ..., "caminho": ... }.'); return; }
      if (!texto(a.rotulo)) aviso(oa + '.rotulo', 'vazio; o site mostra o nome do arquivo.');
      if (!caminhoSeguro(a.caminho)) erro(oa + '.caminho', 'tem que ser relativo à pasta dados-locais (ex.: "conferencias/orc-2054/conferencia-por-setor.pdf"), sem "/" no começo, sem ".." e sem endereço da internet.');
    });

    /* Dúvidas */
    if (c.duvidas != null && !Array.isArray(c.duvidas)) erro(onde + '.duvidas', 'tem que ser uma lista.');
    const idsDuvida = new Set();
    (Array.isArray(c.duvidas) ? c.duvidas : []).forEach((d, j) => {
      const od = onde + '.duvidas[' + j + ']';
      if (tipoDe(d) !== 'objeto') { erro(od, 'cada dúvida é um objeto.'); return; }
      if (!texto(d.texto)) erro(od + '.texto', 'obrigatório (a pergunta para a loja).');
      if (!texto(d.id)) aviso(od + '.id', 'sem id; o site usa "d' + (j + 1) + '". Dê um id fixo para a resposta da loja não trocar de pergunta se a ordem mudar.');
      else if (idsDuvida.has(d.id)) erro(od + '.id', 'repetido nesta conferência.');
      else idsDuvida.add(d.id);
      if (texto(d.resposta) && !texto(d.quando)) aviso(od + '.quando', 'resposta sem data e hora; uma resposta dada no site vai valer por cima.');
      if (d.quando != null && d.quando !== '' && !dataHoraValida(d.quando)) erro(od + '.quando', 'fora do formato. Use "2026-12-16T15:20:00-03:00", ou "".');
    });
  });

  const n = bruto.conferencias.length;
  const resumo = plural(n, 'conferência', 'conferências') + ', ' + plural(erros.length, 'erro', 'erros') + ', ' + plural(avisos.length, 'aviso', 'avisos');
  return { erros, avisos, resumo };
}

/* ================================================================== */
/* Leituras de uma conferência                                         */
/* ================================================================== */

/** A etapa pelo id. @param {object} conf @param {string} id @returns {object|null} */
export function etapa(conf, id) {
  return (conf && conf.etapas || []).find((e) => e.id === id) || null;
}

/** A primeira etapa por fazer, na ordem; null quando está tudo feito. @param {object} conf @returns {object|null} */
export function etapaAtual(conf) {
  const e = (conf && conf.etapas || []).find((x) => !x.feito);
  return e || null;
}

/** 'aguardando' (sem listagem), 'andamento' ou 'encerrada'. @param {object} conf @returns {string} */
export function situacao(conf) {
  const enc = etapa(conf, 'encerrada');
  if (enc && enc.feito) return 'encerrada';
  const lst = etapa(conf, 'listagem');
  return lst && lst.feito ? 'andamento' : 'aguardando';
}

/** O texto em destaque no cartão: "Aguardando listagem", "Enviar ao cliente", "Encerrada". @param {object} conf @returns {string} */
export function textoEtapaAtual(conf) {
  if (situacao(conf) === 'encerrada') return 'Encerrada';
  const lst = etapa(conf, 'listagem');
  if (lst && !lst.feito) {
    const fotos = etapa(conf, 'fotos');
    return fotos && !fotos.feito ? 'Aguardando fotos' : 'Aguardando listagem';
  }
  const atual = etapaAtual(conf);
  if (!atual) return 'Encerrada';
  const def = ETAPAS.find((d) => d.id === atual.id);
  return def ? def.curto : atual.rotulo;
}

/** {feitas, total}. @param {object} conf @returns {{feitas:number, total:number}} */
export function progresso(conf) {
  const etapas = conf && conf.etapas || [];
  return { feitas: etapas.filter((e) => e.feito).length, total: ETAPAS.length };
}

/** As dúvidas ainda sem resposta (nem no arquivo nem no site). @param {object} conf @returns {Array} */
export function duvidasAbertas(conf) {
  return (conf && conf.duvidas || []).filter((d) => !texto(d.resposta));
}

/**
 * Filtra e ordena para a lista: em andamento primeiro (avisos novos antes), depois por data de abertura, mais nova
 * primeiro. A busca olha cliente, orçamento, vendedor e grupo, sem acento.
 * @param {Array} lista conferências mescladas @param {string} filtro 'andamento'|'encerradas'|'todas' @param {string} [busca]
 * @returns {Array}
 */
export function filtrar(lista, filtro, busca) {
  const termo = normalizarTexto(busca);
  const digitos = numeroOrcamento(busca);
  const saida = (lista || []).filter((c) => {
    const s = situacao(c);
    if (filtro === 'andamento' && s === 'encerrada') return false;
    if (filtro === 'encerradas' && s !== 'encerrada') return false;
    if (!termo) return true;
    if (normalizarTexto(c.cliente + ' ' + c.vendedor + ' ' + c.grupo).includes(termo)) return true;
    return !!digitos && numeroOrcamento(c.orcamento).includes(digitos);
  });
  const peso = (c) => (situacao(c) === 'encerrada' ? 2 : c.origem === 'aviso' ? 0 : 1);
  return saida.slice().sort((a, b) => peso(a) - peso(b) || String(b.abertaEm).localeCompare(String(a.abertaEm)) || a.cliente.localeCompare(b.cliente));
}

/** Quantas há em cada filtro. @param {Array} lista @returns {{andamento:number, encerradas:number, todas:number}} */
export function contarFiltros(lista) {
  const l = lista || [];
  const enc = l.filter((c) => situacao(c) === 'encerrada').length;
  return { andamento: l.length - enc, encerradas: enc, todas: l.length };
}

/* ================================================================== */
/* Camada local da loja (o que se faz no site antes do Claude passar)  */
/* ================================================================== */

/**
 * O estado local:
 *   marcacoes: { [confId]: { [etapaId]: { feito, quando, quem } } }
 *   respostas: { [confId]: { [duvidaId]: { resposta, quando, quem } } }
 *   avisos:    [ { id, cliente, orcamento, vendedor, grupo, observacoes, fotosNoGrupo, quando, quem } ]
 * @returns {object}
 */
export function estadoLocalVazio() {
  return { versao: VERSAO_LOCAL, marcacoes: {}, respostas: {}, avisos: [] };
}

function copiarJson(obj) { return JSON.parse(JSON.stringify(obj)); }

/** Lê o estado gravado, tolerante a lixo. @param {*} bruto @returns {object} */
export function normalizarEstadoLocal(bruto) {
  const e = estadoLocalVazio();
  if (!bruto || typeof bruto !== 'object') return e;
  const ehObjeto = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if (ehObjeto(bruto.marcacoes)) {
    Object.keys(bruto.marcacoes).forEach((cid) => {
      const m = bruto.marcacoes[cid];
      if (!ehObjeto(m)) return;
      Object.keys(m).forEach((eid) => {
        const x = m[eid];
        if (!IDS_ETAPAS.includes(eid) || !ehObjeto(x) || !dataHoraValida(x.quando)) return;
        (e.marcacoes[cid] = e.marcacoes[cid] || {})[eid] = { feito: x.feito === true, quando: x.quando, quem: texto(x.quem) };
      });
    });
  }
  if (ehObjeto(bruto.respostas)) {
    Object.keys(bruto.respostas).forEach((cid) => {
      const m = bruto.respostas[cid];
      if (!ehObjeto(m)) return;
      Object.keys(m).forEach((did) => {
        const x = m[did];
        if (!ehObjeto(x) || !dataHoraValida(x.quando)) return;
        (e.respostas[cid] = e.respostas[cid] || {})[did] = { resposta: texto(x.resposta), quando: x.quando, quem: texto(x.quem) };
      });
    });
  }
  if (Array.isArray(bruto.avisos)) {
    e.avisos = bruto.avisos.filter((a) => ehObjeto(a) && texto(a.id) && texto(a.cliente) && dataHoraValida(a.quando)).map((a) => ({
      id: texto(a.id), cliente: texto(a.cliente), orcamento: texto(a.orcamento), vendedor: texto(a.vendedor),
      grupo: texto(a.grupo), observacoes: texto(a.observacoes), fotosNoGrupo: a.fotosNoGrupo !== false, quando: a.quando, quem: texto(a.quem)
    }));
  }
  return e;
}

/**
 * Marca ou desmarca uma etapa. Devolve um estado novo (o anterior fica intacto, para desfazer).
 * @param {object} estado @param {string} confId @param {string} etapaId @param {boolean} feito @param {string} quem @param {string} agoraIso
 * @returns {object}
 */
export function marcarEtapa(estado, confId, etapaId, feito, quem, agoraIso) {
  if (!IDS_ETAPAS.includes(etapaId)) throw new Error('Etapa desconhecida.');
  if (!dataHoraValida(agoraIso)) throw new Error('Instante inválido.');
  const novo = copiarJson(normalizarEstadoLocal(estado));
  (novo.marcacoes[confId] = novo.marcacoes[confId] || {})[etapaId] = { feito: !!feito, quando: agoraIso, quem: texto(quem) };
  return novo;
}

/**
 * Responde (ou corrige a resposta de) uma dúvida da listagem. Resposta vazia apaga a resposta local.
 * @param {object} estado @param {string} confId @param {string} duvidaId @param {string} resposta @param {string} quem @param {string} agoraIso
 * @returns {object}
 */
export function responderDuvida(estado, confId, duvidaId, resposta, quem, agoraIso) {
  if (!dataHoraValida(agoraIso)) throw new Error('Instante inválido.');
  const novo = copiarJson(normalizarEstadoLocal(estado));
  const r = texto(resposta);
  if (!r) {
    if (novo.respostas[confId]) delete novo.respostas[confId][duvidaId];
    return novo;
  }
  (novo.respostas[confId] = novo.respostas[confId] || {})[duvidaId] = { resposta: r, quando: agoraIso, quem: texto(quem) };
  return novo;
}

/**
 * Confere o formulário "Avisar nova conferência". Devolve os erros por campo (vazio quando está tudo certo).
 * @param {object} campos @param {Array} [existentes] conferências já na tela, para apontar orçamento repetido
 * @returns {object} { campo: mensagem }
 */
export function errosDoAviso(campos, existentes) {
  const c = campos || {};
  const erros = {};
  if (!texto(c.cliente)) erros.cliente = 'Escreva o nome do cliente.';
  if (!texto(c.grupo)) erros.grupo = 'Escreva o nome do grupo do WhatsApp, do jeito que aparece no celular.';
  const num = numeroOrcamento(c.orcamento);
  if (texto(c.orcamento) && !num) erros.orcamento = 'Só o número do orçamento (ex.: 2054).';
  else if (num && (existentes || []).some((x) => numeroOrcamento(x.orcamento) === num)) erros.orcamento = 'Já existe uma conferência do orçamento ' + num + '.';
  return erros;
}

/**
 * Registra o aviso de conferência nova ("Aguardando listagem"). Lança Error com o primeiro erro do formulário.
 * @param {object} estado @param {object} campos {cliente, orcamento, vendedor, grupo, observacoes, fotosNoGrupo}
 * @param {string} quem @param {string} agoraIso @param {Array} [existentes]
 * @returns {{estado:object, aviso:object}}
 */
export function avisarConferencia(estado, campos, quem, agoraIso, existentes) {
  const erros = errosDoAviso(campos, existentes);
  const primeiro = Object.keys(erros)[0];
  if (primeiro) throw new Error(erros[primeiro]);
  if (!dataHoraValida(agoraIso)) throw new Error('Instante inválido.');
  const novo = copiarJson(normalizarEstadoLocal(estado));
  const c = campos || {};
  const base = 'aviso-' + agoraIso.slice(0, 19).replace(/\D/g, '');
  let id = base;
  let n = 2;
  while (novo.avisos.some((a) => a.id === id)) id = base + '-' + n++;
  const aviso = {
    id, cliente: texto(c.cliente), orcamento: numeroOrcamento(c.orcamento), vendedor: texto(c.vendedor), grupo: texto(c.grupo),
    observacoes: texto(c.observacoes), fotosNoGrupo: c.fotosNoGrupo !== false, quando: agoraIso, quem: texto(quem)
  };
  novo.avisos.push(aviso);
  return { estado: novo, aviso };
}

/** Tira um aviso (e o que foi marcado nele). @param {object} estado @param {string} avisoId @returns {object} */
export function removerAviso(estado, avisoId) {
  const novo = copiarJson(normalizarEstadoLocal(estado));
  novo.avisos = novo.avisos.filter((a) => a.id !== avisoId);
  delete novo.marcacoes[avisoId];
  delete novo.respostas[avisoId];
  return novo;
}

/* ================================================================== */
/* Mescla do arquivo com a camada local                                */
/* ================================================================== */

/**
 * A conferência do arquivo que absorveu o aviso: a que cita o avisoId, senão a do mesmo número de orçamento, senão
 * (aviso sem número) a do mesmo nome de grupo.
 * @param {object} aviso @param {Array} conferencias do arquivo @returns {object|null}
 */
export function conferenciaDoAviso(aviso, conferencias) {
  const lista = conferencias || [];
  const porId = lista.find((c) => c.avisoId && c.avisoId === aviso.id);
  if (porId) return porId;
  const num = numeroOrcamento(aviso.orcamento);
  if (num) return lista.find((c) => numeroOrcamento(c.orcamento) === num) || null;
  const grupo = normalizarTexto(aviso.grupo);
  return grupo ? lista.find((c) => normalizarTexto(c.grupo) === grupo) || null : null;
}

/** Um aviso como conferência "Aguardando listagem", para a tela. @param {object} aviso @returns {object} */
export function conferenciaDeAviso(aviso) {
  const etapas = normalizarEtapas(aviso.fotosNoGrupo ? [{ id: 'fotos', feito: true, quando: aviso.quando, quem: aviso.quem }] : []);
  etapas.forEach((e) => { e.origem = 'aviso'; });
  return {
    id: aviso.id, cliente: aviso.cliente, orcamento: aviso.orcamento, vendedor: aviso.vendedor, grupo: aviso.grupo,
    abertaEm: aviso.quando.slice(0, 10), avisoId: aviso.id, etapas, resumo: null, arquivos: [], duvidas: [],
    observacoes: aviso.observacoes, origem: 'aviso', avisadaPor: aviso.quem, avisadaEm: aviso.quando
  };
}

/* A marcação local vence a do arquivo só quando é mais nova E diz outra coisa. Igual ao arquivo, ou mais velha,
   ela já foi absorvida (o Claude registrou) ou ficou para trás (o Claude registrou algo depois). */
function marcacaoVence(doArquivo, local) {
  if (!local) return false;
  return instante(local.quando) > instante(doArquivo.quando) && local.feito !== doArquivo.feito;
}

function respostaVence(doArquivo, local) {
  if (!local || !local.resposta) return false;
  if (local.resposta === texto(doArquivo.resposta)) return false;
  return !texto(doArquivo.resposta) || instante(local.quando) > instante(doArquivo.quando);
}

/** As marcações locais que valem para a conferência: as do próprio id por cima das do aviso que ela absorveu. */
function marcacoesDe(estado, conf, aviso) {
  return Object.assign({}, aviso ? estado.marcacoes[aviso.id] : null, estado.marcacoes[conf.id]);
}

/**
 * Junta o arquivo (a listagem do Claude) com o que a loja fez no site.
 * Regras (docs/partes/CONFERENCIA.md, seção 6):
 *   1. o arquivo traz a conferência e a listagem; o site nunca muda resumo, arquivos nem o texto das dúvidas;
 *   2. por etapa, vence a marcação mais recente (quando); marcação local igual ao arquivo não conta;
 *   3. resposta de dúvida: vale a do site enquanto o arquivo não trouxer resposta mais nova;
 *   4. aviso de conferência nova aparece como "Aguardando listagem" até o arquivo trazer a mesma conferência
 *      (pelo avisoId, pelo número do orçamento ou pelo nome do grupo); aí o que foi marcado no aviso passa para ela.
 * Cada etapa e dúvida sai com `pendente: true` quando o valor mostrado veio do site e o arquivo ainda não tem.
 * @param {{conferencias:Array}} arquivo normalizado @param {object} estado local
 * @returns {Array} conferências para a tela
 */
export function mesclar(arquivo, estado) {
  const est = normalizarEstadoLocal(estado);
  const doArquivo = (arquivo && arquivo.conferencias) || [];
  const absorvidos = new Map();
  const soltos = [];
  est.avisos.forEach((a) => {
    const c = conferenciaDoAviso(a, doArquivo);
    if (c) absorvidos.set(c.id, a); else soltos.push(a);
  });

  const montar = (base, aviso) => {
    const conf = copiarJson(base);
    const marcas = marcacoesDe(est, conf, aviso);
    conf.etapas = conf.etapas.map((e) => {
      const local = marcas[e.id];
      if (conf.origem === 'aviso' && local) return Object.assign(e, { feito: local.feito, quando: local.quando, quem: local.quem, origem: 'local', pendente: true });
      if (marcacaoVence(e, local)) return Object.assign(e, { feito: local.feito, quando: local.quando, quem: local.quem, nota: '', origem: 'local', pendente: true });
      return Object.assign(e, { pendente: conf.origem === 'aviso' && e.feito });
    });
    const resp = est.respostas[conf.id] || {};
    conf.duvidas = conf.duvidas.map((d) => {
      const local = resp[d.id];
      if (respostaVence(d, local)) return Object.assign(d, { resposta: local.resposta, respondidaPor: local.quem, quando: local.quando, origem: 'local', pendente: true });
      return Object.assign(d, { pendente: false });
    });
    conf.pendente = conf.origem === 'aviso' || conf.etapas.some((e) => e.pendente) || conf.duvidas.some((d) => d.pendente);
    return conf;
  };

  return doArquivo.map((c) => montar(c, absorvidos.get(c.id) || null)).concat(soltos.map((a) => montar(conferenciaDeAviso(a), null)));
}

/**
 * O que a loja fez no site e o arquivo ainda não tem.
 * @param {{conferencias:Array}} arquivo normalizado @param {object} estado local
 * @returns {{avisos:Array, etapas:Array, respostas:Array, total:number}}
 */
export function pendencias(arquivo, estado) {
  const lista = mesclar(arquivo, estado);
  const avisos = [];
  const etapas = [];
  const respostas = [];
  const est = normalizarEstadoLocal(estado);
  lista.forEach((c) => {
    if (c.origem === 'aviso') {
      const a = est.avisos.find((x) => x.id === c.id);
      if (a) avisos.push(a);
      c.etapas.filter((e) => e.origem === 'local').forEach((e) => etapas.push({ conf: c, etapa: e }));
      return;
    }
    c.etapas.filter((e) => e.pendente).forEach((e) => etapas.push({ conf: c, etapa: e }));
    c.duvidas.filter((d) => d.pendente).forEach((d) => respostas.push({ conf: c, duvida: d }));
  });
  return { avisos, etapas, respostas, total: avisos.length + etapas.length + respostas.length };
}

function nomeConf(c) {
  return c.cliente + (c.orcamento ? ', orçamento ' + c.orcamento : '') + ' [' + c.id + ']';
}

/**
 * O texto que a loja copia e o Leonardo cola para o Claude atualizar o arquivo. Legível para gente e, no fim, o
 * mesmo conteúdo em JSON para o Claude não ter de interpretar.
 * @param {{avisos:Array, etapas:Array, respostas:Array, total:number}} pend
 * @param {{agoraIso:string, quem:string, atualizadoEm?:string, demonstracao?:boolean}} op
 * @returns {string}
 */
export function textoPendencias(pend, op) {
  const o = op || {};
  const linhas = [];
  linhas.push('Pendências da Conferência para o Claude registrar no conferencias.json');
  linhas.push('Copiado em ' + fmtData(o.agoraIso) + ' ' + fmtDataHora(o.agoraIso).split(' às ')[1] + (o.quem ? ' por ' + o.quem : '') +
    (o.atualizadoEm ? '. Arquivo lido: atualizado em ' + fmtData(o.atualizadoEm) + ' ' + (fmtDataHora(o.atualizadoEm).split(' às ')[1] || '') : '') + '.');
  if (o.demonstracao) linhas.push('ATENÇÃO: isto veio da DEMONSTRAÇÃO, não de dados reais.');
  if (!pend || !pend.total) {
    linhas.push('');
    linhas.push('Nada pendente: o arquivo já tem tudo o que foi feito no site.');
    return linhas.join('\n');
  }
  if (pend.avisos.length) {
    linhas.push('');
    linhas.push('CONFERÊNCIAS NOVAS AVISADAS (' + pend.avisos.length + ')');
    pend.avisos.forEach((a) => {
      linhas.push('- ' + a.cliente + (a.orcamento ? ', orçamento ' + a.orcamento : ', sem número de orçamento') +
        (a.vendedor ? ', vendedor ' + a.vendedor : '') + '. Grupo do WhatsApp: "' + a.grupo + '". Fotos no grupo: ' + (a.fotosNoGrupo ? 'sim' : 'ainda não') +
        '. Avisada por ' + (a.quem || 'sem nome') + ' em ' + fmtDataHora(a.quando) + '.' + (a.observacoes ? ' Observação: ' + a.observacoes : '') + ' [aviso ' + a.id + ']');
    });
  }
  if (pend.etapas.length) {
    linhas.push('');
    linhas.push('ETAPAS MARCADAS NO SITE (' + pend.etapas.length + ')');
    pend.etapas.forEach((x) => {
      linhas.push('- ' + nomeConf(x.conf) + ': "' + x.etapa.rotulo + '" ' + (x.etapa.feito ? 'marcada' : 'desmarcada') + ' por ' + (x.etapa.quem || 'sem nome') + ' em ' + fmtDataHora(x.etapa.quando) + '.');
    });
  }
  if (pend.respostas.length) {
    linhas.push('');
    linhas.push('RESPOSTAS DAS DÚVIDAS (' + pend.respostas.length + ')');
    pend.respostas.forEach((x) => {
      linhas.push('- ' + nomeConf(x.conf) + ', dúvida ' + x.duvida.id + ': "' + x.duvida.texto + '"');
      linhas.push('  Resposta de ' + (x.duvida.respondidaPor || 'sem nome') + ' em ' + fmtDataHora(x.duvida.quando) + ': "' + x.duvida.resposta + '"');
    });
  }
  const dados = {
    avisos: pend.avisos.map((a) => ({ avisoId: a.id, cliente: a.cliente, orcamento: a.orcamento, vendedor: a.vendedor, grupo: a.grupo, observacoes: a.observacoes, fotosNoGrupo: a.fotosNoGrupo, quando: a.quando, quem: a.quem })),
    etapas: pend.etapas.map((x) => ({ conferencia: x.conf.id, avisoId: x.conf.origem === 'aviso' ? x.conf.id : undefined, etapa: x.etapa.id, feito: x.etapa.feito, quando: x.etapa.quando, quem: x.etapa.quem })),
    respostas: pend.respostas.map((x) => ({ conferencia: x.conf.id, duvida: x.duvida.id, resposta: x.duvida.resposta, respondidaPor: x.duvida.respondidaPor, quando: x.duvida.quando }))
  };
  linhas.push('');
  linhas.push('Dados para o Claude (JSON):');
  linhas.push(JSON.stringify(dados));
  return linhas.join('\n');
}

/**
 * Tira da camada local o que o arquivo já absorveu: avisos que viraram conferência e marcações ou respostas que
 * não vencem mais o arquivo. Chamado depois de ler um arquivo real, nunca na demonstração.
 * @param {object} estado @param {{conferencias:Array}} arquivo normalizado @returns {object} estado novo
 */
export function podar(estado, arquivo) {
  const est = copiarJson(normalizarEstadoLocal(estado));
  const doArquivo = (arquivo && arquivo.conferencias) || [];
  const porId = new Map(doArquivo.map((c) => [c.id, c]));
  const vivos = [];
  est.avisos.forEach((a) => {
    const c = conferenciaDoAviso(a, doArquivo);
    if (!c) { vivos.push(a); return; }
    /* O que foi marcado no aviso passa para a conferência que o absorveu, se ainda vencer. */
    const marcas = est.marcacoes[a.id] || {};
    Object.keys(marcas).forEach((eid) => {
      const atual = est.marcacoes[c.id] && est.marcacoes[c.id][eid];
      if (!atual || instante(marcas[eid].quando) > instante(atual.quando)) (est.marcacoes[c.id] = est.marcacoes[c.id] || {})[eid] = marcas[eid];
    });
    delete est.marcacoes[a.id];
    delete est.respostas[a.id];
  });
  est.avisos = vivos;
  Object.keys(est.marcacoes).forEach((cid) => {
    const c = porId.get(cid);
    if (!c) return;
    Object.keys(est.marcacoes[cid]).forEach((eid) => {
      if (!marcacaoVence(etapa(c, eid), est.marcacoes[cid][eid])) delete est.marcacoes[cid][eid];
    });
    if (!Object.keys(est.marcacoes[cid]).length) delete est.marcacoes[cid];
  });
  Object.keys(est.respostas).forEach((cid) => {
    const c = porId.get(cid);
    if (!c) return;
    Object.keys(est.respostas[cid]).forEach((did) => {
      const d = c.duvidas.find((x) => x.id === did);
      if (d && !respostaVence(d, est.respostas[cid][did])) delete est.respostas[cid][did];
    });
    if (!Object.keys(est.respostas[cid]).length) delete est.respostas[cid];
  });
  return est;
}
