# Regras de cálculo (frente C — `shared/regras/**`)

Funções **puras e determinísticas**, sem I/O e sem LLM (PRD seção 6.3). Valores em centavos e frações. Premissas em
[../premissas.md](../premissas.md). Toda parcela retorna um `ItemCusto` com a origem, para a ficha mostrar "de onde
veio cada número".

## 1. Entradas
- `imovel`: dados do catálogo (CSV ou lote): preço, avaliação, área, tipo, modalidade, cidade, financiamento.
- `analise.campos`: campos extraídos (contratos.md). **Regra de precedência por valor:**
  ajuste do usuário > campo `verificado`/`corrigido` > CSV > premissa.
  Campo `nao_verificado` entra na conta **com aviso**; `nao_informado` cai na premissa conservadora.
- `perfil`, `premissas`, `mercado` (`preco_m2` do distrito, `aluguel_m2` da cidade).

## 2. Lance considerado
- `lance` = lance mínimo da praça atual (`lance_minimo_2` se a data do 1º leilão já passou, senão `lance_minimo_1`;
  Caixa venda direta: `preco` do CSV).
- O usuário pode simular outro lance na ficha; o lance máximo (seção 7) é calculado à parte.

## 3. Custo de aquisição
| Item | Fórmula |
|---|---|
| `lance` | lance considerado |
| `comissao` | `lance × comissao` (edital → modalidade → premissa) |
| `itbi` | `max(lance, valorReferencia ?? lance) × aliquota(municipio)`; `valorReferencia` só existe se o usuário informar (ajuste) |
| `registro` | `lance × registro_escritura` + `despesas_fixas` |
| `iptu_atrasado` | se responsável = `comprador`: valor do edital; se valor ausente: `iptu_anual_fracao × avaliacao × 1` + aviso "valor não informado". `sub_rogado_no_preco`/`vendedor`: 0 |
| `condominio_atrasado` | se responsável = `comprador`: valor do edital; ausente → aviso de risco **alto**, sem somar valor inventado |
| `desocupacao` | se `ocupacao ∈ {ocupado, nao_informado}` e responsável ≠ `vendedor`: `desocupacao_custo` |
| `reforma` | `area × reforma_{nivel}_m2` (nível = `ajustes.nivelReforma` → `premissas.reformaPadrao`; `nenhuma` = 0). Nenhum campo extraído traz o nível: ele é sempre premissa ou ajuste |

`custoAquisicao = Σ itens de aquisição`.

## 4. Custo de posse
`mesesPosse = (ocupado ? desocupacao_meses : 0) + (reforma = nenhuma ? 0 : meses_reforma) + (objetivo = revender ? meses_ate_vender : 0)`
(desocupação + reforma + venda; decisão de 14/12/2026).

| Item | Fórmula |
|---|---|
| `condominio_posse` | `condominio_mensal_apto × mesesPosse` (edital → premissa; apartamento e comercial; casa = 0) |
| `iptu_posse` | `iptu_anual_fracao × avaliacao / 12 × mesesPosse` |
| `juros_posse` | se financiado: soma das parcelas SAC dos `mesesPosse` meses (juros + amortização) |

`custoTotal = custoAquisicao + Σ posse`.

## 5. Dinheiro necessário à vista
- Sem financiamento: `dinheiroNecessario = custoTotal`.
- Com financiamento (perfil usa **e** imóvel aceita):
  - `financiado = min(lance × (1 − entrada_minima_financiamento), capacidade)`, onde
    `capacidade` = valor máximo cuja **primeira parcela SAC** ≤ `renda × comprometimento_renda_max`.
  - `dinheiroNecessario = custoTotal − financiado − fgtsUsado` (FGTS só se o imóvel aceitar e o perfil tiver).
  - Comissão, ITBI, registro, dívidas, desocupação e reforma são **sempre à vista**.

## 6. Retorno por objetivo
**Revender (D25)**
- `valorMercado = mediana_m2(distrito, tipo) × area` (fonte `itbi_distrito`); sem dado → `avaliacao` com aviso
  "avaliação costuma ser otimista"; ajuste do usuário prevalece.
- `corretagem = valorMercado × corretagem_venda`.
- `lucroBruto = valorMercado − corretagem − custoTotal`.
- `ir = max(0, valorMercado − corretagem − custoAquisicao) × ir_ganho_capital` (ganho sobre o custo de aquisição
  documentável; aviso de isenções).
- `lucroLiquido = lucroBruto − ir`; `margemLiquida = lucroLiquido / custoTotal`.
- `medianaArrematacaoComparada = medianaArrematacaoM2 × area` (D43), só para exibição.
- O R$/m² de `DadosMercado` já vem convertido para área privativa pela frente D (`fator_area_privativa` é aplicado
  no script de mercado, não aqui). `area` = privativa → total → nula (sem área: usa a avaliação, com aviso).

**Alugar (D32)**
- `aluguel = aluguel_m2(cidade, dormitórios) × area` (ajustável).
- `receitaAnual = aluguel × (12 − vacancia_meses_ano) × (1 − administracao_aluguel)`.
- `custosAnuais = iptu_anual_fracao × avaliacao + (condominio_mensal_apto × vacancia_meses_ano)` + juros do ano se financiado.
- `yieldLiquido = (receitaAnual − custosAnuais) / dinheiroInvestido`; `payback = dinheiroInvestido / (receitaAnual − custosAnuais) × 12`.

**Morar**
- Mostra `custoTotal`, `valorMercado` e `economia = valorMercado − custoTotal`.

## 7. Lance máximo para a margem-alvo
Busca binária no lance (passo de R$ 100) em que `margemLiquida(lance) ≥ margemAlvo` (revender) ou
`yieldLiquido(lance) ≥ yieldAlvo` (alugar; `perfil.yieldAlvo` ou `yield_alvo_padrao`). Respeita o lance mínimo: se nem o
mínimo atinge a margem, retorna `null` + motivo "nem o lance mínimo atinge sua margem". **Morar** (decisão de
14/12/2026): o maior lance com o qual `custoTotal(lance) ≤ valorMercado` (economia ≥ 0); sem valor de mercado, `null`.

**Dívidas na venda direta da Caixa (14/12/2026):** na Venda Online e na Compra Direta, o condomínio atrasado entra
até 10% da avaliação (o resto é da Caixa) e o IPTU atrasado entra só se for menor que 10% da avaliação (de 10% para
cima, a Caixa paga tudo). Condomínio atrasado com responsável não informado no edital não soma valor: vira risco médio
("o edital não diz quem paga o condomínio atrasado").

## 8. Compatibilidade (F5)
1. **Exclusões duras → `nao_cabe`:** cidade ou tipo fora do perfil; bairros definidos no perfil e o imóvel fora deles;
   `ocupado` (campo verificado ou ajuste) e perfil não aceita; imóvel `encerrado`. A reforma **não** exclui: se o
   nível usado for maior que `perfil.aceitaReforma`, vira motivo ("reforma estimada acima do que você aceita") e
   penalidade de risco médio.
2. **Dinheiro:** `limite = dinheiroDisponivel × (1 − reserva_seguranca)`.
   - `dinheiroNecessario ≤ limite` → `cabe`.
   - `≤ dinheiroDisponivel × (1 + faixa_apertado)` → `apertado`.
   - acima → `nao_cabe`.
3. **Nota 0–100** (ordenação do feed), pesos `peso_dinheiro`, `peso_retorno`, `peso_risco`, `peso_regiao`:
   - dinheiro (40): folga relativa entre `limite` e `dinheiroNecessario`;
   - objetivo/retorno (25): margem líquida vs margem-alvo (revender) / yield (alugar) / economia (morar);
   - risco (20): 100 − `penalidade_risco_alto` por risco alto − `penalidade_risco_medio` por médio −
     `penalidade_nao_verificado` por campo crítico `nao_verificado` (mínimo 0);
   - região/tipo (15): cidade e tipo preferidos, proximidade do centroide das cidades.
4. **Motivos:** até 3 frases curtas, por ordem de peso ("Cabe com R$ 42 mil de folga", "Ocupado: desocupação pode
   levar 8 meses", "Margem estimada de 27%").

## 9. Avisos obrigatórios (`avisos[]`)
- Campo usado está `nao_verificado`.
- Valor de mercado veio da avaliação (não do ITBI).
- Dívida de condomínio é do comprador e o valor não foi informado.
- ITBI calculado com alíquota padrão fora de SP.
- Isenções de IR possíveis.

## 10. Testes (critério de pronto da frente C)
- Tabela de casos em `shared/regras/casos.test.ts`, com **pelo menos 25 casos** escritos a partir de imóveis reais
  de SP (anonimizados) e revisados pelo Bruno: cada caso lista entradas e o resultado esperado em centavos.
- Propriedades (testes de propriedade): custo nunca negativo; aumentar o lance nunca reduz o custo; lance máximo é
  monotônico na margem-alvo.
- Cobertura de linhas ≥ 95% em `shared/regras`.
