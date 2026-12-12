// Texto mascarado guardado no R2 (`textos/{sha256}.json`, contratos.md §3–4; analise.md §2). Uma só
// extração por PDF: quem extrai primeiro (o indexador de editais SFI da frente A, ou a fila `analise`
// da frente B) guarda o texto JÁ MASCARADO, e o outro reaproveita (pedido #64).
//
// O texto guardado é sempre o mascarado (`mascararPII`): o mapa placeholder → valor vai cifrado com
// `CHAVE_CIFRA_PII` e nunca volta ao LLM nem à tela.
import type { R2Bucket } from '@cloudflare/workers-types'
import { chaveDoTexto, textoDoDocumentoSchema, type TextoDoDocumento } from '../contratos/arquivos'
import { cifrarMapa, mascararPII } from './pii'
import { caracteresUteis, MINIMO_DE_CARACTERES, type PaginaDeTexto } from './texto'

export interface TextoGuardado {
  texto: TextoDoDocumento
  /** `textos/{sha256}.json`. */
  chave: string
  /** Para `documento.paginas` e `documento.paginas_escaneadas`. */
  paginas: number
  paginasEscaneadas: number
}

/** Mascara as páginas extraídas, cifra o mapa e grava `textos/{sha256}.json`. */
export async function guardarTexto(
  arquivos: Pick<R2Bucket, 'put'>,
  chaveCifraPii: string | undefined,
  sha256: string,
  paginas: PaginaDeTexto[],
): Promise<TextoGuardado> {
  const { paginas: mascaradas, mapa } = mascararPII(paginas.map((p) => p.texto))
  const texto = textoDoDocumentoSchema.parse({
    paginas: mascaradas,
    escaneadas: paginas.filter((p) => p.transcrita).map((p) => p.numero),
    mapaCifrado: await cifrarMapa(mapa, sha256, chaveCifraPii),
  } satisfies TextoDoDocumento)
  const chave = chaveDoTexto(sha256)
  await arquivos.put(chave, JSON.stringify(texto), {
    httpMetadata: { contentType: 'application/json' },
  })
  return {
    texto,
    chave,
    paginas: paginas.length,
    paginasEscaneadas: paginas.filter((p) => p.escaneada).length,
  }
}

/** O texto guardado de um PDF, se já existe e é válido; `null` se não existe. */
export async function lerTextoGuardado(
  arquivos: Pick<R2Bucket, 'get'>,
  sha256: string,
): Promise<TextoDoDocumento | null> {
  const objeto = await arquivos.get(chaveDoTexto(sha256))
  if (!objeto) return null
  const lido = textoDoDocumentoSchema.safeParse(await objeto.json())
  return lido.success ? lido.data : null
}

/**
 * Páginas escaneadas sem transcrição de um texto guardado: pouco texto e fora de `escaneadas` (as
 * que vieram da transcrição).
 */
export function paginasSemTextoDoGuardado(texto: {
  paginas: string[]
  escaneadas: number[]
}): number[] {
  return texto.paginas
    .map((pagina, i) => ({ numero: i + 1, pagina }))
    .filter(
      ({ numero, pagina }) =>
        caracteresUteis(pagina) < MINIMO_DE_CARACTERES && !texto.escaneadas.includes(numero),
    )
    .map(({ numero }) => numero)
}
