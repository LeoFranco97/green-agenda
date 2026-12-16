/* Green, parte Pousada: src/pousada/demo.js
   A demonstração: um arquivo NO MESMO FORMATO do pousada-hmax.json (docs/partes/POUSADA.md), com 18 quartos e as
   reservas de 60 dias atrás até 60 dias à frente de hoje, gerado a partir da data (como a demonstração da agenda),
   para a tela nunca abrir vazia nem velha. Passa pela mesma normalizar() do arquivo real, então a demonstração também
   testa o caminho do contrato. Sem "faturamento": a tela mostra a estimativa pelas reservas, como faria com um arquivo
   que não trouxesse o relatório do HMAX.

   Tudo fictício: nomes inventados por combinação (nome e inicial), sem documento, sem telefone, sem email.
   Os números dos quartos (101 a 109 e 201 a 209) e os tipos são A CONFIRMAR com a pousada. As tarifas seguem a
   referência interna da sessão PMS: pré-temporada (out a dez) de R$ 380 a 620 a diária de casal, Réveillon de
   R$ 1.250 a 1.750, janeiro e fevereiro de R$ 650 a 950. Março a setembro são chute de demonstração.

   Determinística: cada decisão sai de um sorteio com semente no quarto e na data, então o mesmo dia gera a mesma
   demonstração, e a troca de dia só desliza a janela. Função pura, sem DOM e sem storage. */

import * as util from '../util.js';
import * as modelo from './modelo.js';

/** Os quartos da demonstração. */
export const QUARTOS_DEMO = [
  ...['101', '102', '103', '104', '105', '106'].map((numero) => ({ numero, tipo: 'Standard', capacidade: 2, observacao: '' })),
  ...['107', '108', '109'].map((numero) => ({ numero, tipo: 'Família', capacidade: 4, observacao: '' })),
  ...['201', '202', '203', '204', '205', '206', '207', '208', '209'].map((numero) => ({ numero, tipo: 'Superior vista mar', capacidade: 2, observacao: '' }))
];

const NOMES = ['Marina', 'Rafael', 'Juliana', 'Thiago', 'Camila', 'Bruno', 'Larissa', 'Gustavo', 'Patrícia', 'Diego',
  'Fernanda', 'Rodrigo', 'Beatriz', 'Leandro', 'Aline', 'Marcelo', 'Renata', 'Felipe', 'Carolina', 'André',
  'Martín', 'Sofía', 'Joaquín', 'Lucía', 'Valentina', 'Mateo', 'Natália', 'Eduardo', 'Simone', 'Otávio'];
const SOBRENOMES = ['Albuquerque', 'Brandt', 'Cavalcanti', 'Dornelles', 'Esteves', 'Figueiró', 'Garrido', 'Hoffmann',
  'Ibañez', 'Jardim', 'Krieger', 'Lacerda', 'Moretti', 'Nogueira', 'Ortega', 'Pacheco', 'Quintana', 'Rezende',
  'Schmitt', 'Tavares', 'Uchôa', 'Vasconcelos', 'Werner', 'Zanella', 'Pereyra', 'Fontana', 'Bittencourt', 'Sallaberry'];
const OBSERVACOES = ['Chegada prevista depois das 22h', 'Cama extra para criança', 'Aniversário de casamento',
  'Pediu quarto em andar alto', 'Café da manhã sem lactose', 'Pagamento do saldo na chegada', 'Uma vaga de garagem',
  'Berço no quarto', 'Saída tardia pedida, confirmar'];

/** FNV-1a de 32 bits, para a semente. */
function hash(texto) {
  let h = 0x811c9dc5;
  const t = String(texto);
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
/** Sorteio em [0, 1) com semente na chave. */
const sorteio = (chave) => util.criarAleatorio(hash('pz:' + chave))();
const entre = (chave, min, max) => min + Math.floor(sorteio(chave) * (max - min + 1));
const escolher = (chave, lista) => lista[Math.floor(sorteio(chave) * lista.length) % lista.length];

/** Carnaval: terça-feira de carnaval é 47 dias antes da Páscoa (algoritmo de Meeus para a Páscoa). */
function tercaDeCarnaval(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  const pascoa = util.isoDe(new Date(ano, mes - 1, dia));
  return util.addDias(pascoa, -47);
}

/**
 * A temporada da noite de um dia.
 * @param {string} iso @returns {'reveillon'|'carnaval'|'alta'|'natal'|'pre'|'julho'|'baixa'}
 */
export function temporadaDe(iso) {
  const m = Number(iso.slice(5, 7)), d = Number(iso.slice(8, 10));
  if ((m === 12 && d >= 28) || (m === 1 && d <= 1)) return 'reveillon';
  const terca = tercaDeCarnaval(Number(iso.slice(0, 4)));
  if (iso >= util.addDias(terca, -5) && iso <= terca) return 'carnaval';
  if (m === 1 || m === 2) return 'alta';
  if (m === 12 && d >= 20) return 'natal';
  if (m >= 10) return 'pre';
  if (m === 7) return 'julho';
  return 'baixa';
}

/* Faixas de diária por temporada e tipo de quarto, em reais. Carnaval usa a faixa de alta, puxada para o teto. */
const FAIXAS = {
  pre: { 'Standard': [380, 450], 'Superior vista mar': [470, 560], 'Família': [520, 620] },
  natal: { 'Standard': [450, 520], 'Superior vista mar': [540, 600], 'Família': [580, 620] },
  reveillon: { 'Standard': [1250, 1400], 'Superior vista mar': [1450, 1600], 'Família': [1600, 1750] },
  alta: { 'Standard': [650, 740], 'Superior vista mar': [760, 860], 'Família': [840, 950] },
  carnaval: { 'Standard': [720, 760], 'Superior vista mar': [840, 880], 'Família': [920, 950] },
  julho: { 'Standard': [360, 420], 'Superior vista mar': [440, 520], 'Família': [480, 560] },
  baixa: { 'Standard': [300, 360], 'Superior vista mar': [380, 440], 'Família': [420, 480] }
};

/** Diária da noite: dentro da faixa, sexta e sábado na metade de cima. Arredondada de 10 em 10. */
function diaria(iso, tipo, quarto) {
  const faixa = (FAIXAS[temporadaDe(iso)] || FAIXAS.baixa)[tipo] || [400, 500];
  const fds = [5, 6].includes(util.diaSemana(iso));
  const meio = (faixa[0] + faixa[1]) / 2;
  const [min, max] = fds ? [meio, faixa[1]] : [faixa[0], meio];
  return Math.round((min + sorteio('d:' + quarto + ':' + iso) * (max - min)) / 10) * 10;
}

/** Chance de uma reserva começar numa noite livre, e quantas noites ela tem. */
function regraDaNoite(iso) {
  const t = temporadaDe(iso);
  const dia = util.diaSemana(iso);
  if (t === 'reveillon') return { chance: 0.9, min: 2, max: 4 };
  if (t === 'carnaval') return { chance: 0.95, min: 3, max: 5 };
  if (t === 'alta') return Number(iso.slice(5, 7)) === 1 ? { chance: 0.9, min: 3, max: 7 } : { chance: 0.6, min: 2, max: 5 };
  if (t === 'natal') return { chance: 0.75, min: 2, max: 5 };
  if (t === 'pre') {
    const dez = Number(iso.slice(5, 7)) === 12;
    if (dia === 5) return { chance: dez ? 0.7 : 0.6, min: 2, max: 2 };
    if (dia === 4) return { chance: 0.35, min: 2, max: 3 };
    if (dia === 6) return { chance: 0.35, min: 1, max: 1 };
    return { chance: dez ? 0.4 : 0.15, min: 1, max: dez ? 4 : 3 };
  }
  if (t === 'julho') return { chance: 0.3, min: 2, max: 4 };
  return { chance: dia === 5 ? 0.4 : 0.1, min: 1, max: 2 };
}

/** O pacote de Réveillon de cada quarto: entra entre 27 e 29/12 e sai entre 1 e 3/1. Todo quarto vendido. */
function pacoteReveillon(ano, quarto) {
  const ent = entre('rv-e:' + ano + quarto, 27, 29);
  const sai = entre('rv-s:' + ano + quarto, 1, 3);
  return { checkin: ano + '-12-' + String(ent), checkout: (ano + 1) + '-01-0' + sai };
}

function canalSorteado(chave) {
  const x = sorteio('c:' + chave);
  if (x < 0.38) return 'booking';
  if (x < 0.68) return 'direto';
  if (x < 0.79) return 'expedia';
  if (x < 0.87) return 'airbnb';
  if (x < 0.95) return 'decolar';
  return 'outros';
}
const TEXTO_CANAL = { direto: 'Direto (WhatsApp)', booking: 'Booking.com', expedia: 'Expedia', airbnb: 'Airbnb', decolar: 'Decolar', outros: 'Outros (agência)' };
const MOTIVOS_BLOQUEIO = ['Manutenção do ar-condicionado', 'Pintura', 'Troca do box do banheiro'];

function montarReserva(q, checkin, checkout, hoje, seq) {
  const chave = q.numero + ':' + checkin;
  let valor = 0;
  for (let d = checkin; d < checkout; d = util.addDias(d, 1)) valor += diaria(d, q.tipo, q.numero);
  const familia = q.tipo === 'Família';
  const adultos = familia ? (sorteio('a:' + chave) < 0.8 ? 2 : 3) : (sorteio('a:' + chave) < 0.12 ? 1 : 2);
  const criancas = familia ? entre('k:' + chave, 1, 2) : (sorteio('k:' + chave) < 0.1 ? 1 : 0);
  const canal = canalSorteado(chave);
  const x = sorteio('x:' + chave);
  let status = 'confirmada';
  if (x < 0.03) status = 'cancelada';
  else if (x < 0.04 && checkin < hoje) status = 'no-show';
  else if (checkout < hoje) status = 'checkout';
  else if (checkin < hoje) status = 'hospedado';
  return {
    id: 'demo-' + String(1000 + seq),
    quarto: q.numero,
    hospede: escolher('n:' + chave, NOMES) + ' ' + escolher('s:' + chave, SOBRENOMES).charAt(0) + '.',
    checkin,
    checkout,
    adultos,
    criancas,
    valorTotal: valor,
    canal: TEXTO_CANAL[canal],
    status,
    observacao: sorteio('o:' + chave) < 0.22 ? escolher('ot:' + chave, OBSERVACOES) : ''
  };
}

/**
 * Gera o arquivo de demonstração para o dia `hoje`, no formato do pousada-hmax.json.
 * @param {string} hoje ISO
 * @returns {object} o mesmo formato que o Claude grava depois de ler o HMAX
 */
export function gerarDemonstracao(hoje) {
  const de = util.addDias(hoje, -60);
  const ate = util.addDias(hoje, 60);
  /* O passeio começa no dia 1 de um mês antes da janela, para a janela não cortar o padrão de cada dia. */
  const inicio = util.inicioMes(util.addDias(de, -30));
  const fim = util.addDias(ate, 10);
  const reservas = [];
  let seq = 0;
  QUARTOS_DEMO.forEach((q, iq) => {
    /* Primeiro os pacotes de Réveillon e um bloqueio de manutenção em dois quartos; o resto se encaixa em volta. */
    const fixos = [];
    for (let ano = Number(inicio.slice(0, 4)); ano <= Number(fim.slice(0, 4)); ano++) {
      const p = pacoteReveillon(ano, q.numero);
      if (p.checkout > inicio && p.checkin < fim) fixos.push(p);
    }
    if (iq === 4 || iq === 13) {
      const ini = util.addDias(hoje, iq === 4 ? 3 : -2);
      const b = { checkin: ini, checkout: util.addDias(ini, iq === 4 ? 2 : 4), bloqueio: true };
      if (!fixos.some((f) => f.checkin < b.checkout && b.checkin < f.checkout)) fixos.push(b);
    }
    fixos.sort((a, b) => (a.checkin < b.checkin ? -1 : 1));
    let d = inicio;
    let guarda = 0;
    while (d < fim && guarda++ < 1000) {
      const fixo = fixos.find((b) => b.checkin <= d && d < b.checkout);
      if (fixo) {
        if (fixo.bloqueio) {
          reservas.push({ id: 'demo-b' + q.numero, quarto: q.numero, hospede: '', checkin: fixo.checkin, checkout: fixo.checkout,
            adultos: 0, criancas: 0, valorTotal: 0, canal: '', status: 'bloqueio', observacao: escolher('b:' + q.numero, MOTIVOS_BLOQUEIO) });
        } else {
          reservas.push(montarReserva(q, fixo.checkin, fixo.checkout, hoje, seq++));
        }
        d = fixo.checkout;
        continue;
      }
      const regra = regraDaNoite(d);
      if (sorteio('i:' + q.numero + ':' + d) >= regra.chance) { d = util.addDias(d, 1); continue; }
      let n = entre('l:' + q.numero + ':' + d, regra.min, regra.max);
      const proximo = fixos.find((b) => b.checkin > d);
      if (proximo) n = Math.min(n, modelo.diasEntre(d, proximo.checkin));
      if (n < 1) { d = util.addDias(d, 1); continue; }
      const checkout = util.addDias(d, n);
      reservas.push(montarReserva(q, d, checkout, hoje, seq++));
      d = checkout;
    }
  });
  const agora = new Date();
  return {
    fonte: 'Demonstração',
    extraidoEm: hoje + 'T' + String(agora.getHours()).padStart(2, '0') + ':' + String(agora.getMinutes()).padStart(2, '0') + ':00',
    extraidoPor: 'Gerada pelo app, fictícia',
    periodo: { de, ate },
    quartos: QUARTOS_DEMO.map((q) => Object.assign({}, q)),
    reservas: reservas.filter((r) => r.checkout > de && r.checkin <= ate),
    lacunas: []
  };
}
