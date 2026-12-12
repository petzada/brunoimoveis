// Integração da fatia 3: o feed (compatibilidade gravada pelo job da frente H) e a ficha (calculada na
// hora pela I2) usam a mesma `dadosMercado` da frente D. Para o mesmo imóvel e o mesmo perfil, o
// "precisa ter", a margem e o resultado têm de bater, com e sem mediana do distrito (dados sintéticos).
import type { D1Database } from '@cloudflare/workers-types'
import { env } from 'cloudflare:workers'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ResultadoFinanceiro } from '@shared/contratos/regras'
import { doUsuario, global } from '@shared/db/dono'
import { gravarAlugueisM2, gravarPrecosM2 } from '@shared/db/mercado'
import { compatibilidade, imovel } from '@shared/db/schema'
import { criarUsuarioDeTeste } from '@shared/db/testes/isolamento'
import { recalcularCompatibilidade } from '@shared/notificacoes/compatibilidade'
import { avaliarCompatibilidade } from '@shared/regras'
import { carregarFicha } from './ficha'
import { criarPerfil } from './perfis'
import { feedRota } from './rotas'
import { criarImovel, ENTRADA_BASICA, pedido, sessaoDe } from './testes/semear'

const d1 = env.DB
const PERIODO = { periodoInicio: '2025-12-01', periodoFim: '2026-11-30', fonte: 'itbi_sp' }

async function comDistrito(banco: D1Database, id: string, distrito: string | null) {
  await global(banco).atualizar(imovel, { distrito }, eq(imovel.id, id))
}

describe('mercado único: feed e ficha', () => {
  it('o mesmo imóvel dá o mesmo "precisa ter", margem e resultado no feed e na ficha', async () => {
    await gravarPrecosM2(d1, [
      {
        municipio: 'SAO PAULO',
        distrito: 'DISTRITO UNICO',
        tipo: 'apartamento',
        natureza: 'mercado',
        medianaCentavosM2: 720_000,
        n: 80,
        ...PERIODO,
      },
      {
        municipio: 'SAO PAULO',
        distrito: 'DISTRITO UNICO',
        tipo: 'apartamento',
        natureza: 'arrematacao',
        medianaCentavosM2: 450_000,
        n: 12,
        ...PERIODO,
      },
    ])
    await gravarAlugueisM2(d1, [
      {
        municipio: 'SAO PAULO',
        uf: 'SP',
        dormitorios: 0,
        centavosM2: 4_200,
        referencia: '2026-11',
      },
    ])

    const usuario = await criarUsuarioDeTeste(d1, 'unico')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, {
      ...ENTRADA_BASICA,
      dinheiroDisponivelCentavos: 60_000_000,
      bairros: [],
    })
    const comMediana = await criarImovel(d1, { tipo: 'apartamento' })
    await comDistrito(d1, comMediana, 'Distrito Único')
    const semDistrito = await criarImovel(d1, { tipo: 'apartamento' })
    await comDistrito(d1, semDistrito, null)

    // O job do motor, com a dependência de mercado padrão (a da frente D).
    await recalcularCompatibilidade(
      d1,
      { perfilId: perfil.id },
      { avaliar: avaliarCompatibilidade, chavePerfil: env.CHAVE_CIFRA_PERFIL ?? '' },
    )

    const origens: Record<string, string | undefined> = {}
    for (const id of [comMediana, semDistrito]) {
      const [gravada] = await doUsuario(d1, usuario).compatibilidades(
        and(eq(compatibilidade.perfilId, perfil.id), eq(compatibilidade.imovelId, id)),
      )
      expect(gravada).toBeDefined()
      const doFeed = gravada!.financeiro as ResultadoFinanceiro

      const ficha = await carregarFicha(sessao, id, perfil)
      expect(ficha.calculo?.origem).toBe('calculado')
      const daFicha = ficha.calculo!.financeiro
      expect(ficha.calculo!.resultado).toBe(gravada!.resultado)
      expect(daFicha.dinheiroNecessarioCentavos).toBe(doFeed.dinheiroNecessarioCentavos)
      expect(daFicha.margemLiquida).toBe(doFeed.margemLiquida)
      expect(daFicha.valorMercadoCentavos).toBe(doFeed.valorMercadoCentavos)
      expect(daFicha.valorMercadoOrigem).toBe(doFeed.valorMercadoOrigem)
      origens[id] = daFicha.valorMercadoOrigem

      // E o card do feed mostra o mesmo número.
      const feed = (await (
        await feedRota(pedido(`/api/feed?resultado=${gravada!.resultado}&limite=50`), sessao, {})
      ).json()) as { itens: { id: string; precisaTerCentavos: number }[] }
      const card = feed.itens.find((item) => item.id === id)
      expect(card?.precisaTerCentavos).toBe(daFicha.dinheiroNecessarioCentavos)
    }

    // Com distrito: 60 m² × R$ 7.200/m² pelo ITBI. Sem distrito: a avaliação (mercado.md §1.6).
    expect(origens[comMediana]).toBe('itbi_distrito')
    expect(origens[semDistrito]).toBe('avaliacao')
  })
})
