// Rotas da frente I2 (/api/perfis, /api/feed, /api/imoveis) contra o D1 do Miniflare, com dados
// sintéticos. Cada rota tem o seu cenário de isolamento entre usuários (AGENTS.md regra 8).
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { avaliarCompatibilidadeFalsa } from '@shared/regras'
import { indexarNaBusca } from '@shared/db/busca'
import { doUsuario, entreUsuarios, global } from '@shared/db/dono'
import { ajusteUsuario, imovel, perfilFinanceiro, rastreioEvento } from '@shared/db/schema'
import { criarUsuarioDeTeste, testarIsolamento } from '@shared/db/testes/isolamento'
import { carregarFicha } from './ficha'
import { criarPerfil } from './perfis'
import {
  ajustesRota,
  apagarPerfilRota,
  criarPerfilRota,
  editarPerfilRota,
  feedRota,
  fichaRota,
  listarPerfisRota,
  obterPerfilRota,
} from './rotas'
import { comId, criarImovel, ENTRADA_BASICA, gravarCompat, pedido, sessaoDe } from './testes/semear'

const d1 = env.DB

async function corpo<T = Record<string, unknown>>(resposta: Response): Promise<T> {
  return (await resposta.json()) as T
}

describe('/api/perfis', () => {
  it('cria o perfil do onboarding com os padrões, cifrado, e pede o recálculo', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'onb')
    const { sessao, enviados } = sessaoDe(usuario)
    const resposta = await criarPerfilRota(
      pedido('/api/perfis', 'POST', ENTRADA_BASICA),
      sessao,
      {},
    )
    expect(resposta.status).toBe(201)
    const { perfil } = await corpo<{ perfil: Record<string, unknown> }>(resposta)
    expect(perfil).toMatchObject({
      nome: 'Revender',
      objetivo: 'revender',
      dinheiroDisponivelCentavos: 5_000_000,
      usaFinanciamento: false,
      cidades: [{ uf: 'SP', cidade: 'São Paulo' }],
      aceitaOcupado: true,
      aceitaReforma: 'media',
      margemAlvo: 0.2,
    })
    expect(perfil).not.toHaveProperty('usuarioId')
    expect(enviados).toEqual([{ perfilId: perfil.id }])
    const linha = await doUsuario(d1, usuario).primeiro(perfilFinanceiro)
    expect(linha?.dadosCifrados).toMatch(/^v1\./)
    expect(linha?.dadosCifrados).not.toContain('5000000')
    const eventos = await doUsuario(d1, usuario).selecionar(rastreioEvento)
    expect(eventos.map((e) => e.nome)).toContain('perfil_criado')
  })

  it('valida os passos: zero, acima de R$ 2 milhões e financiamento sem renda', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'val')
    const { sessao } = sessaoDe(usuario)
    const casos = [
      [{ ...ENTRADA_BASICA, dinheiroDisponivelCentavos: 0 }, 'Digite um valor acima de zero'],
      [
        { ...ENTRADA_BASICA, dinheiroDisponivelCentavos: 350_000_000 },
        'Por enquanto calculamos até R$ 2 milhões',
      ],
      [{ ...ENTRADA_BASICA, financiamento: 'sim' }, 'Digite sua renda mensal'],
    ] as const
    for (const [entrada, mensagem] of casos) {
      const resposta = await criarPerfilRota(pedido('/api/perfis', 'POST', entrada), sessao, {})
      expect(resposta.status).toBe(400)
      expect((await corpo<{ erro: string }>(resposta)).erro).toContain(mensagem)
    }
    expect(await doUsuario(d1, usuario).contar(perfilFinanceiro)).toBe(0)
  })

  it('financiamento com renda e FGTS fica guardado; "ainda não sei" conta só o dinheiro', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'fin')
    const { sessao } = sessaoDe(usuario)
    const comFinanciamento = await corpo<{ perfil: Record<string, unknown> }>(
      await criarPerfilRota(
        pedido('/api/perfis', 'POST', {
          ...ENTRADA_BASICA,
          financiamento: 'sim',
          rendaMensalCentavos: 800_000,
          fgtsCentavos: 2_000_000,
          bairros: ['Mooca', 'Mooca', 'Tatuapé'],
        }),
        sessao,
        {},
      ),
    )
    expect(comFinanciamento.perfil).toMatchObject({
      usaFinanciamento: true,
      rendaMensalCentavos: 800_000,
      usaFgts: true,
      fgtsCentavos: 2_000_000,
      cidades: [{ uf: 'SP', cidade: 'São Paulo', bairros: ['Mooca', 'Tatuapé'] }],
    })
    const id = comFinanciamento.perfil.id as string
    const editado = await corpo<{ perfil: Record<string, unknown> }>(
      await editarPerfilRota(
        pedido(`/api/perfis/${id}`, 'PUT', { ...ENTRADA_BASICA, financiamento: 'nao_sei' }),
        sessao,
        comId(id),
      ),
    )
    expect(editado.perfil).toMatchObject({ usaFinanciamento: false, usaFgts: false })
    expect(editado.perfil).not.toHaveProperty('rendaMensalCentavos')
  })

  it('respeita a cota de perfis do plano (beta: Investidor, 3 perfis)', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'cota')
    const { sessao } = sessaoDe(usuario)
    for (let i = 0; i < 3; i++) {
      const r = await criarPerfilRota(pedido('/api/perfis', 'POST', ENTRADA_BASICA), sessao, {})
      expect(r.status).toBe(201)
    }
    const quarto = await criarPerfilRota(pedido('/api/perfis', 'POST', ENTRADA_BASICA), sessao, {})
    expect(quarto.status).toBe(409)
    const lista = await corpo<{ perfis: { nome: string }[]; limite: number }>(
      await listarPerfisRota(pedido('/api/perfis'), sessao, {}),
    )
    expect(lista.limite).toBe(3)
    expect(lista.perfis.map((p) => p.nome)).toEqual(['Revender', 'Revender 2', 'Revender 3'])
  })

  it('edita mantendo o que o onboarding não pergunta e não apaga o único perfil', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'edit')
    const { sessao, enviados } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, {
      ...ENTRADA_BASICA,
      bairros: [],
      aceitaOcupado: false,
      tipos: ['casa'],
    })
    const resposta = await editarPerfilRota(
      pedido(`/api/perfis/${perfil.id}`, 'PUT', {
        ...ENTRADA_BASICA,
        objetivo: 'alugar',
        dinheiroDisponivelCentavos: 9_000_000,
      }),
      sessao,
      comId(perfil.id),
    )
    expect(resposta.status).toBe(200)
    const obtido = await corpo<{ perfil: Record<string, unknown> }>(
      await obterPerfilRota(pedido(`/api/perfis/${perfil.id}`), sessao, comId(perfil.id)),
    )
    expect(obtido.perfil).toMatchObject({
      objetivo: 'alugar',
      dinheiroDisponivelCentavos: 9_000_000,
      aceitaOcupado: false,
      tipos: ['casa'],
    })
    expect(enviados).toHaveLength(2)
    const apagar = await apagarPerfilRota(pedido('/', 'DELETE'), sessao, comId(perfil.id))
    expect(apagar.status).toBe(409)
    const outro = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    expect((await apagarPerfilRota(pedido('/', 'DELETE'), sessao, comId(outro.id))).status).toBe(
      200,
    )
  })
})

describe('/api/feed', () => {
  it('conta por resultado, ordena pela folga, pagina e tira os encerrados', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'feed')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const caro = await criarImovel(d1, { bairro: 'Vila Mariana' })
    const barato = await criarImovel(d1, { bairro: 'Jaçanã', tipo: 'casa', lat: null })
    const apertado = await criarImovel(d1)
    const encerrado = await criarImovel(d1, { status: 'encerrado' })
    await gravarCompat(d1, perfil.id, caro, 'cabe', 4_100_000, 90)
    await gravarCompat(d1, perfil.id, barato, 'cabe', 3_000_000, 60)
    await gravarCompat(d1, perfil.id, apertado, 'apertado', 5_000_000)
    await gravarCompat(d1, perfil.id, encerrado, 'nao_cabe', 1_000_000)

    const feed = await corpo<{
      estado: string
      contagens: Record<string, number>
      itens: { id: string; titulo: string; semCoordenada: boolean; motivo: { texto: string } }[]
    }>(await feedRota(pedido('/api/feed'), sessao, {}))
    expect(feed.estado).toBe('pronto')
    expect(feed.contagens).toEqual({ cabe: 2, apertado: 1, nao_cabe: 0 })
    expect(feed.itens.map((i) => i.id)).toEqual([barato, caro])
    expect(feed.itens[0]).toMatchObject({ titulo: 'Casa, 2 quartos', semCoordenada: true })
    expect(feed.itens[0]!.motivo.texto).toBe('Motivo de cabe')

    const porNota = await corpo<{ itens: { id: string }[] }>(
      await feedRota(pedido('/api/feed?ordem=nota'), sessao, {}),
    )
    expect(porNota.itens.map((i) => i.id)).toEqual([caro, barato])

    const soCasas = await corpo<{ contagens: Record<string, number> }>(
      await feedRota(pedido('/api/feed?tipo=casa'), sessao, {}),
    )
    expect(soCasas.contagens).toEqual({ cabe: 1, apertado: 0, nao_cabe: 0 })

    const apertados = await corpo<{ itens: { id: string; faltaCentavos: number }[] }>(
      await feedRota(pedido('/api/feed?resultado=apertado'), sessao, {}),
    )
    // Precisa de R$ 50 mil com R$ 50 mil e reserva de 10%: faltam R$ 5.555,56.
    expect(apertados.itens).toEqual([
      expect.objectContaining({ id: apertado, faltaCentavos: 555_556 }),
    ])
  })

  it('busca por bairro cruza a busca textual com a compatibilidade', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'busca')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const jacana = await criarImovel(d1, { bairro: 'Jaçanã' })
    const mooca = await criarImovel(d1, { bairro: 'Mooca' })
    await indexarNaBusca(d1, [
      { imovelId: jacana, bairro: 'Jaçanã', cidade: 'São Paulo' },
      { imovelId: mooca, bairro: 'Mooca', cidade: 'São Paulo' },
    ])
    await gravarCompat(d1, perfil.id, jacana, 'cabe', 3_000_000)
    await gravarCompat(d1, perfil.id, mooca, 'cabe', 3_000_000)
    const feed = await corpo<{ itens: { id: string }[]; contagens: Record<string, number> }>(
      await feedRota(pedido('/api/feed?busca=jacana'), sessao, {}),
    )
    expect(feed.itens.map((i) => i.id)).toEqual([jacana])
    expect(feed.contagens.cabe).toBe(1)
    const nada = await corpo<{ itens: unknown[]; estado: string }>(
      await feedRota(pedido('/api/feed?busca=inexistente'), sessao, {}),
    )
    expect(nada).toMatchObject({ itens: [], estado: 'pronto' })
  })

  it('nenhum "cabe": mostra os 3 mais perto de caber', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'perto')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const valores = [9_000_000, 6_000_000, 7_000_000, 8_000_000]
    const ids = []
    for (const valor of valores) {
      const id = await criarImovel(d1)
      ids.push(id)
      await gravarCompat(d1, perfil.id, id, valor < 7_000_000 ? 'apertado' : 'nao_cabe', valor)
    }
    const feed = await corpo<{ itens: unknown[]; maisProximos: { id: string }[] }>(
      await feedRota(pedido('/api/feed'), sessao, {}),
    )
    expect(feed.itens).toEqual([])
    expect(feed.maisProximos.map((i) => i.id)).toEqual([ids[1], ids[2], ids[3]])
  })

  it('perfil sem nada calculado: "calculando" se há imóvel na cidade, senão catálogo vazio', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'calc')
    const { sessao } = sessaoDe(usuario)
    await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    // Os imóveis dos testes anteriores (mesmo D1 no arquivo) saem do catálogo ativo.
    await global(d1).atualizar(imovel, { status: 'encerrado' }, eq(imovel.status, 'ativo'))
    const vazio = await corpo<{ estado: string }>(await feedRota(pedido('/api/feed'), sessao, {}))
    expect(vazio.estado).toBe('catalogo_vazio')
    await criarImovel(d1)
    const calculando = await corpo<{ estado: string }>(
      await feedRota(pedido('/api/feed'), sessao, {}),
    )
    expect(calculando.estado).toBe('calculando')
  })

  it('sem perfil responde 409 (a tela leva ao onboarding)', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'semperfil')
    const { sessao } = sessaoDe(usuario)
    expect((await feedRota(pedido('/api/feed'), sessao, {})).status).toBe(409)
  })
})

describe('/api/imoveis/:id', () => {
  it('ficha calculada pelas regras com e sem ajuste ("era R$ …")', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'ficha')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const id = await criarImovel(d1, { quartos: 3 })
    const regras = {
      avaliarCompatibilidade: avaliarCompatibilidadeFalsa,
      lanceMaximo: () => ({ lanceCentavos: null, motivo: 'nem o lance mínimo atinge sua margem' }),
    }
    const semAjuste = await carregarFicha(sessao, id, perfil, new Date(), regras)
    expect(semAjuste.imovel).toMatchObject({
      titulo: 'Apartamento, 3 quartos',
      nomeModalidade: 'Venda direta',
    })
    expect(semAjuste.calculo).toMatchObject({ origem: 'calculado', padrao: null })
    expect(semAjuste.calculo?.lanceMaximo).toEqual({
      lanceCentavos: null,
      motivo: 'nem o lance mínimo atinge sua margem',
      aviso: null,
    })
    expect(semAjuste.analise).toMatchObject({ estado: 'sem_analise', temEdital: false })

    await doUsuario(d1, usuario).inserir(ajusteUsuario, {
      imovelId: id,
      chave: 'nivelReforma',
      valor: '"leve"',
    })
    const comAjuste = await carregarFicha(sessao, id, perfil, new Date(), regras)
    expect(comAjuste.ajustes).toEqual({ nivelReforma: 'leve' })
    expect(comAjuste.calculo?.padrao).not.toBeNull()
  })

  it('sem as regras prontas, a ficha usa o que o motor gravou (o mesmo número do feed)', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'gravado')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const id = await criarImovel(d1)
    await gravarCompat(d1, perfil.id, id, 'cabe', 4_100_000)
    const regrasQueFalham = {
      avaliarCompatibilidade: () => {
        throw new Error('não implementado')
      },
      lanceMaximo: () => ({ lanceCentavos: null }),
    }
    const ficha = await carregarFicha(sessao, id, perfil, new Date(), regrasQueFalham)
    expect(ficha.calculo).toMatchObject({ origem: 'gravado', resultado: 'cabe' })
    expect(ficha.calculo?.financeiro.dinheiroNecessarioCentavos).toBe(4_100_000)
  })

  it('imóvel inexistente: 404', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'inex')
    const { sessao } = sessaoDe(usuario)
    await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const resposta = await fichaRota(pedido('/api/imoveis/imv_x'), sessao, comId('imv_x'))
    expect(resposta.status).toBe(404)
  })

  it('PUT /ajustes troca o conjunto, volta ao padrão com {} e registra ajuste_feito', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'ajuste')
    const { sessao, enviados } = sessaoDe(usuario)
    await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const id = await criarImovel(d1)
    enviados.length = 0
    const caminho = `/api/imoveis/${id}/ajustes`
    const r1 = await ajustesRota(
      pedido(caminho, 'PUT', { ajustes: { nivelReforma: 'leve', lanceCentavos: 21_000_000 } }),
      sessao,
      comId(id),
    )
    expect(r1.status).toBe(200)
    expect((await corpo<{ ajustes: unknown }>(r1)).ajustes).toEqual({
      nivelReforma: 'leve',
      lanceCentavos: 21_000_000,
    })
    const invalido = await ajustesRota(
      pedido(caminho, 'PUT', { ajustes: { nivelReforma: 'luxo' } }),
      sessao,
      comId(id),
    )
    expect(invalido.status).toBe(400)
    const r2 = await ajustesRota(pedido(caminho, 'PUT', { ajustes: {} }), sessao, comId(id))
    expect((await corpo<{ ajustes: unknown }>(r2)).ajustes).toEqual({})
    expect(await doUsuario(d1, usuario).contar(ajusteUsuario)).toBe(0)
    const eventos = await doUsuario(d1, usuario).selecionar(
      rastreioEvento,
      eq(rastreioEvento.nome, 'ajuste_feito'),
    )
    expect(eventos).toHaveLength(2)
    // Cada troca de ajuste devolve o imóvel ao job de compatibilidade (o feed lê o que ele grava).
    expect(enviados).toEqual([{ imovelId: id }, { imovelId: id }])
  })
})

// ---- Isolamento entre usuários, uma tentativa por rota ------------------------------------------

interface DadosDeA {
  perfilId: string
  imovelId: string
}

async function semearA(_d1: typeof d1, usuarioA: string): Promise<DadosDeA> {
  const { sessao } = sessaoDe(usuarioA)
  const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: ['Mooca'] })
  const imovelId = await criarImovel(d1)
  await gravarCompat(d1, perfil.id, imovelId, 'cabe', 4_000_000)
  await doUsuario(d1, usuarioA).inserir(ajusteUsuario, {
    imovelId,
    chave: 'nivelReforma',
    valor: '"pesada"',
  })
  return { perfilId: perfil.id, imovelId }
}

/** Status de erro vira "nada"; sucesso devolve o corpo (que precisa estar vazio para passar). */
async function soSeDeu(resposta: Response, campo?: string): Promise<unknown> {
  if (resposta.status >= 400) return null
  const dados = await corpo(resposta)
  return campo ? dados[campo] : dados
}

testarIsolamento<DadosDeA>('rotas do app (I2)', {
  semear: semearA,
  tentativas: {
    'listar os perfis de A (GET /api/perfis)': async (_d1, b) =>
      soSeDeu(await listarPerfisRota(pedido('/api/perfis'), sessaoDe(b).sessao, {}), 'perfis'),
    'ler o perfil de A (GET /api/perfis/:id)': async (_d1, b, a) =>
      soSeDeu(await obterPerfilRota(pedido('/'), sessaoDe(b).sessao, comId(a.perfilId))),
    'editar o perfil de A (PUT /api/perfis/:id)': async (_d1, b, a) =>
      soSeDeu(
        await editarPerfilRota(
          pedido('/', 'PUT', { ...ENTRADA_BASICA, dinheiroDisponivelCentavos: 1 }),
          sessaoDe(b).sessao,
          comId(a.perfilId),
        ),
      ),
    'apagar o perfil de A (DELETE /api/perfis/:id)': async (_d1, b, a) => {
      const { sessao } = sessaoDe(b)
      await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
      await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
      return soSeDeu(await apagarPerfilRota(pedido('/', 'DELETE'), sessao, comId(a.perfilId)))
    },
    'ver o feed do perfil de A (GET /api/feed?perfil=)': async (_d1, b, a) =>
      soSeDeu(await feedRota(pedido(`/api/feed?perfil=${a.perfilId}`), sessaoDe(b).sessao, {})),
    'ver a compatibilidade de A pelo próprio feed (GET /api/feed)': async (_d1, b) => {
      const { sessao } = sessaoDe(b)
      await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
      const feed = (await soSeDeu(await feedRota(pedido('/api/feed'), sessao, {}))) as {
        itens: unknown[]
      }
      return feed.itens
    },
    'abrir a ficha com o perfil de A (GET /api/imoveis/:id?perfil=)': async (_d1, b, a) =>
      soSeDeu(
        await fichaRota(
          pedido(`/api/imoveis/${a.imovelId}?perfil=${a.perfilId}`),
          sessaoDe(b).sessao,
          comId(a.imovelId),
        ),
      ),
    'ver os ajustes de A na mesma ficha (GET /api/imoveis/:id)': async (_d1, b, a) => {
      const { sessao } = sessaoDe(b)
      await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
      const ficha = (await soSeDeu(
        await fichaRota(pedido(`/api/imoveis/${a.imovelId}`), sessao, comId(a.imovelId)),
      )) as { ajustes: Record<string, unknown> }
      return ficha.ajustes
    },
    'mexer nos ajustes de A (PUT /api/imoveis/:id/ajustes)': async (_d1, b, a) => {
      const { sessao } = sessaoDe(b)
      await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
      await ajustesRota(
        pedido(`/api/imoveis/${a.imovelId}/ajustes`, 'PUT', { ajustes: {} }),
        sessao,
        comId(a.imovelId),
      )
      // B zerou os ajustes DELE; os de A seguem lá (o retrato confere) e B não os vê.
      const deA = await entreUsuarios(d1, 'teste: conferir ajustes de B').selecionar(
        ajusteUsuario,
        eq(ajusteUsuario.usuarioId, b),
      )
      return deA
    },
    'usar o perfil de A nos ajustes (PUT /api/imoveis/:id/ajustes?perfil=)': async (_d1, b, a) =>
      soSeDeu(
        await ajustesRota(
          pedido(`/api/imoveis/${a.imovelId}/ajustes?perfil=${a.perfilId}`, 'PUT', {
            ajustes: { nivelReforma: 'leve' },
          }),
          sessaoDe(b).sessao,
          comId(a.imovelId),
        ),
      ),
  },
})
