import { describe, expect, it } from 'vitest';
import {
  completarPrecoAux,
  type PrecoAuxDoItem,
  type PrecificacaoComCusto,
} from './custoDoItemOrcamento';

const WHEY: PrecificacaoComCusto = {
  id: 'p-whey',
  total_custos_producao: 6.4,
  preco_venda: 9.46,
  formulas: { cliente: 'Cliente Fulano' },
};

const COLAGENO_2026: PrecificacaoComCusto = {
  id: 'p-colageno',
  total_custos_producao: 7.1,
  preco_venda: 12.9,
  formulas: { cliente: 'CATÁLOGO 2026' },
};

describe('o custo que faltava ao editar um orcamento salvo', () => {
  it('acha o custo do item que veio gravado no orcamento', () => {
    // O defeito: ao abrir um orcamento salvo, o mapa ficava vazio e a margem
    // nao aparecia no Passo 2.
    const aux = completarPrecoAux([{ precificacao_id: 'p-whey' }], [WHEY], {});
    expect(aux['p-whey']).toEqual({
      custoUnit: 6.4,
      precoOriginal: 9.46,
      escadaDeVolume: false,
    });
  });

  it('resolve todos os itens do orcamento, nao so o primeiro', () => {
    const aux = completarPrecoAux(
      [{ precificacao_id: 'p-whey' }, { precificacao_id: 'p-colageno' }],
      [WHEY, COLAGENO_2026],
      {},
    );
    expect(Object.keys(aux).sort()).toEqual(['p-colageno', 'p-whey']);
  });

  it('converte numeric que o PostgREST manda como texto', () => {
    // `numeric` volta string do PostgREST. Sem o Number(), custoUnit viraria
    // "6.40" e a conta da margem daria NaN -- sem margem na tela de novo.
    const aux = completarPrecoAux(
      [{ precificacao_id: 'p-whey' }],
      [{ ...WHEY, total_custos_producao: '6.40', preco_venda: '9.46' }],
      {},
    );
    expect(aux['p-whey'].custoUnit).toBe(6.4);
    expect(aux['p-whey'].precoOriginal).toBe(9.46);
  });
});

describe('a prateleira do item', () => {
  it('marca escada de volume no CATALOGO 2026', () => {
    const aux = completarPrecoAux(
      [{ precificacao_id: 'p-colageno' }],
      [COLAGENO_2026],
      {},
    );
    expect(aux['p-colageno'].escadaDeVolume).toBe(true);
  });

  it('nao marca escada em formula personalizada', () => {
    const aux = completarPrecoAux([{ precificacao_id: 'p-whey' }], [WHEY], {});
    expect(aux['p-whey'].escadaDeVolume).toBe(false);
  });

  it('nao confunde o catalogo legado (White Label) com o 2026', () => {
    // A armadilha documentada em linhaProduto.ts, pelo outro lado: o nome do
    // 2026 CONTEM "catalogo", entao quem usar `ehCatalogo` aqui marca escada de
    // volume no White Label legado tambem. Esse item passaria a ser reprecificado
    // pela tabela do 2026, que nao e' a dele -- preco errado no orcamento.
    const aux = completarPrecoAux(
      [{ precificacao_id: 'legado' }],
      [
        {
          id: 'legado',
          total_custos_producao: 5,
          preco_venda: 8,
          formulas: { cliente: 'Catálogo Lemon' },
        },
      ],
      {},
    );
    expect(aux['legado'].escadaDeVolume).toBe(false);
  });

  it('reconhece o 2026 sem acento e em caixa baixa', () => {
    // O nome e' digitado por gente; a comparacao nao pode depender do acento.
    const aux = completarPrecoAux(
      [{ precificacao_id: 'x' }],
      [{ id: 'x', total_custos_producao: 1, preco_venda: 2, formulas: { cliente: 'catalogo 2026' } }],
      {},
    );
    expect(aux['x'].escadaDeVolume).toBe(true);
  });
});

describe('o que NAO deve ser mexido', () => {
  it('nao sobrescreve entrada que o seletor ja montou', () => {
    // Importa no CATALOGO 2026: o item entra na faixa de 100 potes, com preco
    // diferente do de tabela. Sobrescrever aqui trocaria o `precoOriginal` de
    // onde a escada parte.
    const jaMontado: Record<string, PrecoAuxDoItem> = {
      'p-colageno': { custoUnit: 7.1, precoOriginal: 12.9, escadaDeVolume: true },
    };
    const aux = completarPrecoAux(
      [{ precificacao_id: 'p-colageno' }],
      [{ ...COLAGENO_2026, preco_venda: 99 }],
      jaMontado,
    );
    expect(aux['p-colageno'].precoOriginal).toBe(12.9);
  });

  it('devolve o mesmo objeto quando nao ha nada a acrescentar', () => {
    // Sem isso, o `useEffect` que chama esta funcao entraria em loop de render:
    // objeto novo a cada passada -> setState -> render -> objeto novo.
    const jaMontado: Record<string, PrecoAuxDoItem> = {
      'p-whey': { custoUnit: 6.4, precoOriginal: 9.46, escadaDeVolume: false },
    };
    expect(completarPrecoAux([{ precificacao_id: 'p-whey' }], [WHEY], jaMontado)).toBe(jaMontado);
  });

  it('devolve o mesmo objeto quando as precificacoes ainda nao carregaram', () => {
    // A query das precificacoes termina depois da hidratacao do orcamento.
    const vazio = {};
    expect(completarPrecoAux([{ precificacao_id: 'p-whey' }], [], vazio)).toBe(vazio);
    expect(completarPrecoAux([{ precificacao_id: 'p-whey' }], null, vazio)).toBe(vazio);
    expect(completarPrecoAux([{ precificacao_id: 'p-whey' }], undefined, vazio)).toBe(vazio);
  });

  it('nao muda o objeto que recebeu', () => {
    const jaMontado: Record<string, PrecoAuxDoItem> = {};
    completarPrecoAux([{ precificacao_id: 'p-whey' }], [WHEY], jaMontado);
    expect(jaMontado).toEqual({});
  });
});

describe('item sem custo conhecido continua sem margem', () => {
  it('ignora item avulso, que nao tem precificacao', () => {
    const aux = completarPrecoAux([{}, { precificacao_id: null }], [WHEY], {});
    expect(aux).toEqual({});
  });

  it('ignora precificacao apagada depois de o orcamento ser salvo', () => {
    // Melhor sem margem do que margem sobre custo zero: essa daria ~88% em
    // qualquer preco e passaria por otima na trava do Passo 2.
    const aux = completarPrecoAux([{ precificacao_id: 'p-sumiu' }], [WHEY], {});
    expect(aux['p-sumiu']).toBeUndefined();
  });

  it('nao quebra com lista de itens vazia ou nula', () => {
    expect(completarPrecoAux([], [WHEY], {})).toEqual({});
    expect(completarPrecoAux(null, [WHEY], {})).toEqual({});
    expect(completarPrecoAux(undefined, [WHEY], {})).toEqual({});
  });

  it('registra custo zero como zero, sem inventar valor', () => {
    const aux = completarPrecoAux(
      [{ precificacao_id: 'z' }],
      [{ id: 'z', total_custos_producao: null, preco_venda: 10, formulas: { cliente: 'Fulano' } }],
      {},
    );
    expect(aux['z'].custoUnit).toBe(0);
  });
});
