/* Green Agenda, service worker (módulo app).
   Referência no v1: app/index.html não tem SW; o antigo sw.js do protótipo
   usava network-first com fallback universal para index.html, o que devolvia
   HTML para CSS e fonte. Aqui (ESPECIFICACAO.md, seção 13):
   - navegação (request.mode === 'navigate'): network-first, fallback para o
     ./index.html do cache;
   - assets da própria origem: cache-first com atualização em segundo plano
     (stale-while-revalidate);
   - a fonte Inter é servida pela própria origem (vendor/fontes/) e entra no
     pré-cache como qualquer asset, então a tipografia sobrevive offline sem
     cache separado nem host externo;
   - tudo o mais passa direto.
   Nunca devolve index.html para requisição que não seja de navegação.
   VERSAO é escrita à mão a cada deploy. */

const VERSAO = 'green-agenda-v18';
/* -v18 desde 16/12/2026: partes do sistema. Pousada (src/pousada/, css/pousada.css) e Conferência
   (src/conferencia/, css/conferencia.css) entraram ao lado da Agenda, com o registro src/partes.js, e entraram no
   pré-cache. dados-locais/ (dados reais do HMAX e das conferências) nunca passa pelo cache: vai sempre à rede. */
/* -v17 desde 16/12/2026: linha do tempo de hoje no topo da tela Hoje e Histórico com correção de serviço fechado.
   css/hoje-linha.css e src/hoje-linha.js entraram no pré-cache. */
/* -v16 desde 16/12/2026: quem colou a mensagem do grupo continua vendo e corrige (coladoPor), e quem agendou marca
   Concluído, Não realizado e Passar para amanhã. Nenhum arquivo novo no pré-cache. */
/* -v15 desde 16/12/2026: visibilidade por área (cada um vê a sua área, a gerência vê tudo; filtro de área na
   Visão geral; "Ocupado, outra área" em Carros). */
/* -v14 desde 15/12/2026: revisão da Visão geral pelos critérios de aceite
   (nome em duas linhas na coluna colada, rolagem inicial ao voltar para a
   tela, frota inteira no celular, tabelas sem quebra de valor). Nenhum
   arquivo novo no pré-cache.
   -v13 desde 15/12/2026: segunda publicação da Visão geral no mesmo dia, depois
   de ver a tela com os dados do dono: rótulo ancorado pela direita com limite
   de largura e linha de apoio dos números em duas linhas abaixo de 1280 px.
   Nenhum arquivo novo no pré-cache.
   -v12 desde 15/12/2026: a aba Visão geral (docs/redesign/VISAO-GERAL.md).
   css/visao.css e src/visao.js entraram no pré-cache.
   -v11 desde 15/12/2026: ajustes do teste com as mensagens reais do grupo
   (GRUPO-DEZ-2026.md, seção 6): autoria e equipe ao colar, opção de gravar os
   dias passados como concluídos, faixa "Sem hora marcada" no Calendário e
   cartão sem equipe. Nenhum arquivo novo no pré-cache.
   -v10 desde 15/12/2026: só a troca da chave, para descartar qualquer cópia
   antiga guardada durante a publicação.
   -v9 desde 15/12/2026: esquema 6 e a rodada do grupo de dezembro
   (docs/redesign/GRUPO-DEZ-2026.md): tela de agendar no modelo do grupo, tela
   Carros, ciente, fechar o dia e o botão Agendar na barra inferior. Nenhum
   arquivo novo no pré-cache: tudo mora nos módulos e nas folhas que já
   estavam na lista. Sem trocar a chave, quem já usa o app ficaria com o
   JavaScript antigo lendo dados do esquema novo.
   -v8 desde 25/09/2026: tela de entrar com o seletor de conta em duas linhas.
   -v7 desde 25/09/2026: esquema 5 (equipe oficial, perfil financeiro), o
   seletor de conta na tela de entrar e a publicação no GitHub Pages
   (scripts/publicar.sh), que serve o app em subcaminho: por isso todo
   caminho aqui continua relativo (./).
   -v6 desde 25/09/2026: a Inter saiu do Google Fonts e passou a ser servida de
   vendor/fontes/ (dois woff2 no pré-cache). O cache separado de fontes
   (green-agenda-fontes-v2) deixou de existir e é apagado na ativação, junto
   com a versão anterior do pré-cache.
   -v5 desde 24/09/2026: a nuvem (src/nuvem.js, src/config-nuvem.js e a cópia
   local do SDK do Firebase em vendor/firebase/) entrou no pré-cache, e o SW
   passou a tratar push e notificationclick.
   -v4 desde 24/09/2026: esquema 4 (presenças, apelidos, conta compartilhada)
   e a folha css/quadro.css entrou no pré-cache.
   -v3 desde 22/09/2026: esquema 3 (período e campos livres), src/whatsapp.js
   e as folhas css/registrar.css e css/hoje.css entraram no pré-cache.
   -v2 desde 18/09/2026: a interface passou a ser Inter e a Playfair saiu do
   app. O cache de fonte é cache-first e nunca revalida, então sem trocar a
   chave quem já usa o app continuaria recebendo a Playfair guardada. */

const PRE_CACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icone-192.png',
  './icone-512.png',
  './css/tokens.css',
  './css/base.css',
  './css/componentes.css',
  './css/agenda.css',
  './css/telas.css',
  './css/listas.css',
  './css/agendar.css',
  './css/registrar.css',
  './css/hoje.css',
  './css/quadro.css',
  './css/visao.css',
  './css/hoje-linha.css',
  './css/pousada.css',
  './css/conferencia.css',
  './vendor/fontes/inter-latin-wght-normal.woff2',
  './vendor/fontes/inter-latin-ext-wght-normal.woff2',
  './src/app.js',
  './src/util.js',
  './src/dados.js',
  './src/seed.js',
  './src/whatsapp.js',
  './src/regras.js',
  './src/ui.js',
  './src/icones.js',
  './src/logo.js',
  './src/grade.js',
  './src/agenda.js',
  './src/agendamento.js',
  './src/recursos.js',
  './src/visao.js',
  './src/hoje-linha.js',
  './src/partes.js',
  /* Partes do sistema: os módulos da Pousada e da Conferência. */
  './src/pousada/comum.js',
  './src/pousada/contrato.js',
  './src/pousada/demo.js',
  './src/pousada/faturamento.js',
  './src/pousada/fonte.js',
  './src/pousada/index.js',
  './src/pousada/mapa.js',
  './src/pousada/modelo.js',
  './src/pousada/painel.js',
  './src/conferencia/comum.js',
  './src/conferencia/demo.js',
  './src/conferencia/detalhe.js',
  './src/conferencia/fonte.js',
  './src/conferencia/index.js',
  './src/conferencia/lista.js',
  './src/conferencia/local.js',
  './src/conferencia/modelo.js',
  './src/conferencia/nova.js',
  './src/conferencia/valores.js',
  /* Nuvem: o módulo e a configuração são leves; o SDK (cerca de 1 MB) só é
     importado com a nuvem ligada, mas fica guardado para a primeira ativação
     e o app nativo funcionarem sem rede. */
  './src/nuvem.js',
  './src/config-nuvem.js',
  './vendor/firebase/firebase-app.js',
  './vendor/firebase/firebase-auth.js',
  './vendor/firebase/firebase-firestore.js',
  './vendor/firebase/firebase-messaging.js'
];

/* Resposta boa para guardar: ok da mesma origem. A opaca (resposta sem CORS
   de outra origem) deixou de ter uso quando a fonte passou a ser local. */
function podeGuardar(resposta) {
  return !!resposta && resposta.ok;
}

async function preCachear() {
  const cache = await caches.open(VERSAO);
  /* Um item por vez: um arquivo ausente não derruba a instalação inteira. */
  await Promise.all(PRE_CACHE.map(async (caminho) => {
    try {
      const resposta = await fetch(caminho, { cache: 'no-cache' });
      if (podeGuardar(resposta)) await cache.put(caminho, resposta);
    } catch (erro) {
      /* fica para a primeira visita online */
    }
  }));
}

async function apagarCachesAntigos() {
  const chaves = await caches.keys();
  await Promise.all(
    chaves
      .filter((chave) => chave !== VERSAO)
      .map((chave) => caches.delete(chave))
  );
}

self.addEventListener('install', (evento) => {
  evento.waitUntil(preCachear().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(apagarCachesAntigos().then(() => self.clients.claim()));
});

self.addEventListener('message', (evento) => {
  if (evento.data && evento.data.tipo === 'pular-espera') self.skipWaiting();
});

/* Push (modo nuvem, docs/NUVEM.md): o Cloud Messaging entrega um JSON com
   `notification` e `data`; sem este handler o navegador mostra um aviso
   genérico. O app nativo (Capacitor) não passa por aqui. */
function lerPush(evento) {
  if (!evento.data) return {};
  try { return evento.data.json() || {}; } catch (erro) {
    let texto = '';
    try { texto = evento.data.text(); } catch (e) { /* vazio */ }
    return { notification: { body: texto } };
  }
}

self.addEventListener('push', (evento) => {
  const carga = lerPush(evento);
  const n = carga.notification || {};
  const d = carga.data || {};
  const titulo = n.title || d.titulo || 'Green Agenda';
  const link = d.link || (carga.fcmOptions && carga.fcmOptions.link) || '#/notificacoes';
  const opcoes = {
    body: n.body || d.texto || '',
    icon: './icone-192.png',
    badge: './icone-192.png',
    tag: d.notificacaoId || undefined,
    data: { rota: link }
  };
  evento.waitUntil(self.registration.showNotification(titulo, opcoes));
});

/* Toque na notificação: foca a aba do app e manda a rota; sem aba, abre uma. */
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  const rota = (evento.notification.data && evento.notification.data.rota) || '#/notificacoes';
  const url = new URL('./' + (String(rota).startsWith('#') ? rota : '#/notificacoes'), self.registration.scope).href;
  evento.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
    const aberta = lista.find((c) => c.url.startsWith(self.registration.scope));
    if (aberta) {
      aberta.postMessage({ tipo: 'abrir-rota', rota: String(rota) });
      return aberta.focus();
    }
    return self.clients.openWindow(url);
  }));
});

/* Navegação: rede primeiro; sem rede, o index.html guardado. */
async function responderNavegacao(requisicao) {
  const cache = await caches.open(VERSAO);
  try {
    const resposta = await fetch(requisicao);
    if (podeGuardar(resposta)) cache.put('./index.html', resposta.clone());
    return resposta;
  } catch (erro) {
    const guardada = (await cache.match('./index.html')) || (await cache.match('./'));
    if (guardada) return guardada;
    return new Response('Sem conexão e sem cópia guardada da Green Agenda.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

/* Em desenvolvimento (localhost) a rede vem primeiro, para a edição de um
   arquivo aparecer na primeira recarga; o cache só serve sem rede. */
const DESENVOLVIMENTO = ['localhost', '127.0.0.1'].includes(self.location.hostname);

/* Assets da própria origem: cache-first com atualização em segundo plano. */
async function responderAsset(requisicao, evento) {
  const cache = await caches.open(VERSAO);
  if (DESENVOLVIMENTO) {
    try {
      const resposta = await fetch(requisicao, { cache: 'no-store' });
      if (podeGuardar(resposta)) cache.put(requisicao, resposta.clone());
      return resposta;
    } catch (erro) {
      const guardada = await cache.match(requisicao);
      if (guardada) return guardada;
      throw erro;
    }
  }
  const guardada = await cache.match(requisicao);
  const atualizacao = fetch(requisicao)
    .then((resposta) => {
      if (podeGuardar(resposta)) cache.put(requisicao, resposta.clone());
      return resposta;
    })
    .catch(() => guardada);
  if (guardada) {
    evento.waitUntil(atualizacao.catch(() => {}));
    return guardada;
  }
  return atualizacao;
}

self.addEventListener('fetch', (evento) => {
  const requisicao = evento.request;
  if (requisicao.method !== 'GET') return;

  let url;
  try { url = new URL(requisicao.url); } catch (erro) { return; }
  if (!/^https?:$/.test(url.protocol)) return;
  /* Dados reais das partes (dados-locais/pousada-hmax.json e conferencias.json): sempre da rede, nunca do cache,
     para nenhuma cópia velha (nem de outra pessoa) ficar guardada no aparelho. */
  if (url.pathname.includes('/dados-locais/')) return;

  if (requisicao.mode === 'navigate') {
    evento.respondWith(responderNavegacao(requisicao));
    return;
  }
  if (url.origin === self.location.origin) {
    evento.respondWith(responderAsset(requisicao, evento));
  }
});
