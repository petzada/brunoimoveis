// Contratos da fatia 3 (mercado, geocodificação, mapa, DataJud).
import { describe, expect, it } from 'vitest'
import {
  aluguelM2Schema,
  caixaDoMapaSchema,
  chaveDeLugar,
  consultaDatajudSchema,
  digitosDoNumeroCnj,
  ENDERECO_OFICIAL_DATAJUD,
  ENDERECO_OFICIAL_OPENCAGE,
  enderecoDoServico,
  numeroCnjCanonico,
  precoM2Schema,
  resultadoGeocodificacaoSchema,
} from './mercado'
import { dadosMercadoSchema } from './regras'

describe('chaveDeLugar', () => {
  it('caixa alta, sem acento e com espaços simples (grafia do CSV da Caixa)', () => {
    expect(chaveDeLugar('São Paulo')).toBe('SAO PAULO')
    expect(chaveDeLugar('  Jardim   Ângela ')).toBe('JARDIM ANGELA')
    expect(chaveDeLugar("Santa Bárbara d'Oeste")).toBe('SANTA BARBARA D OESTE')
    expect(chaveDeLugar('SAO PAULO')).toBe('SAO PAULO')
  })
})

describe('preço e aluguel por m²', () => {
  const preco = {
    municipio: 'SAO PAULO',
    distrito: 'PINHEIROS',
    tipo: 'apartamento' as const,
    natureza: 'mercado' as const,
    medianaCentavosM2: 1_350_000,
    n: 42,
    periodoInicio: '2025-12-01',
    periodoFim: '2026-11-30',
    fonte: 'itbi_sp',
  }

  it('aceita a linha no formato do contrato e o município inteiro (distrito vazio)', () => {
    expect(precoM2Schema.parse(preco)).toEqual(preco)
    expect(precoM2Schema.parse({ ...preco, distrito: '' }).distrito).toBe('')
  })

  it('recusa grafia fora de chaveDeLugar, n zero e data fora do formato', () => {
    expect(precoM2Schema.safeParse({ ...preco, municipio: 'São Paulo' }).success).toBe(false)
    expect(precoM2Schema.safeParse({ ...preco, n: 0 }).success).toBe(false)
    expect(precoM2Schema.safeParse({ ...preco, periodoFim: '2026-11' }).success).toBe(false)
  })

  it('aluguel: referência AAAA-MM e dormitórios de 0 (todos) a 4', () => {
    const aluguel = {
      municipio: 'SAO PAULO',
      uf: 'SP',
      dormitorios: 0,
      centavosM2: 6_100,
      referencia: '2026-10',
    }
    expect(aluguelM2Schema.parse(aluguel)).toEqual(aluguel)
    expect(aluguelM2Schema.safeParse({ ...aluguel, referencia: '2026-13' }).success).toBe(false)
    expect(aluguelM2Schema.safeParse({ ...aluguel, dormitorios: 5 }).success).toBe(false)
  })

  it('DadosMercado aceita a origem das medianas (opcional)', () => {
    expect(
      dadosMercadoSchema.parse({
        medianaMercadoM2Centavos: 1_000_000,
        nMercado: 12,
        distritoMercado: 'PINHEIROS',
        periodoFimMercado: '2026-11-30',
      }).distritoMercado,
    ).toBe('PINHEIROS')
  })
})

describe('geocodificação e mapa', () => {
  it('resultado: precisão e fonte fechadas, geohash de 6 e distrito em chaveDeLugar', () => {
    const ok = { lat: -23.56, lng: -46.69, precisao: 'numero', fonte: 'geocodebr' } as const
    expect(resultadoGeocodificacaoSchema.parse(ok)).toEqual(ok)
    expect(
      resultadoGeocodificacaoSchema.safeParse({ ...ok, distrito: 'PINHEIROS', geohash6: '6gyf4b' })
        .success,
    ).toBe(true)
    expect(resultadoGeocodificacaoSchema.safeParse({ ...ok, precisao: 'rua' }).success).toBe(false)
    expect(resultadoGeocodificacaoSchema.safeParse({ ...ok, distrito: 'Pinheiros' }).success).toBe(
      false,
    )
    expect(resultadoGeocodificacaoSchema.safeParse({ ...ok, lat: -91 }).success).toBe(false)
  })

  it('bbox na ordem oeste,sul,leste,norte; recusa invertida ou incompleta', () => {
    expect(caixaDoMapaSchema.parse('-46.8,-23.7,-46.4,-23.4')).toEqual({
      oeste: -46.8,
      sul: -23.7,
      leste: -46.4,
      norte: -23.4,
    })
    expect(caixaDoMapaSchema.safeParse('-46.4,-23.7,-46.8,-23.4').success).toBe(false)
    expect(caixaDoMapaSchema.safeParse('-46.8,-23.7,-46.4').success).toBe(false)
    expect(caixaDoMapaSchema.safeParse('a,b,c,d').success).toBe(false)
  })
})

describe('processos e DataJud', () => {
  it('número CNJ: com máscara, só dígitos ou com espaços vira a forma com máscara', () => {
    const esperado = '1234567-89.2020.8.26.0100'
    expect(numeroCnjCanonico('1234567-89.2020.8.26.0100')).toBe(esperado)
    expect(numeroCnjCanonico('12345678920208260100')).toBe(esperado)
    expect(numeroCnjCanonico(' 1234567 89 2020 8 26 0100 ')).toBe(esperado)
    expect(digitosDoNumeroCnj(esperado)).toBe('12345678920208260100')
  })

  it('número fora do padrão CNJ → null', () => {
    expect(numeroCnjCanonico('583.00.2009.123456-7')).toBeNull()
    expect(numeroCnjCanonico('processo 123')).toBeNull()
    expect(numeroCnjCanonico('')).toBeNull()
  })

  it('tribunal fora do ar é um resultado distinto de processo inexistente', () => {
    expect(
      consultaDatajudSchema.parse({ situacao: 'nao_encontrado', tribunal: 'tjsp' }).situacao,
    ).toBe('nao_encontrado')
    expect(
      consultaDatajudSchema.parse({
        situacao: 'tribunal_indisponivel',
        tribunal: 'tjsp',
        erro: 'HTTP 503',
      }).situacao,
    ).toBe('tribunal_indisponivel')
    expect(
      consultaDatajudSchema.safeParse({ situacao: 'tribunal_indisponivel', tribunal: 'tjsp' })
        .success,
    ).toBe(false)
    expect(
      consultaDatajudSchema.safeParse({
        situacao: 'encontrado',
        tribunal: 'TJSP',
        classe: null,
        ultimoMovimento: null,
        ultimoMovimentoEm: null,
      }).success,
    ).toBe(false)
  })
})

describe('enderecoDoServico', () => {
  const local = {
    AMBIENTE: 'local' as const,
    DATAJUD_BASE_URL: 'http://localhost:8788/datajud/',
    OPENCAGE_BASE_URL: 'http://localhost:8788/opencage/geocode/v1',
  }

  it('no local usa o simulador (sem barra no fim)', () => {
    expect(enderecoDoServico(local, 'datajud')).toBe('http://localhost:8788/datajud')
    expect(enderecoDoServico(local, 'opencage')).toBe('http://localhost:8788/opencage/geocode/v1')
  })

  it('em produção ignora o *_BASE_URL', () => {
    expect(enderecoDoServico({ ...local, AMBIENTE: undefined }, 'datajud')).toBe(
      ENDERECO_OFICIAL_DATAJUD,
    )
    expect(enderecoDoServico({ ...local, AMBIENTE: 'producao' }, 'opencage')).toBe(
      ENDERECO_OFICIAL_OPENCAGE,
    )
  })

  it('no local sem endereço lança (nada sai para a rede sem querer)', () => {
    expect(() => enderecoDoServico({ AMBIENTE: 'local' }, 'datajud')).toThrow(/DATAJUD_BASE_URL/)
  })
})
