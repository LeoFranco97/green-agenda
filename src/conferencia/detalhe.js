/* Green, parte Conferência: src/conferencia/detalhe.js
   A tela #/conferencia/<id>: o checklist das etapas (quem marcou e quando; marcar e desmarcar com Desfazer), o
   resumo por cor com os valores, os arquivos da listagem (abrem em nova aba), as dúvidas do Claude com o campo para
   a loja responder, as observações e o nome do grupo do WhatsApp (só o nome: o site não tem link para o grupo).
   O que a loja faz aqui fica na camada local (local.js) até o Claude registrar no arquivo.
   Sem efeito colateral na importação. */

import * as util from '../util.js';
import * as ui from '../ui.js';
import { icone } from '../icones.js';
import * as comum from './comum.js';

const { esc } = util;
const { modelo, fonte, local } = comum;

/* Dúvidas com a resposta aberta para correção, por conferência ('confId:duvidaId'). Só desta aba. */
const editando = new Set();

/** ' por Rafa em 14/12 às 10:00', ' por Rafa', ' em 14/12 às 10:00' ou ''. */
function porQuem(quem, quando) {
  const nome = comum.nomeVisivel(quem);
  return (quem ? (nome === 'assistente' ? ' pelo assistente' : ' por ' + nome) : '') + (quando ? ' em ' + modelo.fmtDataHora(quando) : '');
}

function etapaHTML(conf, e) {
  const def = modelo.ETAPAS.find((d) => d.id === e.id);
  const doClaude = e.quemMarca === 'claude' && !e.feito;
  let sub;
  if (e.feito) sub = 'Feito' + porQuem(e.quem, e.quando);
  else if (doClaude) sub = 'O assistente marca quando entregar a listagem no grupo';
  else sub = e.pendente ? 'Desmarcado' + porQuem(e.quem, e.quando) : 'Por fazer';
  const atual = modelo.etapaAtual(conf);
  const ehAtual = atual && atual.id === e.id && modelo.situacao(conf) !== 'encerrada';
  return '<li class="cf-etapa' + (e.feito ? ' cf-feito' : '') + (ehAtual ? ' cf-atual' : '') + (doClaude ? ' cf-etapa-claude' : '') + '">' +
    '<button type="button" class="cf-etapa-marcar" role="checkbox" aria-checked="' + (e.feito ? 'true' : 'false') + '" data-acao="cf:etapa" data-valor="' + e.id + '"' +
      ' aria-describedby="cf-etapa-' + e.id + '-sub">' +
      '<span class="cf-caixa" aria-hidden="true">' + (e.feito ? icone('check', 16) : '') + '</span>' +
      '<span class="cf-etapa-rotulo">' + esc(e.rotulo) + '</span>' +
    '</button>' +
    '<p class="cf-etapa-sub" id="cf-etapa-' + e.id + '-sub">' + esc(sub) + (def && !e.feito && !doClaude ? '<span class="visualmente-oculto">. ' + esc(def.ajuda) + '</span>' : '') + '</p>' +
    (e.nota ? '<p class="cf-etapa-nota">' + esc(e.nota) + '</p>' : '') +
    (e.pendente ? '<p class="cf-local-aviso">Marcado aqui; falta o assistente registrar</p>' : '') +
  '</li>';
}

function resumoHTML(conf) {
  const r = conf.resumo;
  if (!r) {
    return '<section class="cf-bloco" aria-labelledby="cf-t-resumo"><h2 class="cf-bloco-titulo" id="cf-t-resumo">Resumo</h2>' +
      '<p class="cf-mudo">' + (modelo.etapa(conf, 'listagem').feito ? 'A listagem foi feita, mas o resumo ainda não veio no arquivo.' : 'O resumo por cor aparece aqui quando o assistente entregar a listagem.') + '</p></section>';
  }
  const linha = (rotulo, valor, cor, extra) => '<div class="cf-valor"' + (cor ? ' data-cor="' + cor + '"' : '') + '><dt>' +
    (cor ? '<span class="cf-ponto" data-cor="' + cor + '" aria-hidden="true"></span>' : '') + esc(rotulo) + '</dt><dd class="num">' + esc(valor) + (extra ? '<span class="cf-valor-extra">' + esc(extra) + '</span>' : '') + '</dd></div>';
  return '<section class="cf-bloco" aria-labelledby="cf-t-resumo"><h2 class="cf-bloco-titulo" id="cf-t-resumo">Resumo</h2>' +
    comum.faixaCoresHTML(r) +
    '<p class="cf-mudo cf-resumo-pecas">' + r.itens + (r.itens === 1 ? ' peça' : ' peças') + ' no orçamento' + (r.azul ? ' e ' + r.azul + ' fora dele' : '') + '.</p>' +
    '<dl class="cf-valores">' +
      linha('Valor do orçamento', comum.reais(r.valorOrcamento)) +
      linha('No cliente e confere (branco e amarelo)', comum.reais(r.valorConfere), 'branco') +
      linha('No orçamento e não está no cliente', comum.reais(r.valorVermelho), 'vermelho') +
      linha('No cliente e fora do orçamento', comum.reais(r.valorAzul), 'azul', r.azulSemPreco ? r.azulSemPreco + (r.azulSemPreco === 1 ? ' peça sem preço, fora da soma' : ' peças sem preço, fora da soma') : '') +
    '</dl>' +
    '<dl class="cf-valores cf-valores-acao">' +
      linha('A cobrar', comum.reais(r.valorCobrar)) +
      linha('A recolher', comum.reais(r.valorRecolher)) +
    '</dl>' +
  '</section>';
}

function arquivosHTML(conf, leitura) {
  if (!conf.arquivos.length) return '';
  return '<section class="cf-bloco" aria-labelledby="cf-t-arquivos"><h2 class="cf-bloco-titulo" id="cf-t-arquivos">Arquivos</h2><ul class="cf-arquivos">' +
    conf.arquivos.map((a) => leitura.modo === 'demo'
      ? '<li><span class="cf-arquivo cf-arquivo-off">' + comum.iconeCf('arquivo', 20) + '<span>' + esc(a.rotulo) + '<span class="cf-mudo">Demonstração, sem arquivo</span></span></span></li>'
      : '<li><a class="cf-arquivo" href="' + esc(fonte.enderecoArquivo(a.caminho)) + '" target="_blank" rel="noopener">' + comum.iconeCf('arquivo', 20) +
        '<span>' + esc(a.rotulo) + '<span class="visualmente-oculto"> (abre em nova aba)</span></span>' + comum.iconeCf('externo', 16) + '</a></li>').join('') +
    '</ul></section>';
}

function duvidaHTML(conf, d) {
  const chave = conf.id + ':' + d.id;
  const emEdicao = !d.resposta || editando.has(chave);
  const idCampo = 'cf-resp-' + d.id;
  return '<li class="cf-duvida' + (d.resposta ? ' cf-respondida' : '') + '">' +
    '<p class="cf-duvida-texto">' + esc(d.texto) + '</p>' +
    (d.resposta && !emEdicao
      ? '<div class="cf-resposta"><p class="cf-resposta-texto">' + esc(d.resposta) + '</p>' +
          '<p class="cf-mudo">' + esc('Respondida' + porQuem(d.respondidaPor, d.quando)) + '</p>' +
          (d.pendente ? '<p class="cf-local-aviso">Respondida aqui; falta o assistente registrar</p>' : '') +
          '<button type="button" class="btn btn-fantasma btn-pq" data-acao="cf:editar-resposta" data-valor="' + esc(d.id) + '">' + icone('editar', 16) + '<span>Corrigir resposta</span></button>' +
        '</div>'
      : '<div class="campo cf-resposta-campo"><label class="campo-rotulo" for="' + idCampo + '">Resposta da loja</label>' +
          '<textarea class="areatexto" id="' + idCampo + '" rows="2">' + esc(d.resposta) + '</textarea>' +
          '<div class="cf-resposta-acoes">' +
            (d.resposta ? '<button type="button" class="btn btn-fantasma btn-pq" data-acao="cf:cancelar-resposta" data-valor="' + esc(d.id) + '">Voltar</button>' : '') +
            '<button type="button" class="btn btn-secundario btn-pq" data-acao="cf:responder" data-valor="' + esc(d.id) + '">Responder</button>' +
          '</div></div>') +
  '</li>';
}

function duvidasHTML(conf) {
  if (!conf.duvidas.length) return '';
  const abertas = modelo.duvidasAbertas(conf).length;
  return '<section class="cf-bloco" aria-labelledby="cf-t-duvidas"><h2 class="cf-bloco-titulo" id="cf-t-duvidas">Dúvidas da listagem' +
    (abertas ? ' <span class="cf-contador">' + abertas + '</span>' : '') + '</h2>' +
    '<ul class="cf-duvidas">' + conf.duvidas.map((d) => duvidaHTML(conf, d)).join('') + '</ul></section>';
}

function cabecaHTML(conf) {
  const p = modelo.progresso(conf);
  const linhas = [];
  if (conf.grupo) linhas.push('<p class="cf-grupo">' + icone('whatsapp', 18) + '<span><span class="cf-mudo">Grupo no WhatsApp</span> ' + esc(conf.grupo) + '</span></p>');
  else linhas.push('<p class="cf-grupo cf-mudo">' + icone('whatsapp', 18) + '<span>Grupo do WhatsApp não informado</span></p>');
  return '<section class="cf-bloco cf-cabeca">' +
    '<div class="cf-cabeca-topo">' + comum.seloEtapaHTML(conf) + '<span class="cf-mudo">' + p.feitas + ' de ' + p.total + ' etapas</span></div>' +
    comum.barraEtapasHTML(conf) +
    linhas.join('') +
    (conf.origem === 'aviso' ? '<p class="cf-local-aviso">Avisada no site por ' + esc(conf.avisadaPor || 'sem nome') + ' em ' + esc(modelo.fmtDataHora(conf.avisadaEm)) + '. O assistente ainda não viu: copie as pendências e cole na conversa.</p>' : '') +
  '</section>';
}

/**
 * Renderiza uma conferência.
 * @param {{alvo:HTMLElement, params:{id:string}, usuario?:object}} ctx
 */
export function telaDetalhe(ctx) {
  const alvo = ctx.alvo;
  const u = comum.usuarioAtual(ctx);
  if (!comum.podeVer(u)) { comum.semAcesso(alvo); return; }
  const id = decodeURIComponent(String((ctx.params && ctx.params.id) || ''));
  const hashInicio = location.hash;
  ui.montarCabecalho({ titulo: 'Conferência', voltar: true });
  ui.renderizar(alvo, comum.carregandoHTML());

  const desenhar = (leitura, manter) => {
    if (location.hash !== hashInicio) return;
    const conf = fonte.conferencias(leitura).find((c) => c.id === id);
    if (!conf) {
      ui.montarCabecalho({ titulo: 'Conferência', voltar: true });
      ui.renderizar(alvo, '<div class="cf">' + comum.faixaFonteHTML(leitura) + ui.estadoVazio({ icone: 'prancheta', titulo: 'Conferência não encontrada', texto: 'Ela pode ter sido tirada do arquivo, ou o aviso foi excluído.' }) +
        '<p class="centro"><a class="btn btn-secundario" href="' + comum.ROTAS.lista + '">Ver todas as conferências</a></p></div>');
      return;
    }
    const sub = [conf.orcamento ? 'Orçamento ' + conf.orcamento : 'Sem número de orçamento', conf.vendedor ? 'Vendedor ' + conf.vendedor : ''].filter(Boolean).join(' · ');
    ui.montarCabecalho({ titulo: conf.cliente, subtitulo: sub, voltar: true });
    const pend = modelo.pendencias(leitura.arquivo, local.ler(leitura.modo));
    ui.renderizar(alvo,
      '<div class="cf cf-detalhe">' +
        comum.faixaFonteHTML(leitura) +
        cabecaHTML(conf) +
        '<div class="cf-colunas">' +
          '<div class="cf-coluna">' +
            '<section class="cf-bloco" aria-labelledby="cf-t-etapas"><h2 class="cf-bloco-titulo" id="cf-t-etapas">Etapas</h2>' +
              '<ol class="cf-etapas">' + conf.etapas.map((e) => etapaHTML(conf, e)).join('') + '</ol></section>' +
            duvidasHTML(conf) +
          '</div>' +
          '<div class="cf-coluna">' +
            resumoHTML(conf) +
            arquivosHTML(conf, leitura) +
            (conf.observacoes ? '<section class="cf-bloco" aria-labelledby="cf-t-obs"><h2 class="cf-bloco-titulo" id="cf-t-obs">Observações</h2><p class="cf-obs">' + esc(conf.observacoes) + '</p></section>' : '') +
          '</div>' +
        '</div>' +
        '<div class="cf-rodape">' + comum.botaoPendenciasHTML(pend.total) +
          (conf.origem === 'aviso' ? '<button type="button" class="btn btn-fantasma" data-acao="cf:excluir-aviso">' + icone('lixeira', 18) + '<span>Excluir este aviso</span></button>' : '') +
        '</div>' +
      '</div>',
      (raiz) => ligar(raiz, conf, leitura),
      { manterRolagem: !!manter });
  };

  const regravar = (leitura, anterior, novo, mensagem) => {
    local.gravar(leitura.modo, novo);
    desenhar(leitura, true);
    ui.toastDesfazer(mensagem, { aoDesfazer: () => { local.gravar(leitura.modo, anterior); desenhar(leitura, true); } });
  };

  const ligar = (raiz, conf, leitura) => {
    ui.delegar(raiz, '[data-acao]', 'click', (acao, el) => {
      const valor = el.getAttribute('data-valor');
      const agora = modelo.isoLocal(new Date());
      if (acao === 'cf:etapa') {
        const e = modelo.etapa(conf, valor);
        if (!e) return;
        if (e.quemMarca === 'claude' && !e.feito) {
          ui.toast('A listagem é marcada pelo assistente quando ele entrega no grupo.', 'info', 3600);
          return;
        }
        const anterior = local.ler(leitura.modo);
        const novo = modelo.marcarEtapa(anterior, conf.id, e.id, !e.feito, comum.nomeDe(u), agora);
        regravar(leitura, anterior, novo, '"' + e.rotulo + '" ' + (e.feito ? 'desmarcada' : 'marcada'));
      } else if (acao === 'cf:responder') {
        const campo = raiz.querySelector('#cf-resp-' + CSS.escape(valor));
        const texto = campo ? campo.value.trim() : '';
        if (!texto) { ui.toast('Escreva a resposta antes.', 'erro'); if (campo) campo.focus(); return; }
        const anterior = local.ler(leitura.modo);
        const novo = modelo.responderDuvida(anterior, conf.id, valor, texto, comum.nomeDe(u), agora);
        editando.delete(conf.id + ':' + valor);
        regravar(leitura, anterior, novo, 'Resposta guardada');
      } else if (acao === 'cf:editar-resposta') {
        editando.add(conf.id + ':' + valor);
        desenhar(leitura, true);
        const campo = alvo.querySelector('#cf-resp-' + CSS.escape(valor));
        if (campo) campo.focus();
      } else if (acao === 'cf:cancelar-resposta') {
        editando.delete(conf.id + ':' + valor);
        desenhar(leitura, true);
      } else if (acao === 'cf:copiar') {
        comum.copiarPendencias(leitura, u);
      } else if (acao === 'cf:excluir-aviso') {
        ui.confirmar({ titulo: 'Excluir este aviso?', texto: 'O aviso de ' + conf.cliente + ' sai deste aparelho. Se o assistente já recebeu as pendências, ele ainda pode criar a conferência.', rotuloOk: 'Excluir', perigo: true })
          .then((ok) => {
            if (!ok) return;
            local.gravar(leitura.modo, modelo.removerAviso(local.ler(leitura.modo), conf.id));
            ui.toast('Aviso excluído', 'ok');
            ui.irPara(comum.ROTAS.lista);
          });
      }
    });
  };

  fonte.carregar().then((leitura) => desenhar(leitura, false), (erro) => {
    console.error(erro);
    ui.renderizar(alvo, '<div class="cf">' + ui.estadoVazio({ icone: 'alerta', titulo: 'Não consegui abrir a conferência', texto: 'Recarregue a página.' }) + '</div>');
  });
}
