// Corpo de erro das rotas da web e cota de um recurso (preparo da fatia 4). Fonte única para quem
// responde (B: `/api/uploads`, `/api/analises/:id/chat`, `/api/imoveis/:id/chat`; I2: favoritos e
// comparação) e para a tela que lê o código e mostra o estado certo (interface.md §2: "cota
// esgotada", "arquivo inválido ou grande", "link inacessível"). Mudar aqui é tarefa serial.
import { z } from 'zod'

/** Situação da cota de um recurso (`shared/cotas`: `situacaoDaCota` devolve isto e o plano). */
export interface CotaDoRecurso {
  limite: number
  usados: number
  restantes: number
}
export const cotaDoRecursoSchema = z.object({
  limite: z.number().int().nonnegative(),
  usados: z.number().int().nonnegative(),
  restantes: z.number().int().nonnegative(),
}) satisfies z.ZodType<CotaDoRecurso>

/**
 * Códigos de erro que a tela precisa distinguir. O texto para a pessoa vai em `erro` (português
 * simples); o código decide o estado da tela.
 */
export const CODIGOS_DE_ERRO = [
  'cota_esgotada', // a cota do plano no período acabou (traz `cota`)
  'limite_de_taxa', // rate limit (operacao.md §5): tente de novo em instantes
  'nao_encontrado', // não existe ou não é do usuário (mesma resposta nos dois casos)
  'pedido_invalido', // corpo ou parâmetro fora do schema (traz `detalhes`)
  // Upload (F8; operacao.md §5)
  'arquivo_invalido', // não é PDF (magic number)
  'arquivo_grande', // acima de TAMANHO_MAXIMO_DO_UPLOAD
  'paginas_demais', // acima de PAGINAS_MAXIMAS_DO_UPLOAD
  'link_invalido', // não é https, tem credenciais ou aponta para IP
  'link_inacessivel', // o link não respondeu com um PDF
  'sem_declaracao', // faltou declarar o direito de usar o arquivo (PRD §4, F8)
  // Favoritos e comparação (F10)
  'limite_de_favoritos', // plano com teto de favoritos (Grátis: 5)
  'comparacao_indisponivel', // plano sem comparação (LIMITES[plano].comparacao = 0)
  // Chat (F14)
  'sem_documentos', // o imóvel ou a análise não tem documento com texto pronto
] as const
export type CodigoDeErro = (typeof CODIGOS_DE_ERRO)[number]

/** Status HTTP de cada código: quem responde e quem lê usam o mesmo mapa. */
export const STATUS_DO_ERRO: Record<CodigoDeErro, number> = {
  cota_esgotada: 403,
  limite_de_taxa: 429,
  nao_encontrado: 404,
  pedido_invalido: 400,
  arquivo_invalido: 415,
  arquivo_grande: 413,
  paginas_demais: 413,
  link_invalido: 400,
  link_inacessivel: 422,
  sem_declaracao: 400,
  limite_de_favoritos: 403,
  comparacao_indisponivel: 403,
  sem_documentos: 409,
}

/**
 * Corpo JSON de erro. Compatível com o `{ erro, detalhes }` que as rotas da I2 já devolvem
 * (`src/componentes/app/servidor/http.ts`): `codigo` e `cota` são acréscimos.
 */
export interface ErroDaApi {
  erro: string
  codigo?: CodigoDeErro
  detalhes?: Record<string, string>
  cota?: CotaDoRecurso
}
export const erroDaApiSchema = z.object({
  erro: z.string().min(1),
  codigo: z.enum(CODIGOS_DE_ERRO).optional(),
  detalhes: z.record(z.string(), z.string()).optional(),
  cota: cotaDoRecursoSchema.optional(),
}) satisfies z.ZodType<ErroDaApi>
