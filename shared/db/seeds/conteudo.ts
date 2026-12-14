// Sementes do conteúdo da frente G (fatia 6, Z.1): glossário (`shared/glossario/seed.json`) e regras de
// cada modalidade (`docs/conteudo/regras-modalidade.json`) carregados no D1 pela migration
// `0011_sementes_conteudo`. Daí em diante o banco, editável no painel (`/api/interno/glossario` e
// `/api/interno/regras-modalidade`), é a fonte da verdade.
//
// `insert or ignore`: uma linha que já existe (editada no painel, ou de um deploy anterior) nunca é
// sobrescrita. Expand-only: a migration só insere. Uma revisão do seed depois do deploy vira uma
// migration nova, que decide termo a termo (não esta).
//
// Gerar de novo depois de mudar os JSONs (antes do primeiro deploy):
//   pnpm exec tsx -e "import('./shared/db/seeds/conteudo.ts').then(m => require('node:fs')
//     .writeFileSync('shared/db/migrations/' + m.MIGRATION_DAS_SEMENTES_DE_CONTEUDO, m.sqlDasSementesDeConteudo()))"
// O teste `conteudo.test.ts` falha se a migration não for exatamente `sqlDasSementesDeConteudo()`.
//
// Revisões depois do deploy (14/12/2026 em diante): os JSONs como estavam na 0011 ficam congelados em
// `./conteudo-0011/`; a migration de revisão (`sqlDaRevisaoDeConteudo`) troca só a linha que ainda
// está igual à da 0011 (texto editado no painel fica).
import seedDoGlossario from '../../glossario/seed.json'
import seedDasRegras from '../../../docs/conteudo/regras-modalidade.json'
import glossarioDa0011 from './conteudo-0011/glossario.json'
import regrasDa0011 from './conteudo-0011/regras-modalidade.json'
import { seedGlossarioSchema, seedRegrasModalidadeSchema } from '../../contratos/conteudo'

/** Nome do arquivo da migration (em `shared/db/migrations`). */
export const MIGRATION_DAS_SEMENTES_DE_CONTEUDO = '0011_sementes_conteudo.sql'
/** Revisão do conteúdo com as respostas de 14/12/2026 (docs/perguntas-bruno.md, itens 9 a 19). */
export const MIGRATION_DA_REVISAO_DE_CONTEUDO = '0014_conteudo_revisado.sql'

/** Conteúdo atual (o que o banco tem depois de todas as migrations, se ninguém editou no painel). */
export const GLOSSARIO_INICIAL = seedGlossarioSchema.parse(seedDoGlossario)
export const REGRAS_MODALIDADE_INICIAIS = seedRegrasModalidadeSchema.parse(seedDasRegras)
/** Conteúdo como a 0011 o semeou. */
export const GLOSSARIO_DA_0011 = seedGlossarioSchema.parse(glossarioDa0011)
export const REGRAS_MODALIDADE_DA_0011 = seedRegrasModalidadeSchema.parse(regrasDa0011)

/**
 * Literal SQL numa linha só: as quebras de linha dos textos viram `|| char(10) ||`. Os divisores de
 * migration (wrangler e o leitor do vitest) separam comandos em `;` no fim da linha, inclusive dentro de
 * uma string ("...extrajudicial;" + quebra); com cada comando numa linha, isso não acontece.
 */
function texto(valor: string | null): string {
  if (valor === null) return 'null'
  return valor
    .split('\n')
    .map((linha) => `'${linha.replaceAll("'", "''")}'`)
    .join(' || char(10) || ')
}

/**
 * Literal SQL numa linha só para a revisão: a quebra de linha vira um marcador trocado por `char(10)`
 * num só `replace` (o encadeamento de `||` passa do limite de profundidade do SQLite em `where`).
 */
function textoLongo(valor: string | null): string {
  if (valor === null) return 'null'
  if (!valor.includes('\n')) return texto(valor)
  if (valor.includes(MARCADOR_DE_LINHA)) throw new Error('O texto contém o marcador de linha')
  return `replace('${valor.replaceAll("'", "''").replaceAll('\n', MARCADOR_DE_LINHA)}', '${MARCADOR_DE_LINHA}', char(10))`
}
const MARCADOR_DE_LINHA = '<<NL>>'

/** SQL da migration 0011 (cabeçalho + um `insert or ignore` por linha). */
export function sqlDasSementesDeConteudo(): string {
  const linhas = [
    '-- 0011_sementes_conteudo (fatia 6, Z.1): glossário e regras de modalidade da frente G.',
    '-- Gerada de `shared/db/seeds/conteudo.ts` (sqlDasSementesDeConteudo); `conteudo.test.ts` confere.',
    '-- `insert or ignore`: não pisa no que o painel já editou. Daqui em diante o banco é a fonte da verdade.',
    '',
  ]
  for (const t of GLOSSARIO_DA_0011) {
    linhas.push(
      `insert or ignore into glossario (chave, termo, curto, longo_md, publicado) values (${texto(t.chave)}, ${texto(t.termo)}, ${texto(t.curto)}, ${texto(t.longoMd)}, ${t.publicado ? 1 : 0});`,
    )
  }
  for (const r of REGRAS_MODALIDADE_DA_0011) {
    linhas.push(
      `insert or ignore into regra_modalidade (modalidade, texto_md, citacao_fonte, revisado_por, revisado_em) values (${texto(r.modalidade)}, ${texto(r.textoMd)}, ${texto(r.citacaoFonte)}, ${texto(r.revisadoPor)}, ${texto(r.revisadoEm)});`,
    )
  }
  return linhas.join('\n') + '\n'
}

/**
 * SQL da migration 0014: para cada termo ou regra que mudou desde a 0011, um `update` que só pega a
 * linha ainda igual à da 0011 (quem editou pelo painel fica com a edição). Termo novo: `insert or ignore`.
 */
export function sqlDaRevisaoDeConteudo(): string {
  const linhas = [
    '-- 0014_conteudo_revisado: glossário e regras de modalidade com as respostas de 14/12/2026',
    '-- (docs/perguntas-bruno.md, itens 9 a 19). Gerada de `sqlDaRevisaoDeConteudo`; `conteudo.test.ts` confere.',
    '-- Só troca a linha que ainda está como a 0011 semeou: edição feita no painel fica.',
    '',
  ]
  const antigos = new Map(GLOSSARIO_DA_0011.map((t) => [t.chave, t]))
  for (const t of GLOSSARIO_INICIAL) {
    const a = antigos.get(t.chave)
    if (!a) {
      linhas.push(
        `insert or ignore into glossario (chave, termo, curto, longo_md, publicado) values (${textoLongo(t.chave)}, ${textoLongo(t.termo)}, ${textoLongo(t.curto)}, ${textoLongo(t.longoMd)}, ${t.publicado ? 1 : 0});`,
      )
      continue
    }
    if (
      a.termo === t.termo &&
      a.curto === t.curto &&
      a.longoMd === t.longoMd &&
      a.publicado === t.publicado
    ) {
      continue
    }
    linhas.push(
      `update glossario set termo = ${textoLongo(t.termo)}, curto = ${textoLongo(t.curto)}, longo_md = ${textoLongo(t.longoMd)}, publicado = ${t.publicado ? 1 : 0} where chave = ${textoLongo(t.chave)} and termo = ${textoLongo(a.termo)} and curto = ${textoLongo(a.curto)} and longo_md = ${textoLongo(a.longoMd)};`,
    )
  }
  const regrasAntigas = new Map(REGRAS_MODALIDADE_DA_0011.map((r) => [r.modalidade, r]))
  for (const r of REGRAS_MODALIDADE_INICIAIS) {
    const a = regrasAntigas.get(r.modalidade)
    if (a && a.textoMd === r.textoMd && a.citacaoFonte === r.citacaoFonte) continue
    linhas.push(
      a
        ? `update regra_modalidade set texto_md = ${textoLongo(r.textoMd)}, citacao_fonte = ${textoLongo(r.citacaoFonte)} where modalidade = ${textoLongo(r.modalidade)} and texto_md = ${textoLongo(a.textoMd)};`
        : `insert or ignore into regra_modalidade (modalidade, texto_md, citacao_fonte, revisado_por, revisado_em) values (${textoLongo(r.modalidade)}, ${textoLongo(r.textoMd)}, ${textoLongo(r.citacaoFonte)}, ${textoLongo(r.revisadoPor)}, ${textoLongo(r.revisadoEm)});`,
    )
  }
  return linhas.join('\n') + '\n'
}
