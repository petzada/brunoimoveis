// Interfaces entre frentes (contratos.md §3). Fonte única: mudar aqui é tarefa serial.
// As funções puras da frente C (`calcularFinanceiro`, `avaliarCompatibilidade`, `lanceMaximo`)
// ficam em `shared/regras/index.ts`, com a entrada `EntradaRegras` de `./regras`.
import { z } from 'zod'
import type { Analise } from './analise'
import type { FonteId, ImovelBruto, TipoDocumento, Uf } from './dominio'

export interface Coletor {
  fonte: FonteId
  /** Lista tudo o que está ativo na fonte. Deve respeitar robots.txt e rate limit (coleta.md). */
  listar(ctx: ContextoColeta): AsyncIterable<ImovelBruto>
}
export interface ContextoColeta {
  fetch: (url: string, init?: RequestInit) => Promise<Response> // fetch com UA, rate limit e detecção de bloqueio
  agora: () => Date
  log: (evento: string, dados?: Record<string, unknown>) => void
}
/** 302 → perfdrive, 403, captcha: parar a fonte. */
export class BloqueioDetectado extends Error {
  constructor(mensagem = 'Bloqueio detectado na fonte') {
    super(mensagem)
    this.name = 'BloqueioDetectado'
  }
}

export interface Extrator {
  // frente B (análise)
  analisar(entrada: EntradaAnalise): Promise<Analise>
}
export interface EntradaAnalise {
  imovelId: string | null
  documentos: { id: string; tipo: TipoDocumento; paginas: string[] }[] // texto por página, já mascarado
  contexto: Partial<ImovelBruto> // dados do CSV/lote
  modo: 'lote' | 'imediato' // lote = Batch API; imediato = F8
}

/**
 * Transcrição das páginas escaneadas (analise.md §2): página com menos de 200 caracteres de texto
 * vira transcrição. Implementação da frente B (Claude Haiku); `extrairTexto` recebe um transcritor
 * opcional — sem ele, a página escaneada sai com o texto que o unpdf achou (`transcrita: false`).
 * O texto transcrito ainda não está mascarado: passa por `mascararPII` como o resto.
 */
export interface Transcritor {
  transcrever(entrada: {
    /** O PDF inteiro. */
    pdf: Uint8Array
    /** Páginas a transcrever (1-based). */
    paginas: number[]
  }): Promise<{ paginas: { numero: number; texto: string }[]; custoUsd: number }>
}

export interface VerificadorCategorico {
  // Jev (D39)
  verificar(
    campo: string,
    valor: string,
    opcoes: string[],
    trechos: string[],
  ): Promise<{ escolha: string; probabilidade: number }>
}

export const MODELOS_MENSAGEM = [
  'resumo_diario',
  'alerta_imediato',
  'resumo_semanal',
  'login',
  'convite',
  'lista_espera',
  'isca_a',
  'isca_b',
  'analise_pronta',
  // Conta (pedido #86): logo depois do `DELETE /api/conta` e quando a manutenção apaga a conta.
  'conta_exclusao_pedida',
  'conta_apagada',
] as const
export type ModeloMensagem = (typeof MODELOS_MENSAGEM)[number]

export interface Notifier {
  // D9
  canal: 'email' | 'whatsapp'
  enviar(msg: MensagemSaida): Promise<{ id: string; status: 'enviado' | 'falhou' | 'suprimido' }>
}
export interface MensagemSaida {
  destino: string // e-mail ou WhatsApp E.164
  modelo: ModeloMensagem // 'resumo_diario' | 'alerta_imediato' | 'resumo_semanal' | 'login' | 'convite' | 'lista_espera' | 'isca_a' | 'isca_b' | 'analise_pronta' | 'conta_exclusao_pedida' | 'conta_apagada'
  dados: Record<string, unknown>
  chaveIdempotencia: string
}
export const mensagemSaidaSchema = z.object({
  destino: z.string().min(3),
  modelo: z.enum(MODELOS_MENSAGEM),
  dados: z.record(z.string(), z.unknown()),
  chaveIdempotencia: z.string().min(1),
}) satisfies z.ZodType<MensagemSaida>

export interface Geocoder {
  // fallback online (OpenCage)
  geocodificar(
    endereco: string,
    cidade: string,
    uf: Uf,
  ): Promise<{ lat: number; lng: number; precisao: PrecisaoGeo } | null>
}
export const PRECISOES_GEO = ['numero', 'logradouro', 'cep', 'bairro', 'municipio'] as const
export type PrecisaoGeo = (typeof PRECISOES_GEO)[number]
