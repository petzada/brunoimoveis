# Spikes da rodada 2 (11/12/2026)

Nos testes, **nenhum anti-bot foi contornado**: só GET/HEAD simples, com User-Agent identificado
(`brunoimoveis-spike/0.1`). Os arquivos baixados estão em `.dados-locais/`, fora do git (D38).

## S1 — Caixa: CSV, matrícula e editais

### CSV por UF
- **URL:** `https://venda-imoveis.caixa.gov.br/listaweb/Lista_imoveis_{UF}.csv` → 200, 1,35 MB em SP.
- **Formato:** Latin-1, separador `;`.
  - Linha 1: título com a data de geração.
  - Linha 2: cabeçalho.
  - 3.626 registros em SP (11/12/2026).
  - Todos os campos vêm com espaços nas pontas, então é preciso fazer trim.

| Campo | Tipo / observação |
|---|---|
| N° do imóvel | String numérica. 3.529 IDs têm 13 dígitos e 96 têm 8 → **completar com zeros até 13** |
| UF, Cidade, Bairro, Endereço | Texto em caixa alta |
| Preço, Valor de avaliação | Decimal BR (`319.294,46`) |
| Desconto | % com **ponto** (`36.27`) |
| Financiamento | `Sim` / `Não` |
| Descrição | Texto livre: tipo, áreas, quartos, vagas (`Casa, 44.82 de área total, … 2 qto(s), 1 vaga(s) de garagem.`) |
| Modalidade de venda | `Leilão SFI - Edital Único` (2.448), `Licitação Aberta` (446), `Venda Direta Online` (511), `Venda Online` (220) |
| Link de acesso | Sempre a página de detalhe (Radware) → **não usar para coleta**; serve só como link para o usuário |

### Matrícula
- **URL:** `https://venda-imoveis.caixa.gov.br/editais/matricula/{UF}/{ID13}.pdf` → 200 `application/pdf`.
- Com o ID de 8 dígitos sem os zeros à esquerda dá 404.

### Editais
| Modalidade | Caminho | Status |
|---|---|---|
| Leilão SFI – Edital Único | `https://venda-imoveis.caixa.gov.br/editais/EL{NNNN}{SSAA}CPARE.PDF` | **Confiável** |
| Licitação Aberta | Só pela página de detalhe; o aviso sai no DOU e no site do leiloeiro | **Bloqueado** (não coletar) |
| Venda Direta Online / Venda Online | Regras genéricas; páginas da Caixa respondem com 302 em loop | **Bloqueado** (não coletar) |

Detalhes dos editais SFI:
- **Varredura:** com o sufixo `0226`, os números `EL0001`–`EL0067` deram 200 e `EL0068` em diante deram 404. Com
  `0126`, tudo deu 404. ⚠️ Hipótese: `SS` = série e `AA` = ano; conferir na virada para 2027.
- **Conteúdo:** cada edital traz o resumo do leilão (número, leiloeiro, site, datas do 1º e 2º leilão) e a lista dos
  IDs de 13 dígitos. Exemplo: EL00610226CPARE, com 591 IDs, 1º leilão em 19/01/2027, leiloeiro Franco Leilões.
- **Cobertura:** os editais 0040–0067 cobriram 2.410 dos 2.448 imóveis SFI de SP (98,4%).
- **Atenção:** os mesmos PDFs também listam IDs que hoje estão em Licitação Aberta ou Venda Direta (imóveis que não
  venderam no leilão). Para esses o PDF **não** é o edital vigente. Só associe o edital quando o CSV disser
  "Leilão SFI". Se o ID aparecer em vários editais, use o de data mais recente.
- **Dados pessoais:** os editais trazem padrões de CPF (31 ocorrências em 10 editais). Por isso ficam fora do git.

### Bloqueios encontrados (não insistir)
- `/sistema/*.asp` (detalhe, busca, download-lista) e a listagem de `/editais/` respondem 302 para
  `validate.perfdrive.com` (Radware).
- `licitacoes.caixa.gov.br` responde 403.

### Recomendação aplicada (D36)
1. CSV diário por UF, com o ID normalizado para 13 dígitos.
2. Matrícula montada direto pela URL.
3. Indexador de editais SFI:
   - HEAD sequencial a partir do último número conhecido, parando depois de 5 erros 404 seguidos.
   - Baixa só os PDFs novos e monta o mapa ID → {edital, URL, leiloeiro, site, datas}.
   - 1 requisição por segundo.
   - Resposta 302 → perfdrive significa "bloqueado": o indexador para e alerta.
4. Licitação Aberta e Venda Direta: matrícula + regras gerais da modalidade + F8.

## S2 — Mega Leilões e Frazão

| | Mega Leilões | Frazão Leilões |
|---|---|---|
| robots.txt | `Allow: /`, `Disallow: /login` | `Allow: /`; bloqueia `/Auction/Index/` e `/Comitente/Dashboard` |
| Sitemap | Indicado no robots, mas **dá 404** | `sitemap.xml` → `sitemap-lotes.xml` (422 URLs), `sitemap-leiloes.xml`… |
| Como listar | Páginas `/vendedores/{banco}` (`santander`, `santander-af`, `itau`, `itau-af`, `bradesco`…) | `sitemap-lotes.xml` |
| URL do lote | `/imoveis/{tipo}/{uf}/{cidade}/{slug}-{x\|j}{id}` (`x` = extrajudicial, `j` = judicial, por inferência) | `/lote/{id}-{slug}` |
| Natureza do leilão | Rótulo "Extrajudicial" + campo "Comitente" (às vezes vazio) | Pelo título do leilão ("Leilão do Banco Santander…") e pela categoria "Alienação Fiduciária" |
| Edital | PDF no CDN: `cdn1.megaleiloes.com.br/batches/{id}/…edital….pdf` ou `/auctions/{id}/…` | Modal → GET `/Sale/LotDocs?loteId=…&leilaoId=…` → PDF em `cdn.frazaoleiloes.com.br/file/leilaoanexo/{leilao}/{arquivo}.pdf` |
| Termos de uso | Só "regulamentos" do leilão; nada sobre coleta, fotos ou propriedade intelectual | Proíbe o uso do **logotipo** sem permissão e proíbe "invadir" o site; nada sobre coleta ou fotos |

Exemplos de lotes extrajudiciais de banco:
- Mega: `…/santo-andre/apartamento-41-m2-01-vaga-vila-curuca-santo-andre-sp-x132103` (Santander, Lei 9.514).
- Frazão: `/lote/44724-apartamento-padrao-1-vagas-de-garagem` (Santander).

**Conclusão (D37):**
- Coletar fatos e linkar a fonte está coberto pelo robots.txt e não é tratado nos termos de uso.
- Fotos: o silêncio dos termos não autoriza a cópia. A D11 segue como risco aceito, com as mitigações da seção 4.3.
- Logotipos de leiloeiros nunca são exibidos.

## S3 — ITBI de São Paulo
- **Página:** `https://prefeitura.sp.gov.br/web/fazenda/w/acesso_a_informacao/31501`.
- **Formato:** um xlsx por ano (cerca de 40–47 MB), com uma aba por mês, atualizado mensalmente. A série vai de 2006 a 2026.
- **Colunas (28):** SQL, logradouro, número, complemento, bairro, referência, CEP, natureza da transação, valor da
  transação (declarado), data da transação, valor venal de referência, proporção transmitida (%), base de cálculo,
  tipo e valor do financiamento, cartório, matrícula, situação do SQL, área do terreno, testada, fração ideal, área
  construída, uso, padrão, ACC.
- **O que dá para fazer:** calcular R$/m² por região e tipo, filtrando:
  - `Natureza = 1.Compra e venda`;
  - proporção de 100%;
  - uso "APARTAMENTO EM CONDOMÍNIO" ou "RESIDÊNCIA";
  - sem valores extremos.
- **Limitações:**
  - Não há coluna de distrito, e o bairro vem vazio em cerca de 38% das linhas. Regionalizar por CEP (5 dígitos) ou
    pelo setor do SQL (3 primeiros dígitos).
  - O valor é autodeclarado.
  - A área construída é a bruta do IPTU, não a privativa.
  - Imóveis na planta aparecem com a área do lote englobado.
- **Bônus:** as naturezas `4.Arrematação` e `17.Resolução da alienação fiduciária` permitem medir preços históricos de arrematação.

## S4 — Aluguel
- **FipeZAP Locação Residencial:** R$/m² médio por cidade (cerca de 56 cidades) e por número de dormitórios, mensal.
  - Série em xlsx: `https://downloads.fipe.org.br/indices/fipezap/fipezap-serieshistoricas.xlsx`.
  - Baseado em anúncios.
  - Termos: "todos os direitos reservados". Usar como referência citada, sem redistribuir a série.
- **QuintoAndar (por bairro):** hoje indisponível ("Nenhum relatório encontrado").
- **Decisão (D32):** FipeZAP por cidade + ajuste do usuário.
