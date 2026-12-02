/**
 * Apuracao de comissionamento dos vendedores.
 *
 * As quatro regras, como o Wesley as descreveu:
 *
 *  1. 5% em nova venda, 1% em recompra.
 *  2. "Nova venda" ou "recompra" e' do PRODUTO, nao do produtor: quando um
 *     produtor que ja' comprou abre um produto novo, esse produto e' nova
 *     venda e o resto do pedido e' recompra. Por isso uma venda carrega os
 *     DOIS valores, e a comissao cheia e' `nova*5% + recompra*1%`.
 *  3. Cartao de credito: o vendedor recebe a porcentagem inteira no mes, mesmo
 *     parcelado -- porque a Lemon recebe tudo (com antecipacao). Isto nao e'
 *     uma regra deste modulo, e' consequencia de registrar UM recebimento
 *     cheio no mes do cartao.
 *  4. Pagamento fracionado (entrada + resto depois) e boleto parcelado: o
 *     vendedor recebe proporcional ao que a Lemon recebeu no mes.
 *
 * A regra 3 e a 4 sao a MESMA conta vista de dois jeitos -- "proporcional ao
 * que entrou". O que muda e' so' quantos recebimentos a venda tem. Por isso
 * este modulo nao conhece forma de pagamento: ele conhece recebimentos.
 *
 * Conferido contra o RELATORIO DE VENDAS (112 vendas, abril a novembro/2026).
 * As vendas mistas batem ao centavo: PED-114 370,26 | PED-116 144,26 |
 * MONETIZZE/agosto 1208,61 | PED-129 85,55.
 */

import { arredondarReais } from './utils';

/** Percentuais da regra. Ficam aqui porque mudar isto muda folha de pagamento. */
export interface Percentuais {
  novaVenda: number;
  recompra: number;
}

export const PERCENTUAIS_PADRAO: Percentuais = {
  novaVenda: 0.05,
  recompra: 0.01,
};

/** O que o calculo precisa saber de uma venda. */
export interface VendaParaComissao {
  valorTotal: number;
  valorNovaVenda: number;
  valorRecompra: number;
}

/** Uma entrada de dinheiro. Substitui as colunas de mes da planilha. */
export interface RecebimentoParaComissao {
  /** Mes em que o dinheiro entrou, 'YYYY-MM'. */
  mes: string;
  valor: number;
  /**
   * Parcela combinada que ainda nao caiu.
   *
   * Entra na PREVISAO e nunca na comissao devida. A planilha misturava as
   * duas coisas na mesma celula, e dai' saiam os dois erros que o relatorio
   * tem: comissao paga antes de o dinheiro entrar, e parcela que entrou sem
   * comissao nenhuma lancada.
   */
  previsto?: boolean;
}

export interface ComissaoDeRecebimento {
  mes: string;
  valorRecebido: number;
  comissao: number;
  previsto: boolean;
}

/** Comissao da venda se ela for recebida por inteiro. */
export function comissaoCheia(
  venda: VendaParaComissao,
  p: Percentuais = PERCENTUAIS_PADRAO,
): number {
  const nova = Math.max(0, Number(venda.valorNovaVenda) || 0);
  const recompra = Math.max(0, Number(venda.valorRecompra) || 0);
  return arredondarReais(nova * p.novaVenda + recompra * p.recompra);
}

/**
 * A fatia da comissao que cada recebimento gera.
 *
 * Reparte por acumulado, nao recebimento por recebimento: a comissao ja' paga
 * ate' aqui e' `comissaoCheia x acumulado / total`, e a parcela do mes e' a
 * diferenca. Assim a soma das parcelas da' EXATAMENTE a comissao cheia quando
 * a venda e' toda recebida.
 *
 * Arredondar cada parcela isolada perde centavo: a planilha paga 17,13 tres
 * vezes numa venda de 51,40 e o vendedor fica com 51,39. Parece pouco, mas e'
 * sempre contra a mesma pessoa, e multiplica por venda parcelada.
 *
 * Recebimento acima do total nao gera comissao extra -- a proporcao e'
 * limitada a 1. Recebimento a menos (cliente que pagou curto) gera comissao
 * so' do que entrou, que e' a regra.
 *
 * A ordem importa, porque o acumulado e' cronologico. Os recebimentos sao
 * ordenados por mes aqui dentro, para a conta nao depender de quem chamou.
 */
export function comissaoPorRecebimento(
  venda: VendaParaComissao,
  recebimentos: RecebimentoParaComissao[],
  p: Percentuais = PERCENTUAIS_PADRAO,
): ComissaoDeRecebimento[] {
  const total = Number(venda.valorTotal) || 0;
  const cheia = comissaoCheia(venda, p);
  const ordenados = [...(recebimentos || [])]
    .filter((r) => r && Number(r.valor) > 0)
    .sort((a, b) => a.mes.localeCompare(b.mes));

  if (total <= 0 || cheia <= 0) {
    return ordenados.map((r) => ({
      mes: r.mes,
      valorRecebido: Number(r.valor),
      comissao: 0,
      previsto: !!r.previsto,
    }));
  }

  let acumulado = 0;
  let comissaoAcumulada = 0;
  return ordenados.map((r) => {
    const valorRecebido = Number(r.valor);
    acumulado += valorRecebido;
    const proporcao = Math.min(1, acumulado / total);
    const devidaAteAqui = arredondarReais(cheia * proporcao);
    const comissao = arredondarReais(devidaAteAqui - comissaoAcumulada);
    comissaoAcumulada = devidaAteAqui;
    return { mes: r.mes, valorRecebido, comissao, previsto: !!r.previsto };
  });
}

export interface ComissaoNoMes {
  /** Comissao de dinheiro que JA' entrou. E' o que se paga. */
  devida: number;
  /** Comissao de parcela combinada que ainda nao caiu. So' previsao. */
  prevista: number;
  recebido: number;
  aReceber: number;
}

/** O que uma venda gera em cada mes, separando o que entrou do que falta. */
export function comissaoDaVendaPorMes(
  venda: VendaParaComissao,
  recebimentos: RecebimentoParaComissao[],
  p: Percentuais = PERCENTUAIS_PADRAO,
): Record<string, ComissaoNoMes> {
  const porMes: Record<string, ComissaoNoMes> = {};
  for (const r of comissaoPorRecebimento(venda, recebimentos, p)) {
    const atual = porMes[r.mes] || { devida: 0, prevista: 0, recebido: 0, aReceber: 0 };
    if (r.previsto) {
      atual.prevista = arredondarReais(atual.prevista + r.comissao);
      atual.aReceber = arredondarReais(atual.aReceber + r.valorRecebido);
    } else {
      atual.devida = arredondarReais(atual.devida + r.comissao);
      atual.recebido = arredondarReais(atual.recebido + r.valorRecebido);
    }
    porMes[r.mes] = atual;
  }
  return porMes;
}

/**
 * Quanto falta receber de uma venda.
 *
 * Serve para a conferencia: venda com saldo e sem parcela prevista e' cobranca
 * esquecida, e e' o caso do "Fernando Lane" do relatorio -- 6.109,90 fechados,
 * 5.304,95 recebidos, 804,95 que ninguem foi atras'.
 */
export function saldoDaVenda(
  venda: VendaParaComissao,
  recebimentos: RecebimentoParaComissao[],
): { recebido: number; aReceber: number; saldoAberto: number } {
  let recebido = 0;
  let aReceber = 0;
  for (const r of recebimentos || []) {
    const v = Number(r?.valor) || 0;
    if (v <= 0) continue;
    if (r.previsto) aReceber = arredondarReais(aReceber + v);
    else recebido = arredondarReais(recebido + v);
  }
  const total = Number(venda.valorTotal) || 0;
  return {
    recebido,
    aReceber,
    saldoAberto: arredondarReais(Math.max(0, total - recebido - aReceber)),
  };
}

// ---------------------------------------------------------------------------
// Apuracao do mes
// ---------------------------------------------------------------------------

export interface VendaApurada<T = unknown> {
  venda: VendaParaComissao;
  recebimentos: RecebimentoParaComissao[];
  /** O registro original, devolvido junto para a tela mostrar cliente e pedido. */
  origem?: T;
}

export interface LinhaApuracao<T = unknown> {
  origem?: T;
  comissaoCheia: number;
  /** Comissao gerada no mes apurado, de dinheiro que entrou. */
  comissaoDoMes: number;
  /** Comissao de parcela prevista para o mes apurado. */
  comissaoPrevista: number;
  recebidoNoMes: number;
  aReceberNoMes: number;
}

export interface ApuracaoVendedor<T = unknown> {
  mes: string;
  linhas: LinhaApuracao<T>[];
  /** Comissao do mes, de dinheiro que entrou. */
  comissao: number;
  /** Comissao de parcelas previstas para o mes -- nao se paga ainda. */
  comissaoPrevista: number;
  faturamentoRecebido: number;
  /** Saldo de meses anteriores que nao foi pago junto. */
  saldoAnterior: number;
  fixo: number;
  /** Bonus ou desconto manual. Exige motivo na tela. */
  ajuste: number;
  /** fixo + comissao + saldoAnterior + ajuste. */
  total: number;
}

export interface EntradaApuracao<T = unknown> {
  mes: string;
  vendas: VendaApurada<T>[];
  fixo?: number;
  saldoAnterior?: number;
  ajuste?: number;
  percentuais?: Percentuais;
}

/**
 * Fecha o mes de um vendedor.
 *
 * `total` e' o que a planilha chamava de SALARIO, e a conta e' a mesma que o
 * relatorio de outubro faz: a Receber do mes anterior + comissao do mes +
 * fixo. Em outubro essa conta fecha ao centavo para 4 dos 5 vendedores; o
 * quinto saiu R$ 1.000,00 acima sem nada escrito explicando. `ajuste` existe
 * para esse caso: quem paga diferente da regra registra o quanto e o porque,
 * em vez de o numero aparecer do nada no fim da coluna.
 */
export function apurarVendedorNoMes<T = unknown>(
  entrada: EntradaApuracao<T>,
): ApuracaoVendedor<T> {
  const p = entrada.percentuais || PERCENTUAIS_PADRAO;
  const linhas: LinhaApuracao<T>[] = [];
  let comissao = 0;
  let comissaoPrevista = 0;
  let faturamentoRecebido = 0;

  for (const item of entrada.vendas || []) {
    const porMes = comissaoDaVendaPorMes(item.venda, item.recebimentos, p);
    const noMes = porMes[entrada.mes];
    if (!noMes) continue;
    linhas.push({
      origem: item.origem,
      comissaoCheia: comissaoCheia(item.venda, p),
      comissaoDoMes: noMes.devida,
      comissaoPrevista: noMes.prevista,
      recebidoNoMes: noMes.recebido,
      aReceberNoMes: noMes.aReceber,
    });
    comissao = arredondarReais(comissao + noMes.devida);
    comissaoPrevista = arredondarReais(comissaoPrevista + noMes.prevista);
    faturamentoRecebido = arredondarReais(faturamentoRecebido + noMes.recebido);
  }

  const fixo = Number(entrada.fixo) || 0;
  const saldoAnterior = Number(entrada.saldoAnterior) || 0;
  const ajuste = Number(entrada.ajuste) || 0;

  return {
    mes: entrada.mes,
    linhas,
    comissao,
    comissaoPrevista,
    faturamentoRecebido,
    saldoAnterior,
    fixo,
    ajuste,
    total: arredondarReais(fixo + comissao + saldoAnterior + ajuste),
  };
}

/** Mes de competencia de uma data, 'YYYY-MM'. */
export function mesDaData(data: string | Date | null | undefined): string | null {
  if (!data) return null;
  if (data instanceof Date) {
    if (Number.isNaN(data.getTime())) return null;
    return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  const m = String(data).match(/^(\d{4})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}` : null;
}

/** O mes seguinte, que e' quando a comissao do mes e' paga. */
export function mesSeguinte(mes: string): string {
  const m = String(mes).match(/^(\d{4})-(\d{2})$/);
  if (!m) return mes;
  const ano = Number(m[1]);
  const num = Number(m[2]);
  return num === 12
    ? `${ano + 1}-01`
    : `${ano}-${String(num + 1).padStart(2, '0')}`;
}
