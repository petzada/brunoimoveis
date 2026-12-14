import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  TAMANHO_MAXIMO_DO_TEXTO_MD,
  regraModalidadeSchema,
  termoGlossarioSchema,
} from '../../contratos/conteudo'
import { MODALIDADES } from '../../contratos/dominio'
import { global } from '../dono'
import { glossario, regraModalidade } from '../schema'
import { bancoDeTeste } from '../testes/isolamento'
import {
  GLOSSARIO_INICIAL,
  MIGRATION_DA_REVISAO_DE_CONTEUDO,
  MIGRATION_DAS_SEMENTES_DE_CONTEUDO,
  REGRAS_MODALIDADE_INICIAIS,
  sqlDaRevisaoDeConteudo,
  sqlDasSementesDeConteudo,
} from './conteudo'

const normalizar = (comando: string) =>
  comando
    .replace(/^\s*--[^\n]*$/gm, '')
    .trim()
    .replace(/;$/, '')
    .replace(/\s+/g, ' ')

const migration = () =>
  env.MIGRATIONS_DE_TESTE.find((m) => m.name === MIGRATION_DAS_SEMENTES_DE_CONTEUDO)

describe('sementes de conteúdo (migration 0011)', () => {
  it('a migration é exatamente o SQL gerado dos JSONs da frente G', () => {
    expect(migration()).toBeDefined()
    // Um comando por linha (os textos não quebram linha no SQL: `|| char(10) ||`).
    const esperado = sqlDasSementesDeConteudo()
      .split('\n')
      .map(normalizar)
      .filter(Boolean)
    expect(migration()!.queries.map(normalizar).filter(Boolean)).toEqual(esperado)
    expect(esperado).toHaveLength(GLOSSARIO_INICIAL.length + REGRAS_MODALIDADE_INICIAIS.length)
  })

  it('a migration de revisão (0014) é exatamente o SQL gerado e só mexe no que mudou', () => {
    const revisao = env.MIGRATIONS_DE_TESTE.find((m) => m.name === MIGRATION_DA_REVISAO_DE_CONTEUDO)
    expect(revisao).toBeDefined()
    const esperado = sqlDaRevisaoDeConteudo().split('\n').map(normalizar).filter(Boolean)
    expect(revisao!.queries.map(normalizar).filter(Boolean)).toEqual(esperado)
    expect(esperado.length).toBeGreaterThan(0)
    for (const comando of esperado) {
      expect(comando).toMatch(/^(update (glossario|regra_modalidade) set .* where |insert or ignore into )/)
    }
  })

  it('só insere (expand-only, idempotente)', () => {
    for (const comando of migration()!.queries.map(normalizar).filter(Boolean)) {
      expect(comando).toMatch(/^insert or ignore into (glossario|regra_modalidade) /)
    }
  })

  it('o glossário do seed está no banco, igual ao JSON', async () => {
    const linhas = await global(bancoDeTeste()).selecionar(glossario)
    expect(linhas).toHaveLength(GLOSSARIO_INICIAL.length)
    const porChave = new Map(linhas.map((linha) => [linha.chave, linha]))
    for (const termo of GLOSSARIO_INICIAL) {
      expect(porChave.get(termo.chave), termo.chave).toEqual(termo)
      // O que está no banco passa no schema do painel (não nasce texto que o painel recusaria).
      expect(termoGlossarioSchema.safeParse(porChave.get(termo.chave)).success).toBe(true)
    }
  })

  it('uma regra por modalidade, igual ao JSON', async () => {
    const linhas = await global(bancoDeTeste()).selecionar(regraModalidade)
    expect(linhas.map((linha) => linha.modalidade).sort()).toEqual([...MODALIDADES].sort())
    const porModalidade = new Map(linhas.map((linha) => [linha.modalidade, linha]))
    for (const regra of REGRAS_MODALIDADE_INICIAIS) {
      const linha = porModalidade.get(regra.modalidade)!
      expect(linha.textoMd).toBe(regra.textoMd)
      expect(linha.citacaoFonte).toBe(regra.citacaoFonte)
      expect(linha.revisadoPor).toBeNull()
      expect(regraModalidadeSchema.safeParse({ ...linha, revisadoEm: null }).success).toBe(true)
    }
  })

  it('rodar de novo não pisa na edição feita no painel', async () => {
    const banco = bancoDeTeste()
    const [termo] = GLOSSARIO_INICIAL
    await global(banco).atualizar(
      glossario,
      { curto: 'Texto editado no painel.', publicado: false },
      eq(glossario.chave, termo!.chave),
    )
    await global(banco).atualizar(
      regraModalidade,
      { textoMd: '# Editado no painel', revisadoPor: 'especialista' },
      eq(regraModalidade.modalidade, 'leilao_sfi'),
    )
    // Reaplica o SQL inteiro da migration (como um deploy que a rodasse de novo).
    await banco.batch(migration()!.queries.filter((q) => q.trim()).map((q) => banco.prepare(q)))

    const editado = await global(banco).primeiro(glossario, eq(glossario.chave, termo!.chave))
    expect(editado).toMatchObject({ curto: 'Texto editado no painel.', publicado: false })
    const regra = await global(banco).primeiro(
      regraModalidade,
      eq(regraModalidade.modalidade, 'leilao_sfi'),
    )
    expect(regra).toMatchObject({ textoMd: '# Editado no painel', revisadoPor: 'especialista' })
    expect(await global(banco).selecionar(glossario)).toHaveLength(GLOSSARIO_INICIAL.length)
  })

  it('o painel recusa texto acima do teto (pedido #89 e), em vez de dar 500', () => {
    const [termo] = GLOSSARIO_INICIAL
    const enorme = 'a'.repeat(TAMANHO_MAXIMO_DO_TEXTO_MD + 1)
    expect(termoGlossarioSchema.safeParse({ ...termo, longoMd: enorme }).success).toBe(false)
    expect(termoGlossarioSchema.safeParse({ ...termo, termo: 'a'.repeat(121) }).success).toBe(false)
    const [regra] = REGRAS_MODALIDADE_INICIAIS
    expect(regraModalidadeSchema.safeParse({ ...regra, textoMd: enorme }).success).toBe(false)
    expect(regraModalidadeSchema.safeParse(regra).success).toBe(true)
  })
})
