/**
 * Conferencia das 30 fichas tecnicas do CATALOGO 2026.
 *
 * Responde, produto por produto e insumo por insumo: estao os mesmos insumos,
 * nas mesmas miligramas que a ficha FT-ROT-30-2026-11-17 manda?
 *
 * A base compara direto: a ficha traz a formula POR PORCAO e `qtd_informada`
 * tambem e' por dose. BIOPRINCESS -- 2 capsulas por dose, capacidade 1 g,
 * porcao "1 g (2 capsulas)". Nenhuma reescala.
 *
 * CORRIGIR ABRE O EDITOR DE SEMPRE, com os valores da ficha ja' no campo.
 * Nao ha' caminho de gravacao proprio aqui, de proposito: salvar pelo editor
 * recalcula a precificacao e propaga aos orcamentos e pedidos EM ABERTO, e
 * duplicar isso seria manter duas versoes da mesma regra -- a que recalcula e
 * a que esquece.
 *
 * DOCUMENTO FECHADO NAO E' TOCADO. Orcamento com contrato enviado ou assinado,
 * e pedido pago, cancelado ou com contrato assinado, aparecem na aba
 * "Documentos travados" com o que mudou, para decisao caso a caso. A regra de
 * quem pode mora em `propagacaoPreco`, e o proprio codigo a chama de "a
 * fronteira entre atualizar e adulterar".
 */

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, FileText,
  HelpCircle, Lock, Pencil, Scale,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';
import { ehCatalogo2026 } from '@/lib/linhaProduto';
import {
  CODIGO_FICHA_TECNICA, FICHAS_TECNICAS_2026, REVISAO_FICHA_TECNICA,
} from '@/lib/fichasTecnicas2026';
import {
  conferirFormula, correcoesDaConferencia, fichaDaFormula,
  type Conferencia, type Situacao,
} from '@/lib/conferenciaFichaTecnica';
import { orcamentoEstaAberto, pedidoEstaAberto } from '@/lib/propagacaoPreco';
import EditarFormulaDialog from '@/components/EditarFormulaDialog';
import { useConfiguracaoCustos } from '@/hooks/useConfiguracaoCustos';
import { useTemPapel } from '@/hooks/useTemPapel';

/* Tabelas lidas direto: o `usePrecificacao` nao traz `formulas.itens`, que e'
   exatamente o que esta tela precisa comparar. */
const ROTULO: Record<Situacao, { texto: string; cor: string; grave: boolean }> = {
  confere: { texto: 'confere', cor: 'text-emerald-700 dark:text-emerald-400', grave: false },
  quantidade_difere: { texto: 'miligramagem diferente', cor: 'text-destructive', grave: true },
  falta_na_formula: { texto: 'falta na fórmula', cor: 'text-destructive', grave: true },
  sobra_na_formula: { texto: 'sobra na fórmula', cor: 'text-amber-700 dark:text-amber-400', grave: true },
  nao_casou: { texto: 'nome não casou', cor: 'text-amber-700 dark:text-amber-400', grave: true },
  ambiguo: { texto: 'ambíguo', cor: 'text-amber-700 dark:text-amber-400', grave: true },
  unidade_incomparavel: { texto: 'unidade não comparável', cor: 'text-amber-700 dark:text-amber-400', grave: true },
};

const mg = (v: number | null) =>
  v === null ? '—' : `${String(v).replace('.', ',')} mg`;

interface PrecificacaoComFormula {
  id: string;
  preco_venda: number;
  margem_lucro_percentual: number;
  formula_id: string;
  formulas: {
    id: string;
    nome_formula: string;
    cliente: string;
    tipo_produto: string;
    itens: unknown;
    quantidade_por_pote: number;
    unidades_por_dose: number | null;
  } | null;
}

export default function ConferenciaFichasTecnicas() {
  const { temPapel: ehAdmin, carregando: carregandoPapel } = useTemPapel('admin');
  const { configuracaoAtiva } = useConfiguracaoCustos();
  const [expandido, setExpandido] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [editando, setEditando] = useState<{
    precificacaoId: string; formulaId: string; nome: string; tipo: string;
    preco: number; margem: number; correcoes: { indice: number; paraMg: number }[];
  } | null>(null);

  const { data: precificacoes, isLoading, error, refetch } = useQuery({
    queryKey: ['conferencia-fichas-precificacoes'],
    queryFn: async (): Promise<PrecificacaoComFormula[]> => {
      const { data, error: erro } = await supabase
        .from('precificacoes')
        .select(
          'id, preco_venda, margem_lucro_percentual, formula_id,' +
          ' formulas(id, nome_formula, cliente, tipo_produto, itens, quantidade_por_pote, unidades_por_dose)',
        );
      if (erro) throw erro;
      return (data || []) as unknown as PrecificacaoComFormula[];
    },
  });

  /** Só o CATÁLOGO 2026: as fichas são dos 30 rótulos dessa prateleira. */
  const doCatalogo = useMemo(
    () => (precificacoes || []).filter((p) => ehCatalogo2026(p.formulas?.cliente)),
    [precificacoes],
  );

  const conferencias = useMemo(() => {
    return doCatalogo.map((p) => {
      const ficha = fichaDaFormula(p.formulas?.nome_formula, FICHAS_TECNICAS_2026);
      const conferencia: Conferencia | null = ficha
        ? conferirFormula(
            (Array.isArray(p.formulas?.itens) ? p.formulas?.itens : []) as never,
            ficha,
          )
        : null;
      return { prec: p, ficha, conferencia };
    });
  }, [doCatalogo]);

  /** Fichas do documento que não encontraram produto cadastrado. */
  const fichasSemProduto = useMemo(() => {
    const casadas = new Set(conferencias.map((c) => c.ficha?.numero).filter(Boolean));
    return FICHAS_TECNICAS_2026.filter((f) => !casadas.has(f.numero));
  }, [conferencias]);

  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase();
    if (!t) return conferencias;
    return conferencias.filter((c) =>
      (c.prec.formulas?.nome_formula || '').toLowerCase().includes(t),
    );
  }, [conferencias, busca]);

  const totais = useMemo(() => {
    let batem = 0, comPendencia = 0, semFicha = 0, pendencias = 0;
    for (const c of conferencias) {
      if (!c.conferencia) { semFicha++; continue; }
      if (c.conferencia.bate) batem++;
      else {
        comPendencia++;
        pendencias += c.conferencia.linhas.filter((l) => l.situacao !== 'confere').length;
      }
    }
    return { batem, comPendencia, semFicha, pendencias };
  }, [conferencias]);

  if (carregandoPapel) {
    return <div className="p-8 text-center text-muted-foreground">Carregando…</div>;
  }
  if (!ehAdmin) {
    return (
      <div className="max-w-xl mx-auto p-8">
        <Card><CardContent className="p-6 space-y-2">
          <h2 className="font-semibold text-lg">Conferência de Fichas Técnicas</h2>
          <p className="text-sm text-muted-foreground">
            Esta tela altera a formulação dos produtos e pede o papel <code>admin</code>.
          </p>
        </CardContent></Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 space-y-4 max-w-[1400px]">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Scale className="w-6 h-6" />
          Conferência de Fichas Técnicas
        </h1>
        <p className="text-sm text-muted-foreground">
          CATÁLOGO 2026 contra {CODIGO_FICHA_TECNICA}, revisão {REVISAO_FICHA_TECNICA}.
          Compara a coluna <strong>Declarado (mg)</strong>, por porção.
        </p>
      </div>

      <div className="rounded border border-amber-500/50 bg-amber-500/5 p-3 text-sm space-y-1">
        <p className="font-medium flex items-center gap-1">
          <AlertTriangle className="w-4 h-4" />
          O Declarado é o nutriente; o Pesado é o que vai na balança
        </p>
        <p className="text-xs text-muted-foreground">
          Em 121 dos 307 constituintes as duas colunas são iguais. Nos outros 186 divergem —
          o zinco de BIOPRINCESS é 21,638 mg declarados contra 108,19 mg pesados. Como a
          calculadora preenche a cápsula com excipiente, usar o Declarado faz a diferença de
          massa virar excipiente: 67% da cápsula em CÁLCIO + MAGNÉSIO + D3, 63% em CÁLCIO +
          D3, 47% em ARTIFLEX, 44% em MULTIVITAMÍNICO, 42% em MULTIPLUS, 18% em BIOPRINCESS.
          Cada linha abaixo mostra as duas colunas, para a conferência ser possível.
        </p>
      </div>

      {error && (
        <div className="rounded border border-destructive/50 bg-destructive/5 p-3 text-sm">
          Não deu para carregar: {(error as Error).message}
          <Button variant="outline" size="sm" className="ml-2" onClick={() => refetch()}>
            Tentar de novo
          </Button>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-4">
        <Kpi rotulo="Produtos que conferem" valor={String(totais.batem)}
          icone={<CheckCircle2 className="w-4 h-4" />} />
        <Kpi rotulo="Com pendência" valor={String(totais.comPendencia)}
          icone={<AlertTriangle className="w-4 h-4" />} />
        <Kpi rotulo="Linhas a resolver" valor={String(totais.pendencias)}
          icone={<FileText className="w-4 h-4" />} />
        <Kpi rotulo="Sem ficha casada" valor={String(totais.semFicha)}
          icone={<HelpCircle className="w-4 h-4" />} />
      </div>

      <Tabs defaultValue="conferencia">
        <TabsList>
          <TabsTrigger value="conferencia">Conferência ({conferencias.length})</TabsTrigger>
          <TabsTrigger value="travados">Documentos travados</TabsTrigger>
          <TabsTrigger value="sem-produto">
            Fichas sem produto {fichasSemProduto.length > 0 && `(${fichasSemProduto.length})`}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="conferencia" className="space-y-3">
          <Input value={busca} onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar produto…" className="max-w-sm" />

          {isLoading ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Carregando…</p>
          ) : filtradas.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum produto do CATÁLOGO 2026 encontrado.
            </p>
          ) : (
            filtradas.map(({ prec, ficha, conferencia }) => {
              const aberto = expandido === prec.id;
              const correcoes = conferencia ? correcoesDaConferencia(conferencia) : [];
              return (
                <Card key={prec.id}>
                  <CardContent className="p-3 space-y-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0"
                        onClick={() => setExpandido(aberto ? null : prec.id)}>
                        {aberto ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                      </Button>
                      <div className="flex-1 min-w-[200px]">
                        <p className="font-medium">{prec.formulas?.nome_formula || '(sem nome)'}</p>
                        <p className="text-xs text-muted-foreground">
                          {ficha
                            ? `ficha ${ficha.numero} · ${ficha.apresentacao} · porção ${ficha.porcao}`
                            : 'nenhuma ficha casou com este nome'}
                        </p>
                      </div>
                      {!conferencia ? (
                        <Badge variant="outline" className="border-amber-500 text-amber-700 dark:text-amber-400">
                          sem ficha
                        </Badge>
                      ) : conferencia.bate ? (
                        <Badge variant="outline" className="border-emerald-500 text-emerald-600">
                          confere ({conferencia.resumo.confere})
                        </Badge>
                      ) : (
                        <>
                          {(Object.keys(conferencia.resumo) as Situacao[])
                            .filter((s) => s !== 'confere' && conferencia.resumo[s] > 0)
                            .map((s) => (
                              <Badge key={s} variant="outline" className={cn('text-[10px]', ROTULO[s].cor)}>
                                {conferencia.resumo[s]} {ROTULO[s].texto}
                              </Badge>
                            ))}
                          {correcoes.length > 0 && (
                            <Button size="sm" onClick={() => setEditando({
                              precificacaoId: prec.id,
                              formulaId: prec.formulas?.id || prec.formula_id,
                              nome: prec.formulas?.nome_formula || '',
                              tipo: prec.formulas?.tipo_produto || '',
                              preco: Number(prec.preco_venda) || 0,
                              margem: Number(prec.margem_lucro_percentual) || 0,
                              correcoes: correcoes.map((c) => ({
                                indice: c.indiceNaFormula, paraMg: c.paraMg,
                              })),
                            })}>
                              <Pencil className="w-3.5 h-3.5 mr-1" />
                              Corrigir {correcoes.length}
                            </Button>
                          )}
                        </>
                      )}
                    </div>

                    {aberto && conferencia && (
                      <div className="rounded border divide-y text-xs">
                        <div className="p-2 grid grid-cols-[1fr_1fr_90px_90px_90px_130px] gap-2 font-medium bg-muted/50">
                          <span>Constituinte (ficha)</span>
                          <span>Insumo (cadastro)</span>
                          <span className="text-right">Declarado</span>
                          <span className="text-right">Pesado</span>
                          <span className="text-right">Na fórmula</span>
                          <span>Situação</span>
                        </div>
                        {conferencia.linhas.map((l, i) => (
                          <div key={i}
                            className={cn(
                              'p-2 grid grid-cols-[1fr_1fr_90px_90px_90px_130px] gap-2 items-center',
                              l.situacao !== 'confere' && 'bg-destructive/5',
                            )}>
                            <span className="truncate" title={l.constituinte ?? ''}>
                              {l.constituinte ?? '—'}
                            </span>
                            <span className="truncate text-muted-foreground" title={l.nomeNaFormula ?? ''}>
                              {l.nomeNaFormula ?? '—'}
                            </span>
                            <span className="num text-right">{mg(l.declaradoMg)}</span>
                            <span className="num text-right text-muted-foreground">{mg(l.pesadoMg)}</span>
                            <span className="num text-right">{mg(l.atualMg)}</span>
                            <span className={cn(ROTULO[l.situacao].cor)}>
                              {ROTULO[l.situacao].texto}
                              {l.candidatos && l.candidatos.length > 0 && (
                                <span className="block text-[10px] text-muted-foreground truncate"
                                  title={l.candidatos.map((c) => `${c.nome} (${(c.semelhanca * 100).toFixed(0)}%)`).join(' · ')}>
                                  {l.candidatos[0].nome}?
                                </span>
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        <TabsContent value="travados">
          <DocumentosTravados
            precificacoesComPendencia={conferencias
              .filter((c) => c.conferencia && !c.conferencia.bate)
              .map((c) => ({ id: c.prec.id, nome: c.prec.formulas?.nome_formula || '' }))}
          />
        </TabsContent>

        <TabsContent value="sem-produto" className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Fichas do documento que não encontraram um produto do CATÁLOGO 2026 com nome
            correspondente. METABOLIC COMPLEX aparece duas vezes no documento (30 e 60
            cápsulas) e por isso não casa por nome — precisa ser conferido à mão.
          </p>
          {fichasSemProduto.length === 0 ? (
            <p className="text-sm text-emerald-700 dark:text-emerald-400">
              Todas as 30 fichas casaram com um produto.
            </p>
          ) : (
            <div className="rounded border divide-y text-sm">
              {fichasSemProduto.map((f) => (
                <div key={f.numero} className="p-2 flex items-center gap-3">
                  <span className="font-mono text-xs w-8">{f.numero}</span>
                  <span className="flex-1">{f.nome}</span>
                  <Badge variant="outline" className="text-[10px]">{f.apresentacao}</Badge>
                  <span className="text-xs text-muted-foreground">porção {f.porcao}</span>
                  <span className="text-xs text-muted-foreground">
                    {f.constituintes.length} constituintes
                  </span>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {editando && (
        <EditarFormulaDialog
          open
          onOpenChange={(o) => { if (!o) setEditando(null); }}
          precificacaoId={editando.precificacaoId}
          formulaId={editando.formulaId}
          nomeFormula={editando.nome}
          tipoProduto={editando.tipo}
          margemOriginal={editando.margem}
          precoVendaAtual={editando.preco}
          configuracaoAtiva={configuracaoAtiva}
          correcoesSugeridas={editando.correcoes}
          onSalvo={() => { setEditando(null); refetch(); }}
        />
      )}
    </div>
  );
}

function Kpi({ rotulo, valor, icone }: { rotulo: string; valor: string; icone: React.ReactNode }) {
  return (
    <Card><CardContent className="p-3">
      <p className="text-xs text-muted-foreground flex items-center gap-1">{icone}{rotulo}</p>
      <p className="num text-xl font-bold mt-1">{valor}</p>
    </CardContent></Card>
  );
}

/**
 * Orcamentos e pedidos que usam produto com pendencia e NAO serao tocados.
 *
 * A propagacao automatica alcanca so' o que esta' em aberto. Aqui aparece o
 * que ela recusa, com o motivo -- e' o que permite decidir caso a caso, e
 * renegociar quando for o caso, em vez de descobrir depois.
 */
function DocumentosTravados({ precificacoesComPendencia }: {
  precificacoesComPendencia: { id: string; nome: string }[];
}) {
  const ids = precificacoesComPendencia.map((p) => p.id);

  const { data, isLoading } = useQuery({
    queryKey: ['conferencia-fichas-travados', ids.sort().join(',')],
    enabled: ids.length > 0,
    queryFn: async () => {
      const [orc, ped] = await Promise.all([
        supabase.from('orcamentos')
          .select('id, numero_orcamento, nome_cliente, status, contrato_enviado_em, contrato_assinado_em, itens_producao'),
        supabase.from('pedidos')
          .select('id, numero_pedido, cnpj_contratante, status, status_aprovacao, contrato_assinado_em, orcamento_snapshot'),
      ]);
      if (orc.error) throw orc.error;
      if (ped.error) throw ped.error;
      return { orcamentos: orc.data || [], pedidos: ped.data || [] };
    },
  });

  const travados = useMemo(() => {
    if (!data) return { orcamentos: [], pedidos: [] };
    // Dentro do useMemo: como funcao de fora ela seria recriada a cada render
    // e o memo nunca aproveitaria o calculo anterior.
    const usa = (itens: unknown) =>
      Array.isArray(itens) &&
      itens.some((i) => ids.includes(String((i as { precificacao_id?: string })?.precificacao_id ?? '')));
    return {
      orcamentos: (data.orcamentos as unknown as Record<string, unknown>[])
        .filter((o) => usa(o.itens_producao))
        .filter((o) => !orcamentoEstaAberto(o as never)),
      pedidos: (data.pedidos as unknown as Record<string, unknown>[])
        .filter((p) => usa((p.orcamento_snapshot as { itens_producao?: unknown })?.itens_producao))
        .filter((p) => !pedidoEstaAberto(p as never)),
    };
  }, [data, ids]);

  if (ids.length === 0) {
    return <p className="text-sm text-muted-foreground">Nenhum produto com pendência.</p>;
  }
  if (isLoading) return <p className="text-sm text-muted-foreground">Carregando…</p>;

  const nada = travados.orcamentos.length === 0 && travados.pedidos.length === 0;

  return (
    <div className="space-y-3">
      <div className="rounded border p-3 text-sm space-y-1">
        <p className="font-medium flex items-center gap-1"><Lock className="w-4 h-4" /> Por que travados</p>
        <p className="text-xs text-muted-foreground">
          Orçamento com contrato enviado ou assinado, e pedido pago, cancelado ou com
          contrato assinado, não são reescritos pela propagação automática. O cliente pode
          ter em mãos um PDF que deixaria de bater com o sistema, e registro de produção já
          executado mostraria outra fórmula. Decida um por um.
        </p>
      </div>

      {nada ? (
        <p className="text-sm text-emerald-700 dark:text-emerald-400">
          Nenhum documento fechado usa produto com pendência. Tudo o que usa está em aberto
          e se corrige sozinho ao salvar cada fórmula.
        </p>
      ) : (
        <>
          {travados.orcamentos.length > 0 && (
            <div className="space-y-1">
              <p className="text-sm font-medium">
                Orçamentos travados ({travados.orcamentos.length})
              </p>
              <div className="rounded border divide-y text-sm">
                {travados.orcamentos.map((o) => (
                  <div key={String(o.id)} className="p-2 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs w-20">{String(o.numero_orcamento ?? '—')}</span>
                    <span className="flex-1 min-w-[160px] truncate">{String(o.nome_cliente ?? '')}</span>
                    <Badge variant="secondary" className="text-[10px]">{String(o.status ?? '')}</Badge>
                    {o.contrato_assinado_em ? (
                      <Badge variant="outline" className="text-[10px] border-destructive/60">contrato assinado</Badge>
                    ) : o.contrato_enviado_em ? (
                      <Badge variant="outline" className="text-[10px]">contrato enviado</Badge>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          )}
          {travados.pedidos.length > 0 && (
            <div className="space-y-1">
              <p className="text-sm font-medium">Pedidos travados ({travados.pedidos.length})</p>
              <div className="rounded border divide-y text-sm">
                {travados.pedidos.map((p) => (
                  <div key={String(p.id)} className="p-2 flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs w-24">{String(p.numero_pedido ?? '—')}</span>
                    <span className="flex-1 min-w-[160px] truncate">
                      {String(
                        (p.orcamento_snapshot as { nome_cliente?: string })?.nome_cliente
                          ?? p.cnpj_contratante ?? '',
                      )}
                    </span>
                    <Badge variant="secondary" className="text-[10px]">{String(p.status ?? '')}</Badge>
                    <Badge variant="outline" className="text-[10px]">{String(p.status_aprovacao ?? '')}</Badge>
                    {p.contrato_assinado_em && (
                      <Badge variant="outline" className="text-[10px] border-destructive/60">contrato assinado</Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
