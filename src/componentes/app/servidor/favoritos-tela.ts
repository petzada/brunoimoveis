// Tela /favoritos (F10; mockup aprovado fatia4-pergunte-upload-comparar, F1 a F3): os favoritos do
// usuário como cards do feed (números do perfil ativo, gravados pelo motor) e "o que mudou desde que
// salvou", lido de `imovel_evento` (preço, praça e status registrados pela coleta) depois de
// `favorito.criado_em`. Tudo pela camada com dono; o catálogo e os eventos são globais.
import 'server-only'
import { and, eq, gt, inArray } from 'drizzle-orm'
import { LIMITES } from '@shared/assinatura'
import type { PerfilFinanceiro } from '@shared/contratos/regras'
import { planoEfetivo } from '@shared/cotas'
import { contarFavoritos, favoritosDoUsuario } from '@shared/db/favoritos'
import { doUsuario, global } from '@shared/db/dono'
import { carregarPremissas } from '@shared/db/premissas'
import { compatibilidade, imovelEvento } from '@shared/db/schema'
import { diaMes, moedaCurta, tituloDoImovel } from '../formato'
import { cards, type CardDoFeed } from './feed'
import type { SessaoDoApp } from './http'

/** Uma mudança mostrada abaixo do card ("Preço caiu R$ 21 mil · agora cabe"). */
export interface MudancaDoFavorito {
  tipo: 'preco_caiu' | 'preco_subiu' | 'praca' | 'encerrado' | 'voltou'
  texto: string
}

export interface FavoritoNaTela {
  imovelId: string
  /** O card com os números do perfil ativo; nulo se o motor não calculou (ex.: encerrado). */
  card: CardDoFeed | null
  titulo: string
  bairro: string | null
  cidade: string
  encerrado: boolean
  semCoordenada: boolean
  /** Data em que deixou de estar ativo (o último evento de status), se encerrado. */
  encerradoEm: string | null
  mudancas: MudancaDoFavorito[]
}

export interface FavoritosNaTela {
  itens: FavoritoNaTela[]
  total: number
  /** Teto do plano (`null` = sem teto). */
  limite: number | null
  /** Quantos cabem no perfil ativo (para o vazio "Ver os N que cabem"). */
  cabemNoPerfil: number
}

const IDS_POR_INSTRUCAO = 90

type Preco = { precoCentavos?: number | null }
type Praca = { modalidade?: string; dataLeilao1?: string | null; dataLeilao2?: string | null }
type Status = { status?: string }

/** Lê os eventos depois de salvar e resume o que a pessoa precisa saber (o mais recente vale). */
export function mudancasDesdeQueSalvou(
  eventos: { tipo: string; antes: unknown; depois: unknown; em: string }[],
  resultadoAtual: CardDoFeed['resultado'] | null,
): MudancaDoFavorito[] {
  const ordenados = [...eventos].sort((a, b) => a.em.localeCompare(b.em))
  const mudancas: MudancaDoFavorito[] = []
  const precos = ordenados.filter((e) => e.tipo === 'preco')
  if (precos.length > 0) {
    const antes = (precos[0]!.antes as Preco | null)?.precoCentavos ?? null
    const depois = (precos.at(-1)!.depois as Preco | null)?.precoCentavos ?? null
    if (antes !== null && depois !== null && depois !== antes) {
      const diferenca = moedaCurta(Math.abs(antes - depois))
      if (depois < antes) {
        mudancas.push({
          tipo: 'preco_caiu',
          texto: `Preço caiu ${diferenca}${resultadoAtual === 'cabe' ? ' · agora cabe' : ''}`,
        })
      } else {
        mudancas.push({ tipo: 'preco_subiu', texto: `Preço subiu ${diferenca}` })
      }
    }
  }
  const praca = ordenados.filter((e) => e.tipo === 'praca').at(-1)
  if (praca) {
    const depois = (praca.depois ?? {}) as Praca
    const antes = (praca.antes ?? {}) as Praca
    if (depois.dataLeilao2 && antes.dataLeilao2 !== depois.dataLeilao2) {
      mudancas.push({
        tipo: 'praca',
        texto: `Foi para o 2º leilão · ${diaMes(depois.dataLeilao2)}`,
      })
    } else if (antes.modalidade !== depois.modalidade) {
      mudancas.push({ tipo: 'praca', texto: 'Mudou a forma de venda' })
    } else if (depois.dataLeilao1 && antes.dataLeilao1 !== depois.dataLeilao1) {
      mudancas.push({ tipo: 'praca', texto: `Nova data do leilão · ${diaMes(depois.dataLeilao1)}` })
    }
  }
  const status = ordenados.filter((e) => e.tipo === 'status').at(-1)
  if (status) {
    const depois = ((status.depois ?? {}) as Status).status
    if (depois === 'ativo') mudancas.push({ tipo: 'voltou', texto: 'Voltou a ser oferecido' })
  }
  return mudancas
}

export async function carregarFavoritos(
  sessao: SessaoDoApp,
  perfil: PerfilFinanceiro,
  agora: Date = new Date(),
): Promise<FavoritosNaTela> {
  const { DB } = sessao.ambiente
  const [favoritos, total, plano, premissas] = await Promise.all([
    favoritosDoUsuario(DB, sessao.usuarioId, { limite: 100 }),
    contarFavoritos(DB, sessao.usuarioId),
    planoEfetivo(DB, sessao.usuarioId),
    carregarPremissas(DB),
  ])
  const escopo = doUsuario(DB, sessao.usuarioId)
  const cabemNoPerfil = (
    await escopo.contarCompatibilidades(eq(compatibilidade.perfilId, perfil.id))
  ).cabe
  const ids = favoritos.map((f) => f.imovelId)
  if (ids.length === 0) {
    return { itens: [], total, limite: LIMITES[plano].favoritos, cabemNoPerfil }
  }

  const linhas = []
  const eventos: (typeof imovelEvento.$inferSelect)[] = []
  const desde = favoritos.reduce(
    (min, f) => (f.criadoEm < min ? f.criadoEm : min),
    favoritos[0]!.criadoEm,
  )
  for (let i = 0; i < ids.length; i += IDS_POR_INSTRUCAO) {
    const parte = ids.slice(i, i + IDS_POR_INSTRUCAO)
    linhas.push(
      ...(await escopo.paginaDeCompatibilidades(
        and(eq(compatibilidade.perfilId, perfil.id), inArray(compatibilidade.imovelId, parte)),
        { ordem: 'folga', limite: parte.length },
      )),
    )
    eventos.push(
      ...(await global(DB).selecionar(
        imovelEvento,
        and(inArray(imovelEvento.imovelId, parte), gt(imovelEvento.em, desde)),
      )),
    )
  }
  const porId = new Map(
    (await cards(sessao, perfil, linhas, premissas.numeros.reserva_seguranca, agora)).map((c) => [
      c.id,
      c,
    ]),
  )

  const itens = favoritos.map((favorito): FavoritoNaTela => {
    const { imovel } = favorito
    const ativo = imovel.status === 'ativo'
    const card = ativo ? (porId.get(favorito.imovelId) ?? null) : null
    const depois = eventos.filter(
      (e) => e.imovelId === favorito.imovelId && e.em > favorito.criadoEm,
    )
    const fim = eventos
      .filter((e) => e.imovelId === favorito.imovelId && e.tipo === 'status')
      .sort((a, b) => a.em.localeCompare(b.em))
      .at(-1)
    return {
      imovelId: favorito.imovelId,
      card,
      titulo: tituloDoImovel(imovel.tipo, imovel.quartos),
      bairro: imovel.bairro ?? null,
      cidade: imovel.cidade,
      encerrado: !ativo,
      semCoordenada: imovel.lat === undefined || imovel.lng === undefined,
      encerradoEm: !ativo && fim ? fim.em : null,
      mudancas: ativo ? mudancasDesdeQueSalvou(depois, card?.resultado ?? null) : [],
    }
  })
  // Ativos primeiro (na ordem de quando salvou), encerrados no fim.
  itens.sort((a, b) => Number(a.encerrado) - Number(b.encerrado))
  return { itens, total, limite: LIMITES[plano].favoritos, cabemNoPerfil }
}
