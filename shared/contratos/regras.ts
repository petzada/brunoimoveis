// Perfil, premissas e resultados (contratos.md §2, `shared/contratos/regras.ts`) e a entrada das
// funções puras da frente C (contratos.md §3). Fonte única: mudar aqui é tarefa serial.
import { z } from 'zod'
import type { Analise } from './analise'
import {
  citacaoSchema,
  fonteIdSchema,
  modalidadeSchema,
  naturezaSchema,
  statusImovelSchema,
  tipoImovelSchema,
  ufSchema,
  type Citacao,
  type FonteId,
  type Modalidade,
  type StatusImovel,
  type TipoImovel,
  type Uf,
} from './dominio'

export const OBJETIVOS = ['morar', 'revender', 'alugar'] as const
export type Objetivo = (typeof OBJETIVOS)[number]

export const NIVEIS_REFORMA = ['nenhuma', 'leve', 'media', 'pesada'] as const
export type NivelReforma = (typeof NIVEIS_REFORMA)[number]

export interface PerfilFinanceiro {
  id: string
  usuarioId: string
  nome: string
  dinheiroDisponivelCentavos: number // à vista; a regra aplica a reserva_seguranca por cima (regras.md §8)
  usaFinanciamento: boolean
  rendaMensalCentavos?: number // para estimar teto da parcela (30%)
  usaFgts: boolean
  fgtsCentavos?: number
  objetivo: Objetivo
  cidades: { uf: Uf; cidade: string; bairros?: string[] }[] // bairros vazio = cidade inteira (F1)
  tipos: TipoImovel[]
  aceitaOcupado: boolean
  aceitaReforma: 'nenhuma' | 'leve' | 'media' | 'pesada'
  margemAlvo: number // fração do custo total (padrão 0.20)
  yieldAlvo?: number // fração a.a. para quem quer alugar (padrão yield_alvo_padrao)
}

const centavos = z.number().int().nonnegative()
const fracao = z.number().min(0).max(1)

export const perfilFinanceiroSchema = z.object({
  id: z.string().min(1),
  usuarioId: z.string().min(1),
  nome: z.string().min(1).max(60),
  dinheiroDisponivelCentavos: centavos,
  usaFinanciamento: z.boolean(),
  rendaMensalCentavos: centavos.optional(),
  usaFgts: z.boolean(),
  fgtsCentavos: centavos.optional(),
  objetivo: z.enum(OBJETIVOS),
  cidades: z
    .array(
      z.object({
        uf: ufSchema,
        cidade: z.string().min(1),
        bairros: z.array(z.string().min(1)).optional(),
      }),
    )
    .min(1),
  tipos: z.array(tipoImovelSchema).min(1),
  aceitaOcupado: z.boolean(),
  aceitaReforma: z.enum(NIVEIS_REFORMA),
  margemAlvo: fracao,
  yieldAlvo: fracao.optional(),
}) satisfies z.ZodType<PerfilFinanceiro>

/** Chaves numéricas; valores padrão e fontes em docs/premissas.md (mesmos nomes). Valores em R$ ficam em centavos. */
export const CHAVES_PREMISSA = [
  'comissao_leiloeiro',
  'comissao_venda_direta_caixa',
  'itbi_aliquota_sp',
  'itbi_aliquota_outros',
  'registro_escritura',
  'despesas_fixas',
  'desocupacao_custo',
  'desocupacao_meses',
  'reforma_leve_m2',
  'reforma_media_m2',
  'reforma_pesada_m2',
  'meses_reforma',
  'condominio_mensal_apto',
  'iptu_anual_fracao',
  'meses_ate_vender',
  'fator_area_privativa',
  'corretagem_venda',
  'ir_ganho_capital',
  'entrada_minima_financiamento',
  'juros_financiamento_anual',
  'prazo_financiamento_meses',
  'comprometimento_renda_max',
  'vacancia_meses_ano',
  'administracao_aluguel',
  'reserva_seguranca',
  'faixa_apertado',
  'margem_alvo_padrao',
  'yield_alvo_padrao',
  'peso_dinheiro',
  'peso_retorno',
  'peso_risco',
  'peso_regiao',
  'penalidade_risco_alto',
  'penalidade_risco_medio',
  'penalidade_nao_verificado',
  'limiar_jev',
  'custo_ia_alerta_usd_dia',
] as const
export type ChavePremissa = (typeof CHAVES_PREMISSA)[number]

/** Chave de texto da tabela `premissa` (não é número). */
export const CHAVE_REFORMA_PADRAO = 'reforma_padrao'

export interface Premissas {
  numeros: Record<ChavePremissa, number>
  reformaPadrao: Exclude<NivelReforma, 'nenhuma'> // chave 'reforma_padrao' na tabela (texto)
}
// Regras fixas (não são premissas): base do ITBI = maior entre lance e valor de referência informado;
// amortização SAC. O aluguel por m² vem da tabela aluguel_m2, não de premissa.

export const premissasSchema = z.object({
  numeros: z.object(
    Object.fromEntries(CHAVES_PREMISSA.map((chave) => [chave, z.number()])) as Record<
      ChavePremissa,
      z.ZodNumber
    >,
  ),
  reformaPadrao: z.enum(['leve', 'media', 'pesada']),
}) satisfies z.ZodType<Premissas>

/** Imóvel como a frente C recebe (linha de `imovel` já normalizada). */
export interface Imovel {
  id: string
  fonte: FonteId
  modalidade: Modalidade
  natureza: 'extrajudicial' | 'judicial' | 'desconhecida'
  status: StatusImovel
  uf: Uf
  cidade: string
  bairro?: string
  distrito?: string
  tipo: TipoImovel
  areaPrivativaM2?: number
  areaTotalM2?: number
  quartos?: number
  precoCentavos?: number
  avaliacaoCentavos?: number
  aceitaFinanciamento?: boolean
  dataLeilao1?: string
  dataLeilao2?: string
  lat?: number
  lng?: number
}

export const imovelSchema = z.object({
  id: z.string().min(1),
  fonte: fonteIdSchema,
  modalidade: modalidadeSchema,
  natureza: naturezaSchema,
  status: statusImovelSchema,
  uf: ufSchema,
  cidade: z.string().min(1),
  bairro: z.string().optional(),
  distrito: z.string().optional(),
  tipo: tipoImovelSchema,
  areaPrivativaM2: z.number().positive().optional(),
  areaTotalM2: z.number().positive().optional(),
  quartos: z.number().int().nonnegative().optional(),
  precoCentavos: centavos.optional(),
  avaliacaoCentavos: centavos.optional(),
  aceitaFinanciamento: z.boolean().optional(),
  dataLeilao1: z.string().optional(),
  dataLeilao2: z.string().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
}) satisfies z.ZodType<Imovel>

/** Dados de mercado do distrito/cidade do imóvel (frente D grava; C lê). R$/m² já em área privativa. */
export interface DadosMercado {
  medianaMercadoM2Centavos?: number
  nMercado?: number
  medianaArrematacaoM2Centavos?: number
  nArrematacao?: number
  aluguelM2Centavos?: number
  referenciaAluguel?: string // AAAA-MM
  /**
   * De onde vêm as medianas (fatia 3, para o bloco de mercado da ficha): o distrito
   * (`chaveDeLugar`) ou `''` quando é o município inteiro, e o fim do período de 12 meses (AAAA-MM-DD).
   * As regras (C) não leem estes campos.
   */
  distritoMercado?: string
  periodoFimMercado?: string
}

export const dadosMercadoSchema = z.object({
  medianaMercadoM2Centavos: centavos.optional(),
  nMercado: z.number().int().nonnegative().optional(),
  medianaArrematacaoM2Centavos: centavos.optional(),
  nArrematacao: z.number().int().nonnegative().optional(),
  aluguelM2Centavos: centavos.optional(),
  referenciaAluguel: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
  distritoMercado: z.string().optional(),
  periodoFimMercado: z.iso.date().optional(),
}) satisfies z.ZodType<DadosMercado>

/** Ajustes do usuário naquele imóvel (tabela ajuste_usuario). Prevalecem sobre tudo. */
export interface AjustesUsuario {
  lanceCentavos?: number
  valorMercadoCentavos?: number
  aluguelMensalCentavos?: number
  nivelReforma?: NivelReforma
  ocupado?: boolean
  valorReferenciaItbiCentavos?: number
  numeros?: Partial<Record<ChavePremissa, number>> // sobrescreve premissas só neste imóvel
}

export const ajustesUsuarioSchema = z.object({
  lanceCentavos: centavos.optional(),
  valorMercadoCentavos: centavos.optional(),
  aluguelMensalCentavos: centavos.optional(),
  nivelReforma: z.enum(NIVEIS_REFORMA).optional(),
  ocupado: z.boolean().optional(),
  valorReferenciaItbiCentavos: centavos.optional(),
  numeros: z.partialRecord(z.enum(CHAVES_PREMISSA), z.number()).optional(),
}) satisfies z.ZodType<AjustesUsuario>

export const ORIGENS_CUSTO = ['edital', 'csv', 'regra', 'premissa', 'usuario'] as const
export const MOMENTOS_CUSTO = ['aquisicao', 'posse', 'venda'] as const

export interface ItemCusto {
  chave: string // 'lance', 'comissao', 'itbi', 'registro', 'iptu_atrasado', …
  rotulo: string
  valorCentavos: number
  origem: 'edital' | 'csv' | 'regra' | 'premissa' | 'usuario'
  citacoes?: Citacao[]
  momento: 'aquisicao' | 'posse' | 'venda'
}

export const itemCustoSchema = z.object({
  chave: z.string().min(1),
  rotulo: z.string().min(1),
  valorCentavos: z.number().int(),
  origem: z.enum(ORIGENS_CUSTO),
  citacoes: z.array(citacaoSchema).optional(),
  momento: z.enum(MOMENTOS_CUSTO),
}) satisfies z.ZodType<ItemCusto>

export interface ResultadoFinanceiro {
  itens: ItemCusto[]
  custoAquisicaoCentavos: number // tudo pago até ter a posse
  custoTotalCentavos: number // aquisição + posse até vender/alugar
  dinheiroNecessarioCentavos: number // à vista, considerando financiamento/FGTS
  valorMercadoCentavos?: number
  valorMercadoOrigem?: 'itbi_distrito' | 'avaliacao' | 'usuario'
  lucroBrutoCentavos?: number // revender
  lucroLiquidoCentavos?: number // revender
  margemLiquida?: number // revender
  aluguelMensalCentavos?: number // alugar
  yieldLiquidoAnual?: number // alugar
  paybackMeses?: number // alugar
  economiaCentavos?: number // morar
  medianaArrematacaoComparadaCentavos?: number // mediana de arrematação × área (D43)
  lanceMaximoCentavos?: number
  /** Por que não há lance máximo (quando `lanceMaximoCentavos` falta). Pedido serial #26. */
  lanceMaximoMotivo?: string
  /** Valor financiado (SAC), quando o perfil financia e o imóvel aceita. Pedido serial #26. */
  financiadoCentavos?: number
  /** FGTS usado na compra. Pedido serial #26. */
  fgtsUsadoCentavos?: number
  /** 1ª parcela do financiamento (SAC). Pedido serial #26. */
  primeiraParcelaCentavos?: number
  avisos: string[]
}

export const resultadoFinanceiroSchema = z.object({
  itens: z.array(itemCustoSchema),
  custoAquisicaoCentavos: z.number().int(),
  custoTotalCentavos: z.number().int(),
  dinheiroNecessarioCentavos: z.number().int(),
  valorMercadoCentavos: z.number().int().optional(),
  valorMercadoOrigem: z.enum(['itbi_distrito', 'avaliacao', 'usuario']).optional(),
  lucroBrutoCentavos: z.number().int().optional(),
  lucroLiquidoCentavos: z.number().int().optional(),
  margemLiquida: z.number().optional(),
  aluguelMensalCentavos: z.number().int().optional(),
  yieldLiquidoAnual: z.number().optional(),
  paybackMeses: z.number().optional(),
  economiaCentavos: z.number().int().optional(),
  medianaArrematacaoComparadaCentavos: z.number().int().optional(),
  lanceMaximoCentavos: z.number().int().optional(),
  lanceMaximoMotivo: z.string().optional(),
  financiadoCentavos: z.number().int().optional(),
  fgtsUsadoCentavos: z.number().int().optional(),
  primeiraParcelaCentavos: z.number().int().optional(),
  avisos: z.array(z.string()),
}) satisfies z.ZodType<ResultadoFinanceiro>

export const RESULTADOS_COMPATIBILIDADE = ['cabe', 'apertado', 'nao_cabe'] as const
export type ResultadoCompatibilidade = (typeof RESULTADOS_COMPATIBILIDADE)[number]

export interface Compatibilidade {
  perfilId: string
  imovelId: string
  resultado: 'cabe' | 'apertado' | 'nao_cabe'
  nota: number // 0–100
  motivos: { codigo: string; texto: string; peso: number }[]
  financeiro: ResultadoFinanceiro
  calculadaEm: string
}

export const compatibilidadeSchema = z.object({
  perfilId: z.string().min(1),
  imovelId: z.string().min(1),
  resultado: z.enum(RESULTADOS_COMPATIBILIDADE),
  nota: z.number().min(0).max(100),
  motivos: z.array(z.object({ codigo: z.string(), texto: z.string(), peso: z.number() })),
  financeiro: resultadoFinanceiroSchema,
  calculadaEm: z.string(),
}) satisfies z.ZodType<Compatibilidade>

/** Entrada das funções puras da frente C (contratos.md §3). */
export interface EntradaRegras {
  imovel: Imovel
  analise: Analise | null
  perfil: PerfilFinanceiro
  premissas: Premissas
  mercado: DadosMercado
  ajustes: AjustesUsuario
  agora: Date
}
