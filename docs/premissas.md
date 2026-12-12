# Premissas padrão do cálculo (D27)

> **Status: proposta — aguarda validação do Bruno.** Toda linha fica editável pelo especialista no painel (tabela
> `premissa`) e pelo usuário na ficha de cada imóvel (`ajuste_usuario`). Um valor vindo do **edital sempre prevalece**
> sobre a premissa.
>
> Coluna "Bruno": ✅ validado · ✏️ alterado (anotar o novo valor) · ❓ precisa de discussão.

Dinheiro em R$ (guardado em centavos); frações em %.

**Regras fixas (não são premissas):** base do ITBI = maior entre o lance e o valor de referência, quando o usuário
informar (STJ Tema 1113; aviso na ficha); amortização SAC (padrão da Caixa); aluguel por m² vem da tabela
`aluguel_m2` (FipeZAP, mensal; sem dado → o usuário informa). As chaves são as de `ChavePremissa` em [specs/contratos.md](specs/contratos.md).

## Aquisição
| Chave | Valor padrão | Fonte / racional | Bruno |
|---|---|---|---|
| `comissao_leiloeiro` | 5% | Decreto 21.981/32, art. 24; editais Caixa SFI e leiloeiros | |
| `comissao_venda_direta_caixa` | 0% | Venda Direta Online da Caixa não passa por leiloeiro ⚠️ confirmar | |
| `itbi_aliquota_sp` | 3% | Lei municipal de SP | |
| `itbi_aliquota_outros` | 2% | Média usual; aviso "confira a alíquota do município" | |
| `registro_escritura` | 1,5% do lance | Emolumentos de cartório SP (escritura/contrato + registro); usado também por calculadoras abertas | |
| `despesas_fixas` | R$ 1.500 | Certidões, matrícula atualizada, despachante | |
| `desocupacao_custo` | R$ 15.000 | Advogado + custas da ação de imissão na posse (quando ocupado e a desocupação é do comprador) | |
| `desocupacao_meses` | 8 meses | Prazo médio de imissão na posse com liminar; pode passar de 12 | |
| `reforma_leve_m2` | R$ 300/m² | Pintura, limpeza, pequenos reparos | |
| `reforma_media_m2` | R$ 800/m² | Pisos, banheiro, cozinha parciais | |
| `reforma_pesada_m2` | R$ 1.500/m² | Reforma completa | |
| `reforma_padrao` | media (texto: leve/media/pesada) | Imóveis retomados costumam precisar de reparo; "venda no estado". Usado quando o usuário não informa o nível daquele imóvel | |
| `meses_reforma` | 2 meses | | |

## Posse (custo de carregar o imóvel)
| Chave | Valor padrão | Fonte / racional | Bruno |
|---|---|---|---|
| `condominio_mensal_apto` | R$ 600 | Usado só quando o edital não informa; casa = R$ 0 | |
| `iptu_anual_fracao` | 0,8% da avaliação | Estimativa conservadora de IPTU anual em SP | |
| `fator_area_privativa` | 1,0 | Converte a área do IPTU (bruta) para privativa no valor de mercado; calibrado pela frente D (mercado.md §1.7) | |
| `meses_ate_vender` | 6 meses | Depois da posse e da reforma | |

## Venda (D25)
| Chave | Valor padrão | Fonte / racional | Bruno |
|---|---|---|---|
| `corretagem_venda` | 6% | Tabela do CRECI-SP (6–8%); o usuário corretor pode zerar | |
| `ir_ganho_capital` | 15% sobre o ganho | Lei 13.259/2016 (faixa até R$ 5 milhões); aviso sobre isenções (único imóvel até R$ 440 mil, reinvestimento em 180 dias) | |

## Financiamento
| Chave | Valor padrão | Fonte / racional | Bruno |
|---|---|---|---|
| `entrada_minima_financiamento` | 20% | Imóveis da Caixa com financiamento ("Financiamento: Sim" no CSV) ⚠️ confirmar por modalidade | |
| `juros_financiamento_anual` | 11,5% a.a. | Referência SBPE Caixa (dez/2026) ⚠️ atualizar | |
| `prazo_financiamento_meses` | 420 | Máximo usual | |
| `comprometimento_renda_max` | 30% | Regra de crédito habitacional | |

## Aluguel (D32)
| Chave | Valor padrão | Fonte / racional | Bruno |
|---|---|---|---|
| `vacancia_meses_ano` | 1 mês | | |
| `administracao_aluguel` | 10% do aluguel | Taxa de imobiliária | |

## Compatibilidade
| Chave | Valor padrão | Fonte / racional | Bruno |
|---|---|---|---|
| `reserva_seguranca` | 10% do dinheiro disponível | Colchão para imprevistos (não entra no "cabe") | |
| `faixa_apertado` | até 10% acima do disponível | "Cabe apertado" | |
| `margem_alvo_padrao` | 20% de margem líquida | Referência para o lance máximo | |
| `yield_alvo_padrao` | 6% a.a. líquido | Referência do lance máximo para quem quer alugar | |
| `peso_dinheiro` / `peso_retorno` / `peso_risco` / `peso_regiao` | 40 / 25 / 20 / 15 | Pesos da nota 0–100 (regras.md §8) | |
| `penalidade_risco_alto` / `penalidade_risco_medio` / `penalidade_nao_verificado` | 40 / 15 / 10 | Pontos tirados do componente de risco por item | |

## Regras gerais por modalidade (`regra_modalidade`, D36)
Texto curto, revisado pelo Bruno, mostrado na ficha quando não há edital coletado:
- **Licitação Aberta (Caixa):** disputa aberta conduzida por leiloeiro credenciado; comissão de 5%; débitos e
  desocupação conforme o edital do leiloeiro (subir o edital na F8).
- **Venda Direta Online / Venda Online (Caixa):** compra direta pelo valor mínimo (o primeiro proponente leva na Venda
  Direta) ou disputa com cronômetro (Venda Online); sem leiloeiro ⚠️ confirmar; débitos de condomínio e IPTU em geral
  ficam com o comprador ⚠️ confirmar.

## Parâmetros técnicos (mesma tabela, editáveis só pelo fundador)
| Chave | Valor padrão | Uso |
|---|---|---|
| `limiar_jev` | 0,85 | Probabilidade mínima do Jev para marcar um campo categórico como verificado (analise.md §5); calibrado no gold set |
| `custo_ia_alerta_usd_dia` | 20 | Alerta para a equipe quando o custo de IA do dia passar disso (operacao.md §3) |
