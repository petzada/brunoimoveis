import { describe, expect, it } from 'vitest'
import {
  CHAVES_CAMPO,
  CHAVES_FLAG,
  FLAGS_LIGADAS_NO_INICIO,
  NOMES_DAS_FILAS,
  SCHEMAS_DAS_FILAS,
  atrasoDaNovaTentativa,
  camposAnaliseSchema,
  camposVazios,
  filaPeloNomeNaCloudflare,
  novoId,
  papelAlcanca,
} from './index'

describe('contratos', () => {
  it('campos vazios passam no schema da análise', () => {
    const vazios = camposVazios('haiku')
    expect(Object.keys(vazios)).toHaveLength(CHAVES_CAMPO.length)
    expect(camposAnaliseSchema.safeParse(vazios).success).toBe(true)
  })

  it('mensagem analise: upload (imovelId nulo) exige usuarioId (pedido #58)', () => {
    const base = { documentoIds: ['doc_1'], modo: 'imediato' as const }
    expect(SCHEMAS_DAS_FILAS.analise.safeParse({ ...base, imovelId: 'imv_1' }).success).toBe(true)
    expect(SCHEMAS_DAS_FILAS.analise.safeParse({ ...base, imovelId: null }).success).toBe(false)
    expect(
      SCHEMAS_DAS_FILAS.analise.safeParse({ ...base, imovelId: null, usuarioId: 'usr_1' }).success,
    ).toBe(true)
  })

  it('IDs têm prefixo e ULID', () => {
    expect(novoId('imv')).toMatch(/^imv_[0-9A-HJKMNP-TV-Z]{26}$/)
  })

  it('papéis seguem a hierarquia D35', () => {
    expect(papelAlcanca('fundador', 'especialista')).toBe(true)
    expect(papelAlcanca('especialista', 'fundador')).toBe(false)
    expect(papelAlcanca('usuario', 'usuario')).toBe(true)
  })

  it('flags iniciais existem no catálogo', () => {
    for (const flag of FLAGS_LIGADAS_NO_INICIO) expect(CHAVES_FLAG).toContain(flag)
  })

  it('toda fila tem schema e backoff até 15 min', () => {
    for (const fila of NOMES_DAS_FILAS) expect(SCHEMAS_DAS_FILAS[fila]).toBeDefined()
    expect(atrasoDaNovaTentativa(1)).toBe(30)
    expect(atrasoDaNovaTentativa(3)).toBe(120)
    expect(atrasoDaNovaTentativa(20)).toBe(900)
    expect(SCHEMAS_DAS_FILAS.compatibilidade.safeParse({ perfilId: 'prf_1' }).success).toBe(true)
    expect(SCHEMAS_DAS_FILAS.coleta.safeParse({ fonte: 'nenhuma' }).success).toBe(false)
    expect(filaPeloNomeNaCloudflare('leiloes-lote-analise')).toEqual({
      fila: 'lote_analise',
      morta: false,
    })
    expect(filaPeloNomeNaCloudflare('leiloes-coleta-mortas')).toEqual({
      fila: 'coleta',
      morta: true,
    })
    expect(filaPeloNomeNaCloudflare('outra')).toBeNull()
  })
})
