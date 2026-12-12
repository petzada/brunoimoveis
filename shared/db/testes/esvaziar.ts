// Rede de segurança do `reset()` do plugin de testes (`shared/db/testes/preparar.ts`), copiada do
// Garimpo (D20): lá o `reset()` às vezes não apagava o banco entre arquivos, então a preparação
// confere o resultado em vez de confiar nele.
import type { D1Database } from '@cloudflare/workers-types'

/**
 * Apaga todas as tabelas que sobraram no banco (as das migrations e a de controle delas). Devolve
 * os nomes apagados: lista vazia quer dizer que o banco já estava limpo. Depois dele, as migrations
 * precisam ser aplicadas de novo.
 */
export async function esvaziar(d1: D1Database): Promise<string[]> {
  const { results } = await d1
    .prepare(
      `select name, sql from sqlite_master
       where type = 'table' and name not like 'sqlite\\_%' escape '\\' and name not like '\\_cf\\_%' escape '\\'`,
    )
    .all<{ name: string; sql: string | null }>()
  const tabelas = results.map((linha) => linha.name)
  if (tabelas.length === 0) return []
  // Tabelas virtuais (FTS5) saem primeiro: levam junto as tabelas-sombra delas (`imovel_fts_data`
  // etc.), que o SQLite não deixa apagar sozinhas.
  const virtuais = results
    .filter((linha) => /^create virtual table/i.test(linha.sql ?? ''))
    .map((linha) => linha.name)
  const sombras = new Set(
    tabelas.filter((nome) => virtuais.some((virtual) => nome.startsWith(`${virtual}_`))),
  )
  // Filhas antes das mães: o SQLite recusa apagar uma tabela enquanto outra ainda aponta para ela
  // (e, com a mãe já apagada, recusa apagar a filha).
  const { results: chaves } = await d1
    .prepare(
      `select m.name as filha, f."table" as mae
       from sqlite_master m join pragma_foreign_key_list(m.name) f
       where m.type = 'table'`,
    )
    .all<{ filha: string; mae: string }>()
  const restantes = new Set(
    tabelas.filter((nome) => !virtuais.includes(nome) && !sombras.has(nome)),
  )
  const ordem: string[] = [...virtuais]
  while (restantes.size > 0) {
    const livres = [...restantes].filter(
      (tabela) =>
        !chaves.some((c) => c.mae === tabela && c.filha !== tabela && restantes.has(c.filha)),
    )
    // Ciclo de chaves estrangeiras (não há hoje): sai o que sobrou, na ordem que vier.
    const daVez = livres.length > 0 ? livres : [...restantes]
    for (const tabela of daVez) {
      ordem.push(tabela)
      restantes.delete(tabela)
    }
  }
  await d1.batch(
    ordem.map((tabela) => d1.prepare(`drop table if exists "${tabela.replaceAll('"', '""')}"`)),
  )
  return tabelas
}
