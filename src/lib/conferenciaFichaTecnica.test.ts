import { describe, expect, it } from 'vitest';
import {
  aplicarCorrecoes,
  chaveDoNome,
  conferirFormula,
  correcoesDaConferencia,
  fichaDaFormula,
  quantidadeEmMg,
  semelhanca,
  tokens,
  type ItemDaFormula,
} from './conferenciaFichaTecnica';
import { FICHAS_TECNICAS_2026, type FichaTecnica } from './fichasTecnicas2026';

const ficha = (nome: string): FichaTecnica => {
  const f = FICHAS_TECNICAS_2026.find((x) => x.nome === nome);
  if (!f) throw new Error(`ficha ${nome} nao existe`);
  return f;
};

const item = (nome: string, qtd: number, unidade = 'mg'): ItemDaFormula => ({
  insumo_id: `i-${nome}`,
  nome_insumo_snapshot: nome,
  qtd_informada: qtd,
  unidade_informada: unidade,
});

describe('as 30 fichas estao carregadas e inteiras', () => {
  it('sao 30 produtos e 307 constituintes', () => {
    expect(FICHAS_TECNICAS_2026).toHaveLength(30);
    const total = FICHAS_TECNICAS_2026.reduce((a, f) => a + f.constituintes.length, 0);
    expect(total).toBe(307);
  });

  it('os numeros vieram como texto, sem passar por float', () => {
    // Guardar '0.0201' como `Number` no arquivo gerado seria confiar no
    // binario para um valor que o papel traz em decimal.
    const d3 = ficha('MULTIVITAMÍNICO').constituintes
      .find((c) => /colecalciferol/i.test(c.constituinte));
    expect(typeof d3?.declaradoMg).toBe('string');
    expect(d3?.declaradoMg).toBe('0.0201');
  });

  it('BIOPRINCESS confere com o papel', () => {
    const f = ficha('BIOPRINCESS');
    expect(f.porcao).toBe('1 g (2 cápsulas)');
    expect(f.porcaoMg).toBe('1000');
    expect(f.constituintes).toHaveLength(21);
    const vitC = f.constituintes.find((c) => c.constituinte.startsWith('Vitamina C'));
    expect(vitC?.declaradoMg).toBe('404.5');
    expect(vitC?.pesadoMg).toBe('406.533');
    const zinco = f.constituintes.find((c) => c.constituinte.startsWith('Zinco'));
    expect(zinco?.declaradoMg).toBe('21.638');
    expect(zinco?.pesadoMg).toBe('108.19');
  });

  it('METABOLIC COMPLEX aparece duas vezes, em 30 e em 60 capsulas', () => {
    const iguais = FICHAS_TECNICAS_2026.filter((f) => f.nome === 'METABOLIC COMPLEX');
    expect(iguais).toHaveLength(2);
    expect(iguais.map((f) => f.porcaoMg).sort()).toEqual(['1000', '500.0']);
  });
});

describe('tokens e semelhanca de nome', () => {
  it('ignora acento, caixa e palavra vazia', () => {
    expect(chaveDoNome('Vitamina C (ácido ascórbico)')).toBe(chaveDoNome('VITAMINA C ACIDO ASCORBICO'));
    expect([...tokens('Zinco (de bisglicinato de zinco)')].sort()).toEqual(['bisglicinato', 'zinco']);
  });

  it('casa o nutriente da ficha com o sal do cadastro', () => {
    // O caso real: a ficha diz o nutriente, o cadastro diz o que se compra.
    expect(semelhanca('Zinco (de bisglicinato de zinco)', 'Bisglicinato de Zinco')).toBe(1);
  });

  it('NAO casa vitaminas diferentes', () => {
    // O pior erro possivel: trocar a dose de uma vitamina pela de outra.
    expect(semelhanca('Vitamina B6', 'Vitamina B12')).toBeLessThan(0.6);
    expect(semelhanca('Vitamina B6 (cloridrato de piridoxina)', 'Vitamina B12 (metilcobalamina)'))
      .toBeLessThan(0.6);
    expect(semelhanca('Vitamina D3', 'Vitamina D2')).toBeLessThan(0.6);
  });

  it('nome vazio nao casa com nada', () => {
    expect(semelhanca('', 'Zinco')).toBe(0);
    expect(semelhanca(null, undefined)).toBe(0);
  });
});

describe('conferencia: o que bate e o que nao bate', () => {
  it('formula igual a ficha nao tem pendencia', () => {
    const f = ficha('CAFEÍNA');
    const itens = f.constituintes.map((c) => item(c.constituinte, Number(c.declaradoMg)));
    const r = conferirFormula(itens, f);
    expect(r.bate).toBe(true);
    expect(r.resumo.confere).toBe(f.constituintes.length);
  });

  it('acusa miligramagem diferente, com o tamanho da diferenca', () => {
    const f = ficha('BIOPRINCESS');
    const itens = f.constituintes.map((c) =>
      c.constituinte.startsWith('Vitamina C')
        ? item(c.constituinte, 400)              // ficha pede 404,5
        : item(c.constituinte, Number(c.declaradoMg)),
    );
    const r = conferirFormula(itens, f);
    expect(r.bate).toBe(false);
    expect(r.resumo.quantidade_difere).toBe(1);
    const linha = r.linhas.find((l) => l.situacao === 'quantidade_difere');
    expect(linha?.declaradoMg).toBe(404.5);
    expect(linha?.atualMg).toBe(400);
    expect(linha?.diferencaMg).toBeCloseTo(-4.5, 10);
  });

  it('converte a unidade antes de comparar', () => {
    // 404,5 mg escritos como 404500 mcg sao a MESMA dose: nao e' divergencia.
    const f = ficha('BIOPRINCESS');
    const itens = f.constituintes.map((c) =>
      c.constituinte.startsWith('Vitamina C')
        ? item(c.constituinte, 404500, 'mcg')
        : item(c.constituinte, Number(c.declaradoMg)),
    );
    const r = conferirFormula(itens, f);
    expect(r.resumo.quantidade_difere).toBe(0);
    expect(r.bate).toBe(true);
  });

  it('acusa insumo que a ficha pede e a formula nao tem', () => {
    const f = ficha('CAFEÍNA');
    const itens = f.constituintes.slice(1).map((c) => item(c.constituinte, Number(c.declaradoMg)));
    const r = conferirFormula(itens, f);
    expect(r.resumo.falta_na_formula).toBe(1);
  });

  it('acusa insumo que a formula tem e a ficha nao pede', () => {
    const f = ficha('CAFEÍNA');
    const itens = [
      ...f.constituintes.map((c) => item(c.constituinte, Number(c.declaradoMg))),
      item('Corante Vermelho 40', 5),
    ];
    const r = conferirFormula(itens, f);
    expect(r.resumo.sobra_na_formula).toBe(1);
    expect(r.linhas.find((l) => l.situacao === 'sobra_na_formula')?.nomeNaFormula)
      .toBe('Corante Vermelho 40');
  });

  it('excipiente nao conta como sobra', () => {
    // A calculadora calcula o excipiente; ele nao vem da ficha.
    const f = ficha('CAFEÍNA');
    const itens = [
      ...f.constituintes.map((c) => item(c.constituinte, Number(c.declaradoMg))),
      item('Excipiente q.s.p.', 120),
    ];
    const r = conferirFormula(itens, f);
    expect(r.resumo.sobra_na_formula).toBe(0);
  });

  it('nome que nao casa fica como duvida, nao como palpite', () => {
    const f = ficha('CAFEÍNA');
    const itens = f.constituintes.map(() => item('Alguma Coisa Sem Relacao', 100));
    const r = conferirFormula(itens, f);
    expect(r.resumo.confere).toBe(0);
    expect(r.resumo.quantidade_difere).toBe(0);
  });

  it('um item do cadastro nao responde por dois constituintes', () => {
    // Sem a trava, um cadastro com um nome genérico casaria com varias linhas
    // da ficha e a conferencia diria "tudo certo" faltando insumo.
    const f = ficha('BIOPRINCESS');
    const r = conferirFormula([item('Vitamina C (ácido ascórbico)', 404.5)], f);
    const casados = r.linhas.filter(
      (l) => l.situacao === 'confere' || l.situacao === 'quantidade_difere',
    );
    expect(casados).toHaveLength(1);
    const indices = casados.map((l) => l.indiceNaFormula);
    expect(new Set(indices).size).toBe(indices.length);
  });

  it('um item NAO e consumido por dois constituintes parecidos', () => {
    // O invariante que importa, com nomes que casam os dois acima do limite:
    // "Magnesio Quelato" x item = 0,67 e "Magnesio Quelato Bisglicinato" x
    // item = 1,00. Sem a trava de item usado, as duas linhas apontariam para o
    // MESMO item, a conferencia diria que os dois constituintes estao na
    // formula e o insumo que falta de verdade nunca apareceria.
    const fichaFalsa: FichaTecnica = {
      numero: '99',
      nome: 'TESTE',
      apresentacao: 'Cápsulas',
      porcao: '1 g (2 cápsulas)',
      porcaoMg: '1000',
      constituintes: [
        { constituinte: 'Magnésio Quelato', funcao: 'fonte', declaradoMg: '100', pesadoMg: '100', laudo: null },
        { constituinte: 'Magnésio Quelato Bisglicinato', funcao: 'fonte', declaradoMg: '200', pesadoMg: '200', laudo: null },
      ],
    };
    const itens = [item('Magnésio Quelato Bisglicinato', 200)];
    const r = conferirFormula(itens, fichaFalsa);

    const apontamIndice = r.linhas.filter((l) => l.indiceNaFormula === 0);
    expect(apontamIndice).toHaveLength(1);
    // A outra linha fica como pendencia para uma pessoa resolver.
    const pendentes = r.linhas.filter(
      (l) => l.situacao === 'falta_na_formula' || l.situacao === 'nao_casou' || l.situacao === 'ambiguo',
    );
    expect(pendentes).toHaveLength(1);
    expect(r.bate).toBe(false);
  });

  it('formula vazia acusa tudo como faltando', () => {
    const f = ficha('CAFEÍNA');
    const r = conferirFormula([], f);
    expect(r.resumo.falta_na_formula).toBe(f.constituintes.length);
    expect(r.bate).toBe(false);
  });

  it('nao quebra com itens nulos', () => {
    const f = ficha('CAFEÍNA');
    expect(() => conferirFormula(null, f)).not.toThrow();
    expect(() => conferirFormula(undefined, f)).not.toThrow();
  });
});

describe('unidade que nao da para comparar com miligrama', () => {
  it('converte as unidades de massa', () => {
    expect(quantidadeEmMg(404.5, 'mg')).toBe(404.5);
    expect(quantidadeEmMg(0.4045, 'g')).toBe(404.5);
    expect(quantidadeEmMg(404500, 'mcg')).toBe(404.5);
    expect(quantidadeEmMg(1, 'kg')).toBe(1_000_000);
  });

  it('recusa unidade de volume e de contagem', () => {
    // mL -> mg exige densidade, que a ficha nao traz.
    expect(quantidadeEmMg(1, 'mL')).toBeNull();
    expect(quantidadeEmMg(1, 'L')).toBeNull();
    expect(quantidadeEmMg(1000, 'UI')).toBeNull();
    expect(quantidadeEmMg(1, 'unidade')).toBeNull();
    expect(quantidadeEmMg('abc', 'mg')).toBeNull();
  });

  it('gotas em mL viram pendencia, nao "quantidade difere"', () => {
    // SERENA e MORO COMPLEX GOTAS sao os dois produtos liquidos dos 30.
    // Tratar isso como divergencia faria a correcao escrever o numero em
    // miligrama no lugar do volume, multiplicando a dose pela densidade que
    // ninguem conferiu.
    const f = ficha('SERENA');
    const itens = f.constituintes.map((c) => item(c.constituinte, 1, 'mL'));
    const r = conferirFormula(itens, f);
    expect(r.resumo.quantidade_difere).toBe(0);
    expect(r.resumo.unidade_incomparavel).toBeGreaterThan(0);
    expect(r.bate).toBe(false);
    // E a correcao nao toca nelas.
    expect(correcoesDaConferencia(r)).toEqual([]);
  });
});

describe('a correcao mexe so no que casou', () => {
  it('corrige a quantidade e deixa a unidade em mg', () => {
    const f = ficha('BIOPRINCESS');
    const itens = f.constituintes.map((c) =>
      c.constituinte.startsWith('Zinco')
        ? item(c.constituinte, 108.19)          // estava o PESADO
        : item(c.constituinte, Number(c.declaradoMg)),
    );
    const r = conferirFormula(itens, f);
    const correcoes = correcoesDaConferencia(r);
    expect(correcoes).toHaveLength(1);
    expect(correcoes[0]).toMatchObject({ deMg: 108.19, paraMg: 21.638 });

    const corrigidos = aplicarCorrecoes(itens, correcoes);
    const zinco = corrigidos.find((i) => /zinco/i.test(i.nome_insumo_snapshot ?? ''));
    expect(zinco?.qtd_informada).toBe(21.638);
    expect(zinco?.unidade_informada).toBe('mg');
  });

  it('grava mg mesmo quando o item estava em mcg', () => {
    // Manter 'mcg' e escrever o numero em mg multiplicaria a dose por mil.
    const f = ficha('BIOPRINCESS');
    const itens = f.constituintes.map((c) =>
      c.constituinte.startsWith('Zinco')
        ? item(c.constituinte, 1, 'mcg')
        : item(c.constituinte, Number(c.declaradoMg)),
    );
    const corrigidos = aplicarCorrecoes(itens, correcoesDaConferencia(conferirFormula(itens, f)));
    const zinco = corrigidos.find((i) => /zinco/i.test(i.nome_insumo_snapshot ?? ''));
    expect(zinco?.unidade_informada).toBe('mg');
    expect(zinco?.qtd_informada).toBe(21.638);
  });

  it('nao inventa item para o que falta nem apaga o que sobra', () => {
    const f = ficha('CAFEÍNA');
    const itens = [item('Corante Vermelho 40', 5)];
    const r = conferirFormula(itens, f);
    const corrigidos = aplicarCorrecoes(itens, correcoesDaConferencia(r));
    expect(corrigidos).toHaveLength(1);
    expect(corrigidos[0].nome_insumo_snapshot).toBe('Corante Vermelho 40');
  });

  it('sem correcao, devolve a mesma lista', () => {
    const f = ficha('CAFEÍNA');
    const itens = f.constituintes.map((c) => item(c.constituinte, Number(c.declaradoMg)));
    expect(aplicarCorrecoes(itens, [])).toBe(itens);
  });

  it('nao modifica a lista que recebeu', () => {
    const f = ficha('BIOPRINCESS');
    const itens = f.constituintes.map((c) =>
      c.constituinte.startsWith('Zinco') ? item(c.constituinte, 999) : item(c.constituinte, Number(c.declaradoMg)),
    );
    const antes = itens.map((i) => i.qtd_informada);
    aplicarCorrecoes(itens, correcoesDaConferencia(conferirFormula(itens, f)));
    expect(itens.map((i) => i.qtd_informada)).toEqual(antes);
  });
});

describe('achar a ficha de uma formula pelo nome', () => {
  it('acha pelo nome exato', () => {
    expect(fichaDaFormula('BIOPRINCESS', FICHAS_TECNICAS_2026)?.numero).toBe('01');
    expect(fichaDaFormula('bioprincess', FICHAS_TECNICAS_2026)?.numero).toBe('01');
  });

  it('recusa quando duas fichas tem o mesmo nome', () => {
    // METABOLIC COMPLEX existe em 30 e em 60 capsulas, com porcoes de 500 e
    // 1000 mg. Escolher no palpite trocaria uma formula pela outra.
    expect(fichaDaFormula('METABOLIC COMPLEX', FICHAS_TECNICAS_2026)).toBeNull();
  });

  it('recusa nome que nao corresponde a nada', () => {
    expect(fichaDaFormula('Whey Protein Baunilha', FICHAS_TECNICAS_2026)).toBeNull();
    expect(fichaDaFormula('', FICHAS_TECNICAS_2026)).toBeNull();
    expect(fichaDaFormula(null, FICHAS_TECNICAS_2026)).toBeNull();
  });

  it('nao confunde os dois pre-treinos', () => {
    // 'PRÉ-TREINO' e 'PRÉ-TREINO COM CREATINA' sao produtos diferentes.
    const semCreatina = fichaDaFormula('PRÉ-TREINO', FICHAS_TECNICAS_2026);
    expect(semCreatina?.nome).toBe('PRÉ-TREINO');
    const comCreatina = fichaDaFormula('PRÉ-TREINO COM CREATINA', FICHAS_TECNICAS_2026);
    expect(comCreatina?.nome).toBe('PRÉ-TREINO COM CREATINA');
  });

  it('nao confunde os dois produtos de calcio', () => {
    expect(fichaDaFormula('CÁLCIO + D3', FICHAS_TECNICAS_2026)?.nome).toBe('CÁLCIO + D3');
    expect(fichaDaFormula('CÁLCIO + MAGNÉSIO + D3', FICHAS_TECNICAS_2026)?.nome)
      .toBe('CÁLCIO + MAGNÉSIO + D3');
  });
});
