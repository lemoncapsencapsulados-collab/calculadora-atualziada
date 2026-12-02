import { describe, expect, it } from 'vitest';
import {
  agruparPorPedido,
  ehParcelaAntiga,
  somaDaFatia,
  type ItemComissao,
} from './comissoes';

const parcela = (p: Partial<ItemComissao>): ItemComissao => ({
  pedidoId: 'ped-1',
  numeroPedido: 'PED-001',
  clienteNome: 'Cliente Um',
  clienteDoc: '12.345.678/0001-00',
  consultor: 'Everton Barros',
  metodoPagamento: 'pix',
  tipoVenda: 'nova_venda',
  percentual: 0.05,
  parcelaIndice: 0,
  descricaoParcela: 'Parcela 1',
  dataVencimento: '2026-10-10',
  dataPagamento: null,
  valorBruto: 1000,
  valorLiquido: 1000,
  comissao: 50,
  status: 'pendente',
  pago: false,
  ...p,
});

describe('o que e parcela antiga', () => {
  it('a primeira parcela e do fechamento; as outras sao antigas', () => {
    expect(ehParcelaAntiga(parcela({ parcelaIndice: 0 }))).toBe(false);
    expect(ehParcelaAntiga(parcela({ parcelaIndice: 1 }))).toBe(true);
    expect(ehParcelaAntiga(parcela({ parcelaIndice: 7 }))).toBe(true);
  });
});

describe('agrupamento por pedido', () => {
  it('junta as parcelas do mesmo pedido numa linha', () => {
    const linhas = agruparPorPedido([
      parcela({ parcelaIndice: 1, comissao: 20 }),
      parcela({ parcelaIndice: 2, comissao: 30 }),
    ], 'antigas');
    expect(linhas).toHaveLength(1);
    expect(linhas[0].comissaoNoMes).toBe(50);
    expect(linhas[0].parcelasNoMes).toHaveLength(2);
  });

  it('separa pedidos diferentes', () => {
    const linhas = agruparPorPedido([
      parcela({ pedidoId: 'a', numeroPedido: 'PED-A', parcelaIndice: 1, comissao: 10 }),
      parcela({ pedidoId: 'b', numeroPedido: 'PED-B', parcelaIndice: 1, comissao: 90 }),
    ], 'antigas');
    expect(linhas.map((l) => l.numeroPedido)).toEqual(['PED-B', 'PED-A']);
  });

  it('a fatia "antigas" deixa a primeira parcela de fora', () => {
    const todas = [
      parcela({ parcelaIndice: 0, comissao: 50 }),
      parcela({ parcelaIndice: 1, comissao: 20 }),
    ];
    expect(somaDaFatia(todas, 'antigas')).toBe(20);
    expect(somaDaFatia(todas, 'fechamento')).toBe(50);
    expect(somaDaFatia(todas, 'todas')).toBe(70);
  });

  it('as duas fatias somadas dao o total do mes', () => {
    // O invariante que faz a lupa servir para conferir: nada entra nas duas
    // fatias, e nada fica fora das duas.
    const todas = [
      parcela({ pedidoId: 'a', parcelaIndice: 0, comissao: 13.37 }),
      parcela({ pedidoId: 'a', parcelaIndice: 1, comissao: 13.37 }),
      parcela({ pedidoId: 'b', parcelaIndice: 2, comissao: 0.44 }),
      parcela({ pedidoId: 'c', parcelaIndice: 0, comissao: 1705.45 }),
    ];
    const soma = somaDaFatia(todas, 'antigas') + somaDaFatia(todas, 'fechamento');
    expect(Number(soma.toFixed(2))).toBe(somaDaFatia(todas, 'todas'));
  });

  it('a soma da lupa fecha com a conta que a tabela faz', () => {
    // A tabela acumula `comissaoMesParcelasAntigas` parcela por parcela; a
    // lupa agrupa por pedido e soma as linhas. Os dois caminhos tem de dar o
    // mesmo numero, senao a tela mostra um valor e explica outro.
    const todas = [
      parcela({ pedidoId: 'a', parcelaIndice: 1, comissao: 17.13 }),
      parcela({ pedidoId: 'a', parcelaIndice: 2, comissao: 17.13 }),
      parcela({ pedidoId: 'b', parcelaIndice: 3, comissao: 112.25 }),
      parcela({ pedidoId: 'c', parcelaIndice: 0, comissao: 999 }),
    ];
    const comoATabela = todas
      .filter(ehParcelaAntiga)
      .reduce((a, p) => a + p.comissao, 0);
    expect(somaDaFatia(todas, 'antigas')).toBe(Number(comoATabela.toFixed(2)));
  });

  it('guarda cliente, CNPJ e tipo de venda para o popup mostrar', () => {
    const [l] = agruparPorPedido([
      parcela({ parcelaIndice: 1, tipoVenda: 'recompra', percentual: 0.01 }),
    ], 'antigas');
    expect(l.clienteNome).toBe('Cliente Um');
    expect(l.clienteDoc).toBe('12.345.678/0001-00');
    expect(l.tipoVenda).toBe('recompra');
    expect(l.consultor).toBe('Everton Barros');
  });

  it('lista vazia ou nula nao quebra', () => {
    expect(agruparPorPedido([], 'antigas')).toEqual([]);
    expect(agruparPorPedido(null as never, 'antigas')).toEqual([]);
    expect(somaDaFatia([], 'todas')).toBe(0);
  });
});
