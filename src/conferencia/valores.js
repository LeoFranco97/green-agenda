/* Green, parte Conferência: src/conferencia/valores.js
   As contas de dinheiro que sobraram da conferência item a item (16/12/2026): a conferência passou a ser feita pelo
   Claude a partir do grupo de WhatsApp, e o site só acompanha. Ficam aqui as funções puras que servem ao Claude ao
   montar a listagem (preço pela REF da etiqueta) e ao site ao mostrar o resumo (formato de reais).
   Sem DOM, sem armazenamento, sem import: roda no navegador e no Node. */

/**
 * Preço pela REF da etiqueta Green, em reais: os dígitos antes da primeira letra, tirando os 2 últimos; dos que
 * sobram, os 2 últimos são centavos. '3953439.IE08691' vira 395.34; '28836828' vira 2883.68; '7147371' vira 714.73.
 * Não vale para a etiqueta Green Cortinas e Persianas (lá o preço fica "a colocar").
 * @param {string} ref @returns {number|null} reais, ou null quando não dá para ler
 */
export function precoPelaRef(ref) {
  const texto = String(ref || '').toUpperCase().trim();
  if (!texto) return null;
  const letra = texto.search(/[A-Z]/);
  const antes = letra >= 0 ? texto.slice(0, letra) : texto;
  const digitos = antes.replace(/\D/g, '');
  if (digitos.length < 3) return null;
  const centavos = parseInt(digitos.slice(0, -2), 10);
  return Number.isFinite(centavos) && centavos > 0 ? centavos / 100 : null;
}

/** Reais para centavos inteiros, sem o erro de ponto flutuante. @param {number} reais @returns {number} */
export function centavos(reais) {
  return Math.round((Number(reais) || 0) * 100);
}

/** '1.234,56' de um valor em reais. @param {number} reais @returns {string} */
export function fmtValor(reais) {
  const c = centavos(reais);
  const negativo = c < 0;
  const abs = Math.abs(c);
  const inteiro = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return (negativo ? '-' : '') + inteiro + ',' + String(abs % 100).padStart(2, '0');
}

/** 'R$ 1.234,56', ou o texto de falta quando o valor não existe. @param {number|null} reais @param {string} [falta] @returns {string} */
export function fmtReais(reais, falta = 'a definir') {
  if (reais == null || !Number.isFinite(Number(reais))) return falta;
  return 'R$ ' + fmtValor(reais);
}

/**
 * Lê um valor impresso ou digitado ('1.234,56', '1234,5', '1234.56', 'R$ 99') e devolve reais, ou null.
 * @param {string|number} texto @returns {number|null}
 */
export function lerValor(texto) {
  if (typeof texto === 'number') return Number.isFinite(texto) ? centavos(texto) / 100 : null;
  let t = String(texto || '').replace(/R\$/i, '').replace(/\s/g, '');
  if (!t) return null;
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/\.\d{3}(\.|$)/.test(t) && !/\.\d{1,2}$/.test(t)) t = t.replace(/\./g, '');
  else t = t.replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Math.round(parseFloat(t) * 100);
  return Number.isFinite(n) ? n / 100 : null;
}

/** Soma valores em reais sem acumular erro de ponto flutuante. @param {...number} valores @returns {number} */
export function somar(...valores) {
  return valores.reduce((s, v) => s + centavos(v), 0) / 100;
}
