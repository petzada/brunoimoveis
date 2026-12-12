// Filas do motor (contratos.md §5). Cada fila tem uma mensagem tipada, um binding de produtor e
// um consumidor registrado em `motor/src/registro.ts`. Depois das tentativas (com backoff
// exponencial) a mensagem vai para a fila de mortas dela (`filaDeMortas`).
// Fonte única: mudar aqui é tarefa serial (inclusive os nomes, que estão nos dois wrangler.jsonc).
import { z } from 'zod'
import { fonteIdSchema, tipoDocumentoSchema, type FonteId, type TipoDocumento } from './dominio'
import { mensagemSaidaSchema, type MensagemSaida } from './portas'

/** Mensagem de cada fila. */
export interface MensagensDasFilas {
  /** cron 05:00 → coletor da fonte. */
  coleta: { fonte: FonteId }
  /** coletor (A) → baixa o PDF no R2, cria `documento` + `imovel_documento`. */
  documentos: { imovelId: string; tipo: TipoDocumento; url: string }
  /**
   * documentos / upload F8 → frente B: extrai o texto e analisa. `usuarioId`: dono dos documentos no
   * upload (F8, `imovelId` nulo), para ler pela camada com dono (pedido #58; uso real na fatia 4).
   */
  analise: {
    imovelId: string | null
    documentoIds: string[]
    modo: 'lote' | 'imediato'
    usuarioId?: string
  }
  /** cron a cada 30 min → envia e coleta lotes da Batch API. */
  lote_analise: { loteId: string }
  /** análise concluída → frente D: DataJud e dados de mercado. */
  enriquecer: { imovelId: string }
  /** imóvel sem coordenada depois do lote offline → frente A: fallback OpenCage. */
  geocodificar: { imovelId: string }
  /** imóvel novo/alterado ou perfil alterado → recalcula. */
  compatibilidade: { imovelId: string } | { perfilId: string }
  /** alertas, login, convites → `Notifier`. */
  notificar: MensagemSaida
}

export type NomeDaFila = keyof MensagensDasFilas
export type MensagemDaFila<F extends NomeDaFila> = MensagensDasFilas[F]

export const NOMES_DAS_FILAS = [
  'coleta',
  'documentos',
  'analise',
  'lote_analise',
  'enriquecer',
  'geocodificar',
  'compatibilidade',
  'notificar',
] as const satisfies readonly NomeDaFila[]

/** Nome da fila na Cloudflare (`wrangler queues`). */
export const FILA_NA_CLOUDFLARE: Record<NomeDaFila, string> = {
  coleta: 'leiloes-coleta',
  documentos: 'leiloes-documentos',
  analise: 'leiloes-analise',
  lote_analise: 'leiloes-lote-analise',
  enriquecer: 'leiloes-enriquecer',
  geocodificar: 'leiloes-geocodificar',
  compatibilidade: 'leiloes-compatibilidade',
  notificar: 'leiloes-notificar',
}

/**
 * Fila de mensagens mortas (DLQ) de cada fila: `leiloes-<fila>-mortas`. Uma por fila para o motor
 * saber de onde a mensagem veio. O motor consome todas, grava em `mensagem_morta` e alerta a equipe.
 */
export function filaDeMortas(fila: NomeDaFila): string {
  return `${FILA_NA_CLOUDFLARE[fila]}-mortas`
}

/** Qual fila (e se é a DLQ dela) pelo nome na Cloudflare; `null` se não for nossa. */
export function filaPeloNomeNaCloudflare(
  nome: string,
): { fila: NomeDaFila; morta: boolean } | null {
  for (const fila of NOMES_DAS_FILAS) {
    if (FILA_NA_CLOUDFLARE[fila] === nome) return { fila, morta: false }
    if (filaDeMortas(fila) === nome) return { fila, morta: true }
  }
  return null
}

/** Binding do produtor de cada fila (nos dois Workers). */
export const BINDING_DA_FILA = {
  coleta: 'FILA_COLETA',
  documentos: 'FILA_DOCUMENTOS',
  analise: 'FILA_ANALISE',
  lote_analise: 'FILA_LOTE_ANALISE',
  enriquecer: 'FILA_ENRIQUECER',
  geocodificar: 'FILA_GEOCODIFICAR',
  compatibilidade: 'FILA_COMPATIBILIDADE',
  notificar: 'FILA_NOTIFICAR',
} as const satisfies Record<NomeDaFila, string>

/** Tentativas antes de ir para a DLQ (igual em todos os consumidores do motor/wrangler.jsonc). */
export const TENTATIVAS_DA_FILA = 5

/** Atraso antes de entregar de novo: 30 s, 1 min, 2 min... até 15 min (padrão do Garimpo). */
export function atrasoDaNovaTentativa(tentativas: number): number {
  return Math.min(900, 30 * 2 ** Math.max(0, tentativas - 1))
}

/** Validação das mensagens (o consumidor descarta para a DLQ o que não casar). */
export const SCHEMAS_DAS_FILAS = {
  coleta: z.object({ fonte: fonteIdSchema }),
  documentos: z.object({ imovelId: z.string().min(1), tipo: tipoDocumentoSchema, url: z.url() }),
  analise: z
    .object({
      imovelId: z.string().min(1).nullable(),
      documentoIds: z.array(z.string().min(1)).min(1),
      modo: z.enum(['lote', 'imediato']),
      usuarioId: z.string().min(1).optional(),
    })
    .refine((m) => m.imovelId !== null || m.usuarioId !== undefined, {
      message: 'análise de upload (imovelId nulo) precisa do usuarioId',
    }),
  lote_analise: z.object({ loteId: z.string().min(1) }),
  enriquecer: z.object({ imovelId: z.string().min(1) }),
  geocodificar: z.object({ imovelId: z.string().min(1) }),
  compatibilidade: z.union([
    z.object({ imovelId: z.string().min(1) }),
    z.object({ perfilId: z.string().min(1) }),
  ]),
  notificar: mensagemSaidaSchema,
} satisfies { [F in NomeDaFila]: z.ZodType<MensagensDasFilas[F]> }
