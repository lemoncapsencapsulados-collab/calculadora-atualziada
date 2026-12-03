import { describe, expect, it } from 'vitest';
import {
  descontoDoPercentual,
  descontoParaPrecoFinal,
  descontosLimpos,
  percentualDoDesconto,
  precoComDesconto,
  resumoDosDescontos,
} from './descontoSetup';

describe('desconto em reais', () => {
  it('abate do preco de tabela', () => {
    expect(precoComDesconto(1300, 200)).toBe(1100);
    expect(precoComDesconto(499.9, 49.99)).toBe(449.91);
  });

  it('sem desconto, devolve o preco de tabela', () => {
    expect(precoComDesconto(1300, 0)).toBe(1300);
    expect(precoComDesconto(1300, NaN)).toBe(1300);
  });

  it('nunca passa de zero, mesmo com desconto maior que o preco', () => {
    // 100% e' de graca. Nao existe plano que paga o cliente para leva-lo.
    expect(precoComDesconto(1300, 1300)).toBe(0);
    expect(precoComDesconto(1300, 5000)).toBe(0);
  });

  it('ignora desconto negativo', () => {
    // Acrescimo disfarcado de desconto passaria batido na conferencia.
    expect(precoComDesconto(1300, -200)).toBe(1300);
  });

  it('preco de tabela invalido nao vira preco negativo', () => {
    expect(precoComDesconto(0, 100)).toBe(0);
    expect(precoComDesconto(-50, 10)).toBe(0);
    expect(precoComDesconto(NaN, 10)).toBe(0);
  });
});

describe('digitar o preco final em vez do desconto', () => {
  it('converte o preco final no desconto equivalente', () => {
    // "faz por mil e cem" num plano de 1.300 = 200 de desconto.
    expect(descontoParaPrecoFinal(1300, 1100)).toBe(200);
  });

  it('a ida e a volta fecham', () => {
    for (const [tabela, desconto] of [[1300, 200], [499.9, 49.99], [2800, 1399.5]]) {
      const final = precoComDesconto(tabela, desconto);
      expect(descontoParaPrecoFinal(tabela, final)).toBe(desconto);
    }
  });

  it('preco final igual ou acima da tabela nao e desconto', () => {
    expect(descontoParaPrecoFinal(1300, 1300)).toBe(0);
    expect(descontoParaPrecoFinal(1300, 1500)).toBe(0);
  });

  it('preco final zero e desconto total', () => {
    expect(descontoParaPrecoFinal(1300, 0)).toBe(1300);
  });

  it('preco final negativo nao inventa desconto', () => {
    expect(descontoParaPrecoFinal(1300, -100)).toBe(0);
  });
});

describe('desconto em porcentagem', () => {
  it('mostra o quanto se abriu mao', () => {
    expect(percentualDoDesconto(1300, 130)).toBeCloseTo(10, 10);
    expect(percentualDoDesconto(1300, 650)).toBeCloseTo(50, 10);
    expect(percentualDoDesconto(1300, 0)).toBe(0);
  });

  it('nao passa de 100%, mesmo com desconto maior que o preco', () => {
    expect(percentualDoDesconto(1300, 5000)).toBeCloseTo(100, 10);
  });

  it('converte porcentagem em reais', () => {
    expect(descontoDoPercentual(1300, 10)).toBe(130);
    expect(descontoDoPercentual(499.9, 50)).toBe(249.95);
    expect(descontoDoPercentual(1300, 0)).toBe(0);
    expect(descontoDoPercentual(1300, 150)).toBe(1300); // teto em 100%
  });
});

describe('resumo que o consultor confere', () => {
  const linhas = [
    { plano_id: 'a', precoTabela: 1300, quantidade: 1 },
    { plano_id: 'b', precoTabela: 499.9, quantidade: 2 },
  ];

  it('sem desconto, o total e o de tabela', () => {
    const r = resumoDosDescontos(linhas, {});
    expect(r.totalTabela).toBe(2299.8);
    expect(r.totalComDesconto).toBe(2299.8);
    expect(r.descontoTotal).toBe(0);
    expect(r.planosComDesconto).toBe(0);
  });

  it('aplica o desconto por unidade, nao por linha', () => {
    // 50 de desconto num plano com 2 unidades sao 100 no total.
    const r = resumoDosDescontos(linhas, { b: 50 });
    expect(r.totalComDesconto).toBe(2199.8);
    expect(r.descontoTotal).toBe(100);
    expect(r.planosComDesconto).toBe(1);
  });

  it('o total fecha com a soma das linhas', () => {
    // O cliente soma as linhas do orcamento. Se o total nao fechar, e' a
    // primeira coisa que ele pergunta.
    const descontos = { a: 199.99, b: 49.99 };
    const r = resumoDosDescontos(linhas, descontos);
    const soma = linhas.reduce(
      (s, l) => s + precoComDesconto(l.precoTabela, descontos[l.plano_id as 'a' | 'b'] ?? 0) * l.quantidade,
      0,
    );
    expect(r.totalComDesconto).toBe(Number(soma.toFixed(2)));
  });

  it('calcula a porcentagem do desconto sobre o total', () => {
    const r = resumoDosDescontos([{ plano_id: 'a', precoTabela: 1000, quantidade: 1 }], { a: 250 });
    expect(r.descontoPercentual).toBeCloseTo(25, 10);
  });

  it('ignora plano com quantidade zero', () => {
    const r = resumoDosDescontos(
      [{ plano_id: 'a', precoTabela: 1300, quantidade: 0 }],
      { a: 500 },
    );
    expect(r.totalTabela).toBe(0);
    expect(r.descontoTotal).toBe(0);
  });

  it('lista vazia nao quebra', () => {
    const r = resumoDosDescontos([], {});
    expect(r.totalTabela).toBe(0);
    expect(r.descontoPercentual).toBe(0);
  });

  it('desconto de plano que nao esta selecionado nao entra na conta', () => {
    const r = resumoDosDescontos(linhas, { 'plano-fora': 900 });
    expect(r.descontoTotal).toBe(0);
  });
});

describe('o que vai gravado no orcamento', () => {
  it('descarta desconto zerado, para nao gravar ruido', () => {
    expect(descontosLimpos({ a: 0, b: 200, c: NaN as unknown as number, d: -5 })).toEqual({ b: 200 });
  });

  it('arredonda ao centavo', () => {
    expect(descontosLimpos({ a: 199.999 })).toEqual({ a: 200 });
  });

  it('objeto vazio ou nulo devolve vazio', () => {
    expect(descontosLimpos({})).toEqual({});
    expect(descontosLimpos(null as never)).toEqual({});
  });
});
