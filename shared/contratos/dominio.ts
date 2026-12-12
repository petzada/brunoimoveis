// Tipos de domínio compartilhados (contratos.md §2). Fonte única: mudar aqui é tarefa serial.
// Convenções: dinheiro em centavos (inteiro), áreas em m², percentuais como fração (0.05 = 5%),
// datas em ISO 8601 (UTC).
import { z } from 'zod'

export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const // prettier-ignore

/** Como no contrato: as UFs conhecidas + `string` (a validação fica no Zod). */
export type Uf = (typeof UFS)[number] | (string & {})
export const ufSchema = z.string().regex(/^[A-Z]{2}$/, 'UF com duas letras maiúsculas')

export const FONTES = ['caixa', 'mega', 'frazao', 'upload'] as const
export type FonteId = (typeof FONTES)[number]
export const fonteIdSchema = z.enum(FONTES)
/** Fontes que têm coletor (o `upload` é a F8). */
export const FONTES_COLETADAS = ['caixa', 'mega', 'frazao'] as const satisfies readonly FonteId[]
export type FonteColetada = (typeof FONTES_COLETADAS)[number]

export const MODALIDADES = [
  'leilao_sfi', // Caixa: Leilão SFI - Edital Único
  'licitacao_aberta', // Caixa
  'venda_direta_online', // Caixa
  'venda_online', // Caixa
  'leilao_1_praca', // leiloeiros: 1º leilão (Lei 9.514)
  'leilao_2_praca', // leiloeiros: 2º leilão
  'leilao_judicial', // só via F8
  'outra',
] as const
export type Modalidade = (typeof MODALIDADES)[number]
export const modalidadeSchema = z.enum(MODALIDADES)

export const TIPOS_IMOVEL = [
  'apartamento',
  'casa',
  'terreno',
  'comercial',
  'rural',
  'outro',
] as const
export type TipoImovel = (typeof TIPOS_IMOVEL)[number]
export const tipoImovelSchema = z.enum(TIPOS_IMOVEL)

export const STATUS_IMOVEL = ['ativo', 'encerrado', 'suspenso'] as const
export type StatusImovel = (typeof STATUS_IMOVEL)[number]
export const statusImovelSchema = z.enum(STATUS_IMOVEL)

export const TIPOS_DOCUMENTO = ['edital', 'matricula', 'regras_modalidade', 'outro'] as const
export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number]
export const tipoDocumentoSchema = z.enum(TIPOS_DOCUMENTO)

export const NATUREZAS = ['extrajudicial', 'judicial', 'desconhecida'] as const
export type Natureza = (typeof NATUREZAS)[number]
export const naturezaSchema = z.enum(NATUREZAS)

const centavos = z.number().int().nonnegative()
const dataIso = z.iso.datetime({ offset: true }).or(z.iso.date())

/** Saída de um coletor, antes de normalizar. */
export interface ImovelBruto {
  fonte: FonteId
  chaveFonte: string // Caixa: ID de 13 dígitos; Mega: "x132103"; Frazão: "44724"
  uf: Uf
  cidade: string
  bairro?: string
  endereco: string
  cep?: string
  descricao?: string // texto livre da fonte
  modalidade: Modalidade
  precoCentavos?: number // lance mínimo atual
  avaliacaoCentavos?: number
  descontoFracao?: number
  aceitaFinanciamento?: boolean
  dataLeilao1?: string
  dataLeilao2?: string
  comitente?: string // banco credor
  leiloeiro?: string
  linkOficial: string
  documentos: { tipo: TipoDocumento; url: string }[]
  fotos: string[] // URLs de origem (D11)
  natureza: 'extrajudicial' | 'judicial' | 'desconhecida'
}

export const imovelBrutoSchema = z.object({
  fonte: fonteIdSchema,
  chaveFonte: z.string().min(1),
  uf: ufSchema,
  cidade: z.string().min(1),
  bairro: z.string().optional(),
  endereco: z.string(),
  cep: z.string().optional(),
  descricao: z.string().optional(),
  modalidade: modalidadeSchema,
  precoCentavos: centavos.optional(),
  avaliacaoCentavos: centavos.optional(),
  descontoFracao: z.number().min(0).max(1).optional(),
  aceitaFinanciamento: z.boolean().optional(),
  dataLeilao1: dataIso.optional(),
  dataLeilao2: dataIso.optional(),
  comitente: z.string().optional(),
  leiloeiro: z.string().optional(),
  linkOficial: z.url(),
  documentos: z.array(z.object({ tipo: tipoDocumentoSchema, url: z.url() })),
  fotos: z.array(z.url()),
  natureza: naturezaSchema,
}) satisfies z.ZodType<ImovelBruto>

// ---------------------------------------------------------------------------------------------
// Campo extraído com citação (D39)
// ---------------------------------------------------------------------------------------------

export const STATUS_CAMPO = [
  'verificado', // citação válida + valor no trecho (+ Jev ≥ limiar, se categórico)
  'nao_verificado', // divergência persistente → fila do especialista
  'nao_informado', // o documento não fala disso
  'corrigido', // corrigido pelo especialista
] as const
export type StatusCampo = (typeof STATUS_CAMPO)[number]
export const statusCampoSchema = z.enum(STATUS_CAMPO)

export interface Citacao {
  documentoId: string
  pagina: number // 1-based (índice do bloco de custom content + 1)
  trecho: string // cited_text da Citations API (com placeholders de PII, nunca o dado real)
}
export const citacaoSchema = z.object({
  documentoId: z.string().min(1),
  pagina: z.number().int().min(1),
  trecho: z.string(),
}) satisfies z.ZodType<Citacao>

export const ORIGENS_CAMPO = ['haiku', 'sonnet', 'regra', 'especialista', 'csv'] as const
export type OrigemCampo = (typeof ORIGENS_CAMPO)[number]

export interface CampoExtraido<T> {
  valor: T | null
  status: StatusCampo
  citacoes: Citacao[]
  origem: 'haiku' | 'sonnet' | 'regra' | 'especialista' | 'csv'
  confiancaJev?: number // só campos categóricos
}

/** Schema Zod de um `CampoExtraido` com o valor validado por `valor`. */
export function campoExtraidoSchema<V extends z.ZodType>(valor: V) {
  return z.object({
    valor: valor.nullable(),
    status: statusCampoSchema,
    citacoes: z.array(citacaoSchema),
    origem: z.enum(ORIGENS_CAMPO),
    confiancaJev: z.number().min(0).max(1).optional(),
  })
}
