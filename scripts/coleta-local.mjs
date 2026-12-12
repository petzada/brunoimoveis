// `pnpm coleta:local`: dispara a rotina de coleta no motor LOCAL (`pnpm dev:motor`), que enfileira
// `coleta` para cada fonte com a flag `coletor_<fonte>` ligada (D44) e popula o D1 local
// (`.wrangler/state`) com os imóveis reais. Faz UMA coleta de verdade, dentro das regras da coleta
// (robots.txt, limite de taxa; 302/403/captcha param a fonte). Pedido serial #24.
//
//   pnpm db:migrate:local
//   pnpm dev:motor                       (outro terminal; porta 8787)
//   pnpm coleta:local
//
// Outra sessão pode já estar ouvindo a 8787 (aí as requisições vão para o motor DELA, com outro D1):
// confira a porta antes (`netstat -ano | findstr :8787`), suba o motor em uma porta livre
//   pnpm exec wrangler dev --local --config motor/wrangler.jsonc --port 8797 --persist-to .wrangler/state
// e rode `PORTA_MOTOR=8797 pnpm coleta:local`. Nunca mate um processo que não é seu. Rode UMA vez: cada
// chamada é uma coleta de verdade.
//
// O `time` é um instante qualquer às 05:00 em São Paulo (08:00 UTC), o horário da rotina de coleta.
const porta = process.env.PORTA_MOTOR || '8787'
const instante = Date.UTC(2026, 11, 14, 8, 0)
const url = `http://127.0.0.1:${porta}/cdn-cgi/local/scheduled?time=${instante}`

try {
  const resposta = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  const corpo = await resposta.text()
  if (!resposta.ok) {
    console.error(`O motor respondeu ${resposta.status}: ${corpo}`)
    process.exit(1)
  }
  console.log(
    `Rotina disparada no motor local (porta ${porta}). A coleta roda na fila: acompanhe o log do ` +
      '`pnpm dev:motor`.',
  )
} catch (erro) {
  console.error(
    `Não consegui falar com o motor em ${url} (${erro instanceof Error ? erro.message : erro}).\n` +
      'Suba `pnpm dev:motor` antes; se a porta estiver com outra sessão, use PORTA_MOTOR.',
  )
  process.exit(1)
}
