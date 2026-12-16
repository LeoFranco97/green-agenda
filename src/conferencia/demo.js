/* Green, parte Conferência: src/conferencia/demo.js
   A demonstração, usada quando o arquivo dados-locais/conferencias.json não existe (no GitHub Pages, por exemplo,
   ou num aparelho sem a pasta privada). Três conferências INVENTADAS, em etapas diferentes: nomes, grupos,
   orçamentos e valores fictícios. Nenhum dado real entra aqui.
   As datas andam com o dia de hoje, para a demonstração nunca parecer velha. Sem efeito colateral na importação. */

function dia(hojeIso, delta) {
  const [a, m, d] = hojeIso.split('-').map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

function hora(data, hhmm) {
  return data + 'T' + hhmm + ':00-03:00';
}

/**
 * O arquivo de demonstração, no mesmo formato do conferencias.json real (passa no validador).
 * @param {string} hojeIso 'AAAA-MM-DD' @returns {object}
 */
export function arquivoDemonstracao(hojeIso) {
  const d1 = dia(hojeIso, -1);
  const d3 = dia(hojeIso, -3);
  const d2 = dia(hojeIso, -2);
  const d14 = dia(hojeIso, -14);
  const d12 = dia(hojeIso, -12);
  const d10 = dia(hojeIso, -10);
  const d6 = dia(hojeIso, -6);
  return {
    versao: 1,
    atualizadoEm: hora(d1, '17:30'),
    conferencias: [
      {
        id: 'orc-9187',
        cliente: 'Helena Prado (exemplo)',
        orcamento: '9187',
        vendedor: 'Bruna',
        grupo: 'Conferência Helena 9187',
        abertaEm: d1,
        etapas: [
          { id: 'fotos', feito: true, quando: hora(d1, '09:10'), quem: 'Carla', nota: '7 cômodos, 64 fotos' }
        ],
        resumo: null,
        arquivos: [],
        duvidas: [],
        observacoes: 'Exemplo de demonstração: o grupo já tem as fotos e falta a listagem.'
      },
      {
        id: 'orc-9192',
        cliente: 'Studio Arvoredo Interiores (exemplo)',
        orcamento: '9192',
        vendedor: 'Caio',
        grupo: 'Conf. Arvoredo apto 802',
        abertaEm: d3,
        etapas: [
          { id: 'fotos', feito: true, quando: hora(d3, '10:05'), quem: 'Carla', nota: '' },
          { id: 'listagem', feito: true, quando: hora(d2, '16:40'), quem: 'Claude', nota: 'Listagem por setor entregue no grupo.' },
          { id: 'revisada', feito: true, quando: hora(d1, '11:20'), quem: 'Bruna', nota: '' }
        ],
        resumo: {
          itens: 48, branco: 39, amarelo: 4, vermelho: 5, azul: 9, azulSemPreco: 3,
          valorOrcamento: 31250.4, valorConfere: 28102.9, valorVermelho: 3147.5, valorAzul: 4380.2,
          valorCobrar: 32483.1, valorRecolher: null
        },
        arquivos: [
          { rotulo: 'Conferência por setor (PDF)', caminho: 'conferencias/orc-9192/conferencia-por-setor.pdf' }
        ],
        duvidas: [
          { id: 'd1', texto: 'O tapete da sala está sem etiqueta. Ele é da Green ou do cliente?', resposta: '', respondidaPor: '', quando: '' },
          { id: 'd2', texto: 'A almofada verde aparece duas vezes no orçamento e só uma vez nas fotos. A outra ficou na loja?', resposta: 'Ficou na loja, pode tirar.', respondidaPor: 'Bruna', quando: hora(d1, '11:18') }
        ],
        observacoes: 'Exemplo de demonstração: listagem conferida pela loja, falta mandar ao cliente.'
      },
      {
        id: 'orc-9160',
        cliente: 'Paulo e Lia Mendes (exemplo)',
        orcamento: '9160',
        vendedor: 'Tânia',
        grupo: 'Conferência Mendes casa praia',
        abertaEm: d14,
        etapas: [
          { id: 'fotos', feito: true, quando: hora(d14, '14:00'), quem: 'Carla', nota: '' },
          { id: 'listagem', feito: true, quando: hora(d14, '18:10'), quem: 'Claude', nota: '' },
          { id: 'revisada', feito: true, quando: hora(d12, '09:30'), quem: 'Tânia', nota: '' },
          { id: 'enviada', feito: true, quando: hora(d12, '10:00'), quem: 'Tânia', nota: '' },
          { id: 'cobranca', feito: true, quando: hora(d10, '15:45'), quem: 'Carla', nota: 'Pago no Pix.' },
          { id: 'recolhimento', feito: true, quando: hora(d6, '08:30'), quem: 'Carla', nota: '' },
          { id: 'encerrada', feito: true, quando: hora(d6, '17:00'), quem: 'Tânia', nota: '' }
        ],
        resumo: {
          itens: 22, branco: 20, amarelo: 1, vermelho: 1, azul: 2, azulSemPreco: 0,
          valorOrcamento: 12480, valorConfere: 12130, valorVermelho: 350, valorAzul: 890,
          valorCobrar: 11780, valorRecolher: 1240
        },
        arquivos: [
          { rotulo: 'Conferência por setor (PDF)', caminho: 'conferencias/orc-9160/conferencia-por-setor.pdf' }
        ],
        duvidas: [],
        observacoes: 'Exemplo de demonstração: conferência encerrada.'
      }
    ]
  };
}
