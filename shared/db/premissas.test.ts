import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { CHAVES_PREMISSA } from '../contratos/regras'
import { global } from './dono'
import { carregarPremissas, premissasDasLinhas } from './premissas'
import { premissa } from './schema'
import { PREMISSAS_INICIAIS, REFORMA_PADRAO_INICIAL } from './seeds/inicial'
import { bancoDeTeste } from './testes/isolamento'

describe('premissas do banco', () => {
  it('as sementes viram Premissas completas', async () => {
    const premissas = await carregarPremissas(bancoDeTeste())
    expect(Object.keys(premissas.numeros).sort()).toEqual([...CHAVES_PREMISSA].sort())
    for (const chave of CHAVES_PREMISSA) {
      expect(premissas.numeros[chave], chave).toBe(PREMISSAS_INICIAIS[chave].valor)
    }
    expect(premissas.reformaPadrao).toBe(REFORMA_PADRAO_INICIAL.valor)
  })

  it('a edição do painel aparece na próxima leitura', async () => {
    const d1 = bancoDeTeste()
    await global(d1).atualizar(premissa, { valor: '0.07' }, eq(premissa.chave, 'corretagem_venda'))
    expect((await carregarPremissas(d1)).numeros.corretagem_venda).toBe(0.07)
  })

  it('falta ou valor inválido lança dizendo a chave', () => {
    expect(() => premissasDasLinhas([])).toThrow(/comissao_leiloeiro/)
    const todas = CHAVES_PREMISSA.map((chave) => ({ chave, valor: '1' }))
    expect(() => premissasDasLinhas(todas)).toThrow(/reforma_padrao/)
    expect(() =>
      premissasDasLinhas([...todas, { chave: 'reforma_padrao', valor: 'nenhuma' }]),
    ).toThrow(/reforma_padrao/)
    expect(() =>
      premissasDasLinhas([
        ...todas.map((linha) =>
          linha.chave === 'meses_reforma' ? { ...linha, valor: 'x' } : linha,
        ),
        { chave: 'reforma_padrao', valor: 'leve' },
      ]),
    ).toThrow(/meses_reforma/)
  })
})
