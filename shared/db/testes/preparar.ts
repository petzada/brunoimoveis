// Roda antes de cada arquivo de teste do projeto `workers`: limpa o D1 e aplica as migrations
// (inclusive as sementes de 0002). Cada arquivo começa com o banco no estado de um deploy novo.
import { applyD1Migrations, reset } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { esvaziar } from './esvaziar'

await reset()
// O `reset()` nem sempre apaga (visto no Garimpo): o que sobrar sai aqui.
const sobras = await esvaziar(env.DB)
if (sobras.length > 0) {
  console.warn(
    `preparar: o reset() deixou ${sobras.length} tabelas; apagadas antes das migrations.`,
  )
}
await applyD1Migrations(env.DB, env.MIGRATIONS_DE_TESTE)
