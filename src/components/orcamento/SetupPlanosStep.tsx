import { useState, useMemo, type ReactNode } from 'react';
import {
  descontoDoPercentual,
  descontoParaPrecoFinal,
  percentualDoDesconto,
  precoComDesconto,
  resumoDosDescontos,
  type DescontosPorPlano,
} from '@/lib/descontoSetup';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Settings2, ArrowLeft, Sparkles, Trophy, AlertTriangle, Plus, Minus, Store, Lock, Check, Tag } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/unitConversion';
import { useSetupPlanos, SetupPlano, SetupPlanoPerfil, parseEntregaveisMd } from '@/hooks/useSetupPlanos';

export interface PlanoSelecionado {
  plano_id: string;
  nome: string;
  /** Preco que vai ao cliente: tabela menos o desconto. */
  preco_unitario: number;
  /** Preco de tabela, antes do desconto. Fica gravado para a conferencia. */
  preco_tabela: number;
  /** Desconto por unidade, em reais. Zero quando nao houve. */
  desconto_unitario: number;
  quantidade: number;
  descricao: string | null;
  entregaveis_md: string;
  perfil: SetupPlanoPerfil;
}

const PRECO_LP_BLACK = 499.9;

export function isAvulso(p: SetupPlano) {
  return (p.descricao_curta || '').trim().toLowerCase() === 'entregável avulso';
}

export function isPlanoBlack(p: SetupPlano) {
  return p.nome.toUpperCase().includes('BLACK');
}

/** Preço efetivo: entregáveis avulsos ganham desconto quando há Plano Black no orçamento */
export function precoEfetivo(p: SetupPlano, blackAtivo: boolean) {
  if (isAvulso(p) && blackAtivo) return PRECO_LP_BLACK;
  return p.preco_fixo;
}

interface Props {
  perfil: SetupPlanoPerfil | null;
  onPerfilChange: (p: SetupPlanoPerfil | null) => void;
  selecionados: Record<string, number>;
  onSelecionadosChange: (next: Record<string, number>) => void;
  /**
   * Conteúdo customizado para substituir a lista de planos.
   * Usado p/ "Produtor Experiente" onde o pai renderiza a UI legada
   * (custo personalizado com margem/valor fixo).
   */
  renderCustomBody?: ReactNode;
  /** Habilita o card "Revenda Lemon" (só quando todos os itens são do Catálogo) */
  revendaDisponivel?: boolean;
  /** Texto exibido quando o card "Revenda Lemon" está desabilitado */
  revendaMotivoBloqueio?: string;
  /** Desconto por unidade, em reais, por `plano_id`. */
  descontos?: DescontosPorPlano;
  /** Sem isto o desconto nao e' editavel: a tela so' mostra o preco de tabela. */
  onDescontosChange?: (next: DescontosPorPlano) => void;
}

const SetupPlanosStep = ({ perfil, onPerfilChange, selecionados, onSelecionadosChange, renderCustomBody, revendaDisponivel = false, revendaMotivoBloqueio, descontos = {}, onDescontosChange }: Props) => {
  const planosPerfil = perfil === 'revenda_lemon' ? undefined : perfil ?? undefined;
  const { data: planos = [], isLoading } = useSetupPlanos(planosPerfil);

  const planosCatalogo = useMemo(() => planos.filter((p) => !isAvulso(p)), [planos]);
  const avulsos = useMemo(() => planos.filter((p) => isAvulso(p)), [planos]);
  const blackAtivo = useMemo(
    () => planos.some((p) => isPlanoBlack(p) && (selecionados[p.id] || 0) > 0),
    [planos, selecionados]
  );

  /** Linhas selecionadas pelo preco de TABELA -- base do resumo de desconto. */
  const linhasSelecionadas = useMemo(
    () => planos
      .filter((p) => (selecionados[p.id] || 0) > 0)
      .map((p) => ({
        plano_id: p.id,
        precoTabela: precoEfetivo(p, blackAtivo),
        quantidade: selecionados[p.id] || 0,
      })),
    [planos, selecionados, blackAtivo],
  );

  const resumo = useMemo(
    () => resumoDosDescontos(linhasSelecionadas, descontos),
    [linhasSelecionadas, descontos],
  );

  /** O que vai ao cliente: ja' com desconto. */
  const totalSetup = resumo.totalComDesconto;

  /**
   * Edicao de desconto so' existe quando o pai manda o callback. Sem ele a
   * tela segue como era, mostrando o preco de tabela -- e' o que mantem o
   * perfil "Produtor Experiente" e a "Revenda Lemon" intocados.
   */
  const podeDescontar = typeof onDescontosChange === 'function';

  /**
   * O que esta' sendo digitado, por campo.
   *
   * Sem rascunho, digitar "1" em "1100" reescreveria o desconto a cada tecla e
   * o campo brigaria com quem digita. O valor so' e' aplicado ao sair do campo
   * ou no Enter.
   */
  const [rascunho, setRascunho] = useState<Record<string, string>>({});
  const digitar = (chave: string, valor: string) =>
    setRascunho((r) => ({ ...r, [chave]: valor }));

  const numero = (texto: string | undefined) => {
    const n = Number(String(texto ?? '').replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : 0;
  };

  const setDesconto = (id: string, desconto: number) => {
    if (!onDescontosChange) return;
    const next = { ...descontos };
    if (desconto > 0) next[id] = desconto;
    else delete next[id];
    onDescontosChange(next);
    // Limpa os tres rascunhos do plano: os campos voltam a refletir o aplicado.
    setRascunho((r) => {
      const n = { ...r };
      delete n[`${id}:valor`]; delete n[`${id}:pct`]; delete n[`${id}:final`];
      return n;
    });
  };

  const aplicarValor = (id: string, precoTabela: number) => {
    const bruto = rascunho[`${id}:valor`];
    if (bruto === undefined) return;
    // Trava no preco de tabela: 100% e' o maximo, e preco negativo nao existe.
    setDesconto(id, Math.max(0, Math.min(numero(bruto), precoTabela)));
  };

  const aplicarPercentual = (id: string, precoTabela: number) => {
    const bruto = rascunho[`${id}:pct`];
    if (bruto === undefined) return;
    setDesconto(id, descontoDoPercentual(precoTabela, numero(bruto)));
  };

  const aplicarFinal = (id: string, precoTabela: number) => {
    const bruto = rascunho[`${id}:final`];
    if (bruto === undefined) return;
    setDesconto(id, descontoParaPrecoFinal(precoTabela, numero(bruto)));
  };

  const setQtd = (id: string, qtd: number) => {
    const q = Math.max(0, Math.floor(qtd));
    const next = { ...selecionados };
    if (q === 0) delete next[id];
    else next[id] = q;
    onSelecionadosChange(next);
    // Tirar o plano tira o desconto dele. Sem isto, re-selecionar o plano
    // traria de volta um desconto que ninguem concedeu de novo -- e' o tipo de
    // valor que ressuscita calado e so' aparece no total.
    if (q === 0) setDesconto(id, 0);
  };

  // Tela inicial: escolha de perfil
  if (!perfil) {
    return (
      <div className="space-y-4">
        <h3 className="font-semibold text-lg flex items-center gap-2">
          <Settings2 className="w-5 h-5" />
          Custo de Setup
        </h3>
        <p className="text-sm text-muted-foreground">
          Selecione o perfil do produtor para ver os planos disponíveis.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onPerfilChange('novo_produtor')}
            className="text-left rounded-xl border-2 border-primary/30 bg-card p-6 transition-all hover:border-primary hover:shadow-md focus:outline-none focus:ring-2 focus:ring-primary"
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="rounded-lg bg-primary/10 p-2.5">
                <Sparkles className="h-6 w-6 text-primary" />
              </div>
              <h4 className="text-lg font-bold">NOVO PRODUTOR</h4>
            </div>
            <p className="text-sm text-muted-foreground">
              Para clientes que estão iniciando a marca. Planos completos de criação (rótulos, branding, páginas de venda).
            </p>
          </button>

          <button
            type="button"
            onClick={() => onPerfilChange('produtor_experiente')}
            className="text-left rounded-xl border-2 border-amber-400/40 bg-card p-6 transition-all hover:border-amber-500 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-amber-500"
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="rounded-lg bg-amber-500/10 p-2.5">
                <Trophy className="h-6 w-6 text-amber-600" />
              </div>
              <h4 className="text-lg font-bold">PRODUTOR EXPERIENTE</h4>
            </div>
            <p className="text-sm text-muted-foreground mb-3">
              Para clientes com operação rodando. Orçamento mais enxuto, focado em itens pontuais.
            </p>
            <div className="flex items-start gap-2 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 p-2">
              <AlertTriangle className="h-3.5 w-3.5 text-amber-600 mt-0.5 shrink-0" />
              <p className="text-xs text-amber-800 dark:text-amber-300">
                <strong>Obs:</strong> Precisa ter histórico de vendas do(s) produto(s) orçado(s).
              </p>
            </div>
          </button>

          <button
            type="button"
            disabled={!revendaDisponivel}
            onClick={() => revendaDisponivel && onPerfilChange('revenda_lemon')}
            className={cn(
              'text-left rounded-xl border-2 p-6 transition-all focus:outline-none focus:ring-2',
              revendaDisponivel
                ? 'border-emerald-400/40 bg-card hover:border-emerald-500 hover:shadow-md focus:ring-emerald-500 cursor-pointer'
                : 'border-muted bg-muted/30 opacity-70 cursor-not-allowed'
            )}
          >
            <div className="flex items-center gap-3 mb-3">
              <div className={cn('rounded-lg p-2.5', revendaDisponivel ? 'bg-emerald-500/10' : 'bg-muted')}>
                {revendaDisponivel ? (
                  <Store className="h-6 w-6 text-emerald-600" />
                ) : (
                  <Lock className="h-6 w-6 text-muted-foreground" />
                )}
              </div>
              <h4 className="text-lg font-bold">REVENDA LEMON</h4>
            </div>
            <p className="text-sm text-muted-foreground mb-3">
              Para clientes que apenas revendem produtos Lemon. Sem custo de setup — apenas custo de produção.
            </p>
            {!revendaDisponivel && (
              <div className="flex items-start gap-2 rounded-md bg-muted border p-2">
                <AlertTriangle className="h-3.5 w-3.5 text-muted-foreground mt-0.5 shrink-0" />
                <p className="text-xs text-muted-foreground">
                  {revendaMotivoBloqueio || 'Disponível apenas quando todos os itens são fórmulas do Catálogo.'}
                </p>
              </div>
            )}
          </button>
        </div>
      </div>
    );
  }

  // Seleção de planos
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-lg flex items-center gap-2">
          <Settings2 className="w-5 h-5" />
          Custo de Setup —{' '}
          <Badge
            variant={perfil === 'novo_produtor' ? 'default' : 'outline'}
            className={cn(
              perfil === 'produtor_experiente' && 'border-amber-500 text-amber-700',
              perfil === 'revenda_lemon' && 'border-emerald-500 text-emerald-700'
            )}
          >
            {perfil === 'novo_produtor' ? 'Novo Produtor' : perfil === 'produtor_experiente' ? 'Produtor Experiente' : 'Revenda Lemon'}
          </Badge>
        </h3>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            onPerfilChange(null);
            onSelecionadosChange({});
          }}
        >
          <ArrowLeft className="w-4 h-4 mr-1" /> Trocar perfil
        </Button>
      </div>

      {perfil === 'revenda_lemon' ? (
        <Card className="bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-300">
          <CardContent className="p-6 space-y-2">
            <div className="flex items-center gap-2">
              <Store className="w-5 h-5 text-emerald-600" />
              <h4 className="font-semibold">Revenda Lemon selecionada</h4>
            </div>
            <p className="text-sm text-muted-foreground">
              Este orçamento segue <strong>sem custo de setup</strong> — apenas o custo de produção dos itens do Catálogo.
            </p>
            <Separator className="my-2" />
            <div className="flex justify-between items-center">
              <span className="font-semibold">Total do Setup</span>
              <span className="text-2xl font-bold text-emerald-700">{formatCurrency(0)}</span>
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
      <p className="text-sm text-muted-foreground">
        {renderCustomBody
          ? 'Configure os itens, custos e margem do setup personalizado abaixo.'
          : 'Selecione um ou mais planos e ajuste a quantidade. Combinações são permitidas (ex.: 1 Start + 1 Branding).'}
      </p>

      {renderCustomBody ? (
        <>{renderCustomBody}</>
      ) : (
        <>
      {isLoading && (
        <p className="text-sm text-muted-foreground">Carregando planos...</p>
      )}

      {!isLoading && planos.length === 0 && (
        <div className="py-8 text-center border rounded-lg bg-muted/30">
          <Settings2 className="w-10 h-10 mx-auto text-muted-foreground mb-2" />
          <p className="text-muted-foreground">Nenhum plano cadastrado para este perfil ainda.</p>
          <p className="text-xs text-muted-foreground mt-1">Cadastre planos em Configurações para começar a usar.</p>
        </div>
      )}

      {(() => {
        const renderCard = (p: SetupPlano) => {
          const qtd = selecionados[p.id] || 0;
          const sel = qtd > 0;
          const preco = precoEfetivo(p, blackAtivo);
          const comDesconto = isAvulso(p) && blackAtivo;
          const descontoDoPlano = descontos[p.id] ?? 0;
          const precoFinal = precoComDesconto(preco, descontoDoPlano);
          const temDescontoNegociado = descontoDoPlano > 0;
          const bullets = parseEntregaveisMd(p.entregaveis_md).map((b) =>
            b.replace(/\*\*/g, '').replace(/^[✅❌🤝]\s*/u, '').trim()
          );
          return (
            <Card
              key={p.id}
              className={cn(
                'flex flex-col overflow-hidden transition-all',
                sel ? 'border-primary ring-2 ring-primary/30 shadow-md' : 'hover:border-primary/40'
              )}
            >
              <CardContent className="p-0 flex flex-col flex-1">
                {/* Cabeçalho */}
                <div className={cn('px-4 pt-4 pb-3', sel ? 'bg-primary/10' : 'bg-muted/40')}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h4 className="font-extrabold text-lg tracking-tight uppercase">{p.nome}</h4>
                      {p.descricao_curta && (
                        <Badge variant="secondary" className="mt-1.5 text-[11px] font-semibold">
                          {p.descricao_curta}
                        </Badge>
                      )}
                      {comDesconto && (
                        <Badge className="mt-1.5 ml-1.5 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-600">
                          Desconto Plano Black aplicado
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setQtd(p.id, qtd - 1)}
                        disabled={qtd <= 0}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </Button>
                      <Input
                        type="number"
                        min={0}
                        className="w-14 h-8 text-center"
                        value={qtd}
                        onChange={(e) => setQtd(p.id, parseInt(e.target.value) || 0)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setQtd(p.id, qtd + 1)}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Entregáveis */}
                <div className="px-4 py-3 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                    Entregáveis
                  </p>
                  <ul className="space-y-1.5">
                    {bullets.map((b, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm leading-snug">
                        <Check className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
                        <span className="text-foreground/90">{b}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Preço */}
                <div className="border-t px-4 py-3 flex items-center justify-between bg-card">
                  <span className="text-xs text-muted-foreground">Investimento</span>
                  <div className="text-right">
                    {(comDesconto || temDescontoNegociado) && (
                      <div className="text-xs text-muted-foreground line-through">
                        {formatCurrency(comDesconto ? p.preco_fixo : preco)}
                      </div>
                    )}
                    <div className="text-xl font-extrabold text-primary leading-none">
                      {formatCurrency(precoFinal)}
                    </div>
                    {sel && qtd > 1 && (
                      <div className="text-xs text-muted-foreground mt-1">
                        Subtotal ({qtd}x): <strong>{formatCurrency(precoFinal * qtd)}</strong>
                      </div>
                    )}
                  </div>
                </div>

                {/* Desconto negociado -- so' aparece no plano escolhido, porque
                    desconto em plano nao selecionado nao vai a lugar nenhum e
                    confundiria a conferencia do total. */}
                {sel && podeDescontar && (
                  <div className="border-t px-4 py-3 bg-muted/30 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium flex items-center gap-1">
                        <Tag className="w-3.5 h-3.5" />
                        Desconto negociado
                      </span>
                      {descontoDoPlano > 0 && (
                        <button
                          type="button"
                          className="text-[11px] text-muted-foreground underline underline-offset-2"
                          onClick={() => setDesconto(p.id, 0)}
                        >
                          tirar desconto
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Desconto R$</Label>
                        <Input
                          value={rascunho[`${p.id}:valor`] ?? (descontoDoPlano || '')}
                          onChange={(e) => digitar(`${p.id}:valor`, e.target.value)}
                          onBlur={() => aplicarValor(p.id, preco)}
                          onKeyDown={(e) => { if (e.key === 'Enter') aplicarValor(p.id, preco); }}
                          inputMode="decimal"
                          placeholder="0,00"
                          className="h-8 text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Desconto %</Label>
                        <Input
                          value={rascunho[`${p.id}:pct`] ?? (descontoDoPlano > 0
                            ? percentualDoDesconto(preco, descontoDoPlano).toFixed(2).replace('.', ',')
                            : '')}
                          onChange={(e) => digitar(`${p.id}:pct`, e.target.value)}
                          onBlur={() => aplicarPercentual(p.id, preco)}
                          onKeyDown={(e) => { if (e.key === 'Enter') aplicarPercentual(p.id, preco); }}
                          inputMode="decimal"
                          placeholder="0"
                          className="h-8 text-right"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Preço final</Label>
                        <Input
                          value={rascunho[`${p.id}:final`] ?? String(precoFinal).replace('.', ',')}
                          onChange={(e) => digitar(`${p.id}:final`, e.target.value)}
                          onBlur={() => aplicarFinal(p.id, preco)}
                          onKeyDown={(e) => { if (e.key === 'Enter') aplicarFinal(p.id, preco); }}
                          inputMode="decimal"
                          className="h-8 text-right font-semibold"
                        />
                      </div>
                    </div>
                    {descontoDoPlano > 0 && (
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(preco)} → <strong>{formatCurrency(precoFinal)}</strong>
                        {' '}(−{percentualDoDesconto(preco, descontoDoPlano).toFixed(1).replace('.', ',')}%)
                        {qtd > 1 && <> · {formatCurrency(descontoDoPlano * qtd)} no total</>}
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        };

        return (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {planosCatalogo.map(renderCard)}
            </div>

            {avulsos.length > 0 && (
              <div className="space-y-3">
                <div>
                  <h4 className="font-semibold text-base">Entregáveis avulsos</h4>
                  <p className="text-xs text-muted-foreground">
                    Podem ser somados a qualquer plano. Clientes com Plano Black têm preço promocional.
                  </p>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">{avulsos.map(renderCard)}</div>
              </div>
            )}
          </div>
        );
      })()}

      {totalSetup > 0 && (
        <Card className="bg-primary/5 border-primary/30">
          <CardContent className="p-4">
            <div className="flex justify-between items-center">
              <span className="font-semibold">Total do Setup</span>
              <div className="text-right">
                {resumo.descontoTotal > 0 && (
                  <div className="text-sm text-muted-foreground line-through leading-none">
                    {formatCurrency(resumo.totalTabela)}
                  </div>
                )}
                <span className="text-2xl font-bold text-primary">{formatCurrency(totalSetup)}</span>
              </div>
            </div>
            {resumo.descontoTotal > 0 && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
                Desconto concedido: <strong>{formatCurrency(resumo.descontoTotal)}</strong>
                {' '}({resumo.descontoPercentual.toFixed(1).replace('.', ',')}% do total)
                {' '}em {resumo.planosComDesconto} {resumo.planosComDesconto === 1 ? 'plano' : 'planos'}
              </p>
            )}
            <Separator className="my-2" />
            <p className="text-xs text-muted-foreground">
              Preço fixo: o valor dos planos vai direto para o subtotal de serviços, sem aplicação de margem adicional.
            </p>
          </CardContent>
        </Card>
      )}

      {totalSetup === 0 && planos.length > 0 && (
        <div className="py-4 text-center border rounded-lg bg-muted/30">
          <p className="text-xs text-muted-foreground">Esta seção é opcional. Selecione um plano se houver setup.</p>
        </div>
      )}
        </>
      )}
        </>
      )}
    </div>
  );
};

export default SetupPlanosStep;

// Helpers reaproveitados em GerarOrcamentoDialog
/**
 * Os planos escolhidos, com o preco que vai ao cliente.
 *
 * Ponto UNICO onde o desconto entra no preco. Dai' ele chega sozinho ao total
 * do orcamento, ao `servicos_marca` gravado e ao PDF -- aplicar o desconto em
 * cada um desses lugares seria ter tres chances de esquecer um.
 */
export function buildPlanosSelecionados(
  planos: SetupPlano[],
  selecionados: Record<string, number>,
  descontos: DescontosPorPlano = {}
): PlanoSelecionado[] {
  const blackAtivo = planos.some((p) => isPlanoBlack(p) && (selecionados[p.id] || 0) > 0);
  return planos
    .filter((p) => (selecionados[p.id] || 0) > 0)
    .map((p) => {
      const precoTabela = precoEfetivo(p, blackAtivo);
      const desconto = descontos[p.id] ?? 0;
      return {
        plano_id: p.id,
        nome: p.nome,
        preco_unitario: precoComDesconto(precoTabela, desconto),
        preco_tabela: precoTabela,
        desconto_unitario: precoTabela - precoComDesconto(precoTabela, desconto),
        quantidade: selecionados[p.id],
        descricao: p.descricao_curta,
        entregaveis_md: p.entregaveis_md,
        perfil: p.perfil,
      };
    });
}
