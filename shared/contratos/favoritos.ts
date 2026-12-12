// Favoritos e comparação (F10; PRD §5.2; interface.md §1–2; preparo da fatia 4). A I2 responde
// (`/api/favoritos`, `/api/comparacao`) e mostra (`/favoritos`, `/comparar`, coração na ficha e no
// card). Dados em `shared/db/favoritos.ts` e `shared/db/comparacao.ts`. Fonte única: mudar aqui é
// tarefa serial.
//
// Limites por plano em `LIMITES` (`shared/assinatura`): `favoritos` (Grátis 5; `null` = ilimitados)
// e `comparacao` (Investidor 4; 0 = sem comparação). No beta (`beta_fechado`), todos são Investidor.
import { z } from 'zod'
import { analiseSchema, type Analise } from './analise'
import { ehIdCom } from './ids'
import { compatibilidadeSchema, imovelSchema, type Compatibilidade, type Imovel } from './regras'

const idDeImovel = z.string().refine((id) => ehIdCom('imv', id), 'id de imóvel inválido')
const idDePerfil = z.string().refine((id) => ehIdCom('prf', id), 'id de perfil inválido')

// Favoritos ---------------------------------------------------------------------------------------

/** Corpo do `POST /api/favoritos` e do `DELETE /api/favoritos` (ou `?imovelId=` no DELETE). */
export interface PedidoDeFavorito {
  imovelId: string
}
export const pedidoDeFavoritoSchema = z.object({
  imovelId: idDeImovel,
}) satisfies z.ZodType<PedidoDeFavorito>

/**
 * Resultado de `adicionarFavorito` (idempotente):
 * - `adicionado`: gravou agora; `ja_era`: já estava nos favoritos (nada muda);
 * - `limite`: o plano tem teto e ele foi atingido (`codigo: 'limite_de_favoritos'`);
 * - `imovel_inexistente`: o id não é de um imóvel do catálogo (404).
 */
export const RESULTADOS_DO_FAVORITAR = [
  'adicionado',
  'ja_era',
  'limite',
  'imovel_inexistente',
] as const
export type ResultadoDoFavoritar = (typeof RESULTADOS_DO_FAVORITAR)[number]

/** Um favorito com o imóvel do catálogo (lista de `/favoritos`, mais recente primeiro). */
export interface FavoritoDoUsuario {
  imovelId: string
  criadoEm: string
  imovel: Imovel
  /** Endereço do catálogo (público, da fonte); nulo se a fonte não deu. */
  endereco: string | null
  linkOficial: string
}

/** Resposta do `GET /api/favoritos`. `limite` é o teto do plano (`null` = ilimitados). */
export interface ListaDeFavoritos {
  itens: FavoritoDoUsuario[]
  total: number
  limite: number | null
}

// Comparação --------------------------------------------------------------------------------------

/** Até 4 imóveis lado a lado (F10; interface.md §1 `/comparar`). */
export const MAXIMO_NA_COMPARACAO = 4

/**
 * Parâmetros do `GET /api/comparacao?ids=a,b,c,d&perfil=` (contratos.md §7). `ids`: 1 a 4 ids
 * distintos, separados por vírgula, na ordem da tela. `perfil`: opcional; sem ele, o primeiro perfil
 * do usuário (o mesmo padrão do feed).
 */
export interface PedidoDeComparacao {
  ids: string[]
  perfil?: string
}
export const pedidoDeComparacaoSchema = z.object({
  ids: z
    .string()
    .transform((texto) => [
      ...new Set(
        texto
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean),
      ),
    ])
    .pipe(
      z
        .array(idDeImovel)
        .min(1, 'Escolha pelo menos um imóvel.')
        .max(MAXIMO_NA_COMPARACAO, `Compare até ${MAXIMO_NA_COMPARACAO} imóveis.`),
    ),
  perfil: idDePerfil.optional(),
}) satisfies z.ZodType<PedidoDeComparacao, unknown>

/** Uma coluna da comparação: catálogo + análise + compatibilidade gravada do perfil escolhido. */
export interface ItemDaComparacao {
  imovel: Imovel
  endereco: string | null
  linkOficial: string
  /**
   * A compatibilidade gravada pelo motor para o perfil (os números do feed e do card). Nula se o
   * imóvel ainda não foi calculado para esse perfil. Ajustes do usuário naquele imóvel não entram
   * aqui (a ficha recalcula com eles).
   */
  compatibilidade: Compatibilidade | null
  /** A última análise concluída do imóvel (`imovel.analise_id`), ou nula. */
  analise: Analise | null
  favorito: boolean
}

/** Resposta do `GET /api/comparacao`. `naoEncontrados`: ids pedidos que não estão no catálogo. */
export interface DadosDaComparacao {
  perfilId: string | null
  itens: ItemDaComparacao[]
  naoEncontrados: string[]
}

export const dadosDaComparacaoSchema = z.object({
  perfilId: z.string().nullable(),
  itens: z.array(
    z.object({
      imovel: imovelSchema,
      endereco: z.string().nullable(),
      linkOficial: z.string(),
      compatibilidade: compatibilidadeSchema.nullable(),
      analise: analiseSchema.nullable(),
      favorito: z.boolean(),
    }),
  ),
  naoEncontrados: z.array(z.string()),
}) satisfies z.ZodType<DadosDaComparacao, unknown>
