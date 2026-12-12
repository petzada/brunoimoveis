# PRD — Analisador de Leilões de Imóveis (nome provisório: brunoimoveis)

> Status: **v1.3 — pronto para orquestração** (47 decisões, D1–D47; rodada 2 na seção 10, open source na seção 11, execução na seção 12). Cada tema foi revisado contra os anteriores; ajustes estão marcados com 🔁.
> Última atualização: 2026-12-11 · Pesquisa de base: [docs/pesquisa.md](docs/pesquisa.md)

## Resumo executivo
SaaS para quem quer comprar imóvel em leilão, nascido da ideia do Bruno (corretor e sócio de domínio).
- **Diferencial:** **perfil primeiro**. A pessoa diz quanto tem e o que quer, e o produto mostra só os leilões
  extrajudiciais (Caixa + bancos) que cabem no bolso dela.
- **O que cada imóvel traz:** edital e matrícula traduzidos pela IA, custo total real calculado em código e riscos com
  o trecho do documento citado.
- **Análise avulsa:** qualquer edital enviado pelo usuário, inclusive judicial, também é analisado.
- **Lançamento:** SP primeiro, beta fechado com a rede do Bruno em produção (leiloes.marct.co) assim que os critérios de qualidade do M0 forem cumpridos (D24).
- **Abertura pública:** duas iscas grátis por WhatsApp e planos Grátis / R$ 47,90 / R$ 97.
- **Stack:** a mesma do Garimpo (Cloudflare Workers, Next.js/OpenNext, D1, Queues, R2, WhatsMiau, Woovi, AbacatePay)
  com Claude Haiku 5.5 e Sonnet 5.5.

## Legenda de status das seções
- 🟡 Pendente — ainda não debatido
- 🟢 Decidido — fechado no debate
- 🔁 Reaberto — uma decisão posterior exigiu revisão

---

## 0. Origem da ideia (contexto do Bruno)

Bruno é corretor de imóveis. Hoje trabalha com captação, mas o objetivo dele é virar investidor:
juntar cerca de R$ 50 mil, comprar o primeiro apartamento em leilão, revender e repetir o ciclo.

A dor que ele descreveu, nas palavras dele resumidas:
- O mercado de leilão é "muito bom, muito forte", mas o **edital** é o grande obstáculo: um texto longo,
  cheio de termos técnicos, que ninguém quer ler.
- "É só jogar no GPT" resolve para alguns, mas a maioria das pessoas não quer baixar, copiar e colar o
  edital: quer algo **mastigado**.
- O que ele imagina: um aplicativo que já mostre o **perfil ideal** para cada pessoa. Exemplo dado por ele:
  "você tem X para investir; este leilão de apartamento tem X de dívida, tem (ou não) morador…".
- Ele acredita que há muito déficit de informação nesse caminho e que quem explicar isso de forma simples
  ganha dinheiro.

Fonte: dois áudios de WhatsApp do Bruno (11/12/2026), transcritos localmente.

---

## 1. Problema, público-alvo e proposta de valor — 🟢

### 1.1 Problema
Comprar imóvel em leilão dá descontos médios de cerca de 37% sobre a avaliação, mas a decisão exige ler e cruzar
documentos longos e técnicos: edital, matrícula e às vezes processo. Exige também calcular custos que não aparecem
no lance:
- comissão de 5% à vista;
- ITBI;
- registro;
- dívidas de IPTU e condomínio, que na Caixa costumam ficar com o comprador;
- desocupação;
- reforma.

O iniciante não sabe se um imóvel cabe no bolso dele nem quais riscos está assumindo. O investidor recorrente perde
tempo triando centenas de imóveis para achar poucos que valem a pena.

### 1.2 Público-alvo (decisão D1)
Dois perfis de pessoa física desde o lançamento, atendidos por planos diferentes:

| Persona | Quem é | O que precisa | Gatilho de pagamento |
|---|---|---|---|
| **P1 — Iniciante** (o Bruno de hoje) | Tem entre R$ 30 mil e R$ 300 mil, ainda não arrematou ou arrematou uma vez | Edital "mastigado", custo total real, "isso cabe no meu bolso?", risco explicado em português simples | Medo de errar no primeiro arremate |
| **P2 — Recorrente** | Arremata uma ou mais vezes por ano, faz flip ou aluguel | Volume e velocidade: filtros, alertas, análise em lote, comparação, margem e lance máximo | Tempo e custo de oportunidade |

Corretores e assessorias (B2B) ficam fora do lançamento e voltam como expansão no roadmap.

### 1.3 Abrangência do produto (decisão D2)
- **Agregador:** só leilões **extrajudiciais** (Lei 9.514/97) da **Caixa e de outros bancos**. A Caixa publica um
  CSV por estado e os editais são padronizados, o que facilita a extração.
- **Análise sob demanda:** o usuário **envia o edital (PDF ou link) de qualquer leilão**, inclusive judicial, e recebe
  a análise. Esse fluxo também é candidato a isca gratuita para captar leads, no estilo do licitacerta.com.br
  (análise grátis em troca de um dado de contato). O formato da isca é decidido no Tema 5.

### 1.4 Cobertura geográfica (decisão D3)
- **Lançamento:** estado de São Paulo, onde estão o maior volume (3.625 imóveis da Caixa em 11/12/2026) e os melhores
  dados públicos de preço (ITBI de SP).
- **Logo depois:** Brasil inteiro. A lista da Caixa e a análise do edital já são nacionais; o que muda por região é a
  qualidade dos dados de valor de mercado.

### 1.5 Proposta de valor
> **"Diga quanto você tem. A gente mostra os leilões que cabem no seu bolso, com o edital traduzido, o custo total
> real e cada risco com o trecho do documento que o comprova."**

Os três pilares, vindos da fala do Bruno:
1. **Perfil primeiro:** o ponto de partida é o orçamento e o objetivo da pessoa, não uma lista de imóveis.
2. **Edital mastigado:** ninguém precisa baixar, copiar ou colar nada.
3. **Números honestos:** dívidas, ocupação e custos somados num valor final, sem surpresa.

## 2. Mercado, concorrência e diferenciação — 🟢

Detalhes e fontes em [docs/pesquisa.md](docs/pesquisa.md).

### 2.1 Mercado
- **Leilões imobiliários:** cerca de 300 mil cadastrados no Brasil em 2025, 73% extrajudiciais.
  No 1º semestre de 2026 foram 116,6 mil realizados, alta de 25%.
- **Caixa:** 47 a 50 mil imóveis levados a leilão em 2024. Só o CSV de SP lista 3.625 imóveis (11/12/2026).
- **Por que agora:** Selic alta e inadimplência recorde alimentam a oferta. As retomadas da Caixa caíram em 2025,
  mas o volume total de leilões continua crescendo.
- **Atração para o comprador:** deságio médio de 37% sobre a avaliação.

### 2.2 Concorrentes diretos
| Concorrente | Tipo | Preço | O que tem | O que falta frente a nós |
|---|---|---|---|---|
| Leilo.ai | IA + radar | R$ 97/mês (10 análises) | Análise com citação, lance máximo | Começa pelo imóvel, não pelo perfil do investidor |
| PML Leilões | Agregador + IA | R$ 59,90/mês | Busca + parecer da IA "Leila" | Não faz match financeiro |
| EasyLeilão | IA avulsa | R$ 49/mês ou R$ 4 por análise | Semáforo de risco | Não agrega imóveis |
| SPY Leilões | Agregador | R$ 197/mês | Cobertura ampla, alertas no WhatsApp | Não tem IA; viabilidade opaca |
| Leilão Imóvel | Agregador | Grátis + R$ 499,90 por relatório humano | Tráfego (~670 mil visitas/mês) | Não tem IA; análise cara |

**Leitura:** a análise isolada de edital já virou commodity (R$ 4 a 25 por análise) e os agregadores estão incorporando
IA. Competir só na qualidade da análise ou no preço é entrar numa briga que já está acontecendo.

### 2.3 Diferencial central (decisão D4)
**"Perfil primeiro: o que cabe no seu bolso."** O produto começa pelo dinheiro e pelo objetivo do investidor e só mostra
leilões viáveis para ele, já com o custo total real calculado. A análise do edital é um meio para isso, não o produto
final.

Os outros diferenciais, que ajudam mas não definem o posicionamento:
- **Citação do trecho** do edital ou da matrícula por trás de cada risco (só a Leilo.ai faz algo parecido).
- **Custo total determinístico e auditável:** a fórmula fica aberta para o usuário, não é uma caixa-preta da IA.
- **Linguagem do iniciante**, com explicação de cada termo.
- **Credibilidade de quem é do mercado:** o Bruno é corretor e sócio (decisão D6).

### 2.4 Camada humana (decisão D5)
- **MVP:** 100% automático (IA + regras).
- **Fase seguinte:** revisão por advogado parceiro como upsell pago. A referência de preço do mercado é o relatório
  humano de R$ 499,90 do Leilão Imóvel.

### 2.5 Papel do Bruno (decisão D6)
O Bruno é **sócio de domínio**:
- valida as regras de negócio e os cálculos;
- é usuário piloto;
- traz a rede de corretores e investidores;
- pode ser o rosto do marketing.

O acordo societário fica fora deste PRD.

## 3. Escopo do MVP e funcionalidades — 🟢

### 3.1 Decisões de escopo
- **D7 — Fontes do MVP:**
  - **Caixa:** CSV por estado e matrícula em PDF.
  - **Dois leiloeiros que trabalham para bancos: Mega Leilões e Frazão.** O robots.txt dos dois libera a coleta e
    eles publicam sitemap. Os termos de uso precisam ser revisados antes (ver Tema 4).
  - Desses leiloeiros, entram **só os leilões extrajudiciais** (respeita a D2). Os judiciais são descartados na coleta.
  - Os outros leiloeiros (Zuk, Sold, Superbid etc.) entram na fase 2, com prioridade para parcerias.
- **D8 — Valor de mercado:**
  - **SP:** preço do m² calculado a partir das transações de ITBI publicadas pela Prefeitura de SP, por região e tipo
    de imóvel. É uma sugestão que o usuário sempre pode editar.
  - **Fora de SP:** usa o valor de avaliação do edital, com aviso explícito de que costuma ser otimista.
- **D9 — Alertas:**
  - **E-mail** em todos os planos.
  - **WhatsApp** nos planos pagos, via **Whatsmiau** (whatsmiau.dev). 🔁 *Revisado no Tema 5 (D14):* leads grátis também
    recebem no WhatsApp a entrega única da isca (transacional, com opt-in). Alertas recorrentes por WhatsApp continuam só
    nos planos pagos. É uma API REST não oficial, que usa a conexão do
    WhatsApp Web, com rotas parcialmente compatíveis com a Evolution API e planos a partir de cerca de R$ 30/mês.
- **D10 — Plataforma:** web responsiva instalável como app (PWA). App nativo só se houver tração.

> ⚠️ **Risco aceito na D9.** O Whatsmiau não é a API oficial da Meta. O número pode ser banido, e o uso fere os termos
> do WhatsApp, sobretudo com mensagens em volume.
>
> Mitigações obrigatórias:
> 1. **Interface `Notifier`** no código, para trocar de provedor sem mexer no resto (Whatsmiau → WhatsApp Cloud API oficial).
> 2. **Opt-in explícito** do usuário para receber no WhatsApp, com "PARAR" para sair.
> 3. **Número dedicado** ao produto, nunca o pessoal do Bruno.
> 4. **Ritmo de envio** de no máximo 1 mensagem a cada poucos segundos, com resumo diário em vez de uma mensagem por imóvel.
> 5. **Gatilho de migração:** passar para a API oficial ao chegar a 500 assinantes com WhatsApp ou no primeiro bloqueio, o que vier antes.

### 3.2 Funcionalidades do MVP
| ID | Funcionalidade | Descrição | Persona |
|---|---|---|---|
| F1 | **Onboarding de perfil financeiro** | Dinheiro disponível à vista; se usa financiamento ou FGTS e quanto; objetivo (morar, revender ou alugar); cidades e bairros; tipo de imóvel; aceita imóvel ocupado? aceita reforma? Leva menos de 2 minutos | P1, P2 |
| F2 | **Coleta diária** | Caixa SP + Mega + Frazão (só extrajudiciais), com deduplicação. Baixa edital e matrícula | — |
| F3 | **Análise automática do edital e da matrícula** | A IA extrai os campos e cada um vem com o trecho e a página de origem (ver 3.3) | P1, P2 |
| F4 | **Motor de custo total** | Fórmula determinística: lance + comissão + ITBI + registro + dívidas que ficam com o comprador + desocupação estimada + reforma estimada + custo de carregar o imóvel até vender. Cada parcela é editável | P1, P2 |
| F5 | **"Cabe no seu bolso"** | Feed ordenado por compatibilidade com o perfil. Cada imóvel recebe um selo: Cabe / Cabe apertado / Não cabe, com o motivo | P1, P2 |
| F6 | **Ficha do imóvel** | Resumo em português simples, semáforo de riscos com citações, custo total, lucro estimado (revenda ou aluguel), lance máximo sugerido para a margem-alvo, link para a fonte oficial | P1, P2 |
| F7 | **Glossário embutido** | Cada termo técnico (consolidação, SFI, propter rem…) tem uma explicação curta que aparece ao tocar | P1 |
| F8 | **Análise de edital enviado** | O usuário sobe um PDF ou cola um link de qualquer leilão, inclusive judicial, e recebe a mesma ficha (sem o agregador). Também serve de isca gratuita (formato no Tema 5) | P1, P2 |
| F9 | **Alertas** | Resumo diário por e-mail; WhatsApp nos planos pagos (D9) | P1, P2 |
| F10 | **Favoritos e comparação** | Salvar imóveis e comparar até 4 lado a lado | P2 |
| F11 | **Páginas públicas por imóvel (SEO)** | Versão resumida, indexável e sem dados pessoais (ver Tema 4). A análise completa fica atrás do login | aquisição |
| F12 | **Conta, planos e pagamento** | Cadastro, assinatura, limites por plano (Tema 5) | — |
| F13 | **Painel interno** | Saúde dos coletores, fila de análises, custo de IA, correção manual de campos extraídos | equipe |
| F14 | **Pergunte sobre este imóvel** | Chat que responde dúvidas usando **só** o edital e a matrícula daquele imóvel, mais o glossário. Toda resposta cita o trecho. Se o documento não responde, diz "o edital não informa" e indica o que conferir. Tem limite de perguntas por plano (Tema 5). Fecha a dor do Bruno: "se tivesse algo que conseguisse explicar" | P1 |

### 3.3 Campos extraídos (contrato da análise)
Todo campo vem no formato `{valor, confiança, trecho_literal, página}`. Se a IA não achar o trecho no texto,
o campo é marcado como "não verificado".

| Grupo | Campos |
|---|---|
| **Identificação** | Leiloeiro, banco credor, modalidade (1º leilão, 2º leilão, venda direta, licitação aberta, venda online), datas e horários, número do imóvel e da matrícula |
| **Valores** | Avaliação, lance mínimo de cada praça, valor da dívida (no 2º leilão), condições de pagamento (à vista, parcelado, financiamento, FGTS) |
| **Custos e débitos** | Comissão do leiloeiro (%), quem paga IPTU atrasado, quem paga condomínio atrasado, valores informados, outras despesas (registro, ITBI, desocupação) |
| **Situação do imóvel** | Ocupado / desocupado / não informado; quem desocupa e a que custo; se a visitação é permitida; imóvel vendido "no estado" |
| **Riscos jurídicos** | Direito de preferência do devedor até o 2º leilão; ações judiciais citadas; ônus na matrícula (penhoras, hipotecas, indisponibilidade); divergência de área ou descrição; regras de desistência e multa |
| **Matrícula** | Proprietário atual (mascarado), averbação de consolidação, ônus em aberto, área registrada |

### 3.4 Fora do MVP (registrado para não voltar)
- Leilões judiciais no agregador (só via F8).
- Outros leiloeiros além de Mega e Frazão.
- Revisão humana por advogado (D5).
- App nativo (D10).
- Consulta paga de processos (Judit/Escavador) e certidões de matrícula fora da Caixa.
- Funcionalidades para corretores e assessorias (B2B).
- Lance automático ou qualquer intermediação de compra.

## 4. Dados, fontes e aspectos jurídicos — 🟢

### 4.1 Fontes e como coletar
| Fonte | Acesso | Frequência | Observações |
|---|---|---|---|
| Caixa: lista de imóveis | CSV `venda-imoveis.caixa.gov.br/listaweb/Lista_imoveis_{UF}.csv` | Diária | Separador `;`, Latin-1, uma linha de título antes do cabeçalho, decimal com vírgula no preço e ponto no desconto. Descrição em texto livre (tipo, área, quartos e vagas extraídos por regex com fallback para LLM) |
| Caixa: matrícula | PDF `…/editais/matricula/{UF}/{ID}.pdf` | Quando o imóvel aparece ou muda | Baixou sem bloqueio no teste |
| Caixa: edital SFI | PDF `…/editais/EL{NNNN}{SSAA}CPARE.PDF`, descoberto por sondagem sequencial (D36) | Diária | Cada edital lista os IDs dos imóveis; cobriu 98,4% dos SFI de SP no spike |
| Caixa: edital de Licitação Aberta e Venda Direta | Só pela página de detalhe (Radware) | — | **Não coletar.** Usa as regras gerais da modalidade + matrícula; o usuário pode subir o edital (F8) (D36) |
| Caixa: página de detalhe | Protegida por Radware Bot Manager | — | **Não coletar**: não contornamos anti-bot |
| Mega Leilões | HTML das páginas `/vendedores/{banco}` (o sitemap dá 404) | Diária | Lote extrajudicial tem o prefixo `x` na URL e o rótulo "Extrajudicial"; edital em PDF no CDN público (D37). Termos silenciosos sobre coleta |
| Frazão Leilões | `sitemap-lotes.xml` + HTML do lote | Diária | Natureza (alienação fiduciária) pelo título e categoria do leilão; edital no CDN público (D37). Termos proíbem uso do logotipo |
| ITBI de SP | Planilhas mensais da Prefeitura de SP | Mensal | Base do preço do m² (D8) |
| Edital enviado pelo usuário (F8) | Upload de PDF ou link | Sob demanda | O usuário declara que tem direito de usar o arquivo |

### 4.2 Regras de coleta (obrigatórias)
1. Respeitar o `robots.txt` e os termos de uso de cada fonte. Fonte que proibir a coleta sai da lista ou vira tentativa de parceria.
2. **Nunca contornar** captcha, Radware, Cloudflare ou qualquer anti-bot. Sem proxy para driblar bloqueio.
3. Limitar a taxa por domínio (no máximo 1 requisição a cada 2 s; 🔁 a Caixa, que serve arquivos estáticos, permite 1 por segundo — coleta.md), identificar o coletor no User-Agent e coletar fora do horário de pico.
4. Toda ficha mostra a fonte e o link oficial do leilão. O lance acontece sempre no site oficial.
5. Deduplicar pelo hash do PDF e pelo número do imóvel ou da matrícula, porque o mesmo imóvel aparece em várias fontes.

### 4.3 Fotos (decisão D11)
As fotos são **copiadas e guardadas no Cloudflare R2**.

> ⚠️ **Risco aceito.** Copiar fotos é o maior risco de direito autoral e de atrito com os leiloeiros.
>
> Mitigações obrigatórias:
> 1. Crédito visível na foto ("Foto: Mega Leilões") com link para a fonte.
> 2. Processo de remoção: e-mail de contato e remoção em até 48 h quando a fonte pedir.
> 3. Nunca remover marca d'água nem editar a imagem, só redimensionar.
> 4. Apagar as fotos 90 dias depois do fim do leilão, deixando nas páginas públicas antigas só o mapa.
> 5. Se um leiloeiro reclamar, a fonte inteira passa para "só link" sem precisar de deploy (flag por fonte).

### 4.4 LGPD (dados pessoais nos editais e matrículas)
- Editais e matrículas trazem nome e CPF de devedores e às vezes de ocupantes. São dados de acesso público
  (LGPD art. 7º §3º), mas o uso precisa respeitar a finalidade.
- **Regras:**
  1. A interface **nunca mostra** nome nem CPF de devedor ou ocupante: aparecem como "proprietário anterior" ou "ocupante".
  2. As páginas públicas (F11) indexam só o imóvel, nunca pessoas.
  3. Antes de enviar o texto ao LLM, mascarar CPFs e RGs por regex. O nome pode seguir para o LLM, para ele entender
     o documento, mas a saída não guarda o nome.
  4. O PDF original fica num bucket privado do R2 e não é servido publicamente. O usuário recebe o link da fonte oficial.
  5. Documento de legítimo interesse (LIA), política de privacidade e um canal para o titular pedir remoção.
- **Dados dos usuários:** o perfil financeiro (orçamento, FGTS) é dado pessoal sensível no sentido comercial. É
  criptografado em repouso, nunca vendido nem compartilhado, e pode ser apagado pelo próprio usuário.

### 4.5 Responsabilidade e linguagem
- O produto é **informativo**. Nunca diz "compre" nem "recomendamos". Usa "cabe no seu perfil", "riscos encontrados"
  e "lance máximo para a sua margem".
- Toda conclusão da IA mostra o trecho e a página do documento. Campo sem trecho aparece como "não verificado".
- Aviso fixo na ficha: "Análise automática; não substitui advogado. Confira o edital oficial antes de dar lance."
- **CVM:** o produto nunca oferece cotas, frações, "clube de arremate" nem capta dinheiro de terceiros. Isso o tiraria
  do campo da informação e o colocaria no de oferta de investimento.
- **D12 — Revisão jurídica:** termos de uso, política de privacidade e disclaimers partem de modelos prontos,
  adaptados com IA, sem advogado no lançamento.
  ⚠️ **Risco aceito.** Gatilho para contratar revisão por advogado: primeira reclamação formal (Procon, notificação
  ou Reclame Aqui com tom jurídico) ou 200 assinantes, o que vier antes.

### 4.6 Regras de negócio que o motor precisa modelar
| Regra | Base | Como o produto usa |
|---|---|---|
| 1º leilão com mínimo na avaliação; 2º leilão com mínimo na dívida + despesas, e o credor pode aceitar ≥ 50% da avaliação | Lei 9.514/97, art. 27 (Lei 14.711/2023) | Mostra a praça atual e o lance mínimo de cada praça |
| Direito de preferência do devedor até o 2º leilão | Lei 9.514/97, art. 27 §2º-B | Risco "a venda pode ser desfeita se o devedor recomprar" |
| Comissão do leiloeiro de 5% | Decreto 21.981/32 | Padrão de 5%, sobrescrito pelo valor do edital |
| ITBI sobre o valor de arrematação ou de mercado | STJ, Tema 1113 | Alíquota por município (SP: 3%); base = maior entre o lance e o valor de referência, com aviso |
| IPTU atrasado: no leilão judicial a dívida se sub-roga no preço; na Caixa, o edital costuma passar para o comprador | STJ, Tema 1134; edital | Lê o edital. Se o edital for omisso: no extrajudicial, assume que é do comprador e avisa |
| Condomínio atrasado: obrigação propter rem | Jurisprudência do STJ | Lê o edital; se houver valor, soma ao custo; se for omisso, assume risco e avisa |
| Leilão judicial (só na F8): preço vil abaixo de 50%, parcelamento do art. 895 | CPC, arts. 891 e 895 | Extração e alertas específicos quando o edital é judicial |

## 5. Modelo de negócio e preços — 🟢

### 5.1 Iscas gratuitas (decisão D14)
Duas portas de entrada, cada uma com sua landing page. As duas pedem nome e WhatsApp, com opt-in explícito, e
podem pedir e-mail.

| Isca | Para quem | Promessa | Entrega | Limite |
|---|---|---|---|---|
| **A — "Analise este edital"** | Quem já tem um leilão em vista | "Cole o link ou suba o edital: receba a análise no seu WhatsApp em minutos" | Ficha resumida (F8) por WhatsApp + link para a ficha completa no site, que pede cadastro | 1 análise por número de WhatsApp |
| **B — "O que cabe no seu bolso"** | Quem está começando | "Diga quanto você tem: mostramos 3 leilões que cabem no seu bolso" | Onboarding (F1) → 3 imóveis por WhatsApp e e-mail + convite para criar conta | 1 por número |

**Funil:** isca → conta grátis → plano pago.
**Antifraude:** a isca só é entregue depois que o número é validado. O número recebe a mensagem e precisa responder.

### 5.2 Planos (decisão D15)
| | **Grátis** | **Iniciante** — R$ 47,90/mês | **Investidor** — R$ 97/mês |
|---|---|---|---|
| Persona | Curioso, lead | P1 | P2 |
| Perfis financeiros salvos | 1 | 1 | 3 (ex.: flip, aluguel, morar) |
| Regiões | 1 cidade | 1 cidade | Todas as cidades cobertas |
| Feed "cabe no seu bolso" (F5) | 5 imóveis por semana | Completo | Completo |
| Ficha do imóvel (F6) | Resumida (sem lance máximo nem citações completas) | Completa | Completa |
| Análises de edital enviado (F8) | 1 (a da isca) | 10/mês | 50/mês |
| Perguntas no chat (F14) | 3 | 50/mês | 300/mês |
| Alertas (F9) | E-mail semanal | E-mail + WhatsApp, resumo diário | E-mail + WhatsApp, assim que o imóvel aparece |
| Favoritos e comparação (F10) | Até 5 favoritos | Favoritos ilimitados | Favoritos + comparação de até 4 |
| **Anual** | — | Paga 8, leva 12: **R$ 383,20** | Paga 8, leva 12: **R$ 776** |

- **D16 — Sem trial.** O plano grátis faz esse papel. Garantia de 7 dias com reembolso integral (CDC, art. 49), atendida
  sem burocracia.
- **Cobrança (D13):** Pix Automático pela **Woovi** e cartão com checkout transparente pela **AbacatePay**, com a mesma
  integração do Garimpo. Boleto fica fora.
- **Upsell da fase 2 (D5):** relatório revisado por advogado parceiro, entre R$ 299 e R$ 499 por imóvel. A referência é
  o relatório de R$ 499,90 do Leilão Imóvel. Pacote extra de 10 análises por R$ 19,90.

### 5.3 Economia por usuário (estimativa, câmbio de R$ 5,50 por US$)
| Item | Custo variável |
|---|---|
| Análise de um edital do agregador | Feita **uma vez por imóvel** e compartilhada por todos os usuários. Com 3–4 mil imóveis em SP e cerca de 100 novos por dia: ~R$ 5–50 por mês no total |
| Análise de edital enviado (F8) | ~R$ 0,05–0,80 cada (Haiku 5.5 ou Sonnet 5.5) |
| Pergunta no chat (F14) | ~R$ 0,01–0,05 com prompt caching do documento |
| WhatsApp (Whatsmiau) | Custo fixo de R$ 30–90/mês por instância, não por mensagem |
| Taxas de pagamento | Pix ~1%; cartão ~4–5% |

Pior caso do Investidor (50 análises com Sonnet + 300 perguntas): cerca de **R$ 55/mês de custo** para R$ 97 de receita.
Uso típico fica abaixo de R$ 5. As cotas existem para proteger esse pior caso.

### 5.4 Aquisição (go-to-market)
1. **Rede e rosto do Bruno (D6):** corretores, investidores e conteúdo no Instagram e no YouTube mostrando análises reais.
2. **Iscas A e B** como destino de todo conteúdo e anúncio.
3. **SEO:** páginas públicas por imóvel (F11) e por cidade e bairro ("leilão Caixa apartamento Mooca"), mais um glossário
   público (F7) com cada termo em uma página.
4. **Parcerias** com assessorias e advogados de leilão, que vão para fase 2 junto com o upsell humano.

## 6. Arquitetura e stack técnica — 🟢

### 6.1 Decisões
- **D18 — Mesma stack do Garimpo:** Cloudflare Workers, Next.js 16 publicado com OpenNext, D1 (SQLite) com Drizzle,
  Cloudflare Queues, R2, Better Auth (login com Google + link mágico por e-mail), WhatsMiau, Woovi, AbacatePay,
  Sentry, pnpm, Vitest, Playwright e GitHub Actions.
- **D19 — IA da Anthropic:**
  - **Claude Haiku 5.5** extrai os campos do agregador pela Batch API e responde o chat (F14) com prompt caching do documento.
  - **Claude Sonnet 5.5** cuida do bloco de riscos jurídicos, das análises enviadas pelo usuário (F8) e de toda extração
    cuja validação de citação falhar.
  - PDFs escaneados vão como PDF nativo para a API.
- **D20 — Repositório novo:** mesma estrutura do Garimpo (`src/` web, `motor/`, `shared/`). Copiamos de propósito, sem
  fork, os módulos `pagamento`, `assinatura`, `cotas`, `whatsapp`, `email`, `sentry`, `custo`, `contratos`, o `simulador`
  (WhatsMiau e Woovi falsos para os testes locais) e os workflows `ci.yml`, `deploy.yml` e `reverter.yml`. 🔁 *Sem `entrega.yml` nem ambiente dev publicado (D29).*

### 6.2 Visão geral
```
                     ┌──────────── Cloudflare ─────────────────────────────────────────────┐
 Usuário (PWA) ───►  │ leiloes-web (Next.js/OpenNext)                                       │
                     │   páginas públicas SEO · app logado · landings das iscas            │
                     │   API: perfil, feed, ficha, chat, upload, checkout, webhooks         │
                     │        │                         ▲                                   │
                     │        ▼                         │                                   │
                     │   Filas (Queues)* ──► leiloes-motor (Worker)                          │
                     │        ▲                    cron 1 min + consumidor da fila          │
                     │        │                    coletores · análise · match · alertas    │
                     │   D1 "leiloes" (Drizzle)    cobrança · saúde · manutenção            │
                     │   R2: pdfs/ (privado), fotos/ (público via CDN)                      │
                     └───────────────┬──────────────────────┬───────────────────────────────┘
                                     │                      │
          Caixa CSV/PDF, Mega, Frazão │   Anthropic API      │  WhatsMiau · Woovi · AbacatePay
          ITBI SP (mensal, GH Action)│   (Batch + Messages) │  MillionSend (e-mail) · OpenCage
```
🔁 *\* Uma fila por etapa (coleta, documentos, análise, enriquecimento, geocodificação, compatibilidade, notificação),
definidas em [docs/specs/contratos.md §5](docs/specs/contratos.md).*

### 6.3 Pipelines do motor
**P1 — Coleta (cron diário, 05:00):**
1. Um coletor por fonte (`caixa`, `mega`, `frazao`), cada um implementando a interface `Coletor`
   (`listar() → ImovelBruto[]`, `detalhar(id)`).
2. Caixa: `fetch` do CSV de cada UF coberta, decodificado com `TextDecoder('windows-1252')`. Ignora a linha de título
   e normaliza os números.
3. Mega e Frazão: leem o sitemap e as páginas com `HTMLRewriter`, com no máximo 1 requisição a cada 2 s por domínio.
   Leilões judiciais são descartados. Cloudflare Browser Rendering só entra se alguma página exigir JavaScript.
4. Normaliza para `Imovel`, deduplica (pela chave da fonte e depois por matrícula + cartório + endereço normalizado) e
   registra o que mudou (preço, praça, status) em `imovel_evento`.
5. Para imóvel novo ou documento alterado, publica na fila `baixar_documentos` → R2 `pdfs/{sha256}.pdf` (privado),
   deduplicado pelo hash, e `baixar_fotos` → R2 `fotos/` (D11).
6. Imóveis que sumiram da fonte viram `encerrado`.

**P2 — Análise (fila `analisar_documento`):** 🔁 *revisado pela D39 (seção 11.1), que prevalece sobre os passos abaixo.*
1. Extrai o texto com `unpdf` (pdf.js, roda em Workers). Se houver menos de 200 caracteres por página, trata como
   escaneado e usa o PDF nativo.
2. Mascara CPF e RG por regex antes de mandar ao LLM (seção 4.4).
3. Agrupa os documentos e envia lotes para a Batch API (Haiku) a cada 30 minutos, com o JSON Schema da seção 3.3 e
   `{valor, trecho_literal, pagina}` em cada campo.
4. Validação: o `trecho_literal` precisa aparecer no texto extraído (fuzzy match ≥ 0,9). Se falhar ou se a confiança
   for baixa, reenvia o campo ao Sonnet. Se falhar de novo, o campo fica "não verificado" e vai para a fila de revisão
   no painel interno (F13).
5. O bloco de riscos jurídicos sempre passa pelo Sonnet.
6. Salva em `analise` com versão de prompt e de modelo, para reprocessar quando o prompt mudar.

**P3 — Custo total e compatibilidade (código determinístico em `shared/regras`, testado com Vitest):** 🔁 *fórmulas completas, incluindo revenda (D25) e aluguel (D32), em [docs/specs/regras.md](docs/specs/regras.md), que prevalece.*
- `custoTotal(imovel, analise, premissas)` = lance + comissão + ITBI + registro e escritura + dívidas que ficam com o
  comprador + desocupação estimada + reforma estimada + custo de carregar o imóvel (condomínio + IPTU × meses até vender).
  Cada parcela mostra a origem: edital, regra ou premissa padrão.
- `compatibilidade(perfil, imovel)` → `cabe | apertado | nao_cabe` + motivos + nota de 0 a 100 (dinheiro, objetivo,
  ocupação, reforma, região).
- `lanceMaximo(imovel, margemAlvo)` → maior lance que mantém a margem pedida.
- Premissas padrão (custo de desocupação, reforma por m², meses para vender) ficam numa tabela editável, validada pelo Bruno.

**P4 — Match e alertas (após cada coleta + cron diário às 08:00):**
- Para cada perfil, calcula a compatibilidade dos imóveis novos ou alterados.
- Investidor: alerta assim que o imóvel aparece. Iniciante: resumo diário. Grátis: resumo semanal por e-mail.
- Envio pela interface `Notifier` (`email` = MillionSend, `whatsapp` = WhatsMiau), com as regras de proteção do número
  copiadas do Garimpo (D9).

**P5 — Valor de mercado (GitHub Action mensal, como o `receita.yml` do Garimpo):** 🔁 *agregação por distrito via lotes do GeoSampa (D41).*
baixa as planilhas de ITBI de SP, agrega o preço do m² por distrito e tipo (mediana, 12 meses) e carrega na tabela
`preco_m2`.

**P6 — Geocodificação:** 🔁 *revisado pela D40:* geocodebr/CNEFE em lote + OpenCage como fallback. Cada endereço é
geocodificado uma vez e guardado em `imovel.lat`, `imovel.lng` e `imovel.geo_precisao`.

### 6.4 Modelo de dados (D1, principais tabelas)
🔁 *O schema definitivo está em [docs/specs/contratos.md](docs/specs/contratos.md), que prevalece sobre esta tabela.*

| Tabela | Campos-chave |
|---|---|
| `fonte` | id, nome, tipo (banco/leiloeiro), ativa, robots_ok, tos_revisado_em (🔁 "só link" virou a flag `fotos_so_link_{fonte}`, D44) |
| `imovel` | id, fonte_id, chave_fonte, uf, cidade, bairro, endereco, lat, lng, tipo, area_util, area_total, quartos, vagas, matricula, cartorio, modalidade, praca_atual, data_leilao, lance_minimo, avaliacao, desconto, aceita_financiamento, aceita_fgts, link_oficial, status, visto_em |
| `imovel_evento` | imovel_id, tipo (novo/preço/praça/encerrado), antes, depois, em |
| `documento` | id, imovel_id (nulo no upload), tipo (edital/matrícula/outro), sha256, r2_key, paginas, escaneado, origem (coleta/upload) |
| `analise` | id, documento_ids, campos (JSON), riscos (JSON), versao_prompt, modelo, custo_usd, status, criado_em |
| `campo_revisao` | analise_id, campo, motivo, valor_corrigido, revisado_por |
| `preco_m2` | municipio, distrito, tipo, mediana_m2, n_transacoes, periodo |
| `premissa` | chave, valor, descricao (desocupação, reforma/m², meses para vender…) |
| `usuario`, `sessao`, `conta` | Better Auth |
| `perfil_financeiro` | usuario_id, nome, dinheiro_disponivel, usa_financiamento, valor_financiavel, usa_fgts, valor_fgts, objetivo, cidades (JSON), tipos (JSON), aceita_ocupado, aceita_reforma, margem_alvo — **campos de valor criptografados** |
| `compatibilidade` | perfil_id, imovel_id, resultado, nota, motivos (JSON), custo_total, lucro_estimado, calculado_em |
| `favorito` | usuario_id, imovel_id |
| `chat_mensagem` | usuario_id, imovel_id ou documento_id, papel, texto, citacoes (JSON), tokens |
| `assinatura`, `pagamento`, `cota_uso` | copiados do Garimpo (plano, status, provedor, período, contadores do mês) |
| `lead` | origem (isca A/B), nome, whatsapp, email, optin_em, validado_em, convertido_usuario_id |
| `notificacao` | usuario_id ou lead_id, canal, tipo, payload, status, enviado_em |

Busca: filtros indexados (cidade, tipo, faixa de preço, praça) + FTS5 do SQLite em endereço e descrição. Raio e mapa:
caixa de coordenadas no SQL e distância calculada em código.

### 6.5 Frontend
- Next.js 16 (App Router) + Tailwind 4 + shadcn (Base UI), como no Garimpo. Sistema visual próprio em `DESIGN.md`,
  definido depois com o processo de design.
- **PWA:** manifest, ícones, service worker só para o shell e "instalar na tela inicial".
- **Mapa:** MapLibre GL com tiles OpenFreeMap.
- **Páginas públicas (F11):** `/leilao/{uf}/{cidade}/{bairro}/{slug-id}` geradas sob demanda e cacheadas, com sitemap
  dinâmico, schema.org (`RealEstateListing`) e sem dados pessoais. Também `/glossario/{termo}` e `/leiloes/{cidade}`.
- **Áreas:** landings das iscas, onboarding, feed, ficha com abas (resumo, custos, riscos, documentos, chat),
  favoritos, comparação, conta e plano, e painel interno (`/interno`, protegido por papel).

### 6.6 Ambientes, qualidade e operação
- **Ambientes** como no Garimpo:
  - 🔁 *(D29)* Só **produção** publicada, em `leiloes.marct.co`. Desenvolvimento e testes rodam localmente, com os
    simuladores de WhatsMiau e Woovi.
  - `prod` promovido por `deploy.yml`, com reversão por `reverter.yml`.
  - Migrations em expand/contract.
- **Testes:**
  - Vitest para as regras de custo e compatibilidade, com tabela de casos validada pelo Bruno.
  - Testes dos coletores com fixtures salvas. 🔁 *(D38)* As versionadas são sintéticas ou anonimizadas; as reais ficam
    em `.dados-locais/` e rodam só localmente (`pnpm test:local`).
  - Playwright para a fumaça dos fluxos de isca, onboarding e checkout.
- **Avaliação da IA (evals):**
  - Gold set de **50 editais da Caixa + 20 de Mega/Frazão + 10 judiciais** anotados à mão.
  - Rodado no CI quando prompt ou modelo mudam.
  - Meta: ≥ 95% de acerto nos campos de valor, ≥ 90% nos campos de risco, ≥ 98% de citações encontradas no texto.
    🔁 *Metas completas, incluindo as do Jev (D39) e do chat, em [docs/specs/analise.md §9](docs/specs/analise.md).*
- **Observabilidade:**
  - Sentry.
  - Endpoint `/saude` nos dois Workers.
  - Painel interno com coletores (última execução, itens, erros), fila de análise, custo de IA por dia e por usuário,
    taxa de "não verificado".
  - Alerta para a equipe por Telegram, como no Garimpo.
- **Custo de infraestrutura no MVP:**
  - Workers Paid (US$ 5) + D1/R2/Queues dentro das franquias ou poucos dólares.
  - Anthropic: ~US$ 20–80.
  - WhatsMiau: R$ 30–90.
  - MillionSend: plano já usado no Garimpo (D28).
  - OpenCage, geocodebr, DataJud, OpenFreeMap: grátis.
  - Jev via OpenRouter (D39): centavos por mês no volume do MVP.
  - **Total: menos de R$ 600/mês até as primeiras centenas de assinantes.**

### 6.7 Riscos técnicos conhecidos
| Risco | Mitigação |
|---|---|
| A Caixa ou os leiloeiros bloquearem IPs da Cloudflare | Interface `Coletor` permite mover um coletor para outro executor (ex.: GitHub Action) sem mexer no resto; **sem** contornar anti-bot |
| A Caixa proteger `/editais/` com o Radware ou mudar o padrão `EL…CPARE` | Coletor trata 302 → perfdrive como "bloqueado" e para; alerta para a equipe; fallback: matrícula + regras gerais da modalidade + F8 |
| Limites do D1 (10 GB por banco) | Texto dos PDFs no R2, não no D1; só campos estruturados no banco |
| PDFs grandes acima de 100k tokens no Haiku | Enviar só o texto ou dividir por seções |
| Jev sem bom suporte a português ou instável (fornecedor novo) | Só verifica categóricos; flag `jev_verificador`; meta própria nas evals; sem ele o pipeline segue Haiku → Sonnet (D39) |
| OpenFreeMap público limitar ou cair | URL do estilo configurável; plano B: PMTiles do Brasil no R2 (D42) |
| Mudanças de layout dos leiloeiros | Testes com fixtures + alerta quando a coleta de uma fonte cair mais de 30% em relação ao dia anterior |

## 7. Roadmap, métricas de sucesso e riscos — 🟢

### 7.1 Decisões
- **D21 — Beta fechado** com a rede do Bruno: 20 a 30 investidores e corretores recebem o plano Investidor grátis em
  troca de feedback e depoimentos. Depois o produto abre ao público com as iscas e um **preço de fundador** (anual com
  desconto extra, ou preço travado para os primeiros 100).
- ~~**D22 — Beta no ar hoje (11/12/2026).**~~ 🔁 *Substituída pela D24 (qualidade antes do prazo).* Como o beta é fechado e gratuito, ele **não depende de pagamento nem de
  WhatsApp**. O escopo de hoje é o Marco 0 abaixo, e o restante do MVP entra em marcos curtos sobre a mesma base.
  Nenhuma decisão anterior muda; só a ordem de entrega.
- **D23 — Nome do produto:** decidido depois, com pesquisa de marca, domínio e INPI, antes da abertura pública.
  "brunoimoveis" é só o nome do repositório.

### 7.2 Marcos
**MVP = M0 (beta fechado) + M1 (abertura pública).** Os marcos não têm data: cada um termina quando cumpre seus critérios de pronto (D24).

| Marco | Quando | Escopo | Critério de pronto |
|---|---|---|---|
| **M0 — Beta fechado** | Quando todos os critérios de pronto forem cumpridos (D24) | Fundação do repo (D20); coleta Caixa SP (CSV + matrícula + editais SFI, D36); análise de **todos** os imóveis em lote (D26) com validação de citações; regras de custo, lucro líquido (D25), aluguel (D32) e compatibilidade; valor de mercado ITBI-SP por distrito (D41) + arrematações históricas e processos do DataJud (D43) + FipeZAP; verificador Jev (D39, se passar nas evals); geocodificação (D40) e mapa (D42); onboarding (F1); feed (F5); ficha (F6); glossário (F7); upload de edital (F8); chat (F14); alertas por e-mail (F9); favoritos e comparação (F10); painel interno com papéis (F13, D35); login Google + link mágico (D28); landing com lista de espera e convites (D30); termos de uso e política de privacidade publicados (D12; o beta já tem usuários reais); deploy em produção em `leiloes.marct.co` (D29) | Evals ≥ metas da seção 6.6; premissas validadas pelo Bruno (D27); mockups aprovados (D31); todos os testes e o roteiro de verificação do [plano](docs/plano-mvp.md) passando; o Bruno usa o fluxo completo com imóveis reais |
| **M1 — Abertura pública** | Depois de 2–3 semanas de beta com 20 usuários ativos | Coletores Mega + Frazão (D37); fotos no R2 (D11); WhatsApp via WhatsMiau com as mitigações (D9); iscas A e B (D14); planos e pagamento Woovi + AbacatePay (D13, D15); páginas SEO (F11); alagamento e score de localização (D43); nome e domínio (D23) | Primeiro pagamento real; isca convertendo; nenhum incidente aberto do beta |
| **M2 — Brasil** | Depois do M1 estável | Caixa em todas as UFs; valor de mercado fora de SP com a avaliação + aviso (D8); mais leiloeiros por parceria | 3+ estados com volume |
| **Fase 2** | Depois do M2 | Revisão por advogado como upsell (D5); pacotes de análise; leilões judiciais no agregador; B2B para corretores e assessorias; app nativo se houver tração (D10); WhatsApp oficial se bater o gatilho (D9) | — |

### 7.3 Métricas
| Métrica | Definição | Meta inicial |
|---|---|---|
| **Ativação** | Usuário que cria o perfil e abre pelo menos 3 fichas em 24 h | ≥ 50% dos cadastros |
| **Momento "aha"** | Usuário que vê pelo menos 1 imóvel "cabe" no primeiro dia | ≥ 70% dos perfis |
| **Conversão da isca** | Lead da isca → conta criada | ≥ 30% |
| **Conversão para pago** | Conta grátis → paga em até 30 dias | ≥ 5% |
| **Retenção** | Assinantes ativos no mês 3 | ≥ 60% |
| **North star** | Fichas abertas por assinante por semana | ≥ 5 |
| **Qualidade da IA** | Campos "não verificado" por análise | ≤ 5% |
| **Correções** | Correções manuais no painel / campos extraídos | ≤ 2% |
| **Custo de IA por assinante** | US$ por mês | ≤ 10% da receita do plano |
| **Resultado real** | Usuários que relatam arremate feito com ajuda do produto | Coletar desde o beta (depoimentos) |

### 7.4 Riscos do negócio
| Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|
| Concorrência (Leilo.ai, PML) copia o "perfil primeiro" | Média | Médio | Velocidade, marca do Bruno, comunidade e conteúdo; qualidade das regras de custo validadas por quem é do mercado |
| Erro de análise causa prejuízo a um usuário | Média | Alto | Citações obrigatórias, "não verificado", disclaimers, evals; advogado ao bater o gatilho da D12 |
| Bloqueio ou reclamação de fonte (fotos, coleta) | Média | Médio | Regras da seção 4.2, flag "só link" por fonte, parcerias |
| Número do WhatsApp banido | Média | Médio | Mitigações da D9; e-mail sempre como canal de reserva |
| Volume da Caixa cai (menos retomadas) | Baixa–média | Médio | Expandir para leiloeiros e bancos (M1–M2) e judiciais (fase 2) |
| Iniciante não converte (só curioso) | Média | Médio | Plano grátis limitado, isca com valor real, conteúdo educativo do Bruno |
| Dependência de um sócio de domínio | Baixa | Médio | Premissas e regras documentadas no repositório, acordo societário (questão em aberto) |

## 8. Registro de decisões (log)

| # | Data | Tema | Decisão | Impacta |
|---|------|------|---------|---------|
| D1 | 11/12/2026 | 1 | Público: iniciante (P1) e recorrente (P2), com planos diferentes | 3, 5 |
| D2 | 11/12/2026 | 1 | Agregador só de leilões extrajudiciais (Caixa e bancos); análise de edital enviado pelo usuário vale para qualquer leilão | 3, 4, 5 |
| D3 | 11/12/2026 | 1 | Lançamento em SP; Brasil inteiro logo depois | 4, 7 |
| D4 | 11/12/2026 | 2 | Diferencial central: perfil primeiro ("o que cabe no seu bolso"); análise de edital é meio, não fim | 3, 5 |
| D5 | 11/12/2026 | 2 | MVP só com IA; revisão por advogado parceiro vira upsell numa fase seguinte | 3, 5, 7 |
| D6 | 11/12/2026 | 2 | Bruno é sócio de domínio (validação, rede, marketing) | 5, 7 |
| D7 | 11/12/2026 | 3 | Fontes do MVP: Caixa + Mega Leilões + Frazão, só leilões extrajudiciais | 4, 6 |
| D8 | 11/12/2026 | 3 | Valor de mercado: ITBI de SP + ajuste do usuário; fora de SP, avaliação do edital com aviso | 4, 6 |
| D9 | 11/12/2026 | 3 | Alertas: e-mail para todos; WhatsApp nos pagos via Whatsmiau (não oficial), com as mitigações de 3.1 | 5, 6, 7 |
| D10 | 11/12/2026 | 3 | Plataforma: web responsiva / PWA | 6 |
| D11 | 11/12/2026 | 4 | Fotos copiadas e guardadas no R2, com crédito, remoção em 48 h e flag "só link" por fonte | 6, 7 |
| D12 | 11/12/2026 | 4 | Termos, privacidade e disclaimers a partir de modelos + IA; advogado ao chegar a 200 assinantes ou na primeira reclamação formal | 7 |
| D13 | 11/12/2026 | 4 | Pagamentos: Woovi (Pix Automático) + AbacatePay (cartão com checkout transparente), como no Garimpo | 5, 6 |
| D14 | 11/12/2026 | 5 | Duas iscas grátis: A "analise este edital" e B "o que cabe no seu bolso", entregues por WhatsApp | 3, 6 |
| D15 | 11/12/2026 | 5 | Planos Grátis / Iniciante R$ 47,90 / Investidor R$ 97; anual paga 8 leva 12 | 6 |
| D16 | 11/12/2026 | 5 | Sem trial; garantia de 7 dias | — |
| D17 | 11/12/2026 | 5 (revisa 3) | F14 "Pergunte sobre este imóvel" entra no MVP | 3, 6 |
| — | 11/12/2026 | 5 (revisa 3) | D9 ajustada: leads grátis recebem no WhatsApp só a entrega única da isca | 3 |
| D18 | 11/12/2026 | 6 | Mesma stack do Garimpo (Cloudflare Workers, OpenNext, D1/Drizzle, Queues, R2, Better Auth…) | 7 |
| D19 | 11/12/2026 | 6 | IA: Haiku 5.5 (batch e chat) + Sonnet 5.5 (riscos, F8, fallback) | 5, 7 |
| D20 | 11/12/2026 | 6 | Repositório novo copiando módulos do Garimpo, sem fork | 7 |
| D21 | 11/12/2026 | 7 | Beta fechado com a rede do Bruno; abertura pública com preço de fundador | 5 |
| D22 | 11/12/2026 | 7 | ~~Beta (M0) no ar hoje~~ → substituída pela D24 | — |
| D23 | 11/12/2026 | 7 | Nome do produto decidido depois, antes da abertura pública | — |
| D24 | 11/12/2026 | R2 | Qualidade antes do prazo: nenhum critério de pronto é cortado para caber em data (substitui D22) | 7 |
| D25 | 11/12/2026 | R2 | Lucro líquido de revenda desconta corretagem de venda (6%) e IR sobre ganho de capital (15%), editáveis | 6 |
| D26 | 11/12/2026 | R2 | Todos os imóveis coletados são analisados em lote, não sob demanda | 5, 6 |
| D27 | 11/12/2026 | R2 | Premissas propostas em docs/premissas.md; o Bruno valida antes do beta | 6, 7 |
| D28 | 11/12/2026 | R2 | Login Google + link mágico por e-mail; MillionSend é o provedor de todo e-mail (substitui Resend) | 6 |
| D29 | 11/12/2026 | R2 | Endereço leiloes.marct.co; só produção publicada; desenvolvimento local com simuladores | 6 |
| D30 | 11/12/2026 | R2 | Beta em produção com tabela de convites; landing pública com lista de espera (e-mail + aceite LGPD versionado), como no zapet | 3, 6 |
| D31 | 11/12/2026 | R2 | DESIGN.md novo + mockups aprovados pelo fundador antes do código de interface | 6, 7 |
| D32 | 11/12/2026 | R2 | Aluguel: FipeZAP Locação por cidade + ajuste do usuário | 3, 6 |
| D33 | 11/12/2026 | R2 | Git só local por enquanto; repositório remoto obrigatório antes do primeiro deploy | 6 |
| D34 | 11/12/2026 | R2 | Implementação em sessões paralelas do Claude Code, com dono por caminho (AGENTS.md) | 7 |
| D35 | 11/12/2026 | R2 | Papéis: fundador (tudo), especialista (Bruno: premissas, revisão de campos, glossário, convites), usuário | 3, 6 |
| D36 | 11/12/2026 | R2 | Editais da Caixa: SFI pelo indexador `EL{NNNN}{SSAA}CPARE.PDF`; Licitação Aberta e Venda Direta sem edital coletado | 3, 4, 6 |
| D37 | 11/12/2026 | R2 | Mega pelas páginas /vendedores/{banco}; Frazão pelo sitemap-lotes; editais pelo CDN; nunca usar logotipos | 4, 6 |
| D38 | 11/12/2026 | R2 | Arquivos reais (editais, matrículas, ITBI) ficam em `.dados-locais/`, fora do git, por conterem dados pessoais | 6 |
| D39 | 11/12/2026 | OSS | Extração com Citations API do Claude + JSON montado e validado em código; Jev (TypeSafe) verifica os campos categóricos desde o M0 | 6 |
| D40 | 11/12/2026 | OSS | Geocodificação com geocodebr/CNEFE em lote + OpenCage como fallback (substitui "só OpenCage") | 6 |
| D41 | 11/12/2026 | OSS | Valor de mercado SP adaptando a lógica MIT do rafaelgfig/observatorio (lotes do GeoSampa, atípicos, mediana por distrito) | 6 |
| D42 | 11/12/2026 | OSS | Tiles do mapa pelo OpenFreeMap público; PMTiles no R2 é o plano B | 6 |
| D43 | 11/12/2026 | OSS | Enriquecimento no MVP: processos citados (DataJud), arrematações históricas (ITBI), alagamento (GeoSampa), score de localização (IPEA) | 3, 6 |
| D44 | 11/12/2026 | OSS | Analytics com o rastreio próprio do Garimpo; feature flags numa tabela do D1 | 6 |
| D45 | 11/12/2026 | OSS | Pacote de bibliotecas base aprovado; AGPL/GPL proibidos em produção | 6 |
| D46 | 11/12/2026 | Exec | Implementação em **fatias verticais** testáveis (0–6), um PR por fatia, frentes em paralelo dentro da fatia; substitui as ondas horizontais da D34 | 7, plano |
| D47 | 11/12/2026 | Exec | Repositório privado `petzada/brunoimoveis` para PRs e CI (revoga a D33); orquestrador com subagentes Opus (esforço médio) e merge das fatias delegado a ele; deploy só na fatia 6; mockups feitos com o fundador antes da fatia 0; R + geocodebr instalados localmente | 7, plano |

## 9. Questões em aberto
- ~~Papel do Bruno~~ → resolvido em D6.
- Acordo societário com o Bruno (fora do escopo do PRD, mas precisa existir antes do lançamento).
- ~~Formato da isca gratuita~~ → resolvido em D14.
- ~~Spike S1~~ → resolvido (D36, [docs/spikes.md](docs/spikes.md)).
- ~~Spike S2~~ → resolvido (D37, [docs/spikes.md](docs/spikes.md)).
- ~~Repositório remoto~~ → resolvido em D47 (`petzada/brunoimoveis`, privado).
- Significado do sufixo `0226` dos editais SFI (hipótese: série + ano); conferir na virada para 2027.
- Premissas da [docs/premissas.md](docs/premissas.md) aguardando validação do Bruno (D27).
- Verificações técnicas que **não mudam decisões** (cada uma tem plano B já definido), resolvidas pela frente indicada:
  - Jev com português e meta das evals (frente B; sem ele, flag desligada — D39).
  - Serwist com Next 16 + OpenNext (T0; sem ele, manifest + service worker escritos à mão).
  - Termos de uso dos dados do IPEA para exibição do score (frente D, antes do M1).
  - Nome da camada de alagamento no WFS do GeoSampa (frente D, M1).
  - Comissão e regras de débitos da Venda Direta Online da Caixa (Bruno, em premissas.md).
  - Slugs dos vendedores na Mega (frente A, M1).

---

## 10. Rodada 2: decisões para implementação (11/12/2026) — 🟢

Revisão de todas as decisões da rodada 1 com foco no que falta para implementar em paralelo. Os ajustes às seções
anteriores estão marcados com 🔁 no próprio texto.

### 10.1 Produto e cálculo
- **D24 — Qualidade antes do prazo.** Os marcos não têm data. Nada é cortado para caber em prazo; cada marco termina
  quando cumpre seus critérios de pronto. A velocidade vem do trabalho em paralelo (D34), não de escopo menor.
- **D25 — Lucro líquido honesto.** Lucro de revenda = preço de venda − corretagem de venda − IR sobre ganho de capital −
  custo total. Mostra também o lucro bruto. Padrões: corretagem 6%, IR 15% (pessoa física), os dois editáveis (um
  corretor como o Bruno pode zerar a corretagem).
- **D26 — Análise de todos os imóveis.** Todo imóvel coletado é analisado em lote assim que aparece. O feed e os alertas
  já usam dívidas, ocupação e riscos extraídos. Carga inicial de SP estimada em US$ 20–40.
- **D27 — Premissas.** Valores padrão propostos com fonte em [docs/premissas.md](docs/premissas.md). O Bruno valida
  antes do beta. Todas são editáveis pelo usuário na ficha e pelo especialista no painel.
- **D32 — Aluguel.** Aluguel sugerido = área × R$/m² da cidade no FipeZAP Locação (xlsx mensal, cerca de 56 cidades),
  com o aviso "média da cidade; ajuste para o bairro". Calcula yield líquido e payback.

### 10.2 Acesso, ambientes e operação
- **D28 — Login e e-mail.** Better Auth com Google + link mágico por e-mail, sem senha. **MillionSend** envia todos os
  e-mails (login, alertas, lista de espera), com o cliente já pronto no Garimpo (`shared/email/millionsend.ts`).
- **D29 — Endereço e ambientes.** Produção em `leiloes.marct.co`. Não há ambiente dev publicado: desenvolvimento e
  testes rodam localmente (D1 local do Wrangler, simuladores de WhatsMiau e Woovi). Migração para o domínio definitivo
  com redirect 301 quando o nome sair (D23).
- **D30 — Beta e lista de espera.**
  - Produção real, com cadastro liberado só para quem está na tabela `convite` (e-mail ou WhatsApp).
  - A landing pública mostra a proposta e um campo de e-mail para a **lista de espera**, no modelo do zapet: guarda só o
    e-mail (minúsculo, sem duplicar) + versão e data do aceite LGPD. Quem já está na lista vê "Você já está na lista
    desde …".
  - O painel transforma inscritos da lista em convites.
  - Na abertura pública (M1), só a trava de convite é desligada.
- **D33 — Repositório.** Git local por enquanto. O repositório remoto no GitHub é **pré-requisito do primeiro deploy**,
  porque deploy só acontece pelo GitHub Actions (regra herdada do Garimpo).
- **D35 — Papéis.**
  - `fundador`: tudo.
  - `especialista` (Bruno): editar premissas, revisar campos "não verificado", editar o glossário, gerenciar convites e
    a lista de espera. Não vê pagamentos nem o perfil financeiro dos usuários.
  - `usuario`: o produto.

### 10.3 Dados e fontes (resultado dos spikes, detalhes em [docs/spikes.md](docs/spikes.md))
- **D36 — Editais da Caixa:**
  - **Leilão SFI:** edital em `venda-imoveis.caixa.gov.br/editais/EL{NNNN}{SSAA}CPARE.PDF`, sem anti-bot. Um indexador
    sonda os números em sequência e cada edital lista os IDs dos imóveis. No spike, os editais 0040–0067/0226 cobriram
    98,4% dos SFI de SP. O edital também traz o leiloeiro e as datas do 1º e 2º leilão.
  - **Licitação Aberta e Venda Direta (Online):** o edital só aparece na página de detalhe protegida, então **não é
    coletado**. A ficha usa a matrícula + o texto de "regras gerais da modalidade" (curado e revisado pelo Bruno) e
    convida o usuário a subir o edital (F8).
  - **IDs:** normalizados para 13 dígitos com zeros à esquerda (96 IDs do CSV vêm com 8).
- **D37 — Leiloeiros:**
  - Mega pelas páginas `/vendedores/{banco}`, porque o sitemap dá 404. Lote extrajudicial = prefixo `x` + rótulo
    "Extrajudicial"; comitente na página.
  - Frazão pelo `sitemap-lotes.xml`.
  - Editais dos dois no CDN público.
  - Os termos de uso não falam de coleta; a Frazão proíbe o uso do logotipo, então **nunca exibimos logotipos de leiloeiros**.
- **D38 — Arquivos reais fora do git.** Editais e matrículas contêm nomes e CPFs. Os arquivos dos spikes ficam em
  `.dados-locais/` (no `.gitignore`) e servem para fixtures e evals locais. Fixture versionada só pode ser sintética
  ou anonimizada.

### 10.4 Execução
- **D31 — Design.** `DESIGN.md` novo e mockups das telas do M0 aprovados pelo fundador antes de começar o código de
  interface. Componentes shadcn (Base UI), como no Garimpo.
- **D34 — Trabalho em paralelo.**
  - Cada frente roda numa sessão própria do Claude Code.
  - Cada sessão só altera os caminhos de que é dona ([AGENTS.md](AGENTS.md)); frentes paralelas não dividem arquivo.
  - O que é compartilhado (contratos, schema do banco, configs) só muda numa tarefa serial.
  - O plano, as frentes e a ordem estão em [docs/plano-mvp.md](docs/plano-mvp.md).

### 10.5 Mapa da documentação
| Documento | Para quê |
|---|---|
| [PRD.md](PRD.md) | Fonte das decisões. Precedência em conflito: specs > PRD seções 10–11 > PRD seções 1–9 (entre decisões, vale a mais recente da seção 8) |
| [AGENTS.md](AGENTS.md) | Regras para toda sessão, dono por caminho, estrutura, comandos |
| [docs/plano-mvp.md](docs/plano-mvp.md) | Frentes, tarefas, dependências, critérios de pronto e roteiro de verificação |
| [docs/specs/contratos.md](docs/specs/contratos.md) | Tipos, interfaces, schema do banco, filas e eventos compartilhados |
| [docs/specs/coleta.md](docs/specs/coleta.md) | Coletores (Caixa, Mega, Frazão) e geocodificação |
| [docs/specs/analise.md](docs/specs/analise.md) | Pipeline de IA, extração, citações, chat e evals |
| [docs/specs/regras.md](docs/specs/regras.md) | Fórmulas de custo, lucro, aluguel, compatibilidade e lance máximo |
| [docs/specs/mercado.md](docs/specs/mercado.md) | Preço do m² (ITBI-SP), arrematações, aluguel (FipeZAP) e enriquecimento (DataJud, alagamento, localização) |
| [docs/specs/interface.md](docs/specs/interface.md) | Telas, rotas e estados (depois dos mockups) |
| [docs/specs/notificacoes.md](docs/specs/notificacoes.md) | Match, alertas e e-mails |
| [docs/specs/operacao.md](docs/specs/operacao.md) | Segredos, deploy, observabilidade, LGPD na prática |
| [docs/premissas.md](docs/premissas.md) | Valores padrão do cálculo, com fonte (Bruno valida) |
| [docs/spikes.md](docs/spikes.md) | Resultados dos spikes S1 e S2 e dos dados de ITBI e aluguel |
| [docs/pesquisa.md](docs/pesquisa.md) | Pesquisa de mercado, jurídico e stack (rodada 1) |
| [docs/orquestracao.md](docs/orquestracao.md) · [prompt](docs/prompt-orquestrador.md) · [estado](docs/estado-orquestracao.md) | Protocolo do orquestrador, prompt inicial e estado da execução (D47) |
| [docs/open-source.md](docs/open-source.md) | Catálogo de soluções open source e regras de licença (decisões na seção 11) |
| `docs/pedidos-seriais.md` | Pedidos de mudança em arquivos compartilhados feitos pelas frentes |

---

## 11. Open source e arquitetura de IA (11/12/2026) — 🟢

Catálogo completo, licenças e fontes em [docs/open-source.md](docs/open-source.md).

### 11.1 Extração com citação garantida (D39) — 🔁 revisa a seção 6.3 (P2)
A Citations API da Anthropic garante que o `cited_text` existe no documento e não cobra o trecho como saída. Ela não
funciona junto com structured outputs, por isso o desenho passa a ser:
1. **Preparo:** texto por página com `unpdf`. Página escaneada (menos de 200 caracteres) é transcrita antes pelo Claude.
   CPF e RG são mascarados com placeholders reversíveis (`[CPF_1]`), validados com `brazilian-utils`.
2. **Extração (Claude Haiku 5.5, Batch API, prompt caching):** o documento vai como *custom content*, **um bloco por
   página**, com `citations.enabled`. O modelo responde uma linha por campo (`campo: valor`), e cada linha traz sua
   citação. A citação volta com o índice do bloco, que é a página.
3. **Montagem em código:** um parser transforma as linhas em JSON, valida com Zod (contrato em
   [docs/specs/contratos.md](docs/specs/contratos.md)) e confere se o **valor** (número, data, R$) aparece dentro do
   trecho citado, com `approx-string-match` para tolerar quebra de linha e hifenização.
4. **Verificação dos campos categóricos (Jev, TypeSafe):** ocupação, quem paga IPTU, quem paga condomínio, natureza do
   leilão, aceita financiamento/FGTS, direito de preferência. Para cada um, o Jev recebe o trecho citado + o campo e
   responde uma *Choice* com probabilidade. Custo ~US$ 0,042 por milhão de tokens; latência de 70–500 ms.
   - Concordou com probabilidade ≥ 0,85 → **verificado**.
   - Discordou ou ficou abaixo de 0,85 → o campo vai para o **Sonnet 5.5**.
   - Persistiu a divergência → **"não verificado"** e fila de revisão do especialista (F13).
5. **Riscos jurídicos e F8:** Sonnet 5.5 com o mesmo formato de citações.

> ⚠️ **Riscos aceitos do Jev:**
> - O suporte a português não está confirmado.
> - É um fornecedor novo, lançado em set/2026, no caminho crítico.
> - É fraco em números e datas, por isso só verifica campos categóricos; números e datas são conferidos em código.
>
> **Mitigações:**
> 1. Flag `jev_verificador` no D1 (D44): desligada, o pipeline segue Claude → Sonnet sem Jev.
> 2. Limiar calibrado no gold set antes do beta.
> 3. Acesso pelo OpenRouter (`typesafe/jev-1.14`), com versão fixada, nunca `jev-latest`.
> 4. Meta própria nas evals: o Jev precisa **detectar ≥ 80% dos erros categóricos** do Haiku no gold set, com
>    ≤ 10% de falsos alarmes. Sem isso, o M0 sai com a flag desligada.

### 11.2 Dados e mapas
- **D40 — Geocodificação:** `geocodebr` (IPEA, MIT) sobre o CNEFE 2022 do IBGE, cujas coordenadas foram coletadas em
  campo. Roda em lote num job agendado (R, GitHub Actions; até existir o remoto, roda localmente) e grava `lat`, `lng` e
  `geo_precisao` no D1. Só o que não casar vai para o OpenCage (2.500 consultas grátis por dia).
- **D41 — Valor de mercado SP:** script offline que adapta a lógica MIT do `rafaelgfig/observatorio`:
  - geocodifica as guias de ITBI pelo cadastro de lotes do GeoSampa;
  - descarta valores declarados atípicos (comparando com o valor venal de referência);
  - calcula a mediana de R$/m² por **distrito** e tipo nos últimos 12 meses.
  
  Substitui o agrupamento por CEP.
- **D42 — Mapa:** MapLibre GL + react-map-gl + supercluster com tiles do **OpenFreeMap público**. A URL do estilo é
  configurável; se o OpenFreeMap cair ou limitar, troca para PMTiles do Brasil no R2 sem mudar código.
- **D43 — Enriquecimento da ficha (MVP):**
  | Dado | Fonte | Marco | Como |
  |---|---|---|---|
  | Processos citados no edital ou na matrícula | API pública DataJud (CNJ) | M0 | Número do processo extraído pela IA → classe, último andamento, data. Não busca por CPF |
  | Arrematações históricas na região | ITBI-SP, naturezas `4.Arrematação` e `17.Resolução da alienação fiduciária` | M0 | Mediana de R$/m² arrematado por distrito e tipo, ao lado do valor de mercado |
  | Risco de alagamento | WFS do GeoSampa (dados públicos; código GPL **não** é usado) | M1 | Pré-calculado offline: "área de alagamento a menos de X m" |
  | Score de localização | IPEA aopdata/censobr | M1 | Renda do setor + acesso a emprego, saúde e educação, de 0 a 100. ⚠️ Termos de uso a confirmar antes de exibir |

### 11.3 Plataforma
- **D44 — Analytics e flags:**
  - Analytics: copia o módulo `rastreio` do Garimpo (eventos próprios no D1), que alimenta as métricas da seção 7.3.
  - Flags: tabela `flag` no D1 (`chave`, `ligada`, `escopo`), editável pelo fundador no painel. Flags iniciais:
    `trava_convite`, `jev_verificador`, `fotos_so_link_{fonte}`, `beta_fechado`, `whatsapp_alertas`, `coletor_{fonte}`.
- **D45 — Bibliotecas base:**
  - `unpdf`, `approx-string-match`, `brazilian-utils`, `@lmammino/financial` (o SAC é código próprio).
  - Mapa: `maplibre-gl`, `react-map-gl`, `supercluster`.
  - `serwist` (PWA; testar com Next 16 + OpenNext na fundação), `react-email`, `evalite`.
  - Cliente HTTP do Jev pelo OpenRouter.
  - **AGPL e GPL são proibidos em produção**; repositório sem licença serve só como referência de ideia.

---

## 12. Execução por orquestrador (11/12/2026) — 🟢
- **D46 — Fatias verticais.** O plano ([docs/plano-mvp.md](docs/plano-mvp.md)) tem 7 fatias. Cada uma entrega algo
  testável de ponta a ponta e vira um PR. A fatia 1 ("feed sem IA") é a primeira versão usável, e o orquestrador
  para nela para o teste do fundador.
- **D47 — Orquestração.**
  - Uma sessão orquestradora ([docs/prompt-orquestrador.md](docs/prompt-orquestrador.md)) segue o protocolo de
    [docs/orquestracao.md](docs/orquestracao.md): dispara implementadores em paralelo (Opus, esforço médio, um por
    frente, em worktrees), junta tudo, abre o PR, chama o revisor (que corrige direto) e faz o merge com o CI verde.
  - O estado fica em [docs/estado-orquestracao.md](docs/estado-orquestracao.md).
  - Pausas: fim da fatia 1, antes do deploy, dúvidas de produto e falhas repetidas.
  - 🔁 *Revoga a D33 (repositório remoto agora existe, privado) e ajusta a D34 (a orquestração substitui as sessões
    manuais).* A D31 continua valendo: os mockups são feitos com o fundador **antes** de soltar o orquestrador.
