// Upload de edital (F8; analise.md §3 "F8 usa o modo imediato"; operacao.md §4–5; preparo da fatia
// 4). A frente B recebe (`POST /api/uploads`, `GET /api/analises/:id`) e a I2 mostra (`/analisar`,
// `/analises/[id]`). Fonte única: mudar aqui é tarefa serial.
//
// Fluxo: a rota valida (PDF, tamanho, link seguro, declaração, cota), grava o PDF em
// `chaveDoPdf(sha256)`, chama `registrarUpload` (`shared/db/uploads.ts`: documento do usuário +
// análise `pendente`) e enfileira `analise` com `{ imovelId: null, documentoIds, modo: 'imediato',
// usuarioId }`. A tela acompanha por `GET /api/analises/:id` (`SituacaoDoUpload`).
import { z } from 'zod'
import { analiseSchema, type Analise } from './analise'
import { tipoDocumentoSchema, type TipoDocumento } from './dominio'
import { DIA_MS } from './tempo'

/** Máximo de 30 MB por PDF (operacao.md §5; interface.md §2, "arquivo inválido ou grande"). */
export const TAMANHO_MAXIMO_DO_UPLOAD = 30 * 1024 * 1024
/** Máximo de páginas por PDF (operacao.md §5). */
export const PAGINAS_MAXIMAS_DO_UPLOAD = 300
/** Retenção dos uploads (operacao.md §4): 90 dias ou até o usuário apagar. */
export const DIAS_DE_RETENCAO_DO_UPLOAD = 90

/** `documento.apagar_em` de um upload feito (ou repetido) em `agora`. */
export function apagarUploadEm(agora: Date): string {
  return new Date(agora.getTime() + DIAS_DE_RETENCAO_DO_UPLOAD * DIA_MS).toISOString()
}

/** Começa com `%PDF-` (magic number; operacao.md §5: "só PDF, verificação do magic number"). */
export function ehPdf(conteudo: ArrayBuffer | Uint8Array): boolean {
  const bytes = conteudo instanceof Uint8Array ? conteudo : new Uint8Array(conteudo)
  const magico = [0x25, 0x50, 0x44, 0x46, 0x2d] // %PDF-
  return bytes.length >= magico.length && magico.every((byte, i) => bytes[i] === byte)
}

const IP_V4 = /^\d{1,3}(\.\d{1,3}){3}$/

/**
 * O link do edital, se for seguro de baixar (operacao.md §5: "links só https, sem IP privado"):
 * `https`, sem usuário/senha, porta padrão, nome de domínio com ponto (nada de IP literal,
 * `localhost` ou nome interno). O Worker da web roda com `global_fetch_strictly_public`, que barra
 * destino privado na resolução; quem baixa ainda segue redirecionamentos à mão
 * (`redirect: 'manual'`) e confere cada salto com esta função.
 */
export function linkDeEditalSeguro(texto: string): URL | null {
  let url: URL
  try {
    url = new URL(texto.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (url.username || url.password) return null
  if (url.port && url.port !== '443') return null
  // O ponto final do FQDN ("localhost.", "servidor.local.") não pode driblar as regras abaixo.
  const host = url.hostname.toLowerCase().replace(/\.+$/, '')
  if (host.startsWith('[') || IP_V4.test(host)) return null
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.localhost')) return null
  if (host.endsWith('.local') || host.endsWith('.internal')) return null
  return url
}

/**
 * Pedido de upload. Duas formas:
 * - `multipart/form-data` com o arquivo em `CAMPO_DO_ARQUIVO` e `declaraDireitoDeUso=true`;
 * - JSON `{ link, declaraDireitoDeUso: true }`.
 * A declaração é do PRD (fontes, F8): "o usuário declara que tem direito de usar o arquivo".
 */
export const CAMPO_DO_ARQUIVO = 'arquivo'
export const CAMPO_DA_DECLARACAO = 'declaraDireitoDeUso'

export interface PedidoDeUploadPorLink {
  link: string
  declaraDireitoDeUso: true
}
export const pedidoDeUploadPorLinkSchema = z.object({
  link: z
    .string()
    .max(2048)
    .refine((link) => linkDeEditalSeguro(link) !== null, 'Use um link https de um site público.'),
  declaraDireitoDeUso: z.literal(true, 'Confirme que você pode usar este edital.'),
}) satisfies z.ZodType<PedidoDeUploadPorLink, unknown>

/** Resposta do `POST /api/uploads` (contratos.md §7). */
export interface UploadAceito {
  analiseId: string
}

/**
 * Etapa mostrada em "processando (etapas)" (interface.md §2), derivada do documento e da análise:
 * - `lendo_documento`: o texto do PDF ainda não foi extraído (inclui a transcrição de escaneadas);
 * - `analisando`: texto pronto, análise rodando (extração, verificação, riscos);
 * - `concluida` / `falhou`.
 */
export const ETAPAS_DO_UPLOAD = ['lendo_documento', 'analisando', 'concluida', 'falhou'] as const
export type EtapaDoUpload = (typeof ETAPAS_DO_UPLOAD)[number]

/**
 * Por que o upload falhou (pedido #80), em código estável para a tela escolher a mensagem:
 * - `paginas_demais`: mais de `PAGINAS_MAXIMAS_DO_UPLOAD` páginas ("PDF com mais de 300 páginas");
 * - `sem_texto`: não deu para ler o texto do PDF (nem pela transcrição);
 * - `documento_ausente`: o arquivo do upload sumiu antes da análise;
 * - `analise`: qualquer outra falha da análise (detalhe interno nunca sai do servidor).
 * O motor grava `analise.erro` como `<motivo>: <detalhe>`; só o prefixo vira este código.
 */
export const MOTIVOS_DA_FALHA_DO_UPLOAD = [
  'paginas_demais',
  'sem_texto',
  'documento_ausente',
  'analise',
] as const
export type MotivoDaFalhaDoUpload = (typeof MOTIVOS_DA_FALHA_DO_UPLOAD)[number]

/**
 * O código do motivo a partir de `analise.erro` (`<motivo>: <detalhe>`). Prefixo desconhecido ou
 * erro vazio numa análise que falhou vira `analise`; o texto depois do prefixo é descartado.
 */
export function motivoDaFalhaDoUpload(erro: string | null | undefined): MotivoDaFalhaDoUpload {
  const prefixo = (erro ?? '').split(':')[0]?.trim() ?? ''
  return (MOTIVOS_DA_FALHA_DO_UPLOAD as readonly string[]).includes(prefixo)
    ? (prefixo as MotivoDaFalhaDoUpload)
    : 'analise'
}

export interface DocumentoDoUpload {
  id: string
  tipo: TipoDocumento
  paginas: number | null
  /** Páginas que vieram da transcrição (PDF escaneado: "demora mais"). Nulo até ler o texto. */
  paginasEscaneadas: number | null
  textoStatus: 'pendente' | 'pronto' | 'falhou'
  /** Link de onde veio (upload por link); nulo no arquivo. */
  urlOrigem: string | null
}

/** Resposta do `GET /api/analises/:id` (dono). */
export interface SituacaoDoUpload {
  analiseId: string
  etapa: EtapaDoUpload
  /** Por que falhou (só com `etapa = 'falhou'`; nulo nas demais). Nunca o texto interno do erro. */
  motivoDaFalha: MotivoDaFalhaDoUpload | null
  /** Algum documento tem página escaneada (estado "PDF escaneado (demora mais)"). */
  escaneado: boolean
  documentos: DocumentoDoUpload[]
  criadaEm: string
  concluidaEm: string | null
  /** A análise no formato do contrato, só quando `concluida`. */
  analise: Analise | null
  /** Quando os arquivos deste upload serão apagados (retenção de 90 dias). */
  apagarEm: string | null
}

export const situacaoDoUploadSchema = z.object({
  analiseId: z.string().min(1),
  etapa: z.enum(ETAPAS_DO_UPLOAD),
  motivoDaFalha: z.enum(MOTIVOS_DA_FALHA_DO_UPLOAD).nullable(),
  escaneado: z.boolean(),
  documentos: z.array(
    z.object({
      id: z.string().min(1),
      tipo: tipoDocumentoSchema,
      paginas: z.number().int().nonnegative().nullable(),
      paginasEscaneadas: z.number().int().nonnegative().nullable(),
      textoStatus: z.enum(['pendente', 'pronto', 'falhou']),
      urlOrigem: z.string().nullable(),
    }),
  ),
  criadaEm: z.string(),
  concluidaEm: z.string().nullable(),
  analise: analiseSchema.nullable(),
  apagarEm: z.string().nullable(),
}) satisfies z.ZodType<SituacaoDoUpload, unknown>

/** Item da lista de uploads do usuário (ex.: "suas análises" em `/analisar`). */
export interface ResumoDoUpload {
  analiseId: string
  status: Analise['status']
  criadaEm: string
  concluidaEm: string | null
  /** `campos.numero_edital.valor` da análise concluída, se houver (para identificar na lista). */
  numeroEdital: string | null
  /** Link de onde veio o primeiro documento (upload por link); nulo no arquivo. */
  urlOrigem: string | null
}
