// Rotas de favoritos e comparação da frente I2 (/api/favoritos, /api/comparacao) contra o D1 do
// Miniflare, com dados sintéticos (D38). Cada rota tem a sua tentativa de isolamento entre usuários
// (AGENTS.md regra 8).
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { DadosDaComparacao, ListaDeFavoritos } from '@shared/contratos/favoritos'
import { novoId } from '@shared/contratos/ids'
import type { ErroDaApi } from '@shared/contratos/respostas'
import { doUsuario } from '@shared/db/dono'
import { favorito, rastreioEvento } from '@shared/db/schema'
import { criarUsuarioDeTeste, testarIsolamento } from '@shared/db/testes/isolamento'
import { gravarFlag } from '@shared/flags'
import { comparacaoRota, desfavoritarRota, favoritarRota, listarFavoritosRota } from './favoritos'
import { carregarFicha } from './ficha'
import { criarPerfil } from './perfis'
import { feedRota } from './rotas'
import { criarImovel, ENTRADA_BASICA, gravarCompat, pedido, sessaoDe } from './testes/semear'

const d1 = env.DB

async function corpo<T = Record<string, unknown>>(resposta: Response): Promise<T> {
  return (await resposta.json()) as T
}

/** Roda com o plano Grátis (beta fechado desligado) e devolve a flag como estava (ligada). */
async function noPlanoGratis(acao: () => Promise<void>): Promise<void> {
  await gravarFlag(d1, 'beta_fechado', { ligada: false }, 'usr_teste')
  try {
    await acao()
  } finally {
    await gravarFlag(d1, 'beta_fechado', { ligada: true, escopo: null }, 'usr_teste')
  }
}

const favoritar = (sessao: ReturnType<typeof sessaoDe>['sessao'], imovelId: string) =>
  favoritarRota(pedido('/api/favoritos', 'POST', { imovelId }), sessao, {})

describe('/api/favoritos', () => {
  it('favorita, é idempotente, lista e tira (pela URL e pelo corpo)', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'fav')
    const { sessao } = sessaoDe(usuario)
    const primeiro = await criarImovel(d1, { bairro: 'Mooca' })
    const segundo = await criarImovel(d1, { bairro: 'Tatuapé' })

    const r1 = await favoritar(sessao, primeiro)
    expect(r1.status).toBe(200)
    expect(await corpo(r1)).toEqual({ resultado: 'adicionado', total: 1 })
    expect(await corpo(await favoritar(sessao, primeiro))).toEqual({
      resultado: 'ja_era',
      total: 1,
    })
    expect(await corpo(await favoritar(sessao, segundo))).toEqual({
      resultado: 'adicionado',
      total: 2,
    })

    const lista = await corpo<ListaDeFavoritos>(
      await listarFavoritosRota(pedido('/api/favoritos'), sessao, {}),
    )
    // Beta fechado: todos são Investidor, sem teto de favoritos.
    expect(lista.limite).toBeNull()
    expect(lista.total).toBe(2)
    expect(lista.itens.map((item) => item.imovelId).sort()).toEqual([primeiro, segundo].sort())
    const doPrimeiro = lista.itens.find((item) => item.imovelId === primeiro)
    expect(doPrimeiro?.imovel).toMatchObject({ id: primeiro, bairro: 'Mooca' })
    expect(doPrimeiro?.linkOficial).toBe('https://exemplo.invalid/imovel')
    expect(doPrimeiro?.endereco).toMatch(/^Rua Sintética/)

    const pagina2 = await corpo<ListaDeFavoritos>(
      await listarFavoritosRota(pedido('/api/favoritos?deslocamento=1'), sessao, {}),
    )
    expect(pagina2.itens).toHaveLength(1)
    expect(pagina2.total).toBe(2)

    const tirar = (caminho: string, corpoDoPedido?: unknown) =>
      desfavoritarRota(pedido(caminho, 'DELETE', corpoDoPedido), sessao, {})
    expect(await corpo(await tirar(`/api/favoritos?imovelId=${primeiro}`))).toEqual({
      removido: true,
    })
    expect(await corpo(await tirar(`/api/favoritos?imovelId=${primeiro}`))).toEqual({
      removido: false,
    })
    expect(await corpo(await tirar('/api/favoritos', { imovelId: segundo }))).toEqual({
      removido: true,
    })
    expect(await doUsuario(d1, usuario).contar(favorito)).toBe(0)
  })

  it('registra "favorito_adicionado" só quando grava', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'rastreio')
    const { sessao } = sessaoDe(usuario)
    const imovelId = await criarImovel(d1)
    await favoritar(sessao, imovelId)
    await favoritar(sessao, imovelId)
    const eventos = await doUsuario(d1, usuario).selecionar(
      rastreioEvento,
      eq(rastreioEvento.nome, 'favorito_adicionado'),
    )
    expect(eventos).toHaveLength(1)
    expect(eventos[0]?.props).toEqual({ imovelId })
  })

  it('pedido inválido → 400 pedido_invalido; imóvel fora do catálogo → 404 nao_encontrado', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'inv')
    const { sessao } = sessaoDe(usuario)

    const invalido = await favoritar(sessao, 'nao-e-um-id')
    expect(invalido.status).toBe(400)
    expect(await corpo<ErroDaApi>(invalido)).toMatchObject({ codigo: 'pedido_invalido' })

    const semCorpo = await favoritarRota(
      new Request('http://localhost:3000/api/favoritos', { method: 'POST', body: '{' }),
      sessao,
      {},
    )
    expect(semCorpo.status).toBe(400)
    expect(await corpo<ErroDaApi>(semCorpo)).toMatchObject({ codigo: 'pedido_invalido' })

    const inexistente = await favoritar(sessao, novoId('imv'))
    expect(inexistente.status).toBe(404)
    expect(await corpo<ErroDaApi>(inexistente)).toMatchObject({ codigo: 'nao_encontrado' })

    const tirarInvalido = await desfavoritarRota(
      pedido('/api/favoritos?imovelId=xyz', 'DELETE'),
      sessao,
      {},
    )
    expect(tirarInvalido.status).toBe(400)

    const paginaInvalida = await listarFavoritosRota(
      pedido('/api/favoritos?deslocamento=-3'),
      sessao,
      {},
    )
    expect(paginaInvalida.status).toBe(400)
    expect(await doUsuario(d1, usuario).contar(favorito)).toBe(0)
  })

  it('corpo acima de 64 KiB → 413, sem favoritar (pedido #91, P5)', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'fav413')
    const { sessao } = sessaoDe(usuario)
    const imovelId = await criarImovel(d1, { bairro: 'Mooca' })
    const resposta = await favoritarRota(
      pedido('/api/favoritos', 'POST', { imovelId, lixo: 'a'.repeat(70 * 1024) }),
      sessao,
      {},
    )
    expect(resposta.status).toBe(413)
    expect(await doUsuario(d1, usuario).contar(favorito)).toBe(0)
  })

  it('no plano Grátis, o 6º favorito esbarra no teto (403 limite_de_favoritos)', async () => {
    await noPlanoGratis(async () => {
      const usuario = await criarUsuarioDeTeste(d1, 'gratis')
      const { sessao } = sessaoDe(usuario)
      const ids: string[] = []
      for (let i = 0; i < 6; i++) ids.push(await criarImovel(d1))
      for (const id of ids.slice(0, 5)) {
        expect((await corpo(await favoritar(sessao, id))).resultado).toBe('adicionado')
      }
      const sexto = await favoritar(sessao, ids[5]!)
      expect(sexto.status).toBe(403)
      const erro = await corpo<ErroDaApi>(sexto)
      expect(erro.codigo).toBe('limite_de_favoritos')
      expect(erro.erro).toContain('até 5 favoritos')
      expect(erro.erro).not.toMatch(/compre|recomendamos/i)

      // Já favoritado continua idempotente mesmo no teto.
      expect(await corpo(await favoritar(sessao, ids[0]!))).toEqual({
        resultado: 'ja_era',
        total: 5,
      })
      const lista = await corpo<ListaDeFavoritos>(
        await listarFavoritosRota(pedido('/api/favoritos'), sessao, {}),
      )
      expect(lista).toMatchObject({ total: 5, limite: 5 })

      // Tirando um, cabe outro.
      await desfavoritarRota(pedido(`/api/favoritos?imovelId=${ids[0]}`, 'DELETE'), sessao, {})
      expect((await corpo(await favoritar(sessao, ids[5]!))).resultado).toBe('adicionado')
    })
  })

  it('o feed e a ficha marcam o coração dos favoritos', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'coracao')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const favoritado = await criarImovel(d1)
    const outro = await criarImovel(d1)
    await gravarCompat(d1, perfil.id, favoritado, 'cabe', 3_000_000)
    await gravarCompat(d1, perfil.id, outro, 'cabe', 3_500_000)
    await favoritar(sessao, favoritado)

    const feed = await corpo<{ itens: { id: string; favorito: boolean }[] }>(
      await feedRota(pedido('/api/feed'), sessao, {}),
    )
    const porId = new Map(feed.itens.map((item) => [item.id, item.favorito]))
    expect(porId.get(favoritado)).toBe(true)
    expect(porId.get(outro)).toBe(false)

    expect((await carregarFicha(sessao, favoritado, perfil)).favorito).toBe(true)
    expect((await carregarFicha(sessao, outro, perfil)).favorito).toBe(false)
  })
})

describe('/api/comparacao', () => {
  it('junta os imóveis na ordem pedida, com a compatibilidade do primeiro perfil', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'cmp')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const a = await criarImovel(d1, { bairro: 'Mooca' })
    const b = await criarImovel(d1, { bairro: 'Penha', status: 'encerrado' })
    const fora = novoId('imv')
    await gravarCompat(d1, perfil.id, a, 'cabe', 3_000_000)
    await favoritar(sessao, b)

    const resposta = await comparacaoRota(
      pedido(`/api/comparacao?ids=${b},${a},${fora},${a}`),
      sessao,
      {},
    )
    expect(resposta.status).toBe(200)
    const dados = await corpo<DadosDaComparacao>(resposta)
    expect(dados.perfilId).toBe(perfil.id)
    expect(dados.itens.map((item) => item.imovel.id)).toEqual([b, a])
    expect(dados.naoEncontrados).toEqual([fora])
    const [itemB, itemA] = dados.itens
    expect(itemB).toMatchObject({ favorito: true, compatibilidade: null, analise: null })
    expect(itemB?.imovel.status).toBe('encerrado')
    expect(itemA?.favorito).toBe(false)
    expect(itemA?.compatibilidade).toMatchObject({
      resultado: 'cabe',
      financeiro: { dinheiroNecessarioCentavos: 3_000_000 },
    })

    const eventos = await doUsuario(d1, usuario).selecionar(
      rastreioEvento,
      eq(rastreioEvento.nome, 'comparacao_aberta'),
    )
    expect(eventos.map((evento) => evento.props)).toEqual([{ quantos: 2 }])
  })

  it('usa o perfil pedido; perfil que não é seu → 404', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'cmp-perfil')
    const { sessao } = sessaoDe(usuario)
    await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const segundo = await criarPerfil(sessao, { ...ENTRADA_BASICA, objetivo: 'morar', bairros: [] })
    const imovelId = await criarImovel(d1)
    await gravarCompat(d1, segundo.id, imovelId, 'apertado', 6_000_000)

    const dados = await corpo<DadosDaComparacao>(
      await comparacaoRota(
        pedido(`/api/comparacao?ids=${imovelId}&perfil=${segundo.id}`),
        sessao,
        {},
      ),
    )
    expect(dados.perfilId).toBe(segundo.id)
    expect(dados.itens[0]?.compatibilidade?.resultado).toBe('apertado')

    const outraPessoa = await criarUsuarioDeTeste(d1, 'cmp-outra')
    const perfilAlheio = await criarPerfil(sessaoDe(outraPessoa).sessao, {
      ...ENTRADA_BASICA,
      bairros: [],
    })
    const alheio = await comparacaoRota(
      pedido(`/api/comparacao?ids=${imovelId}&perfil=${perfilAlheio.id}`),
      sessao,
      {},
    )
    expect(alheio.status).toBe(404)
    expect(await corpo<ErroDaApi>(alheio)).toMatchObject({ codigo: 'nao_encontrado' })
  })

  it('sem perfil, compara só o catálogo (perfilId nulo)', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'cmp-sem')
    const imovelId = await criarImovel(d1)
    const dados = await corpo<DadosDaComparacao>(
      await comparacaoRota(pedido(`/api/comparacao?ids=${imovelId}`), sessaoDe(usuario).sessao, {}),
    )
    expect(dados.perfilId).toBeNull()
    expect(dados.itens[0]).toMatchObject({ compatibilidade: null, favorito: false })
  })

  it('valida os ids: nenhum, mais de 4 ou fora do formato → 400 pedido_invalido', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'cmp-val')
    const { sessao } = sessaoDe(usuario)
    const cinco = Array.from({ length: 5 }, () => novoId('imv')).join(',')
    for (const consulta of ['', '?ids=', `?ids=${cinco}`, '?ids=abc', '?ids=imv_x&perfil=zzz']) {
      const resposta = await comparacaoRota(pedido(`/api/comparacao${consulta}`), sessao, {})
      expect(resposta.status, consulta).toBe(400)
      expect(await corpo<ErroDaApi>(resposta)).toMatchObject({ codigo: 'pedido_invalido' })
    }
  })

  it('plano sem comparação (Grátis) → 403 comparacao_indisponivel', async () => {
    await noPlanoGratis(async () => {
      const usuario = await criarUsuarioDeTeste(d1, 'cmp-gratis')
      const imovelId = await criarImovel(d1)
      const resposta = await comparacaoRota(
        pedido(`/api/comparacao?ids=${imovelId}`),
        sessaoDe(usuario).sessao,
        {},
      )
      expect(resposta.status).toBe(403)
      expect(await corpo<ErroDaApi>(resposta)).toMatchObject({ codigo: 'comparacao_indisponivel' })
    })
  })
})

// ---- Isolamento entre usuários, uma tentativa por rota ------------------------------------------

interface DadosDeA {
  perfilId: string
  imovelId: string
}

async function semearA(_d1: typeof d1, usuarioA: string): Promise<DadosDeA> {
  const { sessao } = sessaoDe(usuarioA)
  const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
  const imovelId = await criarImovel(d1)
  await gravarCompat(d1, perfil.id, imovelId, 'cabe', 4_000_000)
  await favoritar(sessao, imovelId)
  return { perfilId: perfil.id, imovelId }
}

/** Status de erro vira "nada"; sucesso devolve o campo pedido (que precisa estar vazio). */
async function soSeDeu(resposta: Response, extrair: (dados: never) => unknown): Promise<unknown> {
  if (resposta.status >= 400) return null
  return extrair((await resposta.json()) as never)
}

testarIsolamento<DadosDeA>('favoritos e comparação (I2)', {
  semear: semearA,
  tentativas: {
    'listar os favoritos de A (GET /api/favoritos)': async (_d1, b) =>
      soSeDeu(
        await listarFavoritosRota(pedido('/api/favoritos'), sessaoDe(b).sessao, {}),
        (lista: ListaDeFavoritos) => [...lista.itens, ...(lista.total ? [lista.total] : [])],
      ),
    'tirar o favorito de A (DELETE /api/favoritos?imovelId=)': async (_d1, b, a) =>
      soSeDeu(
        await desfavoritarRota(
          pedido(`/api/favoritos?imovelId=${a.imovelId}`, 'DELETE'),
          sessaoDe(b).sessao,
          {},
        ),
        (dados: { removido: boolean }) => dados.removido,
      ),
    'ver na comparação que A favoritou (GET /api/comparacao)': async (_d1, b, a) =>
      soSeDeu(
        await comparacaoRota(pedido(`/api/comparacao?ids=${a.imovelId}`), sessaoDe(b).sessao, {}),
        (dados: DadosDaComparacao) =>
          dados.itens.filter((item) => item.favorito || item.compatibilidade),
      ),
    'comparar com o perfil de A (GET /api/comparacao?perfil=)': async (_d1, b, a) =>
      soSeDeu(
        await comparacaoRota(
          pedido(`/api/comparacao?ids=${a.imovelId}&perfil=${a.perfilId}`),
          sessaoDe(b).sessao,
          {},
        ),
        (dados: DadosDaComparacao) => dados,
      ),
    'ver o coração de A pelo próprio feed (GET /api/feed)': async (_d1, b, a) => {
      const { sessao } = sessaoDe(b)
      const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
      await gravarCompat(d1, perfil.id, a.imovelId, 'cabe', 4_000_000)
      return soSeDeu(
        await feedRota(pedido('/api/feed'), sessao, {}),
        (feed: { itens: { favorito: boolean }[] }) => feed.itens.filter((item) => item.favorito),
      )
    },
  },
})
