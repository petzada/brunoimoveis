import { describe, expect, it } from 'vitest'
import {
  chaveDaFoto,
  chaveDoPdf,
  chaveDoTexto,
  sha256DoConteudo,
  textoDoDocumentoSchema,
} from './arquivos'
import { seedGlossarioSchema, seedRegrasModalidadeSchema } from './conteudo'
import { ENDERECO_OFICIAL_DA_IA, enderecoDaIa, iaReal } from './ia'

const SHA = 'a'.repeat(64)

describe('chaves do R2', () => {
  it('monta as chaves de PDF, texto e foto', () => {
    expect(chaveDoPdf(SHA)).toBe(`pdfs/${SHA}.pdf`)
    expect(chaveDoTexto(SHA)).toBe(`textos/${SHA}.json`)
    expect(chaveDaFoto('imv_1', 2)).toBe('fotos/imv_1/2.webp')
  })

  it('recusa sha256 fora do formato (evita chave montada com lixo)', () => {
    expect(() => chaveDoPdf('../segredo')).toThrow()
    expect(() => chaveDoTexto('A'.repeat(64))).toThrow()
  })

  it('calcula o sha256 em hexadecimal minúsculo', async () => {
    const sha = await sha256DoConteudo(new TextEncoder().encode('abc'))
    expect(sha).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('valida o texto do documento', () => {
    expect(
      textoDoDocumentoSchema.safeParse({ paginas: ['p1'], escaneadas: [1], mapaCifrado: null })
        .success,
    ).toBe(true)
    expect(
      textoDoDocumentoSchema.safeParse({ paginas: ['p1'], escaneadas: [0], mapaCifrado: null })
        .success,
    ).toBe(false)
  })
})

describe('endereço da IA', () => {
  const simulado = {
    AMBIENTE: 'local' as const,
    ANTHROPIC_BASE_URL: 'http://localhost:8788/anthropic',
    OPENROUTER_BASE_URL: 'http://localhost:8788/openrouter/api/v1',
  }

  it('no local, sem IA_REAL, usa o simulador', () => {
    expect(iaReal(simulado)).toBe(false)
    expect(enderecoDaIa(simulado, 'anthropic')).toBe('http://localhost:8788/anthropic')
    expect(enderecoDaIa(simulado, 'openrouter')).toBe('http://localhost:8788/openrouter/api/v1')
  })

  it('com IA_REAL=1 ou em produção, usa o oficial mesmo com *_BASE_URL preenchido', () => {
    expect(enderecoDaIa({ ...simulado, IA_REAL: '1' }, 'anthropic')).toBe(
      ENDERECO_OFICIAL_DA_IA.anthropic,
    )
    expect(enderecoDaIa({ ...simulado, AMBIENTE: undefined }, 'openrouter')).toBe(
      ENDERECO_OFICIAL_DA_IA.openrouter,
    )
  })

  it('no local sem endereço, falha em vez de chamar a API real', () => {
    expect(() => enderecoDaIa({ AMBIENTE: 'local' }, 'anthropic')).toThrow(/ANTHROPIC_BASE_URL/)
  })
})

describe('seeds de conteúdo (frente G)', () => {
  it('glossário: chave no formato e sem repetir', () => {
    const termo = {
      chave: 'consolidacao',
      termo: 'Consolidação',
      curto: 'Quando o banco passa a ser o dono do imóvel.',
      longoMd: 'Texto **longo**.',
      publicado: true,
    }
    expect(seedGlossarioSchema.safeParse([termo]).success).toBe(true)
    expect(seedGlossarioSchema.safeParse([termo, termo]).success).toBe(false)
    expect(seedGlossarioSchema.safeParse([{ ...termo, chave: 'Consolidação' }]).success).toBe(false)
  })

  it('regras de modalidade: modalidade do contrato e sem repetir', () => {
    const regra = {
      modalidade: 'licitacao_aberta',
      textoMd: 'Regras.',
      citacaoFonte: 'https://exemplo.invalid/regras (consultado em 2026-12-12)',
      revisadoPor: null,
      revisadoEm: null,
    }
    expect(seedRegrasModalidadeSchema.safeParse([regra]).success).toBe(true)
    expect(seedRegrasModalidadeSchema.safeParse([regra, regra]).success).toBe(false)
    expect(seedRegrasModalidadeSchema.safeParse([{ ...regra, modalidade: 'x' }]).success).toBe(
      false,
    )
  })
})
