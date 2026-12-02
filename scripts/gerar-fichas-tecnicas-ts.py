import json, sys, re
from decimal import Decimal
d = json.load(open(sys.argv[1], encoding="utf-8"))

def esc(s):
    # As celulas do PDF vem com quebra de linha no meio do texto; colapsar e'
    # obrigatorio, senao a string literal do TS fica sem fechar.
    t = re.sub(r"\s+", " ", (s or "")).strip()
    return t.replace("\\", "\\\\").replace("'", "\\'")

def porcao_mg(p):
    mp = re.match(r"([\d.,]+)\s*(mg|g|mL|L)", p["porcao"] or "")
    if not mp: return "null"
    v = Decimal(mp.group(1).replace(".", "").replace(",", "."))
    if mp.group(2) in ("g", "mL"): v *= 1000
    return f"'{v}'"

out = []
out.append("""/**
 * As 30 fichas tecnicas do CATALOGO 2026, como estao no documento oficial.
 *
 * Fonte: FT-ROT-30-2026-11-17_Fichas_Tecnicas_Completas_30_Rotulos.pdf,
 * revisao 00 de 17/11/2026, responsavel tecnico Anderson C. Barbosa
 * (CRF/MT 5526). Extraido das tabelas "Formula (planilha das 30 formulas) --
 * por porcao", 307 constituintes em 30 produtos.
 *
 * AS DUAS COLUNAS, e a diferenca entre elas:
 *
 *   `declaradoMg` -- o NUTRIENTE. E' o que a tabela nutricional e a composicao
 *     do rotulo declaram. Nos sais e nos pos de vitamina, e' so' a fracao
 *     ativa: no bisglicinato de zinco, o zinco elemento.
 *   `pesadoMg` -- o INSUMO NA BALANCA, pelo teor do laudo: o sal inteiro, o po
 *     inteiro. E' a quantidade que de fato se compra e se pesa.
 *
 * Em 121 dos 307 constituintes as duas colunas sao IGUAIS. Nos outros 186
 * divergem, as vezes muito: a vitamina D3 declarada 0,0366 mg vai a balanca
 * como 12,718 mg de colecalciferol 100% -- 348 vezes mais.
 *
 * POR QUE ISSO IMPORTA PARA O CUSTO: a calculadora enche a capsula com
 * excipiente (`excipienteDaDoseEmGramas`: capacidade - soma dos insumos).
 * Alimentar a formula com o declarado faz o que falta virar excipiente barato
 * no lugar do ativo caro. Em CALCIO + MAGNESIO + D3 isso seria 67% da capsula.
 *
 * Os numeros sao STRING de proposito. O papel traz ate' 6 casas decimais e
 * `Number` as guardaria em binario, onde 0,1 nao existe exato; a conversao
 * para numero fica no ponto de uso, uma vez, com a escala decidida la'.
 *
 * Arquivo GERADO. Para refazer, ver o extrator em
 * scripts/extrair-fichas-tecnicas.py.
 */

export interface ConstituinteDaFicha {
  /** Nome como o documento escreve. */
  constituinte: string;
  funcao: string;
  /** O nutriente -- o que o rotulo declara. */
  declaradoMg: string;
  /** O insumo inteiro, o que vai na balanca. `null` quando o papel nao traz. */
  pesadoMg: string | null;
  laudo: string | null;
}

export interface FichaTecnica {
  /** '01' a '30', como no indice do documento. */
  numero: string;
  nome: string;
  /** 'Capsulas 60 CAPSULAS', 'Gotas 30 mL'... como o indice escreve. */
  apresentacao: string;
  /** Texto da porcao: '1 g (2 capsulas)'. */
  porcao: string;
  /** A porcao em mg, quando da' para ler do texto. String, como os outros. */
  porcaoMg: string | null;
  constituintes: ConstituinteDaFicha[];
}

export const CODIGO_FICHA_TECNICA = 'FT-ROT-30-2026-11-17';
export const REVISAO_FICHA_TECNICA = '00, de 17/11/2026';

export const FICHAS_TECNICAS_2026: FichaTecnica[] = [""")

for p in d:
    out.append("  {")
    out.append(f"    numero: '{p['numero']}',")
    out.append(f"    nome: '{esc(p['nome'])}',")
    out.append(f"    apresentacao: '{esc(p['apresentacao'])}',")
    out.append(f"    porcao: '{esc(p['porcao'])}',")
    out.append(f"    porcaoMg: {porcao_mg(p)},")
    out.append("    constituintes: [")
    for c in p["constituintes"]:
        pes = f"'{c['pesado_mg']}'" if c["pesado_mg"] else "null"
        laudo = f"'{esc(c['laudo'])}'" if c["laudo"] else "null"
        out.append(
            f"      {{ constituinte: '{esc(c['constituinte'])}', funcao: '{esc(c['funcao'])}',"
            f" declaradoMg: '{c['declarado_mg']}', pesadoMg: {pes}, laudo: {laudo} }},"
        )
    out.append("    ],")
    out.append("  },")
out.append("];\n")
open(sys.argv[2], "w", encoding="utf-8").write("\n".join(out))
print("gerado:", sys.argv[2])
