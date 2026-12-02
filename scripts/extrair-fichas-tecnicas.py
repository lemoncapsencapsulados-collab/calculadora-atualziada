"""Extrai a formula (coluna Declarado) das 30 fichas tecnicas."""
import json, re, sys
from decimal import Decimal
import pdfplumber

CAB = re.compile(r"^(\d{2})\s*·\s*(.+?)\s*·\s*(.+?)\s*$", re.M)
# "404,5" -> Decimal("404.5"); mantem a precisao do papel, sem float.
def dec(txt):
    t = (txt or "").strip().replace(".", "").replace(",", ".")
    if not re.fullmatch(r"-?\d+(\.\d+)?", t or ""):
        return None
    return Decimal(t)

def compactar(linha):
    return [c.strip() for c in linha if c and c.strip()]

pdf = pdfplumber.open(sys.argv[1])
produtos = {}          # numero -> dict
atual = None
for i, pg in enumerate(pdf.pages):
    texto = pg.extract_text() or ""
    # Cabecalho "01 · BIOPRINCESS · 60 CÁPSULAS"
    for m in CAB.finditer(texto):
        num, nome, apres = m.group(1), m.group(2).strip(), m.group(3).strip()
        if num.isdigit() and 1 <= int(num) <= 30 and len(nome) > 2:
            atual = num
            produtos.setdefault(num, {
                "numero": num, "nome": nome, "apresentacao": apres,
                "paginas": [], "constituintes": [], "porcao": None,
            })
            if i + 1 not in produtos[num]["paginas"]:
                produtos[num]["paginas"].append(i + 1)
            break
    if atual is None:
        continue
    p = produtos[atual]
    if i + 1 not in p["paginas"]:
        p["paginas"].append(i + 1)
    mp = re.search(r"^Porção\s+(.+)$", texto, re.M)
    if mp and not p["porcao"]:
        p["porcao"] = mp.group(1).strip()

    if "Declarado (mg)" not in texto and not p["constituintes"]:
        continue
    for tab in pg.extract_tables():
        for linha in tab:
            cel = compactar(linha)
            if len(cel) < 4:
                continue
            if cel[0].startswith("Constituinte"):
                continue
            declarado, pesado = dec(cel[2]), dec(cel[3])
            if declarado is None:
                continue
            p["constituintes"].append({
                "constituinte": cel[0],
                "funcao": cel[1],
                "declarado_mg": str(declarado),
                "pesado_mg": str(pesado) if pesado is not None else None,
                "laudo": cel[4] if len(cel) > 4 else None,
            })

saida = [produtos[k] for k in sorted(produtos)]
print(f"produtos: {len(saida)}", file=sys.stderr)
for p in saida:
    print(f"  {p['numero']} {p['nome'][:38]:38} porcao={str(p['porcao'])[:22]:22} "
          f"constituintes={len(p['constituintes'])}", file=sys.stderr)
json.dump(saida, open(sys.argv[2], "w", encoding="utf-8"), ensure_ascii=False, indent=1)
