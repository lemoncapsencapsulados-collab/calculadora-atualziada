/**
 * Uma venda e os recebimentos dela.
 *
 * A venda guarda a divisao entre nova venda e recompra; os recebimentos
 * guardam QUANDO o dinheiro entrou. Separar as duas coisas e' o que a planilha
 * nao fazia: la', uma coluna por mes acabava com comissao, texto e parcela
 * futura na mesma celula.
 *
 * O botao "cartao de credito" existe porque e' o caso mais comum e o mais
 * facil de errar: parcelado no cartao, a Lemon recebe tudo de uma vez (com
 * antecipacao), entao e' UM recebimento cheio no mes -- nao tres.
 */

import { useMemo, useState } from 'react';
import type { UseMutationResult } from '@tanstack/react-query';
import { AlertTriangle, CreditCard, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { aviso as toast } from '@/lib/avisos';
import { arredondarReais } from '@/lib/utils';
import { formatCurrency } from '@/lib/unitConversion';
import { comissaoCheia, comissaoPorRecebimento } from '@/lib/comissaoVendas';
import {
  mesDaCompetencia, primeiroDia,
  type Recebimento, type Venda, type Vendedor,
} from '@/hooks/useComissionamento';

const FORMAS = [
  { valor: 'pix', rotulo: 'Pix' },
  { valor: 'cartao', rotulo: 'Cartão de crédito' },
  { valor: 'boleto', rotulo: 'Boleto' },
  { valor: 'transferencia', rotulo: 'Transferência' },
  { valor: 'plataforma', rotulo: 'Plataforma (Monetizze/Braip/TikTok)' },
  { valor: 'outro', rotulo: 'Outro' },
];

const CANAIS = ['direto', 'monetizze', 'braip', 'tiktok', 'outro'];

const num = (s: string) => Number(String(s).replace(',', '.')) || 0;

interface Props {
  venda: Venda | null;
  vendedores: Vendedor[];
  mesSugerido: string;
  onFechar: () => void;
  salvarVenda: UseMutationResult<unknown, Error, Partial<Venda> & { cliente_nome: string; vendedor_id: string }, unknown>;
  salvarRecebimento: UseMutationResult<unknown, Error, Partial<Recebimento> & { venda_id: string; competencia: string; valor: number }, unknown>;
  excluirRecebimento: UseMutationResult<unknown, Error, string, unknown>;
}

export default function VendaComissaoDialog({
  venda, vendedores, mesSugerido, onFechar,
  salvarVenda, salvarRecebimento, excluirRecebimento,
}: Props) {
  const [pedido, setPedido] = useState(venda?.pedido ?? '');
  const [cliente, setCliente] = useState(venda?.cliente_nome ?? '');
  const [cnpj, setCnpj] = useState(venda?.cnpj ?? '');
  const [vendedorId, setVendedorId] = useState(venda?.vendedor_id ?? '');
  const [dataPagamento, setDataPagamento] = useState(venda?.data_pagamento ?? '');
  const [competencia, setCompetencia] = useState(
    venda ? mesDaCompetencia(venda.competencia) : mesSugerido,
  );
  const [total, setTotal] = useState(String(venda?.valor_total ?? ''));
  const [nova, setNova] = useState(String(venda?.valor_nova_venda ?? ''));
  const [recompra, setRecompra] = useState(String(venda?.valor_recompra ?? ''));
  const [canal, setCanal] = useState(venda?.canal ?? 'direto');
  const [observacao, setObservacao] = useState(venda?.observacao ?? '');

  const vendedor = vendedores.find((v) => v.id === vendedorId);
  // Em useMemo porque entra como dependencia de outros useMemo: objeto novo a
  // cada render faria a comissao ser recalculada sem nada ter mudado.
  const percentuais = useMemo(
    () => (vendedor
      ? { novaVenda: vendedor.percentual_nova_venda, recompra: vendedor.percentual_recompra }
      : undefined),
    [vendedor],
  );

  const recebimentos = useMemo(
    () => venda?.comissao_recebimentos ?? [],
    [venda],
  );

  const divisao = useMemo(() => {
    const t = num(total), n = num(nova), r = num(recompra);
    return { total: t, nova: n, recompra: r, sobra: arredondarReais(t - n - r) };
  }, [total, nova, recompra]);

  const cheia = useMemo(
    () => comissaoCheia(
      { valorTotal: divisao.total, valorNovaVenda: divisao.nova, valorRecompra: divisao.recompra },
      percentuais,
    ),
    [divisao, percentuais],
  );

  const parcelasCalculadas = useMemo(() => {
    if (!venda) return [];
    return comissaoPorRecebimento(
      { valorTotal: divisao.total, valorNovaVenda: divisao.nova, valorRecompra: divisao.recompra },
      recebimentos.map((r) => ({
        mes: mesDaCompetencia(r.competencia),
        valor: Number(r.valor) || 0,
        previsto: !!r.previsto,
      })),
      percentuais,
    );
  }, [venda, recebimentos, divisao, percentuais]);

  // O banco recusa divisao que nao cobre o total; barrar aqui dá a mensagem
  // em português em vez de um erro de constraint.
  const divisaoInvalida = divisao.total > 0 && Math.abs(divisao.sobra) > 0.01;
  const podeSalvar = !!cliente.trim() && !!vendedorId && divisao.total > 0 && !divisaoInvalida;

  const aplicarTudoEm = (campo: 'nova' | 'recompra') => {
    if (campo === 'nova') { setNova(String(divisao.total)); setRecompra('0'); }
    else { setRecompra(String(divisao.total)); setNova('0'); }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{venda ? 'Editar venda' : 'Nova venda'}</DialogTitle>
          <DialogDescription>
            A divisão entre nova venda e recompra é do PRODUTO, não do produtor: produto
            que o cliente nunca pediu é nova venda (5%), o que ele já pedia é recompra (1%).
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Pedido</Label>
              <Input value={pedido} onChange={(e) => setPedido(e.target.value)} placeholder="571 ou 129-01" />
            </div>
            <div className="space-y-1">
              <Label>Vendedor</Label>
              <Select value={vendedorId} onValueChange={setVendedorId}>
                <SelectTrigger><SelectValue placeholder="Escolha" /></SelectTrigger>
                <SelectContent>
                  {vendedores.map((v) => (
                    <SelectItem key={v.id} value={v.id}>{v.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Cliente</Label>
              <Input value={cliente} onChange={(e) => setCliente(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>CNPJ</Label>
              <Input value={cnpj} onChange={(e) => setCnpj(e.target.value)} />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>Data do pagamento</Label>
              <Input type="date" value={dataPagamento} onChange={(e) => setDataPagamento(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Mês da venda</Label>
              <Input type="month" value={competencia} onChange={(e) => setCompetencia(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Canal</Label>
              <Select value={canal} onValueChange={setCanal}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CANAIS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="rounded border p-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label>Valor total</Label>
                <Input value={total} onChange={(e) => setTotal(e.target.value)} inputMode="decimal" />
              </div>
              <div className="space-y-1">
                <Label>Nova venda (5%)</Label>
                <Input value={nova} onChange={(e) => setNova(e.target.value)} inputMode="decimal" />
              </div>
              <div className="space-y-1">
                <Label>Recompra (1%)</Label>
                <Input value={recompra} onChange={(e) => setRecompra(e.target.value)} inputMode="decimal" />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Button type="button" size="sm" variant="outline" className="h-7"
                onClick={() => aplicarTudoEm('nova')}>
                tudo nova venda
              </Button>
              <Button type="button" size="sm" variant="outline" className="h-7"
                onClick={() => aplicarTudoEm('recompra')}>
                tudo recompra
              </Button>
              {divisao.sobra !== 0 && divisao.total > 0 && (
                <Button type="button" size="sm" variant="outline" className="h-7"
                  onClick={() => setRecompra(String(arredondarReais(divisao.recompra + divisao.sobra)))}>
                  jogar {formatCurrency(divisao.sobra)} na recompra
                </Button>
              )}
              <span className="num ml-auto">
                comissão cheia: <strong>{formatCurrency(cheia)}</strong>
              </span>
            </div>

            {divisaoInvalida && (
              <p className="text-xs text-destructive flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                Nova venda + recompra tem de somar o total. Faltam {formatCurrency(divisao.sobra)}.
              </p>
            )}
          </div>

          <div className="space-y-1">
            <Label>Observação</Label>
            <Textarea value={observacao} onChange={(e) => setObservacao(e.target.value)} rows={2}
              placeholder="ex.: 50% no pix e 50% em 30 dias" />
          </div>

          {venda ? (
            <Recebimentos
              venda={venda}
              parcelas={parcelasCalculadas}
              salvarRecebimento={salvarRecebimento}
              excluirRecebimento={excluirRecebimento}
            />
          ) : (
            <p className="text-xs text-muted-foreground">
              Salve a venda para lançar os recebimentos.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>Fechar</Button>
          <Button disabled={!podeSalvar} onClick={() => salvarVenda.mutate({
            id: venda?.id,
            pedido: pedido.trim() || null,
            cliente_nome: cliente.trim(),
            cnpj: cnpj.trim() || null,
            vendedor_id: vendedorId,
            data_pagamento: dataPagamento || null,
            competencia: primeiroDia(competencia),
            valor_total: divisao.total,
            valor_nova_venda: divisao.nova,
            valor_recompra: divisao.recompra,
            canal,
            observacao: observacao.trim() || null,
          }, {
            onSuccess: () => { toast.success('Venda salva'); if (!venda) onFechar(); },
            onError: (e: unknown) => toast.error((e as Error)?.message || 'Não deu para salvar'),
          })}>
            Salvar venda
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Recebimentos({ venda, parcelas, salvarRecebimento, excluirRecebimento }: {
  venda: Venda;
  parcelas: { mes: string; valorRecebido: number; comissao: number; previsto: boolean }[];
  salvarRecebimento: Props['salvarRecebimento'];
  excluirRecebimento: Props['excluirRecebimento'];
}) {
  const [mes, setMes] = useState(mesDaCompetencia(venda.competencia));
  const [valor, setValor] = useState('');
  const [forma, setForma] = useState('pix');
  const [previsto, setPrevisto] = useState(false);

  const recebimentos = [...(venda.comissao_recebimentos || [])].sort(
    (a, b) => String(a.competencia).localeCompare(String(b.competencia)),
  );
  const comissaoDe = (r: Recebimento) =>
    parcelas.find((p) => p.mes === mesDaCompetencia(r.competencia) && p.previsto === !!r.previsto)?.comissao ?? 0;

  const lancar = (dados: { valor: number; competencia: string; forma: string; previsto: boolean }) =>
    salvarRecebimento.mutate({ venda_id: venda.id, ...dados }, {
      onSuccess: () => { toast.success('Recebimento lançado'); setValor(''); },
      onError: (e: unknown) => toast.error((e as Error)?.message || 'Não deu para lançar'),
    });

  return (
    <div className="rounded border p-3 space-y-3">
      <p className="text-sm font-medium">Recebimentos</p>

      {recebimentos.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          Nenhum recebimento. Sem recebimento não há comissão — é o que garante que
          ninguém receba por dinheiro que não entrou.
        </p>
      ) : (
        <div className="divide-y rounded border">
          {recebimentos.map((r) => (
            <div key={r.id} className="p-2 flex flex-wrap items-center gap-2 text-sm">
              <span className="font-mono text-xs w-20">{mesDaCompetencia(r.competencia)}</span>
              <span className="num flex-1">{formatCurrency(Number(r.valor))}</span>
              <Badge variant="outline" className="text-[10px]">
                {FORMAS.find((f) => f.valor === r.forma)?.rotulo ?? r.forma}
              </Badge>
              {r.previsto && (
                <Badge variant="secondary" className="text-[10px] text-amber-700 dark:text-amber-400">
                  previsto
                </Badge>
              )}
              <span className="num text-xs text-muted-foreground w-24 text-right">
                comissão {formatCurrency(comissaoDe(r))}
              </span>
              {r.previsto && (
                <Button size="sm" variant="outline" className="h-7 text-[11px]"
                  onClick={() => salvarRecebimento.mutate({
                    id: r.id, venda_id: venda.id,
                    competencia: r.competencia, valor: Number(r.valor),
                    forma: r.forma, previsto: false,
                  }, {
                    onSuccess: () => toast.success('Marcado como recebido'),
                    onError: (e: unknown) => toast.error((e as Error)?.message || 'Falhou'),
                  })}>
                  caiu
                </Button>
              )}
              <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive"
                onClick={() => excluirRecebimento.mutate(r.id, {
                  onSuccess: () => toast.success('Recebimento removido'),
                  onError: (e: unknown) => toast.error((e as Error)?.message || 'Falhou'),
                })}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <div className="grid gap-2 sm:grid-cols-[110px_1fr_1fr_auto] items-end">
        <div className="space-y-1">
          <Label className="text-xs">Mês</Label>
          <Input type="month" value={mes} onChange={(e) => setMes(e.target.value)} className="h-8" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Valor</Label>
          <Input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" className="h-8" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Forma</Label>
          <Select value={forma} onValueChange={setForma}>
            <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
            <SelectContent>
              {FORMAS.map((f) => <SelectItem key={f.valor} value={f.valor}>{f.rotulo}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button size="sm" disabled={num(valor) <= 0 || !mes}
          onClick={() => lancar({ valor: num(valor), competencia: primeiroDia(mes), forma, previsto })}>
          <Plus className="w-4 h-4 mr-1" /> Lançar
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs">
          <Checkbox checked={previsto} onCheckedChange={(c) => setPrevisto(!!c)} />
          é parcela combinada que ainda não caiu
        </label>
        {/* O atalho que evita o erro mais comum da planilha: parcelar no cartao
            a comissao em tres meses. No cartao a Lemon recebe tudo de uma vez. */}
        <Button type="button" size="sm" variant="outline" className="h-7 ml-auto text-[11px]"
          onClick={() => lancar({
            valor: Number(venda.valor_total) || 0,
            competencia: venda.competencia,
            forma: 'cartao',
            previsto: false,
          })}>
          <CreditCard className="w-3.5 h-3.5 mr-1" />
          cartão: recebeu tudo no mês
        </Button>
      </div>
    </div>
  );
}
