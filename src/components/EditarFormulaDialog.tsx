import { useEffect, useMemo, useState } from 'react';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertTriangle, Plus, Save, Trash2 } from 'lucide-react';
import { aviso as toast } from '@/lib/avisos';
import { supabase } from '@/integrations/supabase/client';
import { useInsumosLeitura } from '@/hooks/useInsumosLeitura';
import { useEmbalagens } from '@/hooks/useEmbalagens';
import { usePrecificacao } from '@/hooks/usePrecificacao';
import InsumoAutocomplete from '@/components/InsumoAutocomplete';
import ConstrucaoPreco from '@/components/ConstrucaoPreco';
import { usePropagarPrecoProduto } from '@/hooks/usePropagarPrecoProduto';
import { cn } from '@/lib/utils';
import { calcularCustoInsumo, formatCurrency, formatCurrencyPrecise } from '@/lib/unitConversion';
import {
  custoMpPorPote,
  excipienteDaDoseEmGramas,
  gramasDaDose,
  numeroDeDoses,
} from '@/lib/doseFormula';
import { calcularPrecificacaoPorPreco, precoParaMargem, validarMargemPorTipo } from '@/lib/precificacaoCalculator';
import type { ConfiguracaoCustos } from '@/types/precificacao';
import type { EmbalagemItem, FormulaItem, Insumo, UnitType } from '@/types/formula';

const UNIDADES: UnitType[] = ['mcg', 'mg', 'g', 'kg', 'mL', 'L', 'UI', 'unidade'];

/** Linha editável da fórmula, com o custo já resolvido (ou o erro de conversão). */
interface Linha {
  chave: string;
  insumoId: string;
  nome: string;
  quantidade: string;
  unidade: UnitType;
}

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  precificacaoId: string;
  formulaId: string;
  nomeFormula: string;
  tipoProduto: string;
  /** Margem que a precificação tinha ao abrir; base da sugestão de preço. */
  margemOriginal?: number;
  precoVendaAtual: number;
  configuracaoAtiva: ConfiguracaoCustos | null;
  onSalvo?: () => void;
  /**
   * Quantidades ja' corrigidas, por indice do item em `formulas.itens`.
   *
   * Vem da Conferencia de Fichas Tecnicas: o diálogo abre com o valor da
   * ficha no lugar do atual, e quem olha confere e salva. Entra por aqui, e
   * nao por um caminho de gravacao proprio, porque salvar daqui ja' recalcula
   * a precificacao e propaga aos documentos em aberto -- replicar isso do
   * lado de fora seria manter duas versoes da mesma regra.
   */
  correcoesSugeridas?: { indice: number; paraMg: number }[];
}

export default function EditarFormulaDialog({
  open,
  onOpenChange,
  precificacaoId,
  formulaId,
  nomeFormula,
  tipoProduto,
  margemOriginal,
  precoVendaAtual,
  configuracaoAtiva,
  onSalvo,
  correcoesSugeridas,
}: Props) {
  // Leitura com cache: o `useInsumos` abre inscricao de tempo real a cada
  // montagem, e este dialogo monta toda vez que alguem clica em "Editar
  // produto". Era o que fazia a abertura travar.
  const { insumos, erro: erroInsumos, recarregar: recarregarInsumos } = useInsumosLeitura();
  const { embalagens, erro: erroEmbalagens, refreshEmbalagens } = useEmbalagens();
  const { atualizarPrecificacao } = usePrecificacao();
  const { propagar } = usePropagarPrecoProduto();

  const [nome, setNome] = useState(nomeFormula);
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [embalagensItens, setEmbalagensItens] = useState<EmbalagemItem[]>([]);
  const [precoVenda, setPrecoVenda] = useState(String(precoVendaAtual ?? 0));
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [mpOriginal, setMpOriginal] = useState(0);
  /**
   * Configuracao do pote, do jeito que a calculadora gravou. Sem ela o custo
   * sai por DOSE -- que era o erro: um pote de 30 doses aparecia custando a
   * trigesima parte, e a margem, tres digitos acima da real.
   */
  const [pote, setPote] = useState({ quantidadePorPote: 0, unidadesPorDose: 0, tipo: '' });
  /**
   * Falha ao carregar a fórmula.
   *
   * Sem este estado, a carga que falha deixa a tela nos valores iniciais --
   * nenhuma matéria-prima, nenhuma embalagem -- e isso e' indistinguivel de uma
   * formula realmente vazia. Foi o que aconteceu: "TypeError: Failed to fetch",
   * e o dialogo abriu mostrando MP R$ 0,00, Emb R$ 0,00 e markup de 1545%, com
   * o botao de salvar ativo.
   *
   * O caminho perigoso nao e' salvar vazio -- isso o `salvar` ja' barra. E'
   * adicionar UMA materia-prima sobre o estado vazio e salvar: a formula
   * original inteira, com todas as suas embalagens, vira aquela unica linha.
   */
  const [erroCarregamento, setErroCarregamento] = useState<string | null>(null);
  /** Muda para refazer a carga sem fechar e reabrir o diálogo. */
  const [tentativa, setTentativa] = useState(0);

  // Carrega a fórmula ao abrir: a lista não traz os itens, só o resumo.
  useEffect(() => {
    if (!open || !formulaId) return;
    let cancelado = false;
    setCarregando(true);
    setErroCarregamento(null);
    // Zera antes de buscar. O estado sobrevive entre aberturas: sem limpar,
    // uma carga que falha deixa na tela a fórmula ANTERIOR, com o nome da nova
    // no cabeçalho -- e salvar gravaria a fórmula errada no produto errado.
    setLinhas([]);
    setEmbalagensItens([]);
    setPote({ quantidadePorPote: 0, unidadesPorDose: 0, tipo: '' });
    setMpOriginal(0);
    (async () => {
      let data: any = null;
      try {
        const resposta = await supabase
          .from('formulas')
          .select(
            'itens, embalagens, total_mp, quantidade_por_pote, unidades_por_dose, tipo_produto',
          )
          .eq('id', formulaId)
          .single();
        if (resposta.error) throw resposta.error;
        data = resposta.data;
      } catch (e: any) {
        if (cancelado) return;
        // Sem toast: o aviso some em segundos e a tela ficaria mentindo
        // depois dele. O erro vira painel, e o painel fica.
        setErroCarregamento(e?.message || 'Não foi possível carregar a fórmula.');
        setCarregando(false);
        return;
      }
      if (cancelado) return;
      const itens = ((data?.itens || []) as unknown as FormulaItem[]) || [];
      // Correcao sugerida pela Conferencia de Fichas Tecnicas, quando houver:
      // o campo ja' abre com o valor da ficha, em mg. Nada e' gravado aqui --
      // quem salva e' a pessoa, pelo botao de sempre.
      const porIndice = new Map((correcoesSugeridas || []).map((c) => [c.indice, c.paraMg]));
      setLinhas(
        itens.map((i, idx) => {
          const corrigida = porIndice.get(idx);
          return {
            chave: `${i.insumo_id}-${idx}`,
            insumoId: i.insumo_id,
            nome: i.nome_insumo_snapshot,
            quantidade: String(corrigida ?? i.qtd_informada ?? ''),
            unidade: (corrigida !== undefined ? 'mg' : (i.unidade_informada || 'mg')) as UnitType,
          };
        }),
      );
      setEmbalagensItens(((data?.embalagens || []) as unknown as EmbalagemItem[]) || []);
      setPote({
        quantidadePorPote: Number(data?.quantidade_por_pote) || 0,
        unidadesPorDose: Number(data?.unidades_por_dose) || 0,
        tipo: String(data?.tipo_produto || ''),
      });
      setMpOriginal(Number(data?.total_mp) || 0);
      setPrecoVenda(String(precoVendaAtual ?? 0));
      setNome(nomeFormula);
      setCarregando(false);
    })();
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, formulaId, tentativa]);

  const insumosPorId = useMemo(() => {
    const m = new Map<string, Insumo>();
    insumos.forEach((i) => m.set(i.id, i));
    return m;
  }, [insumos]);

  /** Custo de cada linha, recalculado a cada tecla — igual à calculadora. */
  const calculadas = useMemo(
    () =>
      linhas.map((l) => {
        const insumo = insumosPorId.get(l.insumoId);
        const qtd = parseFloat(l.quantidade);
        if (!insumo || !Number.isFinite(qtd) || qtd <= 0) {
          return { linha: l, insumo, custo: 0, erro: insumo ? null : 'Matéria-prima não encontrada' };
        }
        try {
          const item: FormulaItem = {
            insumo_id: l.insumoId,
            nome_insumo_snapshot: l.nome,
            qtd_informada: qtd,
            unidade_informada: l.unidade,
            custo_calculado: 0,
          };
          return { linha: l, insumo, custo: calcularCustoInsumo(item, insumo), erro: null };
        } catch (e: any) {
          return { linha: l, insumo, custo: 0, erro: e.message as string };
        }
      }),
    [linhas, insumosPorId],
  );

  const doses = useMemo(
    () => numeroDeDoses(pote.quantidadePorPote, pote.unidadesPorDose),
    [pote],
  );

  /**
   * Excipiente: o que falta para encher a capsula da dose. Nao esta' em `itens`
   * -- a calculadora calcula na hora --, entao aqui tambem tem que ser
   * calculado, senao o custo daria menos que o da calculadora para a mesma
   * formula.
   */
  const excipiente = useMemo(() => {
    const insumo = insumos.find((i) => i.nome.toLowerCase().includes('excipiente'));
    if (!insumo) return { gramas: 0, custo: 0, insumo: null as Insumo | null };
    const gramas = excipienteDaDoseEmGramas(
      pote.tipo,
      pote.unidadesPorDose,
      gramasDaDose(
        calculadas
          .filter((c) => c.insumo && !c.erro)
          .map((c) => ({ quantidade: parseFloat(c.linha.quantidade) || 0, unidade: c.linha.unidade })),
      ),
    );
    if (gramas <= 0) return { gramas: 0, custo: 0, insumo };
    const custo = calcularCustoInsumo(
      {
        insumo_id: insumo.id,
        nome_insumo_snapshot: insumo.nome,
        qtd_informada: gramas,
        unidade_informada: 'g',
        custo_calculado: 0,
      },
      insumo,
    );
    return { gramas, custo, insumo };
  }, [calculadas, insumos, pote]);

  /** Custo de UMA dose -- e' o que as linhas acima somam. */
  const custoPorDose = useMemo(
    () => calculadas.reduce((s, c) => s + (c.custo || 0), 0) + excipiente.custo,
    [calculadas, excipiente],
  );

  /** Custo do POTE, que e' o que precifica. */
  const totalMp = useMemo(() => custoMpPorPote(custoPorDose, doses), [custoPorDose, doses]);

  /** Embalagem tambem muda o custo, entao a margem tem que segui-la. */
  const totalEmbalagem = useMemo(
    () => embalagensItens.reduce((s, e) => s + (Number(e.custo_calculado) || 0), 0),
    [embalagensItens],
  );
  const temErro = calculadas.some((c) => c.erro);

  /**
   * As listas de apoio nao chegaram.
   *
   * Sem os insumos, toda materia-prima da formula aparece como "nao
   * encontrada" e custa zero; sem as embalagens, nao ha' o que escolher. Em
   * qualquer dos dois casos o custo na tela e' menor que o real, e salvar
   * gravaria essa margem inflada por cima da precificacao boa.
   */
  const erroReferencias = erroInsumos || erroEmbalagens || null;
  const bloqueado = Boolean(erroCarregamento || erroReferencias);
  const diferencaMp = totalMp - mpOriginal;

  const resultado = useMemo(() => {
    const preco = parseFloat(precoVenda);
    if (!configuracaoAtiva || !Number.isFinite(preco) || preco <= 0) return null;
    try {
      return calcularPrecificacaoPorPreco(
        { custoMateriaPrima: totalMp, custoEmbalagem: totalEmbalagem },
        { maoObraDireta: 0, energia: 0, depreciacao: 0, administrativo: 0 },
        preco,
        configuracaoAtiva,
      );
    } catch {
      return null;
    }
  }, [precoVenda, totalMp, totalEmbalagem, configuracaoAtiva]);

  const validacao = resultado
    ? validarMargemPorTipo(resultado.margemLucroPercentual, tipoProduto)
    : null;

  /**
   * Preco que devolveria a margem que a precificacao tinha ao abrir.
   * So' aparece quando o custo mudou e o preco atual ja' nao entrega essa
   * margem -- sugerir o que ja' esta' na tela seria ruido.
   */
  const sugestao = useMemo(() => {
    if (!margemOriginal || !resultado) return null;
    const alvo = precoParaMargem(resultado.totalCustosProducao, margemOriginal);
    if (alvo === null) return null;
    const precoAtual = parseFloat(precoVenda);
    if (Number.isFinite(precoAtual) && Math.abs(alvo - precoAtual) < 0.01) return null;
    return alvo;
  }, [margemOriginal, resultado, precoVenda]);

  const precoAnterior = Number(precoVendaAtual) || 0;
  const mudouPreco = Math.abs((parseFloat(precoVenda) || 0) - precoAnterior) >= 0.01;

  const atualizarLinha = (chave: string, patch: Partial<Linha>) =>
    setLinhas((prev) => prev.map((l) => (l.chave === chave ? { ...l, ...patch } : l)));

  const salvar = async () => {
    // Antes de tudo: se o que esta' na tela nao veio do banco, gravar escreve
    // o buraco por cima do que estava certo.
    if (bloqueado) {
      toast.error('Os dados não terminaram de carregar. Recarregue antes de salvar.');
      return;
    }
    if (temErro) {
      toast.error('Corrija as matérias-primas com erro antes de salvar.');
      return;
    }
    if (!resultado) {
      toast.error('Informe um preço de venda válido.');
      return;
    }
    const validas = calculadas.filter((c) => c.insumo && c.custo > 0);
    if (validas.length === 0) {
      toast.error('A fórmula precisa de ao menos uma matéria-prima válida.');
      return;
    }

    setSalvando(true);
    try {
      const itens: FormulaItem[] = validas.map((c) => ({
        insumo_id: c.linha.insumoId,
        nome_insumo_snapshot: c.insumo!.nome,
        qtd_informada: parseFloat(c.linha.quantidade),
        unidade_informada: c.linha.unidade,
        custo_calculado: c.custo,
      }));

      // A fórmula e a precificação andam juntas: mudar a matéria-prima sem
      // atualizar a margem deixaria a precificação mentindo.
      const { error: erroFormula } = await supabase
        .from('formulas')
        .update({
          ...(nome.trim() ? { nome_formula: nome.trim() } : {}),
          itens: itens as any,
          total_mp: totalMp,
          embalagens: embalagensItens as any,
          total_embalagem: totalEmbalagem,
          custo_total: totalMp + totalEmbalagem,
        })
        .eq('id', formulaId);
      if (erroFormula) throw erroFormula;

      await atualizarPrecificacao.mutateAsync({
        id: precificacaoId,
        custo_materia_prima: resultado.custoMateriaPrima,
        custo_embalagem: resultado.custoEmbalagem,
        custo_mao_obra_direta: resultado.custoMaoObraDireta,
        subtotal_custos_diretos: resultado.subtotalCustosDiretos,
        subtotal_custos_indiretos: resultado.subtotalCustosIndiretos,
        total_custos_producao: resultado.totalCustosProducao,
        total_impostos: resultado.totalImpostos,
        preco_venda: resultado.precoVenda,
        markup_bruto: resultado.markupBruto,
        margem_lucro_percentual: resultado.margemLucroPercentual,
        margem_lucro_valor: resultado.margemLucroValor,
      } as any);

      // Leva o preço novo aos orçamentos e pedidos ainda em negociação.
      //
      // Depois de gravar e fora do `throw`: a edição que o usuário pediu já
      // está salva, e a propagação é consequência dela. Uma falha aqui não
      // pode desfazer nem mascarar o salvamento -- o RECALCULAR manual
      // continua de pé como rede.
      try {
        await propagar(precificacaoId, nome.trim() || nomeFormula);
      } catch (e) {
        console.error('Falha ao propagar o preço para orçamentos e pedidos:', e);
      }

      toast.success('Fórmula e precificação atualizadas.');
      onSalvo?.();
      onOpenChange(false);
    } catch (e: any) {
      toast.error('Erro ao salvar: ' + e.message);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* `h-[92dvh]`, e nao so' o `max-h` que a base ja' da': com teto apenas,
          o dialogo se ajustava ao conteudo e a area da formula ficava do
          tamanho que sobrasse. Com altura definida ele abre sempre do tamanho
          da janela, e a lista fica com tudo que as outras tres partes nao
          usarem -- que e' pouco, de proposito.

          `sm:p-0` nao e' redundante com `p-0`. O `cn` usa tailwind-merge, que
          resolve `p-0` contra o `p-4` da base, mas NAO contra o `sm:p-6`:
          modificadores diferentes sao chaves diferentes para ele. Sem o
          `sm:p-0`, da' 640px para cima o dialogo voltava a ter 24px de
          respiro por fora, somados aos `px-6` de cada secao por dentro.

          Largura em `max-w-5xl`: a grade insumo/quantidade/unidade/custo
          apertava em `max-w-3xl` e quebrava linha, o que tambem cortava. */}
      <DialogContent className="flex h-[92dvh] w-[96vw] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:p-0">
        {/* Cada pixel daqui sai da lista de materias-primas, que e' o que se
            veio editar. Dai o titulo menor e a descricao numa linha so'. */}
        {/* Uma linha so'. O nome da formula entra no titulo, e a descricao
            vira texto de leitor de tela: visivel, ela custava uma linha
            inteira. Cabecalho, barra de preco e rodape juntos precisam caber
            em 20% da altura para a lista de insumos ficar com os 80%. */}
        <DialogHeader className="shrink-0 space-y-0 border-b px-4 py-2 sm:px-6">
          <DialogTitle className="truncate text-sm font-semibold sm:text-base">
            Editar produto — {nomeFormula}
          </DialogTitle>
          <DialogDescription className="sr-only">
            Ajuste matérias-primas e embalagens; a margem se refaz na hora.
          </DialogDescription>
        </DialogHeader>

        {/* div com overflow-y em vez de ScrollArea, de proposito. O ScrollArea
            do Radix usa height:100% no viewport, e porcentagem so resolve
            contra altura DEFINIDA -- este dialogo tem so max-h, que e teto,
            nao altura. Resultado: o miolo crescia ate o tamanho da lista e
            era cortado sem rolar. Um div com overflow-y rola pelo proprio
            tamanho que o flex lhe da, sem depender de porcentagem. */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 sm:px-6 sm:py-4">
          {carregando ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Carregando fórmula...</p>
          ) : erroCarregamento ? (
            /* Painel no lugar do formulário, e não um aviso acima dele: um
               formulário editável por cima de dados que não chegaram convida a
               editar o vazio. Aqui não há o que editar até a carga voltar. */
            <div className="space-y-3 py-8 text-center">
              <AlertTriangle className="mx-auto h-8 w-8 text-destructive" />
              <div className="space-y-1">
                <p className="font-medium">Não foi possível carregar a fórmula</p>
                <p className="mx-auto max-w-md text-sm text-muted-foreground">
                  {erroCarregamento}
                </p>
                <p className="mx-auto max-w-md text-xs text-muted-foreground">
                  Nada foi alterado. A fórmula continua no banco como estava — o que falhou
                  foi trazê-la para a tela.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setTentativa((t) => t + 1)}>
                Tentar de novo
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* A formula carregou, mas as listas de apoio nao. O formulario
                  continua de pe' -- da' para ler o que ja' esta' ali -- e o
                  salvar fica travado, porque os custos na tela estao menores
                  que os reais. */}
              {erroReferencias && (
                <div className="flex items-start gap-2 rounded-lg border-2 border-destructive/60 bg-destructive/10 p-3">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  <div className="min-w-0 space-y-1.5 text-sm">
                    <p className="font-medium">
                      {erroInsumos && erroEmbalagens
                        ? 'As matérias-primas e as embalagens não carregaram'
                        : erroInsumos
                          ? 'A lista de matérias-primas não carregou'
                          : 'A lista de embalagens não carregou'}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Os custos abaixo estão menores que os reais e a margem, maior. Salvar
                      está bloqueado até a lista voltar — gravar agora substituiria a
                      precificação boa por esta.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => {
                        if (erroInsumos) recarregarInsumos();
                        if (erroEmbalagens) refreshEmbalagens();
                      }}
                    >
                      Carregar de novo
                    </Button>
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <Label className="text-xs">Nome da fórmula</Label>
                <Input value={nome} onChange={(e) => setNome(e.target.value)} />
              </div>

              {/* Cabecalho uma vez so': repetir rotulo em cada linha inflava a
                  altura e empurrava os insumos do fim para fora da tela. */}
              <div className="hidden grid-cols-[1fr_90px_84px_84px_32px] items-center gap-2 px-1 text-[11px] text-muted-foreground sm:grid">
                <span>Matéria-prima</span>
                <span>Qtd. por dose</span>
                <span>Unidade</span>
                <span className="text-right">Custo / dose</span>
                <span />
              </div>

              <div className="space-y-1">
                {calculadas.map(({ linha, custo, erro }) => (
                  <div key={linha.chave}>
                    <div
                      className={cn(
                        'grid grid-cols-2 items-center gap-2 rounded-md border p-2 sm:grid-cols-[1fr_90px_84px_84px_32px] sm:border-0 sm:p-1',
                        erro && 'bg-destructive/5',
                      )}
                    >
                      <div className="col-span-2 sm:col-span-1">
                        <InsumoAutocomplete
                          insumos={insumos}
                          value={linha.nome}
                          onSelect={(i) => atualizarLinha(linha.chave, { insumoId: i.id, nome: i.nome })}
                        />
                      </div>
                      <Input
                        type="number"
                        step="any"
                        className="h-9"
                        value={linha.quantidade}
                        onChange={(e) => atualizarLinha(linha.chave, { quantidade: e.target.value })}
                      />
                      <Select
                        value={linha.unidade}
                        onValueChange={(v) => atualizarLinha(linha.chave, { unidade: v as UnitType })}
                      >
                        <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {UNIDADES.map((u) => (
                            <SelectItem key={u} value={u}>{u}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <span className="text-xs tabular-nums sm:text-right">
                        <span className="text-muted-foreground sm:hidden">Custo: </span>
                        {formatCurrencyPrecise(custo)}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 justify-self-end"
                        onClick={() => setLinhas((prev) => prev.filter((l) => l.chave !== linha.chave))}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                    {erro && (
                      <p className="flex items-center gap-1 px-1 pb-1 text-[11px] text-destructive">
                        <AlertTriangle className="h-3 w-3" /> {erro}
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setLinhas((prev) => [
                    ...prev,
                    {
                      chave: `nova-${Date.now()}`,
                      insumoId: '',
                      nome: '',
                      quantidade: '',
                      unidade: 'mg',
                    },
                  ])
                }
              >
                <Plus className="mr-1 h-4 w-4" /> Adicionar matéria-prima
              </Button>

              <div className="hidden grid-cols-[1fr_84px_32px] items-center gap-2 px-1 pt-2 text-[11px] text-muted-foreground sm:grid">
                <span>Embalagem</span>
                <span className="text-right">Custo</span>
                <span />
              </div>
              <div className="space-y-1">
                {embalagensItens.length === 0 && (
                  <p className="px-1 text-xs text-muted-foreground">
                    Nenhuma embalagem neste produto.
                  </p>
                )}
                {embalagensItens.map((emb, i) => (
                  <div
                    key={`${emb.embalagem_id}-${i}`}
                    className="grid grid-cols-2 items-center gap-2 rounded-md border p-2 sm:grid-cols-[1fr_84px_32px] sm:border-0 sm:p-1"
                  >
                    <Select
                      value={emb.embalagem_id}
                      onValueChange={(v) => {
                        const escolhida = embalagens.find((e) => e.id === v);
                        if (!escolhida) return;
                        setEmbalagensItens((prev) =>
                          prev.map((x, j) =>
                            j === i
                              ? {
                                  embalagem_id: escolhida.id,
                                  descricao_snapshot: `${escolhida.nome}${escolhida.descricao ? ` - ${escolhida.descricao}` : ''}`,
                                  custo_calculado: Number(escolhida.preco_unitario) || 0,
                                }
                              : x,
                          ),
                        );
                      }}
                    >
                      <SelectTrigger className="col-span-2 h-9 sm:col-span-1">
                        <SelectValue placeholder={emb.descricao_snapshot || 'Selecione...'} />
                      </SelectTrigger>
                      <SelectContent>
                        {embalagens.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.nome}
                            {e.descricao ? ` - ${e.descricao}` : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <span className="text-xs tabular-nums sm:text-right">
                      <span className="text-muted-foreground sm:hidden">Custo: </span>
                      {formatCurrency(Number(emb.custo_calculado) || 0)}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 justify-self-end"
                      onClick={() => setEmbalagensItens((prev) => prev.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setEmbalagensItens((prev) => [
                    ...prev,
                    { embalagem_id: '', descricao_snapshot: '', custo_calculado: 0 },
                  ])
                }
              >
                <Plus className="mr-1 h-4 w-4" /> Adicionar embalagem
              </Button>

            </div>
          )}
        </div>

        {/* Rodape: custo, preco e margem numa linha, mais a conta aberta.
            E' a decisao do consultor, entao fica sempre visivel. A conta e'
            recolhivel para nao roubar altura da lista de insumos quando ele
            estiver editando formula em vez de conferindo preco. */}
        {/* Some quando a formula nao carregou: "Custo R$ 2,00, markup 1545%"
            calculado sobre zeros parece um numero e nao e'. */}
        <div className={cn('shrink-0 space-y-1 border-t bg-muted/20 px-4 py-1.5 sm:px-6', erroCarregamento && 'hidden')}>
          {/* Uma linha so'. Antes eram dois blocos empilhados com rotulo em
              cima de cada campo, e a linha ainda quebrava em duas: 103px de
              altura que saiam da lista de insumos. Medido. */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div className="text-[11px] leading-tight text-muted-foreground">
              <span>
                MP {formatCurrency(totalMp)} <span className="opacity-60">/ pote</span>
              </span>
              {Math.abs(diferencaMp) > 0.004 && (
                <span className={cn('ml-1', diferencaMp > 0 ? 'text-destructive' : 'text-green-700 dark:text-green-400')}>
                  ({diferencaMp > 0 ? '+' : '−'}{formatCurrency(Math.abs(diferencaMp))})
                </span>
              )}
              <span className="mx-2 opacity-40">·</span>
              <span>Emb {formatCurrency(totalEmbalagem)}</span>
              {resultado && (
                <>
                  {/* O overhead entra por configuracao e nao aparecia: MP e
                      Embalagem davam 14,27 e o Custo dizia 16,27, com os
                      R$ 2,00 sem explicacao nenhuma na tela. */}
                  <span className="mx-2 opacity-40">·</span>
                  <span>Overhead {formatCurrency(resultado.custoMaoObraDireta)}</span>
                  <span className="mx-2 opacity-40">=</span>
                  <span className="font-medium text-foreground">
                    Custo {formatCurrency(resultado.totalCustosProducao)}
                  </span>
                </>
              )}
            </div>

            {/* Rotulo ao lado, nao em cima: empilhar dobrava a altura. */}
            <div className="ml-auto flex items-center gap-2">
              <Label className="shrink-0 text-[11px] text-muted-foreground">Preço</Label>
              <Input
                type="number"
                step="0.00001"
                className="h-7 w-24 text-sm"
                value={precoVenda}
                onChange={(e) => setPrecoVenda(e.target.value)}
              />
              {resultado && (
                <>
                  <Badge variant="outline" className={cn('text-xs', validacao?.color, validacao?.borderColor)}>
                    {resultado.margemLucroPercentual.toFixed(1)}%
                  </Badge>
                  <span className="whitespace-nowrap text-[11px] text-muted-foreground">
                    {formatCurrency(resultado.margemLucroValor)} / un.
                  </span>
                </>
              )}
            </div>
          </div>

          {resultado && (
            // Teto para quando o consultor ABRE a conta: sem ele, o painel
            // aberto devolve a lista de insumos a uma faixa. Com teto, a
            // conta rola dentro de si mesma e a lista nao perde mais que isto.
            <div className="max-h-[30dvh] overflow-y-auto">
              <ConstrucaoPreco resultado={resultado} />
            </div>
          )}

          {sugestao !== null && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted-foreground">
                Manter {margemOriginal!.toFixed(1)}% pede {formatCurrency(sugestao)}
              </span>
              <Button size="sm" className="h-7 px-2 text-xs" onClick={() => setPrecoVenda(sugestao.toFixed(2))}>
                Usar
              </Button>
              {mudouPreco && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 px-2 text-xs"
                  onClick={() => setPrecoVenda(precoAnterior.toFixed(2))}
                >
                  Voltar a {formatCurrency(precoAnterior)}
                </Button>
              )}
            </div>
          )}

          {validacao?.mensagem && (
            <p className={cn('text-[11px]', validacao.color)}>{validacao.mensagem}</p>
          )}
        </div>

        {/* `flex-row` porque a base do DialogFooter empilha os botoes no
            celular: eram 97px de rodape num dialogo de 748px -- 13% da altura
            so' para dois botoes que cabem lado a lado. Medido. */}
        <DialogFooter className="shrink-0 flex-row justify-end gap-2 border-t px-4 py-2 sm:px-6">
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)} disabled={salvando}>
            Cancelar
          </Button>
          <Button size="sm" onClick={salvar} disabled={salvando || carregando || bloqueado || temErro || !resultado}>
            <Save className="mr-1 h-4 w-4" />
            {salvando ? 'Salvando...' : 'Salvar produto e margem'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
