/**
 * Apuracao de Comissionamento.
 *
 * Substitui o "RELATORIO DE VENDAS.xlsx", uma aba por mes. O que a tela faz e
 * a planilha nao fazia:
 *
 *  - a comissao de um mes inclui parcela de venda fechada em QUALQUER mes
 *    anterior. Na planilha cada aba olhava so' para si, e parcela que caia
 *    depois ficava sem comissao lancada;
 *  - parcela combinada que ainda nao caiu aparece como PREVISTO e nao entra no
 *    que se paga;
 *  - diferenca de pagamento exige motivo escrito.
 */

import { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle, ChevronDown, ChevronRight, Coins, FileSpreadsheet,
  Pencil, Plus, Trash2, TrendingUp, Users, Wallet, Check, X, Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { aviso as toast } from '@/lib/avisos';
import { cn } from '@/lib/utils';
import { arredondarReais } from '@/lib/utils';
import { formatCurrency } from '@/lib/unitConversion';
import { useTemPapel } from '@/hooks/useTemPapel';
import {
  apurarMes, mesDaCompetencia, mesesComMovimento, primeiroDia,
  useFechamentos, useVendas, useVendedores,
  type Venda, type Vendedor,
} from '@/hooks/useComissionamento';
import { comissaoCheia, saldoDaVenda } from '@/lib/comissaoVendas';
import ImportarRelatorioDialog from '@/components/comissionamento/ImportarRelatorioDialog';
import VendaComissaoDialog from '@/components/comissionamento/VendaComissaoDialog';

const NOMES_MES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

const rotuloDoMes = (mes: string) => {
  const [ano, m] = String(mes).split('-').map(Number);
  if (!ano || !m) return mes;
  return `${NOMES_MES[m - 1]} de ${ano}`;
};

const mesAtual = () => {
  const hoje = new Date();
  return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`;
};

export default function ApuracaoComissionamento() {
  const { temPapel: ehAdmin, carregando: carregandoAdmin } = useTemPapel('admin');
  const { temPapel: podeComissao, carregando: carregandoPapel } = useTemPapel('comissionamento');
  const { vendedores, carregando: carregandoVendedores, salvar: salvarVendedor } = useVendedores();
  const {
    vendas, carregando: carregandoVendas,
    salvarVenda, excluirVenda, salvarRecebimento, excluirRecebimento, invalidar,
  } = useVendas();
  const { fechamentos, salvar: salvarFechamento } = useFechamentos();

  const [mes, setMes] = useState(mesAtual());
  const [expandido, setExpandido] = useState<string | null>(null);
  const [vendaEditando, setVendaEditando] = useState<Venda | null | 'nova'>(null);
  const [importando, setImportando] = useState(false);
  const [vendedorEditando, setVendedorEditando] = useState<Vendedor | null | 'novo'>(null);

  const meses = useMemo(() => {
    const comMovimento = mesesComMovimento(vendas);
    // O mes corrente sempre aparece, mesmo sem venda: e' onde se comeca a
    // lancar o mes novo.
    return comMovimento.includes(mesAtual()) ? comMovimento : [mesAtual(), ...comMovimento];
  }, [vendas]);

  const apuracoes = useMemo(
    () => apurarMes(mes, vendedores, vendas, fechamentos),
    [mes, vendedores, vendas, fechamentos],
  );

  const totais = useMemo(() => {
    let comissao = 0, prevista = 0, faturamento = 0, folha = 0;
    for (const a of apuracoes) {
      comissao = arredondarReais(comissao + a.apuracao.comissao);
      prevista = arredondarReais(prevista + a.apuracao.comissaoPrevista);
      faturamento = arredondarReais(faturamento + a.apuracao.faturamentoRecebido);
      folha = arredondarReais(folha + a.apuracao.total);
    }
    return { comissao, prevista, faturamento, folha };
  }, [apuracoes]);

  // Vendas com dinheiro ainda em aberto: nem recebido, nem parcela combinada.
  // E' cobranca que ninguem foi atras'.
  const emAberto = useMemo(() => {
    return vendas
      .map((v) => ({
        venda: v,
        saldo: saldoDaVenda(
          {
            valorTotal: Number(v.valor_total) || 0,
            valorNovaVenda: Number(v.valor_nova_venda) || 0,
            valorRecompra: Number(v.valor_recompra) || 0,
          },
          (v.comissao_recebimentos || []).map((r) => ({
            mes: mesDaCompetencia(r.competencia),
            valor: Number(r.valor) || 0,
            previsto: !!r.previsto,
          })),
        ),
      }))
      .filter((x) => x.saldo.saldoAberto > 0.01)
      .sort((a, b) => b.saldo.saldoAberto - a.saldo.saldoAberto);
  }, [vendas]);

  const totalEmAberto = useMemo(
    () => arredondarReais(emAberto.reduce((a, x) => a + x.saldo.saldoAberto, 0)),
    [emAberto],
  );

  if (carregandoPapel || carregandoAdmin) {
    return <div className="p-8 text-center text-muted-foreground">Carregando…</div>;
  }

  if (!podeComissao && !ehAdmin) {
    return (
      <div className="max-w-xl mx-auto p-8">
        <Card>
          <CardContent className="p-6 space-y-2">
            <h2 className="font-semibold text-lg flex items-center gap-2">
              <Wallet className="w-5 h-5" />
              Apuração de Comissionamento
            </h2>
            <p className="text-sm text-muted-foreground">
              Esta tela mostra salário e comissão dos vendedores. Ela pede o papel{' '}
              <code>comissionamento</code> ou <code>admin</code>, concedido no Painel
              Administrador.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-4 space-y-4 max-w-[1400px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Wallet className="w-6 h-6" />
            Apuração de Comissionamento
          </h1>
          <p className="text-sm text-muted-foreground">
            5% em nova venda, 1% em recompra — proporcional ao que a Lemon recebeu no mês.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={mes} onValueChange={setMes}>
            <SelectTrigger className="w-[200px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {meses.map((m) => (
                <SelectItem key={m} value={m}>{rotuloDoMes(m)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={() => setImportando(true)}>
            <FileSpreadsheet className="w-4 h-4 mr-1" />
            Importar planilha
          </Button>
          <Button onClick={() => setVendaEditando('nova')}>
            <Plus className="w-4 h-4 mr-1" />
            Nova venda
          </Button>
        </div>
      </div>

      <Tabs defaultValue="folha">
        <TabsList>
          <TabsTrigger value="folha">Folha do mês</TabsTrigger>
          <TabsTrigger value="vendas">Vendas ({vendas.length})</TabsTrigger>
          <TabsTrigger value="aberto">
            Em aberto {emAberto.length > 0 && `(${emAberto.length})`}
          </TabsTrigger>
          <TabsTrigger value="vendedores">Vendedores</TabsTrigger>
        </TabsList>

        {/* ---------------------------------------------------------------- */}
        <TabsContent value="folha" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi icone={<TrendingUp className="w-4 h-4" />} rotulo="Recebido no mês"
              valor={formatCurrency(totais.faturamento)} />
            <Kpi icone={<Coins className="w-4 h-4" />} rotulo="Comissão do mês"
              valor={formatCurrency(totais.comissao)}
              detalhe="só de dinheiro que entrou" />
            <Kpi icone={<AlertTriangle className="w-4 h-4" />} rotulo="Comissão prevista"
              valor={formatCurrency(totais.prevista)}
              detalhe="parcela combinada que ainda não caiu" />
            <Kpi icone={<Users className="w-4 h-4" />} rotulo="Folha do mês"
              valor={formatCurrency(totais.folha)}
              detalhe="fixo + comissão + saldo + ajuste" />
          </div>

          {carregandoVendedores || carregandoVendas ? (
            <p className="text-sm text-muted-foreground py-8 text-center">Carregando…</p>
          ) : vendedores.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-center space-y-3">
                <p className="text-muted-foreground">Nenhum vendedor cadastrado.</p>
                <p className="text-sm text-muted-foreground">
                  Cadastre os vendedores antes de importar a planilha — a importação casa
                  cada venda com o vendedor pelo nome, inclusive pelas grafias antigas.
                </p>
                <Button onClick={() => setVendedorEditando('novo')}>
                  <Plus className="w-4 h-4 mr-1" /> Cadastrar vendedor
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {apuracoes.map((a) => {
                const aberto = expandido === a.vendedor.id;
                const fechamento = fechamentos.find(
                  (f) => f.vendedor_id === a.vendedor.id && mesDaCompetencia(f.competencia) === mes,
                );
                return (
                  <Card key={a.vendedor.id}>
                    <CardContent className="p-3 space-y-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0"
                          onClick={() => setExpandido(aberto ? null : a.vendedor.id)}>
                          {aberto ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </Button>
                        <div className="flex-1 min-w-[180px]">
                          <p className="font-medium">{a.vendedor.nome}</p>
                          <p className="text-xs text-muted-foreground">
                            {a.vendasNoMes.length} venda(s) com movimento em {rotuloDoMes(mes)}
                          </p>
                        </div>
                        <Celula rotulo="Recebido" valor={a.apuracao.faturamentoRecebido} />
                        <Celula rotulo="Comissão" valor={a.apuracao.comissao} destaque />
                        {a.apuracao.comissaoPrevista > 0 && (
                          <Celula rotulo="Prevista" valor={a.apuracao.comissaoPrevista} tenue />
                        )}
                        <Celula rotulo="Saldo anterior" valor={a.apuracao.saldoAnterior} />
                        <Celula rotulo="Fixo" valor={a.apuracao.fixo} />
                        {a.apuracao.ajuste !== 0 && (
                          <Celula rotulo="Ajuste" valor={a.apuracao.ajuste} />
                        )}
                        <div className="text-right min-w-[110px]">
                          <p className="text-[10px] uppercase text-muted-foreground">A pagar</p>
                          <p className="num font-bold text-base">{formatCurrency(a.apuracao.total)}</p>
                        </div>
                        {fechamento?.pago_em ? (
                          <Badge variant="outline" className="border-emerald-500 text-emerald-600">
                            Pago
                          </Badge>
                        ) : (
                          <Badge variant="secondary">Aberto</Badge>
                        )}
                      </div>

                      {a.apuracao.ajuste !== 0 && fechamento?.ajuste_motivo && (
                        <p className="text-xs text-amber-700 dark:text-amber-400 pl-10">
                          Ajuste de {formatCurrency(a.apuracao.ajuste)}: {fechamento.ajuste_motivo}
                        </p>
                      )}

                      {aberto && (
                        <div className="pl-10 space-y-3">
                          <FechamentoEditor
                            mes={mes}
                            vendedor={a.vendedor}
                            comissao={a.apuracao.comissao}
                            saldoSugerido={a.saldoCalculado}
                            fechamento={fechamento}
                            onSalvar={(dados) =>
                              salvarFechamento.mutate(dados, {
                                onSuccess: () => toast.success('Fechamento salvo'),
                                onError: (e: unknown) =>
                                  toast.error((e as Error)?.message || 'Não deu para salvar'),
                              })
                            }
                          />

                          {a.vendasNoMes.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                              Nenhum recebimento neste mês.
                            </p>
                          ) : (
                            <div className="rounded border divide-y">
                              {a.vendasNoMes.map(({ venda, comissaoDoMes, comissaoPrevista, recebidoNoMes, aReceberNoMes }) => (
                                <div key={venda.id} className="p-2 flex flex-wrap items-center gap-2 text-sm">
                                  <span className="font-mono text-xs text-muted-foreground w-24 shrink-0">
                                    {venda.pedido || '—'}
                                  </span>
                                  <span className="flex-1 min-w-[160px] truncate">{venda.cliente_nome}</span>
                                  {mesDaCompetencia(venda.competencia) !== mes && (
                                    <Badge variant="outline" className="text-[10px]">
                                      venda de {rotuloDoMes(mesDaCompetencia(venda.competencia))}
                                    </Badge>
                                  )}
                                  {Number(venda.valor_nova_venda) > 0 && (
                                    <Badge variant="secondary" className="text-[10px]">
                                      nova {formatCurrency(Number(venda.valor_nova_venda))}
                                    </Badge>
                                  )}
                                  {Number(venda.valor_recompra) > 0 && (
                                    <Badge variant="outline" className="text-[10px]">
                                      recompra {formatCurrency(Number(venda.valor_recompra))}
                                    </Badge>
                                  )}
                                  <span className="num text-xs text-muted-foreground">
                                    recebido {formatCurrency(recebidoNoMes)}
                                  </span>
                                  {aReceberNoMes > 0 && (
                                    <span className="num text-xs text-amber-700 dark:text-amber-400">
                                      previsto {formatCurrency(aReceberNoMes)}
                                    </span>
                                  )}
                                  <span className="num font-semibold w-24 text-right">
                                    {formatCurrency(comissaoDoMes)}
                                  </span>
                                  {comissaoPrevista > 0 && (
                                    <span className="num text-xs text-muted-foreground">
                                      (+{formatCurrency(comissaoPrevista)} prev.)
                                    </span>
                                  )}
                                  <Button variant="ghost" size="icon" className="h-7 w-7"
                                    onClick={() => setVendaEditando(venda)}>
                                    <Pencil className="w-3.5 h-3.5" />
                                  </Button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        {/* ---------------------------------------------------------------- */}
        <TabsContent value="vendas">
          <ListaVendas
            vendas={vendas}
            vendedores={vendedores}
            carregando={carregandoVendas}
            onEditar={setVendaEditando}
            onExcluir={(id) =>
              excluirVenda.mutate(id, {
                onSuccess: () => toast.success('Venda excluída'),
                onError: (e: unknown) => toast.error((e as Error)?.message || 'Não deu para excluir'),
              })
            }
          />
        </TabsContent>

        {/* ---------------------------------------------------------------- */}
        <TabsContent value="aberto" className="space-y-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                Dinheiro fechado que não entrou: {formatCurrency(totalEmAberto)}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground mb-3">
                Venda cujo total é maior do que a soma dos recebimentos, sem parcela
                prevista cobrindo a diferença. Ou falta lançar o recebimento, ou falta
                cobrar o cliente.
              </p>
              {emAberto.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nada em aberto.</p>
              ) : (
                <div className="rounded border divide-y">
                  {emAberto.map(({ venda, saldo }) => (
                    <div key={venda.id} className="p-2 flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-mono text-xs text-muted-foreground w-24 shrink-0">
                        {venda.pedido || '—'}
                      </span>
                      <span className="flex-1 min-w-[160px] truncate">{venda.cliente_nome}</span>
                      <Badge variant="outline" className="text-[10px]">
                        {rotuloDoMes(mesDaCompetencia(venda.competencia))}
                      </Badge>
                      <span className="num text-xs text-muted-foreground">
                        total {formatCurrency(Number(venda.valor_total))}
                      </span>
                      <span className="num text-xs text-muted-foreground">
                        recebido {formatCurrency(saldo.recebido)}
                      </span>
                      <span className="num font-semibold text-destructive w-28 text-right">
                        {formatCurrency(saldo.saldoAberto)}
                      </span>
                      <Button variant="ghost" size="icon" className="h-7 w-7"
                        onClick={() => setVendaEditando(venda)}>
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ---------------------------------------------------------------- */}
        <TabsContent value="vendedores" className="space-y-3">
          <div className="flex justify-end">
            <Button onClick={() => setVendedorEditando('novo')}>
              <Plus className="w-4 h-4 mr-1" /> Novo vendedor
            </Button>
          </div>
          {vendedores.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum vendedor cadastrado.</p>
          ) : (
            <div className="rounded border divide-y">
              {vendedores.map((v) => (
                <div key={v.id} className="p-3 flex flex-wrap items-center gap-3 text-sm">
                  <div className="flex-1 min-w-[180px]">
                    <p className="font-medium">{v.nome}</p>
                    {v.apelidos.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        também escrito: {v.apelidos.join(', ')}
                      </p>
                    )}
                  </div>
                  <span className="num text-xs">fixo {formatCurrency(v.fixo_mensal)}</span>
                  <Badge variant="secondary" className="text-[10px]">
                    {(v.percentual_nova_venda * 100).toFixed(2).replace('.', ',')}% nova
                  </Badge>
                  <Badge variant="outline" className="text-[10px]">
                    {(v.percentual_recompra * 100).toFixed(2).replace('.', ',')}% recompra
                  </Badge>
                  {!v.ativo && <Badge variant="outline">inativo</Badge>}
                  <Button variant="ghost" size="icon" className="h-7 w-7"
                    onClick={() => setVendedorEditando(v)}>
                    <Pencil className="w-3.5 h-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {vendaEditando !== null && (
        <VendaComissaoDialog
          venda={vendaEditando === 'nova' ? null : vendaEditando}
          vendedores={vendedores}
          mesSugerido={mes}
          onFechar={() => setVendaEditando(null)}
          salvarVenda={salvarVenda}
          salvarRecebimento={salvarRecebimento}
          excluirRecebimento={excluirRecebimento}
        />
      )}

      {importando && (
        <ImportarRelatorioDialog
          vendedores={vendedores}
          onFechar={() => setImportando(false)}
          onImportado={invalidar}
        />
      )}

      {vendedorEditando !== null && (
        <VendedorDialog
          vendedor={vendedorEditando === 'novo' ? null : vendedorEditando}
          onFechar={() => setVendedorEditando(null)}
          onSalvar={(dados) =>
            salvarVendedor.mutate(dados, {
              onSuccess: () => { toast.success('Vendedor salvo'); setVendedorEditando(null); },
              onError: (e: unknown) => toast.error((e as Error)?.message || 'Não deu para salvar'),
            })
          }
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Kpi({ icone, rotulo, valor, detalhe }: {
  icone: React.ReactNode; rotulo: string; valor: string; detalhe?: string;
}) {
  return (
    <Card>
      <CardContent className="p-3">
        <p className="text-xs text-muted-foreground flex items-center gap-1">{icone}{rotulo}</p>
        <p className="num text-xl font-bold mt-1">{valor}</p>
        {detalhe && <p className="text-[11px] text-muted-foreground mt-0.5">{detalhe}</p>}
      </CardContent>
    </Card>
  );
}

function Celula({ rotulo, valor, destaque, tenue }: {
  rotulo: string; valor: number; destaque?: boolean; tenue?: boolean;
}) {
  return (
    <div className="text-right min-w-[92px]">
      <p className="text-[10px] uppercase text-muted-foreground">{rotulo}</p>
      <p className={cn(
        'num text-sm',
        destaque && 'font-semibold',
        tenue && 'text-amber-700 dark:text-amber-400',
      )}>
        {formatCurrency(valor)}
      </p>
    </div>
  );
}

/**
 * Fixo, saldo e ajuste do mes.
 *
 * O ajuste exige motivo: o banco recusa ajuste sem texto. Em outubro a
 * planilha pagou R$ 1.000,00 acima da regra para um vendedor e nao ha' uma
 * linha dizendo por que -- esta e' a resposta a isso.
 */
interface DadosFechamento {
  vendedor_id: string;
  competencia: string;
  fixo: number;
  saldo_anterior: number;
  ajuste: number;
  ajuste_motivo: string | null;
  comissao: number;
  total: number;
  pago_em: string | null;
}

function FechamentoEditor({ mes, vendedor, comissao, saldoSugerido, fechamento, onSalvar }: {
  mes: string;
  vendedor: Vendedor;
  comissao: number;
  saldoSugerido: number;
  fechamento?: { id: string; fixo: number; saldo_anterior: number; ajuste: number; ajuste_motivo: string | null; pago_em: string | null };
  onSalvar: (dados: DadosFechamento) => void;
}) {
  const [fixo, setFixo] = useState(String(fechamento?.fixo ?? vendedor.fixo_mensal));
  const [saldo, setSaldo] = useState(String(fechamento?.saldo_anterior ?? saldoSugerido));
  const [ajuste, setAjuste] = useState(String(fechamento?.ajuste ?? 0));
  const [motivo, setMotivo] = useState(fechamento?.ajuste_motivo ?? '');
  const [pago, setPago] = useState(!!fechamento?.pago_em);

  const n = (s: string) => Number(String(s).replace(',', '.')) || 0;
  const total = arredondarReais(n(fixo) + comissao + n(saldo) + n(ajuste));
  const ajusteSemMotivo = n(ajuste) !== 0 && !motivo.trim();

  return (
    <div className="rounded border p-3 space-y-3 bg-muted/30">
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="space-y-1">
          <Label className="text-xs">Fixo</Label>
          <Input value={fixo} onChange={(e) => setFixo(e.target.value)} inputMode="decimal" className="h-8" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Saldo anterior</Label>
          <Input value={saldo} onChange={(e) => setSaldo(e.target.value)} inputMode="decimal" className="h-8" />
          {Math.abs(n(saldo) - saldoSugerido) > 0.01 && (
            <p className="text-[11px] text-muted-foreground">
              calculado: {formatCurrency(saldoSugerido)}
            </p>
          )}
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Ajuste</Label>
          <Input value={ajuste} onChange={(e) => setAjuste(e.target.value)} inputMode="decimal" className="h-8" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Comissão (pela regra)</Label>
          <p className="num h-8 flex items-center font-semibold">{formatCurrency(comissao)}</p>
        </div>
      </div>

      {n(ajuste) !== 0 && (
        <div className="space-y-1">
          <Label className="text-xs">
            Por que o ajuste? <span className="text-destructive">obrigatório</span>
          </Label>
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2}
            placeholder="ex.: bônus de meta do trimestre, acordado em 05/11" />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={pago} onCheckedChange={(c) => setPago(!!c)} />
          Pago
        </label>
        <span className="num text-sm ml-auto">
          A pagar: <strong>{formatCurrency(total)}</strong>
        </span>
        <Button size="sm" disabled={ajusteSemMotivo}
          title={ajusteSemMotivo ? 'Escreva o motivo do ajuste' : undefined}
          onClick={() => onSalvar({
            vendedor_id: vendedor.id,
            competencia: primeiroDia(mes),
            fixo: n(fixo),
            saldo_anterior: n(saldo),
            ajuste: n(ajuste),
            ajuste_motivo: n(ajuste) !== 0 ? motivo.trim() : null,
            comissao,
            total,
            pago_em: pago ? new Date().toISOString().slice(0, 10) : null,
          })}>
          <Check className="w-4 h-4 mr-1" /> Salvar fechamento
        </Button>
      </div>
    </div>
  );
}

function ListaVendas({ vendas, vendedores, carregando, onEditar, onExcluir }: {
  vendas: Venda[];
  vendedores: Vendedor[];
  carregando: boolean;
  onEditar: (v: Venda) => void;
  onExcluir: (id: string) => void;
}) {
  const [busca, setBusca] = useState('');
  const nomeDoVendedor = useCallback(
    (id: string) => vendedores.find((v) => v.id === id)?.nome || '—',
    [vendedores],
  );

  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase();
    if (!t) return vendas;
    return vendas.filter((v) =>
      [v.cliente_nome, v.pedido, v.cnpj, nomeDoVendedor(v.vendedor_id)]
        .join(' ').toLowerCase().includes(t),
    );
  }, [vendas, busca, nomeDoVendedor]);

  if (carregando) return <p className="text-sm text-muted-foreground py-8 text-center">Carregando…</p>;

  return (
    <div className="space-y-3">
      <Input value={busca} onChange={(e) => setBusca(e.target.value)}
        placeholder="Buscar por cliente, pedido, CNPJ ou vendedor…" className="max-w-md" />
      {filtradas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhuma venda.</p>
      ) : (
        <div className="rounded border divide-y">
          {filtradas.map((v) => {
            const cheia = comissaoCheia({
              valorTotal: Number(v.valor_total) || 0,
              valorNovaVenda: Number(v.valor_nova_venda) || 0,
              valorRecompra: Number(v.valor_recompra) || 0,
            });
            const recebimentos = v.comissao_recebimentos || [];
            return (
              <div key={v.id} className="p-2 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-mono text-xs text-muted-foreground w-28 shrink-0">
                  {v.pedido || '—'}
                </span>
                <span className="flex-1 min-w-[160px] truncate">{v.cliente_nome}</span>
                <Badge variant="outline" className="text-[10px]">{nomeDoVendedor(v.vendedor_id)}</Badge>
                <Badge variant="secondary" className="text-[10px]">
                  {rotuloDoMes(mesDaCompetencia(v.competencia))}
                </Badge>
                {v.canal !== 'direto' && (
                  <Badge variant="outline" className="text-[10px]">{v.canal}</Badge>
                )}
                <span className="num text-xs">{formatCurrency(Number(v.valor_total))}</span>
                <span className="num text-xs text-muted-foreground">
                  comissão cheia {formatCurrency(cheia)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {recebimentos.length} receb.
                </span>
                <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => onEditar(v)}>
                  <Pencil className="w-3.5 h-3.5" />
                </Button>
                <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive"
                  onClick={() => onExcluir(v.id)}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function VendedorDialog({ vendedor, onFechar, onSalvar }: {
  vendedor: Vendedor | null;
  onFechar: () => void;
  onSalvar: (dados: Partial<Vendedor> & { nome: string }) => void;
}) {
  const [nome, setNome] = useState(vendedor?.nome ?? '');
  const [apelidos, setApelidos] = useState((vendedor?.apelidos ?? []).join(', '));
  const [fixo, setFixo] = useState(String(vendedor?.fixo_mensal ?? 2500));
  const [pNova, setPNova] = useState(String(((vendedor?.percentual_nova_venda ?? 0.05) * 100)));
  const [pRec, setPRec] = useState(String(((vendedor?.percentual_recompra ?? 0.01) * 100)));
  const [ativo, setAtivo] = useState(vendedor?.ativo ?? true);

  const n = (s: string) => Number(String(s).replace(',', '.')) || 0;

  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{vendedor ? 'Editar vendedor' : 'Novo vendedor'}</DialogTitle>
          <DialogDescription>
            As grafias alternativas servem para a importação casar as vendas antigas com
            a pessoa certa. No relatório há 11 grafias para 6 pessoas.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Nome</Label>
            <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Emmanuel Melanio" />
          </div>
          <div className="space-y-1">
            <Label>Grafias alternativas (separadas por vírgula)</Label>
            <Input value={apelidos} onChange={(e) => setApelidos(e.target.value)}
              placeholder="EMMANUEL, EMANUEL" />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>Fixo mensal</Label>
              <Input value={fixo} onChange={(e) => setFixo(e.target.value)} inputMode="decimal" />
            </div>
            <div className="space-y-1">
              <Label>% nova venda</Label>
              <Input value={pNova} onChange={(e) => setPNova(e.target.value)} inputMode="decimal" />
            </div>
            <div className="space-y-1">
              <Label>% recompra</Label>
              <Input value={pRec} onChange={(e) => setPRec(e.target.value)} inputMode="decimal" />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={ativo} onCheckedChange={(c) => setAtivo(!!c)} /> Ativo
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button disabled={!nome.trim()} onClick={() => onSalvar({
            id: vendedor?.id,
            nome: nome.trim(),
            apelidos: apelidos.split(',').map((s) => s.trim()).filter(Boolean),
            fixo_mensal: n(fixo),
            percentual_nova_venda: n(pNova) / 100,
            percentual_recompra: n(pRec) / 100,
            ativo,
          })}>
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
