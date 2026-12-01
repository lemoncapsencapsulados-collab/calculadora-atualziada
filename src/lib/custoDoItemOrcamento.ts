/**
 * O custo de producao de cada item de um orcamento.
 *
 * O Passo 2 ("Custos de Producao") mostra a margem de lucro item por item, e
 * para isso precisa do custo unitario -- que NAO fica gravado no orcamento. O
 * orcamento guarda so' o `precificacao_id`; o custo vive na precificacao.
 *
 * Quem adicionava itens pelo seletor montava esse mapa na hora de adicionar.
 * Quem ABRIA um orcamento salvo para editar nao montava nada: o mapa ficava
 * vazio e, sem custo em memoria, nada de margem aparecia no Passo 2 --
 * nem o selo da margem atual, nem a previa ao digitar um preco novo. Pior, a
 * trava que impede fechar com preco abaixo do minimo passava batido, porque
 * ela compara margem com o minimo e nao tinha margem para comparar.
 *
 * Este modulo e' a conta que faltava: dado o que esta' na tela e as
 * precificacoes carregadas, devolve o mapa completo.
 */

import { ehCatalogo2026 } from './linhaProduto';

/** Custo e preco de tabela de uma precificacao, do jeito que a tela usa. */
export interface PrecoAuxDoItem {
  /** Custo de producao por pote, da precificacao. */
  custoUnit: number;
  /** Preco de venda gravado na precificacao (a tabela). */
  precoOriginal: number;
  /** Item do CATALOGO 2026: o preco muda por faixa de volume. */
  escadaDeVolume: boolean;
}

/** So' o que este modulo le' de um item -- nao o `ItemProducao` inteiro. */
export interface ItemComPrecificacao {
  precificacao_id?: string | null;
}

/** So' o que este modulo le' de uma precificacao. */
export interface PrecificacaoComCusto {
  id?: string | null;
  /** PostgREST devolve numeric como string; por isso o `number | string`. */
  total_custos_producao?: number | string | null;
  preco_venda?: number | string | null;
  formulas?: { cliente?: string | null } | null;
}

/**
 * Completa o mapa de custos com os itens que ainda nao tem entrada.
 *
 * Preenche so' o que falta, de proposito: item adicionado pelo seletor ja'
 * entrou com o aux certo, e sobrescrever trocaria o `precoOriginal` de um item
 * do CATALOGO 2026 -- que e' o preco de tabela de onde a escada de volume
 * parte.
 *
 * Devolve o MESMO objeto recebido quando nao ha nada a acrescentar. Isso
 * importa: quem chama isto de dentro de um `useEffect` com `setState` entraria
 * em loop de render se recebesse um objeto novo a cada passada.
 *
 * Precificacao que nao esta' na lista (apagada depois do orcamento ser salvo)
 * fica de fora em silencio: sem custo, a tela nao mostra margem nenhuma para o
 * item, que e' melhor do que mostrar margem calculada sobre custo zero -- essa
 * daria 88% em qualquer preco e passaria por otima.
 */
export function completarPrecoAux(
  itens: ItemComPrecificacao[] | null | undefined,
  precificacoes: PrecificacaoComCusto[] | null | undefined,
  atual: Record<string, PrecoAuxDoItem>,
): Record<string, PrecoAuxDoItem> {
  if (!itens?.length || !precificacoes?.length) return atual;

  let proximo = atual;
  for (const item of itens) {
    const id = item?.precificacao_id;
    // Item avulso (digitado na mao) nao tem precificacao, logo nao tem custo
    // conhecido. Continua sem margem, como sempre foi.
    if (!id || proximo[id]) continue;

    const prec = precificacoes.find((p) => p?.id === id);
    if (!prec) continue;

    // Copia na primeira escrita, para preservar a identidade quando nada muda.
    if (proximo === atual) proximo = { ...atual };
    proximo[id] = {
      custoUnit: Number(prec.total_custos_producao) || 0,
      precoOriginal: Number(prec.preco_venda) || 0,
      escadaDeVolume: ehCatalogo2026(prec.formulas?.cliente),
    };
  }
  return proximo;
}
