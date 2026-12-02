/**
 * Dados da Apuracao de Comissionamento.
 *
 * As vendas e os recebimentos vem juntos numa consulta so': a comissao de um
 * mes depende de recebimento de venda fechada em QUALQUER mes anterior -- a
 * parcela de maio que cai em outubro gera comissao em outubro. Buscar "as
 * vendas do mes" deixaria essa comissao de fora, que e' exatamente o erro que
 * a planilha comete (R$ 108,68 do PHILIPPO nunca pagos ao Everton).
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import {
  apurarVendedorNoMes,
  comissaoDaVendaPorMes,
  type ApuracaoVendedor,
  type Percentuais,
} from '@/lib/comissaoVendas';
import { arredondarReais } from '@/lib/utils';

/*
 * Os tipos gerados do Supabase (`integrations/supabase/types.ts`) sao gerados a
 * partir do banco, e as tabelas de comissionamento so' existem depois de a
 * migration 20261202120000 ser aplicada. Ate' la', `from('comissao_vendas')`
 * nao compila. Mesmo padrao de TABELA_INSTANCIAS em useZapVendas.ts: constante
 * com `as any`, para trocar por nome tipado quando os tipos forem regerados.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
const TABELA_VENDEDORES = 'comissao_vendedores' as any;
const TABELA_VENDAS = 'comissao_vendas' as any;
const TABELA_RECEBIMENTOS = 'comissao_recebimentos' as any;
const TABELA_FECHAMENTOS = 'comissao_fechamentos' as any;
/* eslint-enable @typescript-eslint/no-explicit-any */

export const CHAVE_VENDEDORES = 'comissao-vendedores';
export const CHAVE_VENDAS = 'comissao-vendas';

export interface Vendedor {
  id: string;
  nome: string;
  apelidos: string[];
  fixo_mensal: number;
  percentual_nova_venda: number;
  percentual_recompra: number;
  ativo: boolean;
  observacao: string | null;
}

export interface Recebimento {
  id: string;
  venda_id: string;
  competencia: string;
  data_prevista: string | null;
  valor: number;
  forma: string;
  previsto: boolean;
  observacao: string | null;
}

export interface Venda {
  id: string;
  pedido: string | null;
  cliente_nome: string;
  cnpj: string | null;
  vendedor_id: string;
  data_pagamento: string | null;
  competencia: string;
  valor_total: number;
  valor_nova_venda: number;
  valor_recompra: number;
  canal: string;
  observacao: string | null;
  comissao_recebimentos: Recebimento[];
}

export interface Fechamento {
  id: string;
  vendedor_id: string;
  competencia: string;
  fixo: number;
  saldo_anterior: number;
  ajuste: number;
  ajuste_motivo: string | null;
  comissao: number;
  total: number;
  pago_em: string | null;
  observacao: string | null;
}

/** 'YYYY-MM' -> 'YYYY-MM-01', que e' como a competencia e' gravada. */
export const primeiroDia = (mes: string) => `${mes}-01`;
/** 'YYYY-MM-01' -> 'YYYY-MM'. */
export const mesDaCompetencia = (data: string) => String(data || '').slice(0, 7);

export function useVendedores() {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: [CHAVE_VENDEDORES],
    queryFn: async (): Promise<Vendedor[]> => {
      const { data, error } = await supabase
        .from(TABELA_VENDEDORES)
        .select('*')
        .order('nome');
      if (error) throw error;
      return ((data || []) as unknown as Record<string, unknown>[]).map((v) => ({
        id: String(v.id),
        nome: String(v.nome),
        apelidos: (v.apelidos as string[]) || [],
        fixo_mensal: Number(v.fixo_mensal) || 0,
        percentual_nova_venda: Number(v.percentual_nova_venda) || 0.05,
        percentual_recompra: Number(v.percentual_recompra) || 0.01,
        ativo: v.ativo !== false,
        observacao: (v.observacao as string) ?? null,
      }));
    },
  });

  const salvar = useMutation({
    mutationFn: async (v: Partial<Vendedor> & { nome: string }) => {
      const payload = {
        nome: v.nome,
        apelidos: v.apelidos ?? [],
        fixo_mensal: v.fixo_mensal ?? 0,
        percentual_nova_venda: v.percentual_nova_venda ?? 0.05,
        percentual_recompra: v.percentual_recompra ?? 0.01,
        ativo: v.ativo ?? true,
        observacao: v.observacao ?? null,
      };
      const { data, error } = v.id
        ? await supabase.from(TABELA_VENDEDORES).update(payload).eq('id', v.id).select().single()
        : await supabase.from(TABELA_VENDEDORES).insert(payload).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [CHAVE_VENDEDORES] }),
  });

  return { vendedores: query.data || [], carregando: query.isLoading, erro: query.error, salvar };
}

/**
 * Todas as vendas com seus recebimentos.
 *
 * Sem filtro de mes, de proposito -- ver o comentario do topo. Sao 113 vendas
 * em oito meses; quando isso virar milhares, o filtro certo e' por ANO, nunca
 * por mes de competencia da venda.
 */
export function useVendas(ano?: number) {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: [CHAVE_VENDAS, ano ?? 'tudo'],
    queryFn: async (): Promise<Venda[]> => {
      let q = supabase
        .from(TABELA_VENDAS)
        .select('*, comissao_recebimentos(*)')
        .order('data_pagamento', { ascending: false, nullsFirst: false });
      if (ano) {
        q = q.gte('competencia', `${ano}-01-01`).lte('competencia', `${ano}-12-31`);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data || []) as unknown as Venda[];
    },
  });

  const invalidar = () => {
    qc.invalidateQueries({ queryKey: [CHAVE_VENDAS] });
  };

  const salvarVenda = useMutation({
    mutationFn: async (v: Partial<Venda> & { cliente_nome: string; vendedor_id: string }) => {
      const payload = {
        pedido: v.pedido ?? null,
        cliente_nome: v.cliente_nome,
        cnpj: v.cnpj ?? null,
        vendedor_id: v.vendedor_id,
        data_pagamento: v.data_pagamento ?? null,
        competencia: v.competencia,
        valor_total: v.valor_total ?? 0,
        valor_nova_venda: v.valor_nova_venda ?? 0,
        valor_recompra: v.valor_recompra ?? 0,
        canal: v.canal ?? 'direto',
        observacao: v.observacao ?? null,
      };
      const { data, error } = v.id
        ? await supabase.from(TABELA_VENDAS).update(payload).eq('id', v.id).select().single()
        : await supabase.from(TABELA_VENDAS).insert(payload).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: invalidar,
  });

  const excluirVenda = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from(TABELA_VENDAS).delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidar,
  });

  const salvarRecebimento = useMutation({
    mutationFn: async (r: Partial<Recebimento> & { venda_id: string; competencia: string; valor: number }) => {
      const payload = {
        venda_id: r.venda_id,
        competencia: r.competencia,
        data_prevista: r.data_prevista ?? null,
        valor: r.valor,
        forma: r.forma ?? 'pix',
        previsto: r.previsto ?? false,
        observacao: r.observacao ?? null,
      };
      const { data, error } = r.id
        ? await supabase.from(TABELA_RECEBIMENTOS).update(payload).eq('id', r.id).select().single()
        : await supabase.from(TABELA_RECEBIMENTOS).insert(payload).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: invalidar,
  });

  const excluirRecebimento = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from(TABELA_RECEBIMENTOS).delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: invalidar,
  });

  return {
    vendas: query.data || [],
    carregando: query.isLoading,
    erro: query.error,
    salvarVenda,
    excluirVenda,
    salvarRecebimento,
    excluirRecebimento,
    invalidar,
  };
}

export function useFechamentos() {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['comissao-fechamentos'],
    queryFn: async (): Promise<Fechamento[]> => {
      const { data, error } = await supabase
        .from(TABELA_FECHAMENTOS)
        .select('*')
        .order('competencia', { ascending: false });
      if (error) throw error;
      return (data || []) as unknown as Fechamento[];
    },
  });

  const salvar = useMutation({
    mutationFn: async (f: Partial<Fechamento> & { vendedor_id: string; competencia: string }) => {
      const payload = {
        vendedor_id: f.vendedor_id,
        competencia: f.competencia,
        fixo: f.fixo ?? 0,
        saldo_anterior: f.saldo_anterior ?? 0,
        ajuste: f.ajuste ?? 0,
        ajuste_motivo: f.ajuste_motivo ?? null,
        comissao: f.comissao ?? 0,
        total: f.total ?? 0,
        pago_em: f.pago_em ?? null,
        observacao: f.observacao ?? null,
      };
      const { data, error } = await supabase
        .from(TABELA_FECHAMENTOS)
        .upsert(payload, { onConflict: 'vendedor_id,competencia' })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['comissao-fechamentos'] }),
  });

  return { fechamentos: query.data || [], carregando: query.isLoading, salvar };
}

// ---------------------------------------------------------------------------
// Apuracao
// ---------------------------------------------------------------------------

export interface VendaNoMes {
  venda: Venda;
  comissaoDoMes: number;
  comissaoPrevista: number;
  recebidoNoMes: number;
  aReceberNoMes: number;
}

export interface ApuracaoDoVendedor {
  vendedor: Vendedor;
  apuracao: ApuracaoVendedor<Venda>;
  vendasNoMes: VendaNoMes[];
  /** Comissao de meses anteriores ainda nao marcada como paga. */
  saldoCalculado: number;
}

const percentuaisDoVendedor = (v: Vendedor): Percentuais => ({
  novaVenda: v.percentual_nova_venda,
  recompra: v.percentual_recompra,
});

const paraCalculo = (v: Venda) => ({
  valorTotal: Number(v.valor_total) || 0,
  valorNovaVenda: Number(v.valor_nova_venda) || 0,
  valorRecompra: Number(v.valor_recompra) || 0,
});

const recebimentosParaCalculo = (v: Venda) =>
  (v.comissao_recebimentos || []).map((r) => ({
    mes: mesDaCompetencia(r.competencia),
    valor: Number(r.valor) || 0,
    previsto: !!r.previsto,
  }));

/** Apura um mes para cada vendedor. */
export function apurarMes(
  mes: string,
  vendedores: Vendedor[],
  vendas: Venda[],
  fechamentos: Fechamento[],
): ApuracaoDoVendedor[] {
  return vendedores.map((vendedor) => {
    const dele = vendas.filter((v) => v.vendedor_id === vendedor.id);
    const p = percentuaisDoVendedor(vendedor);

    const vendasNoMes: VendaNoMes[] = [];
    for (const venda of dele) {
      const porMes = comissaoDaVendaPorMes(paraCalculo(venda), recebimentosParaCalculo(venda), p);
      const noMes = porMes[mes];
      if (!noMes) continue;
      vendasNoMes.push({
        venda,
        comissaoDoMes: noMes.devida,
        comissaoPrevista: noMes.prevista,
        recebidoNoMes: noMes.recebido,
        aReceberNoMes: noMes.aReceber,
      });
    }

    const fechamento = fechamentos.find(
      (f) => f.vendedor_id === vendedor.id && mesDaCompetencia(f.competencia) === mes,
    );

    // Saldo: comissao de meses anteriores cujo fechamento nao foi marcado como
    // pago. Sem isto o "A Receber do mes anterior" da planilha tem de ser
    // digitado a mao todo mes, que e' de onde vem erro de digitacao.
    let saldoCalculado = 0;
    for (const f of fechamentos) {
      if (f.vendedor_id !== vendedor.id) continue;
      if (mesDaCompetencia(f.competencia) >= mes) continue;
      if (f.pago_em) continue;
      saldoCalculado = arredondarReais(saldoCalculado + (Number(f.comissao) || 0));
    }

    const apuracao = apurarVendedorNoMes<Venda>({
      mes,
      percentuais: p,
      fixo: fechamento ? Number(fechamento.fixo) || 0 : vendedor.fixo_mensal,
      saldoAnterior: fechamento ? Number(fechamento.saldo_anterior) || 0 : saldoCalculado,
      ajuste: fechamento ? Number(fechamento.ajuste) || 0 : 0,
      vendas: dele.map((venda) => ({
        venda: paraCalculo(venda),
        recebimentos: recebimentosParaCalculo(venda),
        origem: venda,
      })),
    });

    return { vendedor, apuracao, vendasNoMes, saldoCalculado };
  });
}

/** Meses que tem movimento, do mais novo para o mais velho. */
export function mesesComMovimento(vendas: Venda[]): string[] {
  const meses = new Set<string>();
  for (const v of vendas) {
    if (v.competencia) meses.add(mesDaCompetencia(v.competencia));
    for (const r of v.comissao_recebimentos || []) {
      if (r.competencia) meses.add(mesDaCompetencia(r.competencia));
    }
  }
  return [...meses].sort().reverse();
}
