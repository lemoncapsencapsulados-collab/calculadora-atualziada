/**
 * Leitura do "RELATORIO DE VENDAS.xlsx" para dentro do sistema.
 *
 * A planilha tem uma aba por mes (ABRIL a NOVEMBRO/2026) e, em cada aba:
 *
 *   A=PEDIDO  B=CLIENTES FECHADOS  C=CNPJ  D=CONSULTOR  E=DATA DE PAGAMENTO
 *   F=ORCAMENTO TOTAL  G=NOVO PRODUTOR  H=RECOMPRA  I=OBSERVACAO
 *   ... depois um bloco de colunas com NOME DE MES (quanto entrou naquele mes)
 *   ... depois um bloco "COMISSAO DE <MES>" (quanto de comissao foi lancado)
 *
 * Este modulo importa os FATOS (venda e dinheiro que entrou) e NAO importa a
 * comissao lancada: ela e' recalculada pela regra. Foi de propositio -- a
 * comissao da planilha tem erros nos dois sentidos, conferidos linha a linha:
 *
 *   * agosto, LV GROUP / MICRODOSE / IMPERIO: pagaram a comissao CHEIA no
 *     primeiro mes embora metade do dinheiro so' tenha entrado no mes
 *     seguinte (R$ 504,70 adiantados);
 *   * maio, MARCUS VINICIUS e julho, LUIZ FERNANDO: a comissao do 1o mes
 *     esta' certa, mas a dos meses seguintes nunca foi lancada -- o vendedor
 *     ficou sem receber.
 *
 * Importar a comissao da planilha seria importar esses erros.
 *
 * O que este modulo NAO adivinha: celula de mes com texto ("Misto(Recompra e
 * nova venda)", "R$ 53.784,20") e celula de mes que contem a COMISSAO em vez
 * do valor recebido (18 linhas, agosto e setembro). Essas viram aviso para
 * alguem preencher a mao, porque chutar aqui e' errar folha de pagamento.
 */

import { comissaoCheia, type Percentuais, PERCENTUAIS_PADRAO } from './comissaoVendas';
import { arredondarReais } from './utils';

const MESES = [
  'JANEIRO', 'FEVEREIRO', 'MARCO', 'ABRIL', 'MAIO', 'JUNHO',
  'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO',
];

/** Sem acento, maiusculo, sem espaco sobrando. */
export function normalizar(texto: unknown): string {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .toUpperCase()
    .trim();
}

/** Numero de uma celula, ou null quando a celula nao e' numero. */
export function numeroDaCelula(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  // "R$ 53.784,20" -> 53784.20. So' quando a celula e' claramente dinheiro.
  const texto = String(valor).trim();
  if (!/^R?\$?\s*[\d.,]+$/.test(texto)) return null;
  const limpo = texto.replace(/[R$\s]/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

/** 'ABRIL' -> '2026-04'. */
export function mesDoNome(nome: unknown, ano: number): string | null {
  const i = MESES.indexOf(normalizar(nome));
  return i < 0 ? null : `${ano}-${String(i + 1).padStart(2, '0')}`;
}

/**
 * De qual pessoa e' esta grafia de consultor.
 *
 * A planilha tem 11 grafias para 6 pessoas: "EMANUEL", "EMMANUEL" e
 * "EMMANUEL MELANIO" sao a mesma; "EVERTON" e "EVERTON BARROS" tambem;
 * "GUILHERME", "GUILHERME MAGANO" e "Guilherme Magano" tambem. Somar por
 * grafia divide o total da pessoa em tres e ninguem percebe.
 *
 * Casa por prefixo do primeiro nome, que e' o que distingue estas pessoas, e
 * nunca por "contem" -- isso casaria nomes diferentes que compartilham parte.
 */
export function resolverVendedor(
  grafia: unknown,
  conhecidos: { id: string; nome: string; apelidos?: string[] }[],
): { id: string; nome: string } | null {
  const alvo = normalizar(grafia);
  if (!alvo) return null;
  for (const v of conhecidos) {
    const nomes = [v.nome, ...(v.apelidos || [])].map(normalizar).filter(Boolean);
    for (const n of nomes) {
      if (!n) continue;
      if (alvo === n) return { id: v.id, nome: v.nome };
      // "EMMANUEL" casa com "EMMANUEL MELANIO", e vice-versa.
      if (alvo.startsWith(n + ' ') || n.startsWith(alvo + ' ')) {
        return { id: v.id, nome: v.nome };
      }
    }
  }
  return null;
}

/** Canal pelo numero do pedido: "MONETIZZE (MOUNJAX)" -> monetizze. */
export function canalDoPedido(pedido: unknown): 'direto' | 'monetizze' | 'braip' | 'tiktok' {
  const p = normalizar(pedido);
  if (p.includes('MONETIZZE')) return 'monetizze';
  if (p.includes('BRAIP')) return 'braip';
  if (p.includes('TIKTOK')) return 'tiktok';
  return 'direto';
}

export interface RecebimentoImportado {
  mes: string;
  valor: number;
  /**
   * De onde saiu o valor.
   *
   * `planilha`: estava escrito numa coluna de mes.
   * `derivado_da_comissao`: a aba nao registrou o recebido em lugar nenhum e o
   *   valor foi reconstruido a partir da comissao lancada (comissao / taxa).
   *   Acontece em OUTUBRO inteiro -- 25 vendas cujas colunas de mes ficaram
   *   vazias. E' conta exata, nao chute, mas depende de a comissao da planilha
   *   estar certa, e por isso vem marcado para conferencia.
   */
  origem: 'planilha' | 'derivado_da_comissao';
}

export interface VendaImportada {
  pedido: string | null;
  clienteNome: string;
  cnpj: string | null;
  vendedorGrafia: string | null;
  vendedorId: string | null;
  dataPagamento: string | null;
  competencia: string;
  valorTotal: number;
  valorNovaVenda: number;
  valorRecompra: number;
  canal: 'direto' | 'monetizze' | 'braip' | 'tiktok';
  observacao: string | null;
  recebimentos: RecebimentoImportado[];
  /** Quanto da venda ficou sem recebimento identificado. */
  semRecebimento: number;
}

export type MotivoAviso =
  | 'vendedor_desconhecido'
  | 'celula_de_mes_com_texto'
  | 'comissao_na_coluna_de_caixa'
  | 'sem_recebimento'
  | 'recebimento_acima_do_total'
  | 'divisao_nao_cobre_total'
  | 'sem_data_de_pagamento'
  | 'recebimento_derivado_da_comissao'
  | 'comissao_mista_nao_derivavel'
  | 'cliente_na_coluna_do_pedido';

export interface AvisoImportacao {
  aba: string;
  linha: number;
  cliente: string;
  motivo: MotivoAviso;
  detalhe: string;
}

export interface ResultadoImportacao {
  vendas: VendaImportada[];
  avisos: AvisoImportacao[];
}

const COL = { pedido: 0, cliente: 1, cnpj: 2, consultor: 3, data: 4, total: 5, novo: 6, recompra: 7, obs: 8 };

function dataISO(valor: unknown): string | null {
  if (!valor) return null;
  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return null;
    return valor.toISOString().slice(0, 10);
  }
  const m = String(valor).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? m[0] : null;
}

/**
 * Le uma aba da planilha.
 *
 * `linhas` e' a matriz crua (linha 0 = cabecalho), como o `sheet_to_json` com
 * `header: 1` devolve.
 */
export function importarAba(
  nomeAba: string,
  linhas: unknown[][],
  opcoes: {
    ano: number;
    vendedores: { id: string; nome: string; apelidos?: string[] }[];
    percentuais?: Percentuais;
  },
): ResultadoImportacao {
  const p = opcoes.percentuais || PERCENTUAIS_PADRAO;
  const vendas: VendaImportada[] = [];
  const avisos: AvisoImportacao[] = [];
  const competenciaDaAba = mesDoNome(nomeAba, opcoes.ano);
  const cabecalho = linhas?.[0] || [];

  // Colunas de mes (quanto entrou). As de "COMISSAO DE <MES>" entram numa
  // lista separada: a comissao nunca e' importada como comissao -- ela e'
  // recalculada --, mas serve para RECONSTRUIR o recebido quando a aba nao
  // registrou o caixa em lugar nenhum.
  const colunasDeMes: { indice: number; mes: string }[] = [];
  const colunasDeComissao: number[] = [];
  cabecalho.forEach((celula, indice) => {
    const texto = normalizar(celula);
    if (texto.startsWith('COMISSAO')) {
      colunasDeComissao.push(indice);
      return;
    }
    const mes = mesDoNome(texto, opcoes.ano);
    if (mes) colunasDeMes.push({ indice, mes });
  });
  // A k-esima coluna de comissao e' o k-esimo mes a partir do mes da aba.
  //
  // O rotulo da coluna nao serve de ancora: em JUNHO a 1a diz "COMISSAO DE
  // JUNHO" (mesmo mes do caixa) e em OUTUBRO diz "COMISSAO DE NOVEMBRO"
  // (comissao paga no mes seguinte). A convencao mudou no meio do ano. A
  // POSICAO, essa sim, e' estavel: a primeira coluna e' sempre o mes da aba.
  const mesDaColunaDeComissao = (ordem: number): string | null => {
    if (!competenciaDaAba) return null;
    const [ano, mes] = competenciaDaAba.split('-').map(Number);
    const total = mes - 1 + ordem;
    return `${ano + Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
  };

  for (let i = 1; i < (linhas?.length || 0); i++) {
    const linha = linhas[i] || [];
    const total = numeroDaCelula(linha[COL.total]);
    // Linha de venda tem valor. O rodape (totais por consultor, salario) nao
    // tem ORCAMENTO TOTAL, e e' assim que fica de fora.
    if (total === null || total <= 0) continue;

    const pedidoBruto = String(linha[COL.pedido] ?? '').trim();
    let cliente = String(linha[COL.cliente] ?? '').trim();
    // Nome do cliente digitado na coluna do PEDIDO, com a do cliente vazia.
    // Acontece com a "Josy Cristina" de outubro. Exigir a coluna certa
    // descartaria a venda inteira -- e com ela os R$ 22,00 de comissao que o
    // relatorio pagou. Quando sobra nome de um lado e falta do outro, o nome
    // vale; o aviso avisa.
    let pedidoEhNome = false;
    if (!cliente && pedidoBruto && !/^[\d\s./-]+$/.test(pedidoBruto)) {
      cliente = pedidoBruto;
      pedidoEhNome = true;
    }
    if (!cliente) continue;

    const novo = numeroDaCelula(linha[COL.novo]) ?? 0;
    const recompra = numeroDaCelula(linha[COL.recompra]) ?? 0;
    const numeroLinha = i + 1;
    const avisar = (motivo: MotivoAviso, detalhe: string) =>
      avisos.push({ aba: nomeAba, linha: numeroLinha, cliente, motivo, detalhe });

    if (pedidoEhNome) {
      avisar('cliente_na_coluna_do_pedido', `"${cliente}" estava na coluna do PEDIDO`);
    }

    // A divisao tem de cobrir a venda. Vale nas 112 linhas da planilha; se um
    // dia nao valer, a comissao sai menor e e' melhor avisar do que importar.
    let valorNovo = novo;
    let valorRecompra = recompra;
    if (Math.abs(novo + recompra - total) > 0.01) {
      avisar(
        'divisao_nao_cobre_total',
        `total ${total}, nova venda ${novo} + recompra ${recompra} = ${arredondarReais(novo + recompra)}`,
      );
      // Sem saber qual dos tres numeros esta' errado, o total manda e a sobra
      // vai para recompra -- o percentual menor, para nao inflar comissao com
      // base num palpite.
      valorNovo = Math.min(novo, total);
      valorRecompra = arredondarReais(total - valorNovo);
    }

    const vendedorGrafia = String(linha[COL.consultor] ?? '').trim() || null;
    const vendedor = resolverVendedor(vendedorGrafia, opcoes.vendedores);
    if (!vendedor) {
      avisar('vendedor_desconhecido', vendedorGrafia ? `grafia "${vendedorGrafia}"` : 'sem consultor');
    }

    const dataPagamento = dataISO(linha[COL.data]);
    if (!dataPagamento) avisar('sem_data_de_pagamento', 'DATA DE PAGAMENTO vazia');

    const comissaoDaVenda = comissaoCheia(
      { valorTotal: total, valorNovaVenda: valorNovo, valorRecompra },
      p,
    );

    const recebimentos: RecebimentoImportado[] = [];
    for (const { indice, mes } of colunasDeMes) {
      const celula = linha[indice];
      if (celula === null || celula === undefined || celula === '') continue;
      const valor = numeroDaCelula(celula);
      if (valor === null) {
        avisar('celula_de_mes_com_texto', `coluna ${mes} tem "${String(celula).slice(0, 40)}"`);
        continue;
      }
      if (valor <= 0) continue;
      // A celula de mes com o valor da COMISSAO em vez do recebido: acontece
      // em 18 linhas de agosto e setembro. Importar isso como dinheiro
      // recebido transformaria uma venda de 4.800 em 48 de faturamento.
      if (comissaoDaVenda > 0 && Math.abs(valor - comissaoDaVenda) < 0.01 && valor < total) {
        avisar(
          'comissao_na_coluna_de_caixa',
          `coluna ${mes} tem ${valor}, que e' a comissao da venda (total ${total})`,
        );
        continue;
      }
      recebimentos.push({ mes, valor, origem: 'planilha' });
    }

    // A aba nao registrou caixa nenhum: reconstroi a partir da comissao.
    //
    // OUTUBRO inteiro esta' assim -- 25 vendas com as colunas de mes vazias e
    // so' a comissao lancada. Sem isto, o mes mais recente entraria no sistema
    // com faturamento zero.
    //
    // A conta e' exata quando a venda e' so' nova venda OU so' recompra:
    // recebido = comissao / taxa. Em venda MISTA as duas taxas se somam na
    // mesma celula e nao da' para separar -- essa fica como aviso, porque
    // repartir no palpite erraria a comissao do mes.
    if (recebimentos.length === 0 && colunasDeComissao.length > 0) {
      const soNovaVenda = valorNovo > 0 && valorRecompra === 0;
      const soRecompra = valorRecompra > 0 && valorNovo === 0;
      const taxa = soNovaVenda ? p.novaVenda : soRecompra ? p.recompra : 0;
      const lancadas = colunasDeComissao
        .map((indice, ordem) => ({ valor: numeroDaCelula(linha[indice]), mes: mesDaColunaDeComissao(ordem) }))
        .filter((x): x is { valor: number; mes: string } => !!x.mes && x.valor !== null && x.valor > 0);

      if (lancadas.length > 0 && taxa > 0) {
        let restante = total;
        for (const { valor, mes } of lancadas) {
          // Nunca passa do total: a comissao vem arredondada ao centavo, e
          // dividir por 0,05 multiplica esse arredondamento por 20.
          const derivado = arredondarReais(Math.min(valor / taxa, restante));
          if (derivado <= 0) continue;
          restante = arredondarReais(restante - derivado);
          recebimentos.push({ mes, valor: derivado, origem: 'derivado_da_comissao' });
        }
        if (recebimentos.length > 0) {
          avisar(
            'recebimento_derivado_da_comissao',
            `a aba nao registrou o recebido; reconstruido da comissao: ${recebimentos.map((r) => `${r.mes}=${r.valor}`).join(', ')}`,
          );
        }
      } else if (lancadas.length > 0 && taxa === 0) {
        avisar(
          'comissao_mista_nao_derivavel',
          `venda mista (nova ${valorNovo} + recompra ${valorRecompra}) sem caixa na aba: preencher o recebido a mao`,
        );
      }
    }

    const somaRecebida = arredondarReais(recebimentos.reduce((a, r) => a + r.valor, 0));
    if (recebimentos.length === 0) {
      avisar('sem_recebimento', `nenhum mes com valor recebido (venda de ${total})`);
    } else if (somaRecebida > total + 0.01) {
      avisar('recebimento_acima_do_total', `recebido ${somaRecebida} para uma venda de ${total}`);
    }

    vendas.push({
      pedido: pedidoEhNome ? null : pedidoBruto || null,
      clienteNome: cliente,
      cnpj: String(linha[COL.cnpj] ?? '').replace(/[‪-‮]/g, '').trim() || null,
      vendedorGrafia,
      vendedorId: vendedor?.id ?? null,
      dataPagamento,
      // A aba manda na competencia; se o nome da aba nao for mes, usa a data.
      competencia: competenciaDaAba || (dataPagamento ? dataPagamento.slice(0, 7) : ''),
      valorTotal: total,
      valorNovaVenda: valorNovo,
      valorRecompra,
      canal: pedidoEhNome ? 'direto' : canalDoPedido(pedidoBruto),
      observacao: String(linha[COL.obs] ?? '').trim() || null,
      recebimentos,
      semRecebimento: arredondarReais(Math.max(0, total - somaRecebida)),
    });
  }

  return { vendas, avisos };
}

/** Resumo para a tela de importacao dizer o que entrou e o que precisa de mao. */
export function resumoDaImportacao(r: ResultadoImportacao) {
  const porMotivo: Record<string, number> = {};
  for (const a of r.avisos) porMotivo[a.motivo] = (porMotivo[a.motivo] || 0) + 1;
  return {
    vendas: r.vendas.length,
    recebimentos: r.vendas.reduce((a, v) => a + v.recebimentos.length, 0),
    semVendedor: r.vendas.filter((v) => !v.vendedorId).length,
    recebimentosDerivados: r.vendas.reduce(
      (a, v) => a + v.recebimentos.filter((x) => x.origem === 'derivado_da_comissao').length,
      0,
    ),
    comSaldoSemRecebimento: r.vendas.filter((v) => v.semRecebimento > 0.01).length,
    faturamentoImportado: arredondarReais(
      r.vendas.reduce((a, v) => a + v.recebimentos.reduce((b, x) => b + x.valor, 0), 0),
    ),
    avisos: r.avisos.length,
    porMotivo,
  };
}
