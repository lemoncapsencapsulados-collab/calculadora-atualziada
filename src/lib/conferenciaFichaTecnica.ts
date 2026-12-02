/**
 * Confere a formula gravada contra a ficha tecnica oficial.
 *
 * A pergunta que esta tela responde: "estao os mesmos insumos, nas mesmas
 * miligramas que a ficha manda?" -- produto por produto, insumo por insumo.
 *
 * A BASE E' A MESMA NOS DOIS LADOS, e isso nao e' coincidencia: a ficha traz a
 * formula POR PORCAO, e `qtd_informada` tambem e' por dose -- e' o que
 * `excipienteDaDoseEmGramas` consome para calcular o excipiente que fecha a
 * capsula (capacidade = unidadesPorDose x 0,5 g). BIOPRINCESS: 2 capsulas por
 * dose, capacidade 1 g, porcao "1 g (2 capsulas)". Conferem. Nenhuma reescala.
 *
 * O CASAMENTO DE NOMES e' o ponto delicado. A ficha escreve o constituinte pelo
 * nutriente ("Zinco (de bisglicinato de zinco)") e o cadastro guarda o insumo
 * comprado ("Bisglicinato de Zinco"). Casar por igualdade perderia quase tudo;
 * casar por "contem" juntaria coisas diferentes -- "Vitamina B6" com "Vitamina
 * B12" seria o pior caso, porque trocaria a dose de uma pela da outra sem
 * ninguem ver.
 *
 * Por isso aqui so' casa o que e' seguro, e o resto vira `nao_casou` para
 * alguem decidir na tela. Preferir a duvida explicita ao palpite silencioso e'
 * a unica postura defensavel quando o erro vai para o rotulo de um suplemento.
 */

import type { FichaTecnica } from './fichasTecnicas2026';

/**
 * Quantidade em miligrama, ou `null` quando a unidade nao e' de massa.
 *
 * Os fatores sao os mesmos do `toBase` de `unitConversion`, que calcula o
 * custo -- se divergirem, a conferencia diria que a dose esta' certa enquanto
 * o custo usa outro numero.
 *
 * `mL`, `L`, `UI` e `unidade` devolvem `null` DE PROPOSITO. A ficha fala em
 * miligrama, e converter mililitro para miligrama exige a densidade, que a
 * ficha nao traz. Dois dos 30 produtos sao gotas (SERENA e MORO COMPLEX
 * GOTAS): chutar a densidade neles seria inventar a dose.
 */
export function quantidadeEmMg(qtd: unknown, unidade: unknown): number | null {
  const q = Number(qtd);
  if (!Number.isFinite(q)) return null;
  switch (String(unidade ?? '').trim()) {
    case 'mg': return q;
    case 'g': return q * 1000;
    case 'kg': return q * 1_000_000;
    case 'mcg': return q / 1000;
    default: return null;
  }
}

/** Palavras que nao distinguem um insumo de outro. */
const VAZIAS = new Set([
  'de', 'do', 'da', 'dos', 'das', 'em', 'com', 'e', 'a', 'o', 'as', 'os',
  'fonte', 'substancia', 'bioativa', 'pura', 'puro', '100', 'ph',
]);

/** Sem acento, minusculo, so' palavras que distinguem. */
export function tokens(nome: unknown): Set<string> {
  const limpo = String(nome ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return new Set(limpo.split(' ').filter((t) => t && !VAZIAS.has(t)));
}

/** Nome reduzido ao essencial, para comparar igualdade. */
export function chaveDoNome(nome: unknown): string {
  return [...tokens(nome)].sort().join(' ');
}

/**
 * Quanto dois nomes se parecem, de 0 a 1 (Jaccard dos tokens).
 *
 * Jaccard e nao "contem": "Vitamina B6" e "Vitamina B12" compartilham
 * "vitamina" e dao 0,33, longe do limite -- enquanto um teste de "contem"
 * casaria "B6" dentro de "B6 cloridrato" E "Vitamina B12" dentro de
 * "Vitamina B12 metilcobalamina", misturando as duas.
 */
export function semelhanca(a: unknown, b: unknown): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let comuns = 0;
  for (const t of ta) if (tb.has(t)) comuns++;
  const uniao = ta.size + tb.size - comuns;
  return uniao === 0 ? 0 : comuns / uniao;
}

/** Acima disto, o casamento e' considerado seguro o bastante. */
export const LIMITE_SEMELHANCA = 0.6;
/** Dois candidatos mais proximos que isto entre si = ambiguidade. */
export const MARGEM_AMBIGUIDADE = 0.12;

export interface ItemDaFormula {
  insumo_id?: string;
  nome_insumo_snapshot?: string;
  qtd_informada?: number;
  unidade_informada?: string;
  custo_calculado?: number;
}

export type Situacao =
  /** Mesmo insumo, mesma miligramagem. Nada a fazer. */
  | 'confere'
  /** Mesmo insumo, miligramagem diferente da ficha. */
  | 'quantidade_difere'
  /** A ficha pede e a formula nao tem. */
  | 'falta_na_formula'
  /** A formula tem e a ficha nao pede. */
  | 'sobra_na_formula'
  /** Nome da ficha nao casou com nenhum item com seguranca. */
  | 'nao_casou'
  /** Casou com mais de um item quase igual: so' uma pessoa resolve. */
  | 'ambiguo'
  /**
   * Casou, mas a quantidade esta' numa unidade que nao da' para comparar com
   * miligrama -- gotas em mL, por exemplo. Precisa da densidade, que a ficha
   * nao traz.
   */
  | 'unidade_incomparavel';

export interface LinhaConferencia {
  situacao: Situacao;
  /** Nome na ficha, quando a linha vem da ficha. */
  constituinte: string | null;
  /** Nome no cadastro, quando a linha casou ou sobra. */
  nomeNaFormula: string | null;
  /** Indice do item em `formulas.itens`, para a correcao saber onde escrever. */
  indiceNaFormula: number | null;
  /** O que a ficha manda, em mg (coluna Declarado). */
  declaradoMg: number | null;
  /** O que a ficha registra como pesado, em mg. Informativo. */
  pesadoMg: number | null;
  /** O que a formula tem hoje, convertido para mg. */
  atualMg: number | null;
  /** atualMg - declaradoMg. */
  diferencaMg: number | null;
  /** Candidatos quando ficou ambiguo. */
  candidatos?: { nome: string; indice: number; semelhanca: number }[];
}

export interface Conferencia {
  ficha: FichaTecnica;
  linhas: LinhaConferencia[];
  /** Nenhuma pendencia: todos os constituintes conferem e nada sobra. */
  bate: boolean;
  resumo: Record<Situacao, number>;
}

/** Tolerancia de comparacao: o papel tem 6 casas, nao faz sentido exigir mais. */
const TOLERANCIA_MG = 1e-9;

const paraMg = (item: ItemDaFormula): number | null =>
  quantidadeEmMg(item?.qtd_informada, item?.unidade_informada ?? 'mg');

/**
 * Confere uma formula contra a ficha dela.
 *
 * Casa cada constituinte da ficha com no maximo um item da formula, e nunca o
 * mesmo item com dois constituintes -- sem isso, um cadastro com dois nomes
 * parecidos faria o mesmo item responder por duas linhas e a conferencia
 * diria que esta tudo certo com metade dos insumos faltando.
 */
export function conferirFormula(
  itens: ItemDaFormula[] | null | undefined,
  ficha: FichaTecnica,
): Conferencia {
  const lista = Array.isArray(itens) ? itens : [];
  const linhas: LinhaConferencia[] = [];
  const usados = new Set<number>();

  for (const c of ficha.constituintes) {
    const declaradoMg = Number(c.declaradoMg);
    const pesadoMg = c.pesadoMg === null ? null : Number(c.pesadoMg);

    // Candidatos ainda nao usados, ordenados pela semelhanca.
    const pontuados = lista
      .map((item, indice) => ({
        indice,
        nome: String(item.nome_insumo_snapshot ?? ''),
        item,
        pontos: semelhanca(c.constituinte, item.nome_insumo_snapshot),
      }))
      .filter((x) => !usados.has(x.indice) && x.pontos > 0)
      .sort((a, b) => b.pontos - a.pontos);

    const melhor = pontuados[0];
    const segundo = pontuados[1];

    if (!melhor || melhor.pontos < LIMITE_SEMELHANCA) {
      // A ficha pede e nada no cadastro se parece: ou falta mesmo, ou o nome
      // no cadastro e' outro. As duas coisas precisam de uma pessoa, e sao
      // distinguidas pela existencia de algum candidato fraco.
      linhas.push({
        situacao: melhor ? 'nao_casou' : 'falta_na_formula',
        constituinte: c.constituinte,
        nomeNaFormula: null,
        indiceNaFormula: null,
        declaradoMg,
        pesadoMg,
        atualMg: null,
        diferencaMg: null,
        candidatos: melhor
          ? pontuados.slice(0, 3).map((x) => ({ nome: x.nome, indice: x.indice, semelhanca: x.pontos }))
          : undefined,
      });
      continue;
    }

    if (segundo && melhor.pontos - segundo.pontos < MARGEM_AMBIGUIDADE) {
      linhas.push({
        situacao: 'ambiguo',
        constituinte: c.constituinte,
        nomeNaFormula: null,
        indiceNaFormula: null,
        declaradoMg,
        pesadoMg,
        atualMg: null,
        diferencaMg: null,
        candidatos: pontuados.slice(0, 3).map((x) => ({ nome: x.nome, indice: x.indice, semelhanca: x.pontos })),
      });
      continue;
    }

    usados.add(melhor.indice);
    const atualMg = paraMg(melhor.item);
    const diferencaMg = atualMg === null ? null : atualMg - declaradoMg;
    linhas.push({
      // Nao dar para ler a quantidade NAO e' a quantidade estar diferente:
      // misturar as duas faria a correcao reescrever a dose de um liquido com
      // o numero em miligrama da ficha, multiplicando-a pela densidade que
      // ninguem conferiu.
      situacao:
        atualMg === null
          ? 'unidade_incomparavel'
          : Math.abs(diferencaMg as number) <= TOLERANCIA_MG
            ? 'confere'
            : 'quantidade_difere',
      constituinte: c.constituinte,
      nomeNaFormula: melhor.nome,
      indiceNaFormula: melhor.indice,
      declaradoMg,
      pesadoMg,
      atualMg,
      diferencaMg,
    });
  }

  // Sobras: item da formula que nenhum constituinte reclamou.
  lista.forEach((item, indice) => {
    if (usados.has(indice)) return;
    const nome = String(item.nome_insumo_snapshot ?? '');
    // Excipiente nao e' sobra: a calculadora o calcula, nao e' da ficha.
    if (/excipiente/i.test(nome)) return;
    linhas.push({
      situacao: 'sobra_na_formula',
      constituinte: null,
      nomeNaFormula: nome,
      indiceNaFormula: indice,
      declaradoMg: null,
      pesadoMg: null,
      atualMg: paraMg(item),
      diferencaMg: null,
    });
  });

  const resumo: Record<Situacao, number> = {
    confere: 0, quantidade_difere: 0, falta_na_formula: 0,
    sobra_na_formula: 0, nao_casou: 0, ambiguo: 0, unidade_incomparavel: 0,
  };
  for (const l of linhas) resumo[l.situacao]++;

  return {
    ficha,
    linhas,
    bate: linhas.every((l) => l.situacao === 'confere'),
    resumo,
  };
}

/**
 * A correcao a aplicar: so' as quantidades que ja' casaram.
 *
 * `falta_na_formula`, `nao_casou`, `ambiguo` e `sobra_na_formula` ficam de
 * fora de proposito -- mexer nelas seria adivinhar qual insumo do cadastro
 * corresponde a qual linha da ficha, e errar isso troca a dose de um
 * nutriente pela de outro.
 */
export interface CorrecaoDeItem {
  indiceNaFormula: number;
  nomeNaFormula: string;
  constituinte: string;
  deMg: number;
  paraMg: number;
}

export function correcoesDaConferencia(c: Conferencia): CorrecaoDeItem[] {
  return c.linhas
    .filter((l) => l.situacao === 'quantidade_difere' && l.indiceNaFormula !== null)
    .map((l) => ({
      indiceNaFormula: l.indiceNaFormula as number,
      nomeNaFormula: l.nomeNaFormula ?? '',
      constituinte: l.constituinte ?? '',
      deMg: l.atualMg ?? 0,
      paraMg: l.declaradoMg ?? 0,
    }));
}

/**
 * Aplica as correcoes nos itens, devolvendo uma lista nova.
 *
 * Grava em MILIGRAMA e troca a unidade do item para 'mg', porque e' a unidade
 * da ficha: manter 'mcg' e escrever o numero em mg multiplicaria a dose por
 * mil. A quantidade vai como esta' no papel, sem arredondar -- a ficha tem no
 * maximo 6 casas decimais e um `double` guarda isso exato.
 */
export function aplicarCorrecoes<T extends ItemDaFormula>(
  itens: T[],
  correcoes: CorrecaoDeItem[],
): T[] {
  if (!correcoes.length) return itens;
  const porIndice = new Map(correcoes.map((c) => [c.indiceNaFormula, c]));
  return itens.map((item, i) => {
    const c = porIndice.get(i);
    if (!c) return item;
    return { ...item, qtd_informada: c.paraMg, unidade_informada: 'mg' };
  });
}

/** Acha a ficha de uma formula pelo nome. `null` quando nao da' para ter certeza. */
export function fichaDaFormula(
  nomeFormula: unknown,
  fichas: FichaTecnica[],
): FichaTecnica | null {
  const chave = chaveDoNome(nomeFormula);
  if (!chave) return null;
  const exatas = fichas.filter((f) => chaveDoNome(f.nome) === chave);
  // Duas fichas com o mesmo nome existem de verdade: METABOLIC COMPLEX vem em
  // 30 e em 60 capsulas. Sem a apresentacao nao da' para escolher, e escolher
  // errado troca a formula de 500 mg pela de 1000 mg.
  if (exatas.length === 1) return exatas[0];
  if (exatas.length > 1) return null;
  const pontuadas = fichas
    .map((f) => ({ f, pontos: semelhanca(nomeFormula, f.nome) }))
    .sort((a, b) => b.pontos - a.pontos);
  const melhor = pontuadas[0];
  const segundo = pontuadas[1];
  if (!melhor || melhor.pontos < LIMITE_SEMELHANCA) return null;
  if (segundo && melhor.pontos - segundo.pontos < MARGEM_AMBIGUIDADE) return null;
  return melhor.f;
}
