import { getTableColumns, getTableName } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/sqlite-core'
import { describe, expect, it } from 'vitest'
import {
  compatibilidade,
  TABELAS_DO_USUARIO,
  TABELAS_GLOBAIS,
  TABELAS_MISTAS,
  usuario,
} from './schema'
import * as schema from './schema'
import { bancoDeTeste } from './testes/isolamento'

const AUTH = { sessao: schema.sessao, conta: schema.conta, verificacao: schema.verificacao }
const classificadas = [
  ...Object.values(TABELAS_DO_USUARIO),
  ...Object.values(TABELAS_MISTAS),
  ...Object.values(TABELAS_GLOBAIS),
  usuario,
  compatibilidade,
  AUTH.verificacao,
]
// Fora do Drizzle de propósito: a busca textual (FTS5) e o controle das migrations.
const FORA_DO_ESQUEMA = /^(imovel_fts(_\w+)?|d1_migrations)$/

describe('esquema e migrations', () => {
  it('toda tabela do esquema existe no banco com as mesmas colunas', async () => {
    const d1 = bancoDeTeste()
    for (const tabela of classificadas) {
      const nome = getTableName(tabela)
      const { results } = await d1
        .prepare(`select name from pragma_table_info('${nome}')`)
        .all<{ name: string }>()
      const noBanco = results.map((coluna) => coluna.name).sort()
      const noEsquema = Object.values(getTableColumns(tabela))
        .map((coluna) => coluna.name)
        .sort()
      expect(noBanco, nome).toEqual(noEsquema)
    }
  })

  it('todo índice do esquema existe no banco (com o mesmo `unique`) e vice-versa', async () => {
    const d1 = bancoDeTeste()
    for (const tabela of classificadas) {
      const { name, indexes } = getTableConfig(tabela as never)
      const { results } = await d1
        .prepare(
          `select name, "unique" as unico from pragma_index_list('${name}') where origin = 'c'`,
        )
        .all<{ name: string; unico: number }>()
      const noBanco = results.map((i) => `${i.name}:${i.unico ? 'unico' : 'comum'}`).sort()
      const noEsquema = indexes
        .map((i) => `${i.config.name}:${i.config.unique ? 'unico' : 'comum'}`)
        .sort()
      expect(noBanco, name).toEqual(noEsquema)
    }
  })

  it('toda tabela do banco está no esquema (ou é FTS5/controle)', async () => {
    const { results } = await bancoDeTeste()
      .prepare(
        `select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '_cf_%'`,
      )
      .all<{ name: string }>()
    const conhecidas = new Set<string>(classificadas.map((tabela) => getTableName(tabela)))
    expect(
      results
        .map((linha) => linha.name)
        .filter((nome) => !conhecidas.has(nome) && !FORA_DO_ESQUEMA.test(nome)),
    ).toEqual([])
  })

  it('toda tabela exportada está classificada', () => {
    const todas = Object.values(schema).filter(
      (valor) => typeof valor === 'object' && valor !== null && Symbol.for('drizzle:Name') in valor,
    )
    expect(
      todas
        .filter((tabela) => !classificadas.includes(tabela as never))
        .map((t) => getTableName(t as never)),
    ).toEqual([])
  })

  it('a busca textual FTS5 existe e ignora acentos', async () => {
    const d1 = bancoDeTeste()
    await d1
      .prepare(
        `insert into imovel_fts (imovel_id, endereco, bairro, cidade, descricao) values (?, ?, ?, ?, ?)`,
      )
      .bind('imv_teste', 'Rua Exemplo, 10', 'Água Branca', 'São Paulo', 'apartamento')
      .run()
    const { results } = await d1
      .prepare(`select imovel_id from imovel_fts where imovel_fts match ?`)
      .bind('agua')
      .all<{ imovel_id: string }>()
    expect(results).toEqual([{ imovel_id: 'imv_teste' }])
  })
})
