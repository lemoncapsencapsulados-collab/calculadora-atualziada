import { describe, expect, it } from 'vitest';
import {
  canalDoPedido,
  importarAba,
  mesDoNome,
  normalizar,
  numeroDaCelula,
  resolverVendedor,
  resumoDaImportacao,
} from './importarRelatorioVendas';

/** Os vendedores do relatorio, com as grafias que a planilha usa. */
const VENDEDORES = [
  { id: 'v-emmanuel', nome: 'Emmanuel Melanio', apelidos: ['EMMANUEL', 'EMANUEL'] },
  { id: 'v-everton', nome: 'Everton Barros', apelidos: ['EVERTON'] },
  { id: 'v-guilherme', nome: 'Guilherme Magano', apelidos: ['GUILHERME'] },
  { id: 'v-ruhann', nome: 'Ruhann Martins', apelidos: [] },
  { id: 'v-rickardu', nome: 'Rickardu Kassiel', apelidos: ['RICKARDU'] },
];

const CABECALHO = [
  'PEDIDO', 'CLIENTES FECHADOS', 'CNPJ', 'CONSULTOR', 'DATA DE PAGAMENTO',
  'ORÇAMENTO TOTAL', 'NOVO PRODUTOR', 'RECOMPRA', 'OBSERVAÇÃO',
  null, null,
  'JUNHO', 'JULHO', 'AGOSTO',
  null,
  'COMISSÃO DE JUNHO', 'COMISSÃO DE JULHO',
];

const importar = (linhas: unknown[][]) =>
  importarAba('JUNHO', [CABECALHO, ...linhas], { ano: 2026, vendedores: VENDEDORES });

describe('as 11 grafias viram 6 pessoas', () => {
  it('casa grafia curta com nome completo', () => {
    expect(resolverVendedor('EMMANUEL', VENDEDORES)?.id).toBe('v-emmanuel');
    expect(resolverVendedor('EMMANUEL MELANIO', VENDEDORES)?.id).toBe('v-emmanuel');
    expect(resolverVendedor('EMANUEL', VENDEDORES)?.id).toBe('v-emmanuel');
  });

  it('ignora caixa e acento', () => {
    expect(resolverVendedor('Guilherme Magano', VENDEDORES)?.id).toBe('v-guilherme');
    expect(resolverVendedor('GUILHERME', VENDEDORES)?.id).toBe('v-guilherme');
    expect(resolverVendedor('  guilherme magano ', VENDEDORES)?.id).toBe('v-guilherme');
  });

  it('casa EVERTON com EVERTON BARROS', () => {
    expect(resolverVendedor('EVERTON', VENDEDORES)?.id).toBe('v-everton');
    expect(resolverVendedor('EVERTON BARROS', VENDEDORES)?.id).toBe('v-everton');
  });

  it('nao casa gente diferente', () => {
    // KILSON SILVA aparece no relatorio e nao esta' cadastrado: tem de voltar
    // nulo para virar aviso, em vez de cair no vendedor mais parecido.
    expect(resolverVendedor('KILSON SILVA', VENDEDORES)).toBeNull();
    expect(resolverVendedor('', VENDEDORES)).toBeNull();
    expect(resolverVendedor(null, VENDEDORES)).toBeNull();
  });

  it('nao casa por pedaco solto do nome', () => {
    // "MARTINS" nao deve virar Ruhann Martins: casar por "contem" juntaria
    // homonimos parciais e colocaria venda na comissao da pessoa errada.
    expect(resolverVendedor('MARTINS', VENDEDORES)).toBeNull();
    expect(resolverVendedor('BARROS', VENDEDORES)).toBeNull();
  });
});

describe('celulas da planilha', () => {
  it('le numero e dinheiro escrito como texto', () => {
    expect(numeroDaCelula(5449.9)).toBe(5449.9);
    expect(numeroDaCelula('R$ 53.784,20')).toBe(53784.2);
    expect(numeroDaCelula('1.713,33')).toBe(1713.33);
  });

  it('recusa texto que nao e numero', () => {
    // A planilha tem isso em celula de mes, em agosto.
    expect(numeroDaCelula('Misto(Recompra e nova venda)')).toBeNull();
    expect(numeroDaCelula(null)).toBeNull();
    expect(numeroDaCelula('')).toBeNull();
    expect(numeroDaCelula('40% no Pix')).toBeNull();
  });

  it('nome de mes vira competencia', () => {
    expect(mesDoNome('JUNHO', 2026)).toBe('2026-06');
    expect(mesDoNome('MARÇO', 2026)).toBe('2026-03');
    expect(mesDoNome('COMISSÃO DE JUNHO', 2026)).toBeNull();
    expect(mesDoNome('CNPJ', 2026)).toBeNull();
  });

  it('normaliza sem acento e em maiuscula', () => {
    expect(normalizar(' Orçamento  Total ')).toBe('ORCAMENTO TOTAL');
  });
});

describe('canal da venda', () => {
  it('reconhece as plataformas pelo numero do pedido', () => {
    expect(canalDoPedido('MONETIZZE (MOUNJAX)')).toBe('monetizze');
    expect(canalDoPedido('BRAIP (MOUNJAX)')).toBe('braip');
    expect(canalDoPedido('TikTok (OZENVITTA)')).toBe('tiktok');
    expect(canalDoPedido('571')).toBe('direto');
    expect(canalDoPedido('129-01')).toBe('direto');
  });
});

describe('importa os fatos da venda', () => {
  it('le uma venda simples com recebimento no mes', () => {
    // Linha real de junho: "Joao victor in hair".
    const { vendas, avisos } = importar([
      ['94', 'Joao victor in hair', '61.767.260/0001-81', 'Guilherme Magano',
        new Date('2026-06-25T00:00:00Z'), 9200, 9200, 0, '2 Cartões em 3x cada um',
        null, null, 9200, null, null, null, 460],
    ]);
    expect(avisos).toEqual([]);
    expect(vendas).toHaveLength(1);
    expect(vendas[0]).toMatchObject({
      pedido: '94',
      clienteNome: 'Joao victor in hair',
      vendedorId: 'v-guilherme',
      dataPagamento: '2026-06-25',
      competencia: '2026-06',
      valorTotal: 9200,
      valorNovaVenda: 9200,
      valorRecompra: 0,
      canal: 'direto',
      semRecebimento: 0,
    });
    expect(vendas[0].recebimentos).toEqual([{ mes: '2026-06', valor: 9200, origem: 'planilha' }]);
  });

  it('nao importa a coluna de comissao como se fosse recebimento', () => {
    // A regra: COMISSAO DE JUNHO = 460 nao pode virar dinheiro recebido.
    const { vendas } = importar([
      ['94', 'Joao victor in hair', null, 'Guilherme Magano', null, 9200, 9200, 0, null,
        null, null, 9200, null, null, null, 460],
    ]);
    expect(vendas[0].recebimentos).toEqual([{ mes: '2026-06', valor: 9200, origem: 'planilha' }]);
  });

  it('le pagamento fracionado em dois meses', () => {
    // "ABELARDO": 40% no pix e 60% na entrega.
    const { vendas } = importar([
      ['95', 'ABELARDO', null, 'EMMANUEL', new Date('2026-06-29T00:00:00Z'),
        17700, 17700, 0, '40% no Pix, e 60% no pix no ato da entrega',
        null, null, 7080, 10620, 0],
    ]);
    expect(vendas[0].recebimentos).toEqual([
      { mes: '2026-06', valor: 7080, origem: 'planilha' },
      { mes: '2026-07', valor: 10620, origem: 'planilha' },
    ]);
    expect(vendas[0].semRecebimento).toBe(0);
  });

  it('le venda mista (nova venda + recompra no mesmo pedido)', () => {
    const { vendas, avisos } = importar([
      ['PED-114', 'RP EMPREENDIMENTOS DIGITAIS LTDA', null, 'EMMANUEL',
        new Date('2026-08-11T00:00:00Z'), 10021.2, 6751.2, 3270, 'PIX.',
        null, null, 10021.2],
    ]);
    expect(avisos).toEqual([]);
    expect(vendas[0]).toMatchObject({ valorNovaVenda: 6751.2, valorRecompra: 3270 });
  });

  it('limpa marca de direcao de texto do CNPJ', () => {
    // A planilha tem CNPJ com caracteres invisiveis (U+202A): "‭63539231000198‬".
    const { vendas } = importar([
      ['95', 'ABELARDO', '‪63539231000198‬', 'EMMANUEL', null, 17700, 17700, 0,
        null, null, null, 17700],
    ]);
    expect(vendas[0].cnpj).toBe('63539231000198');
  });

  it('nao perde a venda com o nome do cliente na coluna do pedido', () => {
    // Linha real de outubro: "Josy Cristina" na coluna do PEDIDO, coluna do
    // cliente vazia. Exigir a coluna certa descartava a venda e os R$ 22,00
    // de comissao que o relatorio pagou.
    const { vendas, avisos } = importar([
      ['Josy Cristina', null, null, 'EMMANUEL', null, 2200, 0, 2200, null,
        null, null, 2200],
    ]);
    expect(vendas).toHaveLength(1);
    expect(vendas[0].clienteNome).toBe('Josy Cristina');
    expect(vendas[0].pedido).toBeNull();
    expect(vendas[0].canal).toBe('direto');
    expect(avisos.map((a) => a.motivo)).toContain('cliente_na_coluna_do_pedido');
  });

  it('nao confunde numero de pedido com nome de cliente', () => {
    // "129-01" e "093-07" sao pedidos. Sem cliente, a linha nao e' venda.
    const { vendas } = importar([
      ['129-01', null, null, 'EMMANUEL', null, 2200, 0, 2200, null, null, null, 2200],
      ['571', null, null, 'EMMANUEL', null, 1000, 1000, 0, null, null, null, 1000],
    ]);
    expect(vendas).toHaveLength(0);
  });

  it('ignora cabecalho, linhas vazias e o rodape de salario', () => {
    const { vendas } = importar([
      ['95', 'ABELARDO', null, 'EMMANUEL', null, 17700, 17700, 0, null, null, null, 17700],
      [],
      [null, null, null, null, null, null, null, null],
      // Rodape: tem nome na coluna B mas nao tem ORCAMENTO TOTAL.
      ['CONSULTORES', 'A Receber de Setembro', 'Comissão do mês', 'FIXO', 'SALÁRIO'],
      ['EMMANUEL MELANIO', '229.8', '2688.95'],
    ]);
    expect(vendas).toHaveLength(1);
  });
});

describe('o que nao se adivinha vira aviso', () => {
  it('avisa quando a celula de mes tem texto', () => {
    // Agosto, PED-114: a coluna do mes diz "Misto(Recompra e nova venda)".
    const { vendas, avisos } = importar([
      ['PED-114', 'RP EMPREENDIMENTOS', null, 'EMMANUEL', null, 10021.2, 6751.2, 3270,
        'PIX.', null, null, 'Misto(Recompra e nova venda)'],
    ]);
    expect(avisos.map((a) => a.motivo)).toContain('celula_de_mes_com_texto');
    expect(vendas[0].recebimentos).toEqual([]);
    // O saldo fica visivel em vez de a venda entrar como recebida.
    expect(vendas[0].semRecebimento).toBe(10021.2);
  });

  it('avisa quando a comissao foi escrita na coluna do mes', () => {
    // Agosto PED-110: venda de 4.800 de recompra com "48" na coluna do mes.
    // Importar 48 como recebido viraria faturamento de 48 reais.
    const { vendas, avisos } = importar([
      ['PED-110', '64.976.704 WALLESKA KELLY GOMES', null, 'EVERTON', null,
        4800, 0, 4800, 'PAGO NO PIX', null, null, 48],
    ]);
    const motivos = avisos.map((a) => a.motivo);
    expect(motivos).toContain('comissao_na_coluna_de_caixa');
    expect(vendas[0].recebimentos).toEqual([]);
    expect(vendas[0].semRecebimento).toBe(4800);
  });

  it('nao confunde recebimento legitimo com comissao', () => {
    // Uma venda cujo recebimento parcial por acaso nao e' a comissao: tem de
    // entrar normalmente. 5% de 9.200 e' 460; aqui o recebido e' 4.600.
    const { vendas, avisos } = importar([
      ['94', 'Joao victor', null, 'Guilherme Magano', null, 9200, 9200, 0, null,
        null, null, 4600],
    ]);
    expect(avisos.map((a) => a.motivo)).not.toContain('comissao_na_coluna_de_caixa');
    expect(vendas[0].recebimentos).toEqual([{ mes: '2026-06', valor: 4600, origem: 'planilha' }]);
  });

  it('avisa vendedor que nao esta cadastrado, sem chutar', () => {
    const { vendas, avisos } = importar([
      ['70', 'ALGUM CLIENTE', null, 'KILSON SILVA', null, 1000, 1000, 0, null,
        null, null, 1000],
    ]);
    expect(avisos.map((a) => a.motivo)).toContain('vendedor_desconhecido');
    expect(vendas[0].vendedorId).toBeNull();
    // A grafia original fica guardada para alguem resolver na tela.
    expect(vendas[0].vendedorGrafia).toBe('KILSON SILVA');
  });

  it('avisa venda sem recebimento nenhum', () => {
    const { avisos } = importar([
      ['79', 'Ingrid Taques e Shuelen', null, 'EMMANUEL', null, 16994, 16994, 0, null],
    ]);
    expect(avisos.map((a) => a.motivo)).toContain('sem_recebimento');
  });

  it('avisa venda sem data de pagamento', () => {
    // Linha real de junho: "Ingrid Taques e Shuelen" nao tem data nem pedido.
    const { avisos } = importar([
      [null, 'Ingrid Taques e Shuelen', null, 'EMMANUEL', null, 16994, 16994, 0, null,
        null, null, 16994],
    ]);
    expect(avisos.map((a) => a.motivo)).toContain('sem_data_de_pagamento');
  });

  it('avisa quando a divisao nao cobre o total, e nao infla a comissao', () => {
    // Se um dia novo+recompra nao somar o total, a sobra vai para recompra
    // (1%) e nao para nova venda (5%): chutar para cima paga comissao a mais.
    const { vendas, avisos } = importar([
      ['99', 'CLIENTE X', null, 'EMMANUEL', null, 10000, 4000, 0, null, null, null, 10000],
    ]);
    expect(avisos.map((a) => a.motivo)).toContain('divisao_nao_cobre_total');
    expect(vendas[0].valorNovaVenda).toBe(4000);
    expect(vendas[0].valorRecompra).toBe(6000);
  });

  it('avisa recebimento acima do total', () => {
    const { avisos } = importar([
      ['99', 'CLIENTE X', null, 'EMMANUEL', null, 1000, 1000, 0, null, null, null, 1500],
    ]);
    expect(avisos.map((a) => a.motivo)).toContain('recebimento_acima_do_total');
  });
});

describe('aba que nao registrou o recebido (outubro inteiro)', () => {
  // Em OUTUBRO as colunas de mes ficaram vazias e so' a comissao foi lancada.
  // Sem a reconstrucao, o mes mais recente entra no sistema com faturamento 0.
  const CAB_OUT = [
    'PEDIDOS', 'CLIENTES FECHADOS', 'CNPJ', 'CONSULTOR', 'DATA DE PAGAMENTO',
    'ORÇAMENTO TOTAL', 'NOVO PRODUTOR', 'RECOMPRA', 'OBSERVAÇÃO',
    null, null, 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', null,
    'COMISSÃO DE NOVEMBRO', 'COMISSÃO DE DEZEMBRO',
  ];
  const importarOut = (linhas: unknown[][]) =>
    importarAba('OUTUBRO', [CAB_OUT, ...linhas], { ano: 2026, vendedores: VENDEDORES });

  it('reconstroi o recebido de nova venda a partir da comissao', () => {
    // Linha real: WLADIMIR, 5.000 avista no pix, comissao 250 -> 250/5% = 5.000.
    const { vendas, avisos } = importarOut([
      ['571', '60.672.958 WLADIMIR ANTONIO AMARAL', null, 'EVERTON BARROS',
        new Date('2026-10-29T00:00:00Z'), 5000, 5000, 0, 'AVISTA PIX',
        null, null, null, null, null, null, 250],
    ]);
    expect(vendas[0].recebimentos).toEqual([
      { mes: '2026-10', valor: 5000, origem: 'derivado_da_comissao' },
    ]);
    expect(avisos.map((a) => a.motivo)).toContain('recebimento_derivado_da_comissao');
  });

  it('reconstroi recompra pela taxa de 1%', () => {
    // MICRODOSE, 7.500 de recompra, comissao 75 -> 75/1% = 7.500.
    const { vendas } = importarOut([
      ['129-01', 'MICRODOSE LIFE', null, 'EMMANUEL MELANIO',
        new Date('2026-10-23T00:00:00Z'), 7500, 0, 7500, null,
        null, null, null, null, null, null, 75],
    ]);
    expect(vendas[0].recebimentos[0]).toMatchObject({ mes: '2026-10', valor: 7500 });
  });

  it('a POSICAO da coluna manda, nao o rotulo', () => {
    // O rotulo da 1a coluna e' "COMISSÃO DE NOVEMBRO", mas o dinheiro entrou
    // em OUTUBRO -- a comissao de outubro e' paga em novembro. Se o importador
    // seguisse o rotulo, jogaria o faturamento de outubro para novembro e o
    // mes fecharia errado nos dois.
    const { vendas } = importarOut([
      ['569', 'ARISTON', null, 'Guilherme Magano', new Date('2026-10-26T00:00:00Z'),
        4489.9, 4489.9, 0, '50% no pix e 50% em 30 dias.',
        null, null, null, null, null, null, 112.25, 112.25],
    ]);
    expect(vendas[0].recebimentos.map((r) => r.mes)).toEqual(['2026-10', '2026-11']);
  });

  it('a reconstrucao nao passa do total da venda', () => {
    // 112,25/5% = 2.245 duas vezes = 4.490, e a venda e' 4.489,90. O
    // arredondamento da comissao ao centavo vira 20 centavos quando se divide
    // por 0,05, e nao pode virar faturamento que nunca existiu.
    const { vendas } = importarOut([
      ['569', 'ARISTON', null, 'Guilherme Magano', new Date('2026-10-26T00:00:00Z'),
        4489.9, 4489.9, 0, null, null, null, null, null, null, null, 112.25, 112.25],
    ]);
    const soma = vendas[0].recebimentos.reduce((a, r) => a + r.valor, 0);
    expect(Number(soma.toFixed(2))).toBeLessThanOrEqual(4489.9);
  });

  it('venda mista sem caixa na aba vira aviso, nao palpite', () => {
    // Nova venda e recompra somam as duas taxas na mesma celula de comissao:
    // nao da' para separar sem inventar.
    const { vendas, avisos } = importarOut([
      ['999', 'RP EMPREENDIMENTOS', null, 'EMMANUEL MELANIO', null,
        10021.2, 6751.2, 3270, null, null, null, null, null, null, null, 370.26],
    ]);
    expect(avisos.map((a) => a.motivo)).toContain('comissao_mista_nao_derivavel');
    expect(vendas[0].recebimentos).toEqual([]);
  });

  it('nao reconstroi quando a aba JA registrou o caixa', () => {
    // A coluna de mes manda. A derivacao e' so' para aba que nao tem caixa.
    const { vendas } = importarOut([
      ['571', 'CLIENTE', null, 'EVERTON BARROS', null, 5000, 5000, 0, null,
        null, null, null, 3000, null, null, 250],
    ]);
    expect(vendas[0].recebimentos).toEqual([
      { mes: '2026-10', valor: 3000, origem: 'planilha' },
    ]);
  });
});

describe('resumo da importacao', () => {
  it('conta o que entrou e o que precisa de mao', () => {
    const r = importar([
      ['94', 'Joao victor', null, 'Guilherme Magano', new Date('2026-06-25T00:00:00Z'),
        9200, 9200, 0, null, null, null, 9200],
      ['PED-110', 'WALLESKA', null, 'EVERTON', new Date('2026-06-05T00:00:00Z'),
        4800, 0, 4800, null, null, null, 48],
      ['70', 'OUTRO', null, 'KILSON SILVA', new Date('2026-06-07T00:00:00Z'),
        1000, 1000, 0, null, null, null, 1000],
    ]);
    const resumo = resumoDaImportacao(r);
    expect(resumo.vendas).toBe(3);
    expect(resumo.recebimentos).toBe(2);
    expect(resumo.semVendedor).toBe(1);
    expect(resumo.comSaldoSemRecebimento).toBe(1);
    expect(resumo.faturamentoImportado).toBe(10200);
    expect(resumo.porMotivo['comissao_na_coluna_de_caixa']).toBe(1);
    expect(resumo.porMotivo['vendedor_desconhecido']).toBe(1);
  });
});
