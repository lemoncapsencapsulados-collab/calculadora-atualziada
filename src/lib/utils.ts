import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Arredondamento em cascata para valores em Reais.
 * Da última casa decimal para a esquerda, aplica 0–4 mantém / 5–9 soma 1,
 * repetindo até sobrar exatamente 2 casas decimais.
 */
export function arredondarReais(valor: number): number {
  if (!isFinite(valor)) return valor;

  const sign = valor < 0 ? -1 : 1;
  // Usar 10 casas para capturar precisão suficiente do float
  const str = Math.abs(valor).toFixed(10);
  const [intPart, decPart] = str.split('.');
  const digits = decPart.split('').map(Number);

  // Arredondar da direita para a esquerda até sobrar 2 dígitos
  while (digits.length > 2) {
    const last = digits.pop()!;
    if (last >= 5 && digits.length > 0) {
      digits[digits.length - 1] += 1;
    }
    // Propagar carry
    for (let i = digits.length - 1; i > 0; i--) {
      if (digits[i] >= 10) {
        digits[i] -= 10;
        digits[i - 1] += 1;
      } else break;
    }
  }

  let intNum = parseInt(intPart);
  if (digits.length > 0 && digits[0] >= 10) {
    digits[0] -= 10;
    intNum += 1;
  }

  return sign * parseFloat(`${intNum}.${digits.map(d => Math.min(d, 9)).join('')}`);
}

/**
 * Arredondamento de CUSTO, com 10 casas decimais.
 *
 * Dinheiro que o cliente paga tem duas casas; custo interno não. Uma vitamina a
 * 45 mcg sobre um insumo de R$ 2.000/kg custa R$ 0,00009 por dose -- arredondar
 * isso para centavo dá zero, e a fórmula inteira passa a parecer de graça. A
 * margem da Lemon é apertada e não sobrevive a essa perda somada dose a dose.
 *
 * As 15 casas são as mesmas das colunas `numeric(25,15)` do banco, de propósito:
 * arredondar mais fino que a coluna é precisão que se perde na gravação;
 * arredondar mais grosso é coluna que nunca se usa. Eram 10 de cada lado até
 * 02/12/2026, quando o Wesley pediu o cálculo exato das fichas técnicas do
 * CATÁLOGO 2026 em 15 casas; os dois lados mudaram juntos, na mesma data.
 *
 * O LIMITE REAL não é este número: um `double` carrega cerca de 15 a 17 dígitos
 * SIGNIFICATIVOS no total, contando os de antes da vírgula. Num custo por dose
 * -- centavos ou frações de centavo -- as 15 casas decimais cabem inteiras. Num
 * valor grande, como R$ 1.234,56, os últimos dígitos decimais já são resíduo da
 * representação binária e não precisão de verdade. Pedir mais casas não cria
 * informação que o `double` não tem.
 */
export function arredondarCusto(valor: number): number {
  if (!isFinite(valor)) return valor;
  return Number(valor.toFixed(15));
}
