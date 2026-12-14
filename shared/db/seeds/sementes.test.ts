import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { CHAVES_FLAG, FLAGS_DE_MIGRATIONS_POSTERIORES } from '../../contratos/flags'
import { CHAVES_PREMISSA } from '../../contratos/regras'
import { global } from '../dono'
import { flag, fonte, premissa } from '../schema'
import { bancoDeTeste } from '../testes/isolamento'
import {
  FLAGS_INICIAIS,
  PREMISSAS_INICIAIS,
  REFORMA_PADRAO_INICIAL,
  REVISOES_DE_PREMISSAS,
  sqlDasSementes,
  sqlDaRevisaoDePremissas,
} from './inicial'

const normalizar = (comando: string) =>
  comando
    .replace(/^\s*--[^\n]*$/gm, '')
    .trim()
    .replace(/;$/, '')
    .replace(/\s+/g, ' ')

describe('sementes (migration 0002)', () => {
  it('a migration 0002 é exatamente o SQL gerado por sqlDasSementes()', () => {
    const migration = env.MIGRATIONS_DE_TESTE.find((m) => m.name.startsWith('0002_'))
    expect(migration).toBeDefined()
    const esperado = sqlDasSementes().split('\n').filter(Boolean).map(normalizar)
    expect(migration!.queries.map(normalizar).filter(Boolean)).toEqual(esperado)
  })

  it('cada migration de revisão de premissas é exatamente o SQL gerado', () => {
    for (const prefixo of Object.keys(REVISOES_DE_PREMISSAS)) {
      const migration = env.MIGRATIONS_DE_TESTE.find((m) => m.name.startsWith(`${prefixo}_`))
      expect(migration, prefixo).toBeDefined()
      const esperado = sqlDaRevisaoDePremissas(prefixo).split('\n').filter(Boolean).map(normalizar)
      expect(migration!.queries.map(normalizar).filter(Boolean)).toEqual(esperado)
    }
  })

  it('toda premissa do contrato está no banco com o valor de premissas.md', async () => {
    const linhas = await global(bancoDeTeste()).selecionar(premissa)
    const porChave = new Map(linhas.map((linha) => [linha.chave, linha.valor]))
    for (const chave of CHAVES_PREMISSA) {
      expect(Number(porChave.get(chave)), chave).toBe(PREMISSAS_INICIAIS[chave].valor)
    }
    expect(porChave.get('reforma_padrao')).toBe(REFORMA_PADRAO_INICIAL.valor)
    expect(linhas).toHaveLength(CHAVES_PREMISSA.length + 1)
  })

  it('flags: só trava_convite, beta_fechado e coletor_caixa ligadas', async () => {
    const linhas = await global(bancoDeTeste()).selecionar(flag)
    expect(linhas.map((linha) => linha.chave).sort()).toEqual([...CHAVES_FLAG].sort())
    expect(linhas.filter((linha) => linha.ligada).map((linha) => linha.chave).sort()).toEqual([
      'beta_fechado',
      'coletor_caixa',
      'trava_convite',
    ])
    for (const linha of linhas) expect(linha.ligada).toBe(FLAGS_INICIAIS[linha.chave as never])
  })

  it('flag nova depois da 0002 tem semente desligada na migration indicada', () => {
    for (const [chave, prefixo] of Object.entries(FLAGS_DE_MIGRATIONS_POSTERIORES)) {
      const migration = env.MIGRATIONS_DE_TESTE.find((m) => m.name.startsWith(`${prefixo}_`))
      expect(migration, chave).toBeDefined()
      expect(migration!.queries.map(normalizar)).toContain(
        `insert or ignore into flag (chave, ligada) values ('${chave}', 0)`,
      )
    }
  })

  it('as fontes coletadas existem, desligadas até a frente A revisar o robots.txt', async () => {
    const linhas = await global(bancoDeTeste()).selecionar(fonte).orderBy(fonte.id)
    expect(linhas.map((linha) => [linha.id, linha.ativa])).toEqual([
      ['caixa', false],
      ['frazao', false],
      ['mega', false],
    ])
  })
})
