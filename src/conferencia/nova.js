/* Green, parte Conferência: src/conferencia/nova.js
   A tela #/conferencia/nova, "Avisar nova conferência": um formulário curto (cliente, orçamento, vendedor, nome do
   grupo do WhatsApp, observação) que registra a conferência como "Aguardando listagem", para o Claude saber que tem
   trabalho. O site não lê foto nem PDF: as fotos ficam no grupo, e é de lá que o Claude faz a listagem.
   O aviso fica na camada local (local.js) até o arquivo trazer a mesma conferência. Sem efeito colateral na importação. */

import * as ui from '../ui.js';
import * as comum from './comum.js';

const { modelo, fonte, local } = comum;

/* O que já foi digitado, para não perder ao sair e voltar nesta aba. */
let rascunho = { cliente: '', orcamento: '', vendedor: '', grupo: '', observacoes: '', fotosNoGrupo: true };

function formularioHTML(erros) {
  const e = erros || {};
  return '<form class="cf-form" novalidate>' +
    ui.campo({ id: 'cf-cliente', rotulo: 'Cliente', valor: rascunho.cliente, erro: e.cliente, obrigatorio: true, atributos: 'autocomplete="off" data-campo="cliente"' }) +
    '<div class="linha-campos">' +
      ui.campo({ id: 'cf-orcamento', rotulo: 'Número do orçamento', valor: rascunho.orcamento, erro: e.orcamento, ajuda: 'Do JR Gerente, sem os zeros da frente.', atributos: 'inputmode="numeric" autocomplete="off" data-campo="orcamento"' }) +
      ui.campo({ id: 'cf-vendedor', rotulo: 'Vendedor', valor: rascunho.vendedor, atributos: 'autocomplete="off" data-campo="vendedor"' }) +
    '</div>' +
    ui.campo({ id: 'cf-grupo', rotulo: 'Nome do grupo no WhatsApp', valor: rascunho.grupo, erro: e.grupo, obrigatorio: true, ajuda: 'Do jeito que aparece no celular, para o assistente achar a conversa.', atributos: 'autocomplete="off" data-campo="grupo"' }) +
    '<label class="cf-check"><input type="checkbox" id="cf-fotos" data-campo="fotosNoGrupo"' + (rascunho.fotosNoGrupo ? ' checked' : '') + '>' +
      '<span>As fotos de todos os cômodos já estão no grupo</span></label>' +
    ui.campo({ id: 'cf-obs', rotulo: 'Observação (opcional)', valor: rascunho.observacoes, multilinha: true, ajuda: 'O que o assistente precisa saber: cômodo que faltou, peça que já voltou, prazo do cliente.', atributos: 'rows="3" data-campo="observacoes"' }) +
    '<div class="cf-form-acoes">' +
      '<a class="btn btn-fantasma" href="' + comum.ROTAS.lista + '">Voltar</a>' +
      '<button type="submit" class="btn btn-primario">Avisar o assistente</button>' +
    '</div>' +
  '</form>';
}

function lerFormulario(raiz) {
  raiz.querySelectorAll('[data-campo]').forEach((el) => {
    const k = el.getAttribute('data-campo');
    rascunho[k] = el.type === 'checkbox' ? el.checked : el.value;
  });
  return Object.assign({}, rascunho);
}

/**
 * Renderiza o formulário.
 * @param {{alvo:HTMLElement, usuario?:object}} ctx
 */
export function telaNova(ctx) {
  const alvo = ctx.alvo;
  const u = comum.usuarioAtual(ctx);
  if (!comum.podeVer(u)) { comum.semAcesso(alvo); return; }
  const hashInicio = location.hash;
  ui.montarCabecalho({ titulo: 'Avisar nova conferência', voltar: true });
  ui.renderizar(alvo, comum.carregandoHTML());

  const desenhar = (leitura, erros) => {
    if (location.hash !== hashInicio) return;
    ui.renderizar(alvo,
      '<div class="cf cf-nova">' +
        comum.faixaFonteHTML(leitura) +
        '<div class="cf-bloco">' +
          '<p class="cf-intro">Crie no WhatsApp um grupo para esta conferência e poste as fotos de cada cômodo, com a etiqueta da peça aparecendo. ' +
          'Depois avise aqui: a conferência entra como <strong>Aguardando listagem</strong> e o assistente faz a listagem por setor a partir do grupo.</p>' +
          formularioHTML(erros) +
        '</div>' +
      '</div>',
      (raiz) => {
        const form = raiz.querySelector('form');
        form.addEventListener('input', () => lerFormulario(raiz));
        form.addEventListener('submit', (ev) => {
          ev.preventDefault();
          const campos = lerFormulario(raiz);
          const existentes = fonte.conferencias(leitura);
          const errosNovos = modelo.errosDoAviso(campos, existentes);
          if (Object.keys(errosNovos).length) {
            desenhar(leitura, errosNovos);
            const primeiro = alvo.querySelector('[aria-invalid="true"]');
            if (primeiro) primeiro.focus();
            return;
          }
          const r = modelo.avisarConferencia(local.ler(leitura.modo), campos, comum.nomeDe(u), modelo.isoLocal(new Date()), existentes);
          local.gravar(leitura.modo, r.estado);
          rascunho = { cliente: '', orcamento: '', vendedor: '', grupo: '', observacoes: '', fotosNoGrupo: true };
          ui.toast('Conferência avisada. Copie as pendências para o assistente ver.', 'ok', 4200);
          ui.irPara(comum.ROTAS.detalhe(r.aviso.id));
        });
        if (erros && Object.keys(erros).length) return;
        const primeiro = raiz.querySelector('#cf-cliente');
        if (primeiro && !rascunho.cliente && ui.ehDesktop()) primeiro.focus();
      });
  };

  fonte.carregar({ cache: true }).then((leitura) => desenhar(leitura, null), (erro) => {
    console.error(erro);
    ui.renderizar(alvo, '<div class="cf">' + ui.estadoVazio({ icone: 'alerta', titulo: 'Não consegui abrir o formulário', texto: 'Recarregue a página.' }) + '</div>');
  });
}
