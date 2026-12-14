// Sementes do banco (plano T0 item 5). Viram a migration `0002_sementes.sql` (com `insert or
// ignore`, para não pisar no que o painel já mudou); `sementes.test.ts` confere que os dois batem.
// Valores de docs/premissas.md (proposta, aguardando validação do Bruno): dinheiro em centavos,
// percentuais em fração.
import {
  CHAVES_FLAG,
  FLAGS_DE_MIGRATIONS_POSTERIORES,
  FLAGS_LIGADAS_NO_INICIO,
  type ChaveFlag,
} from '../../contratos/flags'
import type { ChavePremissa, NivelReforma } from '../../contratos/regras'
import { FONTES_COLETADAS, type FonteColetada } from '../../contratos/dominio'

export interface PremissaInicial {
  valor: number
  descricao: string
  fonte: string
}

export const PREMISSAS_INICIAIS: Record<ChavePremissa, PremissaInicial> = {
  comissao_leiloeiro: { valor: 0.05, descricao: 'Comissão do leiloeiro', fonte: 'Decreto 21.981/32, art. 24; editais Caixa SFI e leiloeiros' },
  comissao_venda_direta_caixa: { valor: 0, descricao: 'Comissão na Venda Direta Online da Caixa', fonte: 'Venda Direta Online não passa por leiloeiro (a confirmar)' },
  itbi_aliquota_sp: { valor: 0.03, descricao: 'Alíquota do ITBI em São Paulo', fonte: 'Lei municipal de SP' },
  itbi_aliquota_outros: { valor: 0.02, descricao: 'Alíquota do ITBI nos demais municípios', fonte: 'Média usual; confira a alíquota do município' },
  registro_escritura: { valor: 0.015, descricao: 'Escritura e registro (fração do lance)', fonte: 'Emolumentos de cartório SP' },
  despesas_fixas: { valor: 150_000, descricao: 'Certidões, matrícula atualizada, despachante', fonte: 'Estimativa' },
  desocupacao_custo: { valor: 1_000_000, descricao: 'Advogado e custas da desocupação', fonte: 'Decisão do fundador (14/12/2026, perguntas-bruno.md item 11)' },
  desocupacao_meses: { valor: 6, descricao: 'Meses até a desocupação', fonte: 'Decisão do fundador (14/12/2026); a Lei 9.514 dá 60 dias, com ação passa de meses' },
  reforma_leve_m2: { valor: 30_000, descricao: 'Reforma leve por m²', fonte: 'Pintura, limpeza, pequenos reparos' },
  reforma_media_m2: { valor: 80_000, descricao: 'Reforma média por m²', fonte: 'Pisos, banheiro, cozinha parciais' },
  reforma_pesada_m2: { valor: 150_000, descricao: 'Reforma pesada por m²', fonte: 'Reforma completa' },
  meses_reforma: { valor: 2, descricao: 'Meses de reforma', fonte: 'Estimativa' },
  condominio_mensal_apto: { valor: 60_000, descricao: 'Condomínio mensal de apartamento (sem dado do edital)', fonte: 'Estimativa; casa = R$ 0' },
  iptu_anual_fracao: { valor: 0.008, descricao: 'IPTU anual (fração da avaliação)', fonte: 'Estimativa conservadora para SP' },
  meses_ate_vender: { valor: 6, descricao: 'Meses até vender depois da posse e da reforma', fonte: 'Estimativa' },
  fator_area_privativa: { valor: 0.66, descricao: 'Área privativa ÷ área total (a do IPTU é bruta, como a total)', fonte: '688 apartamentos da capital no CSV da Caixa de 11/12/2026 (p10 0,51; p90 0,78)' },
  corretagem_venda: { valor: 0.06, descricao: 'Corretagem na venda', fonte: 'Tabela do CRECI-SP (6–8%)' },
  ir_ganho_capital: { valor: 0.15, descricao: 'IR sobre o ganho de capital', fonte: 'Lei 13.259/2016 (faixa até R$ 5 milhões)' },
  entrada_minima_financiamento: { valor: 0.2, descricao: 'Entrada mínima no financiamento', fonte: 'Imóveis da Caixa com financiamento (a confirmar por modalidade)' },
  juros_financiamento_anual: { valor: 0.115, descricao: 'Juros do financiamento ao ano', fonte: 'Referência SBPE Caixa (dez/2026)' },
  prazo_financiamento_meses: { valor: 420, descricao: 'Prazo do financiamento em meses', fonte: 'Máximo usual' },
  comprometimento_renda_max: { valor: 0.3, descricao: 'Comprometimento máximo da renda', fonte: 'Regra de crédito habitacional' },
  vacancia_meses_ano: { valor: 1, descricao: 'Meses vagos por ano', fonte: 'Estimativa' },
  administracao_aluguel: { valor: 0.1, descricao: 'Taxa de administração do aluguel', fonte: 'Taxa de imobiliária' },
  reserva_seguranca: { valor: 0.1, descricao: 'Reserva de segurança (fração do dinheiro disponível)', fonte: 'Colchão para imprevistos' },
  faixa_apertado: { valor: 0.1, descricao: 'Faixa do "cabe apertado" acima do disponível', fonte: 'Regra do produto' },
  margem_alvo_padrao: { valor: 0.2, descricao: 'Margem líquida alvo', fonte: 'Referência para o lance máximo' },
  yield_alvo_padrao: { valor: 0.06, descricao: 'Rendimento líquido alvo ao ano', fonte: 'Referência do lance máximo para aluguel' },
  peso_dinheiro: { valor: 40, descricao: 'Peso do dinheiro na nota', fonte: 'regras.md §8' },
  peso_retorno: { valor: 25, descricao: 'Peso do retorno na nota', fonte: 'regras.md §8' },
  peso_risco: { valor: 20, descricao: 'Peso do risco na nota', fonte: 'regras.md §8' },
  peso_regiao: { valor: 15, descricao: 'Peso da região na nota', fonte: 'regras.md §8' },
  penalidade_risco_alto: { valor: 40, descricao: 'Pontos tirados por risco alto', fonte: 'regras.md §8' },
  penalidade_risco_medio: { valor: 15, descricao: 'Pontos tirados por risco médio', fonte: 'regras.md §8' },
  penalidade_nao_verificado: { valor: 10, descricao: 'Pontos tirados por campo não verificado', fonte: 'regras.md §8' },
  limiar_jev: { valor: 0.85, descricao: 'Probabilidade mínima do Jev para verificar um campo', fonte: 'analise.md §5; calibrado no gold set' },
  custo_ia_alerta_usd_dia: { valor: 20, descricao: 'Alerta quando o custo de IA do dia passar disso (US$)', fonte: 'operacao.md §3' },
}

export const REFORMA_PADRAO_INICIAL: {
  valor: Exclude<NivelReforma, 'nenhuma'>
  descricao: string
  fonte: string
} = {
  valor: 'media',
  descricao: 'Nível de reforma quando o usuário não informa',
  fonte: 'Imóveis retomados costumam precisar de reparo ("venda no estado")',
}

export const FLAGS_INICIAIS: Record<ChaveFlag, boolean> = Object.fromEntries(
  CHAVES_FLAG.map((chave) => [chave, FLAGS_LIGADAS_NO_INICIO.includes(chave)]),
) as Record<ChaveFlag, boolean>

export const FONTES_INICIAIS: Record<FonteColetada, string> = {
  caixa: 'Caixa Econômica Federal',
  mega: 'Mega Leilões',
  frazao: 'Frazão Leilões',
}

/**
 * Premissas como a migration 0002 as semeou. Os valores mudados depois vão por migration de revisão
 * (`REVISOES_DE_PREMISSAS`), que só troca o que ainda está no valor antigo: edição do painel fica.
 */
export const PREMISSAS_DA_0002: Partial<Record<ChavePremissa, PremissaInicial>> = {
  desocupacao_custo: { valor: 1_500_000, descricao: 'Advogado e custas da imissão na posse', fonte: 'Estimativa (imóvel ocupado, desocupação do comprador)' },
  desocupacao_meses: { valor: 8, descricao: 'Meses até a imissão na posse', fonte: 'Prazo médio com liminar; pode passar de 12' },
  fator_area_privativa: { valor: 1, descricao: 'Fator de área bruta do IPTU para privativa', fonte: 'Calibrado pela frente D (mercado.md §1.7)' },
}

/** Revisões de premissas por migration (prefixo → chaves que ela muda de `PREMISSAS_DA_0002`). */
export const REVISOES_DE_PREMISSAS: Record<string, ChavePremissa[]> = {
  '0013': ['desocupacao_custo', 'desocupacao_meses', 'fator_area_privativa'],
}

function texto(valor: string): string {
  return `'${valor.replaceAll("'", "''")}'`
}

/** SQL das sementes (conteúdo da migration 0002). */
export function sqlDasSementes(): string {
  const linhas: string[] = []
  for (const [chave, atual] of Object.entries(PREMISSAS_INICIAIS)) {
    const p = PREMISSAS_DA_0002[chave as ChavePremissa] ?? atual
    linhas.push(
      `insert or ignore into premissa (chave, valor, descricao, fonte) values (${texto(chave)}, ${texto(String(p.valor))}, ${texto(p.descricao)}, ${texto(p.fonte)});`,
    )
  }
  linhas.push(
    `insert or ignore into premissa (chave, valor, descricao, fonte) values ('reforma_padrao', ${texto(REFORMA_PADRAO_INICIAL.valor)}, ${texto(REFORMA_PADRAO_INICIAL.descricao)}, ${texto(REFORMA_PADRAO_INICIAL.fonte)});`,
  )
  for (const [chave, ligada] of Object.entries(FLAGS_INICIAIS)) {
    if (chave in FLAGS_DE_MIGRATIONS_POSTERIORES) continue
    linhas.push(`insert or ignore into flag (chave, ligada) values (${texto(chave)}, ${ligada ? 1 : 0});`)
  }
  for (const fonte of FONTES_COLETADAS) {
    linhas.push(
      `insert or ignore into fonte (id, nome, ativa, robots_ok) values (${texto(fonte)}, ${texto(FONTES_INICIAIS[fonte])}, 0, 0);`,
    )
  }
  return linhas.join('\n') + '\n'
}

/**
 * SQL de uma migration de revisão: troca valor, descrição e fonte só onde o valor ainda é o da 0002
 * (quem editou pelo painel mantém a edição).
 */
export function sqlDaRevisaoDePremissas(prefixo: string): string {
  const linhas = (REVISOES_DE_PREMISSAS[prefixo] ?? []).map((chave) => {
    const novo = PREMISSAS_INICIAIS[chave]
    const antigo = PREMISSAS_DA_0002[chave]
    if (!antigo) throw new Error(`Sem o valor antigo de ${chave}`)
    return `update premissa set valor = ${texto(String(novo.valor))}, descricao = ${texto(novo.descricao)}, fonte = ${texto(novo.fonte)}, atualizado_por = 'migration ${prefixo}' where chave = ${texto(chave)} and valor = ${texto(String(antigo.valor))};`
  })
  return linhas.join('\n') + '\n'
}
