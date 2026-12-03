/**
 * Desconto nos planos de setup, no ato de montar o orcamento.
 *
 * O preco de tabela do plano continua sendo o do cadastro (`setup_planos`); o
 * desconto e' do ORCAMENTO, nao do plano. Dois orcamentos podem levar o mesmo
 * plano com descontos diferentes, e e' por isso que o desconto mora no
 * documento e nao no cadastro.
 *
 * GUARDA O DESCONTO, NAO O PRECO FINAL. Se amanha o preco de tabela subir, um
 * orcamento em aberto com "R$ 200 de desconto" continua querendo dizer o
 * mesmo; um que guardasse "R$ 1.299 final" passaria a ser um desconto maior do
 * que alguem concedeu, sem ninguem notar.
 *
 * Os dois sentidos existem de proposito: quem negocia as vezes diz "tira
 * duzentos" e as vezes diz "faz por mil e cem". `descontoParaPrecoFinal` e'
 * a volta, para o campo de preco final poder ser digitado direto.
 */

import { arredondarReais } from './utils';

/** Desconto por unidade, em reais, por `plano_id`. */
export type DescontosPorPlano = Record<string, number>;

/**
 * Preco unitario depois do desconto.
 *
 * Nunca abaixo de zero: 100% e' de graca, e nao existe plano que paga o
 * cliente para leva-lo. Desconto negativo e' ignorado -- acrescimo disfarcado
 * de desconto passaria batido na conferencia do orcamento.
 */
export function precoComDesconto(precoTabela: number, desconto: number): number {
  const base = Number(precoTabela);
  if (!Number.isFinite(base) || base <= 0) return 0;
  const d = Number(desconto);
  if (!Number.isFinite(d) || d <= 0) return arredondarReais(base);
  return arredondarReais(Math.max(0, base - Math.min(d, base)));
}

/**
 * O desconto que leva o preco de tabela ao preco final pedido.
 *
 * E' a volta de `precoComDesconto`, para quem digita o valor final em vez do
 * abatimento. Preco final acima da tabela devolve 0 -- nao e' desconto.
 */
export function descontoParaPrecoFinal(precoTabela: number, precoFinal: number): number {
  const base = Number(precoTabela);
  const final = Number(precoFinal);
  if (!Number.isFinite(base) || base <= 0) return 0;
  if (!Number.isFinite(final) || final < 0) return 0;
  if (final >= base) return 0;
  return arredondarReais(base - final);
}

/** Quanto o desconto representa, em porcentagem do preco de tabela. */
export function percentualDoDesconto(precoTabela: number, desconto: number): number {
  const base = Number(precoTabela);
  if (!Number.isFinite(base) || base <= 0) return 0;
  const aplicado = base - precoComDesconto(base, desconto);
  return (aplicado / base) * 100;
}

/** O desconto equivalente a uma porcentagem do preco de tabela. */
export function descontoDoPercentual(precoTabela: number, percentual: number): number {
  const base = Number(precoTabela);
  const pct = Number(percentual);
  if (!Number.isFinite(base) || base <= 0) return 0;
  if (!Number.isFinite(pct) || pct <= 0) return 0;
  return arredondarReais(base * Math.min(pct, 100) / 100);
}

export interface LinhaDeSetup {
  plano_id: string;
  /** Preco de tabela, antes do desconto. */
  precoTabela: number;
  quantidade: number;
}

export interface ResumoDoDesconto {
  /** Soma dos planos pelo preco de tabela. */
  totalTabela: number;
  /** Soma dos planos com o desconto aplicado -- e' o que vai ao cliente. */
  totalComDesconto: number;
  /** Quanto se abriu mao, em reais. */
  descontoTotal: number;
  /** Quanto se abriu mao, em porcentagem do total de tabela. */
  descontoPercentual: number;
  /** Quantos planos receberam desconto. */
  planosComDesconto: number;
}

/**
 * O resumo que a tela mostra e que o consultor confere antes de enviar.
 *
 * Soma linha por linha com o desconto JA' arredondado ao centavo em cada uma,
 * e nao o total arredondado no fim: e' o mesmo valor que cada linha do
 * orcamento vai exibir, e um total que nao fecha com as linhas que o compoem
 * e' a primeira coisa que o cliente pergunta.
 */
export function resumoDosDescontos(
  linhas: LinhaDeSetup[],
  descontos: DescontosPorPlano,
): ResumoDoDesconto {
  let totalTabela = 0;
  let totalComDesconto = 0;
  let planosComDesconto = 0;

  for (const l of linhas || []) {
    const qtd = Number(l?.quantidade) || 0;
    if (qtd <= 0) continue;
    const tabela = arredondarReais(Number(l.precoTabela) || 0);
    const comDesconto = precoComDesconto(tabela, descontos?.[l.plano_id] ?? 0);
    totalTabela = arredondarReais(totalTabela + tabela * qtd);
    totalComDesconto = arredondarReais(totalComDesconto + comDesconto * qtd);
    if (comDesconto < tabela) planosComDesconto++;
  }

  const descontoTotal = arredondarReais(totalTabela - totalComDesconto);
  return {
    totalTabela,
    totalComDesconto,
    descontoTotal,
    descontoPercentual: totalTabela > 0 ? (descontoTotal / totalTabela) * 100 : 0,
    planosComDesconto,
  };
}

/** Descontos sem as entradas zeradas, para nao gravar ruido no orcamento. */
export function descontosLimpos(descontos: DescontosPorPlano): DescontosPorPlano {
  const out: DescontosPorPlano = {};
  for (const [id, valor] of Object.entries(descontos || {})) {
    const v = Number(valor);
    if (Number.isFinite(v) && v > 0) out[id] = arredondarReais(v);
  }
  return out;
}
