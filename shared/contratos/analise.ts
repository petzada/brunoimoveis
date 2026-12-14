// Contrato da análise (contratos.md §2, "Contrato da análise"). Todos os campos são
// `CampoExtraido<…>`; as chaves são as linhas `campo: valor` que o prompt pede (PRD 11.1).
// Fonte única: mudar aqui é tarefa serial.
import { z } from 'zod'
import {
  campoExtraidoSchema,
  citacaoSchema,
  modalidadeSchema,
  tipoDocumentoSchema,
  type CampoExtraido,
  type Citacao,
  type Modalidade,
  type TipoDocumento,
} from './dominio'

// Valores categóricos ------------------------------------------------------------------------

export const SIM_NAO = ['sim', 'nao', 'nao_informado'] as const
export type SimNao = (typeof SIM_NAO)[number]

export const RESPONSAVEL_IPTU = [
  'comprador',
  'vendedor',
  'sub_rogado_no_preco',
  'nao_informado',
] as const
export type ResponsavelIptu = (typeof RESPONSAVEL_IPTU)[number]

export const RESPONSAVEL = ['comprador', 'vendedor', 'nao_informado'] as const
export type Responsavel = (typeof RESPONSAVEL)[number]

export const OCUPACAO = ['ocupado', 'desocupado', 'nao_informado'] as const
export type Ocupacao = (typeof OCUPACAO)[number]

export const TITULAR_ATUAL = [
  'credor_fiduciario',
  'pessoa_fisica',
  'pessoa_juridica',
  'nao_informado',
] as const
export type TitularAtual = (typeof TITULAR_ATUAL)[number]

export const NATUREZA_ANALISE = ['extrajudicial', 'judicial'] as const
export type NaturezaAnalise = (typeof NATUREZA_ANALISE)[number]

export const TIPOS_ONUS = [
  'penhora',
  'hipoteca',
  'indisponibilidade',
  'usufruto',
  'arresto',
  'outro',
] as const
export type TipoOnus = (typeof TIPOS_ONUS)[number]

export interface ProcessoCitado {
  numero: string
  descricao: string
}
export interface OnusMatricula {
  tipo: TipoOnus
  descricao: string
  baixado: boolean
}

// Campos ---------------------------------------------------------------------------------------

/** Valor de cada chave do contrato (sem o envelope `CampoExtraido`). */
export interface ValoresAnalise {
  // Identificação
  natureza: NaturezaAnalise
  leiloeiro: string
  comitente: string
  modalidade: Modalidade
  numero_edital: string
  data_leilao_1: string // ISO date-time
  data_leilao_2: string // ISO date-time
  numero_matricula: string
  cartorio: string
  // Valores (centavos)
  valor_avaliacao: number
  lance_minimo_1: number
  lance_minimo_2: number
  valor_divida: number
  aceita_financiamento: SimNao
  aceita_fgts: SimNao
  aceita_parcelamento: SimNao
  // Custos
  comissao_leiloeiro: number // fração
  iptu_atrasado_responsavel: ResponsavelIptu
  iptu_atrasado_valor: number // centavos
  condominio_atrasado_responsavel: Responsavel
  condominio_atrasado_valor: number // centavos
  desocupacao_responsavel: Responsavel
  despesas_transferencia_responsavel: Responsavel
  // Situação
  ocupacao: Ocupacao
  visitacao_permitida: SimNao
  venda_no_estado: boolean
  // Riscos
  direito_preferencia_devedor: SimNao
  processos_citados: ProcessoCitado[]
  onus_matricula: OnusMatricula[]
  divergencia_descricao: string
  regras_desistencia: string
  // Matrícula
  consolidacao_averbada: SimNao
  area_privativa_m2: number
  area_total_m2: number
  titular_atual: TitularAtual // nunca o nome
}

export type ChaveCampo = keyof ValoresAnalise

/** Objeto com todas as chaves da tabela do contrato, cada uma um `CampoExtraido`. */
export type CamposAnalise = { [K in ChaveCampo]: CampoExtraido<ValoresAnalise[K]> }

const centavos = z.number().int().nonnegative()
const texto = z.string()
const dataHora = z.iso.datetime({ offset: true }).or(z.iso.date())
const simNao = z.enum(SIM_NAO)
const responsavel = z.enum(RESPONSAVEL)

/** Schema do valor de cada chave. */
export const VALORES_ANALISE_SCHEMA = {
  natureza: z.enum(NATUREZA_ANALISE),
  leiloeiro: texto,
  comitente: texto,
  modalidade: modalidadeSchema,
  numero_edital: texto,
  data_leilao_1: dataHora,
  data_leilao_2: dataHora,
  numero_matricula: texto,
  cartorio: texto,
  valor_avaliacao: centavos,
  lance_minimo_1: centavos,
  lance_minimo_2: centavos,
  valor_divida: centavos,
  aceita_financiamento: simNao,
  aceita_fgts: simNao,
  aceita_parcelamento: simNao,
  comissao_leiloeiro: z.number().min(0).max(1),
  iptu_atrasado_responsavel: z.enum(RESPONSAVEL_IPTU),
  iptu_atrasado_valor: centavos,
  condominio_atrasado_responsavel: responsavel,
  condominio_atrasado_valor: centavos,
  desocupacao_responsavel: responsavel,
  despesas_transferencia_responsavel: responsavel,
  ocupacao: z.enum(OCUPACAO),
  visitacao_permitida: simNao,
  venda_no_estado: z.boolean(),
  direito_preferencia_devedor: simNao,
  processos_citados: z.array(z.object({ numero: texto, descricao: texto })),
  onus_matricula: z.array(
    z.object({ tipo: z.enum(TIPOS_ONUS), descricao: texto, baixado: z.boolean() }),
  ),
  divergencia_descricao: texto,
  regras_desistencia: texto,
  consolidacao_averbada: simNao,
  area_privativa_m2: z.number().positive(),
  area_total_m2: z.number().positive(),
  titular_atual: z.enum(TITULAR_ATUAL),
} as const satisfies { [K in ChaveCampo]: z.ZodType<ValoresAnalise[K]> }

/** Todas as chaves, na ordem da tabela do contrato (é a ordem que o prompt pede). */
export const CHAVES_CAMPO = Object.keys(VALORES_ANALISE_SCHEMA) as ChaveCampo[]

/** Campos categóricos, verificados pelo Jev (D39). */
export const CAMPOS_CATEGORICOS = [
  'natureza',
  'aceita_financiamento',
  'aceita_fgts',
  'aceita_parcelamento',
  'iptu_atrasado_responsavel',
  'condominio_atrasado_responsavel',
  'desocupacao_responsavel',
  'despesas_transferencia_responsavel',
  'ocupacao',
  'visitacao_permitida',
  'direito_preferencia_devedor',
  'consolidacao_averbada',
  'titular_atual',
] as const satisfies readonly ChaveCampo[]
export type CampoCategorico = (typeof CAMPOS_CATEGORICOS)[number]

export const camposAnaliseSchema = z.object(
  Object.fromEntries(
    CHAVES_CAMPO.map((chave) => [
      chave,
      campoExtraidoSchema(VALORES_ANALISE_SCHEMA[chave] as z.ZodType),
    ]),
  ),
) as unknown as z.ZodType<CamposAnalise>

// Riscos e análise -----------------------------------------------------------------------------

export const NIVEIS_RISCO = ['alto', 'medio', 'baixo'] as const
export type NivelRisco = (typeof NIVEIS_RISCO)[number]

/** Catálogo inicial de códigos de risco (analise.md §6). Fora dele: descartado e registrado. */
export const CODIGOS_RISCO = [
  'ocupado',
  'ocupacao_nao_informada',
  'preferencia_devedor',
  'onus_ativo',
  'divida_iptu_comprador',
  'divida_condominio_comprador',
  'divida_condominio_valor_desconhecido',
  'processo_em_andamento',
  'divergencia_area',
  'consolidacao_nao_averbada',
  'sem_visitacao',
  'sem_financiamento',
  'prazo_pagamento_curto',
] as const
export type CodigoRisco = (typeof CODIGOS_RISCO)[number]

export interface Risco {
  codigo: string // ex.: 'ocupado', 'preferencia_devedor', 'onus_ativo', 'divida_condominio_comprador'
  nivel: 'alto' | 'medio' | 'baixo'
  titulo: string // português simples
  explicacao: string
  citacoes: Citacao[]
  termoGlossario?: string // chave do glossário (F7)
}
export const riscoSchema = z.object({
  codigo: z.string().min(1),
  nivel: z.enum(NIVEIS_RISCO),
  titulo: z.string().min(1),
  explicacao: z.string(),
  citacoes: z.array(citacaoSchema),
  termoGlossario: z.string().optional(),
}) satisfies z.ZodType<Risco>

export const STATUS_ANALISE = ['pendente', 'em_lote', 'concluida', 'falhou'] as const
export type StatusAnalise = (typeof STATUS_ANALISE)[number]

export interface Analise {
  id: string
  imovelId: string | null // null quando é upload (F8)
  documentoIds: string[]
  campos: CamposAnalise // objeto com as chaves da tabela acima
  riscos: Risco[]
  resumo: string // 3–5 frases em português simples, sem recomendação de compra
  versaoPrompt: string
  modelos: string[]
  custoUsd: number
  status: 'pendente' | 'em_lote' | 'concluida' | 'falhou'
  criadaEm: string
  /**
   * Páginas que eram imagem e ficaram sem texto (flag `transcricao_llm` desligada; pedido #55). A
   * ficha avisa à parte, fora do resumo. Ausente ou vazio: todas as páginas foram lidas.
   */
  paginasSemTexto?: PaginasSemTexto[]
}

/** Páginas sem texto de um documento da análise (1-based). */
export interface PaginasSemTexto {
  documentoId: string
  tipo: TipoDocumento
  paginas: number[]
}
export const paginasSemTextoSchema = z.object({
  documentoId: z.string().min(1),
  tipo: tipoDocumentoSchema,
  paginas: z.array(z.number().int().positive()).min(1),
}) satisfies z.ZodType<PaginasSemTexto>

export const analiseSchema = z.object({
  id: z.string().min(1),
  imovelId: z.string().nullable(),
  documentoIds: z.array(z.string()),
  campos: camposAnaliseSchema,
  riscos: z.array(riscoSchema),
  resumo: z.string(),
  versaoPrompt: z.string(),
  modelos: z.array(z.string()),
  custoUsd: z.number().nonnegative(),
  status: z.enum(STATUS_ANALISE),
  criadaEm: z.string(),
  paginasSemTexto: z.array(paginasSemTextoSchema).optional(),
})

// Revisão de campo e lotes -------------------------------------------------------------------------

/**
 * Por que um campo foi para a fila do especialista (`campo_revisao.motivo`, analise.md §4–5). A B
 * grava; o painel (I3) mostra em português.
 */
export const MOTIVOS_REVISAO = [
  'valor_fora_do_trecho', // número, data ou R$ não aparece no trecho citado, nem depois do Sonnet
  'sem_citacao', // valor diferente de `nao_informado` sem citação
  'fora_do_enum', // valor categórico fora das opções
  'divergencia_jev', // Jev discorda (ou fica abaixo do limiar) mesmo depois do Sonnet
  'outro',
] as const
export type MotivoRevisao = (typeof MOTIVOS_REVISAO)[number]

/** Etapa de um lote da Batch API (`lote_analise.etapa`): extração (Haiku) ou riscos e resumo (Sonnet). */
export const ETAPAS_DO_LOTE = ['extracao', 'riscos'] as const
export type EtapaDoLote = (typeof ETAPAS_DO_LOTE)[number]

export const STATUS_LOTE = ['montando', 'enviado', 'concluido', 'falhou'] as const
export type StatusLote = (typeof STATUS_LOTE)[number]

/**
 * Máximo de pedidos num lote da Batch API. A API aceita muito mais, mas o consumidor monta o pedido
 * inteiro (texto dos documentos de cada análise) na memória do Worker (128 MB): em 14/12/2026 um lote
 * de 400 estourou a memória (`exceededMemory`) cinco vezes e foi para as mortas. 25 deixa folga larga.
 */
export const MAXIMO_DE_PEDIDOS_POR_LOTE = 25

/** Campos todos `nao_informado`, sem citação: ponto de partida do parser e dos testes. */
export function camposVazios(origem: CampoExtraido<unknown>['origem'] = 'regra'): CamposAnalise {
  return Object.fromEntries(
    CHAVES_CAMPO.map((chave) => [
      chave,
      { valor: null, status: 'nao_informado', citacoes: [], origem },
    ]),
  ) as unknown as CamposAnalise
}
