"""Converte as abas de um xlsx em CSV (UTF-8), para os scripts de mercado em TypeScript.

Uso:
    python -I ferramentas/itbi/xlsx_para_csv.py ARQUIVO.xlsx PASTA_DE_SAIDA [--abas REGEX]

- Uma aba vira `PASTA_DE_SAIDA/NN.csv` (NN = posição da aba) e `PASTA_DE_SAIDA/abas.json` lista
  `[{"nome": ..., "arquivo": ...}]`.
- Datas saem em ISO (`AAAA-MM-DD`, ou `AAAA-MM-DDTHH:MM:SS` com hora), números como o Python os
  escreve (ponto decimal), vazio para célula vazia.
- `--abas` filtra os nomes das abas por expressão regular (ex.: `^[A-Z]{3}-\\d{4}$` para as abas
  mensais do ITBI).

Só biblioteca padrão + openpyxl (MIT). Os arquivos de entrada e de saída ficam em `.dados-locais/`
(nunca no git: o FipeZAP não pode ser redistribuído e o ITBI tem endereço de imóvel).
"""

import csv
import datetime
import json
import os
import re
import sys

import openpyxl


def celula(valor):
    if valor is None:
        return ""
    if isinstance(valor, datetime.datetime):
        if valor.hour == 0 and valor.minute == 0 and valor.second == 0:
            return valor.date().isoformat()
        return valor.isoformat(timespec="seconds")
    if isinstance(valor, datetime.date):
        return valor.isoformat()
    if isinstance(valor, float) and valor.is_integer():
        return str(int(valor))
    return str(valor)


def main(argv):
    if len(argv) < 3:
        print(__doc__, file=sys.stderr)
        return 2
    arquivo, saida = argv[1], argv[2]
    filtro = None
    if "--abas" in argv:
        filtro = re.compile(argv[argv.index("--abas") + 1])
    os.makedirs(saida, exist_ok=True)
    livro = openpyxl.load_workbook(arquivo, read_only=True, data_only=True)
    abas = []
    for posicao, nome in enumerate(livro.sheetnames):
        if filtro and not filtro.search(nome):
            continue
        destino = f"{posicao:02d}.csv"
        linhas = 0
        with open(os.path.join(saida, destino), "w", encoding="utf-8", newline="") as csv_saida:
            escritor = csv.writer(csv_saida)
            for linha in livro[nome].iter_rows(values_only=True):
                escritor.writerow([celula(valor) for valor in linha])
                linhas += 1
        abas.append({"nome": nome, "arquivo": destino, "linhas": linhas})
        print(f"{nome}: {linhas} linhas", file=sys.stderr)
    with open(os.path.join(saida, "abas.json"), "w", encoding="utf-8") as manifesto:
        json.dump(abas, manifesto, ensure_ascii=False, indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
