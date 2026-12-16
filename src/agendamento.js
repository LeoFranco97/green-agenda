/* Green Agenda, módulo agendamento: src/agendamento.js
   Tudo o que é de um serviço: formulário (novo, editar) com disponibilidade
   e conflito ao vivo, detalhe, cartão de serviço, status com verbos e
   desfazer, checklist, reagendar, cancelar, não realizado, concluir, avisar
   atraso, duplicar, liberação de conflito, trocar carro, ordem de rota,
   compartilhar, rota, ligar, WhatsApp e copiar endereço.
   Direção 2 (docs/redesign/DIRECAO-2.md, seção 3): a tela "Registrar" é a
   única porta de criação. Quatro blocos numa tela só (quando, o que vou
   fazer, para quem e onde, carro), período em vez de hora obrigatória,
   "Mais opções" no mesmo cartão e a ponte com o grupo AGENDA GREEN nos dois
   sentidos ("Colar do WhatsApp" e "Copiar para o grupo", src/whatsapp.js).
   O fluxo antigo de quatro passos (#/agendar) foi aposentado e redireciona
   para #/registrar; #/servico/novo continua vivo para editar e despachar.
   Toda gravação de serviço passa por dados.repo dentro de repo.transacao,
   com auditoria e notificação; toda mudança de status passa por
   regras.podeTransitar. Exceção: o cliente rápido criado de dentro do
   formulário (salvarClienteNovo) é gravação simples em repo.criar, sem
   auditoria nem notificação, porque não existe ação de auditoria para
   cliente (ESPECIFICACAO.md, 6.12).
   Referência no v1 (app/index.html): TELAS.agendamento 3133 a 3167,
   checklistServicoHTML 3168 a 3178, acoesStatusHTML 3218, formAgendamento
   3361 a 3396, gravarAgendamento 3483 a 3515, abrirRotaCompleta 2148 a 2156.
   Ver ESPECIFICACAO.md, seções 6.2, 6.7, 7.10 e 8.

   Convenções internas:
   - As telas ligam eventos por delegação em data-acao; os campos de
     formulário usam data-campo e são lidos por delegação de input e change.
   - O estado do formulário vive em memória (formAtivo) para sobreviver ao
     rerender disparado por dados:alterado sem perder o que foi digitado. */

import * as util from './util.js';
import * as dados from './dados.js';
import * as regras from './regras.js';
import * as ui from './ui.js';
/* A ponte com o grupo AGENDA GREEN (src/whatsapp.js). O apelido é `ponte` porque este módulo já exporta
   uma função chamada whatsapp (o link de conversa com o cliente). */
import * as ponte from './whatsapp.js';
import { icone } from './icones.js';

const { esc, plural, unicos, difere, classeCarro } = util;
const { repo } = dados;
const { abrirJanela } = ui;

/* `quando`, `paradas` e `carona` entraram no esquema 6 (GRUPO-DEZ-2026, seção 5). `depoisDeId` e `ordemRota` não estão
   aqui de propósito: a sequência na rota é gravada por regras.inserirNaSequencia, que reordena a rota inteira. */
const CAMPOS_SERVICO = ['tipoId', 'tipoLivre', 'setorId', 'data', 'horaInicio', 'horaFim', 'quando', 'periodo', 'horaAproximada', 'clienteId', 'clienteNome',
  'endereco', 'enderecoAConfirmar', 'localTexto', 'paradas', 'responsaveis', 'responsavelTexto', 'equipeId', 'veiculoId', 'veiculoTexto', 'carona',
  'semCarroConfirmado', 'obs'];
const CAMPOS_HORARIO = ['data', 'horaInicio', 'horaFim'];
const CAMPOS_RECURSOS = ['responsaveis', 'equipeId', 'veiculoId'];
const ATRASOS_RAPIDOS = [15, 30, 45];
const MAX_PARADAS_MAPS = 9;

/* ================================================================== */
/* Apoio                                                               */
/* ================================================================== */

const usuarioAtual = () => dados.sessao.usuario();
const servico = (id) => (id ? dados.agendamentoPorId(id) : null);
const tipoDe = (a) => (a && a.tipoId ? dados.tipoPorId(a.tipoId) : null);
const clienteDe = (a) => (a && a.clienteId ? dados.clientePorId(a.clienteId) : null);
const veiculoDe = (a) => (a && a.veiculoId ? dados.veiculoPorId(a.veiculoId) : null);
const equipeDe = (a) => (a && a.equipeId ? dados.equipePorId(a.equipeId) : null);
/* Os pares id mais texto (DIRECAO-2 2.2): o id vence quando existe, o texto livre é o que aparece quando não existe id.
   Toda tela deste arquivo passa por estas duas funções, nunca por tipoPorId(a.tipoId).nome. */
const nomeTipo = (a) => dados.nomeDoServico(a);
const nomeCliente = (a) => dados.nomeDoCliente(a);
/** O quando como a interface mostra (dados.rotuloQuando): "14:00", "Tarde", "Primeiro horário", "Depois das 17:30". */
const rotuloQuando = (a) => dados.rotuloQuando(a) || dados.rotuloPeriodo(a) || a.horaInicio || '';
/** O mesmo, na medida da coluna de hora do cartão: "Após 17:30" e "1º horário". */
function rotuloQuandoCurto(a) {
  const q = dados.quandoDe(a);
  if (q === 'depois_das' && a.horaInicio) return 'Após ' + a.horaInicio;
  if (q === 'primeiro_horario') return '1º horário';
  return rotuloQuando(a);
}
/** Mapa status interno para chave simples, no formato que src/whatsapp.js espera em ctx.statusSimples. */
function mapaStatusSimples() {
  const mapa = {};
  for (const chave of Object.keys(dados.STATUS_SIMPLES)) {
    for (const interno of dados.STATUS_SIMPLES[chave].inclui) mapa[interno] = chave;
  }
  return mapa;
}
const nomeUsuario = (id) => { const u = dados.usuarioPorId(id); return u ? u.nome : ''; };
const pessoasDe = (a) => Array.from(regras.expandirPessoas(a));
const ehCampo = (u) => !!u && u.perfil === 'campo';
const celular = () => !ui.ehDesktop();
const agora = () => Date.now();
const min = (hora) => util.horaParaMin(hora);

const nomeCurtoDe = util.nomeCurto;
const nomeCurto = (id) => nomeCurtoDe(nomeUsuario(id));
const nomesCurtos = (ids) => ids.map(nomeCurto).filter(Boolean);

/** "Ryan e Daniela", "Ryan, Daniela e Vilson". */
function listarNomes(nomes) {
  if (!nomes.length) return '';
  if (nomes.length === 1) return nomes[0];
  return nomes.slice(0, -1).join(', ') + ' e ' + nomes[nomes.length - 1];
}

/** "Entrega, Tatiane Moraes". */
const tituloServico = (a) => [nomeTipo(a), nomeCliente(a)].filter(Boolean).join(', ');
/** Rótulo da auditoria: "Entrega, Tatiane Moraes, 08/09 08:30". */
const rotuloAuditoria = (a) => tituloServico(a) + ', ' + util.fmtData(a.data).slice(0, 5) + ' ' + rotuloQuando(a);
/** Texto das notificações: "Entrega, Tatiane Moraes, ter, 8 de set, 08:30 às 10:00". */
const descricaoNotif = (a) => tituloServico(a) + ', ' + util.fmtDataMedia(a.data) + ', ' +
  (a.horaAproximada ? rotuloQuando(a).toLowerCase() : util.fmtIntervalo(a.horaInicio, a.horaFim));

const gestores = () => dados.gestoresIds();
const supervisores = (a) => dados.supervisoresDoSetor(a.setorId);

function avisar(tipo, titulo, texto, para, a, acoes) {
  dados.notificar({ tipo, titulo, texto, para: unicos(para), link: '#/servico/' + a.id, acoes: acoes || [] });
}

function auditarServico(a, acao, extra = {}) {
  dados.auditar(Object.assign({ acao, entidade: 'agendamento', entidadeId: a.id, rotulo: rotuloAuditoria(a), campos: null, motivo: null, setorId: a.setorId }, extra));
}

function textoMotivo(motivo, lista) {
  if (!motivo || !motivo.opcao) return null;
  const item = (lista || []).find((m) => m.id === motivo.opcao);
  const rotulo = item ? item.rotulo : motivo.opcao;
  return motivo.texto ? rotulo + ': ' + motivo.texto : rotulo;
}

function rotuloMotivo(opcao, lista) {
  const item = (lista || []).find((m) => m.id === opcao);
  return item ? item.rotulo : String(opcao || '');
}

function checklistDoTipo(tipo) {
  return ((tipo && tipo.checklist) || []).map((texto) => ({ id: util.uid('k'), texto, feito: false, por: null, quando: null, obs: '' }));
}

function snapshotEndereco(endereco) {
  if (!endereco) return null;
  return {
    id: endereco.id || '', rotulo: endereco.rotulo || '', logradouro: endereco.logradouro || '', complemento: endereco.complemento || '',
    bairro: endereco.bairro || '', cidade: endereco.cidade || '', referencia: endereco.referencia || ''
  };
}

/**
 * Copia para a área de transferência, com recuo para o textarea escondido quando não há permissão.
 * Exportada porque o cartão de tipo de serviço mora em recursos.js e precisa dela (DIRECAO 4.8).
 * @param {string} texto @returns {Promise<boolean>}
 */
export async function copiarTexto(texto) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(texto); return true; }
  } catch (e) { /* cai no fallback */ }
  try {
    const area = document.createElement('textarea');
    area.value = texto;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch (e) { return false; }
}

function telaErro(alvo, titulo, texto) {
  ui.montarCabecalho({ voltar: true, titulo });
  ui.renderizar(alvo, '<div class="tela-erro">' + ui.estadoVazio({ icone: 'alerta', titulo, texto, acao: { rotulo: 'Voltar', acao: 'ui:voltar' } }) + '</div>');
}

/* ================================================================== */
/* Registro de rotas                                                   */
/* ================================================================== */

/**
 * Registra #/registrar (a tela Agendar serviço, a única porta de criação), #/agendar e #/agendar/:tipo (redirecionamento
 * permanente para ela, 3.6), mais #/servico/novo (modo avançado), #/servico/:id (camada), #/servico/:id/editar
 * (camada) e #/servico/:id/reagendar (camada). Quem chama: app.iniciar.
 */
export function registrarTelasServico() {
  ui.registrarRota('#/registrar', { render: telaRegistrar, titulo: 'Agendar serviço', requer: ['criarServico'] });
  ui.registrarRota('#/agendar', { render: redirecionarParaRegistrar, titulo: 'Agendar serviço', requer: ['criarServico'] });
  ui.registrarRota('#/agendar/:tipo', { render: redirecionarParaRegistrar, titulo: 'Agendar serviço', requer: ['criarServico'] });
  ui.registrarRota('#/servico/novo', { render: telaFormulario, titulo: 'Novo serviço', camada: true, requer: ['criarServico'] });
  ui.registrarRota('#/servico/:id', { render: telaDetalhe, titulo: 'Serviço', camada: true });
  ui.registrarRota('#/servico/:id/editar', { render: telaFormulario, titulo: 'Editar serviço', camada: true, requer: ['editarServico'] });
  ui.registrarRota('#/servico/:id/reagendar', { render: telaReagendarRota, titulo: 'Reagendar', camada: true, requer: ['reagendar'] });
  document.addEventListener('rota:alterada', (ev) => {
    const rota = ev.detail && ev.detail.rota;
    if (rota !== '#/servico/novo' && rota !== '#/servico/:id/editar') formAtivo = null;
    if (rota !== '#/registrar') registrarAtivo = null;
  });
}

/* ================================================================== */
/* Cartão de serviço (7.10)                                            */
/* ================================================================== */

const ROTULOS_ACAO = {
  abrir: 'Abrir', confirmar: 'Confirmar', reagendar: 'Reagendar', naoRealizado: 'Não realizado', duplicar: 'Duplicar',
  avisarAtraso: 'Avisar atraso', trocarCarro: 'Trocar carro', cancelar: 'Cancelar', concluir: 'Concluir', editar: 'Editar'
};
const ICONES_ACAO = {
  abrir: 'direita', confirmar: 'check', reagendar: 'sincronizar', naoRealizado: 'alerta', duplicar: 'duplicar',
  avisarAtraso: 'relogio', trocarCarro: 'caminhao', cancelar: 'ban', concluir: 'checkduplo', editar: 'editar'
};

/* O chip de status fala os rótulos do grupo (A realizar, Em andamento, Concluído, Não realizado), como a tela Hoje e a
   lista de serviços; o passo interno ("Confirmado", "A caminho") fica na linha Status da ficha, como subtexto. */
function chipAtraso(a) {
  const atraso = regras.atrasoDe(a);
  if (atraso) return ui.chipStatus(a.status, { atraso });
  if (a.atrasoAvisado && regras.statusAtivo(a.status) && a.data === util.hojeISO()) {
    return '<span class="chip cor-alerta">' + icone('relogio', 16) + '<span>Atraso avisado ' + util.fmtDuracao(a.atrasoAvisado.minutos) + '</span></span>';
  }
  return ui.chipStatus(a.status, { simples: true });
}

/* Desde a v4 o cartão diz quem vai pelo mesmo texto do detalhe (DIRECAO-3 4.2), com o " e " antes do
   último e o "(não cadastrado)" de quem só existe em texto. */
function chipQuem(a) {
  const equipe = equipeDe(a);
  if (equipe) return ui.chip(equipe.apelido || equipe.nome, '', 'usuarios');
  const nomes = dados.nomeDosResponsaveis(a);
  return nomes ? ui.chip(nomes, '', 'usuario') : '';
}

function ariaCartao(a, veiculo, extras = {}) {
  const partes = [tituloServico(a), util.fmtDataMedia(a.data),
    a.horaAproximada ? rotuloQuando(a).toLowerCase() : util.fmtIntervalo(a.horaInicio, a.horaFim)];
  if (veiculo) partes.push(veiculo.apelido || veiculo.nome);
  partes.push(dados.rotuloSimples(a.status).toLowerCase());
  if (extras.checklist) partes.push('checklist ' + extras.checklist.feitos + ' de ' + extras.checklist.total);
  if (extras.pendente) partes.push('pendente de envio');
  return partes.join(', ');
}

/**
 * O serviço já começou. O botão de "não realizado" só aparece depois da hora de início, não só
 * depois do dia (DIRECAO 4.10): a regra de data do motor continua valendo, esta só aperta mais.
 */
function jaComecou(a) {
  return regras.jaComecou(a);
}

/** Ações do serviço. A regra de hora de início de 4.10 já vive em regras.podeTransitar (regras.jaComecou). */
function acoesDoServico(a, u) {
  const acoes = regras.acoesDisponiveis(a, u);
  if (acoes.naoRealizado && !jaComecou(a)) acoes.naoRealizado = false;
  return acoes;
}

/** Ações de atenção que o usuário da sessão pode executar neste serviço; 'abrir' é sempre permitida. */
function acoesAtencaoPermitidas(a, lista) {
  if (!lista || !lista.length) return [];
  const u = usuarioAtual();
  const pode = acoesDoServico(a, u);
  return lista.filter((acao) => acao === 'abrir' || pode[acao] === true);
}

function acoesCartaoHTML(a, op) {
  const id = esc(a.id);
  const partes = [];
  if (op.variante === 'rota') {
    const total = (a.checklist || []).length;
    const feitos = (a.checklist || []).filter((k) => k.feito).length;
    if (op.reordenar) {
      partes.push('<button type="button" class="btn btn-secundario btn-pq" data-acao="subir" data-id="' + id + '" aria-label="Mover para cima">' + icone('cima', 16) + '<span>Subir</span></button>');
      partes.push('<button type="button" class="btn btn-secundario btn-pq" data-acao="descer" data-id="' + id + '" aria-label="Mover para baixo">' + icone('baixo', 16) + '<span>Descer</span></button>');
    } else {
      partes.push('<button type="button" class="btn btn-secundario btn-pq" data-acao="checklist" data-id="' + id + '">' + icone('check', 16) + '<span>Checklist' + (total ? ' ' + feitos + ' de ' + total : '') + '</span></button>');
      partes.push('<button type="button" class="btn btn-secundario btn-pq" data-acao="rota" data-id="' + id + '"' + (a.enderecoAConfirmar ? ' disabled title="Endereço a confirmar"' : '') + '>' + icone('mapa', 16) + '<span>Rota</span></button>');
      partes.push('<button type="button" class="btn btn-secundario btn-pq" data-acao="ligar" data-id="' + id + '">' + icone('telefone', 16) + '<span>Ligar</span></button>');
    }
  }
  for (const acao of acoesAtencaoPermitidas(a, op.acoesAtencao)) {
    if (!ROTULOS_ACAO[acao]) continue;
    partes.push('<button type="button" class="btn btn-secundario btn-pq" data-acao="' + esc(acao) + '" data-id="' + id + '">' + icone(ICONES_ACAO[acao] || 'direita', 16) + '<span>' + esc(ROTULOS_ACAO[acao]) + '</span></button>');
  }
  return partes.join('');
}

/**
 * Cartão de serviço (7.10).
 * @param {object} a @param {{variante:'lista'|'rota', numero?:number|null, mostrarData?:boolean, reordenar?:boolean, acoesAtencao?:string[]}} [opcoes]
 * @returns {string} HTML; ações via data-acao: abrir, checklist, rota, ligar, subir, descer, e as de acoesAtencao (confirmar, reagendar, naoRealizado, duplicar, avisarAtraso, trocarCarro)
 */
export function cartaoServico(a, opcoes = { variante: 'lista' }) {
  const op = Object.assign({ variante: 'lista', numero: null, mostrarData: false, reordenar: false, acoesAtencao: [] }, opcoes || {});
  const veiculo = veiculoDe(a);
  const final = regras.statusFinal(a.status);
  const classes = ['cartao-servico', 'setor-' + esc(a.setorId || '')];
  if (final) classes.push('cartao-servico-final');
  if (a.status === 'cancelado') classes.push('cartao-servico-cancelado');
  if (a.status === 'nao_realizado') classes.push('status-nao-realizado');
  const numero = op.variante === 'rota' && !final && op.numero != null
    ? '<span class="parada-num ' + (veiculo ? classeCarro(veiculo) : '') + '" aria-hidden="true">' + Number(op.numero) + '</span>' : '';
  /* Registro por período mostra o período em cima e a faixa de horas embaixo: o dado guarda 13:30 às 18:30,
     a interface diz "Tarde" (DIRECAO-2 2.2). */
  const hora = '<div class="cartao-servico-hora">' + numero + '<strong>' + esc(a.horaAproximada ? rotuloQuandoCurto(a) : a.horaInicio) + '</strong>' +
    '<span class="cartao-servico-hora-fim">' + esc(a.horaAproximada ? a.horaInicio : a.horaFim) + '</span></div>';
  const local = dados.localDe(a);
  const endereco = local
    ? esc(local)
    : (a.origem && a.origem !== 'loja'
      ? '<span class="mudo">Sem local</span>'
      : '<span class="a-confirmar">Endereço a confirmar</span>');
  const sub = (op.mostrarData ? esc(util.rotuloDia(a.data)) + '\u00a0· ' : '') + endereco;
  const meta = [ui.chipSetor(a.setorId), ui.chipCarro(veiculo, { pequeno: true }), chipQuem(a), chipAtraso(a)];
  if (a.sucessorId) {
    const suc = servico(a.sucessorId);
    if (suc) meta.push(ui.chip('Reagendado para ' + util.fmtDataMedia(suc.data), 'cor-info', 'sincronizar'));
  }
  const total = (a.checklist || []).length;
  const feitos = (a.checklist || []).filter((k) => k.feito).length;
  const mostrarProgresso = op.variante === 'rota' && total > 0 && !final;
  const progresso = mostrarProgresso ? '<div aria-hidden="true">' + ui.progresso(feitos, total) + '</div>' : '';
  const corpo = '<div class="cartao-servico-corpo">' +
    '<div class="cartao-servico-titulo">' + esc(tituloServico(a)) + '</div>' +
    '<div class="cartao-servico-sub">' + sub + '</div>' +
    '<div class="cartao-servico-meta">' + meta.filter(Boolean).join('') + '</div>' + progresso + '</div>';
  const pendenteSync = dados.pendenteSync('agendamentos', a.id);
  const pendente = pendenteSync ? '<span class="ponto-sync" title="Pendente de envio" aria-hidden="true"></span>' : '';
  const aria = ariaCartao(a, veiculo, { checklist: mostrarProgresso ? { feitos, total } : null, pendente: pendenteSync });
  const botao = '<button type="button" class="' + classes.join(' ') + '" data-acao="abrir" data-id="' + esc(a.id) + '" aria-label="' + esc(aria) + '">' + hora + corpo + pendente + '</button>';
  const acoes = acoesCartaoHTML(a, op);
  if (!acoes) return botao;
  return '<div class="cartao-servico-envolto mb2" data-servico="' + esc(a.id) + '">' + botao + '<div class="cartao-servico-acoes">' + acoes + '</div></div>';
}

/* ================================================================== */
/* Checklist (8.4 item 6)                                              */
/* ================================================================== */

/** HTML do checklist. @param {object} a @param {{editavel:boolean}} opcoes @returns {string} */
export function checklistHTML(a, opcoes = { editavel: false }) {
  const editavel = !!(opcoes && opcoes.editavel);
  const itens = a.checklist || [];
  const feitos = itens.filter((k) => k.feito).length;
  const linhas = itens.map((k) => {
    const meta = k.feito && k.por ? '<div class="check-meta">' + esc(nomeCurto(k.por)) + (k.quando ? ', ' + esc(util.fmtDataHora(k.quando)) : '') + '</div>' : '';
    const obs = k.obs ? '<div class="check-obs">' + esc(k.obs) + '</div>' : '';
    return '<button type="button" class="check-linha" role="checkbox" aria-checked="' + (k.feito ? 'true' : 'false') + '"' + (k.feito ? ' data-feito' : '') +
      (editavel ? ' data-acao="alternar-check" data-id="' + esc(k.id) + '"' : ' aria-disabled="true" disabled') + '>' +
      '<span class="check-caixa" aria-hidden="true">' + icone('check', 18) + '</span>' +
      '<span class="check-corpo"><span class="check-texto">' + esc(k.texto) + '</span>' + meta + obs + '</span></button>';
  }).join('');
  const vazio = !itens.length ? '<p class="secao-nota">Este serviço não tem checklist.</p>' : '';
  const acoes = editavel
    ? '<div class="checklist-acoes">' +
      '<button type="button" class="btn btn-secundario btn-pq" data-acao="novo-item-check" data-id="' + esc(a.id) + '">' + icone('mais', 16) + '<span>Item</span></button>' +
      (itens.length ? '<button type="button" class="btn btn-secundario btn-pq" data-acao="obs-check" data-id="' + esc(a.id) + '">' + icone('nota', 16) + '<span>Observação</span></button>' : '') +
      '</div>'
    : '';
  return '<div class="checklist" data-checklist="' + esc(a.id) + '">' +
    '<div class="checklist-cab"><span class="checklist-contagem">' + feitos + ' de ' + itens.length + '</span>' +
    (editavel ? '' : '<span class="turno-texto">Somente leitura</span>') + '</div>' +
    (itens.length ? ui.progresso(feitos, itens.length) : '') + linhas + vazio + acoes + '</div>';
}

function sheetObsChecklist(a) {
  return new Promise((resolver) => {
    let decidido = false;
    const opcoes = (a.checklist || []).map((k) => '<option value="' + esc(k.id) + '">' + esc(k.texto) + '</option>').join('');
    const { el, fechar } = ui.abrirSheet({
      titulo: 'Observação no checklist',
      corpo: '<div class="campo"><label class="campo-rotulo" for="obs-check-item">Item</label><select class="selecao" id="obs-check-item">' + opcoes + '</select></div>' +
        '<div class="campo"><label class="campo-rotulo" for="obs-check-texto">Observação</label><textarea class="areatexto" id="obs-check-texto" rows="3" placeholder="Ex.: cliente pediu para deixar a embalagem"></textarea>' +
        '<p class="msg-erro-campo" id="obs-check-erro" hidden>Escreva a observação.</p></div>',
      rodape: '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Voltar</button>' +
        '<button type="button" class="btn btn-primario" data-acao="salvar-obs">Salvar</button>',
      aoFechar: () => { if (!decidido) { decidido = true; resolver(null); } }
    });
    ui.delegar(el, '[data-acao="salvar-obs"]', 'click', () => {
      const itemId = el.querySelector('#obs-check-item').value;
      const texto = el.querySelector('#obs-check-texto').value.trim();
      if (!texto) { el.querySelector('#obs-check-erro').hidden = false; return; }
      decidido = true;
      fechar();
      resolver({ itemId, texto });
    });
  });
}

/** Liga as ações do checklist dentro de raiz; aoMudar roda depois de cada gravação (e depois de fluxos com sheet própria). */
function ligarChecklist(raiz, id, aoMudar) {
  ui.delegar(raiz, '[data-acao="alternar-check"], [data-acao="novo-item-check"], [data-acao="obs-check"]', 'click', async (acao, el) => {
    const a = servico(id);
    if (!a) return;
    if (acao === 'alternar-check') {
      alternarChecklist(id, el.getAttribute('data-id'));
    } else if (acao === 'novo-item-check') {
      const texto = await ui.pedirTexto({ titulo: 'Novo item do checklist', rotulo: 'Descrição do item', obrigatorio: true, rotuloOk: 'Adicionar' });
      if (texto) novoItemChecklist(id, texto);
    } else if (acao === 'obs-check') {
      const r = await sheetObsChecklist(a);
      if (r) obsChecklist(id, r.itemId, r.texto);
    }
    if (typeof aoMudar === 'function') aoMudar(acao);
  });
}

/* ================================================================== */
/* Detalhe do serviço (8.4)                                            */
/* ================================================================== */

function chipsDetalhe(a, u) {
  const partes = [chipAtraso(a)];
  /* Serviço fechado (16/12/2026): o "Corrigir" fica ao lado do selo de status para quem pode corrigir. */
  if (u && regras.statusFinal(a.status) && regras.acoesDisponiveis(a, u).corrigir) partes.push(botaoCorrigirHTML(a));
  if (regras.atrasoDe(a) && a.atrasoAvisado) partes.push('<span class="chip cor-alerta">' + icone('relogio', 16) + '<span>Atraso avisado ' + util.fmtDuracao(a.atrasoAvisado.minutos) + '</span></span>');
  if (dados.pendenteSync('agendamentos', a.id)) partes.push('<span class="chip"><span class="ponto-sync" aria-hidden="true"></span><span>Pendente de envio</span></span>');
  /* O carro saiu daqui: ele é a linha Veículo da ficha, com a posição na rota. Serviço sem setor não ganha chip vazio. */
  if (a.setorId) partes.push(ui.chipSetor(a.setorId));
  return '<div class="detalhe-chips">' + partes.filter(Boolean).join('') + '</div>';
}

/** O botão "Corrigir" ao lado do selo de status do serviço fechado (16/12/2026). */
function botaoCorrigirHTML(a) {
  return '<button type="button" class="btn btn-secundario btn-pq detalhe-corrigir" data-acao="corrigir" data-id="' + esc(a.id) + '">' +
    icone('editar', 16) + '<span>Corrigir</span></button>';
}

/**
 * Quem fechou e quando, numa frase: "Concluído por Ryan às 11:42", "Não realizado por Herti hoje às 09:10",
 * "Concluído às 16:30" (sem saber quem). A hora vem com o dia quando o fechamento não foi no dia do serviço (o Fechar
 * o dia do dia seguinte). '' quando o serviço não está fechado ou não há registro nenhum.
 * @param {object} a @param {Map} [indice] regras.indiceDeFechamentos(), para listas @returns {string}
 */
export function textoFechamento(a, indice) {
  if (!a || !regras.statusFinal(a.status)) return '';
  const f = regras.fechamentoDe(a, indice);
  const quem = f.por ? nomeCurto(f.por) : '';
  let quando = '';
  if (f.quando) {
    const dia = util.isoDe(new Date(f.quando));
    const hora = util.fmtHora(f.quando);
    quando = dia === a.data ? 'às ' + hora : util.rotuloDia(dia).toLowerCase() + ' às ' + hora;
  }
  if (!quem && !quando) return '';
  return dados.rotuloSimples(a.status) + (quem ? ' por ' + quem : '') + (quando ? ' ' + quando : '');
}

/**
 * O aviso de quem acabou de concluir ou marcar não realizado por uma folha (16/12/2026): com "Desfazer" quando a pessoa
 * pode corrigir o serviço, e o serviço continua achável no Hoje e no Histórico. `foto` é regras.fotoDoFechamento de
 * antes do fechamento. É um toastDesfazer, uma janela por vez: abrir outro desfazer confirma este, e o aviso à gestão
 * (`notificar`) só sai quando a janela fecha sem desfazer. `esperado` é o status que a ação gravou; se o serviço mudou
 * depois, o desfazer recusa (regras.desfazerFechamento).
 * @param {string} mensagem @param {string} id @param {object} foto @param {object} u
 * @param {{esperado?:string, notificar?:()=>void, depoisDeDesfazer?:()=>void}} [opcoes] `depoisDeDesfazer`: por
 *   exemplo, fechar a folha que ainda mostra "Registrado como não realizado"
 */
function avisarFechamento(mensagem, id, foto, u, opcoes = {}) {
  const a = servico(id);
  const notificar = typeof opcoes.notificar === 'function' ? opcoes.notificar : () => {};
  if (!a || !foto || !regras.acoesDisponiveis(a, u).corrigir) { ui.toast(mensagem); notificar(); return; }
  ui.toastDesfazer(mensagem, {
    ms: 8000,
    aoDesfazer: () => {
      const r = regras.desfazerFechamento(id, foto, u, { deQuemFechou: true, esperado: opcoes.esperado || a.status });
      /* Não desfez (o serviço mudou depois): o fechamento continua valendo, então o aviso sai como sairia. */
      if (!r.ok) { ui.toast(r.erro || 'Não consegui desfazer', 'erro'); notificar(); return; }
      if (typeof opcoes.depoisDeDesfazer === 'function') opcoes.depoisDeDesfazer();
      ui.toast('Desfeito: voltou para ' + dados.rotuloSimples(r.agendamento.status).toLowerCase(), 'info');
    },
    aoConfirmar: notificar
  });
}

/** Texto de um conflito: "Fiorino ocupada: Entrega, Tatiane Moraes, 08:30 às 10:00", "Domingo: loja fechada", "Ryan de folga". */
function textoConflito(c) {
  if (c.motivo === 'sobreposicao') return c.rotulo + (c.recurso === 'pessoa' ? ' ocupado: ' : ' ocupada: ') + c.comTexto;
  if (c.motivo === 'indisponivel') return c.rotulo + ' indisponível: ' + c.comTexto;
  if (c.recurso === 'horario' && c.motivo === 'fora_horario') return 'Fora do horário. ' + c.comTexto;
  if (c.motivo === 'sem_folga_deslocamento') return c.rotulo + ': ' + c.comTexto;
  if (c.recurso === 'horario') return c.comTexto;
  return c.comTexto;
}

function linhaConflitoHTML(c, acoesHTML) {
  const ic = c.severidade === 'bloqueio' ? 'cadeado' : c.severidade === 'aviso' ? 'info' : 'alerta';
  return '<div class="conflito-linha" data-severidade="' + esc(c.severidade) + '">' + icone(ic, 18) +
    '<div class="conflito-linha-corpo"><div class="conflito-linha-rotulo">' + esc(textoConflito(c)) + '</div>' +
    (acoesHTML ? '<div class="conflito-acoes">' + acoesHTML + '</div>' : '') + '</div></div>';
}

function faixaDetalhe(a, u, acoes) {
  const graves = (regras.conflitosDoDia(a.data).get(a.id) || []).filter((c) => c.recurso !== 'liberacao');
  const pendente = !!(a.liberacao && a.liberacao.estado === 'pendente');
  if (!graves.length && !pendente) return '';
  const sev = regras.severidadeMaxima(graves) || 'conflito';
  let html = '<section class="faixa-conflito faixa-liberacao" data-severidade="' + esc(sev) + '" tabindex="-1" aria-label="' + (pendente ? 'Liberação pendente' : 'Conflito') + '">';
  html += '<div class="faixa-conflito-titulo">' + icone(pendente ? 'cadeado' : 'alerta', 18) + '<span>' + (pendente ? 'Liberação pendente' : 'Em conflito') + '</span></div>';
  if (pendente) {
    html += '<p class="conflito-linha-texto">Pedido de ' + esc(nomeCurto(a.liberacao.pedidoPor)) + (a.liberacao.pedidoEm ? ', ' + esc(util.tempoRelativo(a.liberacao.pedidoEm)) : '') +
      (a.liberacao.texto ? ': ' + esc(a.liberacao.texto) : '') + '</p>';
  }
  html += graves.map((c) => linhaConflitoHTML(c)).join('');
  if (pendente && acoes.liberar) {
    html += '<div class="btn-grupo">' +
      '<button type="button" class="btn btn-primario btn-pq" data-acao="liberar" data-id="' + esc(a.id) + '">Liberar</button>' +
      (acoes.editar ? '<button type="button" class="btn btn-secundario btn-pq" data-acao="remanejar" data-id="' + esc(a.id) + '">Remanejar</button>' : '') +
      (acoes.cancelar ? '<button type="button" class="btn btn-fantasma btn-pq" data-acao="cancelar" data-id="' + esc(a.id) + '">Cancelar</button>' : '') +
      '</div>';
  } else if (pendente) {
    html += '<p class="faixa-conflito-espera">Aguardando liberação da gerência</p>';
  } else if (acoes.editar) {
    html += '<div class="btn-grupo"><button type="button" class="btn btn-secundario btn-pq" data-acao="remanejar" data-id="' + esc(a.id) + '">Remanejar</button></div>';
  }
  return html + '</section>';
}

/* ---- A ficha do serviço, com os campos na ordem do modelo do grupo (GRUPO-DEZ-2026, seção 5, item 1) ---- */

/** "do Bongô", "da 02", "da Strada": a mesma regra de gênero de "carona na 02". */
const doCarro = (nome) => (/^\d/.test(String(nome || '')) || /a$/i.test(String(nome || '')) ? 'da ' : 'do ') + nome;

function linhaFichaHTML(rotulo, valor) {
  return '<div class="registrar-ficha-linha"><dt class="registrar-ficha-rotulo">' + esc(rotulo) + '</dt>' +
    '<dd class="registrar-ficha-valor">' + valor + '</dd></div>';
}

const fichaForte = (texto) => '<span class="registrar-ficha-forte">' + esc(texto) + '</span>';
const fichaSub = (texto) => '<span class="registrar-ficha-sub">' + esc(texto) + '</span>';
const fichaVazio = (texto) => '<span class="registrar-ficha-vazio">' + esc(texto) + '</span>';

/** Data: o dia por extenso, o quando com as horas que ficaram gravadas e, para quem pode corrigir, "Trocar a data" a um toque. */
function dataFichaHTML(a, podeEditar) {
  const trocar = podeEditar
    ? '<button type="button" class="btn btn-secundario btn-pq registrar-ficha-acao" data-acao="trocarData" data-id="' + esc(a.id) + '">' +
      icone('calendario', 16) + '<span>Trocar a data</span></button>'
    : '';
  return fichaForte(maiusculaInicial(util.fmtDataExtensa(a.data))) + fichaSub(maiusculaInicial(textoDoQuando(a))) + trocar;
}

function clienteFichaHTML(a) {
  const cadastrado = clienteDe(a);
  const nome = cadastrado ? cadastrado.nome : (a.clienteId ? 'Cliente removido' : nomeCliente(a));
  if (!nome) return fichaVazio('Sem cliente');
  return fichaForte(nome) + (cadastrado && cadastrado.telefone ? fichaSub(util.telFmt(cadastrado.telefone)) : '');
}

/** Local: o principal (com o toque que copia, quando é endereço do cadastro) e, em lista numerada, as outras paradas. */
function localFichaHTML(a) {
  const extras = dados.paradasDe(a).filter((p) => !p.principal);
  let principal;
  if (a.endereco && !a.enderecoAConfirmar && util.enderecoTexto(a.endereco)) {
    principal = '<button type="button" class="detalhe-endereco" data-acao="copiar-endereco" data-id="' + esc(a.id) + '" title="Tocar para copiar">' +
      esc(util.enderecoTexto(a.endereco)) + (a.endereco.referencia ? '<span class="mudo"> (' + esc(a.endereco.referencia) + ')</span>' : '') + '</button>';
  } else if (String(a.localTexto || '').trim()) {
    principal = fichaForte(String(a.localTexto).trim());
  } else if (a.clienteId && (a.enderecoAConfirmar || !a.endereco) && ehDespacho(a.origem)) {
    principal = '<span class="detalhe-endereco" data-pendente>' + icone('mapa', 16) + ' Endereço a confirmar com o cliente</span>';
  } else {
    principal = extras.length ? '' : fichaVazio('Sem local');
  }
  if (!extras.length) return principal;
  const itens = (principal ? ['<li>' + principal + '</li>'] : []).concat(extras.map((p) =>
    '<li>' + (p.localTexto ? fichaForte(p.localTexto) : '') + (p.clienteNome ? fichaSub('Cliente ' + p.clienteNome) : '') + '</li>'));
  return '<ol class="registrar-ficha-paradas">' + itens.join('') + '</ol>';
}

/**
 * A posição na rota do carro no dia, com o serviço de antes e o de depois a um toque. O vizinho de outra área sai como
 * "Ocupado, outra área", com o quando e sem abrir (visibilidade por área, 16/12/2026).
 */
function rotaFichaHTML(a, u) {
  const pos = regras.posicaoNaRota(a);
  if (!pos) return '';
  const carro = doCarro(nomeDoVeiculo(dados.veiculoPorId(pos.veiculoId)) || 'carro');
  const vizinho = (rotulo, id) => {
    const x = id ? servico(id) : null;
    if (!x) return '';
    if (!dados.vePorArea(x, u)) {
      return '<div class="registrar-ficha-vizinho registrar-ficha-vizinho-fechado">' +
        '<span class="registrar-ficha-vizinho-rotulo">' + esc(rotulo) + '</span>' +
        '<span class="registrar-ficha-vizinho-texto">' + esc([dados.TEXTO_OUTRA_AREA, dados.rotuloQuando(x)].filter(Boolean).join(', ')) + '</span></div>';
    }
    return '<button type="button" class="registrar-ficha-vizinho" data-acao="abrir" data-id="' + esc(x.id) + '">' +
      '<span class="registrar-ficha-vizinho-rotulo">' + esc(rotulo) + '</span>' +
      '<span class="registrar-ficha-vizinho-texto">' + esc([tituloServico(x), dados.rotuloQuando(x)].filter(Boolean).join(', ')) + '</span>' + icone('direita', 16) + '</button>';
  };
  if (pos.carona) {
    const trecho = regras.rotaDoCarro(pos.veiculoId, a.data)[pos.posicao - 1];
    return fichaSub('Embarca no serviço ' + pos.posicao + ' de ' + pos.total + ' ' + carro) +
      '<div class="registrar-ficha-vizinhos">' + vizinho('Vai junto em', trecho ? trecho.agendamento.id : null) + '</div>';
  }
  const texto = pos.total > 1 ? pos.posicao + ' de ' + pos.total + ' na rota ' + carro : 'Único serviço ' + carro + ' neste dia';
  const vizinhos = vizinho('Antes', pos.anteriorId) + vizinho('Depois', pos.proximoId);
  return '<span class="registrar-ficha-sub registrar-ficha-rota">' + esc(texto) + '</span>' +
    (vizinhos ? '<div class="registrar-ficha-vizinhos">' + vizinhos + '</div>' : '');
}

function veiculoFichaHTML(a, u) {
  const veiculo = veiculoDe(a);
  const tipo = tipoDe(a);
  let principal;
  if (a.carona && a.carona.veiculoId) principal = fichaForte(maiusculaInicial(dados.textoDaCarona(a))) + fichaSub('Vai de passageiro, sem reservar o carro');
  else if (veiculo) principal = '<span class="registrar-ficha-chips">' + ui.chipCarro(veiculo) + '</span>' + (veiculo.placa ? fichaSub(veiculo.placa) : '');
  else if (String(a.veiculoTexto || '').trim()) principal = fichaForte(String(a.veiculoTexto).trim());
  else if (tipo && tipo.precisaVeiculo === 'sim' && !a.semCarroConfirmado) principal = '<span class="registrar-ficha-chips">' + ui.chip('Precisa de carro', 'cor-alerta', 'caminhao') + '</span>';
  else principal = fichaVazio('Sem carro');
  return principal + rotaFichaHTML(a, u);
}

/**
 * Equipe: quem vai, com o ciente de cada pessoa (o que substitui o joinha do grupo e fica registrado). Quem agendou e
 * também vai não precisa dar ciente. Serviço encerrado mostra só quem deu.
 */
function equipeFichaHTML(a, u) {
  const aberto = regras.statusAtivo(a.status);
  const pessoas = dados.cientesDe(a);
  const chips = pessoas.map((p) => {
    const pessoa = dados.usuarioPorId(p.usuarioId);
    const estado = p.dispensa ? 'agendou' : p.ciente ? 'ciente' : 'aguardando';
    const dica = p.dispensa ? 'Foi quem agendou' : p.ciente ? 'Ciente' + (p.quando ? ' em ' + util.fmtDataHora(p.quando) : '') : 'Ainda não deu ciente';
    const rotulo = estado === 'aguardando' && !aberto ? '' : estado;
    return '<span class="chip registrar-ciente-chip" data-ciente="' + estado + '" title="' + esc(dica) + '">' +
      (pessoa ? ui.avatar(pessoa, { tamanho: 'pq' }) : '') + '<span class="registrar-ciente-nome">' + esc(p.nome) + '</span>' +
      (rotulo ? '<span class="registrar-ciente-estado">' + (estado === 'ciente' ? icone('check', 14) : '') + '<span>' + esc(rotulo) + '</span></span>' : '') + '</span>';
  });
  const equipe = equipeDe(a);
  if (equipe) chips.push(ui.chip(equipe.apelido || equipe.nome, '', 'usuarios'));
  for (const t of pedacosSemCadastro(a.responsavelTexto)) chips.push(ui.chip(t + ' (não cadastrado)', '', 'usuario'));
  if (!chips.length) return fichaVazio('Ninguém marcado');
  const precisam = pessoas.filter((p) => !p.dispensa);
  const deram = precisam.filter((p) => p.ciente).length;
  let resumo = '';
  if (precisam.length && aberto) {
    resumo = deram === precisam.length
      ? (precisam.length > 1 ? 'Todos deram ciente' : 'Deu ciente')
      : deram + ' de ' + precisam.length + (deram === 1 ? ' deu ciente' : ' deram ciente');
  }
  const podeReavisar = aberto && deram < precisam.length && a.data >= util.hojeISO() && !!u &&
    (dados.agendouServico(a, u) || !!dados.pode('alocarRecursos', u));
  const reavisar = podeReavisar
    ? '<button type="button" class="registrar-mais-link" data-acao="reavisar" data-id="' + esc(a.id) + '">' + icone('sino', 16) + '<span>Avisar de novo quem falta</span></button>'
    : '';
  return '<span class="registrar-ficha-chips">' + chips.join('') + '</span>' + (resumo ? fichaSub(resumo) : '') + reavisar;
}

function statusFichaHTML(a) {
  const simples = dados.rotuloSimples(a.status);
  const interno = (dados.STATUS[a.status] || {}).rotulo || '';
  return fichaForte(simples) + (interno && interno !== simples ? fichaSub(interno) : '');
}

/** A ficha: Data, Cliente, Tipo de serviço, Local, Veículo, Equipe e Status, como a mensagem do grupo lida de cima para baixo. */
function fichaHTML(a, u, podeEditar) {
  const editar = podeEditar
    ? '<button type="button" class="btn btn-secundario btn-pq" data-acao="editar" data-id="' + esc(a.id) + '">' + icone('editar', 16) + '<span>Editar</span></button>'
    : '';
  const linhas = [
    linhaFichaHTML(ponte.ROTULOS.data, dataFichaHTML(a, podeEditar && regras.statusAtivo(a.status))),
    linhaFichaHTML(ponte.ROTULOS.cliente, clienteFichaHTML(a)),
    linhaFichaHTML(ponte.ROTULOS.tipo, fichaForte(nomeTipo(a))),
    linhaFichaHTML(ponte.ROTULOS.local, localFichaHTML(a)),
    linhaFichaHTML(ponte.ROTULOS.veiculo, veiculoFichaHTML(a, u)),
    linhaFichaHTML(ponte.ROTULOS.equipe, equipeFichaHTML(a, u)),
    linhaFichaHTML(ponte.ROTULOS.status, statusFichaHTML(a))
  ];
  if (String(a.obs || '').trim()) linhas.push(linhaFichaHTML('Observação', '<span class="registrar-ficha-obs">' + esc(a.obs) + '</span>'));
  return '<section class="secao registrar-ficha-secao"><div class="secao-cab"><div class="secao-titulo">Agendamento de serviço</div>' + editar + '</div>' +
    '<dl class="registrar-ficha">' + linhas.join('') + '</dl></section>';
}

/**
 * A faixa do "Ciente", no topo do detalhe de quem foi marcado e ainda não confirmou. É o toque que substitui o joinha
 * do grupo, e fica registrado com a hora (regras.marcarCiente).
 */
function faixaCienteHTML(a, u) {
  if (!u || !regras.statusAtivo(a.status) || a.data < util.hojeISO()) return '';
  const eu = dados.cientesDe(a).find((p) => p.usuarioId === u.id);
  if (!eu || eu.ciente) return '';
  const autor = textoAgendadoPor(a, { soNome: true });
  return '<section class="registrar-ciente" aria-label="Dar ciente">' +
    '<div class="registrar-ciente-texto"><strong>' + esc(autor ? autor + ' marcou você neste serviço' : 'Você foi marcado neste serviço') + '</strong>' +
    '<span>Toque em Ciente para avisar que viu.</span></div>' +
    '<button type="button" class="btn btn-primario registrar-ciente-botao" data-acao="ciente" data-id="' + esc(a.id) + '">' + icone('check', 18) + '<span>Ciente</span></button></section>';
}

/** Os contatos do cliente cadastrado: rota, ligar, WhatsApp, compartilhar e a mensagem pronta (DIRECAO 4.9). */
function contatoClienteHTML(a) {
  const c = clienteDe(a);
  if (!c) return '';
  const semEndereco = a.enderecoAConfirmar || !a.endereco;
  const botao = (acao, ic, rotulo, desativado, titulo) =>
    '<button type="button" class="btn" data-acao="' + acao + '" data-id="' + esc(a.id) + '"' + (desativado ? ' disabled title="' + esc(titulo || '') + '" aria-disabled="true"' : '') + '>' + icone(ic, 22) + '<span>' + rotulo + '</span></button>';
  return '<section class="secao"><div class="secao-titulo">Contato do cliente</div>' +
    '<div class="grid-contato">' +
    botao('rota', 'mapa', 'Rota', semEndereco, 'Endereço a confirmar') +
    botao('ligar', 'telefone', 'Ligar', !c.telefone, 'Sem telefone') +
    botao('whatsapp', 'whatsapp', 'WhatsApp', !c.telefone, 'Sem telefone') +
    botao('compartilhar', 'compartilhar', 'Compartilhar') +
    '</div>' +
    (c.telefone ? '<button type="button" class="agendar-link" data-acao="mensagens" data-id="' + esc(a.id) + '">' +
      icone('nota', 18) + '<span>Mensagem pronta ao cliente</span></button>' : '') +
    '</section>';
}

/**
 * O "Ciente" de quem foi marcado (GRUPO-DEZ-2026 4.4). Registra, tira o aviso da frente e deixa desfazer por 5 s.
 * @param {string} id @returns {{ok:boolean, erro?:string, agendamento:object|null, jaEstava:boolean}}
 */
export function darCiente(id) {
  const r = regras.marcarCiente(id);
  if (!r.ok) { ui.toast(r.erro || 'Não consegui registrar o ciente', 'erro'); return r; }
  if (r.jaEstava) { ui.toast('Você já tinha dado ciente', 'info'); return r; }
  ui.toastDesfazer('Ciente registrado', { ms: 5000, aoDesfazer: () => { regras.desfazerCiente(id); ui.rerender(); } });
  ui.rerender();
  return r;
}

/** Reenvia o aviso de equipe para quem ainda não deu ciente (quem agendou ou quem aloca recursos). @param {string} id */
function reavisarEquipe(id) {
  const n = regras.notificarEquipe(id, { forcar: true });
  const quantos = n && Array.isArray(n.para) ? n.para.length : 0;
  ui.toast(quantos ? 'Aviso reenviado para ' + plural(quantos, 'pessoa', 'pessoas') : 'Ninguém para avisar agora', quantos ? 'ok' : 'info');
}

/** As horas de um serviço num dia novo, mantendo o quando: faixa do dia para manhã, tarde, dia todo e primeiro horário; a mesma hora para hora marcada e "depois das". */
function horasNoDia(a, iso) {
  const gravado = dados.quandoDe(a);
  const quando = gravado === 'agora' ? 'hora' : gravado;
  const duracao = Math.max(5, min(a.horaFim || '00:00') - min(a.horaInicio || '00:00'));
  const horas = regras.horasDoQuando(iso, quando, a.horaInicio, a.setorId, { duracaoMin: duracao });
  return horas
    ? { data: iso, quando: horas.quando, horaInicio: horas.horaInicio, horaFim: horas.horaFim }
    : { data: iso, quando, horaInicio: a.horaInicio, horaFim: a.horaFim };
}

/**
 * "Trocar a data": a correção que no grupo era apagar a mensagem e postar de novo (GRUPO-DEZ-2026 4.1). Um toque no
 * dia certo grava; o quando continua o mesmo, com as horas do dia novo, e a equipe é avisada de novo (o ciente antigo
 * cai sozinho em dados.repo). Não é reagendar: não pede motivo nem muda o status. Desfazer por 5 s.
 * @param {string} id
 */
export function abrirTrocarData(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  if (!regras.statusAtivo(a.status)) { ui.toast('Serviço fechado não muda de data por aqui. Use Editar', 'erro'); return; }
  if (!podeEditarServico(a, u)) { ui.toast('Só quem agendou ou a gestão troca a data', 'erro'); return; }
  const c = { id: a.id, tipoId: a.tipoId || null, setorId: a.setorId || null, data: a.data, periodo: 'dia' };
  const estado = { mes: util.inicioMes(a.data >= util.hojeISO() ? a.data : util.hojeISO()), horaProvisoria: '', mostrarAssimMesmo: false, duracaoMin: 0 };
  const hoje = util.hojeISO();
  const amanha = util.addDias(hoje, 1);
  const corpo = () =>
    '<p class="registrar-nota">Marcado para <strong>' + esc(util.fmtDataMedia(a.data)) + '</strong>, ' + esc(textoDoQuando(a)) +
    '. Toque no dia certo: o horário continua o mesmo e a equipe é avisada de novo.</p>' +
    '<div class="registrar-chips registrar-trocar-atalhos" role="group" aria-label="Dia">' +
    chipRegistrarHTML('Hoje', 'trocar-dia', hoje, a.data === hoje) + chipRegistrarHTML('Amanhã', 'trocar-dia', amanha, a.data === amanha) + '</div>' +
    '<div class="registrar-cal" data-aberto data-parte="calendario">' + calendarioMesHTML(c, estado, { todosOsDias: true }) + '</div>';
  const { el, fechar } = ui.abrirSheet({ titulo: 'Trocar a data', corpo: '<div data-parte="trocar">' + corpo() + '</div>' });
  const aplicar = (iso) => {
    if (!util.dataValida(iso) || iso < hoje) return;
    if (iso === a.data) { fechar(); ui.toast('A data já é essa', 'info'); return; }
    /* O desfazer devolve também o lugar na rota do carro, que a troca de dia desfaz. */
    const antes = { data: a.data, quando: dados.quandoDe(a), horaInicio: a.horaInicio, horaFim: a.horaFim, depoisDeId: a.depoisDeId || null };
    const r = salvarServico(horasNoDia(a, iso), { id, motivoAuditoria: 'Data corrigida' });
    if (!r.ok) { ui.toast(r.erros[0].mensagem + (r.erros[0].campo === 'conflito' ? '. Use Reagendar' : ''), 'erro'); return; }
    fechar();
    ui.toastDesfazer('Data trocada para ' + util.fmtDataMedia(iso), {
      ms: 5000,
      aoDesfazer: () => { salvarServico(antes, { id, motivoAuditoria: 'Troca de data desfeita' }); ui.rerender(); }
    });
    ui.rerender();
  };
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao === 'mes-anterior' || acao === 'mes-seguinte') {
      tratarAcaoQuando(acao, alvo, c, estado);
      const caixa = el.querySelector('[data-parte="trocar"]');
      if (caixa) caixa.innerHTML = corpo();
      return;
    }
    if (acao === 'escolher-dia' || acao === 'trocar-dia') aplicar(alvo.getAttribute('data-valor'));
  });
}

/** Onde se edita um serviço: o registro do grupo e do app na tela Agendar; o despacho da loja no formulário completo. */
function rotaDeEdicao(id) {
  const a = servico(id);
  return a && !ehDespacho(a.origem) ? '#/registrar' + ui.montarQuery({ editar: id }) : '#/servico/' + id + '/editar';
}

function cartaoMotivo(rotulo, texto, meta) {
  return '<div class="cartao"><div class="detalhe-motivo-rotulo">' + esc(rotulo) + '</div><div class="detalhe-motivo-texto">' + texto + '</div>' +
    (meta ? '<div class="detalhe-motivo-meta">' + esc(meta) + '</div>' : '') + '</div>';
}

function motivosHTML(a) {
  const cartoes = [];
  const quem = (m) => (m && m.por ? nomeCurto(m.por) + (m.quando ? ', ' + util.fmtDataHora(m.quando) : '') : '');
  if (a.justificativaConflito) cartoes.push(cartaoMotivo('Justificativa de conflito', esc(a.justificativaConflito), a.liberacao && a.liberacao.estado === 'liberada' ? 'Liberado por ' + nomeCurto(a.liberacao.decididoPor) + (a.liberacao.decididoEm ? ', ' + util.fmtDataHora(a.liberacao.decididoEm) : '') : ''));
  if (a.motivoCancelamento) cartoes.push(cartaoMotivo('Motivo do cancelamento', esc(textoMotivo(a.motivoCancelamento, dados.MOTIVOS_CANCELAMENTO)), quem(a.motivoCancelamento)));
  if (a.motivoNaoRealizado) cartoes.push(cartaoMotivo('Motivo do não realizado', esc(textoMotivo(a.motivoNaoRealizado, dados.MOTIVOS_NAO_REALIZADO)), quem(a.motivoNaoRealizado)));
  if ((a.reagendamentos || []).length) {
    const linhas = a.reagendamentos.map((r) =>
      '<div class="reagendamento-linha"><span class="de">' + esc(util.fmtDataMedia(r.de.data) + ' ' + util.fmtIntervalo(r.de.horaInicio, r.de.horaFim)) + '</span>' +
      '<span class="depois">' + esc(util.fmtDataMedia(r.para.data) + ' ' + util.fmtIntervalo(r.para.horaInicio, r.para.horaFim)) + '</span>' +
      '<span class="mudo">' + esc(textoMotivo(r.motivo, dados.MOTIVOS_REAGENDAMENTO) || '') + (r.por ? ', ' + esc(nomeCurto(r.por)) : '') + '</span></div>'
    ).join('');
    cartoes.push(cartaoMotivo('Reagendamentos', linhas));
  }
  if (a.status === 'concluido') {
    const assinatura = a.assinaturaId ? dados.repo.obter('assinaturas', a.assinaturaId) : null;
    const linhas = [];
    if (a.obsConclusao) linhas.push(esc(a.obsConclusao));
    linhas.push(a.clienteAprovou ? 'Cliente aprovou o serviço' : 'Sem aprovação registrada do cliente');
    if (a.pendenciasConclusao) linhas.push('<span class="cor-alerta">Pendências: ' + esc(a.pendenciasConclusao) + '</span>');
    if (assinatura && assinatura.dataUrl) linhas.push('<img class="assinatura-mini" src="' + esc(assinatura.dataUrl) + '" alt="Assinatura do cliente">');
    cartoes.push(cartaoMotivo('Conclusão', linhas.join('<br>'), a.concluidoEm ? 'Concluído em ' + util.fmtDataHora(a.concluidoEm) : ''));
  }
  if (a.sucessorId) {
    const s = servico(a.sucessorId);
    if (s) cartoes.push(cartaoMotivo('Reagendado para', '<button type="button" class="btn btn-secundario btn-pq" data-acao="abrir" data-id="' + esc(s.id) + '">' + icone('direita', 16) + '<span>' + esc(util.fmtDataMedia(s.data) + ', ' + s.horaInicio) + '</span></button>'));
  }
  if (a.origemId) {
    const o = servico(a.origemId);
    if (o) cartoes.push(cartaoMotivo('Duplicado de', '<button type="button" class="btn btn-secundario btn-pq" data-acao="abrir" data-id="' + esc(o.id) + '">' + icone('voltar', 16) + '<span>' + esc(util.fmtDataMedia(o.data) + ', ' + (dados.STATUS[o.status] || {}).rotulo) + '</span></button>'));
  }
  return cartoes.length ? '<section class="secao detalhe-motivos"><div class="secao-titulo">Registros</div>' + cartoes.join('') + '</section>' : '';
}

/**
 * Nota interna (DIRECAO 4.11): recado de escritório, separado de `obs`, que é instrução para quem vai ao serviço.
 * Não aparece para o perfil campo e não entra no texto de compartilhamento.
 */
function notaInternaHTML(a, u) {
  if (ehCampo(u)) return '';
  /* Quem vê por área sem poder mexer (a supervisora num serviço de outro setor) lê a nota, mas não edita. */
  if (!dados.visivel(a, u)) {
    return a.notaInterna ? '<section class="secao"><div class="secao-titulo">Nota interna</div><p class="mudo">' + esc(a.notaInterna) + '</p></section>' : '';
  }
  return '<section class="secao"><div class="secao-titulo">Nota interna</div>' +
    ui.campo({ id: 'nota-interna', rotulo: 'Só a loja vê esta nota', multilinha: true, valor: a.notaInterna || '', atributos: 'data-campo="notaInterna" rows="3" placeholder="Combinado com o cliente, cobrança, pendência de escritório"' }) +
    '<div class="btn-grupo"><button type="button" class="btn btn-secundario btn-pq" data-acao="salvar-nota" data-id="' + esc(a.id) + '">Salvar nota</button></div></section>';
}

/** Bloco "Deste cliente" (DIRECAO 4.15): três passados e três futuros, sem criar tela de clientes. */
function historicoClienteHTML(a) {
  if (!a.clienteId) return '';
  const u = usuarioAtual();
  /* Só o que quem olha pode ver (visibilidade por área, 16/12/2026). */
  const todos = repo.listar('agendamentos', (x) => x.clienteId === a.clienteId && x.id !== a.id && dados.vePorArea(x, u))
    .sort((x, y) => util.compararISO(x.data, y.data) || String(x.horaInicio).localeCompare(String(y.horaInicio)));
  const hoje = util.hojeISO();
  const passados = todos.filter((x) => x.data < hoje).slice(-3);
  const futuros = todos.filter((x) => x.data >= hoje).slice(0, 3);
  const lista = passados.concat(futuros);
  if (!lista.length) return '';
  const linhas = lista.map((x) => {
    const s = dados.STATUS[x.status] || {};
    return '<button type="button" class="cliente-historico-linha" data-acao="abrir" data-id="' + esc(x.id) + '">' +
      '<span class="cliente-historico-data">' + esc(util.fmtDataMedia(x.data)) + '</span>' +
      '<span class="cliente-historico-texto">' + esc(nomeTipo(x) + ' · ' + (s.rotulo || x.status)) + '</span>' +
      icone('direita', 16) + '</button>';
  }).join('');
  return '<section class="secao"><div class="secao-titulo">Deste cliente</div><div class="cliente-historico">' + linhas + '</div></section>';
}

const TOM_AUDITORIA = {
  servico_cancelado: 'erro', servico_nao_realizado: 'erro', servico_concluido: 'ok', liberacao_concedida: 'ok',
  conflito_justificado: 'alerta', liberacao_pedida: 'alerta', atraso_avisado: 'alerta', servico_reagendado: 'alerta', status_desfeito: 'alerta', servico_corrigido: 'alerta'
};

function historicoHTML(a) {
  const registros = dados.auditoriaDe('agendamento', a.id).sort(dados.compararAuditoria);
  if (!registros.length) return '';
  const itens = registros.map((l) => {
    const campos = (l.campos || []).map((c) => '<span>' + esc((c.rotulo || dados.rotuloCampo(c.campo)) + ': ' + (c.antes || 'vazio') + ' para ' + (c.depois || 'vazio')) + '</span>').join('');
    return '<div class="timeline-item"' + (TOM_AUDITORIA[l.acao] ? ' data-tom="' + TOM_AUDITORIA[l.acao] + '"' : '') + '>' +
      '<div class="timeline-quando">' + esc(util.fmtDataHora(l.ts)) + '</div>' +
      '<div class="timeline-texto">' + esc((dados.ACOES_AUDITORIA[l.acao] || l.acao) + (l.userId ? ', ' + nomeCurto(l.userId) : '')) + (l.origem === 'fila' ? ' <span class="mudo">(offline)</span>' : '') + '</div>' +
      (campos ? '<div class="timeline-campos">' + campos + '</div>' : '') +
      (l.motivo ? '<div class="timeline-motivo">' + esc(l.motivo) + '</div>' : '') + '</div>';
  }).join('');
  return '<section class="secao"><div class="secao-titulo">Histórico</div><div class="timeline">' + itens + '</div></section>';
}

function rodapeDetalheHTML(a, u, passo, acoes) {
  const temMenu = podeEditarServico(a, u) || ['corrigir', 'editar', 'reagendar', 'cancelar', 'naoRealizado', 'duplicar', 'avisarAtraso', 'reabrir', 'trocarCarro', 'liberar'].some((k) => acoes[k]);
  const menu = temMenu ? '<button type="button" class="btn-icone" data-acao="menu" data-id="' + esc(a.id) + '" aria-label="Mais ações">' + icone('pontos', 22) + '</button>' : '';
  let principal;
  if (acoes.corrigir) {
    /* O status do rodapé de um serviço fechado abre a mesma folha do "Corrigir" (16/12/2026). */
    const simples = dados.STATUS_SIMPLES[dados.statusSimples(a.status)];
    principal = '<button type="button" class="btn btn-secundario btn-grande rodape-corrigir" data-acao="corrigir" data-id="' + esc(a.id) + '" aria-label="' + esc(simples.rotulo + '. Corrigir status') + '">' +
      '<span class="rodape-corrigir-status ' + esc(simples.classe) + '"><span class="feed-ponto" aria-hidden="true"></span>' + esc(simples.rotulo) + '</span>' +
      '<span class="rodape-corrigir-acao">Corrigir</span></button>';
  } else if (passo) {
    principal = '<button type="button" class="btn btn-primario btn-grande" data-acao="passo" data-id="' + esc(a.id) + '" data-valor="' + esc(passo.para) + '">' + esc(passo.rotulo) + '</button>';
  } else if (ehCampo(u) && (a.status === 'aguardando_conf' || a.status === 'reagendado')) {
    principal = '<div class="rodape-status">' + icone('relogio', 18) + '<span>Aguardando confirmação da loja</span></div>';
  } else {
    principal = '<div class="rodape-status">' + chipAtraso(a) + '</div>';
  }
  return '<div class="rodape-acoes">' + principal + menu + '</div>';
}

/**
 * Detalhe (8.4). Desde dezembro de 2026 abre com a ficha na ordem do modelo do grupo (Data, Cliente, Tipo de serviço,
 * Local com as paradas, Veículo com a posição na rota, Equipe com o ciente de cada pessoa e Status), a faixa do
 * "Ciente" para quem foi marcado, e a correção no lugar: "Trocar a data" e "Editar". Trata inexistente e fora do setor.
 * @param {{params:{id:string}, query:{foco?:string}, alvo:HTMLElement, usuario:object}} ctx */
export function telaDetalhe(ctx) {
  const { params, alvo } = ctx;
  const query = ctx.query || {};
  const u = ctx.usuario || usuarioAtual();
  const a = servico(params.id);
  if (!a) { telaErro(alvo, 'Serviço não encontrado', 'Ele pode ter sido removido ou o endereço está errado.'); return; }
  if (!u || !podeVerServico(a, u)) { telaErro(alvo, 'Serviço de outra área', 'Você vê os serviços da sua área, os que agendou e aqueles em que está na equipe.'); return; }
  const acoes = regras.acoesDisponiveis(a, u);
  const passo = regras.proximoPasso(a, u);
  const podeEditar = podeEditarServico(a, u);
  // Data e horário viram um bloco só (espaços fixos): no celular o subtítulo
  // quebra em duas linhas logo depois do " · " e a hora nunca some nem parte no meio.
  // O espaço antes do ponto também é fixo, para o separador nunca ficar sozinho no fim da linha.
  const quando = (util.fmtDataMedia(a.data) + ', ' +
    (a.horaAproximada ? rotuloQuando(a).toLowerCase() : util.fmtIntervalo(a.horaInicio, a.horaFim))).replace(/ /g, '\u00a0');
  const cab = ui.montarCabecalho({
    voltar: true, grande: true, titulo: nomeTipo(a),
    /* Registro sem cliente não começa o subtítulo com o separador solto. */
    subtitulo: [nomeCliente(a), quando].filter(Boolean).join('\u00a0· '),
    acoes: '<button type="button" class="btn-icone" data-acao="menu" data-id="' + esc(a.id) + '" aria-label="Mais ações">' + icone('pontos', 22) + '</button>'
  });
  if (cab) ui.delegar(cab, '[data-acao="menu"]', 'click', () => abrirMenuAcoes(a.id));
  const html = '<div class="detalhe">' + chipsDetalhe(a, u) + faixaCienteHTML(a, u) + faixaDetalhe(a, u, acoes) + fecharServicoHTML(a, u) + fichaHTML(a, u, podeEditar) + contatoClienteHTML(a) +
    '<section class="secao"><div class="secao-titulo">Checklist</div>' + checklistHTML(a, { editavel: acoes.checklist }) + '</section>' +
    notaInternaHTML(a, u) + historicoClienteHTML(a) +
    motivosHTML(a) + (verHistorico(a, u) ? historicoHTML(a) : '') + '</div>' + rodapeDetalheHTML(a, u, passo, acoes);
  ui.renderizar(alvo, html, (raiz) => {
    ligarChecklist(raiz, a.id);
    ui.delegar(raiz, '[data-acao]', 'click', (acao, el) => {
      if (['alternar-check', 'novo-item-check', 'obs-check'].includes(acao)) return;
      if (acao === 'salvar-nota') {
        const campo = raiz.querySelector('[data-campo="notaInterna"]');
        const r = salvarNotaInterna(a.id, campo ? campo.value : '');
        ui.toast(r.ok ? (r.mudou ? 'Nota salva' : 'Nada mudou') : r.erro, r.ok ? (r.mudou ? 'ok' : 'info') : 'erro');
        return;
      }
      executarAcao(acao, el.getAttribute('data-id') || a.id, { para: el.getAttribute('data-valor') });
    });
    if (query.foco === 'conflito') {
      const faixa = raiz.querySelector('.faixa-conflito');
      if (faixa) { faixa.scrollIntoView({ block: 'center' }); try { faixa.focus({ preventScroll: true }); } catch (e) { /* ignora */ } }
    }
  });
}

/**
 * "Fechar o serviço" no detalhe (16/12/2026): quem agendou (criou ou colou do grupo) e não muda o status por capacidade
 * não tem o botão de próximo passo, então ganha os mesmos três toques da faixa Fechar o dia: Concluído, Não realizado
 * (com motivo) e Passar para amanhã. Só para serviço aberto de hoje ou de antes. Cada botão trava com o motivo quando a
 * regra não deixa (Não realizado antes da hora de início, por exemplo).
 * @param {object} a @param {object} u @returns {string} '' quando não se aplica
 */
function fecharServicoHTML(a, u) {
  if (!regras.fechaPorTerAgendado(a, u) || a.data > util.hojeISO()) return '';
  const botao = (acao, rotulo, classe, caminho) => {
    const travado = !!caminho && !caminho.ok;
    return '<button type="button" class="btn ' + classe + ' btn-pq" data-acao="' + acao + '" data-id="' + esc(a.id) + '"' +
      (travado ? ' disabled title="' + esc(caminho.motivo || '') + '"' : '') + '>' + esc(rotulo) + '</button>';
  };
  const naoRealizado = regras.caminhoSimples(a, u, 'nao_realizado');
  const motivoTrava = !naoRealizado.ok && naoRealizado.motivo ? '<p class="campo-ajuda">' + esc('Não realizado: ' + naoRealizado.motivo) + '</p>' : '';
  return '<section class="secao detalhe-fechar" aria-labelledby="detalhe-fechar-titulo">' +
    '<div class="secao-titulo" id="detalhe-fechar-titulo">Fechar o serviço</div>' +
    '<p class="mudo">' + esc((a.criadoPor === u.id ? 'Você agendou este serviço.' : 'Você colou este serviço do grupo.') + ' Marque como ficou.') + '</p>' +
    '<div class="btn-grupo mt2">' +
      botao('fechar-concluir', 'Concluído', 'btn-primario', regras.caminhoSimples(a, u, 'concluido')) +
      botao('naoRealizado', 'Não realizado', 'btn-secundario', naoRealizado) +
      botao('fechar-amanha', 'Passar para amanhã', 'btn-secundario', { ok: regras.podePassarParaAmanha(a, u), motivo: 'Você não pode passar este serviço para amanhã' }) +
    '</div>' + motivoTrava + '</section>';
}

/**
 * Concluído com um toque (faixa Fechar o dia e "Fechar o serviço" do detalhe): pela menor cadeia permitida, com
 * desfazer por 5 segundos. Abre a folha de conclusão quando o serviço pede checklist, assinatura ou é despacho da loja.
 * @param {string} id @param {object} [usuario] padrão: a sessão
 */
export function concluirComUmToque(id, usuario) {
  const u = usuario || usuarioAtual();
  const a = servico(id);
  if (!a || !u) return;
  if (regras.exigeFolhaDeConclusao(a)) { abrirConcluir(id); return; }
  const r = regras.aplicarStatusSimples(id, 'concluido', u);
  if (!r.ok) {
    if (r.exige === 'concluir') { abrirConcluir(id); return; }
    ui.toast(r.erro || 'Não foi possível concluir', 'erro');
    return;
  }
  if (!r.passos.length) return;
  ui.toastDesfazer(MENSAGEM_STATUS.concluido, { ms: 5000, aoDesfazer: () => desfazerStatus(id, r.antes), aoConfirmar: r.notificar });
}

/**
 * "Passar para amanhã" de um toque (faixa Fechar o dia e detalhe): regras.passarParaAmanha leva o serviço para o
 * próximo dia aberto mantendo o quando, e o toast oferece desfazer por 5 segundos. O aviso para a equipe só sai depois
 * da janela de desfazer.
 * @param {string} id @param {object} [usuario] padrão: a sessão
 */
export function passarParaAmanhaComDesfazer(id, usuario) {
  const u = usuario || usuarioAtual();
  const r = regras.passarParaAmanha(id, u);
  if (!r.ok) { ui.toast(r.erro || 'Não foi possível passar para amanhã', 'erro'); return; }
  const antes = r.antes;
  const dia = util.rotuloDia(r.agendamento.data);
  const destino = dia ? dia[0].toLowerCase() + dia.slice(1) : dia;
  const conflito = (r.conflitos || []).some((c) => c.severidade && c.severidade !== 'aviso') ? '. Confira o dia novo, há conflito' : '';
  ui.toastDesfazer('Passado para ' + destino + conflito, {
    ms: 5000,
    aoDesfazer: () => {
      try {
        /* Volta tudo o que o adiamento mexeu, sem avisar a equipe de novo: para ela nada chegou a mudar. */
        dados.semAvisoDeEquipe(() => repo.atualizar('agendamentos', id, {
          data: antes.data, quando: dados.quandoDe(antes), horaInicio: antes.horaInicio, horaFim: antes.horaFim, status: antes.status,
          ordemRota: antes.ordemRota == null ? null : antes.ordemRota, depoisDeId: antes.depoisDeId || null,
          cientes: (antes.cientes || []).slice(), reagendamentos: (antes.reagendamentos || []).slice()
        }));
      } catch (erro) {
        ui.toast('Não consegui desfazer. Abra o serviço e confira a data', 'erro');
      }
    },
    aoConfirmar: r.notificar
  });
}

function itemMenu(acao, id, ic, rotulo, perigo) {
  return '<button type="button" class="item' + (perigo ? ' item-perigo' : '') + '" data-acao="' + esc(acao) + '" data-id="' + esc(id) + '">' +
    '<span class="item-icone">' + icone(ic, 20) + '</span><span class="item-corpo"><span class="item-titulo">' + esc(rotulo) + '</span></span></button>';
}

function abrirMenuAcoes(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  const acoes = acoesDoServico(a, u);
  const itens = [];
  const podeEditar = podeEditarServico(a, u);
  if (podeEditar) itens.push(itemMenu('editar', id, 'editar', 'Editar'));
  /* Serviço fechado não muda de dia por aqui (o atalho só aceita hoje ou adiante): corrige pelo Editar. */
  if (podeEditar && regras.statusAtivo(a.status)) itens.push(itemMenu('trocarData', id, 'calendario', 'Trocar a data'));
  if (acoes.reagendar) itens.push(itemMenu('reagendar', id, 'sincronizar', 'Reagendar'));
  if (acoes.reagendar) itens.push(itemMenu('sugestoes', id, 'relogio', 'Sugerir horários ao cliente'));
  if (acoes.trocarCarro) itens.push(itemMenu('trocarCarro', id, 'caminhao', 'Trocar carro'));
  if (acoes.duplicar) itens.push(itemMenu('duplicar', id, 'duplicar', 'Duplicar para outra data'));
  if (acoes.avisarAtraso) itens.push(itemMenu('avisarAtraso', id, 'relogio', 'Avisar atraso'));
  if (acoes.liberar) itens.push(itemMenu('liberar', id, 'cadeado', 'Liberar conflito'));
  itens.push(itemMenu('copiar-grupo', id, 'copiar', 'Copiar para o grupo'));
  if (acoes.editar || regras.podeTransitar(a, 'em_andamento', u).ok) itens.push(itemMenu('colar-grupo', id, 'nota', 'Colar status do grupo'));
  itens.push(itemMenu('mensagens', id, 'whatsapp', 'Mensagem ao cliente'));
  itens.push(itemMenu('compartilhar', id, 'compartilhar', 'Compartilhar'));
  if (acoes.corrigir) itens.push(itemMenu('corrigir', id, 'historico', 'Corrigir status'));
  else if (acoes.reabrir) itens.push(itemMenu('reabrir', id, 'historico', 'Reabrir'));
  if (acoes.cancelar) itens.push(itemMenu('cancelar', id, 'ban', 'Cancelar', true));
  if (acoes.naoRealizado) itens.push(itemMenu('naoRealizado', id, 'alerta', 'Não realizado', true));
  const { el, fechar } = ui.abrirSheet({ titulo: tituloServico(a), corpo: '<div class="lista sheet-lista-acoes menu-acoes">' + itens.join('') + '</div>' });
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao.startsWith('ui:')) return;
    fechar();
    executarAcao(acao, alvo.getAttribute('data-id') || id);
  });
}

async function pedirJustificativaLiberacao(id) {
  const texto = await ui.pedirTexto({ titulo: 'Liberar conflito', rotulo: 'Justificativa da liberação', obrigatorio: true, multilinha: true, rotuloOk: 'Liberar' });
  if (!texto) return;
  const r = liberarConflito(id, texto);
  if (!r.ok) ui.toast(r.erro, 'erro');
}

async function reabrir(id) {
  const motivo = await ui.pedirMotivo({ titulo: 'Reabrir serviço', opcoes: [{ id: 'ajuste', rotulo: 'Ajuste no registro' }, { id: 'nao_terminou', rotulo: 'Serviço não tinha terminado' }, { id: 'outro', rotulo: 'Outro' }], rotuloOk: 'Reabrir', textoObrigatorio: true });
  if (!motivo) return;
  const r = mudarStatus(id, 'em_andamento', { motivo, semDesfazer: true });
  if (!r.ok) ui.toast(r.erro, 'erro');
}

function executarPasso(id, para) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  const destino = para || (regras.proximoPasso(a, u) || {}).para;
  if (!destino) return;
  if (destino === 'concluido') { abrirConcluir(id); return; }
  statusDeCampo(id, destino);
}

/**
 * "A caminho" e "Em andamento" são passos de campo: num serviço de outro dia quase sempre é toque errado,
 * então o app pergunta antes. É aviso, não bloqueio (o dono pode ter antecipado a visita).
 */
async function statusDeCampo(id, para) {
  const a = servico(id);
  if (a && a.data > util.hojeISO() && (para === 'a_caminho' || para === 'em_andamento')) {
    const ok = await ui.confirmar({
      titulo: 'Este serviço é de ' + util.fmtDataMedia(a.data),
      texto: 'Marcar "' + (para === 'a_caminho' ? 'A caminho' : 'Em andamento') + '" agora avisa a gestão como se a equipe já tivesse saído. Se a data mudou, prefira reagendar.',
      rotuloOk: 'Marcar assim mesmo', rotuloCancelar: 'Voltar'
    });
    if (!ok) return;
  }
  const r = mudarStatus(id, para);
  if (!r.ok) ui.toast(r.erro, 'erro');
}

/**
 * Executa uma ação de cartão, menu ou rodapé pelo nome do data-acao (extra ao contrato; agenda e recursos podem delegar aqui).
 * @param {string} acao @param {string} id @param {{para?:string}} [opcoes] @returns {boolean} true quando a ação foi reconhecida
 */
export function executarAcao(acao, id, opcoes = {}) {
  switch (acao) {
    case 'abrir': ui.irPara('#/servico/' + id); return true;
    case 'editar': case 'trocar': ui.irPara(rotaDeEdicao(id)); return true;
    case 'trocarData': case 'trocar-data': abrirTrocarData(id); return true;
    case 'ciente': darCiente(id); return true;
    case 'reavisar': reavisarEquipe(id); return true;
    case 'remanejar': ui.irPara('#/servico/' + id + '/editar?foco=conflito'); return true;
    case 'reagendar': abrirReagendar(id); return true;
    case 'cancelar': abrirCancelar(id); return true;
    case 'naoRealizado': abrirNaoRealizado(id); return true;
    case 'concluir': abrirConcluir(id); return true;
    case 'fechar-concluir': concluirComUmToque(id); return true;
    case 'fechar-amanha': passarParaAmanhaComDesfazer(id); return true;
    case 'confirmar': { const r = mudarStatus(id, 'confirmado'); if (!r.ok) ui.toast(r.erro, 'erro'); return true; }
    case 'aCaminho': statusDeCampo(id, 'a_caminho'); return true;
    case 'iniciar': statusDeCampo(id, 'em_andamento'); return true;
    case 'passo': executarPasso(id, opcoes.para); return true;
    case 'duplicar': duplicar(id); return true;
    case 'avisarAtraso': abrirAvisarAtraso(id); return true;
    case 'trocarCarro': abrirTrocarCarro(id); return true;
    case 'checklist': abrirChecklist(id); return true;
    case 'compartilhar': compartilhar(id); return true;
    case 'copiar-grupo': case 'copiarGrupo': copiarParaGrupo(id); return true;
    case 'colar-grupo': abrirColarDoWhatsApp({ servicoId: id }); return true;
    case 'mensagens': abrirMensagens(id); return true;
    case 'sugestoes': abrirSugestoes(id); return true;
    case 'rota': abrirRota(id); return true;
    case 'ligar': ligar(id); return true;
    case 'whatsapp': whatsapp(id); return true;
    case 'copiar-endereco': case 'copiarEndereco': copiarEndereco(id); return true;
    case 'reabrir': reabrir(id); return true;
    case 'corrigir': abrirCorrigir(id); return true;
    case 'liberar': pedirJustificativaLiberacao(id); return true;
    case 'menu': abrirMenuAcoes(id); return true;
    default: return false;
  }
}

/* ================================================================== */
/* Gravação (8.3) e status (6.2)                                       */
/* ================================================================== */

/* Origem do documento (DIRECAO-2 2.1): 'loja' é o despacho, com tudo obrigatório; 'app' e 'whatsapp' são o registro
   do colaborador, em que só data e "o que vou fazer" são obrigatórios. Documento sem origem é despacho, como na v2. */
const ORIGEM_PADRAO = 'loja';
const ehDespacho = (origem) => (origem || ORIGEM_PADRAO) === 'loja';

/**
 * Quem agendou um registro que não é despacho da loja, enquanto o serviço está aberto. Quem colou a mensagem do grupo
 * conta como quem agendou (dados.agendouServico, 16/12/2026): colou com a data errada, corrige.
 */
function ehAutorDoRegistro(a, u) {
  return !!a && !!u && dados.agendouServico(a, u) && !ehDespacho(a.origem) && regras.statusAtivo(a.status);
}

/**
 * Quem pode corrigir um serviço: quem já podia (regras.acoesDisponiveis) e quem agendou. No grupo, a data errada se
 * resolvia apagando a mensagem e postando de novo, e só quem postou podia fazer isso (GRUPO-DEZ-2026 4.1); aqui virou
 * editar. O despacho da loja continua só com quem tem a capacidade de editar.
 */
function podeEditarServico(a, u) {
  if (!a || !u) return false;
  return regras.acoesDisponiveis(a, u).editar || ehAutorDoRegistro(a, u);
}

/**
 * O histórico (auditoria) do serviço no detalhe fica com quem já o via antes da visibilidade por área: quem pode mexer
 * (dados.visivel), quem agendou e quem tem a auditoria inteira. Abrir por área não amplia a auditoria (16/12/2026).
 */
function verHistorico(a, u) {
  return !!a && !!u && (dados.visivel(a, u) || dados.agendouServico(a, u) || dados.pode('auditoria', u) === true);
}

/**
 * Ver o detalhe: a regra de ver por área (16/12/2026, dados.vePorArea). A gerência abre tudo; os demais abrem o que é
 * da sua área, aquilo em que estão e o que agendaram (quem despacha não está na equipe e precisa acompanhar). Abrir
 * não é mexer: os botões de dentro seguem regras.acoesDisponiveis, que usa dados.visivel.
 */
function podeVerServico(a, u) {
  return !!a && !!u && dados.vePorArea(a, u);
}

/**
 * O texto de "agendado por" de um serviço, num lugar só, para cartão, ficha e conferência dizerem a mesma coisa
 * (GRUPO-DEZ-2026 6.3). Quem agendou é, nesta ordem:
 * 1. `a.autorTexto`, o nome que veio na mensagem do grupo quando o remetente é uma conta compartilhada ou alguém que
 *    não está no cadastro ("Natal Green Decor"), ou a assinatura que não casou com ninguém;
 * 2. a pessoa de `a.criadoPor`, pelo nome curto.
 * Quem colou a mensagem nunca aparece aqui: fica só na auditoria ("Colado por ...").
 * @param {object} a o agendamento, ou os campos de um candidato (lê `autorTexto`, `criadoPor`, `responsaveis`,
 *   `equipeId` e `responsavelTexto`)
 * @param {{soNome?:boolean, foraDaEquipe?:boolean}} [opcoes] `soNome` devolve só o nome ("Herti"), sem o "agendado por";
 *   `foraDaEquipe` devolve '' quando quem agendou também vai ao serviço, que é como os cartões usam: a linha só
 *   aparece no despacho, quando quem agenda não executa (GRUPO-DEZ-2026 1.3)
 * @returns {string} "agendado por Herti", "agendado por Natal Green Decor", ou '' quando não se sabe quem agendou.
 *   O texto volta cru: quem põe no HTML escapa.
 */
export function textoAgendadoPor(a, opcoes = {}) {
  if (!a) return '';
  const escrito = String(a.autorTexto || '').trim();
  const criador = !escrito && a.criadoPor ? dados.usuarioPorId(a.criadoPor) : null;
  const nome = escrito || (criador ? nomeCurtoDe(criador.nome) : '');
  if (!nome) return '';
  if (opcoes.foraDaEquipe) {
    const chave = (t) => util.normalizar(t).trim();
    const equipe = dados.equipeDoServico(a);
    /* O nome escrito também pode ser de alguém da equipe (a assinatura antiga, guardada em texto): aí não é despacho. */
    const escritos = escrito ? dados.usuariosPorNomeOuApelido(escrito) : [];
    const naEquipe = criador
      ? equipe.includes(criador.id)
      : pedacosSemCadastro(a.responsavelTexto).some((t) => chave(t) === chave(escrito)) || (escritos.length === 1 && equipe.includes(escritos[0].id));
    if (naEquipe) return '';
  }
  return opcoes.soNome ? nome : 'agendado por ' + nome;
}

/**
 * O quando e o período de um candidato, coerentes entre si (esquema 6). Tela nova manda `quando` e ele vence; tela
 * antiga manda só `periodo`, e o quando que já estava gravado continua enquanto combinar com ele ("primeiro horário"
 * é manhã, "depois das" é hora). Um "depois das" que recebeu hora exata numa tela antiga vira hora marcada.
 */
function quandoDoCandidato(cand, base, c) {
  if (dados.QUANDOS[cand.quando]) {
    return { quando: cand.quando, periodo: dados.quandoParaPeriodo(cand.quando), horaAproximada: dados.QUANDOS[cand.quando].aproximado };
  }
  const periodo = dados.PERIODOS[c.periodo] ? c.periodo : 'hora';
  let quando = dados.QUANDOS[base.quando] && dados.quandoParaPeriodo(base.quando) === periodo ? base.quando : dados.periodoParaQuando(periodo);
  if (quando === 'depois_das' && cand.horaAproximada === false) quando = 'hora';
  return { quando, periodo, horaAproximada: dados.QUANDOS[quando].aproximado };
}

/** As paradas além do local principal, limpas: cada uma com o local e, quando é outro, o cliente. */
function paradasLimpas(paradas) {
  return (Array.isArray(paradas) ? paradas : [])
    .map((p) => ({ clienteNome: String((p && p.clienteNome) || '').trim(), localTexto: String((p && p.localTexto) || '').trim() }))
    .filter((p) => p.clienteNome || p.localTexto);
}

function normalizarCandidato(candidato, original) {
  const base = original || {};
  const cand = candidato || {};
  const c = Object.assign({}, base, cand);
  const tipo = c.tipoId ? dados.tipoPorId(c.tipoId) : null;
  const enderecoAConfirmar = !!c.enderecoAConfirmar;
  const { quando, periodo, horaAproximada } = quandoDoCandidato(cand, base, c);
  /* Carona usa o carro sem reservar (GRUPO-DEZ-2026 1.5). Escolher um carro de verdade numa tela que não conhece a
     carona desfaz a carona; a tela nova manda os dois campos e a carona vence. */
  const trocouCarro = 'veiculoId' in cand && !!cand.veiculoId && !('carona' in cand);
  const carona = !trocouCarro && c.carona && c.carona.veiculoId ? { veiculoId: c.carona.veiculoId } : null;
  const veiculoId = carona ? null : (c.veiculoId || null);
  return {
    tipoId: c.tipoId || null,
    tipoLivre: String(c.tipoLivre || '').trim(),
    setorId: c.setorId || (tipo ? tipo.setorPadrao : null),
    data: c.data || '',
    horaInicio: c.horaInicio || '',
    horaFim: c.horaFim || '',
    quando,
    periodo,
    horaAproximada,
    clienteId: c.clienteId || null,
    clienteNome: c.clienteId ? '' : String(c.clienteNome || '').trim(),
    endereco: enderecoAConfirmar ? null : snapshotEndereco(c.endereco),
    enderecoAConfirmar,
    localTexto: String(c.localTexto || '').trim(),
    paradas: paradasLimpas(c.paradas),
    responsaveis: unicos(c.responsaveis || []),
    /* Quem vai e não está no cadastro (DIRECAO-3 4.2): texto livre ao lado dos ids, nunca no lugar deles. */
    responsavelTexto: String(c.responsavelTexto || '').trim(),
    equipeId: c.equipeId || null,
    veiculoId,
    veiculoTexto: veiculoId || carona ? '' : String(c.veiculoTexto || '').trim(),
    carona,
    semCarroConfirmado: !!c.semCarroConfirmado && !veiculoId && !carona,
    /* "Na sequência de": o serviço do mesmo carro e do mesmo dia que vem logo antes. Quem grava é salvarServico. */
    depoisDeId: c.depoisDeId || null,
    obs: String(c.obs || '').trim(),
    origem: c.origem || ORIGEM_PADRAO,
    autorTexto: String(c.autorTexto || '').trim(),
    mensagemOriginal: String(c.mensagemOriginal || ''),
    criadoPor: c.criadoPor || null,
    origemId: c.origemId || null
  };
}

/** Algum agendamento em choque já tem pedido de liberação pendente. */
function pedidoPendenteEmChoque(conflitos) {
  return (conflitos || []).some((c) => {
    if (c.severidade !== 'conflito' || !c.comId) return false;
    const outro = servico(c.comId);
    return !!(outro && outro.liberacao && outro.liberacao.estado === 'pendente');
  });
}

/** Em edição, conflito já coberto por justificativa ou liberação anterior quando horário e recursos não mudaram. */
function conflitoJaCoberto(original, c) {
  if (!original) return false;
  const coberto = !!original.justificativaConflito || !!(original.liberacao && original.liberacao.estado === 'liberada');
  if (!coberto) return false;
  return !CAMPOS_HORARIO.concat(CAMPOS_RECURSOS).some((k) => difere(original[k], c[k]));
}

/**
 * Decide como gravar diante dos conflitos: normal, justificar, pedir ou bloqueado, com a mensagem de erro quando não dá.
 * Usada pelo formulário, pelo reagendar e pelo trocar carro.
 * @returns {{modo:string, erro:string|null, pedidoPendente:boolean}}
 */
function decidirGravacao(conflitos, usuario, textos = {}, original = null, c = null) {
  const sev = regras.severidadeMaxima(conflitos);
  if (sev === 'bloqueio') return { modo: 'bloqueado', erro: 'Carro indisponível: escolha outro carro ou horário', pedidoPendente: false };
  if (sev !== 'conflito' || conflitoJaCoberto(original, c)) return { modo: 'normal', erro: null, pedidoPendente: false };
  const justificativa = String(textos.justificativa || '').trim();
  const pedido = String(textos.pedido || '').trim();
  const podeJustificar = !!dados.pode('justificarConflito', usuario);
  const podePedir = !!dados.pode('pedirLiberacao', usuario);
  const pedidoPendente = podePedir && !podeJustificar && pedidoPendenteEmChoque(conflitos);
  if (podeJustificar) return justificativa ? { modo: 'justificar', erro: null, pedidoPendente } : { modo: 'justificar', erro: 'Escreva a justificativa para salvar em conflito', pedidoPendente };
  if (podePedir) {
    if (pedidoPendente) return { modo: 'pedir', erro: 'Já existe um pedido pendente para este recurso neste horário', pedidoPendente };
    return pedido ? { modo: 'pedir', erro: null, pedidoPendente } : { modo: 'pedir', erro: 'Escreva o motivo do pedido de liberação', pedidoPendente };
  }
  return { modo: 'bloqueado', erro: 'Há conflito neste horário: escolha outro horário ou recurso', pedidoPendente };
}

function novaLiberacao(u, texto) {
  return { estado: 'pendente', pedidoPor: u.id, pedidoEm: agora(), texto: String(texto || '').trim(), decididoPor: null, decididoEm: null };
}

/** Auditoria e notificação da justificativa ou do pedido, dentro da transação de quem grava. */
function registrarConflito(a, modo, textos, u) {
  if (modo === 'justificar') {
    auditarServico(a, 'conflito_justificado', { motivo: String(textos.justificativa || '').trim() });
    avisar('conflito', 'Conflito justificado', nomeCurtoDe(u.nome) + ' gravou em conflito: ' + descricaoNotif(a), gestores(), a);
  } else if (modo === 'pedir') {
    auditarServico(a, 'liberacao_pedida', { motivo: String(textos.pedido || '').trim() });
    avisar('conflito', 'Liberação pedida', nomeCurtoDe(u.nome) + ' pediu liberação: ' + descricaoNotif(a), gestores(), a, [{ rotulo: 'Abrir serviço', rota: '#/servico/' + a.id }]);
  }
}

function gravarNovo(c, u, tipo, opcoes) {
  /* O registro do colaborador nasce confirmado: ele está avisando o que vai fazer, não pedindo autorização, e o
     perfil campo não tem a capacidade de confirmar depois (DIRECAO-2 2.5 e 6.2). O despacho continua aguardando. */
  const statusInicial = opcoes.status || (ehDespacho(c.origem) ? 'aguardando_conf' : 'confirmado');
  const doc = Object.assign({}, c, {
    /* Mensagem colada de uma conta compartilhada ou de quem não está no cadastro: quem agendou fica em `autorTexto`
       e `criadoPor` nasce nulo; quem colou vai só para a auditoria (GRUPO-DEZ-2026 6.3). */
    status: statusInicial, checklist: checklistDoTipo(tipo), criadoPor: c.criadoPor || (opcoes.autorDeFora && c.autorTexto ? null : u.id),
    /* Quem colou (Colar do WhatsApp ou Escrever como no grupo): continua vendo e corrige como quem agendou, sem
       virar o "agendado por", que segue sendo o remetente (16/12/2026). Nos demais casos, null. */
    coladoPor: opcoes.coladoPor || null,
    justificativaConflito: opcoes.modo === 'justificar' ? String(opcoes.justificativa).trim() : null,
    liberacao: opcoes.modo === 'pedir' ? novaLiberacao(u, opcoes.pedido) : null,
    /* O registro colado do grupo já nasce no status que a mensagem trazia; o "não realizado" vem com o motivo
       escolhido na conferência, porque o grupo perde exatamente essa informação (DIRECAO-2 D6). */
    motivoCancelamento: null, motivoNaoRealizado: opcoes.motivoNaoRealizado || null, reagendamentos: [], atrasoAvisado: null,
    obsConclusao: null, pendenciasConclusao: null, clienteAprovou: null, assinaturaId: null, concluidoEm: null,
    ordemRota: null, depoisDeId: null, cientes: [], sucessorId: null
  });
  return repo.transacao(() => {
    const novo = repo.criar('agendamentos', doc);
    auditarServico(novo, opcoes.acaoAuditoria || 'servico_criado', opcoes.motivoAuditoria ? { motivo: opcoes.motivoAuditoria } : {});
    if (novo.origemId) {
      const origem = servico(novo.origemId);
      if (origem) {
        repo.atualizar('agendamentos', origem.id, { sucessorId: novo.id });
        auditarServico(origem, 'servico_duplicado', { motivo: 'Duplicado para ' + util.fmtDataMedia(novo.data) + ', ' + novo.horaInicio });
        auditarServico(novo, 'servico_duplicado', { motivo: 'Duplicado de ' + util.fmtDataMedia(origem.data) + ', ' + origem.horaInicio });
      }
    }
    registrarConflito(novo, opcoes.modo, opcoes, u);
    avisar('agenda', 'Novo serviço', descricaoNotif(novo), pessoasDe(novo).concat(gestores(), supervisores(novo)), novo);
    return novo;
  });
}

/** O carro em cuja rota o serviço entra: o que ele reserva ou o da carona. */
const carroDoServico = (a) => (a && a.carona && a.carona.veiculoId) || (a && a.veiculoId) || null;

/** Paradas e carona saem legíveis na auditoria, no lugar do JSON cru que dados.diffCampos devolveria. */
function camposLegiveis(campos, antes, depois) {
  const paradas = (a) => dados.paradasDe(a).filter((p) => !p.principal)
    .map((p) => [p.localTexto, p.clienteNome ? 'cliente ' + p.clienteNome : ''].filter(Boolean).join(', ')).join('; ');
  return campos.map((k) => {
    if (k.campo === 'paradas') return Object.assign({}, k, { antes: paradas(antes), depois: paradas(depois) });
    if (k.campo === 'carona') return Object.assign({}, k, { antes: dados.textoDaCarona(antes), depois: dados.textoDaCarona(depois) });
    return k;
  });
}

function gravarEdicao(original, c, u, tipo, opcoes) {
  const mudancas = {};
  for (const k of CAMPOS_SERVICO) if (difere(original[k], c[k])) mudancas[k] = c[k];
  /* Mudou o dia ou o carro: a posição na rota antiga deixa de valer. Quem vinha na sequência deste passa a vir depois
     de quem vinha antes dele (dentro da transação), e o serviço chega ao dia novo sem ordem, entrando pela hora. */
  const saiuDaRota = original.data !== c.data || carroDoServico(original) !== carroDoServico(c);
  if (saiuDaRota && (original.depoisDeId || original.ordemRota != null)) { mudancas.depoisDeId = null; mudancas.ordemRota = null; }
  if (opcoes.regenerarChecklist && mudancas.tipoId && !(original.checklist || []).some((k) => k.feito)) mudancas.checklist = checklistDoTipo(tipo);
  if (opcoes.modo === 'justificar') mudancas.justificativaConflito = String(opcoes.justificativa).trim();
  if (opcoes.modo === 'pedir') mudancas.liberacao = novaLiberacao(u, opcoes.pedido);
  const grave = (opcoes.conflitos || []).some((k) => k.severidade !== 'aviso');
  if (opcoes.modo === 'normal' && !grave && original.liberacao && original.liberacao.estado === 'pendente') mudancas.liberacao = null;
  if (!Object.keys(mudancas).length) return original;
  return repo.transacao(() => {
    if (saiuDaRota) {
      for (const x of dados.agendamentosDoDia(original.data)) {
        if (x.id !== original.id && x.depoisDeId === original.id) repo.atualizar('agendamentos', x.id, { depoisDeId: original.depoisDeId || null });
      }
    }
    const depois = repo.atualizar('agendamentos', original.id, mudancas);
    const campos = camposLegiveis(dados.diffCampos(original, depois, Object.keys(mudancas).filter((k) => !['checklist', 'liberacao', 'ordemRota'].includes(k))), original, depois);
    auditarServico(depois, 'servico_editado', { campos: campos.length ? campos : null, motivo: mudancas.liberacao === null ? 'Remanejado, liberação encerrada' : (opcoes.motivoAuditoria || null) });
    registrarConflito(depois, opcoes.modo, opcoes, u);
    const mudouHorario = CAMPOS_HORARIO.some((k) => k in mudancas);
    const mudouRecursos = CAMPOS_RECURSOS.some((k) => k in mudancas);
    /* Corrigir o registro de um serviço que já terminou não chama a equipe: para ela não há nada novo a fazer. */
    if ((mudouHorario || mudouRecursos) && regras.statusAtivo(original.status)) {
      const para = pessoasDe(original).concat(pessoasDe(depois), gestores());
      avisar('agenda', mudouHorario ? 'Horário alterado' : 'Equipe ou carro alterado', descricaoNotif(depois), para, depois);
    }
    return depois;
  });
}

/** O tipo "Loja" do cadastro, por id ou por nome, como dados.js reconhece ao recriar o seed. */
function ehTipoLoja(tipo) {
  return !!tipo && (tipo.id === 't_loja' || util.normalizar(tipo.nome) === 'loja');
}

/**
 * Regra de mão única da DIRECAO-3 2.2: gravar um registro do tipo "Loja" grava presença `loja` para cada
 * responsável, no dia do registro, com origem `automatico` e o `servicoId` apontando de volta. O contrário não
 * vale: marcar presença nunca cria serviço, senão a agenda enche de registro vazio.
 * A presença é efeito colateral e nunca derruba a gravação do serviço: erro de permissão vira só a linha de log.
 */
function marcarPresencaDeLoja(a, tipo) {
  if (!a || !ehTipoLoja(tipo) || !/^\d{4}-\d{2}-\d{2}$/.test(a.data || '')) return 0;
  const desde = a.horaAproximada ? '' : String(a.horaInicio || '');
  let marcadas = 0;
  for (const id of pessoasDe(a)) {
    try {
      dados.marcarPresenca(id, a.data, { lugar: 'loja', origem: 'automatico', servicoId: a.id, desde });
      marcadas += 1;
    } catch (erro) {
      /* Pessoa apagada, lugar inválido ou falta de permissão: o serviço já está gravado e é o que importa. */
    }
  }
  return marcadas;
}

/**
 * Valida (8.2), detecta conflitos, grava (8.3) com auditoria e notificação em uma transação.
 * Desde a v3 o que é obrigatório depende de `candidato.origem` (DIRECAO-2 2.1): 'loja' exige cliente, endereço,
 * responsáveis, hora exata e carro conforme o tipo; 'app' e 'whatsapp' exigem só data e tipo (cadastrado ou livre).
 * @param {object} candidato campos de 4.8 mais os da v3 (origem, periodo, tipoLivre, clienteNome, localTexto, veiculoTexto)
 *   e os do esquema 6 (quando, paradas, carona e depoisDeId)
 * @param {{id?:string|null, justificativa?:string|null, pedirLiberacao?:string|null, regenerarChecklist?:boolean,
 *   status?:string|null, acaoAuditoria?:string|null, motivoAuditoria?:string|null, autorDeFora?:boolean, coladoPor?:string|null}} [opcoes] pedirLiberacao é o texto do pedido;
 *   status e acaoAuditoria só valem na criação; motivoAuditoria vale também na edição ("Data corrigida"); autorDeFora
 *   (só na criação, usado pela mensagem colada) deixa `criadoPor` nulo quando o candidato traz `autorTexto` e nenhum
 *   `criadoPor`, em vez de pôr quem está gravando; coladoPor (só na criação) é o id de quem colou a mensagem do grupo
 * @returns {{ok:boolean, agendamento?:object, erros?:{campo:string, mensagem:string}[], conflitos?:object[], avisos?:string[]}}
 *   `avisos` traz o que foi gravado com ressalva (a sequência na rota que não coube)
 */
export function salvarServico(candidato, opcoes = {}) {
  const u = usuarioAtual();
  const id = opcoes.id || null;
  const original = id ? servico(id) : null;
  const erros = [];
  const erro = (campo, mensagem) => erros.push({ campo, mensagem });
  if (!u) return { ok: false, erros: [{ campo: 'sessao', mensagem: 'Entre para gravar' }], conflitos: [] };
  if (id && !original) return { ok: false, erros: [{ campo: 'id', mensagem: 'Serviço não encontrado' }], conflitos: [] };
  const c = normalizarCandidato(candidato, original);
  const tipo = c.tipoId ? dados.tipoPorId(c.tipoId) : null;

  /* O que é obrigatório depende da origem (DIRECAO-2 2.1): no despacho, tudo; no registro do colaborador,
     só a data e "o que vou fazer". Bloquear quem está avisando é o erro de origem. */
  const despacho = ehDespacho(c.origem);
  const cap = dados.pode('criarServico', u);
  if (!id && !cap) erro('capacidade', 'Você não pode criar serviços');
  if (!id && cap === 'proprios') {
    /* O modificador 'proprios' (perfil campo): agenda pela tela Agendar, nunca pelo despacho completo da loja. A regra
       antiga, que exigia a própria pessoa na equipe, saiu em dezembro de 2026: no grupo quem agenda nem sempre
       executa, e marca os executores (GRUPO-DEZ-2026 1.3). */
    if (despacho) erro('capacidade', 'O formulário completo é da loja. Use Agendar serviço');
  }
  /* A mensagem colada do grupo é de quem a mandou, não de quem cola: o setor sai do tipo escrito pelo remetente, e quem
     colou continua vendo o serviço por coladoPor (16/12/2026). Por isso a trava de setor não vale para ela. */
  const colagemNova = !id && !!opcoes.coladoPor;
  if (c.setorId && !colagemNova && !setorPermitido(c.setorId, u, original)) erro('setorId', 'Você só pode agendar nos seus setores');
  if (original) {
    if (!podeEditarServico(original, u)) erro('capacidade', regras.statusAtivo(original.status) ? 'Você não pode editar este serviço' : 'Serviço encerrado não pode ser editado');
    /* Quem agendou corrige o próprio agendamento inteiro, equipe e carro inclusive, como quem apagava e postava de novo. */
    const corrigeFechado = regras.statusFinal(original.status) && regras.podeCorrigirFechado(original, u).dados;
    /* Serviço fechado corrige o dia para trás (marcado no dia errado), nunca para frente: concluído no futuro não
       existe, e refazer o trabalho é Duplicar. */
    if (regras.statusFinal(original.status) && c.data !== original.data && c.data > util.hojeISO()) {
      erro('data', 'Serviço fechado não vai para uma data futura. Para refazer, use Duplicar');
    }
    if (CAMPOS_RECURSOS.concat('carona').some((k) => difere(original[k], c[k])) && !dados.pode('alocarRecursos', u) && !ehAutorDoRegistro(original, u) && !corrigeFechado) {
      erro('capacidade', 'Você não pode alterar pessoas, equipe ou carro');
    }
  }
  if (despacho) {
    if (!tipo) erro('tipoId', 'Escolha o tipo de serviço');
    if (!c.clienteId || !dados.clientePorId(c.clienteId)) erro('clienteId', 'Escolha o cliente');
    if (!c.enderecoAConfirmar && !(c.endereco && c.endereco.logradouro)) erro('endereco', 'Falta o endereço');
    if (!pessoasDe(c).length) erro('responsaveis', 'Escolha ao menos uma pessoa ou uma equipe');
    if (tipo && tipo.precisaVeiculo === 'sim' && !c.veiculoId && !c.semCarroConfirmado) erro('veiculoId', 'Este serviço precisa de carro');
  } else if (!tipo && !c.tipoLivre) {
    erro('tipoId', 'Escreva o que vai ser feito');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.data)) erro('data', 'Escolha a data');
  if (!c.horaInicio || !c.horaFim) erro('horario', 'Escolha o horário');
  else if (min(c.horaFim) <= min(c.horaInicio)) erro('horario', 'O término precisa ser depois do início');

  const horarioValido = !erros.some((e) => e.campo === 'data' || e.campo === 'horario');
  const conflitos = horarioValido ? regras.detectarConflitos(c, { ignorarId: id }) : [];
  /* Conflito nunca barra o registro do colaborador (DIRECAO-2 1.3 e 3.4): ele está contando o que vai fazer ou o
     que já fez, e o grupo nunca impediu ninguém de escrever. O conflito continua detectado, visível no detalhe e
     na tela Hoje, e quem despacha é que resolve. No despacho da loja a regra antiga vale inteira. */
  const decisao = despacho
    ? decidirGravacao(conflitos, u, { justificativa: opcoes.justificativa, pedido: opcoes.pedirLiberacao }, original, c)
    : { modo: 'normal', erro: null, pedidoPendente: false };
  if (decisao.erro) erro('conflito', decisao.erro);
  if (erros.length) return { ok: false, erros, conflitos };

  const extras = {
    modo: decisao.modo, justificativa: opcoes.justificativa || '', pedido: opcoes.pedirLiberacao || '', conflitos,
    regenerarChecklist: !!opcoes.regenerarChecklist, status: opcoes.status || null,
    acaoAuditoria: opcoes.acaoAuditoria || null, motivoAuditoria: opcoes.motivoAuditoria || null,
    motivoNaoRealizado: opcoes.motivoNaoRealizado || null, autorDeFora: !!opcoes.autorDeFora, coladoPor: opcoes.coladoPor || null
  };
  let gravado = original ? gravarEdicao(original, c, u, tipo, extras) : gravarNovo(c, u, tipo, extras);
  /* Edição que não mudou nada devolve o próprio original: aí não há o que marcar de novo. */
  if (!original || gravado !== original) marcarPresencaDeLoja(gravado, tipo);
  /* "Na sequência de" (GRUPO-DEZ-2026, seção 5): o encaixe reordena a rota do carro inteira, então passa por
     regras.inserirNaSequencia depois de o serviço existir. Sequência que não cabe (outro dia, outro carro) não derruba
     a gravação: o serviço fica sem ordem definida e o motivo volta em `avisos`. */
  const avisos = [];
  const antes = original ? original.depoisDeId || null : null;
  const pedido = c.depoisDeId || null;
  const ficouNaRota = !!original && original.data === gravado.data && carroDoServico(original) === carroDoServico(gravado);
  /* Serviço novo: encaixa quando pediu. Edição no mesmo dia e carro: encaixa, troca ou sai conforme o pedido mudou.
     Edição que trocou de dia ou de carro: a sequência antiga já foi desfeita em gravarEdicao, e só um pedido novo vale. */
  const mexer = original ? pedido !== antes && (ficouNaRota || !!pedido) : !!pedido;
  if (mexer) {
    const r = regras.inserirNaSequencia(gravado.id, pedido, u);
    if (r.ok) gravado = r.agendamento; else avisos.push(r.erro);
  }
  return { ok: true, agendamento: gravado, conflitos, avisos };
}

const MENSAGEM_STATUS = {
  confirmado: 'Serviço confirmado', a_caminho: 'A caminho', em_andamento: 'Serviço em andamento',
  concluido: 'Serviço concluído', cancelado: 'Serviço cancelado', nao_realizado: 'Marcado como não realizado', reagendado: 'Serviço reagendado'
};

function acaoAuditoriaStatus(antes, para) {
  if (para === 'cancelado') return 'servico_cancelado';
  if (para === 'nao_realizado') return 'servico_nao_realizado';
  if (para === 'concluido') return 'servico_concluido';
  if (antes === 'concluido' && para === 'em_andamento') return 'servico_reaberto';
  return 'status_alterado';
}

function notificarStatus(a, antes, u) {
  const quem = nomeCurtoDe(u.nome);
  const texto = descricaoNotif(a);
  switch (a.status) {
    case 'confirmado':
      avisar('agenda', 'Serviço confirmado', texto, pessoasDe(a), a);
      break;
    case 'a_caminho':
      avisar('status', 'A caminho', quem + ' saiu para ' + texto, gestores().concat(a.criadoPor), a);
      break;
    case 'em_andamento':
      if (antes === 'concluido') avisar('status', 'Serviço reaberto', quem + ' reabriu ' + texto, gestores().concat(a.criadoPor), a);
      else avisar('status', 'Serviço iniciado', quem + ' começou ' + texto, gestores().concat(a.criadoPor), a);
      break;
    case 'cancelado':
      avisar('agenda', 'Serviço cancelado', texto + (a.motivoCancelamento ? '. ' + textoMotivo(a.motivoCancelamento, dados.MOTIVOS_CANCELAMENTO) : ''), pessoasDe(a).concat(gestores(), a.criadoPor), a);
      break;
    case 'nao_realizado':
      avisar('status', 'Não realizado', texto + (a.motivoNaoRealizado ? '. ' + textoMotivo(a.motivoNaoRealizado, dados.MOTIVOS_NAO_REALIZADO) : ''), gestores().concat(a.criadoPor, supervisores(a)), a);
      break;
    case 'concluido':
      avisar('status', 'Serviço concluído', quem + ' concluiu ' + texto, gestores().concat(a.criadoPor, supervisores(a)), a);
      break;
    default:
      break;
  }
}

/**
 * Muda o status (6.2): valida com regras.podeTransitar, grava, audita status_alterado; notifica após a janela de desfazer.
 * @param {string} id @param {string} para @param {{motivo?:{opcao:string, texto:string}, semDesfazer?:boolean}} [opcoes]
 * @returns {{ok:boolean, erro?:string}}
 */
export function mudarStatus(id, para, opcoes = {}) {
  const u = usuarioAtual();
  const a = servico(id);
  if (!a || !u) return { ok: false, erro: 'Serviço não encontrado' };
  const r = regras.podeTransitar(a, para, u);
  if (!r.ok) return { ok: false, erro: r.motivo };
  if (r.exige === 'reagendar') return { ok: false, erro: 'Use a ação Reagendar' };
  if (r.exige === 'concluir' && !opcoes.semDesfazer) return { ok: false, erro: 'Use a ação Concluir' };
  const motivo = opcoes.motivo && opcoes.motivo.opcao ? { opcao: opcoes.motivo.opcao, texto: String(opcoes.motivo.texto || '').trim() } : null;
  if ((r.exige === 'motivo' || r.exige === 'dataAteHoje') && !motivo) return { ok: false, erro: 'Informe o motivo' };
  const antes = a.status;
  const mudancas = { status: para };
  const carimbo = { por: u.id, quando: agora() };
  if (para === 'cancelado') mudancas.motivoCancelamento = Object.assign({}, motivo, carimbo);
  if (para === 'nao_realizado') mudancas.motivoNaoRealizado = Object.assign({}, motivo, carimbo);
  const listaMotivos = para === 'cancelado' ? dados.MOTIVOS_CANCELAMENTO : para === 'nao_realizado' ? dados.MOTIVOS_NAO_REALIZADO : [];
  const depois = repo.transacao(() => {
    const novo = repo.atualizar('agendamentos', id, mudancas);
    auditarServico(novo, acaoAuditoriaStatus(antes, para), { campos: dados.diffCampos(a, novo, ['status']), motivo: motivo ? textoMotivo(motivo, listaMotivos) || motivo.texto : null });
    return novo;
  });
  const mensagem = antes === 'concluido' && para === 'em_andamento' ? 'Serviço reaberto' : (MENSAGEM_STATUS[para] || 'Status alterado');
  const notificarAgora = () => notificarStatus(depois, antes, u);
  const comDesfazer = !opcoes.semDesfazer && !['concluido', 'nao_realizado'].includes(para) && antes !== 'concluido';
  if (comDesfazer) {
    const extra = para === 'cancelado' && temTelefoneCliente(depois) ? { rotulo: 'Avisar cliente', aoClicar: () => abrirMensagens(id, 'cancelamento') } : null;
    ui.toastDesfazer(mensagem, { ms: para === 'cancelado' ? 8000 : 5000, aoDesfazer: () => desfazerStatus(id, antes), aoConfirmar: notificarAgora, extra });
  } else {
    if (['concluido', 'nao_realizado'].includes(para)) avisarFechamento(mensagem, id, Object.assign(regras.fotoDoFechamento(a), { status: antes }), u, { esperado: para, notificar: notificarAgora });
    else { ui.toast(mensagem); notificarAgora(); }
  }
  return { ok: true };
}

/** Transição inversa direta dentro da janela; audita status_desfeito. @param {string} id @param {string} statusAnterior */
export function desfazerStatus(id, statusAnterior) {
  const a = servico(id);
  if (!a || !statusAnterior || a.status === statusAnterior) return;
  const mudancas = { status: statusAnterior };
  if (a.status === 'cancelado') mudancas.motivoCancelamento = null;
  if (a.status === 'nao_realizado') mudancas.motivoNaoRealizado = null;
  if (a.status === 'concluido') mudancas.concluidoEm = null;
  repo.transacao(() => {
    const novo = repo.atualizar('agendamentos', id, mudancas);
    auditarServico(novo, 'status_desfeito', { campos: dados.diffCampos(a, novo, ['status']) });
  });
  ui.toast('Status desfeito', 'info');
}

/** Gestor libera conflito pendente (6.7). @param {string} id @param {string} justificativa @returns {{ok:boolean, erro?:string}} */
export function liberarConflito(id, justificativa) {
  const u = usuarioAtual();
  const a = servico(id);
  const texto = String(justificativa || '').trim();
  if (!a || !u) return { ok: false, erro: 'Serviço não encontrado' };
  if (!regras.acoesDisponiveis(a, u).liberar) return { ok: false, erro: 'Você não pode liberar este conflito' };
  if (!texto) return { ok: false, erro: 'Escreva a justificativa' };
  const liberacao = Object.assign({}, a.liberacao, { estado: 'liberada', decididoPor: u.id, decididoEm: agora() });
  repo.transacao(() => {
    const novo = repo.atualizar('agendamentos', id, { liberacao, justificativaConflito: texto });
    auditarServico(novo, 'liberacao_concedida', { motivo: texto });
    avisar('conflito', 'Liberação concedida', nomeCurtoDe(u.nome) + ' liberou ' + descricaoNotif(novo), [a.liberacao && a.liberacao.pedidoPor].concat(pessoasDe(novo)), novo);
  });
  ui.toast('Conflito liberado');
  return { ok: true };
}

/**
 * Grava a nota interna (DIRECAO 4.11). Separada de `obs`: `obs` é instrução que o campo lê,
 * a nota é recado de escritório e não aparece para o perfil campo.
 * @param {string} id @param {string} texto @returns {{ok:boolean, mudou?:boolean, erro?:string}}
 */
export function salvarNotaInterna(id, texto) {
  const u = usuarioAtual();
  const a = servico(id);
  if (!a || !u) return { ok: false, erro: 'Serviço não encontrado' };
  if (ehCampo(u)) return { ok: false, erro: 'A nota interna é só da loja' };
  if (!dados.visivel(a, u)) return { ok: false, erro: 'Serviço fora do seu setor' };
  const nova = String(texto || '').trim();
  if (nova === String(a.notaInterna || '')) return { ok: true, mudou: false };
  repo.transacao(() => {
    const novo = repo.atualizar('agendamentos', id, { notaInterna: nova });
    auditarServico(novo, 'servico_editado', { campos: dados.diffCampos(a, novo, ['notaInterna']) });
  });
  return { ok: true, mudou: true };
}

/* ================================================================== */
/* Componentes de "Quando": calendário do mês, coluna de horários,     */
/* controles e nota. Compartilhados pelo fluxo Agendar (DIRECAO 3.4),  */
/* pelo formulário avançado (8.1) e pela sheet de reagendar (8.5).     */
/* A fita de 14 datas e a régua de slots saíram no redesenho de        */
/* 18/09/2026 (DIRECAO 5.3): seis controles para escolher uma hora     */
/* viraram dois, o calendário do mês e a lista de horários livres.     */
/* ================================================================== */

const cfg = () => Object.assign({ duracaoPadraoMin: 90, horaCorteAmanha: '17:00', slotMin: 30 }, repo.config() || {});
/** Duração de registro sem tipo cadastrado (DIRECAO-2 5.3), a mesma de whatsapp.js. */
const DURACAO_SEM_TIPO_MIN = 60;

/** Duração do candidato: o intervalo escolhido, senão a padrão do tipo, senão a da config. */
function duracaoDe(c) {
  if (c.horaInicio && c.horaFim && min(c.horaFim) > min(c.horaInicio)) return min(c.horaFim) - min(c.horaInicio);
  const tipo = c.tipoId ? dados.tipoPorId(c.tipoId) : null;
  if (tipo && tipo.duracaoPadraoMin) return tipo.duracaoPadraoMin;
  /* Registro sem tipo cadastrado dura 60 min (DIRECAO-2 5.3), igual ao leitor do WhatsApp; a duração da config
     continua valendo para o despacho de loja. */
  if (!tipo && c.origem && c.origem !== 'loja') return DURACAO_SEM_TIPO_MIN;
  return cfg().duracaoPadraoMin;
}

function fimPorDuracao(horaInicio, duracaoMin) {
  return util.minParaHora(Math.min(min(horaInicio) + duracaoMin, 23 * 60 + 59));
}

function escolhidosDe(c) {
  return { responsaveis: c.responsaveis || [], equipeId: c.equipeId || null, veiculoId: c.veiculoId || null, tipoId: c.tipoId || null, setorId: c.setorId || null };
}

/** Data padrão de um serviço novo: hoje, ou amanhã depois da hora de corte. */
function dataPadrao() {
  const hoje = util.hojeISO();
  return util.agoraMin() >= min(cfg().horaCorteAmanha || '17:00') ? util.addDias(hoje, 1) : hoje;
}

/** Primeiro slot livre do dia para os recursos escolhidos (hoje: a partir de agora), senão a abertura. */
function inicioPadrao(c) {
  const dur = duracaoDe(c);
  const slots = regras.reguaSlots(c.data, escolhidosDe(c), dur, { ignorarId: c.id || null });
  const apartir = c.data === util.hojeISO() ? util.arredondarMin(util.agoraMin(), cfg().slotMin || 30, 'cima') : 0;
  const aberto = slots.filter((s) => s.estado !== 'fechado' && min(s.hora) >= apartir);
  const livre = aberto.find((s) => s.estado === 'livre') || aberto.find((s) => s.estado === 'parcial');
  if (livre) return livre.hora;
  const horario = regras.horarioDoDia(c.data, c.setorId);
  return horario ? horario.de : '08:00';
}

/* ---- Calendário do mês (DIRECAO 3.4) ---- */

/** Duração em vigor: a escolhida entre as do tipo (4.14), senão a do intervalo ou a padrão. */
function duracaoEmVigor(c, estado) {
  const pedida = estado && Number(estado.duracaoMin);
  return pedida > 0 ? pedida : duracaoDe(c);
}

/** Candidato mínimo para regras.horariosLivres e regras.diasComVaga: o que já está fixo, e o rodízio escolhe o resto. */
function candidatoDeConsulta(c, estado) {
  return {
    id: c.id || null, tipoId: c.tipoId || null, setorId: c.setorId || null,
    veiculoId: c.veiculoId || null, equipeId: c.equipeId || null,
    responsaveis: (c.responsaveis || []).slice(), semCarroConfirmado: !!c.semCarroConfirmado,
    duracaoMin: duracaoEmVigor(c, estado)
  };
}

function opcoesDeConsulta(c, estado) {
  return { ignorarId: c.id || null, duracaoMin: duracaoEmVigor(c, estado), mostrarAssimMesmo: !!(estado && estado.mostrarAssimMesmo) };
}

const ROTULO_DIA = {
  vaga: 'com horário livre', sem_vaga: 'sem horário livre', fechado: 'fechado',
  passado: 'data passada', fora_janela: 'fora da janela de agendamento'
};

/** O mês que o calendário mostra: o guardado no estado, senão o da data escolhida, senão o de hoje. */
function mesDoEstado(c, estado) {
  const base = (estado && estado.mes) || c.data || util.hojeISO();
  return util.inicioMes(util.dataValida(base) ? base : util.hojeISO());
}

/**
 * Calendário do mês com os dias que têm vaga (3.4). Dia com vaga: tinta leve, número no acento e ponto.
 * Dia sem vaga, fechado, passado ou além da janela: só o número, sem círculo e sem clique, com o motivo no title.
 * @param {object} c candidato @param {object} estado guarda o mês visível
 * @param {{todosOsDias?:boolean, carga?:((iso:string)=>number)|null}} [opcoes] `todosOsDias` libera todo dia que ainda não
 *   passou (a tela Agendar e o "Trocar a data"); `carga` devolve quantos serviços o dia já tem, e vira `data-carga`
 */
function calendarioMesHTML(c, estado, opcoes = {}) {
  const mes = mesDoEstado(c, estado);
  const op = opcoes || {};
  /* Registro por período (manhã, tarde, dia todo) nunca disputa vaga: qualquer dia que não passou pode ser escolhido,
     inclusive dia fechado, que só avisa (DIRECAO-2 2.3). Só a hora exata precisa de horário livre. */
  const porPeriodo = !!op.todosOsDias || !!(c.periodo && c.periodo !== 'hora');
  const dias = regras.diasComVaga(mes, candidatoDeConsulta(c, estado), opcoesDeConsulta(c, estado)).map((item) => {
    if (!porPeriodo || item.estado === 'passado') return item;
    return Object.assign({}, item, { estado: 'vaga', motivo: item.estado === 'fechado' ? 'Dia marcado como fechado, o registro avisa' : null });
  });
  const hoje = util.hojeISO();
  const d = util.dataDe(mes);
  const rotulo = util.MESES[d.getMonth()] + ' de ' + d.getFullYear();
  const janela = regras.janelaDe(c.tipoId);
  const semAnterior = mes <= util.inicioMes(hoje);
  const semSeguinte = !(estado && estado.mostrarAssimMesmo) && util.addMeses(mes, 1) > util.inicioMes(janela.limite);
  const cabecalho = '<div class="cal-mes-cab">' +
    '<button type="button" class="btn-icone" data-acao="mes-anterior" aria-label="Mês anterior"' + (semAnterior ? ' disabled' : '') + '>' + icone('voltar', 20) + '</button>' +
    '<span class="cal-mes-rotulo" aria-live="polite">' + esc(rotulo) + '</span>' +
    '<button type="button" class="btn-icone" data-acao="mes-seguinte" aria-label="Mês seguinte"' + (semSeguinte ? ' disabled' : '') + '>' + icone('direita', 20) + '</button>' +
    '</div>';
  const semana = '<div class="cal-semana" aria-hidden="true">' + util.DIAS_ABR.slice(1).concat(util.DIAS_ABR[0]).map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>';
  let celulas = '';
  /* Semana começa na segunda, igual ao Calendário (Mês e Semana). */
  for (let i = 0; i < (util.diaSemana(mes) + 6) % 7; i++) celulas += '<div class="cal-celula"></div>';
  for (const item of dias) {
    const vaga = item.estado === 'vaga';
    const numero = util.dataDe(item.data).getDate();
    /* A tela Agendar troca o sentido do ponto: ele marca o dia que já tem serviço do carro ou da equipe escolhidos. */
    const carga = typeof op.carga === 'function' && item.estado !== 'passado' ? Number(op.carga(item.data)) || 0 : 0;
    const estadoDito = op.todosOsDias && vaga && !item.motivo ? '' : (item.motivo || ROTULO_DIA[item.estado] || '');
    const aria = [util.fmtDataExtensa(item.data), estadoDito, carga ? plural(carga, 'serviço já marcado', 'serviços já marcados') : ''].filter(Boolean).join(', ');
    const attrs = ['type="button"', 'class="cal-dia"', 'data-acao="escolher-dia"', 'data-valor="' + item.data + '"', 'data-estado="' + esc(item.estado) + '"'];
    if (!vaga) attrs.push('disabled');
    if (item.data === hoje) attrs.push('data-hoje');
    if (item.data === c.data) attrs.push('data-escolhido');
    if (carga) attrs.push('data-carga="' + carga + '"');
    if (vaga) attrs.push('aria-pressed="' + (item.data === c.data ? 'true' : 'false') + '"');
    if (item.data === hoje) attrs.push('aria-current="date"');
    if (item.motivo) attrs.push('title="' + esc(item.motivo) + '"');
    attrs.push('aria-label="' + esc(aria) + '"');
    celulas += '<div class="cal-celula"><button ' + attrs.join(' ') + '>' + numero + '</button></div>';
  }
  /* Mês inteiro sem vaga: em vez de uma grade morta, a saída para o mês seguinte (DIRECAO-2, seção 7). */
  const semVaga = dias.length > 0 && !dias.some((item) => item.estado === 'vaga');
  const seguinte = util.dataDe(util.addMeses(mes, 1));
  const saida = semVaga && !semSeguinte
    ? '<div class="cal-sem-vaga"><p class="agendar-nota">' + esc('Nenhum horário livre em ' + util.MESES[d.getMonth()] + '.') + '</p>' +
      '<button type="button" class="btn btn-secundario btn-pq" data-acao="mes-seguinte">' + esc('Ver ' + util.MESES[seguinte.getMonth()]) + '</button></div>'
    : '';
  return '<div class="cal-mes">' + cabecalho + semana + '<div class="cal-dias" role="group" aria-label="Dias de ' + esc(rotulo) + '">' + celulas + '</div>' + saida + '</div>';
}

/* ---- Coluna de horários livres (DIRECAO 3.4 e 4.1) ---- */

/* Horários que já passaram não viram linha: em vez de encher a coluna de caixas mortas,
   viram uma nota única no fim. Todo o resto (ocupado, fora do horário, antecedência,
   janela, limite do dia) aparece com o motivo escrito do lado, que é o que o despacho usa. */
const CODIGO_SILENCIOSO = new Set(['data_passada']);

/**
 * Botão de horário livre. Com o gesto de confirmar (fluxo Agendar), o escolhido encolhe para 48,5 %
 * e o "Confirmar" desliza para o espaço aberto. Sem o gesto (formulário avançado e reagendar), o
 * toque já aplica a hora e o botão só fica marcado.
 */
function horarioLivreHTML(item, escolhido, acao, comGesto) {
  const hora = esc(item.hora);
  const aria = item.hora + ' às ' + item.horaFim;
  const dividido = escolhido && comGesto;
  let html = '<div class="horario-item"' + (dividido ? ' data-escolhido' : '') + '>' +
    '<button type="button" class="horario-livre" data-acao="' + esc(acao) + '" data-valor="' + hora + '"' +
    ' aria-pressed="' + (escolhido ? 'true' : 'false') + '" aria-label="' + esc(aria) + '">' + hora + '</button>';
  if (dividido) {
    html += '<button type="button" class="horario-confirmar" data-acao="confirmar-horario" data-valor="' + hora + '"' +
      ' aria-label="' + esc('Confirmar ' + aria) + '">' + icone('check', 18) + '<span>Confirmar</span></button>';
  }
  return html + '</div>';
}

function horarioFechadoHTML(item) {
  return '<div class="horario-fechado" data-codigo="' + esc(item.codigo || '') + '">' +
    '<span class="horario-fechado-hora">' + esc(item.hora) + '</span>' +
    '<span class="horario-fechado-motivo">' + esc(item.motivo || 'Indisponível') + '</span></div>';
}

function colunaVaziaHTML(titulo, texto, acoes) {
  return '<div class="horarios-vazio"><div class="horarios-vazio-titulo">' + esc(titulo) + '</div>' +
    '<p>' + esc(texto) + '</p>' + (acoes ? '<div class="horarios-acoes">' + acoes + '</div>' : '') + '</div>';
}

/**
 * Lista de horários do dia escolhido. Livre vira botão; indisponível vira caixa tracejada com o motivo do lado.
 * @param {object} c candidato @param {object} estado guarda horaProvisoria, duracaoMin e mostrarAssimMesmo
 * @param {{acao?:string, comGesto?:boolean}} [opcoes] acao é o data-acao do botão de horário livre
 */
function colunaHorariosHTML(c, estado, opcoes = {}) {
  const acao = opcoes.acao || 'escolher-slot';
  const comGesto = !!opcoes.comGesto;
  if (!c.data) return colunaVaziaHTML('Escolha o dia', 'Os horários livres aparecem aqui assim que você escolher um dia no calendário.');
  const fechado = regras.motivoDiaFechado(c.data, c.setorId);
  if (fechado) return colunaVaziaHTML(fechado.rotulo, fechado.texto);
  const lista = regras.horariosLivres(c.data, candidatoDeConsulta(c, estado), opcoesDeConsulta(c, estado));
  const visiveis = lista.filter((x) => !CODIGO_SILENCIOSO.has(x.codigo));
  const livres = lista.filter((x) => x.estado === 'livre');
  const passados = lista.length - visiveis.length;
  const escolhida = (estado && estado.horaProvisoria) || (comGesto ? '' : c.horaInicio);
  if (!visiveis.length) {
    const texto = passados ? 'Todos os horários deste dia já passaram.' : 'Nenhum horário para este dia.';
    return colunaVaziaHTML('Sem horário', texto);
  }
  const itens = visiveis.map((item) => (item.estado === 'livre'
    ? horarioLivreHTML(item, comGesto ? item.hora === escolhida : ehInicioEscolhido(c, item), acao, comGesto)
    : horarioFechadoHTML(item))).join('');
  const travados = visiveis.some((x) => x.codigo === 'antecedencia' || x.codigo === 'fora_janela');
  const notas = [];
  if (!livres.length) notas.push('Nenhum horário livre neste dia. Os motivos estão ao lado de cada horário.');
  if (passados) notas.push(plural(passados, 'horário já passou', 'horários já passaram') + ' e não aparecem na lista.');
  const rodape = travados && !(estado && estado.mostrarAssimMesmo)
    ? '<div class="horarios-acoes"><button type="button" class="btn btn-secundario btn-pq" data-acao="mostrar-assim-mesmo">Mostrar assim mesmo</button></div>'
    : '';
  /* No desktop a coluna rola por dentro, para o dia inteiro não empurrar a página; no celular a
     coluna é a tela, e uma rolagem dentro da outra atrapalha. */
  const rolagem = visiveis.length > 12 && !celular() ? ' data-rolagem' : '';
  return '<div class="horarios-lista" role="group" aria-label="Horários do dia"' + rolagem + '>' + itens + '</div>' +
    notas.map((n) => '<p class="agendar-nota">' + esc(n) + '</p>').join('') + rodape;
}

/** O horário livre é o início já escolhido no candidato (usado fora do gesto de confirmar). */
function ehInicioEscolhido(c, item) {
  return !!c.horaInicio && c.horaInicio === item.hora;
}

/** Rola a coluna de horários até o escolhido, sem mover a página. */
function rolarHorarios(raiz) {
  if (!raiz) return;
  const lista = raiz.querySelector('.horarios-lista');
  const item = lista ? lista.querySelector('.horario-item[data-escolhido], .horario-livre[aria-pressed="true"]') : null;
  if (!lista || !item || !lista.hasAttribute('data-rolagem')) return;
  lista.scrollTop = Math.max(0, item.offsetTop - lista.clientHeight / 2);
}

/** Aplica a data escolhida no candidato, completando início e término quando ainda não existirem. */
function aplicarData(c, iso, estado) {
  c.data = iso;
  if (estado) { estado.horaProvisoria = ''; estado.mes = util.inicioMes(iso); }
  if (!c.horaInicio) c.horaInicio = inicioPadrao(c);
  if (!c.horaFim) c.horaFim = fimPorDuracao(c.horaInicio, duracaoEmVigor(c, estado));
}

/**
 * Calendário do mês numa folha, por onde o formulário avançado troca a data (DIRECAO 5.3).
 * Não serve para quem já está dentro de uma folha: só existe uma por vez.
 * @param {object} c candidato @param {object} estado @param {() => void} aoEscolher chamado depois de aplicar a data
 */
function abrirCalendarioMes(c, estado, aoEscolher) {
  const { el, fechar } = ui.abrirSheet({ titulo: 'Escolher a data', corpo: '<div data-parte="calendario">' + calendarioMesHTML(c, estado) + '</div>' });
  const atualizar = () => {
    const caixa = el.querySelector('[data-parte="calendario"]');
    if (caixa) caixa.innerHTML = calendarioMesHTML(c, estado);
  };
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao === 'mes-anterior' || acao === 'mes-seguinte') { tratarAcaoQuando(acao, alvo, c, estado); atualizar(); return; }
    if (acao !== 'escolher-dia') return;
    tratarAcaoQuando(acao, alvo, c, estado);
    fechar();
    if (typeof aoEscolher === 'function') aoEscolher();
  });
}

function controlesHorarioHTML(c, prefixo) {
  return '<div class="horario-controles">' +
    ui.campo({ id: prefixo + '-hini', rotulo: 'Início', tipo: 'time', valor: c.horaInicio || '', atributos: 'data-campo="horaInicio" step="300"' }) +
    ui.campo({ id: prefixo + '-hfim', rotulo: 'Término', tipo: 'time', valor: c.horaFim || '', atributos: 'data-campo="horaFim" step="300"' }) +
    '<button type="button" class="btn btn-secundario" data-acao="ajustar-fim" data-valor="-30" aria-label="Encurtar 30 minutos">-30</button>' +
    '<button type="button" class="btn btn-secundario" data-acao="ajustar-fim" data-valor="30" aria-label="Alongar 30 minutos">+30</button>' +
    '<button type="button" class="btn btn-secundario" data-acao="primeiro-livre">' + icone('relogio', 16) + '<span>Primeiro horário livre</span></button>' +
    '</div>';
}

function notaHorarioHTML(c) {
  if (!c.data) return '';
  const fechado = regras.motivoDiaFechado(c.data, c.setorId);
  if (fechado) return '<p class="horario-nota" data-tom="alerta">' + esc(fechado.texto) + '</p>';
  /* Duas faixas no mesmo dia querem dizer que o vão entre elas é o almoço (DIRECAO 5.2). */
  const faixas = regras.faixasDoDia(c.data, c.setorId);
  const texto = faixas.map((f) => f.de + ' às ' + f.ate).join(' e das ');
  const cabe = !c.horaInicio || !c.horaFim || faixas.some((f) => min(c.horaInicio) >= min(f.de) && min(c.horaFim) <= min(f.ate));
  return '<p class="horario-nota"' + (cabe ? '' : ' data-tom="alerta"') + '>Loja aberta das ' + esc(texto) +
    (cabe ? '' : '. O horário escolhido fica fora do funcionamento') + '</p>';
}

/** Aviso de duração muito acima ou abaixo do padrão do tipo (8.2). */
function avisoDuracao(c) {
  const tipo = c.tipoId ? dados.tipoPorId(c.tipoId) : null;
  if (!tipo || !tipo.duracaoPadraoMin || !c.horaInicio || !c.horaFim) return '';
  const dur = min(c.horaFim) - min(c.horaInicio);
  if (dur <= 0) return '';
  if (dur > tipo.duracaoPadraoMin * 2 || dur < tipo.duracaoPadraoMin / 2) {
    return 'Duração de ' + util.fmtDuracao(dur) + '. O padrão de ' + tipo.nome + ' é ' + util.fmtDuracao(tipo.duracaoPadraoMin);
  }
  return '';
}

/**
 * Escolher hora na coluna, no relógio ou pelo "primeiro livre" quer dizer hora exata: o registro deixa de ser
 * aproximado e passa a valer para o conflito (DIRECAO-2 2.2). Vale para o formulário avançado e para o Registrar.
 */
function marcarHoraExata(c) {
  if (!c) return;
  c.periodo = 'hora';
  c.horaAproximada = false;
}

/**
 * Ações comuns de data e horário. Devolve true quando tratou; quem chama re-renderiza.
 * @param {string} acao @param {HTMLElement} el @param {object} c candidato @param {object} [estado] guarda mês, hora provisória e "mostrar assim mesmo"
 */
function tratarAcaoQuando(acao, el, c, estado) {
  const valor = el.getAttribute('data-valor');
  const dur = duracaoEmVigor(c, estado);
  switch (acao) {
    case 'escolher-data':
    case 'escolher-dia':
      aplicarData(c, valor, estado);
      return true;
    case 'mes-anterior':
      if (estado) estado.mes = util.addMeses(mesDoEstado(c, estado), -1);
      return true;
    case 'mes-seguinte':
      if (estado) estado.mes = util.addMeses(mesDoEstado(c, estado), 1);
      return true;
    case 'mostrar-assim-mesmo':
      if (estado) estado.mostrarAssimMesmo = true;
      return true;
    case 'escolher-slot':
      c.horaInicio = valor;
      c.horaFim = fimPorDuracao(valor, dur);
      marcarHoraExata(c);
      return true;
    case 'ajustar-fim': {
      const minimo = min(c.horaInicio || '00:00') + 15;
      c.horaFim = util.minParaHora(util.clamp(min(c.horaFim || c.horaInicio) + Number(valor), minimo, 23 * 60 + 59));
      marcarHoraExata(c);
      return true;
    }
    case 'primeiro-livre': {
      const s = regras.sugerirHorarios(c, { maxOpcoes: 1, ignorarId: c.id || null })[0];
      if (!s) { ui.toast('Sem horário livre nos próximos 7 dias para esses recursos', 'info'); return true; }
      c.data = s.data; c.horaInicio = s.horaInicio; c.horaFim = s.horaFim;
      marcarHoraExata(c);
      return true;
    }
    default:
      return false;
  }
}

/** Campos comuns de data e horário (evento change). Devolve true quando tratou. */
function tratarCampoQuando(campo, valor, c) {
  if (campo === 'dataCalendario') {
    if (!valor) return false;
    c.data = valor;
    if (!c.horaInicio) c.horaInicio = inicioPadrao(c);
    if (!c.horaFim) c.horaFim = fimPorDuracao(c.horaInicio, duracaoDe(c));
    return true;
  }
  if (campo === 'horaInicio') {
    if (!valor) return false;
    const dur = duracaoDe(c);
    c.horaInicio = valor;
    c.horaFim = fimPorDuracao(valor, dur);
    marcarHoraExata(c);
    return true;
  }
  if (campo === 'horaFim') {
    if (!valor) return false;
    c.horaFim = valor;
    marcarHoraExata(c);
    return true;
  }
  return false;
}

function atualizarInputsHorario(raiz, c) {
  const ini = raiz.querySelector('[data-campo="horaInicio"]');
  const fim = raiz.querySelector('[data-campo="horaFim"]');
  if (ini && ini.value !== c.horaInicio) ini.value = c.horaInicio || '';
  if (fim && fim.value !== c.horaFim) fim.value = c.horaFim || '';
}

/* ================================================================== */
/* Faixa de conflito (8.1), compartilhada                              */
/* ================================================================== */

/**
 * Calcula conflitos, alternativas e a decisão de gravação de um candidato.
 * @returns {{conflitos:object[], alternativas:object[], sev:string|null, decisao:object, coberto:boolean}}
 */
function analisarConflitos(c, u, textos, original) {
  const valido = c.data && c.horaInicio && c.horaFim && min(c.horaFim) > min(c.horaInicio);
  const conflitos = valido ? regras.detectarConflitos(c, { ignorarId: c.id || null }) : [];
  const alternativas = conflitos.length ? regras.alternativas(c, conflitos) : [];
  const decisao = decidirGravacao(conflitos, u, textos, original, c);
  const sev = regras.severidadeMaxima(conflitos);
  return { conflitos, alternativas, sev, decisao, coberto: sev === 'conflito' && conflitoJaCoberto(original, c) };
}

function faixaConflitoHTML(analise, u, textos) {
  const { conflitos, alternativas, sev, decisao, coberto } = analise;
  if (!conflitos.length) return '';
  const titulo = sev === 'bloqueio' ? 'Carro indisponível' : sev === 'conflito' ? 'Conflito neste horário' : 'Atenção';
  const linhas = conflitos.map((c, i) => {
    const chips = alternativas.filter((alt) => alt.conflitoIndice === i)
      .map((alt) => '<button type="button" class="chip chip-escolha" data-acao="aplicar-alternativa" data-valor="' + esc(alt.id) + '">' + esc(alt.rotulo) + '</button>').join('');
    return linhaConflitoHTML(c, chips);
  }).join('');
  let campo = '';
  if (sev === 'conflito' && !coberto) {
    if (decisao.modo === 'justificar') {
      campo = ui.campo({ id: 'conflito-justificativa', rotulo: 'Justificativa', multilinha: true, valor: textos.justificativa || '', atributos: 'data-campo="justificativa" rows="2" placeholder="Por que gravar mesmo em conflito"' });
    } else if (decisao.modo === 'pedir' && decisao.pedidoPendente) {
      campo = '<p class="faixa-conflito-espera">Já existe um pedido pendente para este recurso neste horário</p>';
    } else if (decisao.modo === 'pedir') {
      campo = ui.campo({ id: 'conflito-pedido', rotulo: 'Motivo do pedido', multilinha: true, valor: textos.pedido || '', atributos: 'data-campo="pedido" rows="2" placeholder="Explique à gerência por que precisa deste horário"' });
    } else {
      campo = '<p class="faixa-conflito-espera">Escolha outro horário ou recurso, ou peça à gestão para gravar</p>';
    }
  } else if (coberto) {
    campo = '<p class="faixa-conflito-espera">Conflito já justificado ou liberado anteriormente</p>';
  }
  return '<section class="faixa-conflito" data-severidade="' + esc(sev) + '" tabindex="-1" aria-label="' + esc(titulo) + '">' +
    '<div class="faixa-conflito-titulo">' + icone(sev === 'aviso' ? 'info' : 'alerta', 18) + '<span>' + esc(titulo) + '</span></div>' + linhas + campo + '</section>';
}

/** Troca o conteúdo do contêiner da faixa com a transição de saída de 200 ms. */
function trocarFaixa(container, html) {
  if (!container) return;
  if (!html) {
    const atual = container.querySelector('.faixa-conflito');
    if (!atual) { container.innerHTML = ''; return; }
    atual.classList.add('saindo');
    setTimeout(() => { if (atual.parentNode === container) container.innerHTML = ''; }, 200);
    return;
  }
  const foco = document.activeElement && container.contains(document.activeElement) ? document.activeElement.getAttribute('data-campo') : null;
  container.innerHTML = html;
  if (foco) {
    const de = container.querySelector('[data-campo="' + foco + '"]');
    if (de) { de.focus(); try { de.setSelectionRange(de.value.length, de.value.length); } catch (e) { /* ignora */ } }
  }
}

/** Resumo de um conflito para o rodapé: "Fiorino ocupada neste horário". */
function resumoConflito(conflitos) {
  const grave = conflitos.find((c) => c.severidade === 'conflito') || conflitos[0];
  if (!grave) return '';
  if (grave.recurso === 'horario') return grave.comTexto;
  return grave.rotulo + (grave.recurso === 'pessoa' ? ' ocupado' : ' ocupada') + ' neste horário';
}

/* ================================================================== */
/* Formulário de serviço (8.1 a 8.3, 8.6)                              */
/* ================================================================== */

let formAtivo = null;

function criarEstadoForm(original, query, chave) {
  const origem = !original && query.origem ? servico(query.origem) : null;
  const base = original || origem;
  const c = {
    id: original ? original.id : null,
    tipoId: base ? base.tipoId : (query.tipo || null),
    /* Campos da v3 (DIRECAO-2 2.2). O formulário avançado não os edita, mas precisa carregá-los para não
       apagá-los ao salvar um registro que veio do Registrar ou do grupo. */
    tipoLivre: base ? base.tipoLivre || '' : '',
    periodo: base && dados.PERIODOS[base.periodo] ? base.periodo : 'hora',
    clienteNome: base ? base.clienteNome || '' : '',
    localTexto: base ? base.localTexto || '' : '',
    veiculoTexto: base ? base.veiculoTexto || '' : '',
    origem: base ? base.origem || ORIGEM_PADRAO : ORIGEM_PADRAO,
    setorId: base ? base.setorId : null,
    data: original ? original.data : (origem ? (query.data || '') : (query.data || dataPadrao())),
    horaInicio: original ? original.horaInicio : (query.inicio || ''),
    horaFim: original ? original.horaFim : (query.fim || ''),
    clienteId: base ? base.clienteId : (query.cliente || null),
    endereco: base ? snapshotEndereco(base.endereco) : null,
    enderecoAConfirmar: base ? !!base.enderecoAConfirmar : false,
    responsaveis: base ? (base.responsaveis || []).slice() : (query.resp ? [query.resp] : []),
    equipeId: base ? base.equipeId || null : (query.equipe || null),
    veiculoId: base ? base.veiculoId || null : (query.veiculo || null),
    semCarroConfirmado: base ? !!base.semCarroConfirmado : false,
    obs: base ? base.obs || '' : '',
    origemId: origem ? origem.id : null
  };
  const tipo = c.tipoId ? dados.tipoPorId(c.tipoId) : null;
  if (!tipo) c.tipoId = null;
  if (tipo && !c.setorId) c.setorId = tipo.setorPadrao;
  if (!original && c.clienteId) {
    const cli = dados.clientePorId(c.clienteId);
    if (!cli) c.clienteId = null;
    else if (!c.endereco && cli.enderecos && cli.enderecos[0]) c.endereco = snapshotEndereco(cli.enderecos[0]);
  }
  if (!original && !origem && c.equipeId) {
    const eq = dados.equipePorId(c.equipeId);
    if (eq) c.responsaveis = unicos(c.responsaveis.concat(eq.membros || []));
    else c.equipeId = null;
  }
  if (!original && c.data && !c.horaInicio) c.horaInicio = inicioPadrao(c);
  if (c.horaInicio && !c.horaFim) c.horaFim = fimPorDuracao(c.horaInicio, duracaoDe({ tipoId: c.tipoId }));
  return {
    chave, editando: !!original, original, cand: c, tipoRecolhido: !!c.tipoId, carroAberto: !!c.veiculoId, maisPessoas: false,
    buscaCliente: '', criandoCliente: null, buscaPessoa: '', justificativa: '', pedido: '', erros: {}, alterado: false,
    focarData: !!origem, ultimasAlternativas: [],
    /* Estado dos componentes de "Quando" (mês visível, hora em confirmação, liberar antecedência e janela). */
    mes: util.inicioMes(c.data || util.hojeISO()), horaProvisoria: '', mostrarAssimMesmo: false, duracaoMin: 0
  };
}

function erroCampoHTML(f, campo) {
  const msg = f.erros[campo];
  return msg ? '<p class="msg-erro-campo" role="alert">' + icone('alerta', 14) + '<span>' + esc(msg) + '</span></p>' : '';
}

function avisoHTML(texto) {
  return texto ? '<p class="campo-aviso">' + icone('alerta', 14) + '<span>' + esc(texto) + '</span></p>' : '';
}

/* ---- Bloco 1: O quê ---- */

/** Setores em que o usuário pode agendar (2.3): todos com verTudo, senão os dele. */
const setoresDoUsuario = (u) => dados.setoresVisiveis(u).map((s) => s.id);

/** Quem não tem verTudo só grava nos seus setores; ao editar, o setor original em que já está alocado continua valendo. */
function setorPermitido(setorId, u, original) {
  if (!u || dados.pode('verTudo', u)) return true;
  if (original && original.setorId === setorId) return true;
  return setoresDoUsuario(u).includes(setorId);
}

/** Tipos ativos oferecidos no formulário: sem verTudo, só os do setor do usuário (mais o tipo já gravado, ao editar). */
function gruposDeTipos(u, tipoAtualId) {
  const restrito = !!u && !dados.pode('verTudo', u);
  const permitidos = restrito ? new Set(setoresDoUsuario(u)) : null;
  /* Tipo sem setor ("Loja", DIRECAO-2 2.5) é interno, não secreto: aparece para todo mundo que pode criar. */
  let tipos = dados.tiposAtivos().filter((t) => !permitidos || !t.setorPadrao || permitidos.has(t.setorPadrao));
  if (tipoAtualId && !tipos.some((t) => t.id === tipoAtualId)) {
    const atual = dados.tipoPorId(tipoAtualId);
    if (atual) tipos = tipos.concat(atual);
  }
  const meus = new Set((u && u.setores) || []);
  const ordem = dados.SETORES.map((s) => s.id).sort((x, y) => Number(meus.has(y)) - Number(meus.has(x)));
  const grupos = [];
  for (const setorId of ordem) {
    const lista = tipos.filter((t) => t.setorPadrao === setorId);
    if (lista.length) grupos.push([setorId, lista]);
  }
  const semSetor = tipos.filter((t) => !ordem.includes(t.setorPadrao));
  if (semSetor.length) grupos.push(['outros', semSetor]);
  return grupos;
}

function blocoTipoHTML(f, u) {
  const c = f.cand;
  const tipo = c.tipoId ? dados.tipoPorId(c.tipoId) : null;
  let corpo;
  if (f.tipoRecolhido && tipo) {
    corpo = '<div class="form-bloco-recolhido">' + icone(tipo.icone, 22) + '<span>' + esc(tipo.nome) + '</span>' +
      '<button type="button" class="btn btn-secundario btn-pq" data-acao="trocar-tipo">Trocar</button></div>';
  } else {
    const grupos = gruposDeTipos(u, c.tipoId);
    if (!grupos.length) {
      corpo = avisoHTML('Nenhum tipo de serviço disponível nos seus setores. Fale com a gestão.');
    } else corpo = '<div class="chips-tipo" role="group" aria-label="Tipo de serviço">' + grupos.map(([setorId, lista]) =>
      '<div class="chips-grupo-titulo">' + esc(setorId === 'outros' ? 'Outros' : dados.setorPorId(setorId).nome) + '</div>' +
      lista.map((t) => {
        const ativo = c.tipoId === t.id;
        return '<button type="button" class="chip-escolha" data-acao="escolher-tipo" data-valor="' + esc(t.id) + '" aria-pressed="' + (ativo ? 'true' : 'false') + '"' + (ativo ? ' data-ativo' : '') + '>' +
          icone(t.icone, 18) + '<span>' + esc(t.nome) + '</span></button>';
      }).join('')
    ).join('') + '</div>';
  }
  let setor = '';
  if (c.tipoId || c.setorId) {
    const setorObj = c.setorId ? dados.setorPorId(c.setorId) : null;
    setor = dados.pode('verTudo', u)
      ? ui.campo({ id: 'f-setor', rotulo: 'Setor', valor: c.setorId || '', opcoes: dados.SETORES.map((s) => ({ valor: s.id, rotulo: s.nome })), atributos: 'data-campo="setorId"' })
      : '<div class="form-setor-texto">Setor: ' + esc(setorObj ? setorObj.nome : 'a definir') + '</div>';
    if (c.setorId && !setorPermitido(c.setorId, u, f.original)) setor += avisoHTML('Este setor está fora da sua visão. O serviço não apareceria na sua agenda.');
  }
  return '<div class="form-bloco-titulo"><span>O quê</span></div>' + corpo + erroCampoHTML(f, 'tipoId') + (setor ? '<div class="mt3">' + setor + erroCampoHTML(f, 'setorId') + '</div>' : '');
}

/* ---- Bloco 2: Para quem ---- */

function itemClienteHTML(cli) {
  const end = cli.enderecos && cli.enderecos[0] ? util.enderecoCurto(cli.enderecos[0]) : '';
  return '<button type="button" class="item item-toque" data-acao="escolher-cliente" data-id="' + esc(cli.id) + '">' +
    '<span class="item-icone">' + icone('usuario', 18) + '</span>' +
    '<span class="item-corpo"><span class="item-titulo">' + esc(cli.nome) + '</span><span class="item-sub">' + esc(util.telFmt(cli.telefone)) + (end ? ', ' + esc(end) : '') + '</span></span></button>';
}

function clienteNovoHTML(f) {
  const n = f.criandoCliente;
  return '<div class="cliente-novo">' +
    '<div class="campo-rotulo">Novo cliente</div>' +
    ui.campo({ id: 'f-novo-nome', rotulo: 'Nome', valor: n.nome, obrigatorio: true, atributos: 'data-campo="novo-nome" autocomplete="off"' }) +
    ui.campo({ id: 'f-novo-tel', rotulo: 'Telefone', tipo: 'tel', valor: n.telefone, obrigatorio: true, atributos: 'data-campo="novo-telefone" autocomplete="off" inputmode="tel"' }) +
    ui.campo({ id: 'f-novo-log', rotulo: 'Endereço', valor: n.logradouro, ajuda: 'Rua e número', atributos: 'data-campo="novo-logradouro" autocomplete="off"' }) +
    '<div class="linha-campos">' +
    ui.campo({ id: 'f-novo-bairro', rotulo: 'Bairro', valor: n.bairro, atributos: 'data-campo="novo-bairro" autocomplete="off"' }) +
    ui.campo({ id: 'f-novo-cidade', rotulo: 'Cidade', valor: n.cidade, atributos: 'data-campo="novo-cidade" autocomplete="off"' }) +
    '</div>' + erroCampoHTML(f, 'novoCliente') +
    '<div class="btn-grupo mt3"><button type="button" class="btn btn-primario btn-pq" data-acao="salvar-cliente">Salvar cliente</button>' +
    '<button type="button" class="btn btn-fantasma btn-pq" data-acao="cancelar-cliente-novo">Cancelar</button></div></div>';
}

function resultadosClienteHTML(f) {
  if (f.criandoCliente) return clienteNovoHTML(f);
  const texto = f.buscaCliente.trim();
  if (texto.length < 2) return '';
  const lista = dados.clientesPorTexto(texto, 8);
  const criar = '<button type="button" class="item item-toque item-criar" data-acao="criar-cliente">' +
    '<span class="item-icone">' + icone('mais', 18) + '</span><span class="item-corpo"><span class="item-titulo">Criar cliente: ' + esc(texto) + '</span></span></button>';
  return '<div class="busca-cliente-resultados">' + (lista.length ? lista.map(itemClienteHTML).join('') + criar : criar) + '</div>';
}

function enderecoHTML(f, cli) {
  const c = f.cand;
  const ends = cli.enderecos || [];
  const end = c.endereco || {};
  const chips = ends.length > 1
    ? '<div class="endereco-chips linha-chips" role="group" aria-label="Endereços do cliente">' + ends.map((e) => {
      const ativo = !!(c.endereco && c.endereco.id === e.id);
      return '<button type="button" class="chip-escolha" data-acao="escolher-endereco" data-id="' + esc(e.id) + '" aria-pressed="' + (ativo ? 'true' : 'false') + '"' + (ativo ? ' data-ativo' : '') + '>' +
        '<span class="chip-rotulo">' + esc(e.rotulo || 'Endereço') + '</span><span class="chip-motivo">' + esc(util.enderecoCurto(e)) + '</span></button>';
    }).join('') + '</div>'
    : '';
  const campos = '<div class="endereco-campos"' + (c.enderecoAConfirmar ? ' hidden' : '') + '>' +
    ui.campo({ id: 'f-end-log', rotulo: 'Endereço', valor: end.logradouro || '', ajuda: 'Rua e número', atributos: 'data-campo="end-logradouro" autocomplete="off"' }) +
    '<div class="linha-campos">' +
    ui.campo({ id: 'f-end-comp', rotulo: 'Complemento', valor: end.complemento || '', atributos: 'data-campo="end-complemento" autocomplete="off"' }) +
    ui.campo({ id: 'f-end-bairro', rotulo: 'Bairro', valor: end.bairro || '', atributos: 'data-campo="end-bairro" autocomplete="off"' }) +
    '</div><div class="linha-campos">' +
    ui.campo({ id: 'f-end-cidade', rotulo: 'Cidade', valor: end.cidade || '', atributos: 'data-campo="end-cidade" autocomplete="off"' }) +
    ui.campo({ id: 'f-end-ref', rotulo: 'Referência', valor: end.referencia || '', atributos: 'data-campo="end-referencia" autocomplete="off"' }) +
    '</div></div>';
  const marcar = '<label class="marcar"><input type="checkbox" data-campo="enderecoAConfirmar"' + (c.enderecoAConfirmar ? ' checked' : '') + '>' +
    '<span class="caixa-marcar" aria-hidden="true">' + icone('check', 16) + '</span><span>Confirmar endereço com o cliente depois</span></label>';
  const aviso = c.enderecoAConfirmar ? avisoHTML('O serviço nasce com endereço pendente e a rota fica desativada') : '';
  return '<div class="mt3">' + chips + campos + marcar + aviso + erroCampoHTML(f, 'endereco') + '</div>';
}

function blocoClienteHTML(f) {
  const c = f.cand;
  const cli = c.clienteId ? dados.clientePorId(c.clienteId) : null;
  let corpo;
  if (cli) {
    corpo = '<div class="busca-cliente-escolhido"><span class="item-icone">' + icone('usuario', 20) + '</span>' +
      '<div class="item-corpo"><div class="item-titulo">' + esc(cli.nome) + '</div><div class="item-sub">' + esc(util.telFmt(cli.telefone)) + '</div></div>' +
      '<button type="button" class="btn btn-secundario btn-pq" data-acao="trocar-cliente">Trocar</button></div>' + enderecoHTML(f, cli);
  } else {
    corpo = '<div class="busca-cliente"><div class="busca">' + icone('busca', 20, 'busca-icone') +
      '<input class="entrada" type="search" data-campo="busca-cliente" value="' + esc(f.buscaCliente) + '" placeholder="Nome ou telefone" autocomplete="off" aria-label="Buscar cliente por nome ou telefone" enterkeyhint="search"></div>' +
      '<div data-parte="resultados-cliente">' + resultadosClienteHTML(f) + '</div></div>' + erroCampoHTML(f, 'clienteId');
  }
  return '<div class="form-bloco-titulo"><span>Para quem</span></div>' + corpo;
}

/* ---- Bloco 3: Quando ---- */

/* A parte "regua" guarda o nome antigo da chave por onde atualizarForm troca o
   pedaço; o que ela desenha agora é a coluna de horários livres (DIRECAO 5.3). */
function horariosParteHTML(f) {
  const c = f.cand;
  return colunaHorariosHTML(c, f) + notaHorarioHTML(c) + avisoHTML(avisoDuracao(c));
}

function botaoDataHTML(c) {
  const rotulo = c.data ? util.fmtDataExtensa(c.data) : 'Escolher a data';
  return '<button type="button" class="btn btn-secundario" data-acao="abrir-mes" aria-label="' + esc('Data: ' + rotulo) + '">' +
    icone('calendario', 18) + '<span>' + esc(rotulo) + '</span></button>';
}

function blocoQuandoHTML(f) {
  const c = f.cand;
  const passada = c.data && c.data < util.hojeISO() ? avisoHTML('Data no passado') : '';
  const horario = c.data
    ? '<div class="campo-rotulo mt3">Horário</div><div data-parte="regua">' + horariosParteHTML(f) + '</div>' + controlesHorarioHTML(c, 'f') + erroCampoHTML(f, 'horario')
    : '<p class="form-bloco-espera">Escolha a data para ver os horários livres</p>';
  return '<div class="form-bloco-titulo"><span>Quando</span></div>' + botaoDataHTML(c) + erroCampoHTML(f, 'data') + passada + horario;
}

/* ---- Bloco 4: Quem vai e com o quê ---- */

function disponibilidadeDe(c) {
  return regras.disponibilidadeRecursos(c.data, c.horaInicio, c.horaFim, { ignorarId: c.id || null });
}

function equipesHTML(f, disp) {
  const c = f.cand;
  const chips = dados.equipesAtivas().map((e) => {
    const d = disp.equipes[e.id] || { estado: 'livre', comTexto: 'Livre' };
    const ativo = c.equipeId === e.id;
    const estadoTexto = d.estado === 'livre' ? 'Livre' : d.estado === 'ocupado' ? 'Ocupada: ' + d.comTexto : d.comTexto;
    return '<button type="button" class="chip-escolha" data-acao="escolher-equipe" data-id="' + esc(e.id) + '" aria-pressed="' + (ativo ? 'true' : 'false') + '"' +
      (ativo ? ' data-ativo' : '') + (d.estado !== 'livre' ? ' data-estado="' + esc(d.estado) + '"' : '') + '>' +
      '<span class="chip-rotulo">' + icone('usuarios', 16) + esc(e.apelido || e.nome) + '</span>' +
      '<span class="chip-motivo">' + esc(nomesCurtos(e.membros || []).join(', ')) + '. ' + esc(estadoTexto) + '</span></button>';
  }).join('');
  const equipe = c.equipeId ? dados.equipePorId(c.equipeId) : null;
  let sugestao = '';
  const notas = [];
  if (equipe) {
    const padrao = equipe.veiculoPadraoId ? dados.veiculoPorId(equipe.veiculoPadraoId) : null;
    if (padrao && padrao.ativo && c.veiculoId !== padrao.id) {
      if (!c.veiculoId) sugestao = '<button type="button" class="chip-escolha chip-sugerido" data-acao="aplicar-carro-sugerido" data-id="' + esc(padrao.id) + '">' + icone('caminhao', 16) + '<span>Sugerido: ' + esc(padrao.apelido || padrao.nome) + '</span></button>';
      notas.push('A ' + (padrao.apelido || padrao.nome) + ' costuma sair com a ' + (equipe.nome || equipe.apelido));
    }
    const fora = (equipe.membros || []).filter((m) => !(c.responsaveis || []).includes(m));
    if (fora.length) notas.push((equipe.nome || equipe.apelido) + ' sem ' + listarNomes(nomesCurtos(fora)));
  }
  return '<div class="campo"><span class="campo-rotulo">Equipe <span class="opcional">(opcional)</span></span>' +
    '<div class="chips-recurso" role="group" aria-label="Equipe">' + chips + sugestao + '</div>' +
    notas.map((n) => '<p class="form-nota">' + icone('info', 14) + '<span>' + esc(n) + '</span></p>').join('') + '</div>';
}

function linhaPessoaHTML(u, c, disp) {
  const d = disp.pessoas[u.id] || { estado: 'livre', comTexto: '' };
  const ativo = (c.responsaveis || []).includes(u.id);
  const turno = regras.estaDeServico(u, c.data, c.horaInicio) ? 'turno' : d.estado === 'folga' || regras.emFolga(u, c.data) ? 'folga' : 'fora';
  const turnoTexto = turno === 'turno' ? 'em turno' : turno === 'folga' ? 'folga' : 'fora de escala';
  const motivo = d.estado === 'ocupado' ? '<div class="pessoa-motivo">Ocupado: ' + esc(d.comTexto) + '</div>' : '';
  return '<button type="button" data-acao="alternar-pessoa" data-id="' + esc(u.id) + '" role="checkbox" aria-checked="' + (ativo ? 'true' : 'false') + '"' + (ativo ? ' data-ativo' : '') + '>' +
    ui.avatar(u) + '<div class="pessoa-corpo"><div class="pessoa-nome"><span>' + esc(u.nome) + '</span><span class="ponto-turno" data-turno="' + turno + '" aria-hidden="true"></span><span class="turno-texto">' + turnoTexto + '</span></div>' +
    '<div class="pessoa-cargo">' + esc(u.cargo || '') + '</div>' + motivo + '</div>' +
    '<span class="caixa-marcar"' + (ativo ? ' data-ativo' : '') + ' aria-hidden="true">' + icone('check', 16) + '</span></button>';
}

function listaPessoasHTML(f) {
  const c = f.cand;
  const disp = disponibilidadeDe(c);
  const todos = dados.usuariosAtivos();
  const campo = todos.filter((u) => u.campo);
  const doSetor = campo.filter((u) => (u.setores || []).includes(c.setorId));
  const outrosCampo = campo.filter((u) => !doSetor.includes(u));
  const demais = todos.filter((u) => !u.campo);
  const filtro = util.normalizar(f.buscaPessoa.trim());
  const filtrar = (lista) => (filtro ? lista.filter((u) => util.normalizar(u.nome).includes(filtro)) : lista);
  const grupo = (titulo, lista) => (lista.length ? '<div class="chips-grupo-titulo">' + esc(titulo) + '</div><div class="lista-pessoas">' + lista.map((u) => linhaPessoaHTML(u, c, disp)).join('') + '</div>' : '');
  const busca = campo.length > 8
    ? '<div class="busca">' + icone('busca', 20, 'busca-icone') + '<input class="entrada" type="search" data-campo="busca-pessoa" value="' + esc(f.buscaPessoa) + '" placeholder="Buscar pessoa" aria-label="Buscar pessoa" autocomplete="off"></div>'
    : '';
  const maisLista = f.maisPessoas ? filtrar(demais) : demais.filter((u) => (c.responsaveis || []).includes(u.id));
  const botaoMais = demais.length
    ? '<button type="button" class="btn btn-fantasma btn-pq lista-pessoas-mais" data-acao="mais-pessoas" aria-expanded="' + (f.maisPessoas ? 'true' : 'false') + '">' +
      icone(f.maisPessoas ? 'cima' : 'baixo', 16) + '<span>' + (f.maisPessoas ? 'Menos pessoas' : 'Mais pessoas') + '</span></button>'
    : '';
  return '<div class="campo"><span class="campo-rotulo">Responsáveis</span>' + busca +
    grupo(dados.setorPorId(c.setorId).nome, filtrar(doSetor)) + grupo('Outras pessoas de campo', filtrar(outrosCampo)) + grupo('Mais pessoas', maisLista) +
    botaoMais + erroCampoHTML(f, 'responsaveis') + '</div>';
}

function cartaoCarroHTML(v, d, ativo, acao) {
  const indisp = d.estado === 'indisponivel';
  let estado;
  if (d.estado === 'livre') estado = 'Livre';
  else if (d.estado === 'ocupado') estado = 'Ocupada: ' + d.comTexto + (d.livreApartirDe ? '. Livre a partir das ' + d.livreApartirDe : '');
  else if (indisp) estado = 'Indisponível: ' + d.comTexto;
  else estado = d.comTexto;
  return '<button type="button" class="cartao-carro ' + classeCarro(v) + '" data-acao="' + esc(acao) + '" data-id="' + esc(v.id) + '" aria-pressed="' + (ativo ? 'true' : 'false') + '"' +
    (ativo ? ' data-ativo' : '') + ' data-estado="' + esc(d.estado) + '"' + (indisp ? ' disabled aria-disabled="true"' : '') + '>' +
    '<span class="inicial">' + esc(String(v.inicial || '?').toUpperCase()) + '</span>' +
    '<div class="cartao-carro-corpo"><div class="cartao-carro-nome">' + esc(v.nome) + '</div>' +
    '<div class="cartao-carro-placa">' + esc(v.placa || '') + (v.tipo ? ', ' + esc(v.tipo) : '') + '</div>' +
    '<div class="cartao-carro-estado">' + esc(estado) + '</div></div></button>';
}

function carroHTML(f) {
  const c = f.cand;
  const tipo = c.tipoId ? dados.tipoPorId(c.tipoId) : null;
  const precisa = tipo ? tipo.precisaVeiculo : 'opcional';
  if (precisa !== 'sim' && !f.carroAberto && !c.veiculoId) {
    return '<div class="campo"><span class="campo-rotulo">Carro</span><div class="form-linha-carro"><span class="mudo">Sem carro</span>' +
      '<button type="button" class="btn btn-secundario btn-pq" data-acao="abrir-carros">Escolher carro</button></div></div>';
  }
  const disp = disponibilidadeDe(c);
  const cartoes = dados.veiculosAtivos().map((v) => cartaoCarroHTML(v, disp.veiculos[v.id] || { estado: 'livre', comTexto: 'Livre' }, c.veiculoId === v.id, 'escolher-carro')).join('');
  const aviso = precisa === 'sim' ? '<div class="form-aviso-carro">Este serviço precisa de carro</div>' : '';
  const semCarro = precisa === 'sim'
    ? '<label class="marcar"><input type="checkbox" data-campo="semCarroConfirmado"' + (c.semCarroConfirmado ? ' checked' : '') + '><span class="caixa-marcar" aria-hidden="true">' + icone('check', 16) + '</span><span>Sem carro desta vez</span></label>'
    : '<p class="campo-ajuda">Tocar no carro escolhido de novo tira o carro.</p>';
  return '<div class="campo"><span class="campo-rotulo">Carro</span>' + aviso + '<div role="group" aria-label="Carro">' + cartoes + '</div>' + semCarro + erroCampoHTML(f, 'veiculoId') + '</div>';
}

function blocoQuemHTML(f) {
  const c = f.cand;
  const titulo = '<div class="form-bloco-titulo"><span>Quem vai e com o quê</span></div>';
  if (!c.data || !c.horaInicio || !c.horaFim) return titulo + '<p class="form-bloco-espera">Escolha a data e o horário para ver quem está livre</p>';
  const disp = disponibilidadeDe(c);
  return titulo + equipesHTML(f, disp) + '<div data-parte="lista-pessoas">' + listaPessoasHTML(f) + '</div><div data-parte="carro">' + carroHTML(f) + '</div>';
}

/* ---- Bloco 5, faixa e rodapé ---- */

function blocoObsHTML(f) {
  return '<div class="form-bloco-titulo"><span>Observações</span></div>' +
    ui.campo({ id: 'f-obs', rotulo: 'Acesso, elevador, portaria, produto', multilinha: true, valor: f.cand.obs, atributos: 'data-campo="obs" rows="3"' });
}

function avisosForm(f, analise) {
  const c = f.cand;
  const avisos = analise.conflitos.filter((k) => k.severidade === 'aviso').map((k) => textoConflito(k));
  if (c.enderecoAConfirmar) avisos.push('Endereço a confirmar');
  const dur = avisoDuracao(c);
  if (dur) avisos.push(dur);
  const equipe = c.equipeId ? dados.equipePorId(c.equipeId) : null;
  if (equipe && equipe.veiculoPadraoId && c.veiculoId && c.veiculoId !== equipe.veiculoPadraoId) {
    const padrao = dados.veiculoPorId(equipe.veiculoPadraoId);
    if (padrao) avisos.push('A ' + (padrao.apelido || padrao.nome) + ' costuma sair com a ' + (equipe.nome || equipe.apelido));
  }
  return unicos(avisos);
}

function resumoGravacao(c) {
  const d = util.dataDe(c.data);
  const quando = c.periodo && c.periodo !== 'hora' && dados.PERIODOS[c.periodo]
    ? dados.PERIODOS[c.periodo].curto
    : util.fmtIntervalo(c.horaInicio, c.horaFim);
  const partes = [dados.nomeDoServico(c), util.DIAS_ABR[d.getDay()] + ' ' + d.getDate(), quando];
  const veiculo = c.veiculoId ? dados.veiculoPorId(c.veiculoId) : null;
  if (veiculo) partes.push(veiculo.apelido || veiculo.nome);
  else if (c.semCarroConfirmado) partes.push('sem carro');
  const nomes = listarNomes(nomesCurtos(pessoasDe(c)));
  if (nomes) partes.push(nomes);
  return partes.join(', ');
}

function calcularForm(f, u) {
  const c = f.cand;
  const tipo = c.tipoId ? dados.tipoPorId(c.tipoId) : null;
  const faltas = [];
  /* Mesma regra de salvarServico: o registro do colaborador (origem 'app' ou 'whatsapp') não exige cliente,
     endereço, responsáveis nem carro, então editá-lo aqui também não pode exigir (DIRECAO-2 2.1). */
  const despacho = ehDespacho(c.origem);
  if (despacho) {
    if (!tipo) faltas.push('Escolha o tipo de serviço');
    if (!c.clienteId) faltas.push('Escolha o cliente');
    else if (!c.enderecoAConfirmar && !(c.endereco && String(c.endereco.logradouro || '').trim())) faltas.push('Falta o endereço');
  } else if (!tipo && !String(c.tipoLivre || '').trim()) {
    faltas.push('Escreva o que vai ser feito');
  }
  if (!c.data) faltas.push('Escolha a data');
  if (!c.horaInicio || !c.horaFim) faltas.push('Escolha o horário');
  else if (min(c.horaFim) <= min(c.horaInicio)) faltas.push('O término precisa ser depois do início');
  if (despacho && !pessoasDe(c).length) faltas.push('Escolha ao menos uma pessoa');
  if (despacho && tipo && tipo.precisaVeiculo === 'sim' && !c.veiculoId && !c.semCarroConfirmado) faltas.push('Escolha o carro ou marque sem carro');
  const analise = analisarConflitos(c, u, { justificativa: f.justificativa, pedido: f.pedido }, f.original);
  const avisos = avisosForm(f, analise);
  let rotulo = f.editando ? 'Salvar' : 'Agendar';
  if (analise.sev === 'conflito' && !analise.coberto) {
    if (analise.decisao.modo === 'justificar') rotulo = 'Salvar com justificativa';
    else if (analise.decisao.modo === 'pedir') rotulo = 'Pedir liberação';
  }
  let resumo;
  let tom = '';
  if (faltas.length) { resumo = faltas[0]; }
  else if (analise.sev === 'bloqueio') { resumo = 'Carro indisponível: escolha outro carro ou horário'; tom = 'erro'; }
  else if (analise.sev === 'conflito' && !analise.coberto) { resumo = resumoConflito(analise.conflitos); tom = 'erro'; }
  else if (f.erros.conflito || f.erros.capacidade) { resumo = f.erros.conflito || f.erros.capacidade; tom = 'erro'; }
  else if (avisos.length) { resumo = avisos.join('. '); tom = 'aviso'; }
  else { resumo = resumoGravacao(c); tom = 'ok'; }
  const desativado = faltas.length > 0 || !!analise.decisao.erro;
  return Object.assign({ faltas, avisos, rotulo, resumo, tom, desativado }, analise);
}

function rodapeFormHTML(f, calc) {
  return '<div class="rodape-resumo"' + (calc.tom ? ' data-tom="' + calc.tom + '"' : '') + ' aria-live="polite">' + esc(calc.resumo) + '</div>' +
    '<button type="button" class="btn btn-fantasma" data-acao="cancelar-form">Cancelar</button>' +
    '<button type="button" class="btn btn-primario" data-acao="salvar-form"' + (calc.desativado ? ' disabled' : '') + '>' + esc(calc.rotulo) + '</button>';
}

function formHTML(f, u) {
  const calc = calcularForm(f, u);
  f.ultimasAlternativas = calc.alternativas;
  return '<div class="form-servico">' +
    '<section class="form-bloco" data-bloco="tipo">' + blocoTipoHTML(f, u) + '</section>' +
    '<section class="form-bloco" data-bloco="cliente">' + blocoClienteHTML(f) + '</section>' +
    '<section class="form-bloco" data-bloco="quando">' + blocoQuandoHTML(f) + '</section>' +
    '<section class="form-bloco" data-bloco="quem">' + blocoQuemHTML(f) + '</section>' +
    '<section class="form-bloco" data-bloco="obs">' + blocoObsHTML(f) + '</section>' +
    '<div data-bloco="faixa">' + faixaConflitoHTML(calc, u, f) + '</div>' +
    '</div><div class="rodape-form" data-bloco="rodape">' + rodapeFormHTML(f, calc) + '</div>';
}

/** Re-renderiza só as partes indicadas do formulário. */
function atualizarForm(raiz, f, u, partes) {
  const calc = calcularForm(f, u);
  f.ultimasAlternativas = calc.alternativas;
  const bloco = (nome) => raiz.querySelector('[data-bloco="' + nome + '"]');
  const parte = (nome) => raiz.querySelector('[data-parte="' + nome + '"]');
  const definir = (el, html) => { if (el) el.innerHTML = html; };
  const conjunto = new Set(partes);
  if (conjunto.has('tipo')) definir(bloco('tipo'), blocoTipoHTML(f, u));
  if (conjunto.has('cliente')) definir(bloco('cliente'), blocoClienteHTML(f));
  if (conjunto.has('resultados-cliente')) definir(parte('resultados-cliente'), resultadosClienteHTML(f));
  if (conjunto.has('quando')) { definir(bloco('quando'), blocoQuandoHTML(f)); rolarHorarios(raiz); }
  else if (conjunto.has('regua')) { definir(parte('regua'), horariosParteHTML(f)); rolarHorarios(raiz); }
  if (conjunto.has('horario')) atualizarInputsHorario(raiz, f.cand);
  if (conjunto.has('quem')) definir(bloco('quem'), blocoQuemHTML(f));
  else {
    if (conjunto.has('lista-pessoas')) definir(parte('lista-pessoas'), listaPessoasHTML(f));
    if (conjunto.has('carro')) definir(parte('carro'), carroHTML(f));
  }
  if (conjunto.has('faixa')) trocarFaixa(bloco('faixa'), faixaConflitoHTML(calc, u, f));
  if (conjunto.has('rodape')) definir(bloco('rodape'), rodapeFormHTML(f, calc));
}

const TUDO_DEPOIS_DO_HORARIO = ['regua', 'horario', 'quem', 'faixa', 'rodape'];

function alternarEquipe(c, id) {
  const eq = dados.equipePorId(id);
  const membros = eq ? eq.membros || [] : [];
  if (c.equipeId === id) {
    c.equipeId = null;
    c.responsaveis = (c.responsaveis || []).filter((r) => !membros.includes(r));
  } else {
    c.equipeId = id;
    c.responsaveis = unicos((c.responsaveis || []).concat(membros));
  }
}

function salvarClienteNovo(f, raiz, u) {
  const n = f.criandoCliente;
  const nome = String(n.nome || '').trim();
  const telefone = String(n.telefone || '').trim();
  if (!nome) { f.erros.novoCliente = 'Informe o nome do cliente'; atualizarForm(raiz, f, u, ['cliente']); return; }
  if (util.telDigitos(telefone).length < 8) { f.erros.novoCliente = 'Informe um telefone válido'; atualizarForm(raiz, f, u, ['cliente']); return; }
  const endereco = String(n.logradouro || '').trim()
    ? { id: util.uid('end'), rotulo: 'Principal', logradouro: n.logradouro.trim(), complemento: '', bairro: String(n.bairro || '').trim(), cidade: String(n.cidade || '').trim(), referencia: '' }
    : null;
  const cliente = repo.criar('clientes', { nome, telefone, enderecos: endereco ? [endereco] : [], obs: '', ativo: true });
  f.cand.clienteId = cliente.id;
  f.cand.endereco = endereco ? snapshotEndereco(endereco) : null;
  f.criandoCliente = null;
  f.buscaCliente = '';
  delete f.erros.novoCliente;
  f.alterado = true;
  ui.toast('Cliente criado');
  atualizarForm(raiz, f, u, ['cliente', 'rodape']);
  const foco = raiz.querySelector('[data-campo="end-logradouro"]');
  if (foco && !endereco) foco.focus();
}

function acaoForm(acao, el, f, u, raiz) {
  const c = f.cand;
  const id = el.getAttribute('data-id');
  const valor = el.getAttribute('data-valor');
  const mudou = () => { f.alterado = true; f.erros = {}; };
  if (acao === 'abrir-mes') {
    /* O formulário não é uma folha, então o calendário do mês pode abrir por cima dele (DIRECAO 5.3). */
    abrirCalendarioMes(c, f, () => { mudou(); atualizarForm(raiz, f, u, ['quando', 'quem', 'faixa', 'rodape']); });
    return;
  }
  if (tratarAcaoQuando(acao, el, c, f)) {
    mudou();
    atualizarForm(raiz, f, u, acao === 'escolher-slot' || acao === 'ajustar-fim' ? TUDO_DEPOIS_DO_HORARIO : ['quando', 'quem', 'faixa', 'rodape']);
    return;
  }
  switch (acao) {
    case 'escolher-tipo': {
      c.tipoId = valor;
      const tipo = dados.tipoPorId(valor);
      if (tipo) {
        c.setorId = tipo.setorPadrao;
        if (c.horaInicio) c.horaFim = fimPorDuracao(c.horaInicio, tipo.duracaoPadraoMin || cfg().duracaoPadraoMin);
        if (tipo.precisaVeiculo === 'sim') f.carroAberto = true;
      }
      f.tipoRecolhido = true;
      mudou();
      atualizarForm(raiz, f, u, ['tipo', 'quando', 'quem', 'faixa', 'rodape']);
      break;
    }
    case 'trocar-tipo':
      f.tipoRecolhido = false;
      atualizarForm(raiz, f, u, ['tipo']);
      { const primeiro = raiz.querySelector('[data-acao="escolher-tipo"][data-ativo]') || raiz.querySelector('[data-acao="escolher-tipo"]'); if (primeiro) primeiro.focus(); }
      break;
    case 'escolher-cliente': {
      const cli = dados.clientePorId(id);
      if (!cli) break;
      c.clienteId = cli.id;
      c.endereco = cli.enderecos && cli.enderecos[0] ? snapshotEndereco(cli.enderecos[0]) : null;
      f.buscaCliente = '';
      mudou();
      atualizarForm(raiz, f, u, ['cliente', 'rodape']);
      break;
    }
    case 'trocar-cliente':
      c.clienteId = null; c.endereco = null; f.criandoCliente = null; f.buscaCliente = '';
      mudou();
      atualizarForm(raiz, f, u, ['cliente', 'rodape']);
      { const busca = raiz.querySelector('[data-campo="busca-cliente"]'); if (busca) busca.focus(); }
      break;
    case 'criar-cliente': {
      const texto = f.buscaCliente.trim();
      const ehTelefone = util.telDigitos(texto).length >= 8 && !/[a-zA-ZÀ-ÿ]/.test(texto);
      f.criandoCliente = { nome: ehTelefone ? '' : texto, telefone: ehTelefone ? texto : '', logradouro: '', bairro: '', cidade: 'Itapema, SC' };
      atualizarForm(raiz, f, u, ['resultados-cliente']);
      { const foco = raiz.querySelector('[data-campo="' + (ehTelefone ? 'novo-nome' : 'novo-telefone') + '"]'); if (foco) foco.focus(); }
      break;
    }
    case 'cancelar-cliente-novo':
      f.criandoCliente = null;
      delete f.erros.novoCliente;
      atualizarForm(raiz, f, u, ['resultados-cliente']);
      break;
    case 'salvar-cliente':
      salvarClienteNovo(f, raiz, u);
      break;
    case 'escolher-endereco': {
      const cli = dados.clientePorId(c.clienteId);
      const end = cli ? (cli.enderecos || []).find((e) => e.id === id) : null;
      if (!end) break;
      c.endereco = snapshotEndereco(end);
      c.enderecoAConfirmar = false;
      mudou();
      atualizarForm(raiz, f, u, ['cliente', 'rodape']);
      break;
    }
    case 'escolher-equipe':
      alternarEquipe(c, id);
      mudou();
      atualizarForm(raiz, f, u, ['quem', 'faixa', 'rodape']);
      break;
    case 'aplicar-carro-sugerido':
      c.veiculoId = id; c.semCarroConfirmado = false; f.carroAberto = true;
      mudou();
      atualizarForm(raiz, f, u, ['quem', 'faixa', 'rodape']);
      break;
    case 'alternar-pessoa':
      c.responsaveis = (c.responsaveis || []).includes(id) ? c.responsaveis.filter((r) => r !== id) : unicos((c.responsaveis || []).concat(id));
      mudou();
      atualizarForm(raiz, f, u, ['quem', 'faixa', 'rodape']);
      break;
    case 'mais-pessoas':
      f.maisPessoas = !f.maisPessoas;
      atualizarForm(raiz, f, u, ['lista-pessoas']);
      break;
    case 'abrir-carros':
      f.carroAberto = true;
      atualizarForm(raiz, f, u, ['carro']);
      break;
    case 'escolher-carro':
      c.veiculoId = c.veiculoId === id ? null : id;
      if (c.veiculoId) c.semCarroConfirmado = false;
      mudou();
      atualizarForm(raiz, f, u, ['quem', 'faixa', 'rodape']);
      break;
    case 'aplicar-alternativa': {
      const alt = (f.ultimasAlternativas || []).find((x) => x.id === valor);
      if (!alt) break;
      Object.assign(c, alt.mudancas);
      if (alt.mudancas.veiculoId !== undefined) f.carroAberto = true;
      mudou();
      atualizarForm(raiz, f, u, ['quando', 'quem', 'faixa', 'rodape']);
      break;
    }
    case 'cancelar-form':
      cancelarForm(f);
      break;
    case 'salvar-form':
      salvarForm(f, u, raiz);
      break;
    default:
      break;
  }
}

const CAMPOS_DE_MUDANCA = new Set(['setorId', 'enderecoAConfirmar', 'dataCalendario', 'horaInicio', 'horaFim', 'semCarroConfirmado']);
const CAMPOS_ENDERECO = { 'end-logradouro': 'logradouro', 'end-complemento': 'complemento', 'end-bairro': 'bairro', 'end-cidade': 'cidade', 'end-referencia': 'referencia' };
const CAMPOS_NOVO_CLIENTE = { 'novo-nome': 'nome', 'novo-telefone': 'telefone', 'novo-logradouro': 'logradouro', 'novo-bairro': 'bairro', 'novo-cidade': 'cidade' };

function campoForm(el, evento, f, u, raiz) {
  const campo = el.getAttribute('data-campo');
  const ehMudanca = CAMPOS_DE_MUDANCA.has(campo);
  if (ehMudanca !== (evento === 'change')) return;
  const c = f.cand;
  const valor = el.type === 'checkbox' ? el.checked : el.value;
  const mudou = () => { f.alterado = true; f.erros = {}; };
  if (tratarCampoQuando(campo, valor, c)) {
    mudou();
    atualizarForm(raiz, f, u, campo === 'dataCalendario' ? ['quando', 'quem', 'faixa', 'rodape'] : ['regua', 'quem', 'faixa', 'rodape']);
    return;
  }
  if (CAMPOS_ENDERECO[campo]) {
    if (!c.endereco) c.endereco = snapshotEndereco({});
    c.endereco[CAMPOS_ENDERECO[campo]] = valor;
    f.alterado = true;
    f.recalcular(['rodape']);
    return;
  }
  if (CAMPOS_NOVO_CLIENTE[campo]) {
    if (f.criandoCliente) f.criandoCliente[CAMPOS_NOVO_CLIENTE[campo]] = valor;
    return;
  }
  switch (campo) {
    case 'setorId':
      c.setorId = valor; mudou();
      atualizarForm(raiz, f, u, ['regua', 'quem', 'faixa', 'rodape']);
      break;
    case 'busca-cliente':
      f.buscaCliente = valor;
      atualizarForm(raiz, f, u, ['resultados-cliente']);
      break;
    case 'enderecoAConfirmar':
      c.enderecoAConfirmar = !!valor; mudou();
      atualizarForm(raiz, f, u, ['cliente', 'rodape']);
      break;
    case 'busca-pessoa':
      f.buscaPessoa = valor;
      atualizarForm(raiz, f, u, ['lista-pessoas']);
      { const busca = raiz.querySelector('[data-campo="busca-pessoa"]'); if (busca) { busca.focus(); busca.setSelectionRange(valor.length, valor.length); } }
      break;
    case 'semCarroConfirmado':
      c.semCarroConfirmado = !!valor;
      if (valor) c.veiculoId = null;
      mudou();
      atualizarForm(raiz, f, u, ['quem', 'faixa', 'rodape']);
      break;
    case 'obs':
      c.obs = valor; f.alterado = true;
      break;
    case 'justificativa':
      f.justificativa = valor; f.recalcular(['rodape']);
      break;
    case 'pedido':
      f.pedido = valor; f.recalcular(['rodape']);
      break;
    default:
      break;
  }
}

async function cancelarForm(f) {
  if (f.alterado) {
    const ok = await ui.confirmar({ titulo: 'Descartar alterações?', texto: 'O que você preencheu neste serviço será perdido.', rotuloOk: 'Descartar', rotuloCancelar: 'Continuar editando', perigo: true });
    if (!ok) return;
  }
  formAtivo = null;
  ui.voltar();
}

async function salvarForm(f, u, raiz) {
  const calc = calcularForm(f, u);
  if (calc.desativado) { ui.toast(calc.resumo, 'erro'); return; }
  const c = f.cand;
  let regenerar = false;
  if (f.editando && c.tipoId !== f.original.tipoId) {
    const tipo = dados.tipoPorId(c.tipoId);
    const algumFeito = (f.original.checklist || []).some((k) => k.feito);
    if (tipo && !algumFeito && (tipo.checklist || []).length) {
      regenerar = await ui.confirmar({ titulo: 'Trocar o checklist?', texto: 'O tipo mudou para ' + tipo.nome + '. Quer substituir o checklist pelo modelo desse tipo?', rotuloOk: 'Substituir', rotuloCancelar: 'Manter' });
    }
  }
  const r = salvarServico(c, { id: c.id, justificativa: f.justificativa, pedirLiberacao: f.pedido, regenerarChecklist: regenerar });
  if (!r.ok) {
    f.erros = {};
    for (const e of r.erros) if (!f.erros[e.campo]) f.erros[e.campo] = e.mensagem;
    atualizarForm(raiz, f, u, ['tipo', 'cliente', 'quando', 'quem', 'faixa', 'rodape']);
    ui.toast(r.erros[0].mensagem, 'erro');
    return;
  }
  formAtivo = null;
  f.alterado = false;
  const modo = calc.decisao.modo;
  ui.toast(f.editando ? 'Serviço salvo' : modo === 'pedir' ? 'Agendado. Liberação pedida à gerência' : modo === 'justificar' ? 'Agendado com justificativa' : 'Serviço agendado');
  ui.irPara('#/servico/' + r.agendamento.id, { substituir: true });
}

/**
 * Formulário de serviço (8.1). Modo novo com pré-preenchimento pela query (3.1) ou edição por params.id.
 * @param {{params:{id?:string}, query:object, alvo:HTMLElement, usuario:object}} ctx
 */
export function telaFormulario(ctx) {
  const { params, alvo } = ctx;
  const query = ctx.query || {};
  const u = ctx.usuario || usuarioAtual();
  const original = params.id ? servico(params.id) : null;
  if (params.id && !original) { telaErro(alvo, 'Serviço não encontrado', 'Ele pode ter sido removido ou o endereço está errado.'); return; }
  if (original && !dados.visivel(original, u)) { telaErro(alvo, 'Serviço fora do seu setor', 'Você só vê os serviços dos seus setores ou em que está alocado.'); return; }
  if (original) {
    const acoes = regras.acoesDisponiveis(original, u);
    if (!acoes.editar) { telaErro(alvo, 'Este serviço não pode ser editado', regras.statusAtivo(original.status) ? 'Você não tem permissão para editar este serviço neste status.' : 'Serviço encerrado. Use "Duplicar para outra data".'); return; }
  } else if (!dados.pode('criarServico', u)) {
    telaErro(alvo, 'Você não pode criar serviços', 'Peça a um atendente ou à gestão.');
    return;
  }
  const chave = original ? 'editar:' + original.id + ':' + original.versao : 'novo:' + JSON.stringify(query);
  if (!formAtivo || formAtivo.chave !== chave) formAtivo = criarEstadoForm(original, query, chave);
  const f = formAtivo;
  ui.montarCabecalho({ voltar: true, titulo: f.editando ? 'Editar serviço' : 'Novo serviço', subtitulo: f.editando ? tituloServico(original) : undefined });
  ui.renderizar(alvo, formHTML(f, u), (raiz) => {
    f.recalcular = util.debounce((partes) => atualizarForm(raiz, f, u, partes), 200);
    ui.delegar(raiz, '[data-acao]', 'click', (acao, el) => {
      if (acao.startsWith('ui:')) return;
      acaoForm(acao, el, f, u, raiz);
    });
    ui.delegar(raiz, '[data-campo]', 'input', (acao, el) => campoForm(el, 'input', f, u, raiz));
    ui.delegar(raiz, '[data-campo]', 'change', (acao, el) => campoForm(el, 'change', f, u, raiz));
    rolarHorarios(raiz);
    if (query.foco === 'conflito') {
      const faixa = raiz.querySelector('.faixa-conflito');
      if (faixa) { faixa.scrollIntoView({ block: 'center' }); try { faixa.focus({ preventScroll: true }); } catch (e) { /* ignora */ } }
    } else if (f.focarData) {
      f.focarData = false;
      const botao = raiz.querySelector('[data-acao="abrir-mes"]');
      if (botao) { try { botao.focus({ preventScroll: true }); } catch (e) { /* ignora */ } }
    }
  });
}

/* ================================================================== */
/* Peças de escolha reaproveitadas (DIRECAO-2 3.3 e 3.5)               */
/* A grade de cartões de tipo, o rodízio de carro e equipe e a folha   */
/* de troca vieram do fluxo de quatro passos, que foi aposentado em    */
/* 22/09/2026: agora abrem sob demanda dentro da tela Registrar.       */
/* ================================================================== */

const ROTULO_CARRO_TIPO = { sim: 'precisa de carro', nao: 'sem carro', opcional: 'carro opcional' };

/** Resumo de um tipo para o cartão: "1 h 30, precisa de carro". */
function metaDoTipo(t) {
  return util.fmtDuracao(t.duracaoPadraoMin) + ', ' + (ROTULO_CARRO_TIPO[t.precisaVeiculo] || ROTULO_CARRO_TIPO.opcional);
}

/**
 * Cartão de tipo de serviço (DIRECAO 3.4 passo 1 e 3.6): faixa de 4 px na cor do setor no topo,
 * ícone, nome, duração e exigência de carro, e quantos itens tem o checklist.
 * Com `acao` vira botão de escolha; sem ela, um cartão com rodapé de ações (a tela Tipos).
 * @param {object} tipo @param {{acao?:string, ativo?:boolean, rodape?:string, interruptor?:string}} [opcoes]
 * @returns {string}
 */
export function cartaoTipoHTML(tipo, opcoes = {}) {
  const t = tipo || {};
  const cor = t.cor || t.setorPadrao || '';
  const classes = ['cartao-tipo'];
  if (cor) classes.push('setor-' + esc(cor));
  const itens = (t.checklist || []).length;
  const corpo = '<span class="cartao-tipo-icone">' + icone(t.icone || 'caixa', 24) + '</span>' +
    '<span class="cartao-tipo-nome">' + esc(t.nome || 'Serviço') + '</span>' +
    '<span class="cartao-tipo-meta">' + esc(metaDoTipo(t)) + '</span>' +
    '<span class="cartao-tipo-check">' + esc(itens ? plural(itens, 'item no checklist', 'itens no checklist') : 'Sem checklist') + '</span>';
  const attrs = ['class="' + classes.join(' ') + '"'];
  if (t.ativo === false) attrs.push('data-inativo');
  if (opcoes.ativo) attrs.push('data-ativo');
  if (opcoes.acao) {
    return '<button type="button" ' + attrs.join(' ') + ' data-acao="' + esc(opcoes.acao) + '" data-id="' + esc(t.id) + '"' +
      ' aria-pressed="' + (opcoes.ativo ? 'true' : 'false') + '">' + corpo + '</button>';
  }
  return '<div ' + attrs.join(' ') + '>' + (opcoes.interruptor || '') + corpo + (opcoes.rodape || '') + '</div>';
}

/**
 * Link interno do tipo, para colar no WhatsApp da equipe (DIRECAO 4.8). Desde a Direção 2 ele aponta para
 * #/registrar com o tipo já escolhido; os links antigos (#/agendar/:tipo) continuam valendo por redirecionamento.
 * @param {string} tipoId @returns {string}
 */
export function linkDoTipo(tipoId) {
  return location.origin + location.pathname + '#/registrar' + ui.montarQuery({ tipo: tipoId || '' });
}

/** "Fiorino e Entrega 01" a partir de uma escolha de recurso. */
function textoRecurso(escolha) {
  if (!escolha) return '';
  const veiculo = escolha.veiculoId ? dados.veiculoPorId(escolha.veiculoId) : null;
  const equipe = escolha.equipeId ? dados.equipePorId(escolha.equipeId) : null;
  const partes = [];
  if (veiculo) partes.push(veiculo.apelido || veiculo.nome);
  else if (escolha.semCarroConfirmado) partes.push('sem carro');
  if (equipe) partes.push(equipe.apelido || equipe.nome);
  else {
    const nomes = listarNomes(nomesCurtos(escolha.responsaveis || []));
    if (nomes) partes.push(nomes);
  }
  return listarNomes(partes);
}

/**
 * Linha do recurso alocado, acima da lista de horários (DIRECAO 3.4 e 4.7).
 * Só aparece quando há um horário em confirmação: é dele que o rodízio tira carro e equipe.
 */
function recursoEscolhidoHTML(e) {
  if (!e.cand.data) return '';
  if (!e.horaProvisoria) {
    return '<p class="agendar-nota">Carro e equipe entram pelo rodízio, com quem tiver menos serviços no dia escolhido.</p>';
  }
  const texto = textoRecurso(e.recursoSugerido) || 'a definir';
  return '<div class="agendar-recurso">' + icone('caminhao', 18) +
    '<span>Vai com <span class="agendar-recurso-nome">' + esc(texto) + '</span></span>' +
    '<button type="button" class="btn btn-secundario btn-pq" data-acao="trocar-recurso">Trocar</button></div>';
}

/** Chips de duração quando o tipo oferece mais de uma (DIRECAO 4.14). */
function duracoesHTML(e) {
  const lista = regras.duracoesDoTipo(e.cand.tipoId);
  if (lista.length < 2) return '';
  const atual = duracaoEmVigor(e.cand, e);
  return '<div class="agendar-duracoes" role="group" aria-label="Duração">' + lista.map((d) => {
    const ativo = d === atual;
    return '<button type="button" class="chip chip-escolha" data-acao="escolher-duracao" data-valor="' + d + '"' + (ativo ? ' data-ativo' : '') +
      ' aria-pressed="' + (ativo ? 'true' : 'false') + '">' + esc(util.fmtDuracao(d)) + '</button>';
  }).join('') + '</div>';
}

/** O intervalo em confirmação: dia escolhido mais a hora provisória. */
function intervaloProvisorio(e) {
  const c = e.cand;
  const hora = e.horaProvisoria || c.horaInicio;
  if (!c.data || !hora) return null;
  return { data: c.data, horaInicio: hora, horaFim: fimPorDuracao(hora, duracaoEmVigor(c, e)) };
}

/**
 * Escolhe carro e gente para o horário em confirmação (DIRECAO 4.7). O resultado fica em
 * `e.recursoSugerido` e só entra no candidato ao confirmar: enquanto isso, a coluna de horários
 * continua valendo para qualquer recurso livre, não só para o que o rodízio pegou.
 */
function aplicarRodizio(e) {
  const intervalo = intervaloProvisorio(e);
  if (!intervalo) { e.recursoSugerido = null; return; }
  if (e.recursoManual && e.recursoSugerido) return;
  const base = Object.assign({}, e.cand, intervalo, { veiculoId: null, equipeId: null, responsaveis: [], semCarroConfirmado: false });
  e.recursoSugerido = regras.escolherRecurso(base, {});
}

/** Passa a escolha de recurso para o candidato, na hora de confirmar o horário. */
function fixarRecurso(e) {
  const c = e.cand;
  const escolha = e.recursoSugerido;
  if (!escolha) return;
  c.veiculoId = escolha.veiculoId || null;
  c.equipeId = escolha.equipeId || null;
  c.responsaveis = (escolha.responsaveis || []).slice();
  c.semCarroConfirmado = !!escolha.semCarroConfirmado;
}

/** Volta o candidato ao estado sem recurso, para a coluna de horários não ficar presa a um carro. */
function soltarRecurso(e) {
  const c = e.cand;
  if (e.recursoManual) return;
  c.veiculoId = null;
  c.equipeId = null;
  c.responsaveis = [];
  c.semCarroConfirmado = false;
}

/** Folha de escolha manual de carro e equipe, aberta pelo botão "Trocar" do passo 2. */
function abrirTrocarRecurso(e, aoFechar) {
  const intervalo = intervaloProvisorio(e);
  if (!intervalo) return;
  const c = Object.assign({}, e.cand, intervalo, e.recursoSugerido || {});
  const corpo = () => {
    const disp = disponibilidadeDe(c);
    const carros = dados.veiculosAtivos()
      .map((v) => cartaoCarroHTML(v, disp.veiculos[v.id] || { estado: 'livre', comTexto: 'Livre' }, c.veiculoId === v.id, 'escolher-carro')).join('');
    /* Só as equipes do setor do tipo (uma Entrega não lista Decoração); a já escolhida nunca some. */
    const doSetor = (eq) => !c.setorId || !Array.isArray(eq.setores) || !eq.setores.length || eq.setores.includes(c.setorId) || eq.id === c.equipeId;
    const equipes = dados.equipesAtivas().filter(doSetor).map((eq) => {
      const d = disp.equipes[eq.id] || { estado: 'livre', comTexto: 'Livre' };
      const ativo = c.equipeId === eq.id;
      return '<button type="button" class="chip-escolha" data-acao="escolher-equipe" data-id="' + esc(eq.id) + '" aria-pressed="' + (ativo ? 'true' : 'false') + '"' +
        (ativo ? ' data-ativo' : '') + (d.estado !== 'livre' ? ' data-estado="' + esc(d.estado) + '"' : '') + '>' +
        '<span class="chip-rotulo">' + icone('usuarios', 16) + esc(eq.apelido || eq.nome) + '</span>' +
        '<span class="chip-motivo">' + esc(d.estado === 'livre' ? 'Livre' : d.comTexto) + '</span></button>';
    }).join('');
    return '<div class="campo"><span class="campo-rotulo">Carro</span><div role="group" aria-label="Carro">' + carros + '</div></div>' +
      '<div class="campo"><span class="campo-rotulo">Equipe</span><div class="chips-recurso" role="group" aria-label="Equipe">' + equipes + '</div></div>' +
      '<p class="msg-nota">Sem escolha manual, o rodízio pega quem tem menos serviços no dia.</p>';
  };
  const { el, fechar } = ui.abrirSheet({
    titulo: 'Trocar carro e equipe',
    corpo: '<div data-parte="recursos">' + corpo() + '</div>',
    rodape: '<button type="button" class="btn btn-fantasma" data-acao="voltar-rodizio">Deixar o rodízio escolher</button>' +
      '<button type="button" class="btn btn-primario" data-acao="aplicar-recurso">Usar estes</button>'
  });
  const atualizar = () => { const caixa = el.querySelector('[data-parte="recursos"]'); if (caixa) caixa.innerHTML = corpo(); };
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    const id = alvo.getAttribute('data-id');
    if (acao === 'escolher-carro') {
      c.veiculoId = c.veiculoId === id ? null : id;
      if (c.veiculoId) c.semCarroConfirmado = false;
      atualizar();
    } else if (acao === 'escolher-equipe') {
      alternarEquipe(c, id);
      atualizar();
    } else if (acao === 'voltar-rodizio') {
      e.recursoManual = false;
      aplicarRodizio(e);
      fechar();
      if (typeof aoFechar === 'function') aoFechar();
    } else if (acao === 'aplicar-recurso') {
      e.recursoManual = true;
      e.recursoSugerido = {
        veiculoId: c.veiculoId || null, equipeId: c.equipeId || null,
        responsaveis: (c.responsaveis || []).slice(), semCarroConfirmado: !!c.semCarroConfirmado
      };
      fechar();
      if (typeof aoFechar === 'function') aoFechar();
    }
  });
}

/* ================================================================== */
/* Agendar serviço (docs/redesign/GRUPO-DEZ-2026.md, seção 5, item 1)  */
/* A única porta de criação, na rota #/registrar. A tela é o modelo do */
/* grupo AGENDA GREEN, campo por campo e na mesma ordem: Data,         */
/* Cliente, Tipo de serviço, Local, Veículo, Equipe e Status. Só a     */
/* data e o tipo de serviço são obrigatórios. A mecânica de escolher   */
/* o dia é a do calendário do mês; o quando tem as sete formas que o   */
/* grupo escreve. Quem agenda nem sempre executa: a equipe é marcada   */
/* à mão e recebe o aviso com o "Ciente". A mesma tela edita um        */
/* serviço que já existe (?editar=id), no lugar do apagar e postar de  */
/* novo. O formulário avançado continua em #/servico/novo para o       */
/* despacho da loja.                                                   */
/* ================================================================== */

let registrarAtivo = null;

/** Depois desta hora o padrão da data é amanhã: quase tudo é postado na véspera, no fim da tarde (GRUPO-DEZ-2026 1.6). */
const CORTE_AMANHA_MIN = 15 * 60;
/** Quantos tipos entram nos chips de "mais usados". */
const MAX_TIPOS_CHIP = 6;
const DIAS_DE_HISTORICO = 60;
const MAX_SUGESTOES = 5;
/** Quantas pessoas aparecem em chip antes do "Ver todas". */
const MAX_PESSOAS_CHIP = 8;
/** Locais além do principal num mesmo serviço. */
const MAX_PARADAS = 6;
const HORA_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const ACOES_DO_CALENDARIO = new Set(['escolher-dia', 'mes-anterior', 'mes-seguinte', 'mostrar-assim-mesmo']);

/* ---- Preferências e rascunho ---- */

function prefsRegistrar(u) {
  const p = u ? dados.prefs(u.id) : {};
  return Object.assign({ rascunho: null }, (p && p.registrar) || {});
}

/** Grava só dentro da seção `registrar` das preferências; nenhum outro módulo escreve aqui. */
function salvarPrefRegistrar(u, mudancas) {
  if (!u) return;
  dados.salvarPrefs(u.id, { registrar: mudancas });
}

function rascunhoDe(e) {
  const c = e.cand;
  return {
    v: 2, data: c.data, quando: e.quando, horaMarcada: e.horaMarcada || '', horaDepois: e.horaDepois || '',
    tipoId: c.tipoId || null, tipoTexto: e.tipoTexto || '',
    clienteId: c.clienteId || null, clienteTexto: e.clienteTexto || '', localTexto: e.localTexto || '',
    paradas: (e.paradas || []).map((p) => ({ localTexto: p.localTexto || '', clienteNome: p.clienteNome || '', comCliente: !!p.comCliente })),
    carroModo: e.carroModo || '', veiculoId: c.veiculoId || null, caronaId: c.carona ? c.carona.veiculoId : null,
    responsaveis: (c.responsaveis || []).slice(), responsavelTexto: c.responsavelTexto || '',
    statusInicial: e.statusInicial, obs: c.obs || '', salvoEm: agora()
  };
}

/* Telefone que tranca no meio do preenchimento é a regra em quem agenda de pé, então o rascunho é gravado a cada
   alteração e restaurado ao voltar. Rascunho de dia que já passou não volta: viraria agendamento errado. Edição de um
   serviço que já existe não é rascunho. */
function guardarRascunho(e, u) {
  if (!u || e.editandoId) return;
  salvarPrefRegistrar(u, { rascunho: rascunhoDe(e) });
}

function limparRascunho(u) {
  salvarPrefRegistrar(u, { rascunho: null });
}

/* Só data e quando não são rascunho: são dois toques que se refazem em menos tempo do que se lê "Rascunho restaurado". */
function rascunhoTemSubstancia(r) {
  if (!r) return false;
  return !!(r.tipoId || (r.tipoTexto || '').trim() || r.clienteId || (r.clienteTexto || '').trim() ||
    (r.localTexto || '').trim() || (r.paradas || []).length || r.veiculoId || r.caronaId || r.carroModo === 'sem' ||
    r.semCarroConfirmado || (r.responsaveis || []).length || (r.responsavelTexto || '').trim() || (r.obs || '').trim());
}

/** Aceita o rascunho novo (v 2) e o da tela Registrar antiga, que guardava `periodo` e `horaInicio`. */
function aplicarRascunho(e, r) {
  if (!r || !r.data || r.data < util.hojeISO()) return false;
  const c = e.cand;
  c.data = r.data;
  e.mes = util.inicioMes(c.data);
  e.quando = dados.QUANDOS[r.quando] ? r.quando : dados.periodoParaQuando(r.periodo === 'hora' && !r.horaInicio ? 'dia' : r.periodo);
  const horaAntiga = HORA_HHMM.test(r.horaInicio || '') ? r.horaInicio : '';
  e.horaMarcada = HORA_HHMM.test(r.horaMarcada || '') ? r.horaMarcada : (e.quando === 'hora' ? horaAntiga : '');
  e.horaDepois = HORA_HHMM.test(r.horaDepois || '') ? r.horaDepois : '';
  const tipo = r.tipoId ? dados.tipoPorId(r.tipoId) : null;
  c.tipoId = tipo ? tipo.id : null;
  c.setorId = tipo ? tipo.setorPadrao : null;
  e.tipoTexto = r.tipoTexto || (tipo ? tipo.nome : '');
  const cli = r.clienteId ? dados.clientePorId(r.clienteId) : null;
  c.clienteId = cli ? cli.id : null;
  c.endereco = cli && cli.enderecos && cli.enderecos[0] ? snapshotEndereco(cli.enderecos[0]) : null;
  e.clienteTexto = r.clienteTexto || (cli ? cli.nome : '');
  e.localTexto = r.localTexto || '';
  e.paradas = (Array.isArray(r.paradas) ? r.paradas : []).slice(0, MAX_PARADAS)
    .map((p) => ({ localTexto: String((p && p.localTexto) || ''), clienteNome: String((p && p.clienteNome) || ''), comCliente: !!(p && (p.comCliente || p.clienteNome)) }));
  const veiculo = r.veiculoId ? dados.veiculoPorId(r.veiculoId) : null;
  const carona = r.caronaId ? dados.veiculoPorId(r.caronaId) : null;
  c.veiculoId = null;
  c.carona = null;
  c.semCarroConfirmado = false;
  c.veiculoTexto = '';
  e.carroModo = '';
  if (r.carroModo === 'carona' || carona) { e.carroModo = 'carona'; c.carona = carona ? { veiculoId: carona.id } : null; }
  else if (veiculo) { e.carroModo = 'carro'; c.veiculoId = veiculo.id; }
  else if (r.carroModo === 'sem' || r.semCarroConfirmado) { e.carroModo = 'sem'; c.semCarroConfirmado = true; }
  c.responsaveis = unicos((Array.isArray(r.responsaveis) ? r.responsaveis : []).filter((id) => { const p = dados.usuarioPorId(id); return !!p && p.ativo !== false; }));
  c.responsavelTexto = String(r.responsavelTexto || '');
  e.statusInicial = r.statusInicial === 'em_andamento' ? 'em_andamento' : 'agendado';
  e.statusTocado = e.statusInicial === 'em_andamento';
  c.obs = r.obs || '';
  e.obsAberta = !!c.obs;
  return true;
}

/* ---- Estado ---- */

/** Data padrão da tela: hoje, ou amanhã depois das 15h, que é quando o grupo passa a postar o dia seguinte. */
function dataPadraoAgendar() {
  const hoje = util.hojeISO();
  return util.agoraMin() >= CORTE_AMANHA_MIN ? util.addDias(hoje, 1) : hoje;
}

/**
 * Estado da tela Agendar. Reusa o candidato do formulário avançado (criarEstadoForm) e acrescenta o que é do modelo do
 * grupo: o quando em sete formas, as paradas, a carona, a sequência na rota e o status com que o serviço nasce.
 * Com `query.editar` a mesma tela edita um serviço que já existe, que é o que substitui o apagar e postar de novo.
 * Quem agenda não entra sozinho na equipe: despacho é a regra no grupo (GRUPO-DEZ-2026 1.3).
 */
function criarEstadoAgendar(query, chave, u, opcoes = {}) {
  const q = query || {};
  const original = q.editar ? servico(q.editar) : null;
  const e = criarEstadoForm(original, original ? {} : q, chave);
  const c = e.cand;
  e.query = q;
  e.editandoId = original ? original.id : null;
  if (original) {
    c.origem = original.origem || 'app';
    c.criadoPor = original.criadoPor || null;
    c.responsavelTexto = original.responsavelTexto || '';
    c.carona = original.carona && original.carona.veiculoId ? { veiculoId: original.carona.veiculoId } : null;
    c.depoisDeId = original.depoisDeId || null;
  } else {
    c.origem = 'app';
    c.criadoPor = u ? u.id : null;
    c.responsavelTexto = '';
    c.carona = null;
    c.depoisDeId = null;
    if (!q.data || !util.dataValida(q.data)) c.data = dataPadraoAgendar();
  }
  e.mes = util.inicioMes(c.data || util.hojeISO());
  const tipo = c.tipoId ? dados.tipoPorId(c.tipoId) : null;
  const cli = c.clienteId ? dados.clientePorId(c.clienteId) : null;
  e.tipoTexto = tipo ? tipo.nome : String(c.tipoLivre || '');
  e.clienteTexto = cli ? cli.nome : String(c.clienteNome || '');
  e.localTexto = c.endereco ? util.enderecoTexto(c.endereco) : String(c.localTexto || '');
  e.paradas = original
    ? (original.paradas || []).map((p) => ({ localTexto: p.localTexto || '', clienteNome: p.clienteNome || '', comCliente: !!p.clienteNome }))
    : [];
  /* O quando: no serviço que já existe, o que está gravado ("agora" de ontem é só uma hora marcada); no novo, dia todo,
     que é o que a linha da Data diz quando vem sem hora nenhuma. Link com hora (da grade) já abre em hora marcada. */
  e.quando = 'dia_todo';
  e.horaMarcada = '';
  e.horaDepois = '';
  if (original) {
    const gravado = dados.quandoDe(original);
    e.quando = gravado === 'agora' ? 'hora' : gravado;
    if (e.quando === 'hora') {
      e.horaMarcada = original.horaInicio || '';
      const dur = min(original.horaFim || '00:00') - min(original.horaInicio || '00:00');
      if (dur > 0) e.duracaoMin = dur;
    }
    if (e.quando === 'depois_das') e.horaDepois = original.horaInicio || '';
  } else if (q.inicio && HORA_HHMM.test(q.inicio)) {
    e.quando = 'hora';
    e.horaMarcada = q.inicio;
  }
  e.carroModo = c.carona ? 'carona' : c.veiculoId ? 'carro' : c.semCarroConfirmado ? 'sem' : (String(c.veiculoTexto || '').trim() ? 'texto' : '');
  e.calendarioAberto = false;
  e.horas = false;
  e.horaProvisoria = '';
  e.statusInicial = 'agendado';
  e.statusTocado = false;
  e.equipeBusca = '';
  e.equipeTodos = false;
  e.equipeLivreAberto = false;
  e.equipeLivreTexto = '';
  e.obsAberta = !!String(c.obs || '').trim();
  e.avisoGravacao = '';
  e.restaurado = false;
  /* "Escrever como no grupo" mora no estado da tela, não no rascunho: o que vale como rascunho é o que já virou campo. */
  e.textoGrupo = '';
  /* O FAB manda sempre a data do dia em que se tocou, então "só data" ainda é entrada em branco e o rascunho volta; o
     dia pedido pelo link é que vence. Link com tipo, cliente ou hora abre limpo, porque ali o pedido é outro. */
  if (!original && !opcoes.semRascunho) {
    const prefs = prefsRegistrar(u);
    const chaves = Object.keys(q);
    const soData = !chaves.length || (chaves.length === 1 && chaves[0] === 'data');
    if (soData && rascunhoTemSubstancia(prefs.rascunho) && aplicarRascunho(e, prefs.rascunho)) {
      e.restaurado = true;
      if (q.data && util.dataValida(q.data)) { c.data = q.data; e.mes = util.inicioMes(c.data); }
    }
  }
  aplicarQuando(e);
  return e;
}

/** A duração do serviço nesta tela: a escolhida nos chips, a do tipo cadastrado ou os 60 min de quem não tem tipo. Nunca sai das horas de um período. */
function duracaoServico(e) {
  const pedida = Number(e.duracaoMin);
  if (pedida > 0) return pedida;
  const tipo = e.cand.tipoId ? dados.tipoPorId(e.cand.tipoId) : null;
  return tipo && tipo.duracaoPadraoMin ? tipo.duracaoPadraoMin : DURACAO_SEM_TIPO_MIN;
}

const horaDoQuando = (e) => (e.quando === 'hora' ? e.horaMarcada : e.quando === 'depois_das' ? e.horaDepois : '');
/** O carro que dá a rota do dia: o que o serviço reserva ou o da carona. */
const carroDaRota = (e) => (e.cand.carona && e.cand.carona.veiculoId) || e.cand.veiculoId || null;

/** A rota do carro escolhido no dia escolhido, sem o próprio serviço quando ele está sendo editado. */
function rotaParaEncaixe(e) {
  const carro = carroDaRota(e);
  if (!carro || !e.cand.data) return [];
  return regras.rotaDoCarro(carro, e.cand.data).filter((t) => t.agendamento.id !== e.editandoId);
}

/**
 * O quando vira hora sem mentir (regras.horasDoQuando): a interface mostra "Primeiro horário", o dado guarda 08:00 e a
 * marca de hora aproximada, que faz o conflito avisar em vez de bloquear. "Agora" só existe na data de hoje, "Em
 * andamento" só nasce em serviço de hoje, e a sequência cai quando o carro ou o dia deixam de ter o serviço de antes.
 * Hora marcada e "depois das" sem a hora ainda dita ficam incompletos (o rodapé segura o botão), com as horas do dia
 * todo só para a disponibilidade de carro e gente ter um intervalo.
 * @returns {object|null} as horas aplicadas
 */
function aplicarQuando(e) {
  const c = e.cand;
  const hoje = util.hojeISO();
  if (!dados.QUANDOS[e.quando]) e.quando = 'dia_todo';
  if (e.quando === 'agora' && c.data !== hoje) e.quando = 'dia_todo';
  if (e.statusInicial === 'em_andamento' && c.data !== hoje) { e.statusInicial = 'agendado'; e.statusTocado = false; }
  let horas = c.data ? regras.horasDoQuando(c.data, e.quando, horaDoQuando(e), c.setorId, { duracaoMin: duracaoServico(e) }) : null;
  e.quandoIncompleto = !horas;
  if (!horas && c.data) horas = regras.horasDoQuando(c.data, 'dia_todo', null, c.setorId, {});
  c.quando = e.quando;
  if (horas) {
    c.periodo = dados.quandoParaPeriodo(e.quando);
    c.horaAproximada = e.quandoIncompleto ? true : horas.horaAproximada;
    c.horaInicio = horas.horaInicio;
    c.horaFim = horas.horaFim;
  }
  if (c.depoisDeId && !rotaParaEncaixe(e).some((t) => t.agendamento.id === c.depoisDeId)) c.depoisDeId = null;
  return horas;
}

/* ---- Textos ---- */

/** "terça", "sábado": o dia da semana como o grupo escreve, sem o "feira". */
const diaDaSemanaCurto = (iso) => util.DIAS_SEM[util.diaSemana(iso)].replace('-feira', '');

/**
 * O quando por extenso, para a linha de tradução da tela e para o detalhe: "primeiro horário, a partir das 08:00",
 * "manhã, das 08:00 às 12:00", "às 08:30, até 10:00", "depois das 17:30". Serve ao candidato e ao serviço gravado.
 * @param {object} a @param {{agora?:boolean}} [opcoes] `agora` mantém a palavra "agora" (só faz sentido enquanto se agenda)
 */
function textoDoQuando(a, opcoes = {}) {
  const q = dados.quandoDe(a);
  const ini = a.horaInicio || '';
  const fim = a.horaFim || '';
  if (q === 'agora' && opcoes.agora) return ini ? 'agora, ' + ini : 'agora';
  if (q === 'hora' || q === 'agora') return ini ? 'às ' + ini + (fim ? ', até ' + fim : '') : 'hora a marcar';
  if (q === 'depois_das') return ini ? 'depois das ' + ini : 'depois, hora a combinar';
  if (q === 'primeiro_horario') return 'primeiro horário' + (ini ? ', a partir das ' + ini : '');
  return dados.QUANDOS[q].curto + (ini && fim ? ', das ' + ini + ' às ' + fim : '');
}

/** "o Bongô", "a 02", "a Strada": carro que começa com número ou termina em "a" pede o artigo feminino, como em "carona na 02". */
const artigoDoCarro = (nome) => (/^\d/.test(String(nome || '')) || /a$/i.test(String(nome || '')) ? 'a ' : 'o ') + nome;
const nomeDoVeiculo = (v) => (v ? String(v.apelido || v.nome || '') : '');

/** A linha que diz o que vai ser gravado, para não haver surpresa depois: "Amanhã, quarta, 16/12, primeiro horário, a partir das 08:00". */
function traducaoHTML(e) {
  const c = e.cand;
  if (!c.data) return '<p class="registrar-traducao" data-parte="traducao">Escolha a data</p>';
  const hoje = util.hojeISO();
  const partes = [];
  if (c.data === hoje) partes.push('Hoje');
  else if (c.data === util.addDias(hoje, 1)) partes.push('Amanhã');
  partes.push(diaDaSemanaCurto(c.data), util.fmtData(c.data).slice(0, 5));
  if (e.quando === 'hora' && !e.horaMarcada) partes.push('escolha a hora');
  else if (e.quando === 'depois_das' && !e.horaDepois) partes.push('diga depois de que horas');
  else partes.push(textoDoQuando(c, { agora: true }));
  const fechado = regras.motivoDiaFechado(c.data, c.setorId);
  const aviso = fechado ? '<span class="registrar-traducao-aviso">' + esc(fechado.texto) + '</span>' : '';
  return '<p class="registrar-traducao" data-parte="traducao" aria-live="polite">' + esc(maiusculaInicial(partes.join(', '))) + aviso + '</p>';
}

/* ---- Peças ---- */

function chipRegistrarHTML(rotulo, acao, valor, ativo, conteudo) {
  return '<button type="button" class="chip-registrar" data-acao="' + esc(acao) + '"' +
    (valor == null ? '' : ' data-valor="' + esc(valor) + '"') +
    (ativo ? ' data-ativo' : '') + ' aria-pressed="' + (ativo ? 'true' : 'false') + '">' +
    (conteudo || '') + '<span>' + esc(rotulo) + '</span></button>';
}

/**
 * Um bloco da tela: o rótulo igual ao do modelo do grupo e o controle. No desktop o rótulo vira a coluna da esquerda,
 * como a ficha do grupo lida de cima para baixo; no celular ele fica em cima do controle.
 * @param {string} chave @param {string} rotulo @param {string} controle HTML @param {{para?:string}} [opcoes] `para` é o id do campo que o rótulo nomeia
 */
function blocoHTML(chave, rotulo, controle, opcoes = {}) {
  const idRotulo = 'ag-rotulo-' + chave;
  const cab = opcoes.para
    ? '<label class="registrar-rotulo" for="' + esc(opcoes.para) + '">' + esc(rotulo) + '</label>'
    : '<div class="registrar-rotulo" id="' + esc(idRotulo) + '">' + esc(rotulo) + '</div>';
  return '<section class="registrar-bloco" data-bloco="' + esc(chave) + '"' +
    (opcoes.para ? '' : ' role="group" aria-labelledby="' + esc(idRotulo) + '"') + '>' + cab +
    '<div class="registrar-controle">' + controle + '</div></section>';
}

/** Campo de texto livre com a caixa de sugestões logo embaixo (preenchida enquanto a pessoa digita). */
function entradaSugereHTML(op) {
  const alvo = op.chave + (op.pos != null ? ':' + op.pos : '');
  return '<input class="entrada" type="text"' + (op.id ? ' id="' + esc(op.id) + '" name="' + esc(op.id) + '"' : '') +
    ' data-campo="' + esc(op.campo) + '" data-sugere="' + esc(op.chave) + '"' + (op.pos != null ? ' data-pos="' + Number(op.pos) + '"' : '') +
    ' autocomplete="off" enterkeyhint="next" value="' + esc(op.valor || '') + '" placeholder="' + esc(op.placeholder || '') + '"' +
    (op.aria ? ' aria-label="' + esc(op.aria) + '"' : '') + (op.somenteLeitura ? ' readonly' : '') + '>' +
    '<div class="registrar-sugestoes" data-sug-de="' + esc(alvo) + '"></div>';
}

/* ---- Sugestões do que já foi usado ---- */

/** Clientes, tipos e locais escritos em texto livre nos registros, do mais recente para o mais antigo, sem repetir. */
function indiceRecentes(e) {
  if (e._recentes) return e._recentes;
  const lista = repo.listar('agendamentos').sort((x, y) => (y.criadoEm || 0) - (x.criadoEm || 0) || util.compararISO(y.data, x.data));
  const idx = { cliente: [], tipo: [], local: [] };
  const vistos = { cliente: new Set(), tipo: new Set(), local: new Set() };
  const por = (chave, texto) => {
    const t = String(texto || '').trim();
    const n = util.normalizar(t).trim();
    if (!n || vistos[chave].has(n)) return;
    vistos[chave].add(n);
    idx[chave].push({ texto: t, norm: n });
  };
  for (const a of lista) {
    por('cliente', a.clienteNome);
    por('tipo', a.tipoLivre);
    por('local', a.localTexto);
    for (const p of (Array.isArray(a.paradas) ? a.paradas : [])) { por('local', p && p.localTexto); por('cliente', p && p.clienteNome); }
  }
  e._recentes = idx;
  return idx;
}

/** Os tipos do cadastro que esta pessoa pode usar, numa lista só. */
function tiposPermitidos(u, tipoAtualId) {
  const lista = [];
  for (const [, tipos] of gruposDeTipos(u, tipoAtualId)) for (const t of tipos) lista.push(t);
  return lista;
}

/**
 * As sugestões de um campo para o que foi digitado: primeiro o cadastro (cliente e tipo), depois os textos que já
 * foram usados. Nada aparece com o campo vazio, e o que já está escrito igual não é sugerido de volta.
 * @param {'cliente'|'tipo'|'local'|'parada-local'|'parada-cliente'} chave
 * @returns {{valor:string, id?:string, sub:string, icone:string}[]}
 */
function sugestoesDe(e, u, chave, texto) {
  const filtro = util.normalizar(String(texto || '')).trim();
  if (!filtro) return [];
  const saida = [];
  const vistos = new Set();
  const por = (item) => {
    const n = util.normalizar(item.valor).trim();
    if (!n || vistos.has(n) || saida.length >= MAX_SUGESTOES) return;
    if (n === filtro && !item.id) return;
    vistos.add(n);
    saida.push(item);
  };
  if (chave === 'cliente' || chave === 'parada-cliente') {
    for (const cli of dados.clientesPorTexto(texto, 3)) {
      const end = (cli.enderecos || [])[0];
      por({ valor: cli.nome, id: chave === 'cliente' ? cli.id : '', sub: (end ? util.enderecoCurto(end) + ', ' : '') + 'cadastro', icone: 'usuario' });
    }
  }
  if (chave === 'tipo') {
    for (const t of tiposPermitidos(u, e.cand.tipoId).filter((x) => util.normalizar(x.nome).includes(filtro)).slice(0, 3)) {
      por({ valor: t.nome, id: t.id, sub: 'tipo do cadastro', icone: t.icone || 'caixa' });
    }
  }
  if ((chave === 'local' || chave === 'parada-local') && e.cand.clienteId) {
    const cli = dados.clientePorId(e.cand.clienteId);
    for (const end of (cli && cli.enderecos) || []) {
      const t = util.enderecoTexto(end);
      if (util.normalizar(t).includes(filtro)) por({ valor: t, sub: 'endereço de ' + cli.nome, icone: 'mapa' });
    }
  }
  const idx = indiceRecentes(e);
  const fonte = chave === 'cliente' || chave === 'parada-cliente' ? idx.cliente : chave === 'tipo' ? idx.tipo : idx.local;
  for (const r of fonte) {
    if (saida.length >= MAX_SUGESTOES) break;
    if (r.norm.includes(filtro)) por({ valor: r.texto, sub: 'já usado', icone: 'historico' });
  }
  return saida;
}

function sugestoesHTML(e, u, chave, pos, texto) {
  return sugestoesDe(e, u, chave, texto).map((s) =>
    '<button type="button" class="registrar-sugestao" data-acao="ag-sugestao" data-chave="' + esc(chave) + '"' +
    (pos != null ? ' data-pos="' + Number(pos) + '"' : '') + (s.id ? ' data-id="' + esc(s.id) + '"' : '') +
    ' data-valor="' + esc(s.valor) + '">' + icone(s.icone, 16) +
    '<span class="registrar-sugestao-texto">' + esc(s.valor) + '</span>' +
    '<span class="registrar-sugestao-sub">' + esc(s.sub) + '</span></button>').join('');
}

/** Preenche a caixa de sugestões do campo em que a pessoa está digitando. */
function mostrarSugestoes(raiz, e, u, campo) {
  const chave = campo.getAttribute('data-sugere');
  if (!chave || campo.readOnly) return;
  const pos = campo.hasAttribute('data-pos') ? Number(campo.getAttribute('data-pos')) : null;
  const caixa = raiz.querySelector('[data-sug-de="' + chave + (pos != null ? ':' + pos : '') + '"]');
  if (caixa) caixa.innerHTML = sugestoesHTML(e, u, chave, pos, campo.value);
}

function limparSugestoes(raiz) {
  raiz.querySelectorAll('.registrar-sugestoes').forEach((caixa) => { if (caixa.innerHTML) caixa.innerHTML = ''; });
}

/* ---- "Escrever como no grupo" (DIRECAO-3 5.4) ---- */

/**
 * A caixa do topo, para quem digita mais rápido do que toca e já tem o texto do grupo na cabeça. Ela não grava nada:
 * roda o mesmo `whatsapp.lerMensagens` do "Colar do WhatsApp" e abre a mesma conferência.
 */
function blocoGrupoHTML(e) {
  const texto = String(e.textoGrupo || '');
  const linhas = Math.min(4, Math.max(1, texto.split('\n').length));
  const controle = '<div class="registrar-grupo-linha">' +
    '<textarea class="areatexto registrar-grupo-campo" id="reg-grupo" name="reg-grupo" rows="' + linhas + '"' +
    ' data-campo="reg-grupo" aria-describedby="reg-grupo-ajuda" autocomplete="off"' +
    ' placeholder="16/12 08:30 instalação de trilhos BC bongô">' + esc(texto) + '</textarea>' +
    '<button type="button" class="btn btn-secundario registrar-grupo-ler" data-acao="reg-ler-grupo">Ler</button></div>' +
    '<p class="campo-ajuda" id="reg-grupo-ajuda">Escreva numa linha, como você mandaria no grupo. O app lê e mostra para conferir antes de gravar.</p>';
  return '<section class="registrar-bloco registrar-grupo" data-bloco="grupo">' +
    '<label class="registrar-rotulo" for="reg-grupo">Como no grupo</label>' +
    '<div class="registrar-controle">' + controle + '</div></section>';
}

/** Abre a conferência com o que está na caixa. Guarda contra abrir duas vezes: o `change` do campo vem antes do clique. */
function lerComoNoGrupo(e) {
  const texto = String(e.textoGrupo || '').trim();
  if (!texto) { ui.toast('Escreva o que você mandaria no grupo', 'erro'); return; }
  if (ui.sheetAberto()) return;
  abrirColarDoWhatsApp({
    texto, lerJa: true, titulo: 'Escrever como no grupo', origem: 'app',
    rotuloTexto: 'Escreva como você mandaria no grupo',
    aoGravar: () => { registrarAtivo = null; }
  });
}

/* ---- Data: calendário do mês e o quando ---- */

/**
 * O ponto do calendário, nesta tela, marca os dias em que o carro escolhido já tem serviço; sem carro, os dias em que
 * alguém da equipe marcada já tem. Sem carro e sem equipe, nenhum ponto: todo dia que ainda não passou pode ser
 * escolhido, porque o grupo nunca impediu ninguém de escrever.
 * @returns {{fn:(iso:string)=>number, legenda:string}|null}
 */
function cargaDoCalendario(e) {
  const carro = carroDaRota(e);
  const pessoas = new Set(e.cand.responsaveis || []);
  if (!carro && !pessoas.size) return null;
  const conta = (iso) => dados.agendamentosDoDia(iso).filter((a) => a.id !== e.editandoId && regras.statusAtivo(a.status) &&
    (carro ? dados.veiculoReservado(a) === carro : (a.responsaveis || []).some((id) => pessoas.has(id)))).length;
  const legenda = carro
    ? 'O ponto marca os dias em que ' + artigoDoCarro(nomeDoVeiculo(dados.veiculoPorId(carro)) || 'carro') + ' já tem serviço.'
    : 'O ponto marca os dias em que a equipe marcada já tem serviço.';
  return { fn: conta, legenda };
}

function calendarioAgendarHTML(e) {
  const carga = cargaDoCalendario(e);
  return calendarioMesHTML(e.cand, e, { todosOsDias: true, carga: carga ? carga.fn : null }) +
    (carga ? '<p class="cal-legenda">' + esc(carga.legenda) + '</p>' : '');
}

/** Chips de duração quando o tipo oferece mais de uma (DIRECAO 4.14), com a duração desta tela. */
function duracoesAgendarHTML(e) {
  const lista = regras.duracoesDoTipo(e.cand.tipoId);
  if (lista.length < 2) return '';
  const atual = duracaoServico(e);
  return '<div class="agendar-duracoes" role="group" aria-label="Duração">' + lista.map((d) => {
    const ativo = d === atual;
    return '<button type="button" class="chip chip-escolha" data-acao="escolher-duracao" data-valor="' + d + '"' + (ativo ? ' data-ativo' : '') +
      ' aria-pressed="' + (ativo ? 'true' : 'false') + '">' + esc(util.fmtDuracao(d)) + '</button>';
  }).join('') + '</div>';
}

/** A coluna de horários livres da hora marcada, com o motivo ao lado de cada horário fechado, e a saída para outra hora. */
function gavetaHorariosHTML(e) {
  const consulta = Object.assign({}, e.cand, { horaInicio: '', horaFim: '', periodo: 'hora' });
  const estado = { horaProvisoria: e.horaProvisoria, duracaoMin: duracaoServico(e), mostrarAssimMesmo: e.mostrarAssimMesmo };
  return '<div class="registrar-gaveta" data-parte="horarios">' + duracoesAgendarHTML(e) +
    colunaHorariosHTML(consulta, estado, { acao: 'reg-horario', comGesto: true }) +
    '<div class="registrar-outra-hora"><label class="campo-rotulo" for="ag-hora-manual">Outra hora</label>' +
    '<input class="entrada" id="ag-hora-manual" name="ag-hora-manual" type="time" step="300" data-campo="ag-hora-manual" value="' + esc(e.horaMarcada || '') + '">' +
    '<p class="campo-ajuda">Para a hora que não está na lista, como 07:45.</p></div></div>';
}

/** Atalhos do "depois das": o fim de cada faixa do dia (almoço e fechamento) e o 17:30 que o grupo usa. */
function atalhosDepoisDas(e) {
  const horas = new Set(['17:30']);
  for (const f of regras.faixasDoDia(e.cand.data, e.cand.setorId) || []) { if (f.ate) horas.add(f.ate); }
  return Array.from(horas).filter((h) => HORA_HHMM.test(h)).sort();
}

function gavetaDepoisHTML(e) {
  const chips = atalhosDepoisDas(e).map((h) => chipRegistrarHTML(h, 'ag-depois', h, e.horaDepois === h)).join('');
  return '<div class="registrar-gaveta registrar-depois" data-parte="depois">' +
    '<label class="campo-rotulo" for="ag-hora-depois">Depois de que horas</label>' +
    '<div class="registrar-depois-linha">' +
    '<input class="entrada" id="ag-hora-depois" name="ag-hora-depois" type="time" step="300" data-campo="ag-hora-depois" value="' + esc(e.horaDepois || '') + '">' +
    '<div class="registrar-chips" role="group" aria-label="Horas mais comuns">' + chips + '</div></div>' +
    '<p class="campo-ajuda">A hora fica como início aproximado: o serviço começa quando der, depois dela.</p></div>';
}

function chipsQuandoHTML(e) {
  const hoje = util.hojeISO();
  return dados.QUANDOS_ORDEM.filter((k) => !dados.QUANDOS[k].soHoje || e.cand.data === hoje).map((k) => {
    const ativo = e.quando === k;
    let rotulo = dados.QUANDOS[k].rotulo;
    let hora = '';
    if (k === 'hora' && ativo && e.horaMarcada) hora = e.horaMarcada;
    if (k === 'depois_das' && ativo && e.horaDepois) hora = e.horaDepois;
    if (k === 'depois_das' && !hora) rotulo = 'Depois das...';
    const abre = k === 'hora' ? ' aria-expanded="' + (ativo && e.horas ? 'true' : 'false') + '"' : '';
    return '<button type="button" class="chip-registrar" data-acao="ag-quando" data-valor="' + esc(k) + '"' + (ativo ? ' data-ativo' : '') +
      ' aria-pressed="' + (ativo ? 'true' : 'false') + '"' + abre + '><span>' + esc(rotulo) + '</span>' +
      (hora ? '<span class="registrar-chip-hora">' + esc(hora) + '</span>' : '') + '</button>';
  }).join('');
}

function blocoDataHTML(e) {
  const c = e.cand;
  const hoje = util.hojeISO();
  const amanha = util.addDias(hoje, 1);
  const outroDia = !!c.data && c.data !== hoje && c.data !== amanha;
  const atalhos = '<div class="registrar-chips" role="group" aria-label="Dia">' +
    chipRegistrarHTML('Hoje', 'ag-dia', hoje, c.data === hoje) +
    chipRegistrarHTML('Amanhã', 'ag-dia', amanha, c.data === amanha) +
    '<button type="button" class="chip-registrar registrar-cal-botao" data-acao="ag-calendario"' + (outroDia ? ' data-ativo' : '') +
    ' aria-expanded="' + (e.calendarioAberto ? 'true' : 'false') + '" aria-controls="ag-calendario">' + icone('calendario', 18) +
    '<span>' + esc(outroDia ? util.fmtDataMedia(c.data) : 'Outro dia') + '</span></button></div>';
  const calendario = '<div class="registrar-cal" id="ag-calendario" data-parte="calendario"' + (e.calendarioAberto ? ' data-aberto' : '') +
    ' aria-label="Calendário do mês">' + calendarioAgendarHTML(e) + '</div>';
  const gaveta = e.quando === 'hora' && e.horas ? gavetaHorariosHTML(e) : e.quando === 'depois_das' ? gavetaDepoisHTML(e) : '';
  const quando = '<div class="registrar-quando">' +
    '<div class="registrar-subrotulo" id="ag-rotulo-quando">Quando</div>' +
    '<div class="registrar-chips" role="group" aria-labelledby="ag-rotulo-quando">' + chipsQuandoHTML(e) + '</div>' +
    gaveta + traducaoHTML(e) + '</div>';
  return blocoHTML('data', 'Data',
    '<div class="registrar-data"><div class="registrar-data-dia">' + atalhos + calendario + '</div>' + quando + '</div>');
}

/* ---- Cliente, Tipo de serviço e Local ---- */

function vinculoClienteHTML(e) {
  const c = e.cand;
  const cli = c.clienteId ? dados.clientePorId(c.clienteId) : null;
  if (!cli) return '';
  return '<div class="registrar-vinculo">' + icone('usuario', 16) +
    '<span>Cliente do cadastro' + (c.endereco ? ', ' + esc(util.enderecoCurto(c.endereco)) : '') + '</span>' +
    '<button type="button" class="btn btn-fantasma btn-pq" data-acao="ag-soltar-cliente">Desvincular</button></div>';
}

function blocoClienteAgendarHTML(e) {
  return blocoHTML('cliente', 'Cliente',
    entradaSugereHTML({ id: 'ag-cliente', campo: 'ag-cliente', chave: 'cliente', valor: e.clienteTexto, placeholder: 'Nome do cliente ou da empresa', somenteLeitura: !!e.cand.clienteId }) +
    vinculoClienteHTML(e), { para: 'ag-cliente' });
}

/**
 * Os tipos mais usados nos últimos 60 dias, cadastrados ou escritos em texto livre (no grupo o tipo é sempre texto:
 * "instalação de trilhos", "entrega de banquetas"). Primeiro o que esta pessoa usa, depois o que todo mundo usa; se
 * faltar histórico, a ordem do cadastro completa a lista.
 * @returns {{tipoId:string|null, texto:string, icone:string}[]}
 */
function tiposMaisUsados(e, u) {
  const permitidos = tiposPermitidos(u, e.cand.tipoId);
  const porId = new Map(permitidos.map((t) => [t.id, t]));
  const desde = util.addDias(util.hojeISO(), -DIAS_DE_HISTORICO);
  const conta = new Map();
  for (const a of repo.listar('agendamentos', (x) => x.data >= desde)) {
    const tipo = a.tipoId ? porId.get(a.tipoId) : null;
    if (a.tipoId && !tipo) continue;
    const texto = tipo ? tipo.nome : String(a.tipoLivre || '').trim();
    if (!texto) continue;
    const chave = tipo ? 'id:' + tipo.id : 'tx:' + util.normalizar(texto).trim();
    const item = conta.get(chave) || { tipoId: tipo ? tipo.id : null, texto, icone: tipo ? (tipo.icone || 'caixa') : '', n: 0, meus: 0 };
    item.n += 1;
    if (u && a.criadoPor === u.id) item.meus += 1;
    conta.set(chave, item);
  }
  const saida = Array.from(conta.values()).sort((x, y) => y.meus - x.meus || y.n - x.n || x.texto.localeCompare(y.texto)).slice(0, MAX_TIPOS_CHIP);
  for (const t of permitidos.slice().sort((x, y) => (Number(x.ordem) || 0) - (Number(y.ordem) || 0))) {
    if (saida.length >= MAX_TIPOS_CHIP) break;
    if (!saida.some((s) => s.tipoId === t.id)) saida.push({ tipoId: t.id, texto: t.nome, icone: t.icone || 'caixa' });
  }
  return saida;
}

function chipsTipoHTML(e, u) {
  const c = e.cand;
  const escrito = util.normalizar(e.tipoTexto || '').trim();
  const chips = tiposMaisUsados(e, u).map((t) => {
    const ativo = t.tipoId ? c.tipoId === t.tipoId : (!c.tipoId && !!escrito && escrito === util.normalizar(t.texto).trim());
    return t.tipoId
      ? chipRegistrarHTML(t.texto, 'ag-tipo', t.tipoId, ativo, icone(t.icone || 'caixa', 18))
      : chipRegistrarHTML(t.texto, 'ag-tipo-texto', t.texto, ativo);
  }).join('');
  return chips + chipRegistrarHTML('Outro tipo', 'ag-outro-tipo', '', false, icone('mais', 18));
}

function blocoTipoServicoHTML(e, u) {
  return blocoHTML('tipo', 'Tipo de serviço',
    entradaSugereHTML({ id: 'ag-tipo-texto', campo: 'ag-tipo-texto', chave: 'tipo', valor: e.tipoTexto, placeholder: 'Instalação de trilhos, entrega' }) +
    '<div class="registrar-chips registrar-tipos" role="group" aria-label="Tipos mais usados" data-parte="tipo-chips">' + chipsTipoHTML(e, u) + '</div>',
    { para: 'ag-tipo-texto' });
}

function paradaHTML(p, i) {
  const numero = i + 2;
  const cliente = p.comCliente
    ? entradaSugereHTML({ campo: 'ag-parada-cliente', chave: 'parada-cliente', pos: i, valor: p.clienteNome, placeholder: 'Cliente deste local', aria: 'Cliente do local ' + numero })
    : '<button type="button" class="registrar-mais-link" data-acao="ag-parada-com-cliente" data-pos="' + i + '">' + icone('usuario', 16) +
      '<span>Outro cliente neste local</span></button>';
  return '<div class="registrar-parada" data-parada="' + i + '">' +
    '<span class="registrar-parada-num" aria-hidden="true">' + numero + '</span>' +
    '<div class="registrar-parada-campos">' +
    entradaSugereHTML({ campo: 'ag-parada-local', chave: 'parada-local', pos: i, valor: p.localTexto, placeholder: 'Prédio, bairro ou cidade', aria: 'Local ' + numero }) +
    cliente + '</div>' +
    '<button type="button" class="btn-icone" data-acao="ag-parada-tirar" data-pos="' + i + '" aria-label="Tirar o local ' + numero + '">' + icone('x', 20) + '</button></div>';
}

function blocoLocalHTML(e) {
  const paradas = e.paradas || [];
  const principal = '<div class="registrar-parada registrar-parada-principal"' + (paradas.length ? ' data-numerada' : '') + '>' +
    (paradas.length ? '<span class="registrar-parada-num" aria-hidden="true">1</span>' : '') +
    '<div class="registrar-parada-campos">' +
    entradaSugereHTML({ id: 'ag-local', campo: 'ag-local', chave: 'local', valor: e.localTexto, placeholder: 'Prédio, bairro, cidade ou rua e número' }) +
    '</div></div>';
  const mais = paradas.length < MAX_PARADAS
    ? '<button type="button" class="registrar-mais-link" data-acao="ag-parada-mais">' + icone('mais', 16) + '<span>Mais um local</span></button>'
    : '';
  return blocoHTML('local', 'Local', principal + paradas.map(paradaHTML).join('') + mais, { para: 'ag-local' });
}

/* ---- Veículo, carona e sequência na rota ---- */

/** O estado de um carro no dia e na hora escolhidos, em duas medidas: a do chip e a da linha de detalhe. */
function estadoDoCarro(v, d, e) {
  if (!d || d.estado === 'livre') {
    const noDia = regras.rotaDoCarro(v.id, e.cand.data).filter((t) => t.agendamento.id !== e.editandoId).length;
    return { tom: 'livre', curto: 'Livre', longo: noDia ? 'Livre nesse horário. Tem ' + plural(noDia, 'serviço', 'serviços') + ' em outra hora do dia.' : '' };
  }
  if (d.estado === 'indisponivel') return { tom: 'fora', curto: 'Indisponível', longo: 'Indisponível: ' + d.comTexto };
  const outro = d.comId ? servico(d.comId) : null;
  const livre = d.livreApartirDe ? ' Livre a partir das ' + d.livreApartirDe + '.' : '';
  /* O carro é da empresa toda (visibilidade por área, 16/12/2026): de outra área, diz que está em uso, não com quem
     nem onde. */
  if (outro && !dados.vePorArea(outro, usuarioAtual())) {
    return { tom: 'uso', curto: 'Em uso', longo: (d.estado === 'ocupado' ? 'Em uso' : 'Horário colado') + ', serviço de outra área.' + livre };
  }
  const quem = outro ? dados.nomeDosResponsaveis(outro) : '';
  if (d.estado === 'ocupado') {
    return { tom: 'uso', curto: quem ? 'Com ' + quem : 'Em uso', longo: 'Em uso' + (quem ? ' com ' + quem : '') + ': ' + d.comTexto + '.' + livre };
  }
  return { tom: 'uso', curto: 'Horário colado', longo: d.comTexto + '.' + livre };
}

function opcaoCarroHTML(op) {
  return '<button type="button" class="registrar-carro" data-acao="' + esc(op.acao) + '"' + (op.id ? ' data-id="' + esc(op.id) + '"' : '') +
    (op.ativo ? ' data-ativo' : '') + (op.tom ? ' data-tom="' + esc(op.tom) + '"' : '') + ' aria-pressed="' + (op.ativo ? 'true' : 'false') + '">' +
    (op.marca || '') + '<span class="registrar-carro-corpo"><span class="registrar-carro-nome">' + esc(op.nome) + '</span>' +
    '<span class="registrar-carro-estado">' + esc(op.estado) + '</span></span></button>';
}

/** "Encaixar depois de": a rota do carro no dia, para o serviço novo entrar logo depois de um deles (ordem, não hora). */
function sequenciaHTML(e) {
  const rota = rotaParaEncaixe(e);
  if (!rota.length) return '';
  const c = e.cand;
  const carona = e.carroModo === 'carona';
  const titulo = carona ? 'Vai junto em qual serviço' : 'Encaixar depois de';
  const linha = (id, numero, texto, sub) => {
    const ativo = (c.depoisDeId || '') === id;
    return '<button type="button" class="registrar-seq" role="radio" aria-checked="' + (ativo ? 'true' : 'false') + '"' + (ativo ? ' data-ativo' : '') +
      ' data-acao="ag-sequencia" data-id="' + esc(id) + '">' +
      '<span class="registrar-seq-num" aria-hidden="true">' + esc(numero) + '</span>' +
      '<span class="registrar-seq-corpo"><span class="registrar-seq-titulo">' + esc(texto) + '</span>' +
      (sub ? '<span class="registrar-seq-sub">' + esc(sub) + '</span>' : '') + '</span></button>';
  };
  const u = usuarioAtual();
  /* Serviço de outra área entra na ordem, mas só com o quando (visibilidade por área, 16/12/2026). */
  const itens = rota.map((t) => (dados.vePorArea(t.agendamento, u)
    ? linha(t.agendamento.id, String(t.posicao), tituloServico(t.agendamento), [dados.rotuloQuando(t.agendamento), t.equipeTexto].filter(Boolean).join(', '))
    : linha(t.agendamento.id, String(t.posicao), dados.TEXTO_OUTRA_AREA, dados.rotuloQuando(t.agendamento))));
  const nenhum = linha('', '', carona ? 'Ainda não sei' : 'Sem ordem definida', carona ? '' : 'Entra na rota pela hora');
  const v = dados.veiculoPorId(carroDaRota(e));
  return '<div class="registrar-sequencia"><div class="registrar-subrotulo" id="ag-rotulo-seq">' + esc(titulo) + '</div>' +
    '<p class="registrar-nota">' + esc(maiusculaInicial(artigoDoCarro(nomeDoVeiculo(v) || 'carro')) + ' já tem ' + plural(rota.length, 'serviço', 'serviços') + ' neste dia.') + '</p>' +
    '<div class="registrar-seq-lista" role="radiogroup" aria-labelledby="ag-rotulo-seq">' + nenhum + itens.join('') + '</div></div>';
}

function blocoVeiculoHTML(e, disp) {
  const c = e.cand;
  const estados = (disp && disp.veiculos) || {};
  const frota = dados.veiculosAtivos();
  let detalhe = '';
  const carros = frota.map((v) => {
    const ativo = e.carroModo === 'carro' && c.veiculoId === v.id;
    const est = estadoDoCarro(v, estados[v.id], e);
    if (ativo && est.longo) detalhe = '<p class="registrar-nota registrar-carro-detalhe" data-tom="' + esc(est.tom) + '">' + esc(nomeDoVeiculo(v) + ': ' + est.longo) + '</p>';
    return opcaoCarroHTML({
      acao: 'ag-carro', id: v.id, ativo, tom: est.tom, nome: nomeDoVeiculo(v), estado: est.curto,
      marca: '<span class="registrar-bolinha ' + classeCarro(v) + '" aria-hidden="true"></span>'
    });
  }).join('');
  /* Carro que veio escrito e não casou com a frota (registro colado do grupo): continua valendo até a pessoa trocar. */
  const solto = e.carroModo === 'texto' && String(c.veiculoTexto || '').trim()
    ? opcaoCarroHTML({ acao: 'ag-carro-texto', ativo: true, nome: c.veiculoTexto, estado: 'Fora da frota cadastrada' })
    : '';
  const semCarro = opcaoCarroHTML({ acao: 'ag-sem-carro', ativo: e.carroModo === 'sem', nome: 'Sem carro', estado: 'Não usa carro da loja' });
  const carona = opcaoCarroHTML({ acao: 'ag-carona', ativo: e.carroModo === 'carona', nome: 'De carona', estado: 'Vai em outro carro, sem reservar' });
  let qualCarona = '';
  if (e.carroModo === 'carona') {
    const chips = frota.map((v) => chipRegistrarHTML(nomeDoVeiculo(v), 'ag-carona-carro', v.id, !!c.carona && c.carona.veiculoId === v.id,
      '<span class="registrar-bolinha ' + classeCarro(v) + '" aria-hidden="true"></span>')).join('');
    qualCarona = '<div class="registrar-carona"><div class="registrar-subrotulo" id="ag-rotulo-carona">Carona em qual carro</div>' +
      '<div class="registrar-chips" role="group" aria-labelledby="ag-rotulo-carona">' + chips + '</div>' +
      '<p class="registrar-nota">Carona não reserva o carro: ele continua livre para outro serviço.</p></div>';
  }
  return blocoHTML('veiculo', 'Veículo',
    '<div class="registrar-carros" role="group" aria-label="Frota">' + carros + solto + semCarro + carona + '</div>' +
    detalhe + qualCarona + sequenciaHTML(e));
}

/* ---- Equipe ---- */

/** Os pedaços de `responsavelTexto`: quem vai e não está no cadastro, um por vírgula. */
function pedacosSemCadastro(texto) {
  return String(texto || '').split(',').map((x) => x.trim()).filter(Boolean);
}

function chipPessoaHTML(conteudo, rotulo, acaoRemover, valor, classe) {
  const remover = acaoRemover
    ? '<button type="button" class="chip-x" data-acao="' + esc(acaoRemover) + '" data-valor="' + esc(valor) + '"' +
      ' aria-label="Tirar ' + esc(rotulo) + '">' + icone('x', 16) + '</button>'
    : '';
  return '<span class="chip chip-pessoa' + (classe ? ' ' + classe : '') + '">' + conteudo +
    '<span class="chip-pessoa-nome">' + esc(rotulo) + '</span>' + remover + '</span>';
}

/** Casa a busca por nome inteiro, primeiro nome e apelido, tudo sem acento (a mesma régua de whatsapp.js). */
function pessoaCasaBusca(p, filtro) {
  if (!filtro) return true;
  const formas = [p.nome, util.primeiroNome(p.nome)].concat(Array.isArray(p.apelidos) ? p.apelidos : []);
  return formas.some((f) => util.normalizar(f).includes(filtro));
}

/** Quantas vezes cada pessoa foi marcada nos últimos 60 dias: quem mais vai a serviço aparece primeiro nos chips. */
function usoDasPessoas(e) {
  if (e._usoPessoas) return e._usoPessoas;
  const desde = util.addDias(util.hojeISO(), -DIAS_DE_HISTORICO);
  const mapa = new Map();
  for (const a of repo.listar('agendamentos', (x) => x.data >= desde)) {
    for (const id of a.responsaveis || []) mapa.set(id, (mapa.get(id) || 0) + 1);
  }
  e._usoPessoas = mapa;
  return mapa;
}

/**
 * Quem aparece em chip: com busca, todo mundo que casa por nome ou apelido; sem busca, quem agenda (para marcar a si
 * mesmo em um toque), quem mais vai a serviço e quem já está marcado. A ordem não muda quando alguém é marcado.
 */
function pessoasDaEquipe(e, u) {
  const todos = dados.usuariosAtivos();
  const filtro = util.normalizar(String(e.equipeBusca || '')).trim();
  if (filtro) return { lista: todos.filter((p) => pessoaCasaBusca(p, filtro)), total: todos.length, filtrado: true };
  if (e.equipeTodos) return { lista: todos, total: todos.length, filtrado: false };
  const uso = usoDasPessoas(e);
  const ordenados = todos.slice().sort((x, y) => (uso.get(y.id) || 0) - (uso.get(x.id) || 0) || Number(!!y.campo) - Number(!!x.campo) || util.porNome(x, y));
  let lista = ordenados.slice(0, MAX_PESSOAS_CHIP);
  const eu = u ? todos.find((p) => p.id === u.id) : null;
  if (eu && !lista.some((p) => p.id === eu.id)) lista = [eu].concat(lista.slice(0, MAX_PESSOAS_CHIP - 1));
  const marcados = new Set(e.cand.responsaveis || []);
  for (const p of todos) if (marcados.has(p.id) && !lista.some((x) => x.id === p.id)) lista.push(p);
  return { lista, total: todos.length, filtrado: false };
}

function chipsEquipeHTML(e, u) {
  const { lista, total, filtrado } = pessoasDaEquipe(e, u);
  const marcados = new Set(e.cand.responsaveis || []);
  const chips = lista.map((p) => {
    const ativo = marcados.has(p.id);
    const nome = (dados.nomeNaEquipe(p) || nomeCurtoDe(p.nome)) + (u && p.id === u.id ? ' (você)' : '');
    const detalhe = [p.cargo || ''].concat(Array.isArray(p.apelidos) ? p.apelidos : []).filter(Boolean).join(', ');
    return '<button type="button" class="chip-registrar registrar-pessoa" data-acao="ag-pessoa" data-id="' + esc(p.id) + '"' +
      (ativo ? ' data-ativo' : '') + ' aria-pressed="' + (ativo ? 'true' : 'false') + '"' + (detalhe ? ' title="' + esc(detalhe) + '"' : '') + '>' +
      ui.avatar(p, { tamanho: 'pq' }) + '<span>' + esc(nome) + '</span></button>';
  }).join('');
  const vazio = filtrado && !lista.length ? '<p class="registrar-nota">Ninguém com esse nome ou apelido. Use "Não achei quem eu quero".</p>' : '';
  const todas = !filtrado && (e.equipeTodos || total > lista.length)
    ? '<button type="button" class="registrar-mais-link" data-acao="ag-equipe-todos" aria-expanded="' + (e.equipeTodos ? 'true' : 'false') + '">' +
      icone(e.equipeTodos ? 'cima' : 'baixo', 16) + '<span>' + esc(e.equipeTodos ? 'Mostrar menos' : 'Ver todas as ' + total + ' pessoas') + '</span></button>'
    : '';
  return '<div class="registrar-chips">' + chips + '</div>' + vazio + todas;
}

/**
 * A linha que diz o que a escolha de equipe significa. Quem agenda e não está na equipe está despachando: a tela avisa,
 * e avisa que as pessoas marcadas recebem o aviso com o botão "Ciente", que é o que substitui a menção com @.
 */
function notaEquipeHTML(e, u, disp) {
  const c = e.cand;
  const ids = dados.equipeDoServico({ responsaveis: c.responsaveis, equipeId: c.equipeId });
  const livres = pedacosSemCadastro(c.responsavelTexto);
  if (!ids.length && !livres.length) return '<p class="registrar-nota">Ninguém marcado. Toque em quem vai fazer o serviço.</p>';
  const nomeDe = (id) => dados.nomeNaEquipe(id) || nomeCurto(id);
  let principal;
  if (u && ids.includes(u.id)) {
    const outros = ids.filter((id) => id !== u.id).map(nomeDe).concat(livres);
    principal = '<p class="registrar-nota">' + esc(outros.length ? 'Você vai com ' + listarNomes(outros) + '.' : 'Você vai neste serviço.') + '</p>';
  } else {
    const avisados = ids.map(nomeDe).filter(Boolean);
    const resto = avisados.length
      ? listarNomes(avisados) + (avisados.length > 1 ? ' recebem o aviso e marcam Ciente.' : ' recebe o aviso e marca Ciente.')
      : 'Quem não está no cadastro não recebe aviso pelo app.';
    principal = '<p class="registrar-nota registrar-despacho">' + icone('info', 16) +
      '<span><strong>Você está agendando para outra pessoa.</strong> ' + esc(resto) + '</span></p>';
  }
  const pessoas = (disp && disp.pessoas) || {};
  const ocupados = ids.map((id) => {
    const d = pessoas[id];
    if (!d || d.estado === 'livre') return '';
    if (d.estado === 'ocupado') return nomeDe(id) + ' já tem serviço nesse horário: ' + d.comTexto + '.';
    if (d.estado === 'folga') return nomeDe(id) + ' está de folga neste dia.';
    return '';
  }).filter(Boolean).slice(0, 3)
    .map((t) => '<p class="registrar-nota registrar-ocupado">' + icone('alerta', 16) + '<span>' + esc(t) + '</span></p>').join('');
  return principal + ocupados;
}

function blocoEquipeHTML(e, u, disp) {
  const c = e.cand;
  const equipe = c.equipeId ? dados.equipePorId(c.equipeId) : null;
  const fixos = (equipe ? chipPessoaHTML(icone('usuarios', 16), equipe.apelido || equipe.nome, 'ag-tirar-equipe', equipe.id, '') : '') +
    pedacosSemCadastro(c.responsavelTexto).map((t) => chipPessoaHTML(icone('usuario', 16), t, 'ag-tirar-texto', t, 'chip-pessoa-livre')).join('');
  const escape = e.equipeLivreAberto
    ? '<div class="registrar-equipe-livre"><label class="campo-rotulo" for="ag-equipe-livre">Quem vai e não está no cadastro</label>' +
      '<div class="registrar-grupo-linha"><input class="entrada" id="ag-equipe-livre" name="ag-equipe-livre" type="text" data-campo="ag-equipe-livre"' +
      ' autocomplete="off" enterkeyhint="done" value="' + esc(e.equipeLivreTexto || '') + '" placeholder="Nome de quem vai">' +
      '<button type="button" class="btn btn-secundario" data-acao="ag-equipe-livre-gravar">Acrescentar</button></div></div>'
    : '<button type="button" class="registrar-mais-link" data-acao="ag-equipe-livre">' + icone('mais', 16) + '<span>Não achei quem eu quero</span></button>';
  return blocoHTML('equipe', 'Equipe',
    '<div class="busca registrar-equipe-busca">' + icone('busca', 20, 'busca-icone') +
    '<input class="entrada" id="ag-equipe-busca" name="ag-equipe-busca" type="search" data-campo="ag-equipe-busca" value="' + esc(e.equipeBusca || '') + '"' +
    ' placeholder="Buscar nome ou apelido" autocomplete="off"></div>' +
    '<div data-parte="equipe-chips">' + chipsEquipeHTML(e, u) + '</div>' +
    (fixos ? '<div class="registrar-quem">' + fixos + '</div>' : '') +
    '<div class="registrar-equipe-escape">' + escape + '</div>' +
    '<div data-parte="equipe-nota">' + notaEquipeHTML(e, u, disp) + '</div>', { para: 'ag-equipe-busca' });
}

/* ---- Status e observações ---- */

function blocoStatusHTML(e) {
  if (e.editandoId) {
    const a = servico(e.editandoId);
    return blocoHTML('status', 'Status',
      '<div class="registrar-chips">' + (a ? ui.chip(dados.rotuloSimples(a.status), '', 'info') : '') + '</div>' +
      '<p class="registrar-nota">O status muda no próprio serviço, com um toque, e não aqui.</p>');
  }
  const hoje = e.cand.data === util.hojeISO();
  const andamento = e.statusInicial === 'em_andamento';
  const chips = chipRegistrarHTML(dados.STATUS_SIMPLES.agendado.rotulo, 'ag-status', 'agendado', !andamento) +
    '<button type="button" class="chip-registrar" data-acao="ag-status" data-valor="em_andamento"' + (andamento ? ' data-ativo' : '') +
    ' aria-pressed="' + (andamento ? 'true' : 'false') + '"' + (hoje ? '' : ' disabled') + '><span>' +
    esc(dados.STATUS_SIMPLES.em_andamento.rotulo) + '</span></button>';
  const nota = andamento
    ? 'Já nasce em andamento, como quando o grupo posta com "agora".'
    : hoje
      ? 'Nasce a realizar. Em andamento é para o que começa agora.'
      : 'Nasce a realizar. Em andamento só vale para serviço de hoje.';
  return blocoHTML('status', 'Status',
    '<div class="registrar-chips">' + chips + '</div><p class="registrar-nota">' + esc(nota) + '</p>');
}

function blocoObsAgendarHTML(e) {
  if (!e.obsAberta) {
    return '<div class="registrar-extra"><button type="button" class="registrar-mais-link" data-acao="ag-obs">' + icone('mais', 16) +
      '<span>Observação</span></button></div>';
  }
  return blocoHTML('obs', 'Observação',
    '<textarea class="areatexto" id="ag-obs" name="ag-obs" rows="3" data-campo="ag-obs"' +
    ' placeholder="Acesso, portaria, o que levar">' + esc(e.cand.obs || '') + '</textarea>', { para: 'ag-obs' });
}

/* ---- Rodapé e gravação ---- */

/** Só a data e o tipo de serviço seguram o botão; a hora só é cobrada de quem escolheu um quando que pede hora. */
function faltasAgendar(e) {
  const c = e.cand;
  const faltas = [];
  if (!c.data) faltas.push('Escolha a data');
  if (e.quando === 'hora' && !e.horaMarcada) faltas.push('Escolha a hora marcada');
  if (e.quando === 'depois_das' && !e.horaDepois) faltas.push('Diga depois de que horas');
  if (!c.tipoId && !String(e.tipoTexto || '').trim()) faltas.push('Escreva o tipo de serviço');
  return faltas;
}

function resumoAgendar(e) {
  const c = e.cand;
  const faltas = faltasAgendar(e);
  if (faltas.length) return { texto: faltas[0], tom: '' };
  const partes = [util.rotuloDia(c.data).toLowerCase(), dados.rotuloQuando(c).toLowerCase(), dados.nomeDoServico({ tipoId: c.tipoId, tipoLivre: e.tipoTexto })];
  const carro = c.carona ? dados.textoDaCarona(c) : nomeDoVeiculo(c.veiculoId ? dados.veiculoPorId(c.veiculoId) : null);
  if (carro) partes.push(carro);
  if (!dados.equipeDoServico(c).length && !pedacosSemCadastro(c.responsavelTexto).length) partes.push('sem equipe');
  return { texto: maiusculaInicial(partes.filter(Boolean).join(', ')), tom: 'ok' };
}

function rodapeRegistrarHTML(e) {
  const faltas = faltasAgendar(e);
  const resumo = resumoAgendar(e);
  const cancelar = e.editandoId ? '<button type="button" class="btn btn-fantasma registrar-cancelar" data-acao="ag-cancelar">Voltar sem salvar</button>' : '';
  return '<span class="registrar-motivo"' + (resumo.tom ? ' data-tom="' + resumo.tom + '"' : '') + ' aria-live="polite">' + esc(resumo.texto) + '</span>' + cancelar +
    '<button type="button" class="btn btn-primario registrar-gravar" data-acao="ag-gravar"' + (faltas.length ? ' disabled' : '') + '>' +
    (e.editandoId ? 'Salvar' : 'Agendar') + '</button>';
}

/* ---- Tela ---- */

function registrarHTML(e, u) {
  const c = e.cand;
  const restaurado = e.restaurado
    ? '<p class="registrar-nota registrar-rascunho">Rascunho restaurado. ' +
      '<button type="button" class="registrar-mais-link" data-acao="reg-limpar">Começar do zero</button></p>'
    : '';
  const editando = e.editandoId
    ? '<p class="registrar-nota registrar-rascunho">Você está corrigindo um serviço já agendado. Se o dia ou a hora mudarem, a equipe é avisada de novo.</p>'
    : '';
  const disp = c.data && c.horaInicio && c.horaFim && min(c.horaFim) > min(c.horaInicio)
    ? regras.disponibilidadeRecursos(c.data, c.horaInicio, c.horaFim, { ignorarId: e.editandoId || null })
    : null;
  return '<div class="registrar"' + (e.editandoId ? ' data-editando' : '') + '><div class="registrar-cartao">' +
    '<div class="registrar-corpo">' + restaurado + editando +
    (e.editandoId ? '' : blocoGrupoHTML(e)) +
    blocoDataHTML(e) + blocoClienteAgendarHTML(e) + blocoTipoServicoHTML(e, u) + blocoLocalHTML(e) +
    blocoVeiculoHTML(e, disp) + blocoEquipeHTML(e, u, disp) + blocoStatusHTML(e) + blocoObsAgendarHTML(e) +
    (e.avisoGravacao ? avisoHTML(e.avisoGravacao) : '') +
    '</div>' +
    '<div class="registrar-rodape" data-parte="rodape">' + rodapeRegistrarHTML(e) + '</div>' +
    '</div></div>';
}

/** O controle em foco, para o foco voltar ao mesmo lugar depois de redesenhar a tela (teclado e leitor de tela). */
function seletorDoFoco(raiz) {
  const el = document.activeElement;
  if (!el || !raiz.contains(el)) return '';
  const attr = (v) => String(v).replace(/["\\]/g, '\\$&');
  if (el.id) return '[id="' + attr(el.id) + '"]';
  const acao = el.getAttribute('data-acao');
  if (!acao) return '';
  let seletor = '[data-acao="' + attr(acao) + '"]';
  for (const nome of ['data-valor', 'data-id', 'data-pos']) {
    if (el.hasAttribute(nome)) seletor += '[' + nome + '="' + attr(el.getAttribute(nome)) + '"]';
  }
  return seletor;
}

/**
 * Redesenha a tela e devolve o foco: ao controle pedido em `focar` (um seletor, ou vários em ordem de preferência; vale
 * o primeiro que estiver visível), senão ao controle que estava em foco antes.
 */
function renderRegistrar(raiz, e, u, focar) {
  const caixa = raiz.querySelector('[data-parte="registrar"]');
  if (!caixa) return;
  const pedidos = [].concat(focar || []).filter(Boolean);
  const candidatos = pedidos.length ? pedidos : [seletorDoFoco(raiz)].filter(Boolean);
  caixa.innerHTML = registrarHTML(e, u);
  rolarHorarios(raiz);
  for (const seletor of candidatos) {
    let alvo = null;
    try { alvo = raiz.querySelector(seletor); } catch (erro) { alvo = null; }
    if (!alvo || alvo.disabled || alvo.offsetParent === null) continue;
    try { alvo.focus({ preventScroll: !pedidos.length }); } catch (erro) { /* ignora */ }
    return;
  }
}

/** Atualiza só o rodapé e a linha de tradução: usado enquanto a pessoa digita, para o foco e o cursor não saltarem. */
function atualizarRodapeRegistrar(raiz, e) {
  const rodape = raiz.querySelector('[data-parte="rodape"]');
  if (rodape) rodape.innerHTML = rodapeRegistrarHTML(e);
  const traducao = raiz.querySelector('[data-parte="traducao"]');
  if (traducao) traducao.outerHTML = traducaoHTML(e);
}

/**
 * Candidato pronto para salvarServico: os pares id mais texto resolvidos (DIRECAO-2 2.2), o quando com as horas do
 * momento do toque (é aí que "agora" vira hora), as paradas limpas e o carro conforme o modo escolhido.
 */
function candidatoAgendar(e, u) {
  aplicarQuando(e);
  const c = e.cand;
  const texto = String(e.tipoTexto || '').trim();
  let tipo = c.tipoId ? dados.tipoPorId(c.tipoId) : null;
  /* O nome escrito igual ao de um tipo do cadastro vira o tipo cadastrado, que traz setor, duração e checklist. */
  if (!tipo && texto) {
    const alvo = util.normalizar(texto).trim();
    tipo = tiposPermitidos(u, null).find((t) => util.normalizar(t.nome).trim() === alvo) || null;
  }
  const local = String(e.localTexto || '').trim();
  /* O endereço do cliente vinculado só continua valendo enquanto a pessoa não reescreve o local à mão. */
  const enderecoVale = !!c.clienteId && !!c.endereco && local === util.enderecoTexto(c.endereco);
  const paradas = (e.paradas || [])
    .map((p) => ({ localTexto: String(p.localTexto || '').trim(), clienteNome: p.comCliente ? String(p.clienteNome || '').trim() : '' }))
    .filter((p) => p.localTexto || p.clienteNome);
  const modo = e.carroModo;
  const carona = modo === 'carona' && c.carona && c.carona.veiculoId ? { veiculoId: c.carona.veiculoId } : null;
  return Object.assign({}, c, {
    tipoId: tipo ? tipo.id : null,
    /* Sem tipo do cadastro, o setor que o registro já tinha continua (o leitor do grupo empresta o setor de um tipo parecido). */
    setorId: tipo ? (c.tipoId === tipo.id && c.setorId ? c.setorId : tipo.setorPadrao) : (c.setorId || null),
    tipoLivre: tipo && util.normalizar(texto).trim() === util.normalizar(tipo.nome).trim() ? '' : texto,
    clienteNome: c.clienteId ? '' : String(e.clienteTexto || '').trim(),
    endereco: enderecoVale ? c.endereco : null,
    enderecoAConfirmar: false,
    localTexto: enderecoVale ? '' : local,
    paradas,
    veiculoId: modo === 'carro' ? c.veiculoId || null : null,
    carona,
    /* "De carona" sem dizer em qual carro fica escrito no veículo, como o grupo escreve, e não reserva nada. */
    veiculoTexto: modo === 'texto' ? String(c.veiculoTexto || '').trim() : (modo === 'carona' && !carona ? 'carona' : ''),
    semCarroConfirmado: modo === 'sem',
    depoisDeId: c.depoisDeId || null,
    origem: e.editandoId ? (c.origem || 'app') : 'app'
  });
}

function gravarAgendamento(e, u, raiz) {
  const faltas = faltasAgendar(e);
  if (faltas.length) { ui.toast(faltas[0], 'erro'); return; }
  const cand = candidatoAgendar(e, u);
  const r = e.editandoId
    ? salvarServico(cand, { id: e.editandoId })
    : salvarServico(cand, { acaoAuditoria: 'registro_rapido', status: e.statusInicial === 'em_andamento' ? 'em_andamento' : null });
  if (!r.ok) {
    e.avisoGravacao = r.erros[0].mensagem;
    ui.toast(r.erros[0].mensagem, 'erro');
    renderRegistrar(raiz, e, u);
    return;
  }
  if (e.editandoId) {
    registrarAtivo = null;
    ui.toast('Alterações salvas');
    ui.voltar();
    return;
  }
  /* A tela volta em branco por baixo da folha de confirmação, no mesmo dia: quem agenda na véspera costuma postar
     vários serviços do dia seguinte, um atrás do outro. */
  limparRascunho(u);
  const novo = criarEstadoAgendar(e.query, e.chave, u, { semRascunho: true });
  if (cand.data >= util.hojeISO()) { novo.cand.data = cand.data; novo.mes = util.inicioMes(cand.data); aplicarQuando(novo); }
  registrarAtivo = novo;
  renderRegistrar(raiz, novo, u);
  abrirConfirmacaoAgendado(r.agendamento.id, r.conflitos || []);
}

/**
 * Desfaz um agendamento recém-criado: tira o serviço da sequência da rota, remove o documento e os avisos que ele
 * gerou, e deixa a linha na auditoria. Só existe na folha de confirmação, para quem acabou de criar.
 */
function desfazerRegistro(id) {
  const a = servico(id);
  if (!a) return;
  if (a.depoisDeId || repo.listar('agendamentos', (x) => x.depoisDeId === id).length) regras.inserirNaSequencia(id, null);
  repo.transacao(() => {
    auditarServico(a, 'status_desfeito', { motivo: 'Agendamento desfeito e removido' });
    for (const n of repo.listar('notificacoes', (x) => x.link === '#/servico/' + id)) repo.remover('notificacoes', n.id);
    repo.remover('agendamentos', id);
  });
  ui.toast('Agendamento desfeito');
  ui.rerender();
}

/* ---- Folha de confirmação ---- */

/** Para onde vai o "Ver no dia": a tela Hoje quando o serviço é de hoje, senão o dia no Calendário. */
function rotaDoDia(iso) {
  if (iso === util.hojeISO() && ui.rotaRegistrada('#/hoje')) return '#/hoje';
  const dia = '#/agenda/dia/' + iso;
  if (ui.rotaRegistrada(dia)) return dia;
  return ui.rotaRegistrada('#/servicos/proximos') ? '#/servicos/proximos' : '#/hoje';
}

function confirmacaoHTML(id, u, conflitos) {
  const a = servico(id);
  if (!a) return avisoHTML('O agendamento não foi encontrado depois de gravar.');
  const titulo = tituloServico(a);
  /* "Amanhã, quarta, 16/12, primeiro horário": o mesmo texto da linha de tradução da tela, sem repetir o dia da semana
     quando a data não é hoje nem amanhã. */
  const hoje = util.hojeISO();
  const quando = maiusculaInicial((a.data === hoje ? ['Hoje'] : a.data === util.addDias(hoje, 1) ? ['Amanhã'] : [])
    .concat(diaDaSemanaCurto(a.data), util.fmtData(a.data).slice(0, 5), textoDoQuando(a)).join(', '));
  const equipe = dados.cientesDe(a);
  const livres = pedacosSemCadastro(a.responsavelTexto);
  const avisados = equipe.filter((p) => !p.dispensa).map((p) => p.nome);
  let nota;
  if (!equipe.length && !livres.length) {
    nota = '<div class="registrar-fim-aviso">' + icone('alerta', 16) + '<span>Ninguém foi marcado na equipe.</span>' +
      '<button type="button" class="btn btn-secundario btn-pq" data-acao="fim-sou-eu">Sou eu que vou</button></div>';
  } else if (avisados.length) {
    nota = '<p class="registrar-nota">' + esc(listarNomes(avisados) + (avisados.length > 1 ? ' receberam o aviso e podem marcar Ciente.' : ' recebeu o aviso e pode marcar Ciente.')) + '</p>';
  } else {
    nota = '';
  }
  const graves = (conflitos || []).filter((k) => k.severidade !== 'aviso').slice(0, 2)
    .map((k) => '<p class="registrar-nota registrar-ocupado">' + icone('alerta', 16) + '<span>' + esc(textoConflito(k)) + '</span></p>').join('');
  /* A prévia sai sem o pino; a mensagem copiada leva o pino no título, como o grupo reconhece. */
  const mensagem = ponte.mensagemDoServico(a, Object.assign(contextoDaMensagem(a), { pino: false }));
  return '<div class="registrar-fim">' +
    '<div class="registrar-fim-topo"><span class="registrar-fim-marca">' + icone('check', 22) + '</span>' +
    '<div><div class="registrar-fim-titulo">' + esc(titulo) + '</div><p class="registrar-fim-linha">' + esc(quando) + '</p></div></div>' +
    nota + graves +
    '<div class="registrar-subrotulo">Mensagem para o grupo</div>' +
    '<pre class="registrar-fim-msg" tabindex="0">' + esc(mensagem) + '</pre>' +
    '<div class="registrar-fim-acoes">' +
    '<button type="button" class="btn btn-primario" data-acao="fim-copiar">' + icone('copiar', 18) + '<span>Copiar para o grupo</span></button>' +
    '<button type="button" class="btn btn-secundario" data-acao="fim-outro">' + icone('mais', 18) + '<span>Agendar outro</span></button>' +
    '<button type="button" class="btn btn-secundario" data-acao="fim-ver">' + icone('calendario', 18) + '<span>Ver no dia</span></button>' +
    '</div>' +
    '<button type="button" class="registrar-mais-link registrar-fim-desfazer" data-acao="fim-desfazer">Agendei errado, desfazer</button>' +
    '</div>';
}

/**
 * A folha que fecha o agendamento: o que ficou gravado, a mensagem no formato do grupo (com a linha Equipe) pronta
 * para copiar, "Agendar outro" e "Ver no dia". O app copia e avisa; não abre o WhatsApp nem manda nada sozinho.
 */
function abrirConfirmacaoAgendado(id, conflitos) {
  const u = usuarioAtual();
  const { el, fechar } = ui.abrirSheet({ titulo: 'Agendado', corpo: '<div data-parte="fim">' + confirmacaoHTML(id, u, conflitos) + '</div>' });
  const pintar = () => { const caixa = el.querySelector('[data-parte="fim"]'); if (caixa) caixa.innerHTML = confirmacaoHTML(id, u, conflitos); };
  ui.delegar(el, '[data-acao]', 'click', (acao) => {
    if (acao.startsWith('ui:')) return;
    const a = servico(id);
    if (acao === 'fim-copiar') { copiarParaGrupo(id); return; }
    if (acao === 'fim-outro') { fechar(); return; }
    if (acao === 'fim-ver') { fechar(); ui.irPara(rotaDoDia(a ? a.data : util.hojeISO())); return; }
    if (acao === 'fim-desfazer') { fechar(); desfazerRegistro(id); return; }
    if (acao === 'fim-sou-eu' && a && u) {
      const r = salvarServico({ responsaveis: unicos((a.responsaveis || []).concat(u.id)) }, { id });
      if (!r.ok) ui.toast(r.erros[0].mensagem, 'erro');
      pintar();
    }
  });
}

/* ---- Ações e campos ---- */

/** Liga um tipo do cadastro ao candidato: setor, duração e checklist vêm dele. */
function escolherTipo(e, tipo) {
  e.cand.tipoId = tipo.id;
  e.cand.setorId = tipo.setorPadrao;
  e.tipoTexto = tipo.nome;
  e.duracaoMin = 0;
  aplicarQuando(e);
}

function soltarTipo(e, texto) {
  e.cand.tipoId = null;
  e.cand.setorId = null;
  e.tipoTexto = texto;
  e.duracaoMin = 0;
  aplicarQuando(e);
}

function vincularCliente(e, id) {
  const cli = dados.clientePorId(id);
  if (!cli) return;
  const c = e.cand;
  c.clienteId = cli.id;
  e.clienteTexto = cli.nome;
  const end = (cli.enderecos || [])[0];
  if (end && !String(e.localTexto || '').trim()) {
    c.endereco = snapshotEndereco(end);
    e.localTexto = util.enderecoTexto(c.endereco);
  }
}

/** Troca o modo do carro limpando o que era do modo anterior; tocar de novo no que já está escolhido desmarca. */
function escolherCarro(e, modo, id) {
  const c = e.cand;
  const mesmo = e.carroModo === modo && (modo !== 'carro' || c.veiculoId === id);
  c.veiculoId = null;
  c.semCarroConfirmado = false;
  c.veiculoTexto = '';
  if (modo !== 'carona' || mesmo) c.carona = null;
  e.carroModo = mesmo ? '' : modo;
  if (!mesmo && modo === 'carro') c.veiculoId = id;
  if (!mesmo && modo === 'sem') c.semCarroConfirmado = true;
  aplicarQuando(e);
}

/** Aplica uma sugestão tocada ao campo de onde ela saiu. */
function aplicarSugestao(e, el) {
  const chave = el.getAttribute('data-chave');
  const valor = el.getAttribute('data-valor') || '';
  const id = el.getAttribute('data-id') || '';
  const pos = Number(el.getAttribute('data-pos'));
  const parada = (e.paradas || [])[pos];
  if (chave === 'cliente') {
    if (id) vincularCliente(e, id);
    else { e.clienteTexto = valor; e.cand.clienteId = null; }
    return '#ag-tipo-texto';
  }
  if (chave === 'tipo') {
    const tipo = id ? dados.tipoPorId(id) : null;
    if (tipo) escolherTipo(e, tipo); else soltarTipo(e, valor);
    return '#ag-local';
  }
  if (chave === 'local') { e.localTexto = valor; return '#ag-local'; }
  if (chave === 'parada-local' && parada) parada.localTexto = valor;
  if (chave === 'parada-cliente' && parada) parada.clienteNome = valor;
  return '';
}

/** Ações da tela Agendar. Devolve true quando tratou. */
function acaoRegistrar(acao, el, e, u, raiz) {
  const c = e.cand;
  const valor = el.getAttribute('data-valor');
  const id = el.getAttribute('data-id');
  const pos = Number(el.getAttribute('data-pos'));
  const feito = (focar) => { e.avisoGravacao = ''; guardarRascunho(e, u); renderRegistrar(raiz, e, u, focar); };
  if (ACOES_DO_CALENDARIO.has(acao)) {
    tratarAcaoQuando(acao, el, c, e);
    if (acao === 'escolher-dia') { e.calendarioAberto = false; aplicarQuando(e); anunciarDia(e); feito(['.cal-dia[data-escolhido]', '[data-acao="ag-calendario"]']); return true; }
    feito(acao === 'mostrar-assim-mesmo' ? '' : '[data-acao="' + acao + '"]');
    return true;
  }
  switch (acao) {
    case 'ag-dia':
      c.data = valor;
      e.mes = util.inicioMes(valor);
      e.calendarioAberto = false;
      e.horaProvisoria = '';
      aplicarQuando(e);
      feito();
      return true;
    case 'ag-calendario':
      e.calendarioAberto = !e.calendarioAberto;
      renderRegistrar(raiz, e, u);
      return true;
    case 'ag-quando': {
      if (!dados.QUANDOS[valor]) return true;
      if (valor === 'hora') e.horas = e.quando === 'hora' ? !e.horas : !e.horaMarcada;
      else e.horas = false;
      e.quando = valor;
      e.horaProvisoria = '';
      /* "Agora" é o serviço que já começa: o status acompanha, a menos que a pessoa já tenha escolhido o status à mão. */
      if (!e.statusTocado && !e.editandoId) e.statusInicial = valor === 'agora' ? 'em_andamento' : 'agendado';
      aplicarQuando(e);
      feito(valor === 'depois_das' && !e.horaDepois ? '#ag-hora-depois' : '');
      return true;
    }
    case 'reg-horario':
      e.horaProvisoria = e.horaProvisoria === valor ? '' : valor;
      renderRegistrar(raiz, e, u);
      return true;
    case 'confirmar-horario':
      e.horaMarcada = valor;
      e.horaProvisoria = '';
      e.horas = false;
      aplicarQuando(e);
      feito('[data-acao="ag-quando"][data-valor="hora"]');
      return true;
    case 'escolher-duracao':
      e.duracaoMin = Number(valor) || 0;
      aplicarQuando(e);
      feito();
      return true;
    case 'ag-depois':
      e.horaDepois = HORA_HHMM.test(valor || '') ? valor : '';
      aplicarQuando(e);
      feito();
      return true;
    case 'ag-tipo': {
      const tipo = dados.tipoPorId(valor);
      if (!tipo) return true;
      if (c.tipoId === tipo.id) soltarTipo(e, ''); else escolherTipo(e, tipo);
      feito();
      return true;
    }
    case 'ag-tipo-texto': {
      const mesmo = !c.tipoId && util.normalizar(e.tipoTexto || '').trim() === util.normalizar(valor || '').trim();
      soltarTipo(e, mesmo ? '' : String(valor || ''));
      feito();
      return true;
    }
    case 'ag-outro-tipo':
      abrirFolhaTipos(e, u, () => feito());
      return true;
    case 'ag-sugestao':
      feito(aplicarSugestao(e, el));
      return true;
    case 'ag-soltar-cliente':
      c.clienteId = null;
      c.endereco = null;
      feito('#ag-cliente');
      return true;
    case 'ag-parada-mais':
      if (e.paradas.length < MAX_PARADAS) e.paradas.push({ localTexto: '', clienteNome: '', comCliente: false });
      feito('[data-campo="ag-parada-local"][data-pos="' + (e.paradas.length - 1) + '"]');
      return true;
    case 'ag-parada-tirar':
      e.paradas.splice(pos, 1);
      feito('[data-acao="ag-parada-mais"]');
      return true;
    case 'ag-parada-com-cliente':
      if (e.paradas[pos]) e.paradas[pos].comCliente = true;
      feito('[data-campo="ag-parada-cliente"][data-pos="' + pos + '"]');
      return true;
    case 'ag-carro':
      escolherCarro(e, 'carro', id);
      feito();
      return true;
    case 'ag-sem-carro':
      escolherCarro(e, 'sem', null);
      feito();
      return true;
    case 'ag-carona':
      escolherCarro(e, 'carona', null);
      feito();
      return true;
    case 'ag-carro-texto':
      escolherCarro(e, 'texto', null);
      feito();
      return true;
    case 'ag-carona-carro':
      c.carona = c.carona && c.carona.veiculoId === valor ? null : { veiculoId: valor };
      aplicarQuando(e);
      feito();
      return true;
    case 'ag-sequencia':
      c.depoisDeId = id || null;
      feito();
      return true;
    case 'ag-pessoa':
      if (!id) return true;
      c.responsaveis = (c.responsaveis || []).includes(id) ? c.responsaveis.filter((x) => x !== id) : unicos((c.responsaveis || []).concat(id));
      feito();
      return true;
    case 'ag-tirar-texto':
      c.responsavelTexto = pedacosSemCadastro(c.responsavelTexto).filter((x) => x !== valor).join(', ');
      feito('#ag-equipe-busca');
      return true;
    case 'ag-tirar-equipe':
      c.equipeId = null;
      feito('#ag-equipe-busca');
      return true;
    case 'ag-equipe-todos':
      e.equipeTodos = !e.equipeTodos;
      renderRegistrar(raiz, e, u);
      return true;
    case 'ag-equipe-livre':
      e.equipeLivreAberto = true;
      renderRegistrar(raiz, e, u, '#ag-equipe-livre');
      return true;
    case 'ag-equipe-livre-gravar': {
      const campo = raiz.querySelector('#ag-equipe-livre');
      const texto = String(campo ? campo.value : e.equipeLivreTexto || '').replace(/,/g, ' ').trim();
      if (!texto) return true;
      c.responsavelTexto = unicos(pedacosSemCadastro(c.responsavelTexto).concat(texto)).join(', ');
      e.equipeLivreTexto = '';
      e.equipeLivreAberto = false;
      feito('[data-acao="ag-equipe-livre"]');
      return true;
    }
    case 'ag-status':
      e.statusInicial = valor === 'em_andamento' && c.data === util.hojeISO() ? 'em_andamento' : 'agendado';
      e.statusTocado = true;
      feito();
      return true;
    case 'ag-obs':
      e.obsAberta = true;
      renderRegistrar(raiz, e, u, '#ag-obs');
      return true;
    case 'ag-gravar':
      gravarAgendamento(e, u, raiz);
      return true;
    case 'ag-cancelar':
      registrarAtivo = null;
      ui.voltar();
      return true;
    case 'reg-ler-grupo': {
      const area = raiz.querySelector('[data-campo="reg-grupo"]');
      if (area) e.textoGrupo = area.value;
      lerComoNoGrupo(e);
      return true;
    }
    case 'reg-limpar':
      limparRascunho(u);
      registrarAtivo = criarEstadoAgendar(e.query, e.chave, u, { semRascunho: true });
      renderRegistrar(raiz, registrarAtivo, u);
      return true;
    case 'colar-grupo':
      abrirColarDoWhatsApp({ aoGravar: () => { registrarAtivo = null; } });
      return true;
    default:
      return false;
  }
}

/** Anúncio do dia escolhido para quem usa leitor de tela: a data por extenso e o que ficou marcado. */
function anunciarDia(e) {
  if (!e.cand.data) return;
  ui.anunciar(util.fmtDataExtensa(e.cand.data) + ', ' + textoDoQuando(e.cand, { agora: true }));
}

/** Campos de texto da tela. Atualiza só o que precisa, para o cursor não saltar. */
function campoRegistrar(el, e, u, raiz) {
  const campo = el.getAttribute('data-campo');
  const valor = el.value;
  const pos = Number(el.getAttribute('data-pos'));
  switch (campo) {
    case 'ag-tipo-texto': {
      e.tipoTexto = valor;
      /* Digitar por cima desfaz o vínculo com o tipo cadastrado: o que ficar vai em tipoLivre. */
      if (e.cand.tipoId && valor !== (dados.tipoPorId(e.cand.tipoId) || {}).nome) { e.cand.tipoId = null; e.cand.setorId = null; e.duracaoMin = 0; aplicarQuando(e); }
      const chips = raiz.querySelector('[data-parte="tipo-chips"]');
      if (chips) chips.innerHTML = chipsTipoHTML(e, u);
      atualizarRodapeRegistrar(raiz, e);
      break;
    }
    case 'ag-cliente':
      e.clienteTexto = valor;
      if (e.cand.clienteId) { e.cand.clienteId = null; e.cand.endereco = null; }
      break;
    case 'ag-local':
      e.localTexto = valor;
      break;
    case 'ag-parada-local':
      if (e.paradas[pos]) e.paradas[pos].localTexto = valor;
      break;
    case 'ag-parada-cliente':
      if (e.paradas[pos]) e.paradas[pos].clienteNome = valor;
      break;
    case 'ag-obs':
      e.cand.obs = valor;
      break;
    case 'ag-hora-manual':
      if (!HORA_HHMM.test(valor)) return;
      e.horaMarcada = valor;
      e.horaProvisoria = '';
      aplicarQuando(e);
      atualizarRodapeRegistrar(raiz, e);
      break;
    case 'ag-hora-depois':
      e.horaDepois = HORA_HHMM.test(valor) ? valor : '';
      aplicarQuando(e);
      atualizarRodapeRegistrar(raiz, e);
      break;
    case 'ag-equipe-busca': {
      e.equipeBusca = valor;
      const chips = raiz.querySelector('[data-parte="equipe-chips"]');
      if (chips) chips.innerHTML = chipsEquipeHTML(e, u);
      return;
    }
    case 'ag-equipe-livre':
      e.equipeLivreTexto = valor;
      return;
    case 'reg-grupo':
      /* A caixa nasce com uma linha e cresce até quatro, sem redesenhar: redesenhar aqui tiraria o cursor do lugar. */
      e.textoGrupo = valor;
      el.rows = Math.min(4, Math.max(1, valor.split('\n').length));
      return;
    default:
      return;
  }
  if (el.hasAttribute('data-sugere')) mostrarSugestoes(raiz, e, u, el);
  guardarRascunho(e, u);
}

/** Folha com a grade de tipos do cadastro, com o filtro de setor em chips (DIRECAO-2 3.3). */
function abrirFolhaTipos(e, u, aoEscolher) {
  const estado = { setor: '' };
  const grupos = gruposDeTipos(u, e.cand.tipoId);
  const corpo = () => {
    const chips = grupos.length > 1
      ? '<div class="tipos-filtro" role="group" aria-label="Filtrar por setor">' +
        '<button type="button" class="chip chip-escolha" data-acao="filtrar-setor" data-valor=""' + (estado.setor ? '' : ' data-ativo') +
        ' aria-pressed="' + (estado.setor ? 'false' : 'true') + '">Todos</button>' +
        grupos.map(([setorId]) => {
          const ativo = estado.setor === setorId;
          const nome = setorId === 'outros' ? 'Outros' : dados.setorPorId(setorId).nome;
          return '<button type="button" class="chip chip-escolha" data-acao="filtrar-setor" data-valor="' + esc(setorId) + '"' +
            (ativo ? ' data-ativo' : '') + ' aria-pressed="' + (ativo ? 'true' : 'false') + '">' + esc(nome) + '</button>';
        }).join('') + '</div>'
      : '';
    const lista = [];
    for (const [setorId, tipos] of grupos) {
      if (estado.setor && setorId !== estado.setor) continue;
      for (const t of tipos) lista.push(t);
    }
    return chips + (lista.length
      ? '<div class="tipos-grade">' + lista.map((t) => cartaoTipoHTML(t, { acao: 'escolher-tipo-folha', ativo: e.cand.tipoId === t.id })).join('') + '</div>'
      : '<p class="agendar-nota">Nenhum tipo neste setor.</p>');
  };
  const { el, fechar } = ui.abrirSheet({ titulo: 'Escolher o tipo', corpo: '<div data-parte="tipos">' + corpo() + '</div>' });
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao === 'filtrar-setor') {
      estado.setor = alvo.getAttribute('data-valor') || '';
      const caixa = el.querySelector('[data-parte="tipos"]');
      if (caixa) caixa.innerHTML = corpo();
      return;
    }
    if (acao !== 'escolher-tipo-folha') return;
    const tipo = dados.tipoPorId(alvo.getAttribute('data-id'));
    if (!tipo) return;
    escolherTipo(e, tipo);
    fechar();
    if (typeof aoEscolher === 'function') aoEscolher();
  });
}

/**
 * A tela Agendar serviço (GRUPO-DEZ-2026, seção 5, item 1), na rota #/registrar. É o modelo do grupo, campo por campo e
 * na mesma ordem: Data, Cliente, Tipo de serviço, Local, Veículo, Equipe e Status. Aceita os parâmetros de consulta de
 * #/servico/novo (data, inicio, tipo, cliente, veiculo, equipe e resp) e `editar`, com o id de um serviço que já existe.
 * @param {{params:object, query:object, alvo:HTMLElement, usuario:object}} ctx
 */
export function telaRegistrar(ctx) {
  const { alvo } = ctx;
  const query = ctx.query || {};
  const u = ctx.usuario || usuarioAtual();
  if (!u || !dados.pode('criarServico', u)) {
    telaErro(alvo, 'Você não pode agendar serviços', 'Peça a um atendente ou à gestão.');
    return;
  }
  if (query.editar) {
    const original = servico(query.editar);
    if (!original) { telaErro(alvo, 'Serviço não encontrado', 'Ele pode ter sido removido ou o endereço está errado.'); return; }
    if (!podeEditarServico(original, u)) {
      telaErro(alvo, 'Você não pode editar este serviço', regras.statusAtivo(original.status) ? 'Só quem agendou ou a gestão corrige o serviço.' : 'Serviço encerrado não pode ser editado.');
      return;
    }
    /* O despacho da loja tem cliente, endereço e conflito obrigatórios, e continua no formulário completo. */
    if (ehDespacho(original.origem)) { ui.irPara('#/servico/' + original.id + '/editar', { substituir: true }); return; }
  }
  const chave = 'registrar:' + u.id + ':' + JSON.stringify(query);
  if (!registrarAtivo || registrarAtivo.chave !== chave) registrarAtivo = criarEstadoAgendar(query, chave, u);
  const editando = !!registrarAtivo.editandoId;
  const cab = ui.montarCabecalho({
    voltar: true, titulo: editando ? 'Editar serviço' : 'Agendar serviço',
    acoes: editando ? '' : '<button type="button" class="btn-icone registrar-colar" data-acao="colar-grupo" aria-label="Colar do WhatsApp">' +
      icone('nota', 22) + '<span class="registrar-colar-rotulo">Colar do WhatsApp</span></button>'
  });
  if (cab) ui.delegar(cab, '[data-acao="colar-grupo"]', 'click', () => abrirColarDoWhatsApp({ aoGravar: () => { registrarAtivo = null; } }));
  /* Os ouvintes leem sempre registrarAtivo: depois de gravar, a tela troca de estado sem trocar de ouvinte. */
  const estado = () => registrarAtivo;
  let timerSugestoes = null;
  ui.renderizar(alvo, '<div data-parte="registrar">' + registrarHTML(registrarAtivo, u) + '</div>', (raiz) => {
    ui.delegar(raiz, '[data-acao]', 'click', (acao, el) => {
      if (acao.startsWith('ui:') || !estado()) return;
      acaoRegistrar(acao, el, estado(), u, raiz);
    });
    ui.delegar(raiz, '[data-campo]', 'input', (acao, el) => { if (estado()) campoRegistrar(el, estado(), u, raiz); });
    /* Sair da caixa com conteúdo lê sozinho (DIRECAO-3 5.4); o clique em "Ler" que vier logo depois encontra a
       folha já aberta e não repete. */
    ui.delegar(raiz, '[data-campo="reg-grupo"]', 'change', (acao, el) => {
      const e = estado();
      if (!e) return;
      e.textoGrupo = el.value;
      if (String(e.textoGrupo || '').trim()) lerComoNoGrupo(e);
    });
    /* Sugestões: aparecem com o foco e somem pouco depois de sair do campo, para o toque na sugestão ainda chegar. O
       mousedown segura o foco no campo enquanto a sugestão é tocada. */
    ui.delegar(raiz, '[data-sugere]', 'focusin', (acao, el) => { clearTimeout(timerSugestoes); if (estado()) mostrarSugestoes(raiz, estado(), u, el); });
    ui.delegar(raiz, '[data-sugere]', 'focusout', () => { clearTimeout(timerSugestoes); timerSugestoes = setTimeout(() => limparSugestoes(raiz), 220); });
    ui.delegar(raiz, '.registrar-sugestao', 'mousedown', (acao, el, ev) => ev.preventDefault());
    ui.delegar(raiz, '#ag-equipe-livre', 'keydown', (acao, el, ev) => {
      if (ev.key !== 'Enter' || !estado()) return;
      ev.preventDefault();
      acaoRegistrar('ag-equipe-livre-gravar', el, estado(), u, raiz);
    });
    ligarTecladoCalendario(raiz);
    rolarHorarios(raiz);
  });
}

/**
 * Teclado no calendário do mês (DIRECAO-2, seção 7): setas andam nos dias, Enter escolhe, Esc fecha o calendário no
 * celular. O anúncio do dia escolhido sai pelo aria-live da linha de tradução.
 */
function ligarTecladoCalendario(raiz) {
  /* Por ui.delegar, que guarda o ouvinte para a próxima renderização limpar; addEventListener solto aqui
     empilharia um ouvinte por render. */
  ui.delegar(raiz, '.cal-dia', 'keydown', (acao, alvo, ev) => {
    if (ev.key === 'Escape') {
      const botao = raiz.querySelector('[data-acao="ag-calendario"][aria-expanded="true"]');
      if (botao && botao.offsetParent !== null) { ev.preventDefault(); botao.click(); }
      return;
    }
    const passo = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[ev.key];
    if (!passo) return;
    ev.preventDefault();
    const dias = Array.from(raiz.querySelectorAll('.cal-dia'));
    const atual = dias.indexOf(alvo);
    for (let i = atual + passo; i >= 0 && i < dias.length; i += (passo > 0 ? 1 : -1)) {
      if (!dias[i].disabled) { dias[i].focus(); return; }
    }
  });
}

/** #/agendar e #/agendar/:tipo viram #/registrar, preservando o tipo e a consulta (DIRECAO-2 3.6). */
function redirecionarParaRegistrar(ctx) {
  const query = Object.assign({}, ctx.query || {});
  if (ctx.params && ctx.params.tipo) query.tipo = ctx.params.tipo;
  ui.irPara('#/registrar' + ui.montarQuery(query), { substituir: true });
}

/* ================================================================== */
/* A ponte com o grupo AGENDA GREEN (DIRECAO-2, seção 5)               */
/* ================================================================== */

/** Contexto de mensagemDoServico: os textos já resolvidos pelos pares id mais texto de 2.2. */
function contextoDaMensagem(a) {
  /* A linha Equipe (GRUPO-DEZ-2026, seção 5, item 4): quem vai, com o nome que o leitor casa de volta, mais quem só
     existe em texto. Quem agendou não entra por ter agendado: no despacho ele não está na equipe. Sem equipe nenhuma
     a linha sai vazia; `autorTexto` é quem agendou (o remetente da mensagem colada), nunca quem vai. */
  const equipe = dados.equipeDoServico(a).map((id) => dados.nomeNaEquipe(id)).filter(Boolean)
    .concat(pedacosSemCadastro(a.responsavelTexto));
  const carona = dados.carroDaCarona(a);
  return {
    nomeServico: dados.nomeDoServico(a),
    nomeCliente: dados.nomeDoCliente(a),
    nomeCarro: dados.nomeDoCarro(a),
    nomeCarona: carona ? String(carona.apelido || carona.nome || '') : '',
    local: dados.localDe(a),
    equipe,
    assinatura: '',
    statusSimples: mapaStatusSimples()
  };
}

/**
 * "Copiar para o grupo" (5.1): o registro no formato da variante mais completa do grupo, com o pino no título e a
 * linha Equipe, como o time reconhece. O app copia e avisa; não abre o WhatsApp e não manda nada sozinho.
 * @param {string} id @returns {Promise<boolean>}
 */
export async function copiarParaGrupo(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return false;
  const texto = ponte.mensagemDoServico(a, contextoDaMensagem(a));
  const ok = await copiarTexto(texto);
  if (!ok) { ui.toast('Não consegui copiar. Copie o texto à mão.', 'erro'); return false; }
  repo.transacao(() => auditarServico(a, 'mensagem_copiada'));
  ui.toast('Mensagem copiada. Cole no grupo AGENDA GREEN');
  return true;
}

/**
 * Contexto de lerMensagens: tudo que o analisador precisa saber, sem ele importar dados.js.
 * @param {object} u quem está com o app na mão
 * @param {boolean} [escrita] o texto foi digitado por `u` em "Escrever como no grupo": aí ele é quem escreveu (o "eu"
 *   e quem agendou). Texto colado do grupo não tem essa marca: quem cola não é quem escreveu.
 */
function contextoDaLeitura(u, escrita) {
  return {
    hoje: util.hojeISO(),
    escrita: !!escrita,
    tipos: dados.tiposAtivos(),
    veiculos: dados.veiculosAtivos(),
    /* Com as contas compartilhadas juntas (DIRECAO-3 6.2): sem elas "Rafa" casaria sozinho com a Rafaela e a
       ambiguidade nunca apareceria. Quem não pode ser responsável é barrado depois, no próprio leitor. */
    usuarios: dados.usuariosParaAssinatura(),
    clientes: repo.listar('clientes', (c) => c.ativo !== false),
    usuario: u ? { id: u.id, perfil: u.perfil } : null,
    criarServico: dados.pode('criarServico', u),
    /* A tabela de lugares (DIRECAO-3 2.1) para o check-in de uma palavra casar também pelo rótulo. */
    lugares: dados.LUGARES,
    horasDoPeriodo: (iso, periodo, setorId) => regras.horasDoPeriodo(iso, periodo, setorId),
    /* O relógio de quem cola: dá a hora de um "agora" de hoje e deixa a caixa Em andamento de um serviço que ainda
       não começou virar A realizar (GRUPO-DEZ-2026 1.7). */
    agoraMin: util.agoraMin()
  };
}

/* ---- Conferência (DIRECAO-3 5.3): edita, divide, junta, resolve ambiguidade e grava presença junto ---- */

/** O aviso do cartão que nasceu de "Dividir"; sai sozinho quando a pessoa escreve o que vai ser feito. */
const AVISO_DIVIDIDO = 'Escreva o que vai ser feito neste segundo registro';

/** "rafa" no texto colado vira "Quem é Rafa?": a pergunta é da interface, e a interface começa com maiúscula. */
const maiusculaInicial = (texto) => { const t = String(texto || ''); return t ? t[0].toUpperCase() + t.slice(1) : t; };

/** As três tarjas de confiança do topo do cartão, na régua de 5.3 item 4. */
const TARJAS_CONFIANCA = {
  alta: { rotulo: 'Li do modelo', tom: 'alta' },
  media: { rotulo: 'Li de uma lista', tom: 'media' },
  baixa: { rotulo: 'Li por conta própria, confira', tom: 'baixa' }
};

/** O que o seletor de status oferece na conferência: os quatro do grupo, sem o cancelado. */
const STATUS_CONFERENCIA = [
  { valor: 'confirmado', rotulo: dados.STATUS_SIMPLES.agendado.rotulo },
  { valor: 'em_andamento', rotulo: 'Em andamento' },
  { valor: 'concluido', rotulo: 'Concluído' },
  { valor: 'nao_realizado', rotulo: 'Não realizado' }
];

/** Cópia rasa e segura do que veio do leitor: a conferência edita à vontade sem tocar no resultado da leitura. */
function itemDaLeitura(r) {
  const campos = Object.assign({}, r.campos);
  campos.paradas = (Array.isArray(campos.paradas) ? campos.paradas : []).map((p) => ({ clienteNome: String((p && p.clienteNome) || ''), localTexto: String((p && p.localTexto) || '') }));
  campos.carona = campos.carona && campos.carona.veiculoId ? { veiculoId: campos.carona.veiculoId } : null;
  campos.responsaveis = (campos.responsaveis || []).slice();
  return {
    campos,
    equipeLidaDe: r.equipeLidaDe || '',
    tipoParecido: r.tipoParecido || null,
    sequencia: r.sequencia ? { texto: String(r.sequencia.texto || '') } : null,
    avisos: (r.avisos || []).slice(),
    suposicoes: (r.suposicoes || []).slice(),
    clienteSugerido: r.clienteSugerido || null,
    assinatura: r.assinatura || '',
    /* De onde saiu quem agendou, e o autor como o leitor entregou, para o seletor da edição poder voltar a ele. */
    remetente: r.remetente || '', autorDe: r.autorDe || '', autorDeLido: r.autorDeLido || r.autorDe || '',
    autorLido: r.autorLido || { criadoPor: campos.criadoPor || null, autorTexto: String(campos.autorTexto || '') },
    confianca: r.confianca || 'alta',
    ambiguos: (r.ambiguos || []).map((x) => ({ pedaco: x.pedaco, candidatos: (x.candidatos || []).slice(), escolhido: '', resolvido: false })),
    vincular: false, usar: true, motivo: '', editando: false, statusMexido: !!r.statusMexido
  };
}

/**
 * O check-in lido vira um cartão de presença. Sem remetente nenhum no texto (é o caso de quem digita "galpão" em
 * "Escrever como no grupo"), a presença é de quem está na frente do app; com remetente que não casou, ninguém é
 * escolhido no chute e o seletor pergunta.
 */
function presencaDaLeitura(p, u) {
  const semAssinatura = !String(p.assinatura || '').trim();
  return {
    userId: p.userId || (semAssinatura && u ? u.id : ''),
    assinatura: p.assinatura || '',
    lugar: p.lugar, lugarTexto: p.lugarTexto || '', hora: p.hora || '',
    confianca: p.confianca || 'alta', mensagemOriginal: p.mensagemOriginal || '',
    usar: true
  };
}

function clonarItemConferencia(item) {
  const copia = itemDaLeitura(item);
  copia.motivo = item.motivo;
  copia.vincular = item.vincular;
  copia.usar = item.usar;
  copia.ambiguos = item.ambiguos.map((x) => Object.assign({}, x, { candidatos: x.candidatos.slice() }));
  return copia;
}

/** "O que vou fazer" como texto, venha do tipo cadastrado ou do texto livre. */
function textoDoQue(campos) {
  const tipo = campos.tipoId ? dados.tipoPorId(campos.tipoId) : null;
  return tipo ? tipo.nome : String(campos.tipoLivre || '');
}

/** As sete formas de quando, na ordem da tela Agendar, para o seletor da conferência. */
const QUANDOS_CONFERENCIA = dados.QUANDOS_ORDEM.map((k) => ({ valor: k, rotulo: dados.QUANDOS[k].rotulo }));

/** Refaz as horas depois de mexer na data, no quando ou na hora, com a mesma régua da tela Agendar (regras.horasDoQuando). */
function ajustarHorasConferencia(campos) {
  const iso = campos.data || util.hojeISO();
  let quando = dados.QUANDOS[campos.quando] ? campos.quando : dados.periodoParaQuando(campos.periodo);
  if (quando === 'agora' && iso !== util.hojeISO()) quando = 'dia_todo';
  const pede = dados.QUANDOS[quando].pedeHora;
  if (pede && !HORA_HHMM.test(campos.horaInicio || '')) campos.horaInicio = '09:00';
  const horas = regras.horasDoQuando(iso, quando, pede ? campos.horaInicio : null, campos.setorId, { duracaoMin: duracaoDe({ tipoId: campos.tipoId, origem: 'whatsapp' }) });
  if (!horas) return;
  campos.quando = horas.quando;
  campos.periodo = horas.periodo;
  campos.horaInicio = horas.horaInicio;
  campos.horaFim = horas.horaFim;
  campos.horaAproximada = horas.horaAproximada;
}

function quandoDaConferencia(campos) {
  return (campos.data ? maiusculaInicial(util.fmtDataExtensa(campos.data)) : 'Sem data') + ', ' + textoDoQuando(campos);
}

/** O valor do seletor de veículo da conferência: o id do carro, "carona:" mais o id, ou vazio. */
const valorCarroConferencia = (campos) => (campos.carona && campos.carona.veiculoId ? 'carona:' + campos.carona.veiculoId : (campos.veiculoId || ''));
const carroDaConferencia = (campos) => (campos.carona && campos.carona.veiculoId) || campos.veiculoId || null;

/** Veículo lido: o carro casado, a carona ("carona na 02") ou o texto que não casou com a frota. */
function veiculoDaConferencia(campos) {
  if (campos.carona && campos.carona.veiculoId) return dados.textoDaCarona(campos);
  const carro = campos.veiculoId ? dados.veiculoPorId(campos.veiculoId) : null;
  if (carro) return carro.apelido || carro.nome;
  return String(campos.veiculoTexto || '').trim() ? campos.veiculoTexto + ' (fora da frota)' : 'vazio';
}

/** Local lido: o principal e, uma por linha, as outras paradas com o cliente quando é outro. */
function localConferenciaHTML(campos) {
  const linhas = [];
  if (String(campos.localTexto || '').trim()) linhas.push(esc(campos.localTexto));
  for (const p of campos.paradas || []) {
    const texto = [p.localTexto, p.clienteNome ? 'cliente ' + p.clienteNome : ''].filter(Boolean).join(', ');
    if (texto) linhas.push(esc(texto));
  }
  if (!linhas.length) return '<span class="conferencia-vazio">vazio</span>';
  return linhas.length === 1 ? linhas[0] : '<span class="conferencia-paradas">' + linhas.map((l, i) => '<span>' + (i + 1) + '. ' + l + '</span>').join('') + '</span>';
}

const FONTE_EQUIPE = { equipe: 'lida do campo Equipe', mencoes: 'lida das menções com @', assinatura: 'lida da assinatura' };

/**
 * "Na sequência de" na conferência: a mensagem dizia que o serviço entra depois de outro (ordem na rota, não hora). O
 * leitor não adivinha qual; aqui a pessoa escolhe entre os serviços do mesmo carro naquele dia.
 */
function sequenciaConferenciaHTML(item, indice) {
  const campos = item.campos;
  if (!item.sequencia && !campos.depoisDeId) return '';
  const carro = carroDaConferencia(campos);
  const rota = carro && campos.data ? regras.rotaDoCarro(carro, campos.data) : [];
  const lido = item.sequencia && item.sequencia.texto ? 'A mensagem pedia a sequência: ' + item.sequencia.texto : 'A mensagem pede para entrar na sequência de outro serviço';
  if (!rota.length) {
    return '<div class="conferencia-sequencia"><p class="conferencia-suposicao">' + icone('info', 14) + '<span>' +
      esc(lido + '. ' + (carro ? 'Esse carro ainda não tem serviço neste dia: fica sem ordem definida.' : 'Escolha o veículo para ver a rota do dia.')) + '</span></p></div>';
  }
  const u = usuarioAtual();
  const opcoes = [{ valor: '', rotulo: 'Sem ordem definida' }].concat(rota.map((t) => ({
    valor: t.agendamento.id,
    rotulo: t.posicao + '. ' + (dados.vePorArea(t.agendamento, u)
      ? [tituloServico(t.agendamento), dados.rotuloQuando(t.agendamento), t.equipeTexto]
      : [dados.TEXTO_OUTRA_AREA, dados.rotuloQuando(t.agendamento)]).filter(Boolean).join(', ')
  })));
  return '<div class="conferencia-sequencia"><p class="conferencia-suposicao">' + icone('info', 14) + '<span>' + esc(lido + '.') + '</span></p>' +
    selecaoConferenciaHTML('Encaixar depois de', 'conf-sequencia', indice, opcoes, campos.depoisDeId || '') + '</div>';
}

function linhaConferenciaHTML(rotulo, valor, tom) {
  return '<div class="conferencia-linha"' + (tom ? ' data-tom="' + esc(tom) + '"' : '') + '>' +
    '<span class="conferencia-rotulo">' + esc(rotulo) + '</span>' +
    '<span class="conferencia-valor">' + esc(valor) + '</span></div>';
}

/* De onde saiu quem agendou, dito ao lado do nome: quem cola confere antes de gravar. */
const FONTE_AUTOR = {
  remetente: 'remetente da mensagem',
  remetente_anterior: 'mesmo remetente da mensagem anterior',
  assinatura: 'assinou a mensagem',
  quem_cola: 'a mensagem veio sem remetente',
  escolhido: 'escolhido por você'
};

/**
 * A linha "Quem agendou" do cartão: o mesmo nome que os cartões da agenda vão mostrar (textoAgendadoPor), com a origem
 * ao lado. "Natal Green Decor, remetente da mensagem"; "Herti, remetente da mensagem"; "você, a mensagem veio sem
 * remetente". Quem colou não aparece como autor: fica na auditoria.
 */
function quemAgendouConferencia(item) {
  const campos = item.campos || {};
  const u = usuarioAtual();
  const nome = textoAgendadoPor(campos, { soNome: true });
  const quem = !campos.autorTexto && u && campos.criadoPor === u.id ? 'você' : nome;
  const fonte = FONTE_AUTOR[item.autorDe] || '';
  if (!quem) return 'não identificado';
  return fonte ? quem + ', ' + fonte : quem;
}

/** O seletor de "Quem agendou" na edição: o autor como veio na mensagem, ou uma pessoa do cadastro (o nome do contato pode não casar com ninguém). */
function autorConferenciaHTML(item, indice) {
  const lido = item.autorLido || { criadoPor: null, autorTexto: '' };
  const pessoaLida = lido.criadoPor ? dados.usuarioPorId(lido.criadoPor) : null;
  const rotuloLido = lido.autorTexto ? lido.autorTexto + ' (como veio na mensagem)' : pessoaLida ? pessoaLida.nome + ' (como o app leu)' : 'Não identificado';
  const opcoes = [{ valor: '', rotulo: rotuloLido }]
    .concat(dados.usuariosAtivos().filter((p) => !p.contaCompartilhada && p.id !== lido.criadoPor).map((p) => ({ valor: p.id, rotulo: p.nome })));
  const campos = item.campos;
  const valor = item.autorDe === 'escolhido' ? (campos.criadoPor || '') : '';
  return selecaoConferenciaHTML('Quem agendou', 'conf-autor', indice, opcoes, valor);
}

/** Um campo de seleção da conferência, com rótulo próprio e o índice do cartão no dataset. */
function selecaoConferenciaHTML(rotulo, campo, indice, opcoes, valor) {
  const id = campo + '-' + indice;
  return '<div class="campo conferencia-campo"><label class="campo-rotulo" for="' + esc(id) + '">' + esc(rotulo) + '</label>' +
    '<select class="selecao" id="' + esc(id) + '" name="' + esc(id) + '" data-campo="' + esc(campo) + '" data-indice="' + indice + '">' +
    opcoes.map((o) => '<option value="' + esc(o.valor) + '"' + (String(o.valor) === String(valor == null ? '' : valor) ? ' selected' : '') + '>' +
      esc(o.rotulo) + '</option>').join('') + '</select></div>';
}

function entradaConferenciaHTML(rotulo, campo, indice, valor, tipo, atributos) {
  const id = campo + '-' + indice;
  return '<div class="campo conferencia-campo"><label class="campo-rotulo" for="' + esc(id) + '">' + esc(rotulo) + '</label>' +
    '<input class="entrada" id="' + esc(id) + '" name="' + esc(id) + '" type="' + esc(tipo || 'text') + '"' +
    ' data-campo="' + esc(campo) + '" data-indice="' + indice + '" autocomplete="off" value="' + esc(valor == null ? '' : valor) + '"' +
    (atributos ? ' ' + atributos : '') + '></div>';
}

/** Os chips de "Quem vai" dentro do cartão, com o texto livre ao lado de quem está no cadastro. */
function quemConferenciaHTML(campos, indice, editando) {
  const chips = (campos.responsaveis || []).map((id) => {
    const p = dados.usuarioPorId(id);
    if (!p) return '';
    const nome = nomeCurtoDe(p.nome);
    return chipPessoaHTML(ui.avatar(p, { tamanho: 'pq' }), nome, editando ? 'conf-tirar-pessoa' : '', id, '');
  }).join('');
  const livres = pedacosSemCadastro(campos.responsavelTexto)
    .map((t) => chipPessoaHTML(icone('usuario', 16), t, editando ? 'conf-tirar-texto' : '', t, 'chip-pessoa-livre')).join('');
  if (!editando) return (chips + livres) || '<span class="conferencia-vazio">a definir</span>';
  const fora = dados.usuariosAtivos().filter((p) => !p.contaCompartilhada && !(campos.responsaveis || []).includes(p.id));
  const opcoes = [{ valor: '', rotulo: 'Acrescentar quem vai' }].concat(fora.map((p) => ({ valor: p.id, rotulo: p.nome })));
  return '<div class="conferencia-quem">' + chips + livres + '</div>' +
    selecaoConferenciaHTML('Acrescentar quem vai', 'conf-quem-add', indice, opcoes, '') +
    entradaConferenciaHTML('Quem vai e não está no cadastro', 'conf-quem-texto', indice, campos.responsavelTexto || '');
}

/**
 * O seletor de ambiguidade (DIRECAO-3 4.3 passo 5): "Rafa" casa com a Rafaela e com a conta de Natal, e errar de
 * pessoa em agenda de operação é pior do que perguntar. Nada é gravado com ambiguidade aberta.
 */
function ambiguidadeHTML(item, indice) {
  if (!item.ambiguos.length) return '';
  return item.ambiguos.map((amb, pos) => {
    const botoes = amb.candidatos.map((id) => {
      const p = dados.usuarioPorId(id);
      /* A conta do grupo aparece dita como conta, para ninguém achar que é gente (DIRECAO-3 6.2). */
      const rotulo = p ? p.nome + (p.contaCompartilhada ? ', conta do grupo' : '') : id;
      const ativo = amb.resolvido && amb.escolhido === id;
      return '<button type="button" class="chip chip-escolha" data-acao="conf-ambiguo" data-indice="' + indice + '"' +
        ' data-pos="' + pos + '" data-id="' + esc(id) + '" aria-pressed="' + (ativo ? 'true' : 'false') + '"' +
        (ativo ? ' data-ativo' : '') + '>' + esc(rotulo) + '</button>';
    }).join('');
    const nenhum = '<button type="button" class="chip chip-escolha" data-acao="conf-ambiguo" data-indice="' + indice + '"' +
      ' data-pos="' + pos + '" data-id="" aria-pressed="' + (amb.resolvido && !amb.escolhido ? 'true' : 'false') + '"' +
      (amb.resolvido && !amb.escolhido ? ' data-ativo' : '') + '>Nenhum, deixar em texto</button>';
    return '<div class="conferencia-ambiguo"' + (amb.resolvido ? ' data-resolvido' : '') + '>' +
      '<span class="conferencia-ambiguo-pergunta">' + esc('Quem é ' + maiusculaInicial(amb.pedaco) + '?') + '</span>' +
      '<div class="chips-escolha">' + botoes + nenhum + '</div></div>';
  }).join('');
}

function tarjaConfiancaHTML(item) {
  const tarja = TARJAS_CONFIANCA[item.confianca] || TARJAS_CONFIANCA.alta;
  return '<span class="conferencia-tarja" data-tom="' + esc(tarja.tom) + '">' + esc(tarja.rotulo) + '</span>';
}

/** As paradas em edição: um par de campos por parada (local e cliente), o botão de tirar e o "Mais um local". */
function paradasConferenciaHTML(campos, indice) {
  const linhas = (campos.paradas || []).map((p, pos) =>
    '<div class="conferencia-parada">' +
    '<input class="entrada" type="text" data-campo="conf-parada-local" data-indice="' + indice + '" data-pos="' + pos + '" autocomplete="off"' +
    ' value="' + esc(p.localTexto || '') + '" placeholder="Local" aria-label="' + esc('Local ' + (pos + 2)) + '">' +
    '<input class="entrada" type="text" data-campo="conf-parada-cliente" data-indice="' + indice + '" data-pos="' + pos + '" autocomplete="off"' +
    ' value="' + esc(p.clienteNome || '') + '" placeholder="Cliente, se for outro" aria-label="' + esc('Cliente do local ' + (pos + 2)) + '">' +
    '<button type="button" class="btn-icone" data-acao="conf-parada-tirar" data-indice="' + indice + '" data-pos="' + pos + '" aria-label="' + esc('Tirar o local ' + (pos + 2)) + '">' + icone('x', 20) + '</button></div>').join('');
  return '<div class="campo conferencia-campo">' + linhas +
    '<button type="button" class="registrar-mais-link" data-acao="conf-parada-mais" data-indice="' + indice + '">' + icone('mais', 16) + '<span>Mais um local</span></button></div>';
}

function edicaoConferenciaHTML(item, indice, estado) {
  const campos = item.campos;
  const frota = dados.veiculosAtivos();
  const carros = [{ valor: '', rotulo: String(campos.veiculoTexto || '').trim() ? campos.veiculoTexto + ' (fora da frota)' : 'Sem carro' }]
    .concat(frota.map((v) => ({ valor: v.id, rotulo: v.apelido || v.nome })))
    .concat(frota.map((v) => ({ valor: 'carona:' + v.id, rotulo: maiusculaInicial(dados.textoDaCarona({ carona: { veiculoId: v.id } })) })));
  const quando = dados.QUANDOS[campos.quando] ? campos.quando : dados.periodoParaQuando(campos.periodo);
  const hora = dados.QUANDOS[quando].pedeHora
    ? entradaConferenciaHTML(quando === 'depois_das' ? 'Depois de que horas' : 'Hora marcada', 'conf-hora', indice, campos.horaInicio || '', 'time')
    : '';
  return '<div class="conferencia-edicao">' +
    entradaConferenciaHTML(ponte.ROTULOS.data, 'conf-data', indice, campos.data || '', 'date') +
    selecaoConferenciaHTML('Quando', 'conf-quando', indice, QUANDOS_CONFERENCIA, quando) + hora +
    entradaConferenciaHTML(ponte.ROTULOS.cliente, 'conf-cliente', indice, campos.clienteNome || '') +
    entradaConferenciaHTML(ponte.ROTULOS.tipo, 'conf-que', indice, textoDoQue(campos)) +
    entradaConferenciaHTML(ponte.ROTULOS.local, 'conf-local', indice, campos.localTexto || '') +
    paradasConferenciaHTML(campos, indice) +
    selecaoConferenciaHTML(ponte.ROTULOS.veiculo, 'conf-carro', indice, carros, valorCarroConferencia(campos)) +
    '<div class="campo conferencia-campo"><span class="campo-rotulo">' + esc(ponte.ROTULOS.equipe) + '</span>' + quemConferenciaHTML(campos, indice, true) + '</div>' +
    selecaoConferenciaHTML(ponte.ROTULOS.status, 'conf-status', indice, STATUS_CONFERENCIA, statusDaConferencia(estado, item)) +
    autorConferenciaHTML(item, indice) +
    '</div>';
}

/* ---- Mensagem antiga: serviço de dia que já passou (GRUPO-DEZ-2026 6.5) ---- */

/**
 * Serviço lido com data anterior a hoje e ainda aberto na mensagem (A realizar ou Em andamento). No grupo quase ninguém
 * fecha o status, então mensagem antiga colada entraria aberta e encheria a faixa "Fechar o dia". Status escolhido à
 * mão na edição do cartão fica como a pessoa escolheu.
 */
function ehPassadoAberto(item) {
  const campos = item.campos || {};
  return !item.statusMexido && !!campos.data && campos.data < util.hojeISO() && (campos.status === 'confirmado' || campos.status === 'em_andamento');
}

/** Os serviços marcados para gravar que são de dias passados e vieram abertos. */
const passadosDaConferencia = (estado) => (estado.itens || []).filter((x) => x.usar && ehPassadoAberto(x));

/** O status com que o cartão vai ser gravado: concluído quando o dia já passou e a opção do topo está marcada; senão, o da mensagem. */
function statusDaConferencia(estado, item) {
  return estado && estado.concluirPassados !== false && ehPassadoAberto(item) ? 'concluido' : item.campos.status;
}

/** A opção do topo da conferência, marcada por padrão: "N serviços são de dias que já passaram: gravar como concluídos". */
function passadosConferenciaHTML(estado) {
  const n = passadosDaConferencia(estado).length;
  if (!n) return '';
  const marcado = estado.concluirPassados !== false;
  const texto = n === 1
    ? '1 serviço é de um dia que já passou: gravar como concluído'
    : n + ' serviços são de dias que já passaram: gravar como concluídos';
  return '<div class="conferencia-passados">' +
    '<label class="marcar"><input type="checkbox" data-campo="conf-concluir-passados"' + (marcado ? ' checked' : '') + '>' +
    '<span class="caixa-marcar" aria-hidden="true">' + icone('check', 16) + '</span>' +
    '<span>' + esc(texto) + '</span></label>' +
    '<p class="conferencia-passados-nota">' + esc(marcado
      ? 'Desmarcando, entram como estão na mensagem.'
      : (n === 1 ? 'Entra como está na mensagem.' : 'Entram como estão na mensagem.')) + '</p></div>';
}

/** O cartão lido, com os rótulos e a ordem do modelo do grupo: Data, Cliente, Tipo de serviço, Local, Veículo, Equipe e Status. */
function leituraConferenciaHTML(item, indice, estado) {
  const campos = item.campos;
  const status = statusDaConferencia(estado, item);
  const textoStatus = dados.rotuloSimples(status) + (status !== campos.status ? ', o dia já passou (na mensagem: ' + dados.rotuloSimples(campos.status) + ')' : '');
  const semCarro = !carroDaConferencia(campos) && !String(campos.veiculoTexto || '').trim();
  const temEquipe = (campos.responsaveis || []).length || pedacosSemCadastro(campos.responsavelTexto).length;
  const fonte = temEquipe && FONTE_EQUIPE[item.equipeLidaDe] ? '<span class="conferencia-fonte">' + esc(FONTE_EQUIPE[item.equipeLidaDe]) + '</span>' : '';
  const tipo = dados.nomeDoServico(campos) + (item.tipoParecido && !campos.tipoId ? ' (setor e duração de ' + item.tipoParecido.nome + ')' : '');
  return [
    linhaConferenciaHTML(ponte.ROTULOS.data, quandoDaConferencia(campos), campos.data ? '' : 'falta'),
    linhaConferenciaHTML(ponte.ROTULOS.cliente, campos.clienteNome || 'vazio'),
    linhaConferenciaHTML(ponte.ROTULOS.tipo, textoDoQue(campos) ? tipo : 'sem tipo', textoDoQue(campos) ? '' : 'falta'),
    '<div class="conferencia-linha"><span class="conferencia-rotulo">' + esc(ponte.ROTULOS.local) + '</span>' +
      '<span class="conferencia-valor">' + localConferenciaHTML(campos) + '</span></div>',
    linhaConferenciaHTML(ponte.ROTULOS.veiculo, semCarro ? 'vazio' : veiculoDaConferencia(campos)),
    '<div class="conferencia-linha"><span class="conferencia-rotulo">' + esc(ponte.ROTULOS.equipe) + '</span>' +
      '<span class="conferencia-valor conferencia-quem">' + quemConferenciaHTML(campos, indice, false) + fonte + '</span></div>',
    linhaConferenciaHTML(ponte.ROTULOS.status, textoStatus),
    linhaConferenciaHTML('Quem agendou', quemAgendouConferencia(item))
  ].join('') + sequenciaConferenciaHTML(item, indice);
}

function cartaoConferenciaHTML(item, indice, estado) {
  const campos = item.campos;
  const vinculo = item.clienteSugerido
    ? '<label class="marcar"><input type="checkbox" data-campo="col-vincular" data-indice="' + indice + '"' + (item.vincular ? ' checked' : '') + '>' +
      '<span class="caixa-marcar" aria-hidden="true">' + icone('check', 16) + '</span>' +
      '<span>' + esc('Vincular a ' + item.clienteSugerido.nome) + '</span></label>'
    : '';
  const motivo = campos.status === 'nao_realizado'
    ? '<div class="campo"><span class="campo-rotulo">Motivo do não realizado</span>' +
      chipsMotivoHTML(dados.MOTIVOS_NAO_REALIZADO, item.motivo).replace(/data-acao="escolher-opcao"/g, 'data-acao="col-motivo" data-indice="' + indice + '"') + '</div>'
    : '';
  /* A mesma frase costuma vir nos dois arrays do leitor; a suposição é a forma mais calma de dizer, e fica só ela. */
  const avisos = (item.avisos || []).filter((x) => !(item.suposicoes || []).includes(x))
    .map((x) => '<p class="conferencia-aviso">' + icone('alerta', 14) + '<span>' + esc(x) + '</span></p>').join('');
  const suposicoes = (item.suposicoes || []).map((x) => '<p class="conferencia-suposicao">' + icone('info', 14) + '<span>' + esc(x) + '</span></p>').join('');
  const acoes = '<div class="conferencia-acoes">' +
    '<button type="button" class="btn btn-secundario btn-pq" data-acao="conf-editar" data-indice="' + indice + '">' +
    icone(item.editando ? 'check' : 'editar', 16) + '<span>' + (item.editando ? 'Pronto' : 'Editar') + '</span></button>' +
    '<button type="button" class="btn btn-secundario btn-pq" data-acao="conf-dividir" data-indice="' + indice + '">' +
    icone('mais', 16) + '<span>Dividir</span></button>' +
    (indice > 0
      ? '<button type="button" class="btn btn-secundario btn-pq" data-acao="conf-juntar" data-indice="' + indice + '">' +
        icone('cima', 16) + '<span>Juntar com o de cima</span></button>'
      : '') + '</div>';
  return '<div class="conferencia-cartao"' + (item.usar ? '' : ' data-fora') + '>' +
    '<div class="conferencia-topo">' +
    '<label class="marcar"><input type="checkbox" data-campo="col-usar" data-indice="' + indice + '"' + (item.usar ? ' checked' : '') + '>' +
    '<span class="caixa-marcar" aria-hidden="true">' + icone('check', 16) + '</span>' +
    '<span>' + esc('Serviço ' + (indice + 1)) + '</span></label>' + tarjaConfiancaHTML(item) + '</div>' +
    (item.editando ? edicaoConferenciaHTML(item, indice, estado) : leituraConferenciaHTML(item, indice, estado)) +
    ambiguidadeHTML(item, indice) + vinculo + motivo + suposicoes + avisos + acoes + '</div>';
}

/** Um cartão por check-in lido (DIRECAO-3 5.3 item 5): a pessoa, o lugar em chip e a hora. */
function cartaoPresencaHTML(p, indice) {
  const lugar = dados.lugarPorId(p.lugar);
  const pessoa = p.userId ? dados.usuarioPorId(p.userId) : null;
  const opcoes = [{ valor: '', rotulo: p.assinatura ? 'Quem é ' + maiusculaInicial(p.assinatura) + '?' : 'Quem avisou?' }]
    .concat(dados.usuariosAtivos().filter((x) => !x.contaCompartilhada).map((x) => ({ valor: x.id, rotulo: x.nome })));
  const quem = pessoa
    ? '<span class="conferencia-presenca-quem">' + ui.avatar(pessoa, { tamanho: 'pq' }) + '<span>' + esc(pessoa.nome) + '</span></span>'
    : '';
  const seletor = selecaoConferenciaHTML(pessoa ? 'Trocar quem avisou' : 'Quem avisou', 'conf-presenca-quem', indice, opcoes, p.userId || '');
  /* A cor do lugar entra por data-lugar, não por classe de setor: quem manda na cor é css/registrar.css, e o
     token do lugar mora em css/tokens.css. */
  const chip = '<span class="chip conferencia-chip-lugar" data-lugar="' + esc(lugar.id) + '">' +
    icone(lugar.icone || 'info', 16) + '<span>' + esc(dados.nomeDoLugar(p)) + '</span></span>';
  const hora = '<span class="conferencia-presenca-hora">' + esc(p.hora ? 'desde ' + p.hora : 'desde agora') + '</span>';
  const aviso = !p.userId && p.usar
    ? '<p class="conferencia-aviso">' + icone('alerta', 14) + '<span>Diga quem avisou antes de gravar</span></p>'
    : '';
  return '<div class="conferencia-cartao conferencia-presenca"' + (p.usar ? '' : ' data-fora') + '>' +
    '<div class="conferencia-topo">' +
    '<label class="marcar"><input type="checkbox" data-campo="conf-presenca-usar" data-indice="' + indice + '"' + (p.usar ? ' checked' : '') + '>' +
    '<span class="caixa-marcar" aria-hidden="true">' + icone('check', 16) + '</span>' +
    '<span>' + esc('Presença ' + (indice + 1)) + '</span></label>' +
    '<span class="conferencia-tarja" data-tom="' + (p.confianca === 'alta' ? 'alta' : 'media') + '">' +
    esc(p.confianca === 'alta' ? 'Li o lugar' : 'Li por conta própria, confira') + '</span></div>' +
    '<div class="conferencia-presenca-linha">' + quem + chip + hora + '</div>' + seletor + aviso + '</div>';
}

/** O que segura o botão de gravar: ambiguidade aberta e presença sem dono. */
function pendenciaConferencia(estado) {
  const itens = (estado.itens || []).filter((x) => x.usar);
  const amb = itens.find((x) => x.ambiguos.some((a) => !a.resolvido));
  if (amb) {
    const aberto = amb.ambiguos.find((a) => !a.resolvido);
    return 'Diga quem é ' + maiusculaInicial(aberto.pedaco) + ' antes de gravar';
  }
  if ((estado.presencas || []).some((p) => p.usar && !p.userId)) return 'Diga quem avisou antes de gravar';
  return '';
}

function conferenciaHTML(estado) {
  const itens = estado.itens || [];
  const presencas = estado.presencas || [];
  const avisos = (estado.avisos || []).map((x) => '<p class="conferencia-aviso">' + icone('alerta', 14) + '<span>' + esc(x) + '</span></p>').join('');
  if (!itens.length && !presencas.length) {
    return avisos + ui.estadoVazio({ icone: 'info', titulo: 'Nenhuma mensagem entendida', texto: 'Cole a mensagem inteira do grupo, com o título e a data.' });
  }
  const lista = itens.length ? '<div class="conferencia">' + itens.map((item, indice) => cartaoConferenciaHTML(item, indice, estado)).join('') + '</div>' : '';
  const blocoPresencas = presencas.length
    ? '<div class="conferencia-secao">Presenças lidas</div><div class="conferencia">' + presencas.map(cartaoPresencaHTML).join('') + '</div>'
    : '';
  const pendencia = pendenciaConferencia(estado);
  const nota = pendencia ? '<p class="conferencia-aviso">' + icone('alerta', 14) + '<span>' + esc(pendencia) + '</span></p>' : '';
  return avisos + passadosConferenciaHTML(estado) + lista + blocoPresencas + nota;
}

function caixaDeColarHTML(estado) {
  return '<div class="campo">' +
    '<label class="campo-rotulo" for="col-texto">' + esc(estado.rotuloTexto || 'Cole aqui uma ou várias mensagens do grupo') + '</label>' +
    '<textarea class="areatexto" id="col-texto" name="col-texto" rows="8" data-campo="col-texto" placeholder="' +
    esc(ponte.TITULO) + '">' + esc(estado.texto || '') + '</textarea></div>' +
    '<p class="msg-nota">Nada é gravado agora: o app lê, mostra o que entendeu e só grava depois que você confere.</p>';
}

/** O rótulo do botão diz exatamente o que vai ser gravado, em unidades separadas: registro é serviço, presença é pessoa. */
function rotuloGravarHTML(estado) {
  const registros = (estado.itens || []).filter((x) => x.usar).length;
  const presencas = (estado.presencas || []).filter((x) => x.usar).length;
  if (!registros && !presencas) return 'Nada para gravar';
  const partes = [];
  if (registros) partes.push(plural(registros, 'serviço', 'serviços'));
  if (presencas) partes.push(plural(presencas, 'presença', 'presenças'));
  return 'Gravar ' + partes.join(' e ');
}

function rodapeColarHTML(estado) {
  if (!estado.leu) {
    return '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Fechar</button>' +
      '<button type="button" class="btn btn-primario" data-acao="col-ler">Ler as mensagens</button>';
  }
  const temAlgo = (estado.itens || []).some((x) => x.usar) || (estado.presencas || []).some((x) => x.usar);
  const travado = !temAlgo || !!pendenciaConferencia(estado);
  return '<button type="button" class="btn btn-fantasma" data-acao="col-voltar">Voltar ao texto</button>' +
    '<button type="button" class="btn btn-primario" data-acao="col-gravar"' + (travado ? ' disabled' : '') + '>' +
    esc(rotuloGravarHTML(estado)) + '</button>';
}

/**
 * Resolve um pedaço ambíguo da assinatura: a pessoa escolhida entra em responsáveis e o "nenhum" vira texto livre.
 * Conta compartilhada escolhida não entra como responsável (DIRECAO-3 6.2): ela não é pessoa, então fica o nome da
 * conta em `responsavelTexto` até alguém dizer quem foi.
 */
function resolverAmbiguidade(item, pos, id) {
  const amb = item.ambiguos[pos];
  if (!amb) return;
  const campos = item.campos;
  const escolhido = id ? dados.usuarioPorId(id) : null;
  const anterior = amb.resolvido && amb.escolhido ? dados.usuarioPorId(amb.escolhido) : null;
  if (amb.resolvido && amb.escolhido) campos.responsaveis = (campos.responsaveis || []).filter((x) => x !== amb.escolhido);
  const tirar = [amb.pedaco].concat(anterior ? [anterior.nome] : []);
  let livres = pedacosSemCadastro(campos.responsavelTexto).filter((x) => !tirar.includes(x));
  if (escolhido && escolhido.contaCompartilhada) livres = livres.concat(escolhido.nome);
  else if (escolhido) campos.responsaveis = unicos((campos.responsaveis || []).concat(escolhido.id));
  else livres = livres.concat(amb.pedaco);
  campos.responsavelTexto = livres.join(', ');
  amb.escolhido = escolhido ? escolhido.id : '';
  amb.resolvido = true;
}

/** Os campos editados em linha. Devolve true quando a mudança pede redesenho do cartão. */
function campoConferencia(estado, alvo, evento) {
  const campo = alvo.getAttribute('data-campo');
  const indice = Number(alvo.getAttribute('data-indice'));
  const valor = alvo.type === 'checkbox' ? alvo.checked : alvo.value;
  if (campo === 'col-texto') { estado.texto = alvo.value; return false; }
  if (campo === 'conf-concluir-passados') { estado.concluirPassados = !!valor; return true; }
  if (campo === 'conf-presenca-usar') {
    const p = estado.presencas[indice];
    if (p) p.usar = !!valor;
    return true;
  }
  if (campo === 'conf-presenca-quem') {
    const p = estado.presencas[indice];
    if (p) p.userId = String(valor || '');
    return true;
  }
  const item = estado.itens[indice];
  if (!item) return false;
  const campos = item.campos;
  switch (campo) {
    case 'col-usar': item.usar = !!valor; return true;
    case 'col-vincular': item.vincular = !!valor; return false;
    case 'conf-data':
      campos.data = /^\d{4}-\d{2}-\d{2}$/.test(String(valor)) ? String(valor) : null;
      /* Outro dia, outra rota: a sequência escolhida antes deixa de valer. */
      if (evento === 'change') { campos.depoisDeId = null; ajustarHorasConferencia(campos); return true; }
      return false;
    case 'conf-quando':
      campos.quando = String(valor);
      ajustarHorasConferencia(campos);
      return true;
    case 'conf-hora':
      campos.horaInicio = String(valor || '');
      if (evento === 'change') { ajustarHorasConferencia(campos); return true; }
      return false;
    case 'conf-que': {
      const tipo = campos.tipoId ? dados.tipoPorId(campos.tipoId) : null;
      if (tipo && String(valor) !== tipo.nome) { campos.tipoId = null; campos.setorId = null; }
      campos.tipoLivre = String(valor);
      if (String(valor).trim()) item.avisos = item.avisos.filter((x) => x !== AVISO_DIVIDIDO);
      return false;
    }
    case 'conf-cliente':
      campos.clienteNome = String(valor);
      campos.clienteId = null;
      item.vincular = item.vincular && !!item.clienteSugerido && String(valor) === '';
      return false;
    case 'conf-local': campos.localTexto = String(valor); return false;
    case 'conf-carro': {
      const escolha = String(valor || '');
      const carona = escolha.startsWith('carona:') ? escolha.slice(7) : '';
      campos.carona = carona ? { veiculoId: carona } : null;
      campos.veiculoId = carona ? null : (escolha || null);
      if (escolha) {
        campos.veiculoTexto = '';
        item.avisos = (item.avisos || []).filter((x) => !/^Carona sem carro reconhecido/.test(x));
      }
      /* Outro carro, outra rota: a sequência escolhida antes deixa de valer. */
      campos.depoisDeId = null;
      return true;
    }
    case 'conf-sequencia':
      campos.depoisDeId = String(valor || '') || null;
      if (campos.depoisDeId) item.avisos = (item.avisos || []).filter((x) => x !== ponte.AVISO_SEQUENCIA);
      return true;
    case 'conf-parada-local':
    case 'conf-parada-cliente': {
      const pos = Number(alvo.getAttribute('data-pos'));
      campos.paradas = (campos.paradas || []).map((p, i) => (i === pos
        ? Object.assign({}, p, campo === 'conf-parada-local' ? { localTexto: String(valor) } : { clienteNome: String(valor) })
        : p));
      return false;
    }
    case 'conf-status':
      campos.status = String(valor);
      /* Status escolhido à mão vale como está, mesmo em serviço de dia passado. */
      item.statusMexido = true;
      if (campos.status !== 'nao_realizado') item.motivo = '';
      return true;
    case 'conf-autor': {
      const id = String(valor || '');
      const lido = item.autorLido || { criadoPor: null, autorTexto: '' };
      if (!id) {
        campos.criadoPor = lido.criadoPor || null;
        campos.autorTexto = lido.autorTexto || '';
        item.autorDe = item.autorDeLido || '';
        return true;
      }
      campos.criadoPor = id;
      campos.autorTexto = '';
      item.autorDe = 'escolhido';
      /* O "eu" de uma conta compartilhada estava na equipe com o nome da conta: dizer quem escreveu responde quem é. */
      const aviso = item.remetente ? ponte.avisoEuDeConta(item.remetente) : '';
      if (aviso && (item.avisos || []).includes(aviso)) {
        campos.responsavelTexto = pedacosSemCadastro(campos.responsavelTexto).filter((x) => x !== item.remetente).join(', ');
        campos.responsaveis = unicos((campos.responsaveis || []).concat(id));
        item.avisos = item.avisos.filter((x) => x !== aviso);
      }
      return true;
    }
    case 'conf-quem-add':
      if (valor) campos.responsaveis = unicos((campos.responsaveis || []).concat(String(valor)));
      return true;
    case 'conf-quem-texto':
      campos.responsavelTexto = String(valor);
      return false;
    default:
      return false;
  }
}

/**
 * "Colar do WhatsApp" (DIRECAO-2 5.2) e "Escrever como no grupo" (DIRECAO-3 5.4): a mesma caixa de texto, a mesma
 * leitura tolerante de src/whatsapp.js e a mesma conferência, que agora edita, divide, junta, resolve ambiguidade
 * e grava as presenças junto com os registros. Nada entra sem revisão, e nada é gravado sem o toque no botão.
 * @param {{servicoId?:string, aoGravar?:()=>void, texto?:string, lerJa?:boolean, titulo?:string, rotuloTexto?:string, origem?:string}} [opcoes]
 *   servicoId: bloco só de status atualiza aquele registro (DIRECAO-2 5.3, entrada C); texto e lerJa abrem já lido;
 *   rotuloTexto é o rótulo da caixa quando a pessoa volta ao texto; origem é a da presença gravada ('whatsapp' por
 *   padrão, 'app' quando o texto nasceu dentro do app, em "Escrever como no grupo").
 */
export function abrirColarDoWhatsApp(opcoes = {}) {
  const u = usuarioAtual();
  if (!u || !dados.pode('criarServico', u)) { ui.toast('Você não pode criar registros', 'erro'); return; }
  const origemPresenca = opcoes.origem === 'app' ? 'app' : 'whatsapp';
  const estado = {
    texto: String(opcoes.texto || ''), leu: false, itens: [], presencas: [], avisos: [], statusSolto: null,
    rotuloTexto: opcoes.rotuloTexto || '', origemPresenca, concluirPassados: true
  };
  const { el, fechar } = ui.abrirSheet({
    titulo: opcoes.titulo || 'Colar do WhatsApp',
    corpo: '<div data-parte="colar">' + caixaDeColarHTML(estado) + '</div>',
    rodape: '<div class="sheet-rodape-linha" data-parte="colar-rodape">' + rodapeColarHTML(estado) + '</div>'
  });
  const pintar = () => {
    const corpo = el.querySelector('[data-parte="colar"]');
    if (corpo) corpo.innerHTML = estado.leu ? conferenciaHTML(estado) : caixaDeColarHTML(estado);
    const rodape = el.querySelector('[data-parte="colar-rodape"]');
    if (rodape) rodape.innerHTML = rodapeColarHTML(estado);
  };
  const ler = () => {
    const leitura = ponte.lerMensagens(estado.texto, contextoDaLeitura(u, origemPresenca === 'app'));
    /* Cada leitura recomeça com a opção dos dias passados marcada (GRUPO-DEZ-2026 6.5). */
    estado.concluirPassados = true;
    estado.itens = leitura.registros.map(itemDaLeitura);
    estado.presencas = (leitura.presencas || []).map((p) => presencaDaLeitura(p, u));
    estado.avisos = leitura.avisos || [];
    estado.statusSolto = leitura.statusSolto || null;
    estado.leu = true;
    if (!estado.itens.length && !estado.presencas.length && estado.statusSolto && opcoes.servicoId) {
      estado.avisos = estado.avisos.concat('Toque em "Gravar" para aplicar só o status a este serviço.');
    }
    pintar();
  };
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    const indice = Number(alvo.getAttribute('data-indice'));
    const item = estado.itens[indice];
    if (acao === 'col-ler') {
      const area = el.querySelector('[data-campo="col-texto"]');
      estado.texto = area ? area.value : '';
      ler();
    } else if (acao === 'col-voltar') {
      estado.leu = false;
      pintar();
    } else if (acao === 'col-motivo') {
      if (item) { item.motivo = alvo.getAttribute('data-valor') || ''; pintar(); }
    } else if (acao === 'conf-editar') {
      if (item) { item.editando = !item.editando; pintar(); }
    } else if (acao === 'conf-dividir') {
      if (!item) return;
      /* Dividir copia tudo e deixa o "o que vou fazer" em branco, para a pessoa terminar (5.3 item 2). */
      const novo = clonarItemConferencia(item);
      novo.campos.tipoId = null;
      novo.campos.tipoLivre = '';
      novo.avisos = [AVISO_DIVIDIDO];
      novo.suposicoes = [];
      novo.editando = true;
      estado.itens.splice(indice + 1, 0, novo);
      pintar();
    } else if (acao === 'conf-juntar') {
      if (!item || indice < 1) return;
      const antes = estado.itens[indice - 1];
      const textos = [textoDoQue(antes.campos), textoDoQue(item.campos)].map((x) => String(x || '').trim()).filter(Boolean);
      antes.campos.tipoLivre = textos.join(' e ');
      antes.campos.tipoId = textos.length > 1 ? null : antes.campos.tipoId;
      if (antes.campos.tipoId) antes.campos.tipoLivre = '';
      antes.campos.obs = [antes.campos.obs, item.campos.obs].map((x) => String(x || '').trim()).filter(Boolean).join('\n');
      antes.campos.responsaveis = unicos((antes.campos.responsaveis || []).concat(item.campos.responsaveis || []));
      antes.campos.clienteNome = antes.campos.clienteNome || item.campos.clienteNome;
      antes.campos.localTexto = antes.campos.localTexto || item.campos.localTexto;
      antes.campos.paradas = (antes.campos.paradas || []).concat(item.campos.paradas || []);
      /* O aviso de "escreva o que vai ser feito" era do cartão dividido, e juntar é desfazer a divisão: ele sai. */
      antes.avisos = unicos(antes.avisos.concat(item.avisos)).filter((x) => x !== AVISO_DIVIDIDO || !textos.length);
      estado.itens.splice(indice, 1);
      pintar();
    } else if (acao === 'conf-parada-mais') {
      if (item) { item.campos.paradas = (item.campos.paradas || []).concat({ clienteNome: '', localTexto: '' }); pintar(); }
    } else if (acao === 'conf-parada-tirar') {
      if (item) {
        const pos = Number(alvo.getAttribute('data-pos'));
        item.campos.paradas = (item.campos.paradas || []).filter((p, i) => i !== pos);
        pintar();
      }
    } else if (acao === 'conf-ambiguo') {
      if (item) { resolverAmbiguidade(item, Number(alvo.getAttribute('data-pos')), alvo.getAttribute('data-id') || ''); pintar(); }
    } else if (acao === 'conf-tirar-pessoa') {
      if (item) {
        const alvoId = alvo.getAttribute('data-valor');
        item.campos.responsaveis = (item.campos.responsaveis || []).filter((x) => x !== alvoId);
        pintar();
      }
    } else if (acao === 'conf-tirar-texto') {
      if (item) {
        const texto = alvo.getAttribute('data-valor');
        item.campos.responsavelTexto = pedacosSemCadastro(item.campos.responsavelTexto).filter((x) => x !== texto).join(', ');
        /* Tirar da equipe o nome da conta que escreveu "eu" encerra o aviso que pedia para dizer quem foi. */
        if (texto === item.remetente) item.avisos = (item.avisos || []).filter((x) => x !== ponte.avisoEuDeConta(item.remetente));
        pintar();
      }
    } else if (acao === 'col-gravar') {
      /* Bloco só de caixas que marca "não realizado": o motivo é obrigatório, então vai pela folha que já existe. */
      if (!(estado.itens || []).some((x) => x.usar) && !(estado.presencas || []).some((x) => x.usar) &&
        estado.statusSolto === 'nao_realizado' && opcoes.servicoId) {
        fechar();
        abrirNaoRealizado(opcoes.servicoId);
        return;
      }
      const r = gravarColados(estado, u, opcoes);
      if (!r.ok) { ui.toast(r.erro, 'erro'); return; }
      fechar();
      ui.toast(r.mensagem);
      if (typeof opcoes.aoGravar === 'function') opcoes.aoGravar();
      ui.rerender();
    }
  });
  ui.delegar(el, '[data-campo]', 'change', (acao, alvo) => { if (campoConferencia(estado, alvo, 'change')) pintar(); });
  ui.delegar(el, '[data-campo]', 'input', (acao, alvo) => {
    /* Digitar não redesenha: o cursor precisa ficar onde está. O rodapé é o único que acompanha. */
    campoConferencia(estado, alvo, 'input');
    const rodape = el.querySelector('[data-parte="colar-rodape"]');
    if (rodape && estado.leu) rodape.innerHTML = rodapeColarHTML(estado);
  });
  if (opcoes.lerJa && estado.texto.trim()) ler();
}

/** Grava em lote o que a conferência aprovou: os registros e, junto, as presenças lidas. Devolve o que dizer no toast. */
function gravarColados(estado, u, opcoes) {
  const escolhidos = (estado.itens || []).filter((x) => x.usar);
  const presencas = (estado.presencas || []).filter((x) => x.usar && x.userId);
  if (!escolhidos.length && !presencas.length) {
    if (estado.statusSolto && opcoes.servicoId) {
      const r = mudarStatus(opcoes.servicoId, estado.statusSolto, { semDesfazer: estado.statusSolto === 'nao_realizado' });
      return r.ok ? { ok: true, mensagem: 'Status atualizado' } : { ok: false, erro: r.erro };
    }
    return { ok: false, erro: 'Nenhum registro para gravar' };
  }
  const pendencia = pendenciaConferencia(estado);
  if (pendencia) return { ok: false, erro: pendencia };
  const semMotivo = escolhidos.some((x) => x.campos.status === 'nao_realizado' && !x.motivo);
  if (semMotivo) return { ok: false, erro: 'Escolha o motivo do não realizado' };
  let gravados = 0;
  const erros = [];
  /* A origem é a da caixa: o que foi colado do grupo é 'whatsapp' e guarda a mensagem; o que foi digitado em "Escrever
     como no grupo" nasceu no app, é 'app' e não tem mensagem do grupo para guardar. Vale para serviço e presença. */
  const origem = estado.origemPresenca === 'app' ? 'app' : 'whatsapp';
  const colado = origem === 'whatsapp';
  for (const item of escolhidos) {
    const campos = Object.assign({}, item.campos);
    /* Serviço de dia que já passou entra concluído quando a opção do topo está marcada (GRUPO-DEZ-2026 6.5). */
    const fechadoPeloDia = statusDaConferencia(estado, item) !== campos.status;
    campos.status = statusDaConferencia(estado, item);
    if (origem === 'app') { campos.origem = 'app'; campos.mensagemOriginal = ''; }
    if (item.vincular && item.clienteSugerido) {
      campos.clienteId = item.clienteSugerido.id;
      campos.clienteNome = '';
      if (item.clienteSugerido.endereco && !campos.localTexto) campos.endereco = snapshotEndereco(item.clienteSugerido.endereco);
    }
    const motivo = item.campos.status === 'nao_realizado' && item.motivo
      ? { opcao: item.motivo, texto: '', por: u.id, quando: agora() }
      : null;
    /* Quem colou fica só aqui, na auditoria; quem agendou é o remetente da mensagem (GRUPO-DEZ-2026 6.3). */
    const autor = textoAgendadoPor(campos, { soNome: true });
    const notas = [];
    if (colado) notas.push('Colado por ' + nomeCurtoDe(u.nome) + (autor && campos.criadoPor !== u.id ? ', mensagem de ' + autor : ''));
    else if (campos.autorTexto) notas.push('Assinado por ' + campos.autorTexto);
    if (fechadoPeloDia) notas.push('Gravado como concluído: o dia já tinha passado');
    const r = salvarServico(campos, {
      status: campos.status, acaoAuditoria: 'registro_colado', motivoNaoRealizado: motivo,
      motivoAuditoria: notas.join('. ') || null, autorDeFora: colado, coladoPor: u.id
    });
    if (r.ok) gravados++;
    else erros.push(r.erros[0].mensagem);
  }
  /* Presença é fato sobre a pessoa e vai pela porta de dados.marcarPresenca, nunca como serviço (DIRECAO-3 2.2).
     O dia é hoje: o check-in do grupo fala do dia em que foi escrito, e o leitor só traz a hora. */
  const hoje = util.hojeISO();
  let marcadas = 0;
  for (const p of presencas) {
    try {
      dados.marcarPresenca(p.userId, hoje, {
        lugar: p.lugar, lugarTexto: p.lugarTexto, desde: p.hora || '', origem,
        mensagemOriginal: origem === 'whatsapp' ? p.mensagemOriginal : ''
      });
      marcadas++;
    } catch (erro) {
      erros.push(erro && erro.message ? erro.message : 'Não consegui gravar a presença');
    }
  }
  if (!gravados && !marcadas) return { ok: false, erro: erros[0] || 'Nada foi gravado' };
  const partes = [];
  if (gravados) partes.push(plural(gravados, 'serviço gravado', 'serviços gravados'));
  if (marcadas) partes.push(plural(marcadas, 'presença gravada', 'presenças gravadas'));
  const sobra = erros.length ? ', ' + plural(erros.length, 'item ficou de fora', 'itens ficaram de fora') : '';
  return { ok: true, mensagem: partes.join(' e ') + sobra };
}

/* ================================================================== */
/* Mensagens ao cliente (DIRECAO 4.9)                                  */
/* ================================================================== */

const MODELOS_MENSAGEM = [
  { chave: 'confirmacao', rotulo: 'Confirmação' },
  { chave: 'lembrete', rotulo: 'Lembrete de véspera' },
  { chave: 'reagendamento', rotulo: 'Reagendamento' },
  { chave: 'cancelamento', rotulo: 'Cancelamento' },
  { chave: 'pos', rotulo: 'Depois do serviço' }
];

const ROTULO_MENSAGEM = MODELOS_MENSAGEM.reduce((mapa, m) => Object.assign(mapa, { [m.chave]: m.rotulo }), {});

/**
 * Texto de um modelo de mensagem com as variáveis trocadas (4.9).
 * @param {string} id @param {'confirmacao'|'lembrete'|'reagendamento'|'cancelamento'|'pos'} chave
 * @returns {string} vazio quando o serviço não existe
 */
export function mensagemCliente(id, chave) {
  const a = servico(id);
  if (!a) return '';
  const config = repo.config() || {};
  const modelos = Object.assign({}, dados.MENSAGENS_PADRAO, config.mensagens || {});
  for (const k of Object.keys(dados.MENSAGENS_ANTIGAS)) if (modelos[k] === dados.MENSAGENS_ANTIGAS[k]) modelos[k] = dados.MENSAGENS_PADRAO[k];
  const modelo = modelos[chave] || modelos.confirmacao || '';
  const cliente = clienteDe(a);
  const veiculo = veiculoDe(a);
  const equipe = equipeDe(a);
  const valores = {
    cliente: cliente ? util.primeiroNome(cliente.nome) : '',
    tipo: nomeTipo(a),
    data: util.fmtDataExtensa(a.data),
    hora: a.horaInicio || '',
    carro: veiculo ? (veiculo.apelido || veiculo.nome) : 'sem carro',
    equipe: equipe ? (equipe.apelido || equipe.nome) : (listarNomes(nomesCurtos(a.responsaveis || [])) || 'a equipe'),
    loja: (config.loja && config.loja.nome) || 'Green Decor'
  };
  return String(modelo).replace(/\{(\w+)\}/g, (achado, chaveVar) => (valores[chaveVar] != null ? valores[chaveVar] : achado));
}

/* Registra o rascunho aberto. É "mensagem preparada", não enviada: sem servidor,
   não há como saber se a pessoa apertou enviar no WhatsApp (4.9). */
function registrarMensagemPreparada(a, chave, u) {
  const registro = { chave, por: u.id, quando: agora() };
  repo.transacao(() => {
    const novo = repo.atualizar('agendamentos', a.id, { mensagensEnviadas: (a.mensagensEnviadas || []).concat(registro) });
    auditarServico(novo, 'mensagem_preparada', { motivo: ROTULO_MENSAGEM[chave] || chave });
  });
}

/** Monta o texto, registra o preparo e abre o WhatsApp do cliente. @param {string} id @param {string} chave @returns {boolean} */
function prepararMensagem(id, chave) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return false;
  const cliente = clienteDe(a);
  if (!cliente || !util.telDigitos(cliente.telefone)) { ui.toast('Cliente sem telefone', 'erro'); return false; }
  const texto = mensagemCliente(id, chave);
  registrarMensagemPreparada(a, chave, u);
  whatsapp(id, texto);
  return true;
}

/** Cliente com telefone: só então vale oferecer a mensagem depois de reagendar ou cancelar (4.9). */
function temTelefoneCliente(a) {
  const cliente = a ? clienteDe(a) : null;
  return !!(cliente && util.telDigitos(cliente.telefone));
}

/** Modelos que fazem sentido no status atual: lembrete de véspera não vale para serviço encerrado (4.10). */
function modelosDoServico(a) {
  return MODELOS_MENSAGEM.filter((m) => {
    if (m.chave === 'lembrete') return regras.statusAtivo(a.status);
    if (m.chave === 'pos') return a.status === 'concluido' || a.status === 'em_andamento';
    if (m.chave === 'cancelamento') return a.status === 'cancelado' || regras.statusAtivo(a.status);
    return true;
  });
}

/**
 * Folha de mensagens ao cliente (4.9): escolher o modelo, ler o texto e abrir o WhatsApp já preenchido.
 * Nada sai sozinho: quem aperta enviar é a pessoa.
 * @param {string} id
 */
export function abrirMensagens(id, chaveInicial) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  const modelos = modelosDoServico(a);
  if (!modelos.length) return;
  let escolhida = modelos.some((m) => m.chave === chaveInicial) ? chaveInicial : modelos[0].chave;
  const preparadas = (a.mensagensEnviadas || []).slice(-3).reverse()
    .map((m) => (ROTULO_MENSAGEM[m.chave] || m.chave) + ', ' + nomeCurto(m.por) + ', ' + util.fmtDataHora(m.quando));
  const corpo = () =>
    '<div class="msg-modelos"><div class="chips-escolha" role="group" aria-label="Modelo">' +
      modelos.map((m) => '<button type="button" class="chip chip-escolha" data-acao="escolher-modelo" data-valor="' + esc(m.chave) + '"' +
        (m.chave === escolhida ? ' data-ativo' : '') + ' aria-pressed="' + (m.chave === escolhida ? 'true' : 'false') + '">' + esc(m.rotulo) + '</button>').join('') +
    '</div></div>' +
    '<div class="msg-previa" data-parte="previa">' + esc(mensagemCliente(id, escolhida)) + '</div>' +
    '<p class="msg-nota">Abre o WhatsApp com a mensagem pronta. Você confere e envia.</p>' +
    (preparadas.length ? '<div class="msg-historico">Já preparadas: ' + esc(preparadas.join('; ')) + '</div>' : '');
  const { el, fechar } = ui.abrirSheet({
    titulo: 'Mensagem ao cliente',
    corpo: '<div data-parte="msg">' + corpo() + '</div>',
    rodape: '<button type="button" class="btn btn-secundario" data-acao="copiar-mensagem">Copiar texto</button>' +
      '<button type="button" class="btn btn-primario" data-acao="abrir-whatsapp">Abrir WhatsApp</button>'
  });
  ui.delegar(el, '[data-acao]', 'click', async (acao, alvo) => {
    if (acao === 'escolher-modelo') {
      escolhida = alvo.getAttribute('data-valor');
      marcarChipEscolhido(el, '[data-acao="escolher-modelo"]', escolhida);
      const previa = el.querySelector('[data-parte="previa"]');
      if (previa) previa.textContent = mensagemCliente(id, escolhida);
    } else if (acao === 'copiar-mensagem') {
      const ok = await copiarTexto(mensagemCliente(id, escolhida));
      ui.toast(ok ? 'Mensagem copiada' : 'Não foi possível copiar', ok ? 'ok' : 'erro');
    } else if (acao === 'abrir-whatsapp') {
      if (prepararMensagem(id, escolhida)) fechar();
    }
  });
}

/**
 * Folha de sugestão de horários (4.13): até três janelas livres com rótulo pronto, para copiar e mandar ao cliente.
 * @param {string} id
 */
export function abrirSugestoes(id) {
  const a = servico(id);
  if (!a) return;
  const opcoes = regras.sugerirHorarios(candidatoDe(a), { ignorarId: a.id });
  const texto = opcoes.map((s) => s.rotulo).join('\n');
  const corpo = opcoes.length
    ? '<p class="mudo">Três janelas livres para os mesmos recursos deste serviço.</p>' +
      '<div class="msg-previa">' + esc(texto) + '</div>' +
      '<p class="msg-nota">Copie e mande ao cliente para ele escolher. Reagendar continua sendo um passo à parte.</p>'
    : ui.estadoVazio({ icone: 'relogio', titulo: 'Sem janela livre nos próximos dias', texto: 'Tente trocar o carro ou a equipe do serviço.' });
  const { el, fechar } = ui.abrirSheet({
    titulo: 'Sugerir horários',
    corpo,
    rodape: '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Fechar</button>' +
      (opcoes.length ? '<button type="button" class="btn btn-primario" data-acao="copiar-sugestoes">Copiar as três</button>' : '')
  });
  ui.delegar(el, '[data-acao]', 'click', async (acao) => {
    if (acao !== 'copiar-sugestoes') return;
    const ok = await copiarTexto(texto);
    ui.toast(ok ? 'Horários copiados' : 'Não foi possível copiar', ok ? 'ok' : 'erro');
    if (ok) fechar();
  });
}

/** Copia o link interno do tipo, com toast. @param {string} tipoId @returns {Promise<void>} */
export async function copiarLinkDoTipo(tipoId) {
  if (!tipoId) return;
  const ok = await copiarTexto(linkDoTipo(tipoId));
  ui.toast(ok ? 'Link copiado' : 'Não foi possível copiar', ok ? 'ok' : 'erro');
}

/* ================================================================== */
/* Sheets do serviço (8.5)                                             */
/* ================================================================== */

function chipsMotivoHTML(lista, escolhida) {
  return '<div class="chips-escolha" role="group" aria-label="Motivo">' + lista.map((m) =>
    '<button type="button" class="chip chip-escolha" data-acao="escolher-opcao" data-valor="' + esc(m.id) + '" aria-pressed="' + (escolhida === m.id ? 'true' : 'false') + '"' + (escolhida === m.id ? ' data-ativo' : '') + '>' + esc(m.rotulo) + '</button>'
  ).join('') + '</div>';
}

function marcarChipEscolhido(raiz, seletor, valor) {
  raiz.querySelectorAll(seletor).forEach((chip) => {
    const ativo = chip.getAttribute('data-valor') === valor;
    chip.setAttribute('aria-pressed', ativo ? 'true' : 'false');
    if (ativo) chip.setAttribute('data-ativo', ''); else chip.removeAttribute('data-ativo');
  });
}

function mostrarErroSheet(el, seletor, msg) {
  const p = el.querySelector(seletor);
  if (!p) return;
  p.textContent = msg || '';
  p.hidden = !msg;
}

function candidatoDe(a) {
  return {
    id: a.id, tipoId: a.tipoId, setorId: a.setorId, data: a.data, horaInicio: a.horaInicio, horaFim: a.horaFim,
    periodo: a.periodo || 'hora', horaAproximada: !!a.horaAproximada, origem: a.origem || 'loja',
    responsaveis: (a.responsaveis || []).slice(), equipeId: a.equipeId || null, veiculoId: a.veiculoId || null, semCarroConfirmado: !!a.semCarroConfirmado
  };
}

/* ---- Reagendar ---- */

function gravarReagendamento(a, c, motivo, analise, textos, u) {
  const mudancas = { status: 'reagendado' };
  for (const k of CAMPOS_HORARIO.concat(CAMPOS_RECURSOS, 'semCarroConfirmado')) if (difere(a[k], c[k])) mudancas[k] = c[k];
  /* Escolher um horário na coluna faz o registro aproximado virar hora exata; escolher um período mantém
     (ou devolve) a hora aproximada, e o dado guarda as horas derivadas do período (DIRECAO-2 2.2 e 2.3). */
  const periodoNovo = c.periodo || 'hora';
  const aproximadoNovo = periodoNovo !== 'hora' && !!c.horaAproximada;
  if ((a.periodo || 'hora') !== periodoNovo) mudancas.periodo = periodoNovo;
  if (!!a.horaAproximada !== aproximadoNovo) mudancas.horaAproximada = aproximadoNovo;
  const registro = { de: { data: a.data, horaInicio: a.horaInicio, horaFim: a.horaFim }, para: { data: c.data, horaInicio: c.horaInicio, horaFim: c.horaFim }, motivo: { opcao: motivo.opcao, texto: motivo.texto }, por: u.id, quando: agora() };
  mudancas.reagendamentos = (a.reagendamentos || []).concat(registro);
  if (analise.decisao.modo === 'justificar') mudancas.justificativaConflito = textos.justificativa.trim();
  if (analise.decisao.modo === 'pedir') mudancas.liberacao = novaLiberacao(u, textos.pedido);
  const grave = analise.conflitos.some((k) => k.severidade !== 'aviso');
  if (!grave && a.liberacao && a.liberacao.estado === 'pendente') mudancas.liberacao = null;
  return repo.transacao(() => {
    const novo = repo.atualizar('agendamentos', a.id, mudancas);
    auditarServico(novo, 'servico_reagendado', { campos: dados.diffCampos(a, novo, Object.keys(mudancas).filter((k) => !['reagendamentos', 'liberacao'].includes(k))), motivo: textoMotivo(motivo, dados.MOTIVOS_REAGENDAMENTO) });
    registrarConflito(novo, analise.decisao.modo, textos, u);
    avisar('agenda', 'Serviço reagendado', descricaoNotif(novo) + ' (era ' + util.fmtDataMedia(a.data) + ', ' + a.horaInicio + ')', pessoasDe(a).concat(pessoasDe(novo), gestores(), a.criadoPor), novo);
    return novo;
  });
}

/**
 * Sheet de reagendar (8.5): calendário do mês, coluna de horários livres, conflitos e motivo; grava status reagendado.
 * O calendário fica embutido, não em folha por cima: só existe uma folha por vez.
 * @param {string} id @param {{aoFechar?:()=>void}} [opcoes]
 */
export function abrirReagendar(id, opcoes = {}) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  const permissao = regras.podeTransitar(a, 'reagendado', u);
  if (!permissao.ok) { ui.toast(permissao.motivo, 'erro'); return; }
  const c = candidatoDe(a);
  const r = {
    motivo: { opcao: '', texto: '' }, justificativa: '', pedido: '', alternativas: [],
    mes: util.inicioMes(a.data), horaProvisoria: '', mostrarAssimMesmo: false, duracaoMin: 0
  };
  /* Registro por período: as cinco horas da tarde não são duração, são a faixa do dia. A coluna de horários e os
     dias com vaga usam a duração do tipo (ou os 60 min de registro sem tipo), senão nenhum dia tinha vaga. */
  if (a.horaAproximada) r.duracaoMin = duracaoDe(Object.assign({}, c, { horaInicio: '', horaFim: '' }));
  let gravou = false;
  const rotuloPeriodo = (obj) => (obj.horaAproximada && dados.PERIODOS[obj.periodo] && obj.periodo !== 'hora'
    ? dados.PERIODOS[obj.periodo].rotulo + ', das ' + obj.horaInicio + ' às ' + obj.horaFim
    : util.fmtIntervalo(obj.horaInicio, obj.horaFim));
  /* Quem registrou "tarde" pode reagendar para "manhã" sem inventar hora exata: os chips de período ficam
     acima do par calendário mais horários, e a coluna continua sendo o caminho para a hora exata. */
  const periodoHTML = () => (!a.horaAproximada ? '' :
    '<div class="campo mt3" data-parte="periodo"><span class="campo-rotulo">Período</span><div class="chips-escolha" role="group" aria-label="Período">' +
    ['manha', 'tarde', 'dia'].map((chave) => {
      const ativo = !!c.horaAproximada && c.periodo === chave;
      return '<button type="button" class="chip chip-escolha" data-acao="reagendar-periodo" data-valor="' + chave + '" aria-pressed="' + (ativo ? 'true' : 'false') + '"' + (ativo ? ' data-ativo' : '') + '>' + esc(dados.PERIODOS[chave].rotulo) + '</button>';
    }).join('') +
    '</div><p class="msg-nota">' + esc(c.horaAproximada ? 'Fica como período, das ' + c.horaInicio + ' às ' + c.horaFim + '. Escolher um horário na coluna troca por hora exata.' : 'Hora exata, ' + util.fmtIntervalo(c.horaInicio, c.horaFim) + '. Um período devolve a hora aproximada.') + '</p></div>');
  /* DIRECAO 4.7: ao reagendar, manter a mesma equipe (padrão) ou realocar quem estiver livre.
     Em "realocar" a coluna de horários é calculada sem recurso fixo, e o rodízio escolhe carro e equipe do horário. */
  const recursoMantido = { veiculoId: a.veiculoId || null, equipeId: a.equipeId || null, responsaveis: (a.responsaveis || []).slice(), semCarroConfirmado: !!a.semCarroConfirmado };
  const SEM_RECURSO = { veiculoId: null, equipeId: null, responsaveis: [], semCarroConfirmado: false };
  r.recurso = 'manter';
  r.semLivre = false;
  const aplicarRecurso = () => {
    r.semLivre = false;
    if (r.recurso !== 'realocar') { Object.assign(c, recursoMantido, { responsaveis: recursoMantido.responsaveis.slice() }); return; }
    const escolha = c.data && c.horaInicio && c.horaFim ? regras.escolherRecurso(Object.assign({}, c, SEM_RECURSO, { responsaveis: [] }), { ignorarId: a.id }) : null;
    if (escolha) Object.assign(c, { veiculoId: escolha.veiculoId || null, equipeId: escolha.equipeId || null, responsaveis: (escolha.responsaveis || []).slice(), semCarroConfirmado: !!escolha.semCarroConfirmado });
    else { Object.assign(c, recursoMantido, { responsaveis: recursoMantido.responsaveis.slice() }); r.semLivre = true; }
  };
  const cConsulta = () => (r.recurso === 'realocar' ? Object.assign({}, c, SEM_RECURSO, { responsaveis: [] }) : c);
  const recursoHTML = () =>
    '<div class="campo mt3" data-parte="recurso"><span class="campo-rotulo">Carro e equipe</span><div class="chips-escolha" role="group" aria-label="Carro e equipe">' +
    [['manter', 'Manter a mesma equipe'], ['realocar', 'Realocar quem estiver livre']].map(([valor, rotulo]) =>
      '<button type="button" class="chip chip-escolha" data-acao="escolher-recurso-reag" data-valor="' + valor + '" aria-pressed="' + (r.recurso === valor ? 'true' : 'false') + '"' + (r.recurso === valor ? ' data-ativo' : '') + '>' + rotulo + '</button>').join('') +
    '</div><p class="msg-nota">' + esc(r.semLivre ? 'Ninguém livre nesse horário. Fica com ' + (textoRecurso(recursoMantido) || 'a equipe atual') + '.' : 'Vai com ' + (textoRecurso(c) || 'equipe a definir') + '.') + '</p></div>';
  const analisar = () => {
    const analise = analisarConflitos(c, u, r, a);
    r.alternativas = analise.alternativas;
    return analise;
  };
  const corpo = () =>
    '<p class="mudo">Hoje marcado para <strong>' + esc(util.fmtDataMedia(a.data) + ', ' + rotuloPeriodo(a)) + '</strong></p>' +
    periodoHTML() +
    '<div class="agendar-duo mt3"><div class="agendar-duo-calendario"><span class="campo-rotulo">Nova data</span>' + calendarioMesHTML(cConsulta(), r) + '</div>' +
    '<div class="agendar-duo-horarios"><span class="campo-rotulo">Horário</span><div data-parte="regua">' + colunaHorariosHTML(cConsulta(), r) + notaHorarioHTML(c) + '</div></div></div>' +
    controlesHorarioHTML(c, 'rg') +
    recursoHTML() +
    '<div data-parte="faixa" class="mt3">' + faixaConflitoHTML(analisar(), u, r) + '</div>' +
    '<div class="campo mt4"><span class="campo-rotulo">Motivo</span>' + chipsMotivoHTML(dados.MOTIVOS_REAGENDAMENTO, r.motivo.opcao) + '</div>' +
    '<div class="campo"><label class="campo-rotulo" for="rg-texto">Detalhes <span class="opcional">(obrigatório em Outro)</span></label>' +
    '<textarea class="areatexto" id="rg-texto" rows="2" data-campo="motivo-texto">' + esc(r.motivo.texto) + '</textarea></div>' +
    '<p class="msg-erro-campo" data-erro hidden></p>';
  const { el, fechar } = ui.abrirSheet({
    titulo: 'Reagendar',
    corpo: corpo(),
    rodape: '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Voltar</button>' +
      '<button type="button" class="btn btn-primario" data-acao="confirmar-reagendar">Reagendar</button>',
    aoFechar: () => { if (typeof opcoes.aoFechar === 'function') opcoes.aoFechar(gravou); }
  });
  const corpoEl = el.querySelector('.sheet-corpo');
  const rerenderQuando = (tudo) => {
    if (tudo) { corpoEl.innerHTML = corpo(); }
    else {
      corpoEl.querySelector('[data-parte="regua"]').innerHTML = colunaHorariosHTML(cConsulta(), r) + notaHorarioHTML(c);
      const caixaRecurso = corpoEl.querySelector('[data-parte="recurso"]');
      if (caixaRecurso) caixaRecurso.outerHTML = recursoHTML();
      atualizarInputsHorario(corpoEl, c);
      trocarFaixa(corpoEl.querySelector('[data-parte="faixa"]'), faixaConflitoHTML(analisar(), u, r));
    }
    rolarHorarios(corpoEl);
    mostrarErroSheet(el, '[data-erro]', '');
  };
  const TROCA_TUDO = new Set(['escolher-data', 'escolher-dia', 'mes-anterior', 'mes-seguinte', 'primeiro-livre', 'mostrar-assim-mesmo']);
  rolarHorarios(corpoEl);
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao.startsWith('ui:')) return;
    if (tratarAcaoQuando(acao, alvo, c, r)) {
      /* Dia novo com período mantido: as horas derivadas seguem a faixa do dia escolhido (sábado tem faixa única). */
      if (c.horaAproximada && (acao === 'escolher-dia' || acao === 'escolher-data')) {
        const horas = regras.horasDoPeriodo(c.data, c.periodo, c.setorId);
        if (horas) { c.horaInicio = horas.horaInicio; c.horaFim = horas.horaFim; }
      }
      aplicarRecurso();
      rerenderQuando(TROCA_TUDO.has(acao));
      return;
    }
    if (acao === 'escolher-recurso-reag') {
      r.recurso = alvo.getAttribute('data-valor') === 'realocar' ? 'realocar' : 'manter';
      aplicarRecurso();
      rerenderQuando(true);
      return;
    }
    if (acao === 'reagendar-periodo') {
      const chave = alvo.getAttribute('data-valor');
      const horas = dados.PERIODOS[chave] ? regras.horasDoPeriodo(c.data, chave, c.setorId) : null;
      if (!horas) return;
      c.periodo = chave;
      c.horaInicio = horas.horaInicio;
      c.horaFim = horas.horaFim;
      c.horaAproximada = true;
      r.horaProvisoria = '';
      aplicarRecurso();
      rerenderQuando(true);
      return;
    }
    if (acao === 'escolher-opcao') {
      r.motivo.opcao = alvo.getAttribute('data-valor');
      marcarChipEscolhido(el, '[data-acao="escolher-opcao"]', r.motivo.opcao);
      mostrarErroSheet(el, '[data-erro]', '');
      if (r.motivo.opcao === 'outro') el.querySelector('#rg-texto').focus();
      return;
    }
    if (acao === 'aplicar-alternativa') {
      const alt = r.alternativas.find((x) => x.id === alvo.getAttribute('data-valor'));
      if (alt) {
        Object.assign(c, alt.mudancas);
        /* A alternativa pode trocar carro ou equipe: passa a ser o recurso mantido, senão a próxima troca de horário desfazia. */
        if (r.recurso === 'manter') Object.assign(recursoMantido, { veiculoId: c.veiculoId || null, equipeId: c.equipeId || null, responsaveis: (c.responsaveis || []).slice(), semCarroConfirmado: !!c.semCarroConfirmado });
        rerenderQuando(true);
      }
      return;
    }
    if (acao === 'confirmar-reagendar') {
      const analise = analisar();
      const mudouHorario = CAMPOS_HORARIO.some((k) => a[k] !== c[k]);
      if (!mudouHorario) { mostrarErroSheet(el, '[data-erro]', 'Escolha uma nova data ou um novo horário.'); return; }
      if (min(c.horaFim) <= min(c.horaInicio)) { mostrarErroSheet(el, '[data-erro]', 'O término precisa ser depois do início.'); return; }
      if (!r.motivo.opcao) { mostrarErroSheet(el, '[data-erro]', 'Escolha o motivo.'); return; }
      if (r.motivo.opcao === 'outro' && !r.motivo.texto.trim()) { mostrarErroSheet(el, '[data-erro]', 'Descreva o motivo.'); return; }
      if (analise.decisao.erro) { mostrarErroSheet(el, '[data-erro]', analise.decisao.erro); return; }
      const atual = servico(id);
      const permite = regras.podeTransitar(atual, 'reagendado', u);
      if (!permite.ok) { mostrarErroSheet(el, '[data-erro]', permite.motivo); return; }
      gravarReagendamento(atual, c, r.motivo, analise, r, u);
      gravou = true;
      const textoToast = 'Reagendado para ' + util.fmtDataMedia(c.data) + ', ' + (c.horaAproximada && dados.PERIODOS[c.periodo] && c.periodo !== 'hora' ? dados.PERIODOS[c.periodo].curto : c.horaInicio);
      fechar();
      if (temTelefoneCliente(atual)) ui.toastAcao(textoToast, { rotulo: 'Avisar cliente', aoClicar: () => abrirMensagens(id, 'reagendamento') });
      else ui.toast(textoToast);
    }
  });
  ui.delegar(el, '[data-campo]', 'change', (acao, alvo) => {
    if (tratarCampoQuando(alvo.getAttribute('data-campo'), alvo.value, c)) { aplicarRecurso(); rerenderQuando(alvo.getAttribute('data-campo') === 'dataCalendario'); }
  });
  ui.delegar(el, '[data-campo]', 'input', (acao, alvo) => {
    const campo = alvo.getAttribute('data-campo');
    if (campo === 'motivo-texto') r.motivo.texto = alvo.value;
    else if (campo === 'justificativa') r.justificativa = alvo.value;
    else if (campo === 'pedido') r.pedido = alvo.value;
  });
}

/** Rota #/servico/:id/reagendar: detalhe por baixo e a sheet por cima; fechar volta ao detalhe. */
function telaReagendarRota(ctx) {
  telaDetalhe(ctx);
  const id = ctx.params.id;
  const a = servico(id);
  if (!a || !dados.visivel(a, ctx.usuario || usuarioAtual())) return;
  abrirReagendar(id, {
    aoFechar: () => {
      if ((location.hash || '').startsWith('#/servico/' + id + '/reagendar')) ui.irPara('#/servico/' + id, { substituir: true });
    }
  });
}

/* ---- Cancelar ---- */

/** Sheet de cancelar com motivo; toast com desfazer de 8 s. @param {string} id */
export async function abrirCancelar(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  const permissao = regras.podeTransitar(a, 'cancelado', u);
  if (!permissao.ok) { ui.toast(permissao.motivo, 'erro'); return; }
  const motivo = await ui.pedirMotivo({ titulo: 'Cancelar serviço', opcoes: dados.MOTIVOS_CANCELAMENTO, rotuloOk: 'Cancelar serviço', perigo: true, ajuda: tituloServico(a) + ', ' + util.fmtDataMedia(a.data) });
  if (!motivo) return;
  const r = mudarStatus(id, 'cancelado', { motivo });
  if (!r.ok) ui.toast(r.erro, 'erro');
}

/* ---- Não realizado ---- */

/**
 * Sheet de não realizado com motivo; oferece "Reagendar agora" (duplicar).
 * Só depois da hora de início, não só depois do dia (DIRECAO 4.10).
 * @param {string} id
 */
export function abrirNaoRealizado(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  /* A menor cadeia permitida (DIRECAO-2 6.2): a partir de aguardando confirmação o app confirma e marca na
     mesma transação, como já faz de Agendado para Em andamento. A hora de início (4.10) é checada pelo motor. */
  const caminho = regras.caminhoSimples(a, u, 'nao_realizado');
  if (!caminho.ok) { ui.toast(caminho.atual ? 'Já está marcado como não realizado' : caminho.motivo, 'erro'); return; }
  const m = { opcao: '', texto: '' };
  const { el, fechar } = ui.abrirSheet({
    titulo: 'Não realizado',
    corpo: '<p class="mudo">' + esc(tituloServico(a) + ', ' + util.fmtDataMedia(a.data) + ', ' + a.horaInicio) + '</p>' +
      '<div class="campo mt3"><span class="campo-rotulo">Motivo</span>' + chipsMotivoHTML(dados.MOTIVOS_NAO_REALIZADO, '') + '</div>' +
      '<div class="campo"><label class="campo-rotulo" for="nr-texto">Detalhes <span class="opcional">(obrigatório em Outro)</span></label><textarea class="areatexto" id="nr-texto" rows="2"></textarea></div>' +
      '<p class="msg-erro-campo" data-erro hidden></p>',
    rodape: '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Voltar</button>' +
      '<button type="button" class="btn btn-perigo" data-acao="confirmar-nao-realizado">Marcar não realizado</button>'
  });
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao === 'escolher-opcao') {
      m.opcao = alvo.getAttribute('data-valor');
      marcarChipEscolhido(el, '[data-acao="escolher-opcao"]', m.opcao);
      mostrarErroSheet(el, '[data-erro]', '');
      if (m.opcao === 'outro') el.querySelector('#nr-texto').focus();
    } else if (acao === 'confirmar-nao-realizado') {
      m.texto = el.querySelector('#nr-texto').value.trim();
      if (!m.opcao) { mostrarErroSheet(el, '[data-erro]', 'Escolha o motivo.'); return; }
      if (m.opcao === 'outro' && !m.texto) { mostrarErroSheet(el, '[data-erro]', 'Descreva o motivo.'); return; }
      const foto = regras.fotoDoFechamento(servico(id));
      const r = regras.aplicarStatusSimples(id, 'nao_realizado', u, { motivo: m });
      if (!r.ok) { mostrarErroSheet(el, '[data-erro]', r.erro); return; }
      avisarFechamento(MENSAGEM_STATUS.nao_realizado, id, foto, u, { esperado: 'nao_realizado', notificar: r.notificar, depoisDeDesfazer: () => fechar() });
      /* A folha continua aberta (oferece "Reagendar agora") e o rerender global fica adiado enquanto há sheet:
         a tela de trás é atualizada agora, para o feed de Hoje não mostrar "Agendado" com o dado já gravado. */
      ui.rerender();
      el.querySelector('.sheet-corpo').innerHTML = ui.estadoVazio({ icone: 'alerta', titulo: 'Registrado como não realizado', texto: 'A gestão e quem criou o serviço recebem o aviso. Quer já marcar uma nova data?' });
      el.querySelector('.sheet-rodape').innerHTML = '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Fechar</button>' +
        '<button type="button" class="btn btn-primario" data-acao="reagendar-agora">Reagendar agora</button>';
    } else if (acao === 'reagendar-agora') {
      fechar();
      duplicar(id);
    }
  });
}

/* ---- Corrigir serviço fechado (16/12/2026) ---- */

/**
 * Folha "Corrigir" de um serviço fechado: as correções de status que a pessoa tem (regras.correcoesDe), o motivo curto
 * e opcional com atalhos de um toque, e, para a gerência e quem agendou, o atalho para editar os dados sem mexer no
 * status. Aplica por regras.corrigirStatus, que audita, e oferece desfazer; o aviso à gestão sai depois da janela.
 * @param {string} id
 */
export function abrirCorrigir(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  if (!regras.statusFinal(a.status)) { ui.toast('Este serviço não está fechado', 'info'); return; }
  const opcoes = regras.correcoesDe(a, u);
  const podeDados = regras.podeCorrigirFechado(a, u).dados && podeEditarServico(a, u);
  if (!opcoes.length && !podeDados) { ui.toast('Só a gerência, quem agendou e a equipe corrigem este serviço', 'erro'); return; }
  const escolha = { para: (opcoes.find((o) => o.ok) || {}).para || '', motivo: '' };
  const fechou = textoFechamento(a);
  const opcaoHTML = (o) => {
    const info = dados.STATUS_SIMPLES[dados.statusSimples(o.para)];
    const marcada = o.para === escolha.para;
    return '<button type="button" class="item corrigir-opcao" role="radio" data-acao="corrigir-para" data-valor="' + esc(o.para) + '" aria-checked="' + (marcada ? 'true' : 'false') + '"' +
      (marcada ? ' data-ativo' : '') + (o.ok ? '' : ' disabled title="' + esc(o.motivo) + '"') + '>' +
      '<span class="item-icone"><span class="feed-ponto ' + esc(info.classe) + '" aria-hidden="true"></span></span>' +
      '<span class="item-corpo"><span class="item-titulo">' + esc(o.rotulo) + '</span><span class="item-sub quebra">' + esc(o.ok ? o.sub : o.motivo) + '</span></span>' +
      '<span class="corrigir-marca" aria-hidden="true">' + icone('check', 18) + '</span></button>';
  };
  const rotuloOk = () => (opcoes.find((o) => o.para === escolha.para) || {}).confirmar || 'Corrigir';
  const corpo = '<p class="mudo">' + esc(tituloServico(a) + ', ' + util.fmtDataMedia(a.data)) + '</p>' +
    '<div class="corrigir-agora">' + ui.chipStatus(a.status, { simples: true }) + (fechou ? '<span class="corrigir-quem">' + esc(fechou) + '</span>' : '') + '</div>' +
    (opcoes.length
      ? '<div class="campo mt3"><span class="campo-rotulo">Mudar para</span><div class="lista sheet-lista-acoes corrigir-opcoes" role="radiogroup" aria-label="Mudar para">' + opcoes.map(opcaoHTML).join('') + '</div></div>' +
        '<div class="campo"><span class="campo-rotulo">Motivo <span class="opcional">(opcional)</span></span>' + chipsMotivoHTML(regras.MOTIVOS_CORRECAO, '') + '</div>' +
        '<div class="campo"><label class="campo-rotulo" for="corr-texto">Detalhes <span class="opcional">(opcional)</span></label><textarea class="areatexto" id="corr-texto" rows="2" placeholder="O que aconteceu, em uma linha"></textarea></div>'
      : '') +
    (podeDados
      ? '<button type="button" class="agendar-link" data-acao="corrigir-dados" data-id="' + esc(a.id) + '">' + icone('editar', 18) +
        '<span>Corrigir horário, equipe, carro ou endereço</span></button><p class="campo-ajuda">Editar os dados não muda o status.</p>'
      : '') +
    '<p class="msg-erro-campo" data-erro hidden></p>';
  const { el, fechar } = ui.abrirSheet({
    titulo: 'Corrigir serviço',
    corpo,
    rodape: '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Voltar</button>' +
      (opcoes.length ? '<button type="button" class="btn btn-primario" data-acao="confirmar-correcao"' + (escolha.para ? '' : ' disabled') + '>' + esc(rotuloOk()) + '</button>' : '')
  });
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao === 'corrigir-para') {
      escolha.para = alvo.getAttribute('data-valor');
      el.querySelectorAll('[data-acao="corrigir-para"]').forEach((b) => {
        const ativo = b === alvo;
        b.setAttribute('aria-checked', ativo ? 'true' : 'false');
        if (ativo) b.setAttribute('data-ativo', ''); else b.removeAttribute('data-ativo');
      });
      const ok = el.querySelector('[data-acao="confirmar-correcao"]');
      if (ok) { ok.disabled = false; ok.textContent = rotuloOk(); }
      mostrarErroSheet(el, '[data-erro]', '');
    } else if (acao === 'escolher-opcao') {
      const valor = alvo.getAttribute('data-valor');
      escolha.motivo = escolha.motivo === valor ? '' : valor;
      marcarChipEscolhido(el, '[data-acao="escolher-opcao"]', escolha.motivo);
    } else if (acao === 'corrigir-dados') {
      fechar();
      ui.irPara(rotaDeEdicao(id));
    } else if (acao === 'confirmar-correcao') {
      if (!escolha.para) { mostrarErroSheet(el, '[data-erro]', 'Escolha para onde o serviço vai.'); return; }
      const texto = (el.querySelector('#corr-texto') || {}).value || '';
      const r = regras.corrigirStatus(id, escolha.para, u, { motivo: { opcao: escolha.motivo, texto } });
      if (!r.ok) { mostrarErroSheet(el, '[data-erro]', r.erro); return; }
      fechar();
      ui.toastDesfazer('Corrigido: agora ' + dados.rotuloSimples(r.agendamento.status).toLowerCase(), {
        ms: 8000,
        aoDesfazer: () => {
          const d = regras.desfazerFechamento(id, r.foto, u, { deQuemFechou: true, esperado: r.agendamento.status });
          if (!d.ok) { ui.toast(d.erro || 'Não consegui desfazer', 'erro'); r.notificar(); }
        },
        aoConfirmar: r.notificar
      });
    }
  });
}

/* ---- Concluir ---- */

function iniciarAssinatura(canvas, estado) {
  const dpr = window.devicePixelRatio || 1;
  const largura = canvas.clientWidth || 320;
  const altura = canvas.clientHeight || 160;
  canvas.width = Math.round(largura * dpr);
  canvas.height = Math.round(altura * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--texto').trim();
  let desenhando = false;
  const ponto = (ev) => { const r = canvas.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; };
  canvas.addEventListener('pointerdown', (ev) => {
    desenhando = true;
    canvas.setPointerCapture(ev.pointerId);
    const p = ponto(ev);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ev.preventDefault();
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!desenhando) return;
    const p = ponto(ev);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    estado.assinou = true;
    const dica = canvas.parentElement.querySelector('[data-dica]');
    if (dica) dica.hidden = true;
    ev.preventDefault();
  });
  const soltar = () => { desenhando = false; };
  canvas.addEventListener('pointerup', soltar);
  canvas.addEventListener('pointercancel', soltar);
  canvas.addEventListener('pointerleave', soltar);
  estado.limpar = () => {
    ctx.clearRect(0, 0, largura, altura);
    estado.assinou = false;
    const dica = canvas.parentElement.querySelector('[data-dica]');
    if (dica) dica.hidden = false;
  };
  estado.exportar = () => {
    const maior = Math.max(canvas.width, canvas.height);
    const fator = maior > 600 ? 600 / maior : 1;
    const saida = document.createElement('canvas');
    saida.width = Math.round(canvas.width * fator);
    saida.height = Math.round(canvas.height * fator);
    const sctx = saida.getContext('2d');
    const fundo = getComputedStyle(document.documentElement).getPropertyValue('--card').trim();
    if (fundo) { sctx.fillStyle = fundo; sctx.fillRect(0, 0, saida.width, saida.height); }
    sctx.drawImage(canvas, 0, 0, saida.width, saida.height);
    return saida.toDataURL('image/png');
  };
}

function gravarConclusao(a, u, dadosConclusao) {
  const { marcados, obs, aprovou, pendencias, horaConclusao, dataUrl } = dadosConclusao;
  const quando = agora();
  const checklist = (a.checklist || []).map((k) => (marcados.has(k.id) && !k.feito ? Object.assign({}, k, { feito: true, por: u.id, quando }) : k));
  const abertos = checklist.filter((k) => !k.feito).length;
  const inicioMs = util.msDe(a.data, a.horaInicio);
  const concluidoEm = util.clamp(util.msDe(a.data, horaConclusao || a.horaFim), inicioMs, Math.max(inicioMs, quando));
  const depois = repo.transacao(() => {
    let assinaturaId = null;
    if (dataUrl) assinaturaId = repo.criar('assinaturas', { agendamentoId: a.id, dataUrl, por: u.id, quando }).id;
    const novo = repo.atualizar('agendamentos', a.id, {
      status: 'concluido', concluidoEm, obsConclusao: obs || null, pendenciasConclusao: abertos ? pendencias : null,
      clienteAprovou: !!aprovou, assinaturaId, checklist
    });
    // Itens marcados na sheet foram feitos antes da conclusão: entram no histórico antes do registro Concluído.
    for (const k of checklist) if (marcados.has(k.id) && !(a.checklist || []).find((x) => x.id === k.id).feito) auditarServico(novo, 'checklist_alterado', { motivo: 'Concluído: ' + k.texto });
    auditarServico(novo, 'servico_concluido', { campos: dados.diffCampos(a, novo, ['status', 'clienteAprovou']), motivo: abertos ? plural(abertos, 'pendência', 'pendências') + ': ' + pendencias : (obs || null) });
    return novo;
  });
  /* O aviso à gestão sai quando a janela de desfazer fecha (avisarFechamento), não dentro da gravação: desfeito, a
     gestão não fica com "concluiu" de um serviço que voltou para em andamento. */
  const notificar = () => avisar('status', 'Serviço concluído', nomeCurtoDe(u.nome) + ' concluiu ' + descricaoNotif(depois) + (abertos ? ', com ' + plural(abertos, 'pendência', 'pendências') : ''), gestores().concat(a.criadoPor, supervisores(a)), depois);
  return { agendamento: depois, notificar };
}

/** Sheet de concluir (6.7): pendências, obs, cliente aprovou, assinatura se o tipo pede, hora de conclusão. @param {string} id */
export function abrirConcluir(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  /* A menor cadeia permitida, como a folha de Não realizado: de A realizar a folha conclui direto, que é o que a faixa
     Fechar o dia e quem agendou (16/12/2026) precisam; a transição direta só existia a partir de Em andamento. */
  const permissao = regras.caminhoSimples(a, u, 'concluido');
  if (!permissao.ok) { ui.toast(permissao.atual ? 'Este serviço já está concluído' : permissao.motivo, 'erro'); return; }
  const tipo = tipoDe(a);
  const pedeAssinatura = !!(tipo && tipo.pedeAssinatura);
  const abertos = (a.checklist || []).filter((k) => !k.feito);
  const marcados = new Set();
  const assinatura = { assinou: false, pular: false, limpar: null, exportar: null };
  const hoje = util.hojeISO();
  const horaMax = a.data === hoje ? util.minParaHora(util.agoraMin()) : '23:59';
  const horaPadrao = a.data === hoje ? util.minParaHora(Math.max(min(a.horaInicio), util.agoraMin())) : a.horaFim;
  const contarAbertos = () => abertos.filter((k) => !marcados.has(k.id)).length;
  const rotuloBotao = () => { const n = contarAbertos(); return n ? 'Concluir com ' + plural(n, 'pendência', 'pendências') : 'Concluir'; };
  const itens = abertos.length
    ? '<div class="campo"><span class="campo-rotulo">Itens em aberto</span><div class="checklist">' + abertos.map((k) =>
      '<button type="button" class="check-linha" role="checkbox" aria-checked="false" data-acao="marcar-item" data-id="' + esc(k.id) + '"><span class="check-caixa" aria-hidden="true">' + icone('check', 18) + '</span><span class="check-corpo"><span class="check-texto">' + esc(k.texto) + '</span></span></button>'
    ).join('') + '</div></div>'
    : '<p class="mudo">Checklist completo.</p>';
  const corpo = itens +
    '<div data-parte="pendencias">' + (abertos.length ? ui.campo({ id: 'cc-pend', rotulo: 'Pendências', ajuda: 'Explique em uma linha o que ficou aberto', atributos: 'data-campo="pendencias"' }) : '') + '</div>' +
    ui.campo({ id: 'cc-obs', rotulo: 'Observações da conclusão', multilinha: true, atributos: 'data-campo="obs" rows="2" placeholder="Como foi o serviço, orientações deixadas ao cliente"' }) +
    '<label class="marcar"><input type="checkbox" data-campo="aprovou" checked><span class="caixa-marcar" aria-hidden="true">' + icone('check', 16) + '</span><span>Cliente aprovou o serviço</span></label>' +
    (pedeAssinatura
      ? '<div class="campo mt3"><span class="campo-rotulo">Assinatura do cliente</span>' +
        '<div data-parte="assinatura" style="position:relative"><canvas data-canvas style="display:block;width:100%;height:160px;border:1px solid var(--borda-forte);border-radius:var(--r-s);background:var(--card);touch-action:none" aria-label="Área de assinatura"></canvas>' +
        '<span data-dica class="mudo" style="position:absolute;left:12px;top:12px;pointer-events:none">Assine aqui</span></div>' +
        '<div class="btn-grupo mt2"><button type="button" class="btn btn-fantasma btn-pq" data-acao="limpar-assinatura">Limpar</button>' +
        '<button type="button" class="btn btn-fantasma btn-pq" data-acao="pular-assinatura" aria-pressed="false">Pular assinatura</button></div></div>'
      : '') +
    ui.campo({ id: 'cc-hora', rotulo: 'Horário de conclusão', tipo: 'time', valor: horaPadrao, atributos: 'data-campo="hora" min="' + esc(a.horaInicio) + '" max="' + esc(horaMax) + '"' }) +
    '<p class="msg-erro-campo" data-erro hidden></p>';
  const { el, fechar } = ui.abrirSheet({
    titulo: 'Concluir serviço',
    corpo,
    rodape: '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Voltar</button>' +
      '<button type="button" class="btn btn-primario" data-acao="confirmar-concluir">' + esc(rotuloBotao()) + '</button>'
  });
  const canvas = el.querySelector('[data-canvas]');
  if (canvas) requestAnimationFrame(() => iniciarAssinatura(canvas, assinatura));
  const atualizarPendencias = () => {
    el.querySelector('[data-acao="confirmar-concluir"]').textContent = rotuloBotao();
    const parte = el.querySelector('[data-parte="pendencias"]');
    if (parte) parte.hidden = contarAbertos() === 0;
  };
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao === 'marcar-item') {
      const itemId = alvo.getAttribute('data-id');
      if (marcados.has(itemId)) marcados.delete(itemId); else marcados.add(itemId);
      const ativo = marcados.has(itemId);
      alvo.setAttribute('aria-checked', ativo ? 'true' : 'false');
      if (ativo) alvo.setAttribute('data-feito', ''); else alvo.removeAttribute('data-feito');
      atualizarPendencias();
    } else if (acao === 'limpar-assinatura') {
      if (assinatura.limpar) assinatura.limpar();
    } else if (acao === 'pular-assinatura') {
      assinatura.pular = !assinatura.pular;
      alvo.setAttribute('aria-pressed', assinatura.pular ? 'true' : 'false');
      const parte = el.querySelector('[data-parte="assinatura"]');
      if (parte) parte.hidden = assinatura.pular;
    } else if (acao === 'confirmar-concluir') {
      const pendencias = (el.querySelector('[data-campo="pendencias"]') || {}).value || '';
      const obs = (el.querySelector('[data-campo="obs"]') || {}).value || '';
      const aprovou = !!(el.querySelector('[data-campo="aprovou"]') || {}).checked;
      const hora = (el.querySelector('[data-campo="hora"]') || {}).value || horaPadrao;
      if (contarAbertos() > 0 && !pendencias.trim()) { mostrarErroSheet(el, '[data-erro]', 'Explique as pendências para concluir.'); el.querySelector('[data-campo="pendencias"]').focus(); return; }
      if (min(hora) < min(a.horaInicio)) { mostrarErroSheet(el, '[data-erro]', 'A conclusão não pode ser antes do início (' + a.horaInicio + ').'); return; }
      if (pedeAssinatura && !assinatura.pular && !assinatura.assinou) { mostrarErroSheet(el, '[data-erro]', 'Colha a assinatura do cliente ou toque em "Pular assinatura".'); return; }
      const atual = servico(id);
      const permite = regras.caminhoSimples(atual, u, 'concluido');
      if (!permite.ok) { mostrarErroSheet(el, '[data-erro]', permite.atual ? 'Este serviço já está concluído' : permite.motivo); return; }
      const dataUrl = pedeAssinatura && !assinatura.pular && assinatura.assinou && assinatura.exportar ? assinatura.exportar() : null;
      const foto = regras.fotoDoFechamento(atual);
      const g = gravarConclusao(atual, u, { marcados, obs: obs.trim(), aprovou, pendencias: pendencias.trim(), horaConclusao: hora, dataUrl });
      fechar();
      avisarFechamento('Serviço concluído', id, foto, u, { esperado: 'concluido', notificar: g.notificar });
    }
  });
}

/* ---- Avisar atraso ---- */

/** Sheet de avisar atraso: 15, 30, 45 ou hora; grava, audita, notifica e abre o WhatsApp. @param {string} id */
export function abrirAvisarAtraso(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  if (!regras.acoesDisponiveis(a, u).avisarAtraso) { ui.toast('Você não pode avisar atraso neste serviço', 'erro'); return; }
  const cliente = clienteDe(a);
  const estado = { minutos: 15 };
  const novaHora = (m) => util.minParaHora(Math.min(min(a.horaInicio) + m, 23 * 60 + 59));
  const chips = '<div class="chips-escolha" role="group" aria-label="Atraso">' + ATRASOS_RAPIDOS.map((m) =>
    '<button type="button" class="chip chip-escolha" data-acao="escolher-atraso" data-valor="' + m + '" aria-pressed="' + (m === estado.minutos ? 'true' : 'false') + '"' + (m === estado.minutos ? ' data-ativo' : '') + '>' + m + ' min</button>'
  ).join('') + '</div>';
  const { el, fechar } = ui.abrirSheet({
    titulo: 'Avisar atraso',
    corpo: '<p class="mudo">' + esc(tituloServico(a) + ', marcado para ' + a.horaInicio) + (cliente && cliente.telefone ? '. O WhatsApp abre com a mensagem pronta.' : '') + '</p>' +
      '<div class="campo mt3"><span class="campo-rotulo">Quanto</span>' + chips + '</div>' +
      ui.campo({ id: 'at-hora', rotulo: 'Novo horário previsto', tipo: 'time', valor: novaHora(estado.minutos), atributos: 'data-campo="novaHora"' }) +
      '<p class="msg-erro-campo" data-erro hidden></p>',
    rodape: '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Voltar</button>' +
      '<button type="button" class="btn btn-primario" data-acao="confirmar-atraso">Avisar' + (cliente && cliente.telefone ? ' e abrir WhatsApp' : '') + '</button>'
  });
  const inputHora = el.querySelector('[data-campo="novaHora"]');
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao === 'escolher-atraso') {
      estado.minutos = Number(alvo.getAttribute('data-valor'));
      marcarChipEscolhido(el, '[data-acao="escolher-atraso"]', String(estado.minutos));
      inputHora.value = novaHora(estado.minutos);
    } else if (acao === 'confirmar-atraso') {
      const hora = inputHora.value || null;
      const minutos = hora ? Math.max(1, min(hora) - min(a.horaInicio)) : estado.minutos;
      if (!minutos || minutos < 1) { mostrarErroSheet(el, '[data-erro]', 'Escolha um atraso ou um novo horário depois do início.'); return; }
      const atrasoAvisado = { minutos, novaHora: hora, por: u.id, quando: agora() };
      const texto = 'Olá, sou da Green Decor. Vamos atrasar cerca de ' + minutos + ' minutos para a ' + nomeTipo(a) + ' das ' + a.horaInicio + '. Obrigado pela compreensão.';
      repo.transacao(() => {
        const novo = repo.atualizar('agendamentos', id, { atrasoAvisado });
        auditarServico(novo, 'atraso_avisado', { motivo: minutos + ' min' + (hora ? ', novo horário ' + hora : '') });
        avisar('atraso', 'Atraso avisado', nomeCurtoDe(u.nome) + ' avisou atraso de ' + minutos + ' min: ' + descricaoNotif(novo), gestores().concat(a.criadoPor), novo);
      });
      fechar();
      ui.toast('Atraso registrado');
      if (cliente && cliente.telefone) whatsapp(id, texto);
    }
  });
  inputHora.addEventListener('change', () => { marcarChipEscolhido(el, '[data-acao="escolher-atraso"]', ''); });
}

/* ---- Checklist em sheet, menu rápido, mais blocos ---- */

/** Checklist em sheet (a partir do cartão de Meu dia). @param {string} id */
export function abrirChecklist(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  const editavel = regras.acoesDisponiveis(a, u).checklist;
  const { el } = ui.abrirSheet({
    titulo: 'Checklist',
    corpo: '<p class="mudo">' + esc(tituloServico(a)) + '</p><div class="mt3" data-parte="checklist">' + checklistHTML(a, { editavel }) + '</div>',
    rodape: '<button type="button" class="btn btn-secundario" data-acao="ui:fechar-sheet">Fechar</button>'
  });
  ligarChecklist(el, id, (acao) => {
    if (acao === 'alternar-check') {
      const atual = servico(id);
      const parte = el.querySelector('[data-parte="checklist"]');
      if (atual && parte) parte.innerHTML = checklistHTML(atual, { editavel });
    } else if (!ui.sheetAberto()) {
      abrirChecklist(id);
    }
  });
}

/** Menu rápido do bloco (7.3): abrir, reagendar ou mover para, ligar, rota, compartilhar, próximo passo. @param {string} id */
export function abrirMenuRapido(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  const acoes = regras.acoesDisponiveis(a, u);
  const passo = regras.proximoPasso(a, u);
  const itens = [itemMenu('abrir', id, 'direita', 'Abrir')];
  if (passo) itens.push(itemMenu('passo', id, dados.STATUS[passo.para] ? dados.STATUS[passo.para].icone : 'check', passo.rotulo));
  if (acoes.reagendar) itens.push(itemMenu('reagendar', id, 'sincronizar', 'Reagendar'));
  itens.push(itemMenu('ligar', id, 'telefone', 'Ligar'));
  if (!a.enderecoAConfirmar && a.endereco) itens.push(itemMenu('rota', id, 'mapa', 'Rota'));
  itens.push(itemMenu('compartilhar', id, 'compartilhar', 'Compartilhar'));
  const { el, fechar } = ui.abrirSheet({
    titulo: tituloServico(a),
    corpo: '<p class="mudo">' + esc(util.fmtDataMedia(a.data) + ', ' + util.fmtIntervalo(a.horaInicio, a.horaFim)) + '</p><div class="lista sheet-lista-acoes menu-acoes mt2">' + itens.join('') + '</div>'
  });
  ui.delegar(el, '[data-acao]', 'click', (acao) => {
    if (acao.startsWith('ui:')) return;
    fechar();
    executarAcao(acao, id, { para: passo ? passo.para : null });
  });
}

/** Sheet "+N" com a lista de cartões de um cluster. @param {string[]} ids */
export function abrirMaisBlocos(ids) {
  const u = usuarioAtual();
  const lista = (ids || []).map(servico).filter((a) => a && dados.vePorArea(a, u));
  if (!lista.length) return;
  const { el, fechar } = ui.abrirSheet({
    titulo: plural(lista.length, 'serviço neste horário', 'serviços neste horário'),
    corpo: lista.map((a) => cartaoServico(a, { variante: 'lista' })).join('')
  });
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao.startsWith('ui:')) return;
    fechar();
    executarAcao(acao, alvo.getAttribute('data-id'));
  });
}

/* ---- Trocar carro ---- */

/** Sheet de trocar carro (9.1): outros veículos com estado no intervalo; aplica como edição com conflito. @param {string} id */
export function abrirTrocarCarro(id) {
  const a = servico(id);
  const u = usuarioAtual();
  if (!a || !u) return;
  if (!regras.acoesDisponiveis(a, u).trocarCarro) { ui.toast('Você não pode trocar o carro deste serviço', 'erro'); return; }
  const tipo = tipoDe(a);
  const c = candidatoDe(a);
  const t = { escolhido: false, justificativa: '', pedido: '' };
  const disp = disponibilidadeDe(c);
  const atual = veiculoDe(a);
  const cartoes = dados.veiculosAtivos().filter((v) => v.id !== a.veiculoId).map((v) => cartaoCarroHTML(v, disp.veiculos[v.id] || { estado: 'livre', comTexto: 'Livre' }, false, 'trocar-para')).join('');
  const semCarro = a.veiculoId && (!tipo || tipo.precisaVeiculo !== 'sim')
    ? '<button type="button" class="cartao-carro" data-acao="trocar-para" data-id="" aria-pressed="false"><span class="item-icone">' + icone('x', 18) + '</span><div class="cartao-carro-corpo"><div class="cartao-carro-nome">Sem carro</div><div class="cartao-carro-estado">Este serviço pode sair sem carro</div></div></button>'
    : '';
  const { el, fechar } = ui.abrirSheet({
    titulo: 'Trocar carro',
    corpo: '<p class="mudo">' + esc(tituloServico(a) + ', ' + util.fmtDataMedia(a.data) + ', ' + util.fmtIntervalo(a.horaInicio, a.horaFim)) + (atual ? '. Hoje com a ' + esc(atual.apelido || atual.nome) : '. Hoje sem carro') + '</p>' +
      '<div class="trocar-carro-lista mt3" role="group" aria-label="Carro">' + cartoes + semCarro + '</div>' +
      '<div data-parte="faixa" class="mt3"></div><p class="msg-erro-campo" data-erro hidden></p>',
    rodape: '<button type="button" class="btn btn-fantasma" data-acao="ui:fechar-sheet">Voltar</button>' +
      '<button type="button" class="btn btn-primario" data-acao="confirmar-troca" disabled>Trocar</button>'
  });
  const botao = el.querySelector('[data-acao="confirmar-troca"]');
  const analisar = () => analisarConflitos(c, u, t, a);
  const atualizarFaixa = () => {
    const analise = analisar();
    trocarFaixa(el.querySelector('[data-parte="faixa"]'), faixaConflitoHTML(analise, u, t));
    botao.disabled = !t.escolhido || !!analise.decisao.erro;
    botao.textContent = analise.decisao.modo === 'justificar' && !analise.coberto ? 'Trocar com justificativa' : analise.decisao.modo === 'pedir' && !analise.coberto ? 'Pedir liberação' : 'Trocar';
    mostrarErroSheet(el, '[data-erro]', '');
  };
  ui.delegar(el, '[data-acao]', 'click', (acao, alvo) => {
    if (acao === 'trocar-para') {
      const novoId = alvo.getAttribute('data-id') || null;
      c.veiculoId = novoId;
      c.semCarroConfirmado = !novoId;
      t.escolhido = true;
      el.querySelectorAll('[data-acao="trocar-para"]').forEach((k) => {
        const ativo = k === alvo;
        k.setAttribute('aria-pressed', ativo ? 'true' : 'false');
        if (ativo) k.setAttribute('data-ativo', ''); else k.removeAttribute('data-ativo');
      });
      atualizarFaixa();
    } else if (acao === 'aplicar-alternativa') {
      const analise = analisar();
      const alt = analise.alternativas.find((x) => x.id === alvo.getAttribute('data-valor'));
      if (alt && alt.mudancas.veiculoId !== undefined && Object.keys(alt.mudancas).every((k) => k === 'veiculoId' || k === 'semCarroConfirmado')) {
        Object.assign(c, alt.mudancas);
        t.escolhido = true;
        el.querySelectorAll('[data-acao="trocar-para"]').forEach((k) => {
          const ativo = (k.getAttribute('data-id') || null) === (c.veiculoId || null);
          k.setAttribute('aria-pressed', ativo ? 'true' : 'false');
          if (ativo) k.setAttribute('data-ativo', ''); else k.removeAttribute('data-ativo');
        });
        atualizarFaixa();
      } else {
        ui.toast('Essa alternativa muda horário ou equipe: use Editar', 'info');
      }
    } else if (acao === 'confirmar-troca') {
      const r = salvarServico(Object.assign({}, servico(id), { veiculoId: c.veiculoId, semCarroConfirmado: c.semCarroConfirmado }), { id, justificativa: t.justificativa, pedirLiberacao: t.pedido });
      if (!r.ok) { mostrarErroSheet(el, '[data-erro]', r.erros[0].mensagem); return; }
      const v = c.veiculoId ? dados.veiculoPorId(c.veiculoId) : null;
      ui.toast(v ? 'Trocado para a ' + (v.apelido || v.nome) : 'Serviço sem carro');
      fechar();
    }
  });
  ui.delegar(el, '[data-campo]', 'input', (acao, alvo) => {
    const campo = alvo.getAttribute('data-campo');
    if (campo === 'justificativa') t.justificativa = alvo.value;
    if (campo === 'pedido') t.pedido = alvo.value;
    const analise = analisar();
    botao.disabled = !t.escolhido || !!analise.decisao.erro;
  });
}

/** Abre #/servico/novo?origem=id com os campos copiados (6.7). @param {string} id @param {{data?:string}} [opcoes] */
export function duplicar(id, opcoes = {}) {
  const a = servico(id);
  if (!a) return;
  if (!dados.pode('criarServico')) { ui.toast('Você não pode criar serviços', 'erro'); return; }
  ui.irPara('#/servico/novo' + ui.montarQuery({ origem: id, data: opcoes.data || '' }));
}

/* ================================================================== */
/* Checklist e ordem de rota (6.7)                                     */
/* ================================================================== */

function alternarItem(id, itemId, comDesfazer) {
  const u = usuarioAtual();
  const a = servico(id);
  if (!a || !u) return { ok: false, erro: 'Serviço não encontrado' };
  if (!regras.acoesDisponiveis(a, u).checklist) return { ok: false, erro: 'Você não pode alterar este checklist' };
  const item = (a.checklist || []).find((k) => k.id === itemId);
  if (!item) return { ok: false, erro: 'Item não encontrado' };
  const feito = !item.feito;
  const checklist = a.checklist.map((k) => (k.id === itemId ? Object.assign({}, k, feito ? { feito: true, por: u.id, quando: agora() } : { feito: false, por: null, quando: null }) : k));
  repo.transacao(() => {
    const novo = repo.atualizar('agendamentos', id, { checklist });
    auditarServico(novo, 'checklist_alterado', { motivo: (feito ? 'Concluído: ' : 'Reaberto: ') + item.texto });
  });
  if (comDesfazer && feito) {
    ui.toastDesfazer('Item concluído', { ms: 5000, aoDesfazer: () => alternarItem(id, itemId, false) });
  } else {
    ui.anunciar(feito ? 'Item concluído' : 'Item reaberto');
  }
  return { ok: true };
}

/** Alterna item; grava por e quando ao marcar, limpa ao desmarcar; audita; toast com desfazer 5 s. @param {string} id @param {string} itemId */
export function alternarChecklist(id, itemId) {
  const r = alternarItem(id, itemId, true);
  if (!r.ok) ui.toast(r.erro, 'erro');
  return r;
}

/** @param {string} id @param {string} texto Efeitos: grava item avulso, audita. */
export function novoItemChecklist(id, texto) {
  const u = usuarioAtual();
  const a = servico(id);
  const t = String(texto || '').trim();
  if (!a || !u || !t) return { ok: false, erro: 'Descreva o item' };
  if (!regras.acoesDisponiveis(a, u).checklist) { ui.toast('Você não pode alterar este checklist', 'erro'); return { ok: false, erro: 'Sem permissão' }; }
  const item = { id: util.uid('k'), texto: t, feito: false, por: null, quando: null, obs: '' };
  repo.transacao(() => {
    const novo = repo.atualizar('agendamentos', id, { checklist: (a.checklist || []).concat(item) });
    auditarServico(novo, 'checklist_alterado', { motivo: 'Item adicionado: ' + t });
  });
  ui.toast('Item adicionado');
  return { ok: true, item };
}

/** @param {string} id @param {string} itemId @param {string} obs Efeitos: grava, audita. */
export function obsChecklist(id, itemId, obs) {
  const u = usuarioAtual();
  const a = servico(id);
  if (!a || !u) return { ok: false, erro: 'Serviço não encontrado' };
  if (!regras.acoesDisponiveis(a, u).checklist) { ui.toast('Você não pode alterar este checklist', 'erro'); return { ok: false, erro: 'Sem permissão' }; }
  const item = (a.checklist || []).find((k) => k.id === itemId);
  if (!item) return { ok: false, erro: 'Item não encontrado' };
  const texto = String(obs || '').trim();
  repo.transacao(() => {
    const novo = repo.atualizar('agendamentos', id, { checklist: a.checklist.map((k) => (k.id === itemId ? Object.assign({}, k, { obs: texto }) : k)) });
    auditarServico(novo, 'checklist_alterado', { motivo: 'Observação em "' + item.texto + '": ' + texto });
  });
  ui.toast('Observação salva');
  return { ok: true };
}

/** Grava ordemRota = índice + 1 na lista dada; audita rota_reordenada uma vez. @param {string[]} ids na nova ordem */
export function definirOrdemRota(ids) {
  const u = usuarioAtual();
  if (!u || !ids || !ids.length) return { ok: false, erro: 'Nada para ordenar' };
  const permitidos = [];
  ids.forEach((id, i) => {
    const a = servico(id);
    if (a && regras.acoesDisponiveis(a, u).reordenarRota) permitidos.push({ a, ordem: i + 1 });
  });
  if (!permitidos.length) return { ok: false, erro: 'Você não pode reordenar esta rota' };
  const mudados = permitidos.filter((p) => p.a.ordemRota !== p.ordem);
  if (!mudados.length) return { ok: true, alterados: 0 };
  repo.transacao(() => {
    for (const p of mudados) repo.atualizar('agendamentos', p.a.id, { ordemRota: p.ordem });
    const primeiro = permitidos[0].a;
    dados.auditar({
      acao: 'rota_reordenada', entidade: 'agendamento', entidadeId: primeiro.id,
      rotulo: 'Rota de ' + util.fmtData(primeiro.data).slice(0, 5) + ': ' + permitidos.map((p) => p.ordem + '. ' + tituloServico(p.a)).join('; '),
      campos: null, motivo: null, setorId: primeiro.setorId
    });
  });
  return { ok: true, alterados: mudados.length };
}

/* ================================================================== */
/* Contato e rota (8.7 a 8.9)                                          */
/* ================================================================== */

/** Texto de compartilhamento (8.7). @param {string} id @returns {string} */
export function textoCompartilhamento(id) {
  const a = servico(id);
  if (!a) return '';
  const cliente = clienteDe(a);
  const veiculo = veiculoDe(a);
  const equipe = equipeDe(a);
  const partes = [nomeTipo(a) + ', ' + util.fmtDataExtensa(a.data) + ', ' + util.fmtIntervalo(a.horaInicio, a.horaFim) + '.'];
  if (cliente) partes.push('Cliente: ' + cliente.nome + (cliente.telefone ? ', ' + util.telFmt(cliente.telefone) : '') + '.');
  partes.push('Endereço: ' + (a.enderecoAConfirmar || !a.endereco ? 'a confirmar' : util.enderecoTexto(a.endereco)) + '.');
  if (veiculo) partes.push('Carro: ' + veiculo.nome + (veiculo.placa ? ' (' + veiculo.placa + ')' : '') + '.');
  if (equipe) partes.push('Equipe: ' + (equipe.apelido || equipe.nome) + '.');
  const nomes = nomesCurtos(a.responsaveis || []);
  if (nomes.length) partes.push('Responsáveis: ' + nomes.join(', ') + '.');
  if (a.obs) partes.push('Obs: ' + a.obs);
  const base = String(location.href || '').split('#')[0];
  partes.push('Abrir no app: ' + base + '#/servico/' + a.id);
  return partes.join(' ');
}

/** navigator.share ou área de transferência com toast. @param {string} id @returns {Promise<void>} */
export async function compartilhar(id) {
  const a = servico(id);
  if (!a) return;
  const texto = textoCompartilhamento(id);
  if (navigator.share) {
    try { await navigator.share({ title: tituloServico(a), text: texto }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const ok = await copiarTexto(texto);
  ui.toast(ok ? 'Copiado' : 'Não foi possível copiar', ok ? 'ok' : 'erro');
}

/** Google Maps em modo direções (8.9). @param {string} id */
export function abrirRota(id) {
  const a = servico(id);
  if (!a) return;
  if (a.enderecoAConfirmar || !a.endereco || !a.endereco.logradouro) { ui.toast('Endereço a confirmar com o cliente', 'erro'); return; }
  abrirJanela('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(util.enderecoTexto(a.endereco)) + '&travelmode=driving');
}

/** tel: normalizado (8.8). @param {string} id */
export function ligar(id) {
  const a = servico(id);
  const cliente = clienteDe(a);
  if (!cliente || !util.telDigitos(cliente.telefone)) { ui.toast('Cliente sem telefone', 'erro'); return; }
  location.href = util.telHref(cliente.telefone);
}

/** wa.me com mensagem padrão ou a informada (8.8). @param {string} id @param {string} [mensagem] */
export function whatsapp(id, mensagem) {
  const a = servico(id);
  const cliente = clienteDe(a);
  if (!cliente || !util.telDigitos(cliente.telefone)) { ui.toast('Cliente sem telefone', 'erro'); return; }
  const texto = mensagem || ('Olá, sou da Green Decor. Estou a caminho para a ' + nomeTipo(a) + ' das ' + a.horaInicio + '.');
  abrirJanela(util.waHref(cliente.telefone, texto));
}

/** Copia o endereço completo e mostra toast. @param {string} id @returns {Promise<void>} */
export async function copiarEndereco(id) {
  const a = servico(id);
  if (!a) return;
  if (a.enderecoAConfirmar || !a.endereco) { ui.toast('Endereço a confirmar com o cliente', 'info'); return; }
  const ok = await copiarTexto(util.enderecoTexto(a.endereco));
  ui.toast(ok ? 'Endereço copiado' : 'Não foi possível copiar', ok ? 'ok' : 'erro');
}

/**
 * URL da rota do dia (8.9): origem na loja, paradas ativas com endereço na ordem de rota, até 9.
 * @param {object[]} lista agendamentos do dia @returns {{url:string, paradas:number, cortadas:number}}
 */
export function urlRotaDoDia(lista) {
  const ordem = (x, y) => {
    const ox = x.ordemRota == null ? Infinity : x.ordemRota;
    const oy = y.ordemRota == null ? Infinity : y.ordemRota;
    return ox - oy || String(x.horaInicio || '').localeCompare(String(y.horaInicio || ''));
  };
  const paradas = (lista || [])
    .filter((a) => a && regras.statusAtivo(a.status) && !a.enderecoAConfirmar && a.endereco && a.endereco.logradouro)
    .sort(ordem);
  const usadas = paradas.slice(0, MAX_PARADAS_MAPS);
  if (!usadas.length) return { url: '', paradas: 0, cortadas: 0 };
  const loja = (repo.config().loja || {}).endereco || '';
  const enderecos = usadas.map((a) => util.enderecoTexto(a.endereco));
  const destino = enderecos[enderecos.length - 1];
  const intermediarias = enderecos.slice(0, -1);
  let url = 'https://www.google.com/maps/dir/?api=1';
  if (loja) url += '&origin=' + encodeURIComponent(loja);
  url += '&destination=' + encodeURIComponent(destino);
  if (intermediarias.length) url += '&waypoints=' + intermediarias.map(encodeURIComponent).join('%7C');
  url += '&travelmode=driving';
  return { url, paradas: usadas.length, cortadas: paradas.length - usadas.length };
}
