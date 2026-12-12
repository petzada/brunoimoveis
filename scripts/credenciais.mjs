// Prepara e confere as credenciais locais em .dev.vars (arquivo ignorado pelo git). Copiado do
// Garimpo (D20). Uso: node scripts/credenciais.mjs
// Cria o arquivo a partir de .dev.vars.example (sem apagar o que já foi preenchido), gera os segredos
// locais que podem ser aleatórios e mostra o que falta. Nunca mostra valores.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'

const ARQUIVO = '.dev.vars'
const EXEMPLO = '.dev.vars.example'

/** Segredos de operacao.md §2 e quando passam a ser necessários. */
export const ITENS = [
  ['GOOGLE_CLIENT_ID', 'login com Google (opcional no local: o link mágico basta)'],
  ['GOOGLE_CLIENT_SECRET', 'login com Google (opcional no local)'],
  ['ANTHROPIC_API_KEY', 'só com IA_REAL=1 (evals) e na fatia 6 (local: simulador)'],
  ['OPENROUTER_API_KEY', 'Jev (D39), só com IA_REAL=1 e na fatia 6 (local: simulador)'],
  ['OPENCAGE_API_KEY', 'geocodificação de fallback, fatia 6 (local: simulador)'],
  ['DATAJUD_API_KEY', 'processos no DataJud, fatia 6 (local: simulador)'],
  ['SENTRY_DSN', 'fatia 6'],
  ['TELEGRAM_BOT_TOKEN', 'alertas da equipe, fatia 6 (local: simulador)'],
  ['TELEGRAM_CHAT_ID', 'alertas da equipe, fatia 6 (local: simulador)'],
  ['EMAILS_FUNDADORES', 'e-mails que nascem fundadores (dado pessoal: só aqui)'],
  ['WHATSMIAU_API_KEY', 'M1 (local: simulador)'],
  ['WOOVI_APP_ID', 'M1'],
  ['ABACATEPAY_API_KEY', 'M1'],
]

/** Gerados aqui quando vazios (valores locais; produção tem os seus no Wrangler). */
const GERADOS = {
  BETTER_AUTH_SECRET: () => randomBytes(32).toString('hex'),
  CHAVE_CIFRA_PERFIL: () => randomBytes(32).toString('base64'),
  CHAVE_CIFRA_PII: () => randomBytes(32).toString('base64'),
}

export function lerVars(texto) {
  const valores = {}
  for (const linha of texto.split(/\r?\n/)) {
    const achou = linha.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
    if (achou) valores[achou[1]] = achou[2].trim().replace(/^"(.*)"$/, '$1')
  }
  return valores
}

function principal() {
  const valores = {}
  if (existsSync(EXEMPLO)) Object.assign(valores, lerVars(readFileSync(EXEMPLO, 'utf8')))
  if (existsSync(ARQUIVO)) {
    for (const [chave, valor] of Object.entries(lerVars(readFileSync(ARQUIVO, 'utf8')))) {
      if (valor) valores[chave] = valor
      else valores[chave] ??= ''
    }
  }
  for (const [chave] of ITENS) valores[chave] ??= ''
  for (const [chave, gerar] of Object.entries(GERADOS)) valores[chave] ||= gerar()

  const linhas = Object.entries(valores).map(([chave, valor]) => `${chave}="${valor}"`)
  writeFileSync(ARQUIVO, `${linhas.join('\n')}\n`, 'utf8')

  console.log(`\nSituação de ${ARQUIVO}:`)
  for (const [chave, quando] of ITENS) {
    console.log(`  ${valores[chave] ? 'ok      ' : 'faltando'}  ${chave} (${quando})`)
  }
  console.log(`  ok        ${Object.keys(GERADOS).join(', ')} (gerados para o local)\n`)
}

// Só roda quando chamado direto (o teste importa sem executar).
if (process.argv[1]?.endsWith('credenciais.mjs')) {
  principal()
}
