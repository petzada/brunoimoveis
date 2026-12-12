import { describe, expect, it } from 'vitest'
import { MODALIDADES, seedRegrasModalidadeSchema } from '@shared/contratos'
import pendencias from '../../docs/conteudo/pendencias-bruno.json'
import regras from '../../docs/conteudo/regras-modalidade.json'
import { DADO_PESSOAL, LINGUAGEM_PROIBIDA, NOMES_DE_LEILOEIROS, achados } from './conteudo-teste'

const validas = seedRegrasModalidadeSchema.parse(regras)

describe('regras por modalidade (G2)', () => {
  it('valida contra o schema do contrato, sem modalidade repetida', () => {
    const resultado = seedRegrasModalidadeSchema.safeParse(regras)
    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true)
  })

  it('tem uma entrada para cada modalidade do contrato', () => {
    expect(validas.map((r) => r.modalidade).sort()).toEqual([...MODALIDADES].sort())
  })

  it('é rascunho até o Bruno revisar (revisor e data nulos)', () => {
    for (const regra of validas) {
      expect(regra.revisadoPor, regra.modalidade).toBeNull()
      expect(regra.revisadoEm, regra.modalidade).toBeNull()
    }
  })

  it('toda regra cita a fonte com a data de consulta', () => {
    for (const regra of validas) {
      expect(regra.citacaoFonte, regra.modalidade).toMatch(/consultado em \d{2}\/\d{2}\/\d{4}/)
    }
    // As modalidades da Caixa e da Lei 9.514 apontam para o documento público.
    for (const regra of validas.filter((r) => r.modalidade !== 'outra')) {
      expect(regra.citacaoFonte, regra.modalidade).toMatch(/https:\/\//)
    }
  })

  it('todo texto avisa que o edital oficial prevalece', () => {
    for (const regra of validas) {
      expect(regra.textoMd, regra.modalidade).toMatch(/edital oficial/)
    }
  })

  it('sem linguagem de recomendação, sem nome de leiloeiro e sem dado pessoal', () => {
    for (const regra of validas) {
      const texto = `${regra.textoMd}\n${regra.citacaoFonte}`
      expect(achados(texto, LINGUAGEM_PROIBIDA), regra.modalidade).toEqual([])
      expect(achados(texto, NOMES_DE_LEILOEIROS), regra.modalidade).toEqual([])
      expect(achados(texto, DADO_PESSOAL), regra.modalidade).toEqual([])
    }
  })

  it('as dúvidas para o Bruno apontam para modalidades do contrato', () => {
    const conhecidas = new Set<string>(MODALIDADES)
    for (const p of pendencias.regrasModalidade) {
      expect(conhecidas.has(p.modalidade), p.modalidade).toBe(true)
    }
  })
})
