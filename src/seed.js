/* Green Agenda, módulo dados: src/seed.js
   Dados iniciais fictícios, gerados UMA vez, relativos à data e à hora da
   primeira abertura. Nunca rejuvenescidos depois: dados.repo.iniciar só chama
   gerarSeed quando não existe meta gravada; em dia novo o dado salvo fica
   como está (meta.seedHoje é só registro).
   Conteúdo exato na ESPECIFICACAO.md, seção 10, mais a DIRECAO-3.md, seção 6:
   28 pessoas na lista oficial de 25/09/2026 (equipe real, contatos fictícios;
   Cleibiane, João Marcelo e Maria entraram na v4, João Vitor e Leonardo na
   v5, e Lidiane e Robson ficam cadastrados como inativos até o dono
   confirmar) e 2 contas compartilhadas que não contam como pessoa,
   11 clientes fictícios, 12 tipos com checklist mais o tipo "Loja", 4 equipes,
   4 veículos (a Strada entrou na v3, sem placa), 2 indisponibilidades,
   19 agendamentos de despacho mais 5 registros no formato do grupo AGENDA
   GREEN, 5 presenças do dia que imitam as capturas, config, notificações e
   auditoria iniciais.
   Rodada 5 (dia cheio de demonstração, 24/09/2026): mais 10 registros de
   hoje (a31 a a44), 30 nos sete dias seguintes (a50 a a79, com um dia lotado
   e um sábado com poucos), 10 na semana passada (a80 a a89), 6 presenças de
   hoje (pr6 a pr11), notificações e auditoria coerentes. Os registros de
   hoje com hora fixa ganham o status pela hora da geração (estadoHoje):
   o que já terminou está concluído, o que cobre agora está em andamento,
   o resto continua agendado. Os dias futuros e passados são escolhidos
   pelo dia da semana (diasUteisFuturos, sabadoProximo, diasUteisPassados),
   e H+4 recebe só registros sem Baú e sem Daniela, porque os dois estão
   fora nesse dia (i1 e a folga da escala). a16 e a2, do seed original,
   também passaram a ganhar o status pela hora, e o criador do a16 virou
   Eder, para Herti e Samuel serem os dois "sem aviso" do quadro.
   Rodada 6 (equipe oficial, 25/09/2026): nomes completos e cargos da lista
   do dono, perfil financeiro para o administrativo, Caroline saiu (o a21 e
   a auditoria dele passaram para o Eder), Lidiane e Robson ficaram inativos
   (o que era da Lidiane, equipe Decoração, registros e notificações, passou
   para o Eber), Cleibiane corrigida (id u_cleibiane), João Vitor e Leonardo
   entraram. Quem não se sabe o que faz tem o cargo "Trabalho a definir".
   A mesma lista alimenta a migração 4 para 5 (dados.MIGRACOES) por
   equipeOficial(), para quem já tinha dados gravados.
   Gera o esquema v4 direto (docs/redesign/DIRECAO.md, 5.2, DIRECAO-2.md,
   seção 2, e DIRECAO-3.md, seção 2): horário em faixas (o almoço é o vão
   entre duas faixas), exceções por data, regras de agendamento nos tipos,
   mensagens padrão ao cliente, período e campos livres nos agendamentos,
   apelidos e conta compartilhada nos usuários, presenças por pessoa e dia,
   config.locais com a loja e o galpão (galpão sem endereço, de propósito).
   Clientes, telefones e endereços são fictícios e continuam fictícios.
   Nome, endereço e telefone das capturas do grupo não se repetem aqui.
   Rodada 7 (o grupo em dezembro de 2026, docs/redesign/GRUPO-DEZ-2026.md):
   a frota fictícia deu lugar à frota real do grupo, nos mesmos ids (ve1
   Bongô, ve2 Carro 02, ve3 Ônix, ve4 Strada) mais a 06 (ve5), todas sem
   placa, porque placa não se inventa; Fran e Luan entraram ("Trabalho a
   definir"), e Marilene, Cleibiane e Maria Eduarda ganharam o apelido que o
   grupo usa (Nena, Clebi, Mari). Os registros foram refeitos para parecer
   uma semana do grupo, sempre com cliente e endereço FICTÍCIOS: hoje com
   15 serviços de cortinas, móveis, decoração, Natal, flores e pós-venda nas sete formas de
   quando, equipes em dupla, despacho da vendedora para Éder e Ryan, um
   serviço com duas paradas, uma carona na 02, o Bongô com dois serviços em
   sequência, cientes dados e por dar, e dois serviços da véspera que
   ninguém fechou (para a faixa "Fechar o dia"); amanhã com 8, o resto da
   semana com 18, e a semana passada concluída. Esquema 6 direto: `quando`,
   `paradas`, `carona`, `cientes`, `depoisDeId` e `ordemRota` em cada
   agendamento, `apelidos` em cada veículo. rodadaDezembro() entrega a
   mesma frota e as mesmas pessoas para a migração 5 para 6.
   Rodada 8 (placas, 16/12/2026): o dono informou a frota com placa. A 02 e a
   06 ganharam o modelo no nome (Jumpy 02, Expert 06) e entraram a Master
   (ve6) e a Jumpy 01 (ve7), com as cores 6 e 7. frotaComPlacas() entrega a
   frota para a migração 6 para 7. */

import * as util from './util.js';
import { mensagemDoServico, textoDaData } from './whatsapp.js';

/** Senha comum de todos os usuários do seed. O hash é calculado por quem grava (repo.iniciar). */
export const SENHA_DEMO = 'demo123';

const TODOS_SETORES = ['dec', 'mov', 'flo', 'pai', 'cor', 'ent', 'fin', 'com', 'pos'];
const GESTORES = ['u_monica', 'u_nico', 'u_ariane'];

const FERIADOS = [
  { data: '2026-10-12', nome: 'Nossa Senhora Aparecida' },
  { data: '2026-11-02', nome: 'Finados' },
  { data: '2026-11-15', nome: 'Proclamação da República' },
  { data: '2026-11-20', nome: 'Consciência Negra' },
  { data: '2026-12-25', nome: 'Natal' },
  { data: '2027-01-01', nome: 'Confraternização Universal' },
  { data: '2027-02-08', nome: 'Carnaval' },
  { data: '2027-02-09', nome: 'Carnaval' },
  { data: '2027-03-26', nome: 'Sexta-feira Santa' },
  { data: '2027-04-21', nome: 'Tiradentes' },
  { data: '2027-05-01', nome: 'Dia do Trabalho' },
  { data: '2027-05-27', nome: 'Corpus Christi' },
  { data: '2027-09-07', nome: 'Independência' }
];

const LOJA = { nome: 'Green Decor', endereco: 'Av. Nereu Ramos, 890, Centro, Itapema, SC', telefone: '' };
const ENDERECO_LOJA = { id: 'end_loja', rotulo: 'Loja', logradouro: 'Av. Nereu Ramos, 890', complemento: '', bairro: 'Centro', cidade: 'Itapema, SC', referencia: '' };

const escalaPadrao = () => ({ seg_sex: { de: '08:00', ate: '18:00' }, sab: { de: '08:30', ate: '12:30' }, dom: null, folgas: [], excecoes: [] });

/* Esquema v2. O texto das mensagens é o mesmo de dados.MENSAGENS_PADRAO; fica repetido aqui porque dados.js importa
   este arquivo, e o caminho contrário fecharia um ciclo de módulos. */
const MENSAGENS = {
  confirmacao: 'Oi {cliente}, aqui é da Green. Ficou agendado: {tipo}, {data}, às {hora}. Qualquer coisa é só chamar por aqui.',
  lembrete: 'Oi {cliente}, passando para confirmar: amanhã, {data}, às {hora}, a equipe da Green vai até você para {tipo}. Está de pé?',
  reagendamento: 'Oi {cliente}, precisamos remarcar o serviço de {tipo}. Ficou para {data}, às {hora}. Tudo bem assim?',
  cancelamento: 'Oi {cliente}, o serviço de {tipo} de {data} foi cancelado. Qualquer dúvida é só chamar.',
  pos: 'Oi {cliente}, serviço concluído. Qualquer coisa a gente resolve, é só chamar.'
};
const faixasSemana = () => [{ de: '08:00', ate: '12:00' }, { de: '13:30', ate: '18:30' }];
const prefsNotifPadrao = () => ({ agenda: true, status: true, conflito: true, atraso: true, sistema: true });

/* [id, nome, cargo, perfil, setores, campo, ajuste de escala]
   Lista oficial de funcionários passada pelo dono em 25/09/2026. Nome, cargo e perfil são reais; telefone e escala
   continuam fictícios. Quem não se sabe o que faz recebe o cargo "Trabalho a definir" e nasce sem setor. */
const USUARIOS = [
  ['u_monica', 'Monica', 'CEO', 'admin', TODOS_SETORES, false, null],
  ['u_nico', 'Nico', 'CEO', 'admin', TODOS_SETORES, false, null],
  /* Dono do projeto: administra o app. */
  ['u_leonardo', 'Leonardo José Triches Franco', 'Marketing e tecnologia', 'admin', TODOS_SETORES, false, null],
  ['u_ariane', 'Ariane Aparecida Drago', 'Gerente de Vendas', 'gerente', TODOS_SETORES, false, null],
  ['u_rafaela', 'Rafaela Costa Dunker', 'Gerente Financeiro', 'supervisor', ['fin'], false, null],
  ['u_herti', 'Herti Carisa Mohler', 'Vendedor II', 'atendente', ['com', 'mov', 'dec'], true, null],
  ['u_eber', 'Eber Drumm Martins', 'Vendedor', 'atendente', ['com', 'mov', 'dec', 'cor'], true, null],
  /* Éder vai a campo (GRUPO-DEZ-2026 1.3): é ele e o Ryan que a vendedora e a conta de cortinas marcam com @. */
  ['u_eder', 'Eder Antunes de Souza', 'Assistente de Vendas', 'atendente', ['com', 'mov', 'dec'], true, null],
  /* Samuel vai a campo (DIRECAO-3 1.2): "vamos no cliente fazer a troca do motor, eu e o Ryan". Cargo fica como está. */
  ['u_samuel', 'Samuel Pires Brum', 'Auxiliar de Vendas', 'atendente', ['com', 'mov', 'dec'], true, null],
  ['u_arisson', 'Arisson Felipe Oliveira Bahr', 'Auxiliar de Vendas', 'atendente', ['com', 'mov', 'dec'], false, null],
  ['u_leni', 'Lenilza Gonzaga Marinho', 'Auxiliar de Vendas', 'atendente', ['com', 'mov', 'dec'], false, null],
  ['u_luciana', 'Luciana de Souza Santana', 'Florista', 'atendente', ['flo'], false, { seg_sex: { de: '09:00', ate: '19:00' } }],
  ['u_lucimara', 'Lucimara dos Santos', 'Assistente Administrativo', 'financeiro', ['fin', 'pos'], false, null],
  ['u_elizete', 'Elizete Vermohlen', 'Auxiliar Administrativo', 'financeiro', ['fin', 'pos'], false, null],
  ['u_laura', 'Laura Davi Amorim', 'Auxiliar Administrativo', 'financeiro', ['fin', 'pos'], false, { sab: null }],
  ['u_evelin', 'Evelin Colombo Scotton', 'Auxiliar Administrativo', 'financeiro', ['fin', 'pos'], false, null],
  ['u_marilene', 'Marilene Cordeiro', 'Auxiliar Operacional', 'campo', ['ent'], true, null],
  ['u_anavitoria', 'Ana Vitória Ferreira Silva', 'Auxiliar Operacional', 'campo', ['ent'], true, null],
  ['u_ryan', 'Ryan Santos Garone', 'Auxiliar Operacional', 'campo', ['ent'], true, { seg_sex: { de: '07:30', ate: '17:30' } }],
  ['u_daniela', 'Daniela Zabala Dipinto Cafiero', 'Auxiliar Operacional', 'campo', ['ent'], true, { folgas: 'H+4' }],
  ['u_aquirony', 'Aquirony Cordeiro', 'Jardineiro', 'campo', ['pai'], true, { seg_sex: { de: '07:30', ate: '17:30' } }],
  ['u_vilson', 'Vilson Ruan Ramos Cordeiro', 'Auxiliar de Jardinagem', 'campo', ['pai'], true, { seg_sex: { de: '07:30', ate: '17:30' } }],
  /* Sem função conhecida na lista do dono: cargo "Trabalho a definir", perfil campo e sem setor. O que cada um faz nas
     capturas (Cleibiane leva pontuais, João Marcelo diz "Em loja", Maria instala cortina) continua nos registros. */
  ['u_cleibiane', 'Cleibiane', 'Trabalho a definir', 'campo', [], true, null],
  ['u_joaomarcelo', 'João Marcelo Motta Francischini', 'Trabalho a definir', 'campo', [], true, null],
  ['u_joaovitor', 'João Vitor Drago Rosa', 'Trabalho a definir', 'campo', [], true, null],
  ['u_maria', 'Maria Eduarda Trevizan', 'Trabalho a definir', 'campo', [], true, null],
  /* Não constam da lista oficial de 25/09/2026: ficam cadastrados e inativos (não fazem login, não aparecem em lista
     nem no quadro) até o dono confirmar se saíram. Nenhum registro de hoje ou futuro é deles. */
  ['u_lidiane', 'Lidiane', 'Vendedora', 'atendente', ['com', 'mov', 'dec'], true, null],
  ['u_robson', 'Robson', 'Auxiliar de Vendas', 'atendente', ['com', 'mov', 'dec'], false, null],
  /* Dezembro de 2026 (GRUPO-DEZ-2026 4.6): aparecem no grupo sem cadastro. Entram no fim da lista, para o telefone
     fictício de quem já existia não mudar. */
  ['u_fran', 'Fran', 'Trabalho a definir', 'campo', [], true, null],
  ['u_luan', 'Luan', 'Trabalho a definir', 'campo', [], true, null]
];
/** Quem entrou na rodada de dezembro de 2026: a migração 5 para 6 acrescenta só estes. */
const PESSOAS_DEZEMBRO = ['u_fran', 'u_luan'];
/** Apelidos que a rodada de dezembro de 2026 acrescentou a quem já existia (a migração 5 para 6 só soma, nunca troca). */
const APELIDOS_DEZEMBRO = { u_marilene: ['Nena'], u_cleibiane: ['Clebi'], u_maria: ['Mari'] };
/** Quem está cadastrado mas fora da lista oficial: nasce com ativo: false. */
const INATIVOS = ['u_lidiane', 'u_robson'];
/** Quem saiu do seed na rodada 6: a migração 4 para 5 desativa em vez de apagar (nenhum registro fica órfão). */
const REMOVIDOS = ['u_caroline'];
const STATUS_USUARIO = { u_eder: 'ocupado', u_lucimara: 'ocupado', u_leni: 'ausente' };

/* Apelidos (DIRECAO-3 6.1): como o grupo chama quem já está no cadastro. Ninguém é criado em duplicata por causa disso.
   "Rafa" fica de propósito em duas contas (Rafaela e Green Natal): o leitor trata como ambíguo e pergunta. */
const APELIDOS = {
  u_arisson: ['Felipe', 'Consultor Felipe'],
  u_leni: ['Leni', 'Lenilza', 'Lenilza Gonzaga'],
  u_daniela: ['Dani'],
  u_rafaela: ['Rafa'],
  u_eber: ['Éber'],
  u_marilene: ['Marilene Cordeiro', 'Nena'],
  u_cleibiane: ['Cleibe', 'Clebi', 'Clebiane'],
  u_joaomarcelo: ['Marcelo', 'João Marcelo'],
  u_maria: ['Maria', 'Mari']
};

/* Contas compartilhadas (DIRECAO-3 6.2): contas de setor que postam no grupo por mais de uma pessoa. Não são pessoa,
   não têm turno, não fazem login (sem senha no seed e barradas em dados.sessao) e não aparecem no quadro: aparecem as
   pessoas que assinam dentro delas. [id, nome, setores, apelidos] */
const CONTAS_COMPARTILHADAS = [
  ['u_green_cortinas', 'Green Cortinas', ['cor'], []],
  ['u_green_natal', 'Green Natal', ['com', 'dec'], ['Rafa']]
];

/* Os lugares fixos da operação (DIRECAO-3 2.1 e 2.4). O galpão nasce sem endereço de propósito: endereço não se inventa. */
const LOCAIS = [
  { id: 'loja', nome: 'Loja', endereco: LOJA.endereco },
  { id: 'galpao', nome: 'Galpão', endereco: '' }
];

/* [id, nome, telefone, rotulo, logradouro, complemento, bairro, cidade, obs] */
const CLIENTES = [
  ['c1', 'Fernanda Ribeiro', '(47) 99872-3341', 'Apartamento', 'Av. Nereu Ramos, 1250', 'Ed. Solar das Gaivotas, ap 1203', 'Meia Praia', 'Itapema, SC', 'Prefere contato à tarde. Apartamento novo, recém entregue pela construtora.'],
  ['c2', 'Roberto Siqueira', '(47) 99654-8820', 'Casa', 'Rua das Gaivotas, 87', '', 'Praia dos Amores', 'Balneário Camboriú, SC', 'Interessado em sofá sob medida para sala ampla.'],
  ['c3', 'Camila Andrade', '(47) 99190-4472', 'Apartamento', 'Rua 242, 180', 'Ed. Mirante do Atlântico, ap 704', 'Meia Praia', 'Itapema, SC', 'Quer cortinas motorizadas na sala e blackout nos quartos.'],
  ['c4', 'Dona Marlene Kuhn', '(47) 99733-1265', 'Casa', 'Rua Lauro Müller, 340', '', 'Centro', 'Porto Belo, SC', 'Compra flores toda semana. Gosta de lírios e astromélias.'],
  ['c5', 'Eduardo Prado', '(47) 99245-7718', 'Escritório', 'Rua 700, 55, sala 902', 'Business Tower', 'Centro', 'Balneário Camboriú, SC', 'Reforma completa do escritório de advocacia. Decisor direto.'],
  ['c6', 'Tatiane Moraes', '(47) 99518-6093', 'Apartamento', 'Av. Atlântica, 3900', 'Ed. Costa Esmeralda, ap 1801', 'Barra Sul', 'Balneário Camboriú, SC', ''],
  ['c7', 'Gilberto Nascimento', '(47) 99801-2246', 'Casa', 'Rua Bem-te-vi, 122', '', 'Morrinhos', 'Bombinhas, SC', 'Parcelamento em andamento, 6 de 10 parcelas pagas.'],
  ['c8', 'Vanessa Streit', '(47) 99377-5584', 'Cobertura', 'Rua 244, 95', 'Ed. Ilha do Arvoredo, cobertura 02', 'Meia Praia', 'Itapema, SC', 'Cobertura duplex. Projeto de decoração em fase inicial.'],
  ['c9', 'Paulo Henrique Dias', '(47) 99460-9917', 'Apartamento', 'Rua 280, 310', 'Res. Jardim das Bromélias, ap 502', 'Andorinha', 'Itapema, SC', 'Guarda-roupa entregue em maio, porta desalinhada.'],
  ['c10', 'Simone Carvalho', '(47) 99622-8135', 'Casa', 'Rua Pardal, 60', '', 'Ilhota', 'Itapema, SC', 'Organizando casamento da filha em setembro.'],
  ['c11', 'Ateliê Vera Arquitetura', '(47) 99841-2210', 'Escritório', 'Rua 246, 120, sala 31', '', 'Meia Praia', 'Itapema, SC', 'Escritório de arquitetura parceiro: solicita propostas de paisagismo e decoração para os clientes dela.']
];

/* [id, nome, icone, setorPadrao, duracao, precisaVeiculo, pedeAssinatura, ordem, checklist] */
const TIPOS = [
  ['t_entrega', 'Entrega', 'caixa', 'ent', 90, 'sim', true, 1, ['Conferir peça na saída do depósito', 'Proteger cantos e estofado para transporte', 'Confirmar acesso e elevador com o condomínio', 'Posicionar peça no ambiente indicado', 'Conferir a peça com o cliente', 'Colher assinatura de recebimento']],
  ['t_inst_moveis', 'Instalação de móveis', 'sofa', 'ent', 180, 'sim', true, 2, ['Conferir lista de volumes no carregamento', 'Montar conforme projeto ou planta', 'Nivelar e fixar as peças', 'Limpar o ambiente ao finalizar', 'Conferir com o cliente']],
  ['t_montagem', 'Montagem', 'chave', 'ent', 120, 'opcional', true, 3, ['Conferir volumes e ferragens na saída', 'Proteger o piso do ambiente', 'Montar conforme manual ou projeto', 'Nivelar e fixar à parede quando necessário', 'Recolher embalagens e limpar', 'Conferir portas e gavetas com o cliente']],
  ['t_retirada', 'Retirada', 'caixaseta', 'ent', 60, 'sim', true, 4, ['Confirmar a peça a retirar com o cliente', 'Proteger a peça para o transporte', 'Registrar o estado da peça na retirada', 'Conferir o recebimento no depósito']],
  ['t_inst_cortinas', 'Instalação de cortinas', 'cortina', 'cor', 180, 'sim', true, 5, ['Conferir trilhos, tecidos e comandos na saída', 'Verificar tipo de fixação do teto ou parede', 'Testar motor e comandos antes de finalizar', 'Demonstrar funcionamento para o cliente']],
  ['t_medicao', 'Medição', 'regua', 'cor', 60, 'opcional', false, 6, ['Confirmar o horário com o cliente', 'Levar trena, nível e medidor a laser', 'Medir vãos, altura e pé-direito', 'Verificar pontos de fixação e tomadas', 'Anotar tecido e modelo escolhidos', 'Registrar medidas na ficha do cliente']],
  ['t_visita', 'Visita técnica', 'prancheta', 'dec', 90, 'opcional', false, 7, ['Confirmar visita com o cliente 1 dia antes', 'Levar trena e medidor a laser', 'Fotografar todos os ambientes', 'Anotar restrições de acesso do condomínio', 'Registrar observações do cliente']],
  ['t_levantamento', 'Levantamento de decoração', 'planta', 'dec', 150, 'opcional', false, 8, ['Medição completa de todos os ambientes', 'Fotos de todas as paredes e vistas', 'Levantar pontos elétricos e de iluminação', 'Registrar peças existentes do cliente', 'Definir prioridades com o cliente']],
  ['t_assistencia', 'Assistência técnica', 'ferramenta', 'pos', 90, 'opcional', false, 9, ['Confirmar o defeito relatado com o cliente', 'Levar ferramentas e peças de reposição', 'Registrar o estado da peça antes do reparo', 'Executar o ajuste ou a troca', 'Testar o funcionamento com o cliente', 'Registrar se precisa de nova visita']],
  ['t_entrega_flores', 'Entrega de flores', 'flor', 'flo', 45, 'sim', false, 10, ['Conferir arranjo e cartão na saída', 'Proteger o arranjo para o transporte', 'Confirmar destinatário e horário', 'Entregar em mãos e confirmar o recebimento']],
  ['t_plantio', 'Plantio e paisagismo', 'broto', 'pai', 240, 'sim', false, 11, ['Conferir plantas e insumos na saída', 'Preparar solo e adubação', 'Plantio conforme o projeto', 'Acabamento com brita ou casca de pinus', 'Orientar o cliente sobre regas']],
  ['t_manutencao_jardim', 'Manutenção de jardim', 'tesoura', 'pai', 120, 'sim', false, 12, ['Conferir ferramentas e insumos na saída', 'Poda e limpeza conforme o combinado', 'Adubação e controle de pragas', 'Recolher resíduos', 'Registrar orientações para o cliente']],
  /* "Loja" (DIRECAO-2 2.6): estar na loja é compromisso de agenda, sem cliente, sem carro, sem checklist e sem setor.
     Duração igual ao período (4 h). Ordem 13 desde a v4 (DIRECAO-3 2.2, dúvida 5): a faixa "Onde estou" resolve o caso
     comum em um toque e o chip passa a ser o caso raro, então ele sai do primeiro lugar e vem depois de tudo. */
  ['t_loja', 'Loja', 'loja', null, 240, 'nao', false, 13, []]
];

/** Campos que todo tipo ganha no esquema atual, além dos que a tabela TIPOS traz. */
const camposTipo = (duracaoPadraoMin) => ({
  ativo: true, folgaAntesMin: null, folgaDepoisMin: null, antecedenciaMinMin: null, janelaDias: null, limiteDia: null, incrementoMin: null,
  duracoes: [duracaoPadraoMin], cor: null
});

function docTipo([id, nome, icone, setorPadrao, duracaoPadraoMin, precisaVeiculo, pedeAssinatura, ordem, checklist], criadoEm) {
  return Object.assign({ id, nome, icone, setorPadrao, duracaoPadraoMin, precisaVeiculo, pedeAssinatura, checklist: checklist.slice(), ordem },
    camposTipo(duracaoPadraoMin), { criadoEm, alteradoEm: criadoEm, versao: 1 });
}

/**
 * O tipo "Loja" completo, com os carimbos. Usado pelo seed e pela migração 2 para 3 (dados.MIGRACOES), que o acrescenta
 * a quem já tinha dados da rodada anterior. @param {number} criadoEm @returns {object}
 */
export function tipoLoja(criadoEm) {
  return docTipo(TIPOS.find((t) => t[0] === 't_loja'), criadoEm);
}

/* Dezembro de 2026: quem entrega com o Bongô é a dupla Éder e Ryan (GRUPO-DEZ-2026 1.3). As outras equipes do cadastro
   não têm carro padrão, porque o grupo escolhe o carro serviço a serviço. */
const EQUIPES = [
  { id: 'e1', nome: 'Equipe Entrega 01', apelido: 'Entrega 01', membros: ['u_eder', 'u_ryan'], setores: ['ent', 'mov'], veiculoPadraoId: 've1', liderId: 'u_eder' },
  { id: 'e2', nome: 'Equipe Montagem', apelido: 'Montagem', membros: ['u_marilene', 'u_anavitoria'], setores: ['ent', 'mov'], veiculoPadraoId: null, liderId: 'u_marilene' },
  { id: 'e3', nome: 'Equipe Jardim', apelido: 'Jardim', membros: ['u_aquirony', 'u_vilson'], setores: ['pai', 'flo'], veiculoPadraoId: null, liderId: 'u_aquirony' },
  { id: 'e4', nome: 'Equipe Decoração', apelido: 'Decoração', membros: ['u_eber', 'u_herti'], setores: ['dec'], veiculoPadraoId: null, liderId: 'u_eber' }
];

/* A frota real do grupo AGENDA GREEN em dezembro de 2026 (GRUPO-DEZ-2026 1.4), com as placas que o dono informou em
   16/12/2026: bongô, ônix, strada, master e os três furgões chamados por número, 01 e 02 (Citroën Jumpy) e 06
   (Peugeot Expert). Os ids ve1 a ve4 são os mesmos da frota fictícia anterior (para nenhum registro ficar sem carro em
   quem migra), a 06 é o ve5, a Master o ve6 e a 01 o ve7. Placa como o dono escreveu, sem hífen. Tipo e capacidade
   são suposição. `apelidos` são as formas que o grupo escreve e o leitor casa; "jumpy" sozinho não entra, porque são
   duas. */
const VEICULOS = [
  { id: 've1', nome: 'Bongô', apelido: 'Bongô', inicial: 'B', placa: 'TPM0I31', tipo: 'Caminhão leve', capacidade: 'Móveis, trilhos, cortinas e entregas grandes', equipePadraoId: 'e1', indiceCor: 1, apelidos: ['bongo', 'bongô', 'o bongô'] },
  { id: 've2', nome: 'Jumpy 02', apelido: '02', inicial: '2', placa: 'RLJ3E71', tipo: 'Furgão', capacidade: '', equipePadraoId: null, indiceCor: 2, apelidos: ['02', 'a 02', 'carro 02', 'carro 2', 'jumpy 02'] },
  { id: 've3', nome: 'Ônix', apelido: 'Ônix', inicial: 'O', placa: 'RX05G75', tipo: 'Carro de passeio', capacidade: 'Pessoas, amostras e peças pequenas', equipePadraoId: null, indiceCor: 3, apelidos: ['onix', 'ônix', 'o ônix'] },
  { id: 've4', nome: 'Strada', apelido: 'Strada', inicial: 'S', placa: 'SXW6C86', tipo: 'Picape', capacidade: 'Arranjos, caixas, ferramentas e material de decoração', equipePadraoId: null, indiceCor: 4, apelidos: ['strada', 'a strada'] },
  { id: 've5', nome: 'Expert 06', apelido: '06', inicial: '6', placa: 'RYG2D43', tipo: 'Furgão', capacidade: '', equipePadraoId: null, indiceCor: 5, apelidos: ['06', 'a 06', 'carro 06', 'carro 6', 'expert', 'a expert', 'expert 06'] },
  { id: 've6', nome: 'Master', apelido: 'Master', inicial: 'M', placa: 'RYJ9182', tipo: 'Van', capacidade: '', equipePadraoId: null, indiceCor: 6, apelidos: ['master', 'a master'] },
  { id: 've7', nome: 'Jumpy 01', apelido: '01', inicial: '1', placa: 'BEB4161', tipo: 'Furgão', capacidade: '', equipePadraoId: null, indiceCor: 7, apelidos: ['01', 'a 01', 'carro 01', 'carro 1', 'jumpy 01'] }
];

/* Nome e tipo que a 02 e a 06 tinham antes das placas (frota de dezembro sem placa). A migração 6 para 7
   (dados.MIGRACOES) só troca o nome e o tipo do carro que ainda tem exatamente estes. */
const FROTA_SEM_PLACA = {
  ve2: { nome: 'Carro 02', tipo: 'Carro' },
  ve5: { nome: 'Carro 06', tipo: 'Carro' }
};

/* Os três carros fictícios dos seeds anteriores, pelo id: a migração 5 para 6 (dados.MIGRACOES) só renomeia o carro
   que ainda tem exatamente este nome e este apelido, e só apaga a placa quando ela é esta, a fictícia. */
const FROTA_ANTIGA = {
  ve1: { nome: 'Fiorino Branca', apelido: 'Fiorino', placa: 'RXK-4D21' },
  ve2: { nome: 'Caminhão Baú', apelido: 'Baú', placa: 'QJT-8B67' },
  ve3: { nome: 'Saveiro Verde', apelido: 'Saveiro', placa: 'RLP-2C09' }
};

const camposVeiculo = () => ({ ativo: true, obs: '', horario: null, limiteDia: null });
const docVeiculo = (v, criadoEm) => Object.assign({}, v, { apelidos: v.apelidos.slice() }, camposVeiculo(), { criadoEm, alteradoEm: criadoEm, versao: 1 });

/**
 * A Strada completa, com os carimbos. Usada pelo seed e pela migração 2 para 3 (dados.MIGRACOES).
 * @param {number} criadoEm @returns {object}
 */
export function veiculoStrada(criadoEm) {
  return docVeiculo(VEICULOS.find((v) => v.id === 've4'), criadoEm);
}

/** Campos que todo agendamento ganhou no esquema 3 (DIRECAO-2 2.2). O mesmo objeto de dados.AGENDAMENTO_V3_PADRAO, repetido aqui pelo ciclo de módulos. */
const CAMPOS_V3 = { periodo: 'hora', horaAproximada: false, tipoLivre: '', clienteNome: '', localTexto: '', veiculoTexto: '', autorTexto: '', mensagemOriginal: '' };

/**
 * Horas de um período nas faixas do seed (a mesma regra de regras.horasDoPeriodo, que este arquivo não pode importar
 * sem fechar um ciclo): manhã é a primeira faixa, tarde é a última (ou a metade final de uma faixa única), dia todo
 * vai da abertura ao fechamento. Domingo usa as faixas de dia de semana, a última faixa conhecida.
 */
function horasPeriodoSeed(iso, periodo) {
  const dow = util.diaSemana(iso);
  const faixas = dow === 6 ? [{ de: '08:30', ate: '12:30' }] : faixasSemana();
  const primeira = faixas[0];
  const ultima = faixas[faixas.length - 1];
  if (periodo === 'manha') return { horaInicio: primeira.de, horaFim: primeira.ate };
  if (periodo === 'tarde') {
    if (faixas.length > 1) return { horaInicio: ultima.de, horaFim: ultima.ate };
    const meio = util.arredondarMin((util.horaParaMin(ultima.de) + util.horaParaMin(ultima.ate)) / 2, 30, 'perto');
    return { horaInicio: util.minParaHora(meio), horaFim: ultima.ate };
  }
  return { horaInicio: primeira.de, horaFim: ultima.ate };
}

/* ---------------- Apoio ---------------- */

const ehFeriado = (iso) => FERIADOS.some((f) => f.data === iso);
const diaFechadoSeed = (iso) => util.diaSemana(iso) === 0 || ehFeriado(iso);

/** Desloca datas em dia fechado: futuras para o próximo dia aberto, passadas para o anterior. */
function dataAberta(iso, hoje) {
  if (!diaFechadoSeed(iso)) return iso;
  const passo = iso < hoje ? -1 : 1;
  let d = iso;
  while (diaFechadoSeed(d)) d = util.addDias(d, passo);
  return d;
}

const DIA_MS = 86400000;

/**
 * Os documentos de usuário do seed: as pessoas da lista oficial (inativas as de INATIVOS) e as contas compartilhadas.
 * Compartilhada entre gerarSeed e equipeOficial (migração 4 para 5). Folga e exceção de escala relativas a `hoje`.
 * @param {string} hoje ISO @param {number} criadoEm @returns {object[]}
 */
export function usuariosDoSeed(hoje, criadoEm) {
  const H = (n) => util.addDias(hoje, n);
  const base = { criadoEm, alteradoEm: criadoEm, versao: 1 };
  return USUARIOS.map(([id, nome, cargo, perfil, setores, campo, ajuste], i) => {
    const escala = escalaPadrao();
    if (ajuste) {
      if (ajuste.seg_sex) escala.seg_sex = ajuste.seg_sex;
      if ('sab' in ajuste) escala.sab = ajuste.sab;
      if (ajuste.folgas === 'H+4') {
        escala.folgas = [H(4)];
        escala.excecoes = [{ id: 'x_' + id + '_' + H(4), data: H(4), fechado: true, faixas: [], nome: 'Folga' }];
      }
    }
    return Object.assign({
      id, nome, cargo, email: id.slice(2) + '@greendecor.com.br', perfil, setores: setores.slice(),
      campo: perfil === 'campo' ? true : !!campo, ativo: !INATIVOS.includes(id),
      telefone: '(47) 99911-01' + String(i + 1).padStart(2, '0'),
      status: STATUS_USUARIO[id] || 'disponivel', escala, prefsNotif: prefsNotifPadrao(),
      apelidos: (APELIDOS[id] || []).slice(), contaCompartilhada: false
    }, base);
  }).concat(CONTAS_COMPARTILHADAS.map(([id, nome, setores, apelidos], i) => Object.assign({
    /* Sem senha: conta compartilhada não faz login. Perfil atendente só para as permissões terem dono;
       campo falso e contaCompartilhada verdadeiro a tiram de toda lista de pessoas. */
    id, nome, cargo: 'Conta compartilhada', email: id.slice(2).replace(/_/g, '') + '@greendecor.com.br', perfil: 'atendente',
    setores: setores.slice(), campo: false, ativo: true,
    telefone: '(47) 99911-01' + String(USUARIOS.length + i + 1).padStart(2, '0'),
    status: 'disponivel', escala: escalaPadrao(), prefsNotif: { agenda: false, status: false, conflito: false, atraso: false, sistema: false },
    apelidos: apelidos.slice(), contaCompartilhada: true
  }, base)));
}

/**
 * A equipe oficial para a migração 4 para 5 (dados.MIGRACOES): os documentos de pessoa do seed (sem as contas
 * compartilhadas) e os ids que saíram. Quem migra copia nome, cargo, perfil, setores, campo, apelidos e ativo de quem
 * já existe, acrescenta quem falta e desativa quem saiu; escala, telefone, status e senha de quem já existia ficam.
 * @param {string} hoje ISO @param {number} criadoEm @returns {{pessoas:object[], removidos:string[]}}
 */
export function equipeOficial(hoje, criadoEm) {
  return { pessoas: usuariosDoSeed(hoje, criadoEm).filter((u) => !u.contaCompartilhada), removidos: REMOVIDOS.slice() };
}

/**
 * O que a rodada de dezembro de 2026 trouxe para o cadastro, para a migração 5 para 6 (dados.MIGRACOES) aplicar em
 * quem já tinha dados: a frota real (os cinco documentos de veículo, com `apelidos`), o retrato dos três carros
 * fictícios que ela substitui no mesmo id, as duas pessoas novas (Fran e Luan) e os apelidos a somar.
 * @param {string} hoje ISO @param {number} criadoEm
 * @returns {{veiculos:object[], frotaAntiga:Object<string,{nome:string, apelido:string, placa:string}>, pessoas:object[], apelidos:Object<string,string[]>}}
 */
export function rodadaDezembro(hoje, criadoEm) {
  const frotaAntiga = {};
  for (const id of Object.keys(FROTA_ANTIGA)) frotaAntiga[id] = Object.assign({}, FROTA_ANTIGA[id]);
  const apelidos = {};
  for (const id of Object.keys(APELIDOS_DEZEMBRO)) apelidos[id] = APELIDOS_DEZEMBRO[id].slice();
  return {
    veiculos: VEICULOS.map((v) => docVeiculo(v, criadoEm)),
    frotaAntiga,
    pessoas: usuariosDoSeed(hoje, criadoEm).filter((u) => PESSOAS_DEZEMBRO.includes(u.id)),
    apelidos
  };
}

/**
 * A frota com placas (16/12/2026), para a migração 6 para 7 (dados.MIGRACOES) aplicar em quem já tinha dados: os sete
 * documentos de veículo e o nome e tipo que a 02 e a 06 tinham antes.
 * @param {number} criadoEm @returns {{veiculos:object[], semPlaca:Object<string,{nome:string, tipo:string}>}}
 */
export function frotaComPlacas(criadoEm) {
  const semPlaca = {};
  for (const id of Object.keys(FROTA_SEM_PLACA)) semPlaca[id] = Object.assign({}, FROTA_SEM_PLACA[id]);
  return { veiculos: VEICULOS.map((v) => docVeiculo(v, criadoEm)), semPlaca };
}

/**
 * Gera todas as coleções do seed.
 * @param {string} hoje ISO da data de geração
 * @param {number} agoraMin minutos desde a meia-noite na geração (define o serviço a1 em andamento)
 * @returns {{usuarios:object[], senhas:Object<string,string>, clientes:object[], tipos:object[], equipes:object[], veiculos:object[], indisponibilidades:object[], agendamentos:object[], assinaturas:object[], config:object, notificacoes:object[], auditoria:object[], filaSync:object[], meta:object, presencas:object[]}}
 *   `senhas` é um mapa userId para senha em texto, consumido só por repo.iniciar; nunca gravado. Conta compartilhada não tem senha.
 */
export function gerarSeed(hoje, agoraMin) {
  const agoraMs = util.msDe(hoje, util.minParaHora(agoraMin));
  const min = (n) => agoraMs - n * 60000;
  const H = (n) => util.addDias(hoje, n);
  const base = (criadoEm) => ({ criadoEm, alteradoEm: criadoEm, versao: 1 });
  const rnd = util.criarAleatorio(20260908);

  /* ---- Usuários ---- */
  const senhas = {};
  const usuarios = usuariosDoSeed(hoje, min(60 * 24 * 90));
  for (const u of usuarios) if (!u.contaCompartilhada && u.ativo) senhas[u.id] = SENHA_DEMO;

  /* ---- Clientes ---- */
  const clientes = CLIENTES.map(([id, nome, telefone, rotulo, logradouro, complemento, bairro, cidade, obs], i) => Object.assign({
    id, nome, telefone,
    enderecos: [{ id: 'end_' + id + '_1', rotulo, logradouro, complemento, bairro, cidade, referencia: '' }],
    obs, ativo: true
  }, base(min(60 * 24 * (10 + i * 7)))));
  const clientePorId = (id) => clientes.find((c) => c.id === id);

  /* ---- Tipos ---- */
  const tipos = TIPOS.map((linha) => docTipo(linha, min(60 * 24 * 120)));
  const tipoPorId = (id) => (id ? tipos.find((t) => t.id === id) : null) || null;

  /* ---- Equipes, veículos, indisponibilidades ---- */
  const equipes = EQUIPES.map((e) => Object.assign({}, e, { ativa: true, obs: '', limiteDia: null }, base(min(60 * 24 * 120))));
  const veiculos = VEICULOS.map((v) => docVeiculo(v, min(60 * 24 * 120)));
  const indisponibilidades = [
    Object.assign({ id: 'i1', veiculoId: 've2', de: H(4) + 'T00:00', ate: H(4) + 'T23:59', motivo: 'revisao', detalhe: 'Revisão programada, oficina em Itapema', criadoPor: 'u_ariane' }, base(min(60 * 24 * 3))),
    Object.assign({ id: 'i2', veiculoId: 've3', de: H(8) + 'T00:00', ate: H(8) + 'T23:59', motivo: 'oficina', detalhe: 'Troca de embreagem', criadoPor: 'u_monica' }, base(min(60 * 24 * 1)))
  ];

  /* ---- Agendamentos (rodada 7: uma semana do grupo AGENDA GREEN em dezembro de 2026, GRUPO-DEZ-2026 seções 3 e 5) ----
     Um despacho de loja (cliente e tipo cadastrados) e um registro do grupo (texto livre) são o mesmo documento
     (DIRECAO-2 2.1). Cada spec diz o `quando` (uma das sete formas) e, quando é hora marcada ou "depois das", a `hora`;
     as horas saem das faixas do dia, como em regras.horasDoQuando, que este arquivo não pode importar sem fechar um
     ciclo de módulos. Todo cliente, prédio e endereço abaixo é inventado. */
  const MS_MIN = 60000;
  const DURACAO_PADRAO_MIN = 90;
  const PERIODO_DO_QUANDO = { agora: 'hora', primeiro_horario: 'manha', manha: 'manha', tarde: 'tarde', dia_todo: 'dia', hora: 'hora', depois_das: 'hora' };
  const QUANDO_APROXIMADO = { agora: false, primeiro_horario: true, manha: true, tarde: true, dia_todo: true, hora: false, depois_das: true };
  const ROTULO_MOTIVO = {
    cliente_ausente: 'Cliente ausente', endereco_errado: 'Endereço errado', produto_defeito: 'Produto com defeito ou não coube',
    sem_acesso: 'Sem acesso', cliente_desistiu: 'Cliente desistiu', venda_cancelada: 'Venda cancelada',
    cliente_pediu: 'Cliente pediu', produto_nao_chegou: 'Produto não chegou', chuva: 'Chuva'
  };

  const duracaoDoSpec = (spec) => spec.dur || (tipoPorId(spec.tipoId) || {}).duracaoPadraoMin || DURACAO_PADRAO_MIN;
  const horasDoQuandoSeed = (iso, spec) => {
    const quando = spec.quando || 'hora';
    const fimDe = (ini) => util.minParaHora(Math.min(util.horaParaMin(ini) + duracaoDoSpec(spec), 23 * 60 + 59));
    if (quando === 'manha' || quando === 'tarde' || quando === 'dia_todo') return horasPeriodoSeed(iso, PERIODO_DO_QUANDO[quando]);
    if (quando === 'primeiro_horario') { const ini = horasPeriodoSeed(iso, 'manha').horaInicio; return { horaInicio: ini, horaFim: fimDe(ini) }; }
    return { horaInicio: spec.hora, horaFim: spec.horaFim || fimDe(spec.hora) };
  };

  const checklistDe = (agId, tipoId) => ((tipoPorId(tipoId) || {}).checklist || []).map((texto, i) => ({
    id: 'k_' + agId + '_' + (i + 1), texto, feito: false, por: null, quando: null, obs: ''
  }));
  const marcarFeitos = (checklist, ate, por, quandoDe) => checklist.forEach((item, i) => {
    if (i < ate) { item.feito = true; item.por = por; item.quando = quandoDe(i); }
  });
  const naoDepoisDeAgora = (ts) => Math.min(ts, agoraMs - MS_MIN);
  const criadoEmPadrao = (data) => {
    const ref = data < hoje ? data : hoje;
    const dias = 1 + Math.floor(rnd() * 5);
    return util.msDe(ref, '09:00') - dias * DIA_MS + Math.floor(rnd() * 480) * 60000;
  };

  const ag = (spec) => {
    const cliente = spec.clienteId ? clientePorId(spec.clienteId) : null;
    const endereco = spec.endereco !== undefined ? spec.endereco : (cliente ? Object.assign({}, cliente.enderecos[0]) : null);
    const criadoEm = spec.criadoEm != null ? spec.criadoEm : criadoEmPadrao(spec.data);
    const quando = spec.quando || 'hora';
    const horas = horasDoQuandoSeed(spec.data, spec);
    /* Ciente (4.4): quem foi marcado e já tocou em "Ciente", alguns minutos depois de o serviço ser postado. */
    const cientes = (spec.cientes || []).map((usuarioId, i) => ({ usuarioId, quando: Math.max(criadoEm, naoDepoisDeAgora(criadoEm + (7 + i * 16) * MS_MIN)) }));
    const doc = Object.assign({
      id: spec.id, tipoId: spec.tipoId || null, setorId: spec.setorId || null, data: spec.data,
      horaInicio: horas.horaInicio, horaFim: horas.horaFim, clienteId: spec.clienteId || null,
      endereco, enderecoAConfirmar: false,
      /* Carona (1.5) usa o carro sem reservar: o carro vai em `carona`, nunca em `veiculoId`. */
      responsaveis: spec.responsaveis.slice(), equipeId: spec.equipeId || null, veiculoId: spec.carona ? null : (spec.veiculoId || null),
      semCarroConfirmado: false, obs: spec.obs || '', status: spec.status,
      justificativaConflito: null, liberacao: spec.liberacao || null,
      motivoCancelamento: spec.motivoCancelamento || null, motivoNaoRealizado: spec.motivoNaoRealizado || null,
      reagendamentos: spec.reagendamentos || [], atrasoAvisado: null,
      checklist: checklistDe(spec.id, spec.tipoId),
      obsConclusao: spec.obsConclusao || null, pendenciasConclusao: null,
      clienteAprovou: spec.clienteAprovou != null ? spec.clienteAprovou : null,
      assinaturaId: null, concluidoEm: spec.concluidoEm || null, ordemRota: spec.ordemRota || null,
      origemId: null, sucessorId: null, criadoPor: spec.criadoPor, coladoPor: spec.coladoPor || null,
      notaInterna: '', mensagensEnviadas: [], origem: spec.origem || 'app'
    }, CAMPOS_V3, {
      periodo: PERIODO_DO_QUANDO[quando], horaAproximada: QUANDO_APROXIMADO[quando],
      tipoLivre: spec.tipoLivre || '', clienteNome: spec.clienteNome || '', localTexto: spec.localTexto || '',
      veiculoTexto: spec.veiculoTexto || '', autorTexto: spec.autorTexto || '',
      /* v4 (DIRECAO-3 4.2): quem vai e não está no cadastro. */
      responsavelTexto: spec.responsavelTexto || '',
      /* v6 (GRUPO-DEZ-2026, seção 5). */
      quando, paradas: (spec.paradas || []).map((p) => ({ clienteNome: p.clienteNome || '', localTexto: p.localTexto || '' })),
      carona: spec.carona ? { veiculoId: spec.carona } : null, cientes, depoisDeId: spec.depoisDeId || null
    }, base(criadoEm));
    if (spec.alteradoEm) doc.alteradoEm = spec.alteradoEm;
    if (spec.aoMontar) spec.aoMontar(doc);
    return doc;
  };

  /* O texto que teria sido colado do grupo, na variante mais completa (GRUPO-DEZ-2026, seção 2), para os registros de origem whatsapp. */
  const nomeCurtoDe = (id) => util.nomeCurto((usuarios.find((u) => u.id === id) || { nome: id }).nome);
  const mensagemDoGrupo = (doc) => mensagemDoServico(doc, {
    nomeServico: (tipoPorId(doc.tipoId) || {}).nome || doc.tipoLivre,
    nomeCliente: doc.clienteNome,
    local: doc.localTexto,
    equipe: doc.responsaveis.map(nomeCurtoDe),
    veiculos
  });

  const dH = dataAberta(H(0), hoje);
  const dHm1 = dataAberta(H(-1), hoje);
  /* Quando hoje é dia fechado (domingo, feriado), o "dia cheio" cai no próximo dia aberto e nada começou ainda. */
  const hojeAberto = dH === hoje;

  /* Os serviços são postados na véspera, no fim da tarde ou à noite (17:09, 18:03, 18:29, 20:09, 21:50), ou na própria
     manhã (GRUPO-DEZ-2026 1.6). */
  const naVespera = (hora) => naoDepoisDeAgora(util.msDe(util.addDias(dH, -1), hora));
  const hojeAs = (hora) => naoDepoisDeAgora(util.msDe(hoje, hora));

  /* Status de um registro de hoje pela hora da geração: ainda não chegou, segue a realizar (confirmado); cobre agora,
     está em andamento; terminou, está concluído, ou continua em andamento quando `final` é 'aberto' (ninguém fechou o
     status, que é o que o grupo faz, 1.7) e é isso que alimenta a faixa "Fechar o dia". `final` 'nao_realizado' vale a
     partir de 25 min depois do início. */
  const estadoHoje = (horaInicio, horaFim, final) => {
    if (!hojeAberto) return 'confirmado';
    const ini = util.horaParaMin(horaInicio);
    const fim = util.horaParaMin(horaFim);
    if (final === 'nao_realizado') return agoraMin >= ini + 25 ? 'nao_realizado' : 'confirmado';
    if (agoraMin >= fim) return final === 'aberto' ? 'em_andamento' : 'concluido';
    if (agoraMin >= ini) return 'em_andamento';
    return 'confirmado';
  };

  /** Registro de hoje: status, carimbos, checklist e motivo saem de estadoHoje. `comecaAs` é a hora em que o serviço começa de fato quando ele vem na sequência de outro. */
  const agHoje = (spec) => {
    const horas = horasDoQuandoSeed(dH, spec);
    const inicio = spec.comecaAs || horas.horaInicio;
    const status = estadoHoje(inicio, horas.horaFim, spec.final);
    const iniMs = util.msDe(dH, inicio);
    const fimMs = util.msDe(dH, horas.horaFim);
    const lider = spec.responsaveis[0] || spec.criadoPor;
    const extras = { data: dH, status };
    if (status === 'concluido') {
      extras.concluidoEm = fimMs - 5 * MS_MIN;
      extras.alteradoEm = extras.concluidoEm;
      extras.clienteAprovou = spec.clienteId ? true : null;
      extras.obsConclusao = spec.obsConclusao || null;
    } else if (status === 'em_andamento') {
      extras.alteradoEm = naoDepoisDeAgora(iniMs + 4 * MS_MIN);
    } else if (status === 'nao_realizado') {
      const quando = iniMs + 25 * MS_MIN;
      extras.alteradoEm = quando;
      extras.motivoNaoRealizado = Object.assign({}, spec.motivo, { por: lider, quando });
    }
    return ag(Object.assign({}, spec, extras, {
      aoMontar: (doc) => {
        if (status === 'concluido') marcarFeitos(doc.checklist, doc.checklist.length, lider, (i) => iniMs + (5 + i * 9) * MS_MIN);
        else if (status === 'em_andamento') marcarFeitos(doc.checklist, Math.ceil(doc.checklist.length / 2), lider, (i) => naoDepoisDeAgora(iniMs + (5 + i * 6) * MS_MIN));
        if (spec.aoMontar) spec.aoMontar(doc);
      }
    }));
  };

  /** Registro de dia passado: concluído com checklist inteiro feito e todo mundo ciente, ou não realizado quando vem `motivo`. */
  const agPassado = (spec) => {
    const horas = horasDoQuandoSeed(spec.data, spec);
    const iniMs = util.msDe(spec.data, horas.horaInicio);
    const fimMs = util.msDe(spec.data, horas.horaFim);
    const lider = spec.responsaveis[0] || spec.criadoPor;
    const cientes = spec.responsaveis.filter((id) => id !== spec.criadoPor);
    const criadoEm = spec.criadoEm != null ? spec.criadoEm : util.msDe(util.addDias(spec.data, -1), '18:00') + Math.floor(rnd() * 200) * MS_MIN;
    if (spec.motivo) {
      const quando = iniMs + 30 * MS_MIN;
      return ag(Object.assign({ cientes, criadoEm }, spec, { status: 'nao_realizado', alteradoEm: quando, motivoNaoRealizado: Object.assign({}, spec.motivo, { por: lider, quando }) }));
    }
    const concluidoEm = fimMs - 10 * MS_MIN;
    return ag(Object.assign({ cientes, criadoEm }, spec, {
      status: 'concluido', concluidoEm, alteradoEm: concluidoEm,
      clienteAprovou: spec.clienteAprovou !== undefined ? spec.clienteAprovou : (spec.clienteId ? true : null),
      aoMontar: (doc) => marcarFeitos(doc.checklist, doc.checklist.length, lider, (i) => iniMs + (5 + i * 10) * MS_MIN)
    }));
  };

  /* ---- Os dias. Escolhidos pelo dia da semana, para o seed valer em qualquer data de geração: cinco dias úteis à
     frente (sem sábado e sem H+4, que tem a 02 em revisão e a Daniela de folga), o sábado mais próximo, e cinco dias
     úteis para trás. D1 é amanhã, ou o primeiro dia útil depois de hoje. ---- */
  const ehSabado = (iso) => util.diaSemana(iso) === 6;
  const diaUtil = (iso) => !diaFechadoSeed(iso) && !ehSabado(iso);
  const diasUteisFuturos = [];
  for (let n = 1; n <= 14 && diasUteisFuturos.length < 5; n++) if (diaUtil(H(n)) && H(n) !== H(4) && H(n) > dH) diasUteisFuturos.push(H(n));
  const [D1, D2, D3, D4, D5] = diasUteisFuturos;
  let sabadoProximo = null;
  for (let n = 1; n <= 7 && !sabadoProximo; n++) if (ehSabado(H(n)) && !ehFeriado(H(n)) && H(n) > dH) sabadoProximo = H(n);
  const diasUteisPassados = [];
  for (let n = 1; n <= 14 && diasUteisPassados.length < 5; n++) if (diaUtil(H(-n))) diasUteisPassados.push(H(-n));
  const [P1, P2, P3, P4, P5] = diasUteisPassados;

  const EDER_RYAN = ['u_eder', 'u_ryan'];
  const MARI_ANA = ['u_maria', 'u_anavitoria'];
  const CLEBI_NENA = ['u_cleibiane', 'u_marilene'];
  const FELIPE_FRAN = ['u_arisson', 'u_fran'];
  const JARDIM = ['u_aquirony', 'u_vilson'];

  /* "Agora" (1.6): a decoração postada de manhã com "agora". Dentro do expediente o registro nasce 20 min antes da
     geração, em andamento; fora dele, vira um registro comum da manhã. */
  const agoraNoExpediente = hojeAberto && agoraMin >= 8 * 60 + 20 && agoraMin <= 18 * 60;
  const horaDoAgora = util.minParaHora(util.arredondarMin(agoraMin, 5, 'perto') - 20);

  /* ================= Hoje: 15 serviços, como uma terça do grupo ================= */
  const agendamentos = [
    /* A conta de cortinas despacha para o Éder e o Ryan (variante 1 da seção 2): hora na linha da Data, três lugares
       no mesmo serviço (o principal e duas paradas), Bongô. Os dois já deram ciente. */
    agHoje({
      id: 'a1', quando: 'hora', hora: '08:30', dur: 90, tipoLivre: 'Instalação de trilhos', setorId: 'cor',
      clienteNome: 'Larissa Pacheco', localTexto: 'Ed. Mirante do Atlântico (Meia Praia)',
      paradas: [{ localTexto: 'Ed. Solar das Gaivotas (Meia Praia)' }, { clienteNome: 'Otávio Brandt', localTexto: 'Ed. Costa Esmeralda (Centro)' }],
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_eber', cientes: EDER_RYAN, ordemRota: 1,
      obs: 'Levar a escada alta e os trilhos de 3 m. O terceiro prédio é só conferir a medida da sala.', criadoEm: naVespera('18:03')
    }),
    /* O segundo serviço do Bongô vem "na sequência" do primeiro: sem hora, só a ordem (seção 3). O Ryan ainda não deu ciente. */
    agHoje({
      id: 'a2', quando: 'manha', comecaAs: '10:00', tipoLivre: 'Entrega de banquetas', setorId: 'mov',
      clienteNome: 'Bruna Scheffer', localTexto: 'Rua 254, 310, Meia Praia',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: ['u_eder'], depoisDeId: 'a1', ordemRota: 2,
      obs: 'Na sequência da instalação de trilhos. Quatro banquetas altas, deixar na varanda gourmet.', criadoEm: naVespera('18:29')
    }),
    /* O despacho da vendedora de móveis para o Éder e o Ryan (variante 2): "após 17:30hs". Ninguém deu ciente ainda. */
    agHoje({
      id: 'a3', quando: 'depois_das', hora: '17:30', dur: 90, tipoLivre: 'Finalização, móveis e persianas', setorId: 'mov',
      clienteNome: 'Construtora Horizonte Sul - Renata', localTexto: 'Ed. Torre Marfim - Balneário Camboriú',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: [], ordemRota: 3, origem: 'whatsapp',
      obs: 'O apartamento decorado só libera depois do expediente da obra.', criadoEm: naVespera('20:09'),
      aoMontar: (doc) => { doc.mensagemOriginal = mensagemDoGrupo(Object.assign({}, doc, { status: 'confirmado' })); }
    }),
    /* O consultor e a Fran (variante 3), postado com "agora" e de carona na 02, que está no Natal o dia todo. */
    agoraNoExpediente
      ? ag({
        id: 'a4', data: dH, quando: 'agora', hora: horaDoAgora, dur: 90, tipoLivre: 'Decoração', setorId: 'dec',
        clienteNome: 'Marina Dalcin', localTexto: 'Rua 263, 120, Meia Praia', carona: 've2',
        responsaveis: FELIPE_FRAN, criadoPor: 'u_arisson', cientes: ['u_fran'], status: 'em_andamento',
        obs: 'Levar as almofadas e o quadro da sala.',
        criadoEm: util.msDe(dH, horaDoAgora), alteradoEm: naoDepoisDeAgora(util.msDe(dH, horaDoAgora) + 3 * MS_MIN)
      })
      : agHoje({
        id: 'a4', quando: 'manha', tipoLivre: 'Decoração', setorId: 'dec',
        clienteNome: 'Marina Dalcin', localTexto: 'Rua 263, 120, Meia Praia', carona: 've2',
        responsaveis: FELIPE_FRAN, criadoPor: 'u_arisson', cientes: ['u_fran'],
        obs: 'Levar as almofadas e o quadro da sala.', criadoEm: naVespera('18:40')
      }),
    /* Clebi e Nena com a 02 o dia todo. Ninguém fecha o status no fim do dia (1.7). */
    agHoje({
      id: 'a5', quando: 'dia_todo', final: 'aberto', tipoLivre: 'Natal e medidas', setorId: 'dec',
      clienteNome: 'Pousada Recanto das Ondas', localTexto: 'Perequê, Porto Belo',
      veiculoId: 've2', responsaveis: CLEBI_NENA, criadoPor: 'u_cleibiane', cientes: ['u_marilene'],
      obs: 'Montar a árvore da recepção e tirar as medidas das guirlandas da fachada.', criadoEm: naVespera('17:09')
    }),
    agHoje({
      id: 'a6', quando: 'tarde', tipoLivre: 'Instalação de persiana', setorId: 'cor',
      clienteNome: 'Juliano Reis', localTexto: 'Ed. Porto Sereno (Centro), Porto Belo',
      veiculoId: 've4', responsaveis: MARI_ANA, criadoPor: 'u_eber', cientes: ['u_maria'],
      obs: 'Duas persianas rolô na sala e uma no escritório.', criadoEm: naVespera('21:50')
    }),
    /* "Primeiro horário" é o início do expediente. A Mari postou e vai; a Ana Vitória deu ciente. */
    agHoje({
      id: 'a7', quando: 'primeiro_horario', dur: 90, tipoLivre: 'Passar cortinas', setorId: 'cor',
      clienteNome: 'Vera Lúcia Hoffmann', localTexto: 'Ed. Farol da Barra, Barra Sul, Balneário Camboriú',
      veiculoId: 've3', responsaveis: MARI_ANA, criadoPor: 'u_maria', cientes: ['u_anavitoria'],
      obs: 'Cortinas de linho da sala. Levar o vaporizador.', criadoEm: naVespera('17:40')
    }),
    agHoje({
      id: 'a8', quando: 'manha', tipoLivre: 'Entrega de pinheiro de Natal', setorId: 'dec',
      clienteNome: 'Condomínio Brisas do Mar', localTexto: 'Morretes, Itapema',
      veiculoId: 've5', responsaveis: ['u_daniela', 'u_joaovitor'], criadoPor: 'u_daniela', cientes: [],
      obs: 'Pinheiro de 2,40 m para o hall. A portaria já está avisada.', criadoEm: naVespera('18:12')
    }),
    /* Hora marcada à tarde, e ninguém fechou depois: fica em andamento até alguém tocar em concluir. */
    agHoje({
      id: 'a9', quando: 'hora', hora: '14:00', dur: 150, final: 'aberto', tipoLivre: 'Entrega e montagem de móveis', setorId: 'mov',
      clienteNome: 'Família Zanella', localTexto: 'Rua 406, 88, Morretes, Itapema',
      veiculoId: 've5', responsaveis: ['u_joaomarcelo', 'u_joaovitor'], criadoPor: 'u_herti', cientes: ['u_joaomarcelo'],
      obs: 'Mesa de jantar e seis cadeiras. Conferir os pés antes de sair do galpão.', criadoEm: naVespera('17:25')
    }),
    agHoje({
      id: 'a10', quando: 'dia_todo', final: 'aberto', tipoLivre: 'Impermeabilização dos móveis soltos', setorId: 'mov',
      clienteNome: 'Otávio Brandt', localTexto: 'Ed. Costa Esmeralda (Centro)',
      responsaveis: ['u_samuel'], responsavelTexto: 'equipe da impermeabilizadora', criadoPor: 'u_samuel',
      obs: 'Sofá, poltronas e cabeceira. O apartamento fica fechado até secar.', criadoEm: naVespera('16:50')
    }),
    agHoje({
      id: 'a11', quando: 'hora', hora: '10:30', dur: 60, final: 'nao_realizado', tipoLivre: 'Escolha de papéis e buscar persiana', setorId: 'cor',
      clienteNome: 'Adriana Petry', localTexto: 'Loja', endereco: Object.assign({}, ENDERECO_LOJA),
      responsaveis: ['u_eber'], criadoPor: 'u_eber',
      obs: 'A cliente vem escolher o papel do lavabo e traz a persiana para ajuste.',
      motivo: { opcao: 'cliente_ausente', texto: 'A cliente avisou em cima da hora que não vinha.' }, criadoEm: naVespera('15:30')
    }),
    /* A única presença que sobrou no grupo (1.1): a Dani postando o modelo com o tipo "loja". */
    agHoje({
      id: 'a12', quando: 'tarde', tipoId: 't_loja', responsaveis: ['u_daniela'], criadoPor: 'u_daniela', origem: 'whatsapp',
      criadoEm: hojeAs('12:40'),
      aoMontar: (doc) => { doc.mensagemOriginal = mensagemDoGrupo(Object.assign({}, doc, { status: 'confirmado' })); }
    }),
    agHoje({
      id: 'a13', quando: 'hora', hora: '08:00', dur: 210, tipoLivre: 'Parede verde', setorId: 'pai',
      clienteNome: 'Restaurante Mar Aberto', localTexto: 'Av. Beira Mar, 1200, Meia Praia',
      veiculoId: 've4', responsaveis: JARDIM, equipeId: 'e3', criadoPor: 'u_ariane', cientes: JARDIM,
      obs: 'Parede verde do salão, 6 m². Levar a estrutura e as plantas permanentes.', obsConclusao: 'Parede montada e conferida com o gerente.',
      criadoEm: naVespera('17:15')
    }),
    /* Visibilidade por área (16/12/2026): um serviço de hoje da Floricultura, agendado pela florista, e um de
       Pós-venda, agendado pelo administrativo, para que cada área tenha o que ver e a gerência veja todas juntas. */
    agHoje({
      id: 'a16', quando: 'hora', hora: '15:00', dur: 45, tipoId: 't_entrega_flores', setorId: 'flo',
      clienteNome: 'Clínica Sorriso Atlântico', localTexto: 'Rua 300, 45, Meia Praia',
      veiculoId: 've3', responsaveis: ['u_vilson'], criadoPor: 'u_luciana', cientes: ['u_vilson'],
      obs: 'Arranjo de mesa para a recepção, com cartão. Entregar até as 16h.', criadoEm: hojeAs('09:20')
    }),
    agHoje({
      id: 'a17', quando: 'hora', hora: '16:00', dur: 60, tipoId: 't_assistencia', setorId: 'pos',
      clienteNome: 'Família Werner', localTexto: 'Ed. Bela Vista (Centro)',
      responsaveis: ['u_luan'], criadoPor: 'u_lucimara', cientes: [],
      obs: 'Porta do roupeiro desalinhada depois da montagem. Levar as dobradiças de reposição.', criadoEm: hojeAs('10:05')
    }),

    /* ---- Os dois da véspera que ninguém fechou: continuam "em andamento" e abrem a faixa "Fechar o dia" (4.2). ---- */
    ag({
      id: 'a14', data: dHm1, quando: 'tarde', tipoLivre: 'Iniciar papéis', setorId: 'dec',
      clienteNome: 'Cristiane Volpato', localTexto: 'Ed. Vista Azul, Meia Praia',
      veiculoId: 've5', responsaveis: ['u_joaomarcelo', 'u_luan'], criadoPor: 'u_herti', cientes: ['u_joaomarcelo', 'u_luan'], status: 'em_andamento',
      obs: 'Papel de parede do quarto do casal e do corredor.',
      criadoEm: util.msDe(util.addDias(dHm1, -1), '18:20'), alteradoEm: util.msDe(dHm1, '13:40')
    }),
    ag({
      id: 'a15', data: dHm1, quando: 'depois_das', hora: '16:00', dur: 120, tipoLivre: 'Entrega tapetes sob medida', setorId: 'mov',
      clienteNome: 'Thiago Mendonça', localTexto: 'Florianópolis',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: EDER_RYAN, status: 'em_andamento',
      obs: 'Dois tapetes sob medida, sala e quarto. O cliente só chega depois das 16h.',
      criadoEm: util.msDe(util.addDias(dHm1, -1), '20:09'), alteradoEm: util.msDe(dHm1, '16:10')
    })
  ];

  /* ================= Os próximos dias ================= */
  const conf = (spec) => ag(Object.assign({ status: 'confirmado' }, spec));
  const futuros = [];
  /* Guarda contra conflito falso: em outra data de geração, um registro pode cair num dia em que o carro está na
     oficina, a pessoa está de folga, ou a mesma dupla e o mesmo carro já têm hora marcada. Quando isso acontece, o
     registro vai para o próximo dia útil em que cabe (até quatro tentativas, senão fica de fora), em vez de nascer em
     conflito. Só hora marcada contra hora marcada conta: registro por período avisa, não bloqueia. */
  const STATUS_ATIVOS_SEED = ['aguardando_conf', 'confirmado', 'a_caminho', 'em_andamento', 'reagendado'];
  const sobrepoeSeed = (a, b) => util.horaParaMin(a.horaInicio) < util.horaParaMin(b.horaFim) && util.horaParaMin(b.horaInicio) < util.horaParaMin(a.horaFim);
  const colide = (cand) => {
    if (!STATUS_ATIVOS_SEED.includes(cand.status)) return false;
    if (cand.veiculoId === 've2' && cand.data === H(4)) return true;
    if (cand.veiculoId === 've3' && cand.data === H(8)) return true;
    if (cand.responsaveis.includes('u_daniela') && cand.data === H(4)) return true;
    return agendamentos.concat(futuros).some((o) => o.data === cand.data && STATUS_ATIVOS_SEED.includes(o.status) && !o.horaAproximada && !cand.horaAproximada
      && sobrepoeSeed(cand, o) && ((cand.veiculoId && o.veiculoId === cand.veiculoId) || cand.responsaveis.some((r) => o.responsaveis.includes(r))));
  };
  const proximoDiaUtil = (iso) => { let d = util.addDias(iso, 1); while (!diaUtil(d) || d === H(4)) d = util.addDias(d, 1); return d; };
  const emDia = (dia, lista) => {
    if (!dia) return;
    for (const spec of lista) {
      let d = dia;
      for (let tentativa = 0; tentativa < 4; tentativa++) {
        const doc = spec(d);
        if (!colide(doc)) { futuros.push(doc); break; }
        d = proximoDiaUtil(d);
      }
    }
  };

  /* Amanhã: 8 serviços, postados hoje no fim da tarde (ou antes, quando o seed nasce de manhã). */
  emDia(D1, [
    (d) => conf({
      id: 'a20', data: d, quando: 'hora', hora: '08:00', dur: 120, tipoId: 't_entrega', setorId: 'ent', origem: 'loja',
      clienteId: 'c1', veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: ['u_eder'], ordemRota: 1,
      obs: 'Cama box, cabeceira estofada e criados-mudos da suíte. Elevador de serviço liberado das 08:00 às 12:00.', criadoEm: hojeAs('17:09')
    }),
    (d) => conf({
      id: 'a21', data: d, quando: 'manha', tipoLivre: 'Montagem e organização', setorId: 'mov',
      clienteNome: 'Família Schneider', localTexto: 'Rua 1926, 40, Centro, Balneário Camboriú',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: [], depoisDeId: 'a20', ordemRota: 2,
      obs: 'Na sequência da entrega da Meia Praia. Montar o rack e organizar os armários da cozinha.', criadoEm: hojeAs('17:14')
    }),
    (d) => conf({
      id: 'a22', data: d, quando: 'hora', hora: '09:00', dur: 180, tipoLivre: 'Instalar cortina', setorId: 'cor',
      clienteNome: 'Ana Paula Lemos', localTexto: 'Rua 232, 55, ap 301, Meia Praia',
      veiculoId: 've4', responsaveis: MARI_ANA, criadoPor: 'u_eber', cientes: MARI_ANA,
      obs: 'Blackout do quarto do casal e voil da sala.', criadoEm: hojeAs('18:03')
    }),
    (d) => conf({
      id: 'a23', data: d, quando: 'primeiro_horario', dur: 90, tipoLivre: 'Entrega de pinheiro de Natal', setorId: 'dec',
      clienteNome: 'Clínica Sorriso Itapema', localTexto: 'Rua 244, 300, sala 2, Meia Praia',
      veiculoId: 've5', responsaveis: CLEBI_NENA, criadoPor: 'u_cleibiane', cientes: [],
      obs: 'Pinheiro de 1,80 m já decorado. Entregar antes de a clínica abrir.', criadoEm: hojeAs('18:29')
    }),
    (d) => conf({
      id: 'a24', data: d, quando: 'tarde', tipoLivre: 'Floreira e vasos', setorId: 'dec',
      clienteNome: 'Marina Dalcin', localTexto: 'Rua 263, 120, Meia Praia',
      veiculoId: 've3', responsaveis: FELIPE_FRAN, criadoPor: 'u_arisson', cientes: ['u_fran'],
      obs: 'Floreira da sacada e três vasos da sala.', criadoEm: hojeAs('17:48')
    }),
    (d) => conf({
      id: 'a25', data: d, quando: 'depois_das', hora: '15:00', dur: 60, tipoLivre: 'Revisar papel', setorId: 'dec',
      clienteNome: 'Cristiane Volpato', localTexto: 'Ed. Vista Azul, Meia Praia',
      responsaveis: ['u_joaomarcelo'], criadoPor: 'u_herti', cientes: [],
      obs: 'Conferir as emendas do corredor depois que a cola secar.', criadoEm: hojeAs('18:35')
    }),
    (d) => conf({
      id: 'a26', data: d, quando: 'dia_todo', tipoLivre: 'Natal e medidas', setorId: 'dec',
      clienteNome: 'Escola Pequeno Príncipe', localTexto: 'Rua 280, 900, Andorinha, Itapema',
      veiculoId: 've2', responsaveis: ['u_daniela', 'u_joaovitor'], criadoPor: 'u_daniela', cientes: ['u_joaovitor'],
      obs: 'Árvore do pátio, guirlandas das salas e medidas do portão.', criadoEm: hojeAs('17:30')
    }),
    (d) => conf({
      id: 'a27', data: d, quando: 'manha', tipoLivre: 'Levar papéis', setorId: 'dec',
      clienteNome: 'Bruna Scheffer', localTexto: 'Rua 254, 310, Meia Praia', carona: 've4',
      responsaveis: ['u_luan'], criadoPor: 'u_herti', cientes: [],
      obs: 'Três rolos do papel do lavabo. Vai de carona na Strada, que passa pela Meia Praia.', criadoEm: hojeAs('18:40')
    })
  ]);

  emDia(D2, [
    (d) => conf({
      id: 'a30', data: d, quando: 'hora', hora: '08:30', dur: 180, tipoLivre: 'Instalação de persiana', setorId: 'cor',
      clienteNome: 'Dr. Fábio Nunes', localTexto: 'Rua 2000, 1200, sala 508, Centro, Balneário Camboriú',
      veiculoId: 've4', responsaveis: MARI_ANA, criadoPor: 'u_eber', cientes: ['u_maria'],
      obs: 'Persianas rolô nas três salas do consultório.'
    }),
    (d) => conf({
      id: 'a31', data: d, quando: 'manha', tipoLivre: 'Entrega de móveis', setorId: 'mov',
      clienteNome: 'Henrique Bauer', localTexto: 'Rua 268, 120, casa 2, Meia Praia',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: EDER_RYAN,
      obs: 'Sofá de 3 lugares e puff. Casa de esquina, portão largo.'
    }),
    (d) => conf({
      id: 'a32', data: d, quando: 'tarde', tipoLivre: 'Entrega e montagem de móveis', setorId: 'mov',
      clienteNome: 'Pousada Recanto das Ondas', localTexto: 'Perequê, Porto Belo',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: [],
      obs: 'Camas e criados de quatro quartos. Levar parafusadeira extra.'
    }),
    (d) => conf({
      id: 'a33', data: d, quando: 'dia_todo', tipoLivre: 'Natal e medidas', setorId: 'dec',
      clienteNome: 'Condomínio Brisas do Mar', localTexto: 'Morretes, Itapema',
      veiculoId: 've5', responsaveis: CLEBI_NENA, criadoPor: 'u_cleibiane', cientes: ['u_marilene'],
      obs: 'Decoração do salão de festas e da portaria.'
    }),
    (d) => ag({
      id: 'a34', data: d, quando: 'hora', hora: '14:00', tipoId: 't_medicao', setorId: 'cor', origem: 'loja',
      clienteId: 'c3', responsaveis: ['u_eber'], criadoPor: 'u_eber', status: 'aguardando_conf',
      obs: 'Medição final para cortinas motorizadas da sala e blackout dos quartos.'
    })
  ]);

  emDia(D3, [
    (d) => conf({
      id: 'a35', data: d, quando: 'primeiro_horario', dur: 90, tipoLivre: 'Entrega de pinheiro de Natal', setorId: 'dec',
      clienteNome: 'Restaurante Mar Aberto', localTexto: 'Av. Beira Mar, 1200, Meia Praia',
      veiculoId: 've5', responsaveis: ['u_daniela', 'u_joaovitor'], criadoPor: 'u_daniela', cientes: [],
      obs: 'Pinheiro do salão, antes de o restaurante abrir.'
    }),
    (d) => conf({
      id: 'a36', data: d, quando: 'hora', hora: '09:00', dur: 150, tipoLivre: 'Instalação de trilhos', setorId: 'cor',
      clienteNome: 'Salão Espaço Bella', localTexto: 'Av. Nereu Ramos, 1500, sala 3, Centro',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_eber', cientes: ['u_ryan'],
      obs: 'Trilho suíço nas duas vitrines.'
    }),
    (d) => conf({
      id: 'a37', data: d, quando: 'tarde', tipoLivre: 'Decoração', setorId: 'dec',
      clienteNome: 'Casal Ferreira', localTexto: 'Ed. Porto Sereno (Centro), Porto Belo',
      veiculoId: 've3', responsaveis: FELIPE_FRAN, criadoPor: 'u_arisson', cientes: [],
      obs: 'Sala e varanda do apartamento novo.'
    }),
    (d) => conf({
      id: 'a38', data: d, quando: 'hora', hora: '13:30', tipoId: 't_manutencao_jardim', setorId: 'pai', origem: 'loja',
      clienteNome: 'Residencial Jardins do Atlântico', localTexto: 'Rua 250, 400, Meia Praia',
      veiculoId: 've4', responsaveis: JARDIM, equipeId: 'e3', criadoPor: 'u_ariane', cientes: JARDIM,
      obs: 'Poda das palmeiras da entrada e limpeza dos canteiros da piscina.'
    }),
    (d) => ag({
      id: 'a39', data: d, quando: 'hora', hora: '15:30', dur: 90, tipoLivre: 'Entrega de banquetas', setorId: 'mov',
      clienteNome: 'Sr. Osmar Kretzer', localTexto: 'Rua 900, 210, Centro, Balneário Camboriú',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', status: 'cancelado',
      obs: 'Duas banquetas do balcão.', alteradoEm: min(200),
      motivoCancelamento: { opcao: 'cliente_desistiu', texto: 'O cliente trocou as banquetas por outro modelo.', por: 'u_herti', quando: min(200) }
    })
  ]);

  /* O sábado do grupo: "sábado primeiro horário" e "sábado na sequência da entrega" (seção 3). */
  emDia(sabadoProximo, [
    (d) => conf({
      id: 'a40', data: d, quando: 'primeiro_horario', dur: 90, tipoLivre: 'Entrega de móveis', setorId: 'mov',
      clienteNome: 'Marcos Tavares', localTexto: 'Rua 3100, 85, Centro, Balneário Camboriú',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: ['u_eder'], ordemRota: 1,
      obs: 'Aparador e espelho do hall.'
    }),
    (d) => conf({
      id: 'a41', data: d, quando: 'manha', tipoLivre: 'Entrega de banquetas', setorId: 'mov',
      clienteNome: 'Família Zanella', localTexto: 'Rua 406, 88, Morretes, Itapema',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: [], depoisDeId: 'a40', ordemRota: 2,
      obs: 'Na sequência da entrega de Balneário Camboriú.'
    })
  ]);

  emDia(D4, [
    (d) => conf({
      id: 'a42', data: d, quando: 'dia_todo', tipoLivre: 'Montagem e organização', setorId: 'mov',
      clienteNome: 'Família Zanella', localTexto: 'Rua 406, 88, Morretes, Itapema',
      veiculoId: 've5', responsaveis: ['u_joaomarcelo', 'u_luan'], criadoPor: 'u_herti', cientes: ['u_luan'],
      obs: 'Guarda-roupa do casal e estante da sala.'
    }),
    (d) => ag({
      id: 'a43', data: d, quando: 'hora', hora: '09:00', tipoId: 't_inst_cortinas', setorId: 'cor', origem: 'loja',
      clienteNome: 'Cláudia Bittencourt', localTexto: 'Rua 402, 150, ap 1201, Centro, Balneário Camboriú',
      veiculoId: 've4', responsaveis: ['u_maria'], criadoPor: 'u_ariane', status: 'reagendado',
      obs: 'Cortina de linho da sala, trilho simples. O tecido chegou da fábrica.', alteradoEm: min(1400),
      reagendamentos: [{ de: { data: P2, horaInicio: '14:00', horaFim: '17:00' }, para: { data: d, horaInicio: '09:00', horaFim: '12:00' }, motivo: { opcao: 'produto_nao_chegou', texto: 'O tecido atrasou na fábrica.' }, por: 'u_ariane', quando: min(1400) }]
    }),
    (d) => conf({
      id: 'a44', data: d, quando: 'tarde', tipoLivre: 'Entrega tapetes sob medida', setorId: 'mov',
      clienteNome: 'Thiago Mendonça', localTexto: 'Florianópolis',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: [],
      obs: 'O terceiro tapete, o do escritório.'
    })
  ]);

  emDia(D5, [
    (d) => conf({
      id: 'a45', data: d, quando: 'manha', tipoLivre: 'Natal e medidas', setorId: 'dec',
      clienteNome: 'Clínica Sorriso Itapema', localTexto: 'Rua 244, 300, sala 2, Meia Praia',
      veiculoId: 've5', responsaveis: CLEBI_NENA, criadoPor: 'u_cleibiane', cientes: [],
      obs: 'Trocar os laços do pinheiro e medir a guirlanda da porta.'
    }),
    (d) => conf({
      id: 'a46', data: d, quando: 'hora', hora: '10:00', dur: 120, tipoLivre: 'Iniciar papéis', setorId: 'dec',
      clienteNome: 'Adriana Petry', localTexto: 'Rua 300, 45, Meia Praia',
      veiculoId: 've3', responsaveis: ['u_joaomarcelo', 'u_luan'], criadoPor: 'u_herti', cientes: [],
      obs: 'Papel do lavabo e da parede da TV.'
    }),
    (d) => conf({
      id: 'a47', data: d, quando: 'depois_das', hora: '16:00', dur: 90, tipoLivre: 'Finalização', setorId: 'mov',
      clienteNome: 'Construtora Horizonte Sul - Renata', localTexto: 'Ed. Torre Marfim - Balneário Camboriú',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', cientes: [],
      obs: 'Últimos ajustes do decorado antes da entrega das chaves.'
    })
  ]);

  /* ================= A semana passada: concluídos, e um não realizado (a68) ================= */
  const passados = [];
  const emDiaPassado = (dia, lista) => { if (dia) for (const spec of lista) passados.push(spec(dia)); };

  emDiaPassado(P1, [
    (d) => agPassado({
      id: 'a60', data: d, quando: 'hora', hora: '13:30', dur: 120, tipoLivre: 'Instalação de persiana', setorId: 'cor',
      clienteNome: 'Ana Paula Lemos', localTexto: 'Rua 232, 55, ap 301, Meia Praia',
      veiculoId: 've4', responsaveis: MARI_ANA, criadoPor: 'u_eber', obs: 'Persiana da cozinha.', obsConclusao: 'Instalada e testada com a cliente.'
    }),
    (d) => agPassado({
      id: 'a61', data: d, quando: 'manha', tipoLivre: 'Decoração', setorId: 'dec',
      clienteNome: 'Casal Ferreira', localTexto: 'Rua 263, 40, Meia Praia',
      responsaveis: FELIPE_FRAN, criadoPor: 'u_arisson', obs: 'Primeira visita, levar o mostruário.', obsConclusao: 'Medidas e fotos feitas.'
    }),
    (d) => agPassado({
      id: 'a62', data: d, quando: 'hora', hora: '18:00', dur: 30, tipoLivre: 'Escolha de papéis', setorId: 'dec',
      clienteNome: 'Bruna Scheffer', localTexto: 'Loja', endereco: Object.assign({}, ENDERECO_LOJA),
      responsaveis: ['u_eber'], criadoPor: 'u_eber', obs: 'A cliente passa depois do trabalho.', obsConclusao: 'Escolheu o papel do lavabo.'
    })
  ]);
  emDiaPassado(P2, [
    (d) => agPassado({
      id: 'a63', data: d, quando: 'dia_todo', tipoLivre: 'Natal e medidas', setorId: 'dec',
      clienteNome: 'Pousada Recanto das Ondas', localTexto: 'Perequê, Porto Belo',
      veiculoId: 've5', responsaveis: CLEBI_NENA, criadoPor: 'u_cleibiane', obs: 'Medidas da recepção e do deck.', obsConclusao: 'Medidas tiradas, orçamento com a Rafaela.'
    }),
    (d) => agPassado({
      id: 'a64', data: d, quando: 'hora', hora: '09:00', tipoId: 't_entrega', setorId: 'ent', origem: 'loja',
      clienteId: 'c5', veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_ariane',
      obs: 'Cadeiras da recepção, 8 unidades.', obsConclusao: 'Entregue na recepção, conferido com a secretária.'
    })
  ]);
  emDiaPassado(P3, [
    (d) => agPassado({
      id: 'a65', data: d, quando: 'manha', tipoLivre: 'Instalar cortina', setorId: 'cor',
      clienteNome: 'Vera Lúcia Hoffmann', localTexto: 'Ed. Farol da Barra, Barra Sul, Balneário Camboriú',
      veiculoId: 've4', responsaveis: ['u_maria'], criadoPor: 'u_eber', obs: 'Cortina de linho da sala.', obsConclusao: 'Instalada. Ficou de voltar para passar.'
    }),
    (d) => agPassado({
      id: 'a66', data: d, quando: 'tarde', tipoLivre: 'Entrega de pinheiro de Natal', setorId: 'dec',
      clienteNome: 'Escola Pequeno Príncipe', localTexto: 'Rua 280, 900, Andorinha, Itapema',
      veiculoId: 've5', responsaveis: ['u_daniela', 'u_joaovitor'], criadoPor: 'u_daniela', obs: 'Pinheiro do pátio.', obsConclusao: 'Entregue e montado.'
    })
  ]);
  emDiaPassado(P4, [
    (d) => agPassado({
      id: 'a67', data: d, quando: 'hora', hora: '10:25', dur: 60, tipoLivre: 'Levar papéis', setorId: 'dec',
      clienteNome: 'Cristiane Volpato', localTexto: 'Florianópolis',
      veiculoId: 've5', responsaveis: ['u_ryan', 'u_maria'], criadoPor: 'u_ryan', obs: 'Amostras para a cliente aprovar.', obsConclusao: 'Amostras entregues.'
    }),
    (d) => agPassado({
      id: 'a68', data: d, quando: 'hora', hora: '14:00', dur: 120, tipoLivre: 'Entrega e montagem de móveis', setorId: 'mov',
      clienteNome: 'Sr. Osmar Kretzer', localTexto: 'Rua 900, 210, Centro, Balneário Camboriú',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', obs: 'Guarda-roupa 6 portas.',
      motivo: { opcao: 'produto_defeito', texto: 'Faltou o kit de ferragens na caixa. Remarcar quando a fábrica mandar.' }
    })
  ]);
  emDiaPassado(P5, [
    (d) => agPassado({
      id: 'a69', data: d, quando: 'primeiro_horario', dur: 120, tipoLivre: 'Entrega de móveis', setorId: 'mov',
      clienteNome: 'Henrique Bauer', localTexto: 'Rua 268, 120, casa 2, Meia Praia',
      veiculoId: 've1', responsaveis: EDER_RYAN, equipeId: 'e1', criadoPor: 'u_herti', obs: 'Mesa de centro e tapete.', obsConclusao: 'Entregue. Cliente assinou.'
    }),
    (d) => agPassado({
      id: 'a70', data: d, quando: 'tarde', tipoLivre: 'Floreira e vasos', setorId: 'pai',
      clienteNome: 'Residencial Jardins do Atlântico', localTexto: 'Rua 250, 400, Meia Praia',
      veiculoId: 've4', responsaveis: JARDIM, equipeId: 'e3', criadoPor: 'u_ariane', obs: 'Floreiras da portaria.', obsConclusao: 'Plantio feito, rega orientada ao zelador.'
    })
  ]);

  agendamentos.push(...futuros, ...passados);
  const agPorId = (id) => agendamentos.find((a) => a.id === id);
  const nomeServicoAg = (a) => (tipoPorId(a.tipoId) || {}).nome || a.tipoLivre || 'Serviço';
  const nomeClienteAg = (a) => (a.clienteId ? clientePorId(a.clienteId).nome : a.clienteNome) || '';
  const rotuloAg = (a) => [nomeServicoAg(a), nomeClienteAg(a), textoDaData(a)].filter(Boolean).join(', ');
  const acaoCriacao = (a) => (a.origem === 'whatsapp' ? 'registro_colado' : a.origem === 'app' ? 'registro_rapido' : 'servico_criado');

  /* ---- Presenças do dia (DIRECAO-3 2.3 e lote 1, item 8), no formato das capturas de setembro: duas no galpão
     (Lenilza 08:28 e Marilene 08:38, as duas lidas do grupo), uma na loja (João Marcelo 08:49, "Em loja") e uma na rua
     (Cleibiane, marcada no app). Um documento por pessoa por dia, com o primeiro passo no histórico. `servico` nunca é
     gravado: quem está em serviço (Éder e Ryan, no a1) é derivado. Em dezembro o grupo quase parou de avisar onde está
     (GRUPO-DEZ-2026 1.1); as presenças ficam no seed para a linha "Onde estou" e o quadro terem o que mostrar. ---- */
  const presenca = (id, userId, lugar, desde, origem, mensagemOriginal) => {
    const ts = util.msDe(dH, desde);
    return Object.assign({
      id, userId, data: dH, lugar, lugarTexto: '', desde, origem, servicoId: null, registradoPor: userId,
      mensagemOriginal: mensagemOriginal || '',
      historico: [{ lugar, lugarTexto: '', desde, ts, por: userId, origem }]
    }, base(ts));
  };
  const presencas = [
    presenca('pr1', 'u_leni', 'galpao', '08:28', 'whatsapp', 'Galpão'),
    presenca('pr2', 'u_marilene', 'galpao', '08:38', 'whatsapp', 'Bom dia  galpão'),
    presenca('pr3', 'u_joaomarcelo', 'loja', '08:49', 'whatsapp', 'Em loja'),
    presenca('pr4', 'u_cleibiane', 'rua', '08:53', 'app', ''),
    /* A maioria das pessoas de campo avisa onde está. Quem tem serviço hoje aparece em serviço na hora dele, e o
       check-in volta a valer quando o serviço termina. O Luan, que acabou de entrar, não tem registro nem presença
       hoje: é o "sem aviso" do quadro. */
    presenca('pr6', 'u_ryan', 'galpao', '07:35', 'app', ''),
    presenca('pr7', 'u_daniela', 'galpao', '07:40', 'whatsapp', 'Galpão'),
    presenca('pr8', 'u_vilson', 'galpao', '07:45', 'app', ''),
    presenca('pr9', 'u_aquirony', 'rua', '07:50', 'whatsapp', 'Bom dia, saindo para a parede verde'),
    presenca('pr10', 'u_eber', 'loja', '08:10', 'app', ''),
    presenca('pr11', 'u_anavitoria', 'galpao', '08:20', 'app', ''),
    presenca('pr12', 'u_joaovitor', 'galpao', '07:55', 'app', '')
    /* Só o que já aconteceu: seed gerado antes das 08:00, ou num dia fechado, não nasce com check-in do futuro. */
  ].filter((p) => hojeAberto && p.criadoEm <= agoraMs);
  const usuarioPorId = (id) => usuarios.find((u) => u.id === id);
  const ROTULO_LUGAR = { loja: 'Na loja', galpao: 'No galpão', rua: 'Na rua', folga: 'Folga', outro: 'Outro lugar' };

  /* ---- Config ---- */
  const config = Object.assign({
    id: 'config',
    horario: {
      seg: faixasSemana(), ter: faixasSemana(), qua: faixasSemana(), qui: faixasSemana(), sex: faixasSemana(),
      sab: [{ de: '08:30', ate: '12:30' }], dom: null
    },
    horariosSetor: { flo: { de: '08:00', ate: '19:00' } },
    excecoes: [],
    feriados: FERIADOS.map((f) => Object.assign({}, f, { ativo: true })),
    loja: Object.assign({}, LOJA),
    locais: LOCAIS.map((l) => Object.assign({}, l)),
    folgaDeslocamentoMin: 30,
    folgaAntesMin: 0,
    folgaDepoisMin: 30,
    antecedenciaMinMin: 120,
    janelaDias: 90,
    rodizio: 'menos_servicos',
    mensagens: Object.assign({}, MENSAGENS),
    horaCorteAmanha: '17:00',
    slotMin: 30,
    passoSugestaoMin: 15,
    duracaoPadraoMin: 90,
    atrasoInicioMin: 20,
    atrasoFimMin: 30,
    notificacoesMax: 600,
    auditoriaMax: 1000
  }, base(agoraMs));

  /* ---- Notificações ---- */
  const notif = (id, campos) => Object.assign({ id, lidaPor: [], acoes: [], servicoId: null, pedeCiente: false }, campos, base(campos.ts));
  const destinatariosDe = (a) => util.unicos(GESTORES.concat(a.criadoPor));
  let seqNotif = 0;
  const notifAg = (a, campos) => notif('n' + (++seqNotif), Object.assign({ link: '#/servico/' + a.id }, campos));

  /* As notificações que as regras teriam disparado, com o mesmo texto de regras.aplicarStatusSimples (gestores mais
     quem criou; cancelamento e reagendamento também para quem ia). Só o que já aconteceu. */
  const notifDeEstado = (a) => {
    const lider = a.responsaveis[0] || a.criadoPor;
    const texto = rotuloAg(a);
    if (a.status === 'concluido' && a.data === dH) return notifAg(a, { tipo: 'status', titulo: 'Serviço concluído', texto: nomeCurtoDe(lider) + ' concluiu ' + texto, ts: a.concluidoEm, para: destinatariosDe(a) });
    if (a.status === 'em_andamento' && (a.data === dH || a.data === dHm1)) return notifAg(a, { tipo: 'status', titulo: 'Serviço iniciado', texto: nomeCurtoDe(lider) + ' começou ' + texto, ts: a.alteradoEm, para: destinatariosDe(a) });
    if (a.status === 'nao_realizado') return notifAg(a, { tipo: 'status', titulo: 'Não realizado', texto: texto + '. ' + ROTULO_MOTIVO[a.motivoNaoRealizado.opcao] + ': ' + a.motivoNaoRealizado.texto, ts: a.motivoNaoRealizado.quando, para: destinatariosDe(a) });
    if (a.status === 'cancelado') return notifAg(a, { tipo: 'agenda', titulo: 'Serviço cancelado', texto, ts: a.motivoCancelamento.quando, para: util.unicos(a.responsaveis.concat(destinatariosDe(a))) });
    if (a.status === 'reagendado') return notifAg(a, { tipo: 'agenda', titulo: 'Serviço reagendado', texto: texto + '. ' + ROTULO_MOTIVO[a.reagendamentos[0].motivo.opcao], ts: a.reagendamentos[0].quando, para: util.unicos(a.responsaveis.concat(destinatariosDe(a))) });
    return null;
  };

  /* O aviso de equipe da rodada de dezembro (dados.avisarEquipe): quem foi marcado e não é quem criou recebe "Serviço
     para você", com `pedeCiente`. Quem já deu ciente nasce com o aviso lido; os outros ficam com ele por ler. */
  const carroAg = (a) => {
    const v = veiculos.find((x) => x.id === (a.carona ? a.carona.veiculoId : a.veiculoId));
    if (!v) return '';
    return a.carona ? 'carona ' + (/^\d/.test(v.apelido) || /a$/i.test(v.apelido) ? 'na' : 'no') + ' ' + v.apelido : v.apelido;
  };
  const notifDeEquipe = (a) => {
    if (!STATUS_ATIVOS_SEED.includes(a.status) || a.data < dHm1) return null;
    const para = a.responsaveis.filter((id) => id !== a.criadoPor);
    if (!para.length) return null;
    const deram = a.cientes.map((c) => c.usuarioId);
    return notifAg(a, {
      tipo: 'agenda', titulo: 'Serviço para você',
      texto: nomeCurtoDe(a.criadoPor) + ' marcou você: ' + [rotuloAg(a), carroAg(a)].filter(Boolean).join(', ') + '. Toque em Ciente.',
      ts: a.criadoEm, para, lidaPor: para.filter((id) => deram.includes(id)),
      acoes: [{ rotulo: 'Abrir serviço', rota: '#/servico/' + a.id }], servicoId: a.id, pedeCiente: true
    });
  };
  const notificacoes = [];
  for (const a of agendamentos) {
    for (const n of [notifDeEquipe(a), notifDeEstado(a)]) if (n) notificacoes.push(n);
  }
  notificacoes.sort((x, y) => y.ts - x.ts);

  /* ---- Auditoria ---- */
  let seqLog = 0;
  const log = (campos) => Object.assign({
    id: 'l_seed_' + String(++seqLog).padStart(3, '0'),
    ts: campos.ts, userId: campos.userId, acao: campos.acao, entidade: campos.entidade || 'agendamento',
    entidadeId: campos.entidadeId != null ? campos.entidadeId : null, rotulo: campos.rotulo,
    campos: campos.campos || null, motivo: campos.motivo || null, setorId: campos.setorId || null, origem: 'online'
  }, base(campos.ts));
  const logAg = (a, acao, extras = {}) => log(Object.assign({ ts: a.criadoEm, userId: a.criadoPor, acao, entidadeId: a.id, rotulo: rotuloAg(a), setorId: a.setorId }, extras));

  /* Os passos de status que cada registro já deu, no formato que regras.aplicarStatusSimples audita. */
  const campoStatus = (antes, depois) => [{ campo: 'status', rotulo: 'Status', antes, depois }];
  const logsDeEstado = (a) => {
    const lider = a.responsaveis[0] || a.criadoPor;
    const iniMs = util.msDe(a.data, a.horaInicio);
    const lista = [];
    if (a.status === 'em_andamento') lista.push(logAg(a, 'status_alterado', { ts: a.alteradoEm, userId: lider, campos: campoStatus('Confirmado', 'Em andamento') }));
    if (a.status === 'concluido') {
      lista.push(logAg(a, 'status_alterado', { ts: Math.min(iniMs + 3 * MS_MIN, a.concluidoEm - MS_MIN), userId: lider, campos: campoStatus('Confirmado', 'Em andamento') }));
      lista.push(logAg(a, 'servico_concluido', { ts: a.concluidoEm, userId: lider, motivo: a.obsConclusao }));
    }
    if (a.status === 'nao_realizado') lista.push(logAg(a, 'servico_nao_realizado', { ts: a.motivoNaoRealizado.quando, userId: a.motivoNaoRealizado.por, motivo: ROTULO_MOTIVO[a.motivoNaoRealizado.opcao] + ': ' + a.motivoNaoRealizado.texto }));
    if (a.status === 'cancelado') lista.push(logAg(a, 'servico_cancelado', { ts: a.motivoCancelamento.quando, userId: a.motivoCancelamento.por, motivo: ROTULO_MOTIVO[a.motivoCancelamento.opcao] + ': ' + a.motivoCancelamento.texto }));
    if (a.status === 'reagendado') {
      const r = a.reagendamentos[0];
      lista.push(logAg(a, 'servico_reagendado', {
        ts: r.quando, userId: r.por, motivo: ROTULO_MOTIVO[r.motivo.opcao] + (r.motivo.texto ? ': ' + r.motivo.texto : ''),
        campos: [{ campo: 'data', rotulo: 'Data', antes: util.fmtData(r.de.data).slice(0, 5), depois: util.fmtData(a.data).slice(0, 5) }]
      }));
    }
    return lista;
  };
  /* Cada ciente dado é um registro de auditoria, como regras.marcarCiente grava. */
  const logsDeCiente = (a) => a.cientes.map((c) => logAg(a, 'ciente_marcado', { ts: c.quando, userId: c.usuarioId, rotulo: nomeCurtoDe(c.usuarioId) + ' ciente de ' + rotuloAg(a) }));

  const auditoria = agendamentos.map((a) => logAg(a, acaoCriacao(a))).concat(agendamentos.flatMap(logsDeEstado), agendamentos.flatMap(logsDeCiente), [
    ...presencas.map((p) => log({
      ts: p.criadoEm, userId: p.userId, acao: 'presenca_marcada', entidade: 'presenca', entidadeId: p.id,
      rotulo: usuarioPorId(p.userId).nome + ', ' + ROTULO_LUGAR[p.lugar] + ', desde ' + p.desde,
      campos: [{ campo: 'lugar', rotulo: 'Lugar', antes: '', depois: ROTULO_LUGAR[p.lugar] }]
    })),
    log({ ts: indisponibilidades[0].criadoEm, userId: 'u_ariane', acao: 'indisponibilidade_criada', entidade: 'indisponibilidade', entidadeId: 'i1', rotulo: '02, ' + util.fmtData(H(4)).slice(0, 5) + ', dia inteiro: revisão', motivo: indisponibilidades[0].detalhe }),
    log({ ts: indisponibilidades[1].criadoEm, userId: 'u_monica', acao: 'indisponibilidade_criada', entidade: 'indisponibilidade', entidadeId: 'i2', rotulo: 'Ônix, ' + util.fmtData(H(8)).slice(0, 5) + ', dia inteiro: oficina', motivo: indisponibilidades[1].detalhe }),
    log({ ts: min(5), userId: 'u_monica', acao: 'login', entidade: 'sessao', entidadeId: 'u_monica', rotulo: 'Monica' })
  ]).sort((x, y) => y.ts - x.ts || y.id.localeCompare(x.id));

  const meta = Object.assign({ id: 'meta', versaoEsquema: 6, versaoSeed: 7, seedCriadoEm: agoraMs, seedHoje: hoje }, base(agoraMs));

  return {
    usuarios, senhas, clientes, tipos, equipes, veiculos, indisponibilidades, agendamentos,
    assinaturas: [], config, notificacoes, auditoria, filaSync: [], meta, presencas
  };
}
