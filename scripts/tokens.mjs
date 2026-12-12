// Gera `src/app/tokens.css` a partir de `docs/telas/tokens.css` (fonte única dos tokens, frente E):
// o bloco `:root` vira `@theme`, para o Tailwind 4 criar as classes (bg-cabe-bg, rounded-lg, ...)
// e publicar as mesmas variáveis no `:root`. Uso: node scripts/tokens.mjs
// O teste `scripts/tokens.test.mjs` falha se o arquivo gerado ficar para trás.
import { readFileSync, writeFileSync } from 'node:fs'

export const ORIGEM = 'docs/telas/tokens.css'
export const DESTINO = 'src/app/tokens.css'

export function gerarTokens(fonte) {
  const inicio = fonte.indexOf(':root {')
  if (inicio === -1) throw new Error(`${ORIGEM} sem bloco :root`)
  const fim = fonte.indexOf('\n}', inicio)
  const corpo = fonte.slice(inicio + ':root {'.length, fim)
  const resto = fonte.slice(fim + 2).trim()
  return [
    `/* GERADO por scripts/tokens.mjs a partir de ${ORIGEM}. Não edite aqui: mude a origem e rode o script. */`,
    `@theme {${corpo}\n}`,
    resto,
    '',
  ].join('\n')
}

if (process.argv[1]?.endsWith('tokens.mjs')) {
  writeFileSync(DESTINO, gerarTokens(readFileSync(ORIGEM, 'utf8')), 'utf8')
  console.log(`${DESTINO} atualizado.`)
}
