/**
 * Importacao do "RELATORIO DE VENDAS.xlsx".
 *
 * Le o arquivo no navegador, mostra o que entendeu e SO' GRAVA depois que
 * alguem conferiu. Em duas etapas de proposito: a planilha tem 113 vendas e
 * nenhuma delas vale gravar no escuro.
 *
 * O que nao e' importado: a comissao lancada na planilha. Ela e' recalculada
 * pela regra, porque os valores de la' tem erro nos dois sentidos -- comissao
 * cheia paga antes de o dinheiro entrar (agosto) e parcela recebida sem
 * comissao nenhuma lancada (maio, julho).
 */

import { useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { aviso as toast } from '@/lib/avisos';
import { formatCurrency } from '@/lib/unitConversion';
import { supabase } from '@/integrations/supabase/client';
import {
  importarAba, resumoDaImportacao,
  type AvisoImportacao, type MotivoAviso, type VendaImportada,
} from '@/lib/importarRelatorioVendas';
import { primeiroDia, type Vendedor } from '@/hooks/useComissionamento';

const EXPLICACAO: Record<MotivoAviso, string> = {
  vendedor_desconhecido:
    'A grafia do consultor não casou com nenhum vendedor cadastrado. Cadastre o vendedor (ou adicione a grafia como alternativa) e importe de novo — estas vendas NÃO são gravadas.',
  celula_de_mes_com_texto:
    'A coluna do mês tem texto em vez de valor. O recebimento não foi importado; lance à mão.',
  comissao_na_coluna_de_caixa:
    'A coluna do mês tem o valor da COMISSÃO, não o recebido. Importar isso viraria faturamento errado, então ficou de fora; lance o recebido à mão.',
  sem_recebimento:
    'A venda entrou, mas sem nenhum recebimento. Ela aparece em "Em aberto" até alguém lançar quando o dinheiro entrou.',
  recebimento_acima_do_total:
    'A soma dos recebimentos passa do total da venda. Vale conferir: ou o total está baixo, ou um recebimento está duplicado.',
  divisao_nao_cobre_total:
    'Nova venda + recompra não somam o total. A sobra foi para recompra (1%), que é o percentual menor, para não inflar comissão com base em palpite.',
  sem_data_de_pagamento:
    'A venda não tem data de pagamento. Não impede nada, mas vale preencher.',
  recebimento_derivado_da_comissao:
    'A aba não registrou o valor recebido em lugar nenhum (outubro inteiro está assim). O recebido foi reconstruído a partir da comissão lançada: é conta exata, mas depende de a comissão da planilha estar certa. Confira estas.',
  comissao_mista_nao_derivavel:
    'Venda com nova venda e recompra juntas e sem o recebido na aba. As duas taxas se somam na mesma célula e não dá para separar sem inventar. Lance o recebido à mão.',
  cliente_na_coluna_do_pedido:
    'O nome do cliente estava na coluna do PEDIDO. A venda foi importada com esse nome e sem número de pedido.',
};

/* Ver a nota em useComissionamento.ts: tipos gerados do Supabase ainda nao
   conhecem estas tabelas. */
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
const TABELA_VENDAS = 'comissao_vendas' as any;
/* eslint-disable-next-line @typescript-eslint/no-explicit-any */
const TABELA_RECEBIMENTOS = 'comissao_recebimentos' as any;

const GRAVE: MotivoAviso[] = ['vendedor_desconhecido', 'recebimento_acima_do_total', 'divisao_nao_cobre_total'];

interface Props {
  vendedores: Vendedor[];
  onFechar: () => void;
  onImportado: () => void;
}

export default function ImportarRelatorioDialog({ vendedores, onFechar, onImportado }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [lendo, setLendo] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [ano, setAno] = useState(String(new Date().getFullYear()));
  const [vendas, setVendas] = useState<VendaImportada[] | null>(null);
  const [avisos, setAvisos] = useState<AvisoImportacao[]>([]);
  const [porAba, setPorAba] = useState<{ aba: string; vendas: number; recebimentos: number; faturamento: number }[]>([]);
  const [incluirSemVendedor, setIncluirSemVendedor] = useState(false);
  const [nomeArquivo, setNomeArquivo] = useState('');

  const lerArquivo = async (arquivo: File) => {
    setLendo(true);
    setVendas(null);
    try {
      // Carregado so' na hora: o `xlsx` sao ~400 KB que nao fazem falta em
      // nenhuma outra tela.
      const XLSX = await import('xlsx');
      const bytes = await arquivo.arrayBuffer();
      const wb = XLSX.read(bytes, { type: 'array', cellDates: true });

      const todas: VendaImportada[] = [];
      const todosAvisos: AvisoImportacao[] = [];
      const resumoAbas: typeof porAba = [];

      for (const nomeAba of wb.SheetNames) {
        const linhas = XLSX.utils.sheet_to_json(wb.Sheets[nomeAba], {
          header: 1, defval: null, blankrows: true,
        }) as unknown[][];
        const r = importarAba(nomeAba, linhas, { ano: Number(ano) || new Date().getFullYear(), vendedores });
        const resumo = resumoDaImportacao(r);
        if (resumo.vendas > 0 || resumo.avisos > 0) {
          resumoAbas.push({
            aba: nomeAba,
            vendas: resumo.vendas,
            recebimentos: resumo.recebimentos,
            faturamento: resumo.faturamentoImportado,
          });
        }
        todas.push(...r.vendas);
        todosAvisos.push(...r.avisos);
      }

      setVendas(todas);
      setAvisos(todosAvisos);
      setPorAba(resumoAbas);
      setNomeArquivo(arquivo.name);
      if (todas.length === 0) {
        toast.error('Nenhuma venda encontrada. O arquivo é o RELATÓRIO DE VENDAS?');
      }
    } catch (e) {
      toast.error((e as Error)?.message || 'Não deu para ler o arquivo');
    } finally {
      setLendo(false);
    }
  };

  const gravar = async () => {
    if (!vendas) return;
    const aGravar = vendas.filter((v) => v.vendedorId || incluirSemVendedor);
    const semVendedor = aGravar.filter((v) => !v.vendedorId);
    if (semVendedor.length > 0) {
      toast.error('Venda sem vendedor não pode ser gravada: o banco exige o vínculo.');
      return;
    }
    if (aGravar.length === 0) {
      toast.error('Nada para gravar.');
      return;
    }

    setGravando(true);
    let gravadas = 0;
    let recebimentosGravados = 0;
    const falhas: string[] = [];

    try {
      for (const v of aGravar) {
        const { data, error } = await supabase
          .from(TABELA_VENDAS)
          .insert({
            pedido: v.pedido,
            cliente_nome: v.clienteNome,
            cnpj: v.cnpj,
            vendedor_id: v.vendedorId,
            data_pagamento: v.dataPagamento,
            competencia: primeiroDia(v.competencia),
            valor_total: v.valorTotal,
            valor_nova_venda: v.valorNovaVenda,
            valor_recompra: v.valorRecompra,
            canal: v.canal,
            observacao: v.observacao,
          })
          .select('id')
          .single();

        if (error || !data) {
          falhas.push(`${v.clienteNome}: ${error?.message ?? 'sem id'}`);
          continue;
        }
        gravadas++;

        if (v.recebimentos.length > 0) {
          const { error: erroReceb } = await supabase.from(TABELA_RECEBIMENTOS).insert(
            v.recebimentos.map((r) => ({
              venda_id: String((data as unknown as { id: string }).id),
              competencia: primeiroDia(r.mes),
              valor: r.valor,
              forma: v.canal === 'direto' ? 'pix' : 'plataforma',
              previsto: false,
              observacao: r.origem === 'derivado_da_comissao'
                ? 'Valor reconstruído da comissão da planilha — conferir'
                : null,
            })),
          );
          if (erroReceb) falhas.push(`${v.clienteNome} (recebimentos): ${erroReceb.message}`);
          else recebimentosGravados += v.recebimentos.length;
        }
      }

      onImportado();
      if (falhas.length === 0) {
        toast.success(`${gravadas} venda(s) e ${recebimentosGravados} recebimento(s) importados`);
        onFechar();
      } else {
        toast.error(`${gravadas} gravadas, ${falhas.length} falharam. Primeira: ${falhas[0]}`);
      }
    } finally {
      setGravando(false);
    }
  };

  const resumo = vendas ? {
    vendas: vendas.length,
    comVendedor: vendas.filter((v) => v.vendedorId).length,
    semVendedor: vendas.filter((v) => !v.vendedorId).length,
    recebimentos: vendas.reduce((a, v) => a + v.recebimentos.length, 0),
    derivados: vendas.reduce((a, v) => a + v.recebimentos.filter((r) => r.origem === 'derivado_da_comissao').length, 0),
    totalFechado: vendas.reduce((a, v) => a + v.valorTotal, 0),
    recebido: vendas.reduce((a, v) => a + v.recebimentos.reduce((b, r) => b + r.valor, 0), 0),
  } : null;

  const agrupados = avisos.reduce<Record<string, AvisoImportacao[]>>((acc, a) => {
    (acc[a.motivo] ||= []).push(a);
    return acc;
  }, {});

  return (
    <Dialog open onOpenChange={(o) => !o && onFechar()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Importar RELATÓRIO DE VENDAS</DialogTitle>
          <DialogDescription>
            Lê todas as abas de mês do arquivo. A comissão da planilha NÃO é importada —
            ela é recalculada pela regra, porque os valores de lá têm erro nos dois sentidos.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {vendedores.length === 0 && (
            <div className="rounded border border-destructive/50 bg-destructive/5 p-3 text-sm">
              Cadastre os vendedores antes de importar. A importação casa cada venda com o
              vendedor pelo nome, e sem ninguém cadastrado nada é aproveitado.
            </div>
          )}

          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Ano das abas</Label>
              <Input value={ano} onChange={(e) => setAno(e.target.value)} className="h-9 w-24"
                inputMode="numeric" />
            </div>
            <input ref={inputRef} type="file" accept=".xlsx,.xls" className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) lerArquivo(f);
                e.target.value = '';
              }} />
            <Button variant="outline" disabled={lendo || vendedores.length === 0}
              onClick={() => inputRef.current?.click()}>
              {lendo ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <FileSpreadsheet className="w-4 h-4 mr-1" />}
              {nomeArquivo || 'Escolher arquivo'}
            </Button>
            <p className="text-xs text-muted-foreground">
              As abas devem se chamar ABRIL, MAIO, … O ano vem daqui.
            </p>
          </div>

          {resumo && (
            <>
              <div className="grid gap-2 sm:grid-cols-4 text-sm">
                <Caixa rotulo="Vendas" valor={String(resumo.vendas)} />
                <Caixa rotulo="Recebimentos" valor={String(resumo.recebimentos)} />
                <Caixa rotulo="Total fechado" valor={formatCurrency(resumo.totalFechado)} />
                <Caixa rotulo="Recebido" valor={formatCurrency(resumo.recebido)} />
              </div>

              {porAba.length > 0 && (
                <div className="rounded border divide-y text-sm">
                  {porAba.map((a) => (
                    <div key={a.aba} className="p-2 flex items-center gap-3">
                      <span className="font-medium w-24">{a.aba}</span>
                      <span className="text-xs text-muted-foreground">{a.vendas} venda(s)</span>
                      <span className="text-xs text-muted-foreground">{a.recebimentos} receb.</span>
                      <span className="num text-xs ml-auto">{formatCurrency(a.faturamento)}</span>
                    </div>
                  ))}
                </div>
              )}

              {resumo.semVendedor > 0 && (
                <div className="rounded border border-destructive/50 bg-destructive/5 p-3 space-y-2">
                  <p className="text-sm font-medium flex items-center gap-1">
                    <AlertTriangle className="w-4 h-4" />
                    {resumo.semVendedor} venda(s) sem vendedor casado
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Estas não podem ser gravadas: o banco exige o vínculo com o vendedor.
                    Cadastre a pessoa (ou adicione a grafia como alternativa) e leia o arquivo
                    de novo. As {resumo.comVendedor} restantes podem ir agora.
                  </p>
                  <div className="flex flex-wrap gap-1">
                    {[...new Set(vendas!.filter((v) => !v.vendedorId).map((v) => v.vendedorGrafia || '(vazio)'))]
                      .map((g) => <Badge key={g} variant="destructive" className="text-[10px]">{g}</Badge>)}
                  </div>
                </div>
              )}

              {resumo.derivados > 0 && (
                <div className="rounded border border-amber-500/50 bg-amber-500/5 p-3 text-sm">
                  <p className="font-medium flex items-center gap-1">
                    <AlertTriangle className="w-4 h-4" />
                    {resumo.derivados} recebimento(s) reconstruído(s) da comissão
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {EXPLICACAO.recebimento_derivado_da_comissao}
                  </p>
                </div>
              )}

              {Object.keys(agrupados).length > 0 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium">O que precisa do seu olho</p>
                  {Object.entries(agrupados)
                    .sort((a, b) => b[1].length - a[1].length)
                    .map(([motivo, lista]) => (
                      <details key={motivo} className="rounded border p-2">
                        <summary className="text-sm cursor-pointer flex items-center gap-2">
                          <Badge variant={GRAVE.includes(motivo as MotivoAviso) ? 'destructive' : 'secondary'}
                            className="text-[10px]">
                            {lista.length}
                          </Badge>
                          {motivo.replace(/_/g, ' ')}
                        </summary>
                        <p className="text-xs text-muted-foreground mt-2">
                          {EXPLICACAO[motivo as MotivoAviso] ?? ''}
                        </p>
                        <ul className="mt-2 space-y-0.5 max-h-40 overflow-y-auto">
                          {lista.map((a, i) => (
                            <li key={i} className="text-xs font-mono text-muted-foreground">
                              {a.aba} L{a.linha} · {a.cliente.slice(0, 34)} · {a.detalhe}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ))}
                </div>
              )}

              {resumo.semVendedor === 0 && avisos.length === 0 && (
                <p className="text-sm text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> Tudo entendido, sem pendência.
                </p>
              )}
            </>
          )}
        </div>

        <DialogFooter className="flex-col sm:flex-row gap-2">
          {resumo && resumo.semVendedor > 0 && (
            <label className="flex items-center gap-2 text-xs mr-auto">
              <Checkbox checked={incluirSemVendedor} onCheckedChange={(c) => setIncluirSemVendedor(!!c)} />
              tentar gravar também as sem vendedor (vai falhar)
            </label>
          )}
          <Button variant="outline" onClick={onFechar}>Cancelar</Button>
          <Button disabled={!resumo || gravando || resumo.comVendedor === 0} onClick={gravar}>
            {gravando ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Upload className="w-4 h-4 mr-1" />}
            Gravar {resumo ? resumo.comVendedor : 0} venda(s)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Caixa({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="rounded border p-2">
      <p className="text-[10px] uppercase text-muted-foreground">{rotulo}</p>
      <p className="num font-semibold">{valor}</p>
    </div>
  );
}
