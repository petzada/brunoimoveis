// Variáveis que só existem no ambiente local (simuladores, IA simulada, Sentry `local`) e nunca podem
// estar num Worker de produção (revisão de segurança Z.4). Um segredo esquecido no painel da
// Cloudflare sobrevive aos deploys: `MILLIONSEND_BASE_URL` ou `TELEGRAM_BASE_URL` mandariam a chave
// e o conteúdo dos e-mails e alertas para outro endereço, e `AMBIENTE=local` trocaria a IA, o DataJud
// e o OpenCage pelo simulador.
//
// Uso no deploy (lê da entrada padrão o JSON do `wrangler secret list --format json`):
//   pnpm exec wrangler secret list --config motor/wrangler.jsonc --format json \
//     | node scripts/variaveis-proibidas.mjs leiloes-motor
// Sai com erro e a lista de NOMES (nunca valores) se achar alguma.

/** `true` se o nome não pode existir em produção. */
export function variavelProibida(nome) {
  return (
    nome === 'AMBIENTE' || nome === 'IA_REAL' || nome === 'WOOVI_API_URL' || /_BASE_URL$/.test(nome)
  )
}

/** Os nomes proibidos de uma lista de segredos (`[{ name }]`) ou de um objeto de `vars`. */
export function proibidasEm(entrada) {
  const nomes = Array.isArray(entrada)
    ? entrada.map((item) => (typeof item === 'string' ? item : item?.name)).filter(Boolean)
    : Object.keys(entrada ?? {})
  return nomes.filter(variavelProibida)
}

async function principal() {
  const worker = process.argv[2] ?? 'worker'
  let texto = ''
  for await (const pedaco of process.stdin) texto += pedaco
  let lista
  try {
    lista = JSON.parse(texto.trim() || '[]')
  } catch {
    console.error(`::error::Não deu para ler a lista de segredos de ${worker}.`)
    process.exit(1)
  }
  const achadas = proibidasEm(lista)
  if (achadas.length > 0) {
    console.error(
      `::error::${worker} tem variável que só vale no ambiente local: ${achadas.join(', ')}. ` +
        `Apague com \`wrangler secret delete <NOME> --name ${worker}\` (docs/deploy-producao.md §5).`,
    )
    process.exit(1)
  }
  console.log(`${worker}: nenhuma variável do ambiente local.`)
}

if (process.argv[1]?.endsWith('variaveis-proibidas.mjs')) {
  await principal()
}
