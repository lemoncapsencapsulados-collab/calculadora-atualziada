# scripts

Ferramentas de uso pontual, fora do build do app.

## Fichas técnicas do CATÁLOGO 2026

`src/lib/fichasTecnicas2026.ts` é **gerado** a partir do PDF oficial
(`FT-ROT-30-2026-11-17_Fichas_Tecnicas_Completas_30_Rotulos.pdf`). Para refazer
depois de uma revisão nova da ficha:

```bash
python3 -m venv /tmp/venv-fichas
/tmp/venv-fichas/bin/pip install pypdf pdfplumber

/tmp/venv-fichas/bin/python scripts/extrair-fichas-tecnicas.py \
  caminho/para/FT-ROT-30-....pdf  /tmp/fichas.json

/tmp/venv-fichas/bin/python scripts/gerar-fichas-tecnicas-ts.py \
  /tmp/fichas.json  src/lib/fichasTecnicas2026.ts
```

O extrator lê as tabelas "Fórmula (planilha das 30 fórmulas) — por porção" e
guarda **as duas** colunas, `Declarado (mg)` e `Pesado (mg)`. Os números saem
como string: o papel traz até 6 casas decimais e `Number` as guardaria em
binário, onde 0,1 não existe exato — a conversão fica no ponto de uso.

Depois de gerar, rode `npx vitest run src/lib/conferenciaFichaTecnica.test.ts`:
os testes conferem a contagem (30 produtos, 307 constituintes) e valores
âncora do papel, então uma extração torta falha ali em vez de virar dose errada
em produção.

Se o nome do arquivo tiver acento, copie para um caminho ASCII antes — o macOS
grava o acento decomposto (NFD) e algumas bibliotecas não acham o arquivo.
