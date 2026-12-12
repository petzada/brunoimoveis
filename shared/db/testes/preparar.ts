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

// Trava de rede (AGENTS.md regra 8): nenhum teste chama serviço externo real. O `fetch` global só
// alcança hosts de teste; quem precisa de rede usa um `fetch` simulado (`vi.stubGlobal`, ou o `fetch`
// injetado nas dependências). Um teste que escape para a internet falha aqui, com o host no erro.
const HOSTS_DE_TESTE =
  /(^|\.)(teste|test|invalid|localhost|example)$|(^|\.)example\.(com|org|net)$|^127\.0\.0\.1$|^\[::1\]$/
const fetchOriginal = globalThis.fetch
globalThis.fetch = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(entrada instanceof Request ? entrada.url : String(entrada))
  if (!HOSTS_DE_TESTE.test(url.hostname)) {
    throw new Error(
      `Teste tentou sair para a rede (${url.hostname}): use um fetch simulado (AGENTS.md regra 8).`,
    )
  }
  return fetchOriginal(entrada, init)
}) as typeof fetch
