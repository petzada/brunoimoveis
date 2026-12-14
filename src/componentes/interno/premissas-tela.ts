// Premissas no painel (mockup fatia5 › Premissas): abas por assunto, unidade de cada número e a aba
// "Técnicos", que só o fundador edita (limiar do Jev, alerta de custo, pesos e penalidades da nota).
// Puro: a tela e a rota usam o mesmo mapa.
import type { ChaveEditavelDePremissa } from '@shared/contratos/painel'

export type UnidadeDaPremissa =
  | 'fracao' // 0.05 → 5%
  | 'centavos' // 150000 → R$ 1.500
  | 'centavos_m2' // 30000 → R$ 300/m²
  | 'meses'
  | 'meses_ano' // vacância: meses por ano
  | 'fator' // 0.66 → 0,66
  | 'pontos' // pesos e penalidades da nota
  | 'usd' // alerta de custo de IA
  | 'nivel' // reforma padrão

export const UNIDADE_DA_PREMISSA: Record<ChaveEditavelDePremissa, UnidadeDaPremissa> = {
  comissao_leiloeiro: 'fracao',
  comissao_venda_direta_caixa: 'fracao',
  itbi_aliquota_sp: 'fracao',
  itbi_aliquota_outros: 'fracao',
  registro_escritura: 'fracao',
  despesas_fixas: 'centavos',
  desocupacao_custo: 'centavos',
  desocupacao_meses: 'meses',
  reforma_leve_m2: 'centavos_m2',
  reforma_media_m2: 'centavos_m2',
  reforma_pesada_m2: 'centavos_m2',
  meses_reforma: 'meses',
  condominio_mensal_apto: 'centavos',
  iptu_anual_fracao: 'fracao',
  meses_ate_vender: 'meses',
  fator_area_privativa: 'fator',
  corretagem_venda: 'fracao',
  ir_ganho_capital: 'fracao',
  entrada_minima_financiamento: 'fracao',
  juros_financiamento_anual: 'fracao',
  prazo_financiamento_meses: 'meses',
  comprometimento_renda_max: 'fracao',
  vacancia_meses_ano: 'meses_ano',
  administracao_aluguel: 'fracao',
  reserva_seguranca: 'fracao',
  faixa_apertado: 'fracao',
  margem_alvo_padrao: 'fracao',
  yield_alvo_padrao: 'fracao',
  peso_dinheiro: 'pontos',
  peso_retorno: 'pontos',
  peso_risco: 'pontos',
  peso_regiao: 'pontos',
  penalidade_risco_alto: 'pontos',
  penalidade_risco_medio: 'pontos',
  penalidade_nao_verificado: 'pontos',
  limiar_jev: 'fator',
  custo_ia_alerta_usd_dia: 'usd',
  reforma_padrao: 'nivel',
}

export const ABAS_DE_PREMISSA = [
  'Aquisição',
  'Posse',
  'Venda',
  'Financiamento',
  'Aluguel',
  'Compatibilidade',
  'Técnicos',
] as const
export type AbaDePremissa = (typeof ABAS_DE_PREMISSA)[number]

const ABA: Record<ChaveEditavelDePremissa, AbaDePremissa> = {
  comissao_leiloeiro: 'Aquisição',
  comissao_venda_direta_caixa: 'Aquisição',
  itbi_aliquota_sp: 'Aquisição',
  itbi_aliquota_outros: 'Aquisição',
  registro_escritura: 'Aquisição',
  despesas_fixas: 'Aquisição',
  desocupacao_custo: 'Posse',
  desocupacao_meses: 'Posse',
  reforma_padrao: 'Posse',
  reforma_leve_m2: 'Posse',
  reforma_media_m2: 'Posse',
  reforma_pesada_m2: 'Posse',
  meses_reforma: 'Posse',
  condominio_mensal_apto: 'Posse',
  iptu_anual_fracao: 'Posse',
  meses_ate_vender: 'Venda',
  fator_area_privativa: 'Venda',
  corretagem_venda: 'Venda',
  ir_ganho_capital: 'Venda',
  entrada_minima_financiamento: 'Financiamento',
  juros_financiamento_anual: 'Financiamento',
  prazo_financiamento_meses: 'Financiamento',
  comprometimento_renda_max: 'Financiamento',
  vacancia_meses_ano: 'Aluguel',
  administracao_aluguel: 'Aluguel',
  reserva_seguranca: 'Compatibilidade',
  faixa_apertado: 'Compatibilidade',
  margem_alvo_padrao: 'Compatibilidade',
  yield_alvo_padrao: 'Compatibilidade',
  peso_dinheiro: 'Técnicos',
  peso_retorno: 'Técnicos',
  peso_risco: 'Técnicos',
  peso_regiao: 'Técnicos',
  penalidade_risco_alto: 'Técnicos',
  penalidade_risco_medio: 'Técnicos',
  penalidade_nao_verificado: 'Técnicos',
  limiar_jev: 'Técnicos',
  custo_ia_alerta_usd_dia: 'Técnicos',
}

export function abaDaPremissa(chave: ChaveEditavelDePremissa): AbaDePremissa {
  return ABA[chave]
}

/** Parâmetros técnicos: o especialista vê, só o fundador muda (mockup fatia5, D35). */
export function ehPremissaTecnica(chave: string): boolean {
  return (ABA as Record<string, AbaDePremissa | undefined>)[chave] === 'Técnicos'
}

const NIVEL: Record<string, string> = { leve: 'Leve', media: 'Média', pesada: 'Pesada' }
export const NIVEIS_DA_PREMISSA = ['leve', 'media', 'pesada'] as const

const decimal = (casas: number) =>
  new Intl.NumberFormat('pt-BR', { maximumFractionDigits: casas, minimumFractionDigits: 0 })
const reais = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

/** O valor guardado, como a tabela mostra ("5%", "R$ 10.000", "6 meses"). */
export function textoDaPremissa(chave: ChaveEditavelDePremissa, valor: string): string {
  const unidade = UNIDADE_DA_PREMISSA[chave]
  if (unidade === 'nivel') return NIVEL[valor] ?? valor
  const n = Number(valor)
  if (!Number.isFinite(n)) return valor
  switch (unidade) {
    case 'fracao':
      return `${decimal(2).format(n * 100)}%`
    case 'centavos':
      return `R$ ${reais.format(n / 100)}`
    case 'centavos_m2':
      return `R$ ${reais.format(n / 100)}/m²`
    case 'meses':
      return n === 1 ? '1 mês' : `${decimal(1).format(n)} meses`
    case 'meses_ano':
      return n === 1 ? '1 mês por ano' : `${decimal(1).format(n)} meses por ano`
    case 'usd':
      return `US$ ${decimal(2).format(n)}`
    case 'pontos':
      return `${decimal(1).format(n)} pontos`
    default:
      return decimal(4).format(n)
  }
}

/** Prefixo e sufixo do campo de edição (o número é digitado na unidade da tela). */
export function moldeDoCampo(chave: ChaveEditavelDePremissa): { pref?: string; suf?: string } {
  switch (UNIDADE_DA_PREMISSA[chave]) {
    case 'fracao':
      return { suf: '%' }
    case 'centavos':
      return { pref: 'R$' }
    case 'centavos_m2':
      return { pref: 'R$', suf: '/m²' }
    case 'meses':
    case 'meses_ano':
      return { suf: 'meses' }
    case 'usd':
      return { pref: 'US$' }
    case 'pontos':
      return { suf: 'pontos' }
    default:
      return {}
  }
}

/** O valor guardado, na unidade da tela, para preencher o campo ("0.05" → "5"). */
export function valorParaCampo(chave: ChaveEditavelDePremissa, valor: string): string {
  const unidade = UNIDADE_DA_PREMISSA[chave]
  if (unidade === 'nivel') return valor
  const n = Number(valor)
  if (!Number.isFinite(n)) return valor
  const tela =
    unidade === 'fracao'
      ? n * 100
      : unidade === 'centavos' || unidade === 'centavos_m2'
        ? n / 100
        : n
  return decimal(4).format(tela).replace(/\./g, '')
}

/**
 * O que a pessoa digitou, de volta à unidade guardada ("5" → 0.05; "18.000" → 1800000). `null` se
 * não for um número decimal simples e não negativo.
 */
export function valorDoCampo(
  chave: ChaveEditavelDePremissa,
  texto: string,
): number | string | null {
  const unidade = UNIDADE_DA_PREMISSA[chave]
  if (unidade === 'nivel') {
    return (NIVEIS_DA_PREMISSA as readonly string[]).includes(texto) ? texto : null
  }
  const limpo = texto.trim().replace(/\s/g, '')
  if (!/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$|^\d+\.\d+$/.test(limpo)) return null
  // "18.000" (milhar) e "18.000,50"; "0.5" (ponto decimal sem vírgula, com 1–2 casas) também vale.
  const decimalComPonto = /^\d+\.\d{1,2}$/.test(limpo) && !limpo.includes(',')
  const n = decimalComPonto ? Number(limpo) : Number(limpo.replace(/\./g, '').replace(',', '.'))
  if (!Number.isFinite(n) || n < 0) return null
  const guardado =
    unidade === 'fracao'
      ? n / 100
      : unidade === 'centavos' || unidade === 'centavos_m2'
        ? Math.round(n * 100)
        : n
  return Number(guardado.toFixed(8))
}

/** Fonte ainda sem confirmação ("a confirmar"): a tabela pinta de atenção. */
export function fonteAConfirmar(fonte: string): boolean {
  return /a confirmar/i.test(fonte)
}
