import { describe, expect, it } from 'vitest';
import { calcularCustoInsumo } from './unitConversion';
import type { FormulaItem, Insumo, UnitType } from '@/types/formula';

const insumo = (p: Partial<Insumo>): Insumo => ({
  id: 'i', nome: 'Insumo', unidade_compra: 'kg', preco_por_unidade_compra: 1000, ...p,
});
const item = (qtd: number, unidade: UnitType): FormulaItem => ({
  insumo_id: 'i', nome_insumo_snapshot: 'Insumo',
  qtd_informada: qtd, unidade_informada: unidade, custo_calculado: 0,
});

describe('o preco nao muda com a unidade do CADASTRO', () => {
  // R$ 1.000/kg == R$ 1/g == R$ 0,001/mg == R$ 0,000001/mcg. O mesmo insumo,
  // escrito de quatro formas, tem de custar o mesmo.
  const equivalentes: [UnitType, number][] = [
    ['kg', 1000],
    ['g', 1],
    ['mg', 0.001],
    ['mcg', 0.000001],
  ];

  it('1 g consumido custa R$ 1 em qualquer unidade de compra', () => {
    for (const [unidade_compra, preco] of equivalentes) {
      const custo = calcularCustoInsumo(
        item(1, 'g'),
        insumo({ unidade_compra, preco_por_unidade_compra: preco }),
      );
      expect(custo).toBeCloseTo(1, 10);
    }
  });

  it('mcg no cadastro NAO sai mil vezes mais barato', () => {
    // O defeito: o fator de mcg para kg era 1.000.000 em vez de
    // 1.000.000.000, e o custo saia 0,001 no lugar de 1.
    const porKg = calcularCustoInsumo(
      item(1, 'g'), insumo({ unidade_compra: 'kg', preco_por_unidade_compra: 1000 }),
    );
    const porMcg = calcularCustoInsumo(
      item(1, 'g'), insumo({ unidade_compra: 'mcg', preco_por_unidade_compra: 0.000001 }),
    );
    expect(porMcg).toBeCloseTo(porKg, 10);
    expect(porMcg).not.toBeCloseTo(porKg / 1000, 10);
  });

  it('vale para dose micro, que e onde isso aparece', () => {
    // Vitamina D3 da ficha: 0,0366 mg por dose, insumo a R$ 2.000/kg.
    // 0,0000366 kg... nao: 0,0366 mg = 3,66e-8 kg -> R$ 0,0000732.
    const esperado = calcularCustoInsumo(
      item(0.0366, 'mg'), insumo({ unidade_compra: 'kg', preco_por_unidade_compra: 2000 }),
    );
    const porMcg = calcularCustoInsumo(
      item(0.0366, 'mg'), insumo({ unidade_compra: 'mcg', preco_por_unidade_compra: 0.000002 }),
    );
    expect(porMcg).toBeCloseTo(esperado, 12);
  });
});

describe('a unidade da FORMULA converte certo', () => {
  it('mg, g, kg e mcg da mesma massa custam o mesmo', () => {
    const base = insumo({ unidade_compra: 'kg', preco_por_unidade_compra: 1000 });
    const esperado = 1; // 1 g a R$ 1.000/kg
    expect(calcularCustoInsumo(item(1, 'g'), base)).toBeCloseTo(esperado, 10);
    expect(calcularCustoInsumo(item(1000, 'mg'), base)).toBeCloseTo(esperado, 10);
    expect(calcularCustoInsumo(item(1_000_000, 'mcg'), base)).toBeCloseTo(esperado, 10);
    expect(calcularCustoInsumo(item(0.001, 'kg'), base)).toBeCloseTo(esperado, 10);
  });

  it('mcg nao e confundido com mg na formula', () => {
    // 1000x de diferenca: se trocassem, a dose de uma vitamina viraria a de
    // outra coisa.
    const base = insumo({ unidade_compra: 'kg', preco_por_unidade_compra: 1000 });
    const emMg = calcularCustoInsumo(item(50, 'mg'), base);
    const emMcg = calcularCustoInsumo(item(50, 'mcg'), base);
    expect(emMg / emMcg).toBeCloseTo(1000, 6);
  });
});

describe('volume e densidade', () => {
  it('mL e L da mesma quantidade custam o mesmo', () => {
    const base = insumo({ unidade_compra: 'L', preco_por_unidade_compra: 100 });
    expect(calcularCustoInsumo(item(1, 'L'), base)).toBeCloseTo(100, 10);
    expect(calcularCustoInsumo(item(1000, 'mL'), base)).toBeCloseTo(100, 10);
    const porML = insumo({ unidade_compra: 'mL', preco_por_unidade_compra: 0.1 });
    expect(calcularCustoInsumo(item(1, 'L'), porML)).toBeCloseTo(100, 10);
  });

  it('massa para volume usa a densidade', () => {
    // 1 g de um insumo de densidade 2 g/mL ocupa 0,5 mL.
    const base = insumo({ unidade_compra: 'mL', preco_por_unidade_compra: 1, densidade: 2 });
    expect(calcularCustoInsumo(item(1, 'g'), base)).toBeCloseTo(0.5, 10);
  });

  it('volume para massa usa a densidade', () => {
    // 1 mL de densidade 2 g/mL pesa 2 g.
    const base = insumo({ unidade_compra: 'g', preco_por_unidade_compra: 1, densidade: 2 });
    expect(calcularCustoInsumo(item(1, 'mL'), base)).toBeCloseTo(2, 10);
  });

  it('sem densidade, recusa em vez de chutar', () => {
    // Converter mL para g sem densidade seria inventar a massa.
    const base = insumo({ unidade_compra: 'g', preco_por_unidade_compra: 1 });
    expect(() => calcularCustoInsumo(item(1, 'mL'), base)).toThrow(/densidade/i);
  });
});

describe('UI e unidade exigem igualdade', () => {
  it('UI com UI passa', () => {
    const base = insumo({ unidade_compra: 'UI', preco_por_unidade_compra: 0.0001 });
    expect(calcularCustoInsumo(item(1000, 'UI'), base)).toBeCloseTo(0.1, 10);
  });

  it('UI contra mg recusa, em vez de converter no palpite', () => {
    // Nao existe fator fixo de UI para mg: depende da substancia.
    const base = insumo({ unidade_compra: 'UI', preco_por_unidade_compra: 0.0001 });
    expect(() => calcularCustoInsumo(item(1, 'mg'), base)).toThrow();
  });
});
