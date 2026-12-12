// Substituto do `prettier` nos bundles (motor e web). O `@react-email/render` só carrega o prettier
// (`import('prettier/standalone')` e `import('prettier/plugins/html')`) quando alguém pede
// `render(..., { pretty: true })`, o que os modelos de `./modelos` nunca fazem; mesmo assim o
// bundler segue o `import()` dinâmico e embutia ~320 KiB. `motor/wrangler.jsonc` (`alias`) e
// `next.config.ts` (webpack `resolve.alias`) apontam os dois módulos para cá.
const MENSAGEM = 'prettier fora do bundle: não use render(..., { pretty: true }) nos e-mails'

export function format(): never {
  throw new Error(MENSAGEM)
}

const semPrettier = { format }
export default semPrettier
