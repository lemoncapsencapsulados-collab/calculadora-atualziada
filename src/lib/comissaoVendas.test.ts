import { describe, expect, it } from 'vitest';
import {
  apurarVendedorNoMes,
  comissaoCheia,
  comissaoDaVendaPorMes,
  comissaoPorRecebimento,
  mesDaData,
  mesSeguinte,
  saldoDaVenda,
  PERCENTUAIS_PADRAO,
} from './comissaoVendas';

const novaVenda = (total: number) => ({
  valorTotal: total,
  valorNovaVenda: total,
  valorRecompra: 0,
});
const recompra = (total: number) => ({
  valorTotal: total,
  valorNovaVenda: 0,
  valorRecompra: total,
});

describe('5% em nova venda, 1% em recompra', () => {
  it('nova venda paga 5%', () => {
    // RELATORIO/junho, "Joao victor in hair": 9.200 -> 460.
    expect(comissaoCheia(novaVenda(9200))).toBe(460);
  });

  it('recompra paga 1%', () => {
    // RELATORIO/junho, "MARCOS VINICIUS": 2.760 -> 27,60.
    expect(comissaoCheia(recompra(2760))).toBe(27.6);
  });

  it('arredonda para centavo como a planilha', () => {
    // 5.449,90 x 5% = 272,495. A planilha paga 272,50.
    expect(comissaoCheia(novaVenda(5449.9))).toBe(272.5);
  });

  it('nao perde centavo no float', () => {
    // 43,50 x 1% = 0,435. `0.435 * 100` em float da' 43,4999..., e um
    // `Math.round(x*100)/100` pagaria 0,43. A planilha paga 0,44.
    expect(comissaoCheia(recompra(43.5))).toBe(0.44);
  });
});

describe('nova venda e recompra na MESMA venda (a regra e do produto)', () => {
  // Os quatro casos mistos do relatorio de agosto, conferidos ao centavo.
  it('PED-114: 6.751,20 novo + 3.270 recompra = 370,26', () => {
    expect(
      comissaoCheia({ valorTotal: 10021.2, valorNovaVenda: 6751.2, valorRecompra: 3270 })
    ).toBe(370.26);
  });

  it('PED-116: 139,20 novo + 13.730 recompra = 144,26', () => {
    expect(
      comissaoCheia({ valorTotal: 13869.2, valorNovaVenda: 139.2, valorRecompra: 13730 })
    ).toBe(144.26);
  });

  it('MONETIZZE/agosto: 16.769,20 novo + 37.015 recompra = 1.208,61', () => {
    expect(
      comissaoCheia({ valorTotal: 53784.2, valorNovaVenda: 16769.2, valorRecompra: 37015 })
    ).toBe(1208.61);
  });

  it('PED-129: 261 novo + 7.250 recompra = 85,55', () => {
    expect(
      comissaoCheia({ valorTotal: 7511, valorNovaVenda: 261, valorRecompra: 7250 })
    ).toBe(85.55);
  });

  it('nao e a mesma coisa que aplicar 5% no pedido inteiro', () => {
    // Se a regra fosse do PRODUTOR, PED-116 pagaria 693,46 em vez de 144,26.
    const venda = { valorTotal: 13869.2, valorNovaVenda: 139.2, valorRecompra: 13730 };
    expect(comissaoCheia(venda)).not.toBeCloseTo(13869.2 * 0.05, 2);
  });
});

describe('cartao de credito: porcentagem inteira no mes', () => {
  it('3x no cartao paga tudo no mes do pagamento', () => {
    // "Dayane", 5.449,90 em 3x no cartao: a planilha paga 272,50 em junho,
    // porque a Lemon recebe tudo. Um recebimento cheio, um mes.
    const r = comissaoPorRecebimento(novaVenda(5449.9), [
      { mes: '2026-06', valor: 5449.9 },
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ mes: '2026-06', comissao: 272.5 });
  });
});

describe('pagamento fracionado: proporcional ao que entrou', () => {
  it('40% na entrada e 60% depois divide a comissao na mesma proporcao', () => {
    // "ABELARDO", 17.700: 7.080 em junho (40%) e 10.620 em julho (60%).
    // A planilha paga 354 em junho e 531 em julho.
    const porMes = comissaoDaVendaPorMes(novaVenda(17700), [
      { mes: '2026-06', valor: 7080 },
      { mes: '2026-07', valor: 10620 },
    ]);
    expect(porMes['2026-06'].devida).toBe(354);
    expect(porMes['2026-07'].devida).toBe(531);
  });

  it('50/50 em recompra divide 1% na mesma proporcao', () => {
    // "PRISCILA BORGES", 30.000 de recompra: 15.000 + 15.000 -> 150 e 150.
    const porMes = comissaoDaVendaPorMes(recompra(30000), [
      { mes: '2026-06', valor: 15000 },
      { mes: '2026-07', valor: 15000 },
    ]);
    expect(porMes['2026-06'].devida).toBe(150);
    expect(porMes['2026-07'].devida).toBe(150);
  });

  it('60/40 confere com o relatorio de outubro', () => {
    // "A&J COMERCIO", 5.489: 60% na entrada, 40% em 30 dias -> 164,67 e 109,78.
    const porMes = comissaoDaVendaPorMes(novaVenda(5489), [
      { mes: '2026-10', valor: 3293.4 },
      { mes: '2026-11', valor: 2195.6 },
    ]);
    expect(porMes['2026-10'].devida).toBe(164.67);
    expect(porMes['2026-11'].devida).toBe(109.78);
  });

  it('boleto parcelado segue a mesma visao', () => {
    // "IMPERIO CARVALHO" PED-124: boleto 60/40, 4.013,88 + 2.675,92.
    // A planilha paga 200,69 e 133,80 -- proporcional, igual ao pix fracionado.
    const porMes = comissaoDaVendaPorMes(novaVenda(6689.8), [
      { mes: '2026-08', valor: 4013.88 },
      { mes: '2026-09', valor: 2675.92 },
    ]);
    expect(porMes['2026-08'].devida).toBe(200.69);
    expect(porMes['2026-09'].devida).toBe(133.8);
  });

  it('tres parcelas de recompra fecham a comissao cheia, sem perder centavo', () => {
    // "RENATO BARROS", 5.140 de recompra em 3x. A planilha paga 17,13 tres
    // vezes = 51,39 e come um centavo do vendedor. A comissao cheia e' 51,40.
    const venda = recompra(5140);
    const parcelas = comissaoPorRecebimento(venda, [
      { mes: '2026-06', valor: 1713.34 },
      { mes: '2026-07', valor: 1713.33 },
      { mes: '2026-08', valor: 1713.33 },
    ]);
    const soma = parcelas.reduce((a, r) => a + r.comissao, 0);
    expect(Number(soma.toFixed(2))).toBe(51.4);
    expect(comissaoCheia(venda)).toBe(51.4);
  });

  it('a soma das parcelas sempre fecha a comissao cheia', () => {
    // Em varias divisoes feias, para o acumulado nao deixar sobra em nenhuma.
    for (const n of [2, 3, 6, 7, 12]) {
      for (const total of [1000, 5449.9, 10021.2, 43.5, 31842.93]) {
        const venda = novaVenda(total);
        const parcela = total / n;
        const recebimentos = Array.from({ length: n }, (_, i) => ({
          mes: `2026-${String(i + 1).padStart(2, '0')}`,
          valor: parcela,
        }));
        const soma = comissaoPorRecebimento(venda, recebimentos)
          .reduce((a, r) => a + r.comissao, 0);
        expect(Number(soma.toFixed(2))).toBe(comissaoCheia(venda));
      }
    }
  });

  it('nao depende da ordem em que os recebimentos chegam', () => {
    const venda = novaVenda(17700);
    const foraDeOrdem = comissaoDaVendaPorMes(venda, [
      { mes: '2026-07', valor: 10620 },
      { mes: '2026-06', valor: 7080 },
    ]);
    expect(foraDeOrdem['2026-06'].devida).toBe(354);
    expect(foraDeOrdem['2026-07'].devida).toBe(531);
  });
});

describe('parcela prevista nao vira comissao antes de o dinheiro entrar', () => {
  it('separa o devido do previsto', () => {
    // Era o erro de agosto: "LV GROUP", 14.000 em 50% + 50%, a planilha pagou
    // os 700 inteiros no primeiro mes. Pela regra sao 350 agora e 350 quando
    // a segunda metade cair.
    const porMes = comissaoDaVendaPorMes(novaVenda(14000), [
      { mes: '2026-08', valor: 7000 },
      { mes: '2026-09', valor: 7000, previsto: true },
    ]);
    expect(porMes['2026-08'].devida).toBe(350);
    expect(porMes['2026-08'].prevista).toBe(0);
    expect(porMes['2026-09'].devida).toBe(0);
    expect(porMes['2026-09'].prevista).toBe(350);
  });

  it('o previsto nao entra na comissao do mes apurado', () => {
    const apuracao = apurarVendedorNoMes({
      mes: '2026-08',
      fixo: 2500,
      vendas: [
        {
          venda: novaVenda(14000),
          recebimentos: [
            { mes: '2026-08', valor: 7000 },
            { mes: '2026-09', valor: 7000, previsto: true },
          ],
        },
      ],
    });
    expect(apuracao.comissao).toBe(350);
    expect(apuracao.total).toBe(2850);
  });

  it('no mes da parcela prevista, o total a pagar nao inclui a previsao', () => {
    // A trava que impede pagar comissao de dinheiro que ainda nao entrou:
    // em setembro a parcela e' so' previsao, entao a comissao devida e' zero e
    // o vendedor recebe apenas o fixo.
    const apuracao = apurarVendedorNoMes({
      mes: '2026-09',
      fixo: 2500,
      vendas: [
        {
          venda: novaVenda(14000),
          recebimentos: [
            { mes: '2026-08', valor: 7000 },
            { mes: '2026-09', valor: 7000, previsto: true },
          ],
        },
      ],
    });
    expect(apuracao.comissao).toBe(0);
    expect(apuracao.comissaoPrevista).toBe(350);
    expect(apuracao.total).toBe(2500);
  });
});

describe('cliente que pagou curto', () => {
  it('comissao so do que entrou, e o saldo fica visivel', () => {
    // "Fernando Lane": 6.109,90 fechados, 3.054,95 + 2.250 recebidos.
    // Faltaram 804,95 que ninguem foi atras'.
    const venda = novaVenda(6109.9);
    const recebimentos = [
      { mes: '2026-06', valor: 3054.95 },
      { mes: '2026-09', valor: 2250 },
    ];
    const porMes = comissaoDaVendaPorMes(venda, recebimentos);
    expect(porMes['2026-06'].devida).toBe(152.75);
    expect(porMes['2026-09'].devida).toBe(112.5);

    const saldo = saldoDaVenda(venda, recebimentos);
    expect(saldo.recebido).toBe(5304.95);
    expect(saldo.saldoAberto).toBe(804.95);
  });

  it('a comissao paga fica abaixo da cheia enquanto houver saldo', () => {
    const venda = novaVenda(6109.9);
    const pago = comissaoPorRecebimento(venda, [
      { mes: '2026-06', valor: 3054.95 },
      { mes: '2026-09', valor: 2250 },
    ]).reduce((a, r) => a + r.comissao, 0);
    expect(Number(pago.toFixed(2))).toBeLessThan(comissaoCheia(venda));
  });

  it('recebimento acima do total nao gera comissao extra', () => {
    const venda = novaVenda(1000);
    const soma = comissaoPorRecebimento(venda, [
      { mes: '2026-06', valor: 1000 },
      { mes: '2026-07', valor: 500 },
    ]).reduce((a, r) => a + r.comissao, 0);
    expect(Number(soma.toFixed(2))).toBe(50);
  });
});

describe('fechamento do mes', () => {
  it('total = fixo + comissao + saldo anterior + ajuste', () => {
    // "GUILHERME MAGANO" em outubro: 207,33 a receber de setembro + 1.094,88
    // de comissao + 2.500 de fixo = 3.802,21. Fecha ao centavo na planilha.
    const a = apurarVendedorNoMes({
      mes: '2026-10',
      fixo: 2500,
      saldoAnterior: 207.33,
      vendas: [
        { venda: novaVenda(21897.6), recebimentos: [{ mes: '2026-10', valor: 21897.6 }] },
      ],
    });
    expect(a.comissao).toBe(1094.88);
    expect(a.total).toBe(3802.21);
  });

  it('o ajuste obriga a diferenca a aparecer na conta', () => {
    // Em outubro um vendedor recebeu R$ 1.000 acima da regra sem nada escrito.
    // No sistema isso so' acontece por `ajuste`, que a tela exige motivo.
    const a = apurarVendedorNoMes({
      mes: '2026-10',
      fixo: 2500,
      saldoAnterior: 229.8,
      ajuste: 1000,
      vendas: [
        { venda: novaVenda(53779), recebimentos: [{ mes: '2026-10', valor: 53779 }] },
      ],
    });
    expect(a.comissao).toBe(2688.95);
    expect(a.total).toBe(6418.75);
  });

  it('mes sem venda ainda paga o fixo', () => {
    const a = apurarVendedorNoMes({ mes: '2026-11', fixo: 2500, vendas: [] });
    expect(a.comissao).toBe(0);
    expect(a.total).toBe(2500);
    expect(a.linhas).toEqual([]);
  });

  it('ignora venda que nao teve movimento no mes apurado', () => {
    const a = apurarVendedorNoMes({
      mes: '2026-11',
      vendas: [
        { venda: novaVenda(1000), recebimentos: [{ mes: '2026-06', valor: 1000 }] },
      ],
    });
    expect(a.linhas).toHaveLength(0);
    expect(a.comissao).toBe(0);
  });

  it('soma varias vendas do mesmo mes', () => {
    const a = apurarVendedorNoMes({
      mes: '2026-10',
      vendas: [
        { venda: novaVenda(5000), recebimentos: [{ mes: '2026-10', valor: 5000 }] },
        { venda: recompra(7500), recebimentos: [{ mes: '2026-10', valor: 7500 }] },
      ],
    });
    expect(a.comissao).toBe(325); // 250 + 75
    expect(a.faturamentoRecebido).toBe(12500);
    expect(a.linhas).toHaveLength(2);
  });
});

describe('percentuais sao configuraveis', () => {
  it('respeita percentual diferente do padrao', () => {
    expect(comissaoCheia(novaVenda(10000), { novaVenda: 0.03, recompra: 0.01 })).toBe(300);
  });

  it('o padrao e 5% e 1%', () => {
    expect(PERCENTUAIS_PADRAO).toEqual({ novaVenda: 0.05, recompra: 0.01 });
  });
});

describe('guardas', () => {
  it('venda de valor zero nao gera comissao nem divisao por zero', () => {
    const r = comissaoPorRecebimento(
      { valorTotal: 0, valorNovaVenda: 0, valorRecompra: 0 },
      [{ mes: '2026-10', valor: 100 }],
    );
    expect(r[0].comissao).toBe(0);
    expect(Number.isFinite(r[0].comissao)).toBe(true);
  });

  it('valor negativo nao vira comissao negativa', () => {
    expect(comissaoCheia({ valorTotal: -100, valorNovaVenda: -100, valorRecompra: 0 })).toBe(0);
  });

  it('sem recebimento nenhum, nao ha comissao', () => {
    expect(comissaoPorRecebimento(novaVenda(1000), [])).toEqual([]);
    expect(comissaoDaVendaPorMes(novaVenda(1000), [])).toEqual({});
  });

  it('descarta recebimento de valor zero ou negativo', () => {
    const r = comissaoPorRecebimento(novaVenda(1000), [
      { mes: '2026-10', valor: 0 },
      { mes: '2026-11', valor: -50 },
      { mes: '2026-12', valor: 1000 },
    ]);
    expect(r).toHaveLength(1);
    expect(r[0].mes).toBe('2026-12');
  });
});

describe('mes de competencia', () => {
  it('extrai de data ISO e de Date', () => {
    expect(mesDaData('2026-10-29')).toBe('2026-10');
    expect(mesDaData(new Date('2026-01-05T00:00:00Z'))).toBe('2026-01');
    expect(mesDaData(null)).toBeNull();
    expect(mesDaData('nao e data')).toBeNull();
  });

  it('o mes seguinte vira o ano em dezembro', () => {
    expect(mesSeguinte('2026-10')).toBe('2026-11');
    expect(mesSeguinte('2026-12')).toBe('2027-01');
  });
});
