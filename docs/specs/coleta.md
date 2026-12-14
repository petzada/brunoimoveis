# Coleta (frente A — `shared/coleta/**`, `motor/src/coleta/**`)

Base: PRD seções 4.1–4.3, D7, D11, D36, D37, D40; resultados em [../spikes.md](../spikes.md).

## 1. Regras inegociáveis
1. Respeitar o `robots.txt` (lido e guardado por fonte a cada coleta).
2. **Nunca contornar anti-bot.** Resposta 302 para `validate.perfdrive.com`, 403 ou captcha lança
   `BloqueioDetectado`: a fonte para e alerta a equipe.
3. User-Agent fixo: `LeiloesBot/1.0 (+https://leiloes.marct.co/robo)`. A página `/robo` explica o coletor e dá um
   contato.
4. Rate limit por domínio: Caixa 1 req/s; leiloeiros 1 req a cada 2 s; coleta às 05:00.
5. Guardar só fatos + link oficial. Fotos seguem a D11 (seção 6). Nunca baixar ou exibir logotipos (D37).
6. Cada coletor tem a flag `coletor_{fonte}` (D44): desligada, ele não roda.

## 2. Caixa (M0)
### 2.1 Lista
- `GET https://venda-imoveis.caixa.gov.br/listaweb/Lista_imoveis_{UF}.csv` para cada UF coberta (M0: SP).
- Decodificar com `TextDecoder('windows-1252')`, descartar a linha 1 (título; guardar a data de geração), linha 2 =
  cabeçalho, `trim` em todos os campos.
- Normalizar:
  - `chaveFonte` = ID completado com zeros até 13 dígitos.
  - Preço/avaliação: `"319.294,46"` → `31929446` centavos. Desconto `"36.27"` → `0.3627`.
  - `Financiamento` → boolean.
  - `Modalidade` → `leilao_sfi` | `licitacao_aberta` | `venda_direta_online` | `venda_online`.
  - `Descricao` → tipo, área privativa/total, quartos, vagas por regex
    (`(\d+[.,]?\d*) de área (privativa|total)`, `(\d+) qto`, `(\d+) vaga`). Falhou → fica nulo e a análise da
    matrícula preenche.
  - `linkOficial` = link de acesso (só para o usuário clicar).
- `natureza` = `extrajudicial` (todos os imóveis da Caixa no CSV).
- Documentos: matrícula sempre em `…/editais/matricula/{UF}/{ID13}.pdf`.

### 2.2 Indexador de editais SFI (D36)
- Tabela `edital_caixa`. A cada coleta, para cada sufixo conhecido (começa com `0226`):
  `HEAD …/editais/EL{NNNN}{sufixo}CPARE.PDF` a partir do maior número indexado + 1, parando depois de **5 erros 404
  seguidos**.
- Para cada edital novo: baixar, gravar em `pdfs/{sha256}.pdf` e criar o `documento` (frente A), extrair o texto
  com `extrairTexto` da frente B, ler o resumo (número, leiloeiro, site, datas do 1º e do 2º
  leilão) e a lista de IDs de 13 dígitos (`\b\d{13}\b`) e, no Anexo II, os IDs de 8 dígitos (sem os zeros à
  esquerda) só quando vêm logo antes de um valor em reais, para não confundir com IPTU ou matrícula (pedido #62).
- Associação: só para imóveis com modalidade `leilao_sfi` no CSV. Se o ID aparecer em vários editais, usar o de 1º
  leilão mais recente. Grava `imovel.edital_id`, as datas, o leiloeiro e a linha `imovel_documento` (papel `edital`).
- Virada de ano: na primeira coleta de cada mês, testar também o sufixo do ano seguinte (`0227`…) com
  `EL0001{sufixo}`. Achou → adicionar à lista de sufixos.
- Licitação Aberta e Venda Direta: sem edital (documento `regras_modalidade` sintético, gerado a partir da tabela
  `regra_modalidade`).

## 3. Mega Leilões (M1, D37)
- Listar pelas páginas `https://www.megaleiloes.com.br/vendedores/{slug}` (lista inicial: `santander`, `santander-af`,
  `itau`, `itau-af`, `bradesco`, `bradesco-af` (⚠️ confirmar), com paginação.
- Aceitar só lotes cuja URL termina em `-x{id}` **e** cuja página mostra o rótulo "Extrajudicial". O comitente sai da
  página; se vier vazio, usar o vendedor da listagem.
- Extrair com `HTMLRewriter`: endereço, área, lance de cada praça, datas, avaliação e os links de edital e matrícula
  (`cdn1.megaleiloes.com.br/batches/{id}/…` ou `/auctions/{id}/…`).

## 4. Frazão (M1, D37)
- `https://www.frazaoleiloes.com.br/sitemap-lotes.xml` → `/lote/{id}-{slug}`.
- Natureza: aceitar quando o leilão é de banco **e** está na categoria "Alienação Fiduciária" ou o título traz
  "Leilão do Banco …" e não traz "Judicial".
- Documentos: `GET /Sale/LotDocs?loteId=…&leilaoId=…` → PDFs em `cdn.frazaoleiloes.com.br/file/leilaoanexo/…`.

## 5. Normalização, deduplicação e eventos
- `endereco_normalizado`: caixa alta, sem acento, abreviações padronizadas (R., AV., AP., BL.) e número separado.
- `hash_conteudo` = hash dos campos relevantes. Se mudou, grava um `imovel_evento` (`preco`, `praca`, `status`,
  `documento`) e enfileira `compatibilidade`.
- **Duplicidade entre fontes:** a mesma matrícula + cartório, ou o mesmo endereço normalizado + área ±5%, vira um
  imóvel canônico. A fonte com edital tem prioridade (leiloeiro > Caixa CSV). As outras ficam em `link_oficial`
  alternativos.
- **Encerramento (só aqui, não no cron de manutenção):** imóvel ausente na coleta do dia em que a fonte respondeu normalmente → `encerrado`. Se a fonte falhou, nada muda.
- **Queda de volume:** coleta com 30% menos itens que a anterior → alerta e não encerra nada.

## 6. Documentos e fotos
- Fila `documentos`: baixa o PDF → `sha256` → se já existe, reaproveita; senão grava `pdfs/{sha256}.pdf` (privado),
  cria `documento` + `imovel_documento` e, quando todos os documentos esperados do imóvel existem (matrícula + edital
  SFI, se houver), enfileira `analise` uma vez por imóvel. **A extração de texto é da frente B** (analise.md §2): a
  frente A não lê o conteúdo do PDF, exceto os editais SFI no indexador (§2.2), que usam a função `extrairTexto`
  exportada por `shared/analise/texto.ts` (stub criado no T0, implementado pela frente B).
- Fotos (M1, D11): baixar, redimensionar para WebP de no máximo 1280 px, gravar `fotos/{imovel_id}/{n}.webp` com
  crédito "Foto: {fonte}" e `apagar_em = fim do leilão + 90 dias`. A flag `fotos_so_link_{fonte}` ligada troca
  para "só link" sem deploy.

## 7. Geocodificação (D40)
- **Lote offline (`ferramentas/geocodificacao/`, R + geocodebr):** a cada coleta, exporta do D1 os imóveis sem
  `lat` → geocodebr (CNEFE 2022) → grava `lat`, `lng`, `geo_precisao`, `distrito` (ponto-em-polígono com os distritos
  de SP do geobr/GeoSampa) e `geohash6`.
- **Fallback online (`Geocoder` OpenCage, fila `geocodificar`):** só para o que não casou no nível `numero`/`logradouro`. Respeitar
  2.500 consultas/dia. Guardar o resultado para sempre.
- Sem coordenada → o imóvel aparece no feed e fica fora do mapa.

## 8. Testes e critério de pronto
- Fixtures **sintéticas** versionadas em `fixtures/coleta/` (CSV com 30 linhas inventadas nos formatos reais,
  HTML de lote da Mega e da Frazão anonimizados, sitemap). Testes contra os arquivos reais em `.dados-locais/`
  rodam só localmente (`pnpm test:local`).
- Casos obrigatórios:
  - ID de 8 dígitos;
  - decimal BR e desconto com ponto;
  - CSV com linha de título;
  - 302 → perfdrive gera `BloqueioDetectado`;
  - 5 erros 404 seguidos encerram o indexador;
  - ID em dois editais;
  - lote judicial descartado;
  - queda de 30% no volume.
- **Pronto quando:** a coleta completa de SP roda localmente contra as fontes reais com 100% dos imóveis do CSV
  normalizados, ≥ 98% dos SFI com edital associado e zero requisição bloqueada.
