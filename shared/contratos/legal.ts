// Textos legais (D12, frente G; operacao.md §4; preparo da fatia 5, pedido #82). A G escreve
// `docs/legal/documentos.json` (um item por documento) e o valida com `documentosLegaisSchema`; a I1
// importa o JSON nas páginas `/termos` e `/privacidade` (o aviso e a LIA entram na de privacidade ou
// como seções). JSON e não `.md` porque web, motor e testes importam JSON sem configuração de bundler.
// Quando a versão da política de privacidade mudar, `VERSAO_ACEITE_LISTA` (./aceite) muda junto.
// Fonte única: mudar aqui é tarefa serial.
import { z } from 'zod'

/**
 * Quem oferece o serviço (decisão do fundador, 14/12/2026; dados do cadastro público do CNPJ).
 * Os textos legais citam os mesmos valores; o e-mail é o de contato e o do encarregado.
 */
export const EMPRESA = {
  nome: 'Marct Tecnologia',
  cnpj: '63.940.273/0001-36',
} as const
export const EMAIL_DE_CONTATO = 'privacidade@marct.co'

export const DOCUMENTOS_LEGAIS = ['termos', 'privacidade', 'aviso', 'lia'] as const
export type ChaveDocumentoLegal = (typeof DOCUMENTOS_LEGAIS)[number]

/** Página pública de cada documento (o aviso e a LIA moram na página da privacidade). */
export const PAGINA_DO_DOCUMENTO_LEGAL: Record<ChaveDocumentoLegal, '/termos' | '/privacidade'> = {
  termos: '/termos',
  privacidade: '/privacidade',
  aviso: '/termos',
  lia: '/privacidade',
}

export interface DocumentoLegal {
  chave: ChaveDocumentoLegal
  titulo: string
  /** Data da versão (`AAAA-MM-DD`). A da `privacidade` é a `VERSAO_ACEITE_LISTA`. */
  versao: string
  /** Texto em markdown (GFM), português simples. */
  textoMd: string
}

export const documentoLegalSchema = z
  .object({
    chave: z.enum(DOCUMENTOS_LEGAIS),
    titulo: z.string().trim().min(1).max(120),
    versao: z.iso.date(),
    textoMd: z.string().trim().min(1),
  })
  .strict() satisfies z.ZodType<DocumentoLegal>

/** `docs/legal/documentos.json`: os quatro documentos, cada um uma vez. */
export const documentosLegaisSchema = z
  .array(documentoLegalSchema)
  .refine(
    (docs) =>
      docs.length === DOCUMENTOS_LEGAIS.length &&
      DOCUMENTOS_LEGAIS.every((chave) => docs.some((doc) => doc.chave === chave)),
    { message: 'um item para cada documento legal, sem repetir' },
  )
