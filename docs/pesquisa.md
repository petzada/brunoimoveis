# Pesquisa de base (11/12/2026)

Síntese das três pesquisas feitas para o PRD: mercado e concorrentes, fontes de dados e jurídico, stack técnica.
Itens com ⚠️ não foram confirmados em fonte. As URLs estão no fim de cada seção.

---

## 1. Mercado e concorrência

### Tamanho e momento
- Caixa, imóveis levados a leilão: 9 mil em 2022, 26 mil em 2023, 47 mil em 2024. Outra fonte fala em "mais de 50 mil" em 2024.
- Caixa, retomadas: 39.591 (2023) e 49.935 (2024, recorde). No 1º tri/2025, 8.762 (−33,4%, por causa de menos inadimplência).
- Mercado total: cerca de 300 mil leilões imobiliários cadastrados em 2025 (27% judiciais, 73% extrajudiciais), número da SPY sem metodologia. No 1º sem/2026 foram 116,6 mil leilões realizados (+25,1%).
- Superbid: de 4.371 para 8.145 leilões em 2024 (+86%).
- Deságio médio de 37,3% sobre a avaliação (Abraim).
- Contexto: Selic chegou a 15% (jun/2025 a mar/2026), com 81,7 milhões de inadimplentes.
- CSV da Caixa de SP em 11/12/2026: **3.625 imóveis**.
  - Leilão SFI: 2.448
  - Venda Direta Online: 511
  - Licitação Aberta: 446
  - Venda Online: 220

### Concorrentes

**Agregadores**

| Solução | O que faz | Preço | Observação |
|---|---|---|---|
| Leilão Imóvel | Maior agregador | Busca grátis; relatório jurídico R$ 499,90 | ~674 mil visitas/mês; 47 mil imóveis; reclamação de pós-venda |
| SPY Leilões | Mapa, filtros, alerta no WhatsApp, calculadora, curso | R$ 197/mês (R$ 99/mês no anual) | Sem IA; também vende assessoria |
| Deu Lance | IA aponta oportunidades; vocação do imóvel pelo zoneamento; análise jurídica humana | Cadastro grátis | Entrou em portfólio de legaltech em 2026 |
| PML Leilões | Agregador com a IA "Leila" (parecer e sugestão de lance) | R$ 59,90/mês; R$ 477/ano | — |
| Resale (BTG) | Marketplace de imóveis retomados | — | — |
| Radar Leilão (Hotmart) | Mapa da lista da Caixa | — | Atualização semanal |

**Analisadores de edital e matrícula com IA**

| Solução | O que faz | Preço | Observação |
|---|---|---|---|
| **Leilo.ai** | Cruza edital, matrícula e processo; veredito, margem, lance máximo; cita a página de cada risco; tem um "Radar" | 3 análises grátis; R$ 97/mês (10 análises); R$ 497/ano | **Concorrente mais próximo** |
| EasyLeilão | Semáforo de risco em 5 dimensões | 1 análise grátis; R$ 49/mês (20 análises); R$ 4 avulsa | — |
| Análise de Leilão | Nota de 0 a 100 | Créditos de R$ 25 a R$ 100 | Parece produto novo |
| Cardeal | Simula TIR (flip ou aluguel); diz rejeitar mais de 90% dos imóveis | Preço não informado | — |
| Matrícula Simples, Leiloa.ai | — | — | Leiloa.ai é voltado ao leiloeiro |

### Leitura do mercado
- Há pelo menos 5 analisadores com IA lançados em 2025–2026, com preços convergindo para R$ 4–25 por análise. **A análise isolada está virando commodity.**
- Os agregadores maduros quase não usam IA. Os novos (Leilo.ai, PML) já juntam busca e IA.
- Ninguém divulga número de usuários ou faturamento.
- O comprador paga por análise: o Leilão Imóvel cobra R$ 499,90 por relatório jurídico.
- Nenhum concorrente posiciona com força o **"quanto você tem → o que cabe no seu bolso"** (a ideia central do Bruno).

### Dores recorrentes (imprensa, sites jurídicos, Reclame Aqui; o Reddit trouxe pouco)
- **Dívidas:** IPTU e condomínio ficam com o comprador nos imóveis da Caixa. Há caso de ~R$ 100 mil de condomínio pago pelo arrematante.
- **Ocupação:** a desocupação pode levar meses ou anos.
- **Custos ocultos:**
  - Comissão de 5% à vista, fora do financiamento.
  - ITBI de 2–3%.
  - Registro.
  - Reserva recomendada de 10–15% do lance.
- **Anulação:** falta de intimação do devedor, erro na descrição do imóvel ou o banco cancelando o lance vencedor.
- **Pagamento:** FGTS e financiamento dependem do imóvel; se o edital não fala, é à vista.

Fontes: leilaoimovel.com.br, semrush, reclameaqui.com.br (Leilão Imóvel, Zuk, Mega), spyleiloes.com.br, em.com.br (Deu Lance), pmlleiloes.app, leilo.ai, easyleilao.com.br, analisedeleilao.com.br, blog.cardeal.app, seudinheiro.com (2024), jornaldocomercio.com (2025), forbes.com.br (07/2026), caixa.gov.br FAQ, correiobraziliense.com.br, itatiaia.com.br, conjur.com.br, migalhas.com.br.

---

## 2. Fontes de dados

### Caixa (testado em 11/12/2026)
- **CSV por UF:** `https://venda-imoveis.caixa.gov.br/listaweb/Lista_imoveis_{UF}.csv`.
  - Acesso: sem captcha.
  - Formato: separador `;`, codificação Latin-1, uma linha de título antes do cabeçalho.
  - Campos: nº do imóvel, UF, cidade, bairro, endereço, preço, avaliação, desconto, financiamento, descrição (texto livre), modalidade, link.
  - Números: decimal com vírgula no preço; ponto no desconto.
- **Matrícula em PDF:** `.../editais/matricula/{UF}/{ID}.pdf` (baixou sem bloqueio).
- **Página de detalhe:** protegida por Radware Bot Manager. **Não contornar.**
- **Atualização:** parece diária ⚠️.

### Outros bancos e leiloeiros
- **Bancos** (BB, Santander, Bradesco, Itaú) vendem pelos leiloeiros parceiros: Zuk, Mega, Biasi, Sold, Frazão etc. Não há API pública.
- **robots.txt dos portais:**
  - Mega e Frazão: `Allow: /`, com sitemap.
  - Zuk: bloqueia `/edital` e `/ajax-lote*`.
  - Sold: bloqueia `/busca-avancada`.
  - Superbid e leilaoimovel: Cloudflare.
  - ⚠️ É preciso revisar os termos de uso de cada um.
- **Leilões judiciais:** o edital fica no site do leiloeiro (CPC art. 887). Não há base central. O DataJud (CNJ) traz só metadados processuais.

### Dados complementares
- **ITBI de São Paulo:** a prefeitura publica todo mês as transações (SQL e valor, sem nomes), com 5 anos de histórico (Lei 18.161/2024). Serve como referência de valor de mercado.
- **FipeZap:** índice público. Os dados granulares são vendidos (DataZAP).
- **Matrícula (ONR/SAEC):** paga por certidão. ⚠️ API exige credenciamento. Para imóveis da Caixa, a matrícula é grátis no próprio site.
- **IPTU:** certidão por prefeitura, muitas vezes com captcha. Não há API.
- **Condomínio:** dado não público.
- **Processos judiciais:** Judit, a partir de R$ 0,25 por consulta; Escavador, preço não publicado.

### Open source
- **Scrapers da Caixa:** RafaAmft/Scraper-leilao-caixa (avisa que o Radware bloqueia), SergioPacheco/imovue, euvitorfx/imoveis-caixa, aquilesbh/caixa-leiloes, DouglasFantoni/scrapper-imoveis.
- **Bibliotecas brasileiras:** BrasilAPI, geobr, geocodebr (CNEFE), brutils-python, querido-diario.

---

## 3. Jurídico (resumo)

- **Scraping:**
  - Não há acórdão específico.
  - Riscos: violar termos de uso, contornar anti-bot e copiar fotos e textos (direito autoral e concorrência desleal).
  - Prática recomendada: respeitar o robots.txt, limitar a taxa de requisições, guardar só fatos, linkar a fonte e buscar parcerias com os leiloeiros.
- **LGPD:**
  - Editais trazem nomes e CPFs de devedores. São dados de acesso público (art. 7º §3º), mas o uso precisa respeitar a finalidade.
  - Mascarar esses dados na interface, não indexar pessoas, documentar legítimo interesse (LIA) e anonimizar antes de mandar ao LLM.
- **CVM:**
  - Imóvel comprado diretamente não é valor mobiliário.
  - **Não oferecer cotas, frações ou "clube de arremate"**: isso vira contrato de investimento coletivo.
- **CDC:**
  - O SaaS responde por informação defeituosa.
  - Mitigar com disclaimer, citação do trecho de origem, score de confiança e linguagem que nunca diz "recomendamos comprar".
- **Regras que o motor precisa modelar:**
  - **Lei 9.514/97 com a redação da Lei 14.711/2023:**
    - 1º leilão em até 60 dias da consolidação, com mínimo na avaliação.
    - 2º leilão em até 15 dias, com mínimo igual à dívida mais despesas; o credor pode aceitar ≥ 50% da avaliação.
    - Direito de preferência do devedor até o 2º leilão.
  - **CPC (leilão judicial):** preço vil abaixo de 50% da avaliação (art. 891); parcelamento com 25% de entrada e saldo em até 30 meses (art. 895).
  - **Comissão do leiloeiro:** 5% (Decreto 21.981/32).
  - **IPTU:** pelo Tema 1134 do STJ, no leilão judicial a dívida se sub-roga no preço. No extrajudicial da Caixa, o edital costuma transferi-la ao comprador.
  - **Condomínio:** obrigação propter rem; o arrematante responde se o débito constou no edital ou se tinha ciência dele.
  - **ITBI:** pelo Tema 1113 do STJ, a base é o valor de mercado ou o da arrematação.

---

## 4. Stack técnica (insumos)

- **Leitura do PDF:**
  - Detectar se há camada de texto (pypdfium2).
  - Com texto: enviar só o texto ao LLM, que é mais barato.
  - Escaneado: enviar o PDF nativo ao LLM, ou usar Docling com RapidOCR.
  - Evitar PyMuPDF (AGPL) e verificar a licença dos pesos do Marker/Surya.
- **Custo de LLM por edital de 25 páginas:**
  - Haiku 5.5: ~US$ 0,004–0,008.
  - Sonnet 5.5: ~US$ 0,08–0,15.
  - Gemini 3.5 Flash-Lite: ~US$ 0,013–0,025.
  - Batch dá 50% de desconto.
  - Acima de 100k tokens o Haiku 5.5 muda de faixa de preço: dividir o documento ou enviar só o texto.
- **Extração:**
  - Usar structured outputs com `{valor, trecho_literal, pagina}` e validar o trecho por fuzzy match (padrão do LangExtract).
  - Montar um gold set de 100 editais para os evals.
  - Custo total e ROI calculados em **código determinístico**, nunca pelo LLM.
- **Dados e infraestrutura:**
  - Supabase (Postgres, PostGIS, Auth, Storage, cron), Postgres FTS em português e R2 para os PDFs.
  - Scrapy, ou Playwright só quando necessário, com uma fila no Postgres.
- **Front:** Next.js com páginas públicas SSG/ISR para SEO e MapLibre para mapas.
- **Pagamentos:**
  - Asaas: Pix Automático, cartão e boleto, mas exige CNPJ com 6 meses.
  - Stripe Brasil não tem Pix Automático.
- **Alertas:**
  - E-mail pelo Resend (grátis até 3 mil/mês).
  - Telegram (grátis).
  - WhatsApp Cloud API: utility ~US$ 0,0078 e marketing ~US$ 0,07 por mensagem. Risco de a Meta classificar alerta como marketing.
- **Infra do MVP:** ~US$ 150–550/mês, sendo a maior parte LLM.

Fontes técnicas: platform.claude.com (pricing, pdf-support, structured-outputs), aistudio.google.com/pricing, github.com/google/langextract, docling-project.github.io, docs.asaas.com (pix-automatico), docs.stripe.com/payments/pix, developers.facebook.com (whatsapp pricing), resend.com/pricing, developers.cloudflare.com/r2/pricing, supabase.com/pricing.
