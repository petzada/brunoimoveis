// `dadosMercado(imovel)` contra o D1 de teste, com as linhas gravadas pelo SQL que os scripts
// offline geram (`carga-sql.ts`): o mesmo caminho da carga mensal.
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AluguelM2, PrecoM2 } from '../contratos/mercado'
import { dadosMercadoSchema } from '../contratos/regras'
import { aluguelM2Vigente, precosM2Vigentes } from '../db/mercado'
import { sqlDosAlugueisM2, sqlDosPrecosM2 } from './carga-sql'
import { dadosMercado, dormitoriosDoFipezap, fonteDeDadosMercado } from './dados-mercado'

/** Município sintético por teste, para não cruzar com outros arquivos no mesmo banco. */
const municipio = (sufixo: string) => `CIDADE TESTE ${sufixo}`

const preco = (dados: Partial<PrecoM2>): PrecoM2 => ({
  municipio: municipio('A'),
  distrito: 'CENTRO',
  tipo: 'apartamento',
  natureza: 'mercado',
  medianaCentavosM2: 1_000_000,
  n: 30,
  periodoInicio: '2025-11-01',
  periodoFim: '2026-10-31',
  fonte: 'itbi_sp',
  ...dados,
})

async function aplicar(sql: string) {
  // O wrangler aplica o arquivo inteiro; aqui, instrução por instrução no D1 de teste.
  for (const instrucao of sql.split(/;\n?/).filter((parte) => parte.trim())) {
    await env.DB.exec(instrucao.replace(/\n/g, ' '))
  }
}

describe('SQL da carga mensal', () => {
  it('upsert pela chave: o mesmo período troca a mediana; período novo vira o vigente', async () => {
    const m = municipio('SQL')
    await aplicar(
      sqlDosPrecosM2([
        preco({ municipio: m, medianaCentavosM2: 900_000 }),
        preco({ municipio: m, natureza: 'arrematacao', medianaCentavosM2: 600_000, n: 12 }),
        // Aspas simples no texto (escapadas no SQL).
        preco({ municipio: m, distrito: 'SANTANA', medianaCentavosM2: 700_000, fonte: "itbi_sp'teste" }),
      ]),
    )
    await aplicar(sqlDosPrecosM2([preco({ municipio: m, medianaCentavosM2: 950_000 })]))
    await aplicar(
      sqlDosPrecosM2([
        preco({
          municipio: m,
          medianaCentavosM2: 1_010_000,
          periodoInicio: '2025-12-01',
          periodoFim: '2026-11-30',
        }),
      ]),
    )
    const vigentes = await precosM2Vigentes(env.DB, {
      municipio: m,
      tipo: 'apartamento',
      distritos: ['CENTRO', 'SANTANA'],
    })
    expect(vigentes.find((v) => v.distrito === 'SANTANA')?.fonte).toBe("itbi_sp'teste")
    expect(vigentes.map((v) => [v.distrito, v.natureza, v.medianaCentavosM2, v.periodoFim]).sort()).toEqual(
      [
        ['CENTRO', 'arrematacao', 600_000, '2026-10-31'],
        ['CENTRO', 'mercado', 1_010_000, '2026-11-30'],
        ['SANTANA', 'mercado', 700_000, '2026-10-31'],
      ].sort(),
    )
  })

  it('linha fora do contrato não vira SQL', () => {
    expect(() => sqlDosPrecosM2([preco({ distrito: 'Centro' })])).toThrow()
    expect(() =>
      sqlDosAlugueisM2([
        { municipio: 'X', uf: 'SP', dormitorios: 9, centavosM2: 1, referencia: '2026-10' },
      ]),
    ).toThrow()
  })

  it('aluguel: upsert pela chave primária', async () => {
    const m = municipio('ALUGUEL')
    const linha: AluguelM2 = { municipio: m, uf: 'SP', dormitorios: 0, centavosM2: 6000, referencia: '2026-10' }
    await aplicar(sqlDosAlugueisM2([linha]))
    await aplicar(sqlDosAlugueisM2([{ ...linha, centavosM2: 6100 }]))
    expect(await aluguelM2Vigente(env.DB, { municipio: m, uf: 'SP' })).toEqual({
      ...linha,
      centavosM2: 6100,
    })
  })
})

describe('dadosMercado', () => {
  const m = municipio('FICHA')

  async function semear() {
    await aplicar(
      sqlDosPrecosM2([
        preco({ municipio: m, distrito: 'PINHEIROS', medianaCentavosM2: 1_250_000, n: 40 }),
        preco({ municipio: m, distrito: 'PINHEIROS', natureza: 'arrematacao', medianaCentavosM2: 800_000, n: 11 }),
        preco({ municipio: m, distrito: '', medianaCentavosM2: 1_000_000, n: 5000 }),
        preco({ municipio: m, distrito: 'PINHEIROS', tipo: 'casa', medianaCentavosM2: 1_100_000 }),
      ]),
    )
    await aplicar(
      sqlDosAlugueisM2([
        { municipio: m, uf: 'SP', dormitorios: 0, centavosM2: 6616, referencia: '2026-10' },
        { municipio: m, uf: 'SP', dormitorios: 2, centavosM2: 6139, referencia: '2026-10' },
      ]),
    )
  }

  it('distrito do imóvel: medianas de mercado e arrematação, aluguel por dormitórios', async () => {
    await semear()
    const dados = await dadosMercado(env.DB, {
      uf: 'SP',
      cidade: 'Cidade Teste Ficha',
      distrito: 'Pinheiros',
      tipo: 'apartamento',
      quartos: 2,
    })
    expect(dadosMercadoSchema.parse(dados)).toEqual({
      medianaMercadoM2Centavos: 1_250_000,
      nMercado: 40,
      medianaArrematacaoM2Centavos: 800_000,
      nArrematacao: 11,
      distritoMercado: 'PINHEIROS',
      periodoFimMercado: '2026-10-31',
      aluguelM2Centavos: 6139,
      referenciaAluguel: '2026-10',
    })
  })

  it('sem distrito: município inteiro; distrito sem linha: sem mediana (não cai para o município)', async () => {
    await semear()
    const semDistrito = await dadosMercado(env.DB, {
      uf: 'SP',
      cidade: m,
      tipo: 'apartamento',
      quartos: 7,
    })
    expect(semDistrito).toMatchObject({
      medianaMercadoM2Centavos: 1_000_000,
      distritoMercado: '',
      aluguelM2Centavos: 6616, // 4+ dormitórios sem série → todos
    })
    expect(semDistrito.medianaArrematacaoM2Centavos).toBeUndefined()

    const distritoSemDado = await dadosMercado(env.DB, {
      uf: 'SP',
      cidade: m,
      distrito: 'MARSILAC',
      tipo: 'apartamento',
    })
    expect(distritoSemDado).toEqual({ aluguelM2Centavos: 6616, referenciaAluguel: '2026-10' })
  })

  it('tipo sem mercado (terreno), cidade sem dado e a função presa ao D1', async () => {
    await semear()
    expect(
      await dadosMercado(env.DB, { uf: 'SP', cidade: m, distrito: 'PINHEIROS', tipo: 'terreno' }),
    ).toEqual({})
    expect(
      await dadosMercado(env.DB, { uf: 'MG', cidade: 'Lugar Nenhum', tipo: 'casa' }),
    ).toEqual({})
    const fonte = fonteDeDadosMercado(env.DB)
    expect(
      (await fonte({ uf: 'SP', cidade: m, distrito: 'PINHEIROS', tipo: 'casa' }))
        .medianaMercadoM2Centavos,
    ).toBe(1_100_000)
  })

  it('dormitórios do FipeZAP', () => {
    expect(dormitoriosDoFipezap(undefined)).toBeNull()
    expect(dormitoriosDoFipezap(0)).toBeNull()
    expect(dormitoriosDoFipezap(1)).toBe(1)
    expect(dormitoriosDoFipezap(6)).toBe(4)
  })
})
