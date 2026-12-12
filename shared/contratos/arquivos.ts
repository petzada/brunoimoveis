// Objetos do R2 `leiloes` (contratos.md §4, "R2"). As chaves e o formato do texto extraído são
// contrato: a frente A grava os PDFs, a B grava os textos, a I2 serve o PDF da citação e a H apaga
// o que venceu. Fonte única: mudar aqui é tarefa serial.
import { z } from 'zod'

const SHA256 = /^[0-9a-f]{64}$/

function conferirSha256(sha256: string): string {
  if (!SHA256.test(sha256))
    throw new Error('sha256 inválido (64 caracteres hexadecimais, minúsculos)')
  return sha256
}

/** PDF original (edital, matrícula, upload). Privado. Endereçado pelo conteúdo. */
export function chaveDoPdf(sha256: string): string {
  return `pdfs/${conferirSha256(sha256)}.pdf`
}

/** Texto por página, já mascarado (`TextoDoDocumento`). Privado. */
export function chaveDoTexto(sha256: string): string {
  return `textos/${conferirSha256(sha256)}.json`
}

/** Foto redimensionada (D11, M1). Pública via CDN. `ordem` começa em 1. */
export function chaveDaFoto(imovelId: string, ordem: number): string {
  return `fotos/${imovelId}/${ordem}.webp`
}

/** `sha256` do conteúdo, em hexadecimal minúsculo (o mesmo das chaves acima e de `documento.sha256`). */
export async function sha256DoConteudo(conteudo: ArrayBuffer | Uint8Array): Promise<string> {
  const resumo = await crypto.subtle.digest('SHA-256', conteudo as BufferSource)
  return [...new Uint8Array(resumo)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Conteúdo de `textos/{sha256}.json` (analise.md §2). Grava a frente B (fila `analise`); leem a B
 * (extração, chat) e a I2 (contexto da citação).
 *
 * - `paginas[i]` é o texto da página `i + 1`, já com a PII trocada por placeholders (`[CPF_1]`).
 * - `escaneadas`: números (1-based) das páginas que vieram da transcrição.
 * - `mapaCifrado`: mapa placeholder → valor real, cifrado com AES-GCM (`CHAVE_CIFRA_PII`), em
 *   base64; `null` quando o texto não tinha PII. Nunca vai ao LLM nem à tela.
 */
export interface TextoDoDocumento {
  paginas: string[]
  escaneadas: number[]
  mapaCifrado: string | null
}

export const textoDoDocumentoSchema = z.object({
  paginas: z.array(z.string()),
  escaneadas: z.array(z.number().int().min(1)),
  mapaCifrado: z.string().min(1).nullable(),
}) satisfies z.ZodType<TextoDoDocumento>
