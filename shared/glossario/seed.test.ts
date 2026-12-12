import { describe, expect, it } from 'vitest'
import { CODIGOS_RISCO, seedGlossarioSchema } from '@shared/contratos'
import pendencias from '../../docs/conteudo/pendencias-bruno.json'
import { DADO_PESSOAL, LINGUAGEM_PROIBIDA, NOMES_DE_LEILOEIROS, achados } from './conteudo-teste'
import { TERMO_DO_RISCO, TERMOS_GLOSSARIO } from './index'
import seed from './seed.json'

const chaves = new Set(TERMOS_GLOSSARIO.map((t) => t.chave))

describe('glossário (G1)', () => {
  it('valida contra o schema do contrato, com chaves únicas', () => {
    const resultado = seedGlossarioSchema.safeParse(seed)
    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true)
  })

  it('tem por volta de 60 termos', () => {
    expect(TERMOS_GLOSSARIO.length).toBeGreaterThanOrEqual(55)
    expect(TERMOS_GLOSSARIO.length).toBeLessThanOrEqual(80)
  })

  it('termos (como aparecem) não se repetem', () => {
    const nomes = TERMOS_GLOSSARIO.map((t) => t.termo.toLowerCase())
    expect(new Set(nomes).size).toBe(nomes.length)
  })

  it('explicação curta é uma frase sem markdown', () => {
    for (const termo of TERMOS_GLOSSARIO) {
      expect(termo.curto, termo.chave).not.toMatch(/[*_#`[\]]|\n/)
      expect(termo.curto, termo.chave).toMatch(/[.!?)]$/)
    }
  })

  it('explicação longa é mais completa que a curta', () => {
    for (const termo of TERMOS_GLOSSARIO) {
      expect(termo.longoMd.length, termo.chave).toBeGreaterThan(termo.curto.length)
    }
  })

  it('sem linguagem de recomendação, sem nome de leiloeiro e sem dado pessoal', () => {
    for (const termo of TERMOS_GLOSSARIO) {
      const texto = `${termo.termo}\n${termo.curto}\n${termo.longoMd}`
      expect(achados(texto, LINGUAGEM_PROIBIDA), termo.chave).toEqual([])
      expect(achados(texto, NOMES_DE_LEILOEIROS), termo.chave).toEqual([])
      expect(achados(texto, DADO_PESSOAL), termo.chave).toEqual([])
    }
  })

  it('todo código de risco aponta para um termo publicado', () => {
    for (const codigo of CODIGOS_RISCO) {
      const chave = TERMO_DO_RISCO[codigo]
      const termo = TERMOS_GLOSSARIO.find((t) => t.chave === chave)
      expect(termo?.publicado, `${codigo} → ${chave}`).toBe(true)
    }
  })

  it('cobre os termos que o site e as telas já citam', () => {
    // lista-espera.tsx e o mockup da ficha (fatia 2) citam estes termos.
    for (const chave of ['imissao_na_posse', 'itbi', 'direito_de_preferencia', 'consolidacao']) {
      expect(chaves.has(chave), chave).toBe(true)
    }
  })

  it('termo não publicado tem a dúvida registrada para o Bruno, e toda dúvida aponta para um termo', () => {
    const comDuvida = new Set(pendencias.glossario.map((p) => p.chave))
    for (const termo of TERMOS_GLOSSARIO.filter((t) => !t.publicado)) {
      expect(comDuvida.has(termo.chave), termo.chave).toBe(true)
    }
    for (const chave of comDuvida) expect(chaves.has(chave), chave).toBe(true)
  })
})
