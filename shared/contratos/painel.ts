// Painel interno (F13, frente I3; preparo da fatia 5, pedido #82): pedidos e respostas das rotas
// `/api/interno/*` de premissas, regras de modalidade, glossário, convites e lista de espera, flags,
// custos, métricas e reprocessamento. Toda rota confere o papel (D35, operacao.md §5): especialista
// ou fundador; flags e convites em massa só fundador. Fonte única: mudar aqui é tarefa serial.
import { z } from 'zod'
import { regraModalidadeSchema, termoGlossarioSchema } from './conteudo'
import { CHAVES_FLAG, type ChaveFlag } from './flags'
import type { OperacaoDeIa, ProvedorDeIa } from './ia'
import { CHAVE_REFORMA_PADRAO, CHAVES_PREMISSA, NIVEIS_REFORMA } from './regras'

// Premissas ---------------------------------------------------------------------------------------

/** Chaves editáveis da tabela `premissa`: as numéricas de `ChavePremissa` e `reforma_padrao`. */
export const CHAVES_EDITAVEIS_DE_PREMISSA = [...CHAVES_PREMISSA, CHAVE_REFORMA_PADRAO] as const
export type ChaveEditavelDePremissa = (typeof CHAVES_EDITAVEIS_DE_PREMISSA)[number]

/** Uma linha de `premissa` como o painel mostra. `valor` é texto (número ou nível de reforma). */
export interface PremissaEditavel {
  chave: ChaveEditavelDePremissa
  valor: string
  descricao: string
  fonte: string
  atualizadoPor: string | null
  atualizadoEm: string
}

/**
 * `PUT /api/interno/premissas/:chave`. `valor` numérico finito (em `reforma_padrao`, um nível de
 * reforma sem `nenhuma`); `fonte` diz de onde veio o número novo (docs/premissas.md). Depois de gravar,
 * a rota enfileira `compatibilidade` de todos os perfis (`perfisParaRecalcular`).
 */
export const pedidoDePremissaSchema = z
  .object({
    valor: z.union([z.number().finite(), z.string().trim().min(1).max(40)]),
    fonte: z.string().trim().min(1).max(500).optional(),
    descricao: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
export type PedidoDePremissa = z.infer<typeof pedidoDePremissaSchema>

/** O valor serve para a chave? Devolve o texto a gravar ou `null`. */
export function valorDePremissaValido(
  chave: ChaveEditavelDePremissa,
  valor: number | string,
): string | null {
  if (chave === CHAVE_REFORMA_PADRAO) {
    const nivel = String(valor).trim()
    return (NIVEIS_REFORMA as readonly string[]).includes(nivel) && nivel !== 'nenhuma'
      ? nivel
      : null
  }
  // Nenhuma premissa é negativa (alíquotas, custos em centavos, meses, pesos, fatores). Texto só em
  // decimal simples: `Number()` aceitaria "0x10", "1e3" e " " (= 0). A faixa de cada chave (ex.:
  // alíquota até 1) é decisão do fundador (pedido #89).
  if (typeof valor === 'string' && !/^\d+([.,]\d+)?$/.test(valor.trim())) return null
  const numero = typeof valor === 'number' ? valor : Number(valor.trim().replace(',', '.'))
  return Number.isFinite(numero) && numero >= 0 && numero <= MAXIMO_DE_PREMISSA
    ? String(numero)
    : null
}

/** Teto de sanidade de qualquer premissa numérica (R$ 10 bilhões em centavos). */
export const MAXIMO_DE_PREMISSA = 1e12

// Regras de modalidade e glossário ---------------------------------------------------------------

/** `PUT /api/interno/regras-modalidade/:modalidade`. Revisor e data vêm da sessão. */
export const pedidoDeRegraModalidadeSchema = regraModalidadeSchema
  .pick({ textoMd: true, citacaoFonte: true })
  .strict()
export type PedidoDeRegraModalidade = z.infer<typeof pedidoDeRegraModalidadeSchema>

/** `PUT /api/interno/glossario/:chave` (a chave do caminho tem de bater com a do corpo). */
export const pedidoDeTermoSchema = termoGlossarioSchema.strict()
export type PedidoDeTermo = z.infer<typeof pedidoDeTermoSchema>

// Convites e lista de espera ---------------------------------------------------------------------

export const SITUACOES_NA_LISTA = ['aguardando', 'convidado', 'cadastrado'] as const
export type SituacaoNaLista = (typeof SITUACOES_NA_LISTA)[number]

/** Uma inscrição da lista de espera no painel (ordem: mais antiga primeiro, D30). */
export interface InscricaoNaLista {
  id: string
  email: string
  criadoEm: string
  aceiteVersao: string
  convidadoEm: string | null
  situacao: SituacaoNaLista
}

/** Um convite no painel. */
export interface ConviteDoPainel {
  id: string
  email: string | null
  criadoPor: string | null
  usadoEm: string | null
  /** Quem se cadastrou com o convite (id), se já usou. */
  usadoPor: string | null
}

export interface ResumoDosConvites {
  inscritos: number
  aguardando: number
  convites: number
  convitesUsados: number
}

/** Máximo de e-mails num `POST /api/interno/convites`. Mais de um é "em massa": só fundador. */
export const MAXIMO_DE_CONVITES_POR_PEDIDO = 50

/** `POST /api/interno/convites`: chama `convidar()` (frente H) para cada e-mail. */
export const pedidoDeConvitesSchema = z
  .object({
    emails: z.array(z.string().trim().min(3).max(254)).min(1).max(MAXIMO_DE_CONVITES_POR_PEDIDO),
  })
  .strict()
export type PedidoDeConvites = z.infer<typeof pedidoDeConvitesSchema>

/** Paginação por cursor (id do último item) das listas do painel. */
export const paginaDoPainelSchema = z.object({
  depoisDe: z.string().min(1).max(64).optional(),
  limite: z.coerce.number().int().min(1).max(200).default(50),
})

// Flags -----------------------------------------------------------------------------------------

/** `PUT /api/interno/flags/:chave` (só fundador; `gravarFlag` de `shared/flags`). */
export const pedidoDeFlagSchema = z
  .object({
    ligada: z.boolean(),
    escopo: z
      .object({ usuarioIds: z.array(z.string().min(1)).max(500).optional() })
      .strict()
      .nullable()
      .optional(),
  })
  .strict()
export type PedidoDeFlag = z.infer<typeof pedidoDeFlagSchema>

export function ehChaveFlag(valor: unknown): valor is ChaveFlag {
  return typeof valor === 'string' && (CHAVES_FLAG as readonly string[]).includes(valor)
}

// Custos de IA ----------------------------------------------------------------------------------

/** Período do painel de custos e métricas: dias de São Paulo `AAAA-MM-DD`, inclusive. */
export const periodoDoPainelSchema = z
  .object({ de: z.iso.date(), ate: z.iso.date() })
  .refine((p) => p.de <= p.ate, { message: 'de depois de ate' })
export type PeriodoDoPainel = z.infer<typeof periodoDoPainelSchema>

export interface CustosDeIa {
  periodo: PeriodoDoPainel
  totalUsd: number
  chamadas: number
  /** Um item por dia de São Paulo com custo (dias sem chamada não aparecem). */
  porDia: { dia: string; usd: number; chamadas: number }[]
  porOperacao: { operacao: OperacaoDeIa; usd: number; chamadas: number }[]
  porModelo: { provedor: ProvedorDeIa; modelo: string; usd: number; chamadas: number }[]
  /** Parte do total que veio da Batch API. */
  emLoteUsd: number
}

// Métricas (PRD 7.3) ----------------------------------------------------------------------------

/** Uma métrica: `valor` = numerador / denominador (`null` sem denominador ou ainda sem dado: M1). */
export interface Metrica {
  valor: number | null
  numerador: number
  denominador: number
  /** Meta do PRD 7.3 (fração ou número), para o painel pintar; `null` quando depende do M1. */
  meta: number | null
  /** `minimo`: bom quando valor ≥ meta; `maximo`: bom quando valor ≤ meta. */
  sentido: 'minimo' | 'maximo'
}

export interface MetricasDoPainel {
  periodo: PeriodoDoPainel
  /** Cadastros do período que criaram perfil e abriram ≥ 3 fichas nas 24 h após o cadastro. */
  ativacao: Metrica
  /** Perfis criados no período cujo dono abriu ≥ 1 ficha "cabe" nas 24 h seguintes. */
  momentoAha: Metrica
  /** Fichas abertas por usuário ativo (≥ 1 evento) por semana, no período. */
  northStar: Metrica
  /**
   * Campos que a IA não verificou (`nao_verificado`, ou `corrigido` depois pelo especialista, que só
   * revisa campo não verificado) / campos das análises do catálogo concluídas no período.
   */
  qualidadeIa: Metrica
  /** Correções do especialista no período / campos extraídos nas análises do período. */
  correcoes: Metrica
  /** US$ de IA do período / usuários ativos. Sem meta no M0 (o PRD diz ≤ 10% da receita: M1). */
  custoIaPorUsuarioUsd: Metrica
  /** M1 (iscas, pagamento): sempre `null` no M0. */
  conversaoIsca: Metrica
  conversaoPago: Metrica
  retencao: Metrica
}

// Reprocessar análises --------------------------------------------------------------------------

/**
 * `POST /api/interno/reprocessar`: enfileira `analise` (modo `lote`) dos imóveis escolhidos.
 * - `falhas`: imóveis ativos cuja última análise falhou nos últimos `dias`;
 * - `versao_antiga`: imóveis ativos cuja análise vigente é de outra versão do prompt (`VERSAO_PROMPT`);
 * - `imoveis`: a lista dada (até 90: limite de variáveis do D1).
 * O consumidor da fila (B) não repete análise concluída na mesma versão (`analiseExistente`):
 * reprocessar na mesma versão não gasta IA de novo.
 */
export const pedidoDeReprocessarSchema = z.discriminatedUnion('alvo', [
  z
    .object({ alvo: z.literal('falhas'), dias: z.number().int().min(1).max(90).default(7) })
    .strict(),
  z.object({ alvo: z.literal('versao_antiga') }).strict(),
  z
    .object({ alvo: z.literal('imoveis'), imovelIds: z.array(z.string().min(1)).min(1).max(90) })
    .strict(),
])
export type PedidoDeReprocessar = z.infer<typeof pedidoDeReprocessarSchema>

/** Resposta: quantos imóveis entraram na fila (`proximo` = cursor, se houver mais). */
export interface ResultadoDoReprocessar {
  enfileirados: number
  proximo: string | null
}
