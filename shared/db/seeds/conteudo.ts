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
import seedDoGlossario from '../../glossario/seed.json'
import seedDasRegras from '../../../docs/conteudo/regras-modalidade.json'
import { seedGlossarioSchema, seedRegrasModalidadeSchema } from '../../contratos/conteudo'

/** Nome do arquivo da migration (em `shared/db/migrations`). */
export const MIGRATION_DAS_SEMENTES_DE_CONTEUDO = '0011_sementes_conteudo.sql'

export const GLOSSARIO_INICIAL = seedGlossarioSchema.parse(seedDoGlossario)
export const REGRAS_MODALIDADE_INICIAIS = seedRegrasModalidadeSchema.parse(seedDasRegras)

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

/** SQL da migration 0011 (cabeçalho + um `insert or ignore` por linha). */
export function sqlDasSementesDeConteudo(): string {
  const linhas = [
    '-- 0011_sementes_conteudo (fatia 6, Z.1): glossário e regras de modalidade da frente G.',
    '-- Gerada de `shared/db/seeds/conteudo.ts` (sqlDasSementesDeConteudo); `conteudo.test.ts` confere.',
    '-- `insert or ignore`: não pisa no que o painel já editou. Daqui em diante o banco é a fonte da verdade.',
    '',
  ]
  for (const t of GLOSSARIO_INICIAL) {
    linhas.push(
      `insert or ignore into glossario (chave, termo, curto, longo_md, publicado) values (${texto(t.chave)}, ${texto(t.termo)}, ${texto(t.curto)}, ${texto(t.longoMd)}, ${t.publicado ? 1 : 0});`,
    )
  }
  for (const r of REGRAS_MODALIDADE_INICIAIS) {
    linhas.push(
      `insert or ignore into regra_modalidade (modalidade, texto_md, citacao_fonte, revisado_por, revisado_em) values (${texto(r.modalidade)}, ${texto(r.textoMd)}, ${texto(r.citacaoFonte)}, ${texto(r.revisadoPor)}, ${texto(r.revisadoEm)});`,
    )
  }
  return linhas.join('\n') + '\n'
}
