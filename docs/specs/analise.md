# Análise com IA (frente B — `shared/analise/**`, `motor/src/analise/**`, `evals/**`)

Base: PRD seção 11.1 (D39), D19, D26, seção 4.4 (LGPD). Contratos em [contratos.md](contratos.md).

## 1. Visão geral
```
PDF (R2) → texto por página (unpdf) → página escaneada? → transcrição (Claude) → máscara de PII
  → Haiku 5.5 + Citations (Batch API) → parser "campo: valor" → Zod → valor dentro do trecho?
  → campos categóricos → Jev (OpenRouter) → ≥ 0,85 verificado | senão Sonnet 5.5 → ainda diverge? não verificado
  → riscos (Sonnet 5.5 + Citations) → resumo → Analise (D1) → enfileira enriquecer + compatibilidade
```

## 2. Texto e PII
- **`extrairTexto(pdf)`** (unpdf/pdf.js): devolve as páginas. Página com menos de 200 caracteres é escaneada → vai
  para transcrição: o Claude Haiku recebe a imagem da página e devolve o texto literal. O texto transcrito é marcado e
  passa pelo mesmo fluxo.
- **Fallback:** se o unpdf falhar no PDF inteiro, usar o `toMarkdown` do Workers AI.
- **Máscara (`mascararPII`):**
  - CPF (`\d{3}\.?\d{3}\.?\d{3}-?\d{2}`, validado pelo dígito com brazilian-utils) → `[CPF_n]`.
  - RG perto de "RG", "R.G.", "SSP" → `[RG_n]`.
  - O CNPJ **não** é mascarado (identifica banco ou leiloeiro).
  - O mapa placeholder → valor é cifrado e guardado com o texto. **Nunca** é enviado ao LLM nem exibido.
- Saída gravada em `textos/{sha256}.json`: `{ paginas: string[], escaneadas: number[], mapaCifrado }`.

## 3. Extração (Haiku 5.5, Citations)
- Documento enviado como **custom content**: um bloco de texto por página, `citations: { enabled: true }`, com
  `cache_control` no documento e no prompt de sistema.
- Sem `temperature` nos pedidos à Anthropic (a API recusa sampling fora do padrão nos modelos 5.5; pedido #59): a
  reprodutibilidade fica com a conferência em código e as evals. O Jev (OpenRouter) segue com `temperature: 0`.
- O prompt de sistema (versionado em `shared/analise/prompts/extracao.v{n}.ts`, texto exportado de um módulo
  porque o Worker não importa `.md`; pedido #57) lista as chaves da tabela de
  contratos, os valores permitidos de cada enum e as instruções:
  - Uma linha por chave, no formato `chave: valor`, em português, na ordem dada.
  - Use `nao_informado` quando o documento não trata do assunto. Nunca deduza.
  - Valores em R$ como aparecem no documento. Datas como aparecem.
  - Listas (`processos_citados`, `onus_matricula`): uma linha por item, `chave[]: …`.
- Edital + matrícula do mesmo imóvel vão **na mesma requisição** (dois documentos), para cruzar as informações.
- **Texto:** o consumidor da fila `analise` extrai o texto de todo documento com `texto_status = pendente` antes de
  analisar (§2) e grava `paginas`, `paginas_escaneadas`, `texto_r2_key` e `texto_status`.
- Lote: a fila `analise` agrupa em lotes de até 500 requisições, registrados na tabela `lote_analise`. O cron de 30 min envia o lote e coleta os resultados.
  F8 (upload) usa o modo `imediato`, com o Sonnet direto.

## 4. Montagem e validação em código
1. O parser junta o texto e as citações de cada linha (a citação vem anexada ao bloco de texto que a gerou).
2. Converte: R$ → centavos; datas → ISO; percentuais → fração; enums → normalizados (sem acento, minúsculo).
3. Zod valida o objeto inteiro. Chave ausente → `nao_informado`; valor fora do enum → `nao_verificado`.
4. **Valor dentro do trecho:** para números, datas e R$, o valor normalizado precisa aparecer no `trecho` normalizado
   (NFKC, espaços colapsados, hifenização de fim de linha desfeita). Usa `approx-string-match` com até 10% de erros
   para tolerar a quebra de texto. Falhou → reextrai o campo com o Sonnet. Falhou de novo → `nao_verificado`.
5. Campo sem citação e diferente de `nao_informado` → `nao_verificado`.

## 5. Verificação categórica (Jev, D39)
- Campos: os marcados como **categóricos** em contratos.md.
- Chamada via OpenRouter (`typesafe/jev-1.14`, versão fixada). *Choice* com as opções do enum. Estado =
  `{ campo, pergunta_em_portugues, trechos_citados }`. Se o campo não tiver citação, o estado traz as páginas mais
  relevantes, encontradas por busca de palavras-chave.
- Concorda com o Haiku com probabilidade ≥ `limiar_jev` (padrão 0,85, calibrado no gold set) → `verificado`.
  Discorda ou fica abaixo do limiar → Sonnet reextrai o campo → concorda com o Jev ou o Jev fica ≥ limiar →
  `verificado`; senão → `nao_verificado` + `campo_revisao`.
- Flag `jev_verificador` desligada: o passo é pulado e os campos categóricos dependem só da citação (status
  `verificado` se houver citação válida).

## 6. Riscos e resumo (Sonnet 5.5, Citations)
- Entrada: os documentos (cache) + os campos já validados.
- Saída em linhas `risco: codigo | nivel | titulo | explicacao`, com citações. Catálogo inicial de códigos:
  `ocupado`, `ocupacao_nao_informada`, `preferencia_devedor`, `onus_ativo`, `divida_iptu_comprador`,
  `divida_condominio_comprador`, `divida_condominio_valor_desconhecido`, `processo_em_andamento`,
  `divergencia_area`, `consolidacao_nao_averbada`, `sem_visitacao`, `sem_financiamento`, `prazo_pagamento_curto`.
  Código fora do catálogo → descartado e registrado no log.
- `resumo`: 3–5 frases em português simples. **Proibido:** "recomendamos", "compre", "bom negócio", "vale a pena".
  Um filtro em código rejeita esses termos e regenera.

## 7. Chat do imóvel (F14)
- `POST /api/imoveis/:id/chat` (imóvel do catálogo) e `POST /api/analises/:id/chat` (edital enviado na F8), com
  streaming; o mesmo núcleo em `shared/analise/chat.ts`. O Haiku 5.5 recebe os documentos (custom content com cache), o
  glossário resumido e a pergunta, com citações ligadas.
- Prompt: responder **só** com base nos documentos e no glossário. Se o documento não responder, dizer "o edital não
  informa" e sugerir o que conferir. Sem recomendação de compra. Sem números que não estejam no documento ou na ficha.
- Cotas: Grátis 3, Iniciante 50/mês, Investidor 300/mês. O beta usa as cotas do Investidor.
- Guarda: pergunta e resposta + citações em `chat_mensagem`.

## 8. Custos e limites
- Custo de cada chamada gravado em `analise.custo_usd`. Passou de `custo_ia_alerta_usd_dia` no dia →
  `alertarEquipe('custo_ia', …)`. O painel mostra o custo por dia e por imóvel.
- Documento acima de 90k tokens → dividido por seção (o edital SFI tem resumo + lista de imóveis: para extrair os
  dados de um imóvel, enviar o resumo + as condições gerais + a linha daquele ID, não a lista inteira).
- Reprocessamento: mudou `versao_prompt` → o painel permite reprocessar em lote.

## 9. Evals (critério de pronto da frente B)
- **Gold set** (`evals/gold/manifesto.json` versionado; PDFs em `.dados-locais/`):
  - 50 casos Caixa (edital SFI + matrícula, com pelo menos 10 matrículas escaneadas);
  - 20 de Mega/Frazão;
  - 10 judiciais (F8).
  - Anotação manual: o Bruno revisa os campos de risco.
- Suites evalite em `evals/`:
  - **Extração:** acerto por campo. Valores e datas por igualdade exata; enums por acurácia; listas por
    precisão e recall.
  - **Citações:** % de campos não-`nao_informado` com citação cujo trecho contém o valor.
  - **Jev:** taxa de detecção dos erros categóricos do Haiku e taxa de falsos alarmes.
  - **Riscos:** recall dos riscos anotados; zero termo proibido no resumo.
  - **Chat:** 30 perguntas com resposta esperada; respostas sem citação contam como erro.
- **Metas para o M0:**
  - ≥ 95% de acerto nos campos de valor;
  - ≥ 90% nos categóricos e nos riscos;
  - ≥ 98% de citações com o valor no trecho;
  - ≤ 5% de campos `nao_verificado` por análise;
  - Jev: ≥ 80% de detecção com ≤ 10% de falsos alarmes, ou a flag sai desligada.
- Rodar as evals a cada mudança de prompt ou modelo (localmente; no CI quando o remoto existir), registrando os
  resultados em `evals/resultados/AAAA-MM-DD.md`.
