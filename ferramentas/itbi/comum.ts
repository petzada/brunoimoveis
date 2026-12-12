// Utilidades dos scripts offline de mercado (ITBI, GeoSampa, FipeZAP): argumentos, pastas, CSV,
// D1 local pelo wrangler.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Identificação nas requisições (coleta ética: sem se passar por navegador). */
export const USER_AGENT = 'brunoimoveis-mercado/1.0 (dados abertos; uso interno)'

export const RAIZ_DO_REPOSITORIO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

export function argumento(nome: string): string | undefined {
  const posicao = process.argv.indexOf(nome)
  return posicao >= 0 ? process.argv[posicao + 1] : undefined
}

export const temOpcao = (nome: string) => process.argv.includes(nome)

/**
 * Raiz do checkout principal (numa worktree, o repositório de onde ela saiu): é lá que ficam o D1
 * local (`.wrangler/state`) e `.dados-locais/`.
 */
export function raizPrincipal(): string {
  try {
    const comum = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: RAIZ_DO_REPOSITORIO,
      encoding: 'utf8',
    }).trim()
    return dirname(comum)
  } catch {
    return RAIZ_DO_REPOSITORIO
  }
}

/** `DADOS_LOCAIS` (worktrees) ou `.dados-locais/` na raiz principal (AGENTS.md regra 9). */
export function pastaDosDadosLocais(): string {
  return process.env.DADOS_LOCAIS ?? join(raizPrincipal(), '.dados-locais')
}

/** Lê um CSV (RFC 4180: aspas, vírgulas e quebras de linha dentro de aspas). */
export function lerCsv(texto: string): string[][] {
  const linhas: string[][] = []
  let linha: string[] = []
  let campo = ''
  let aspas = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]!
    if (aspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          campo += '"'
          i++
        } else aspas = false
      } else campo += c
      continue
    }
    if (c === '"') aspas = true
    else if (c === ',') {
      linha.push(campo)
      campo = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++
      linha.push(campo)
      linhas.push(linha)
      linha = []
      campo = ''
    } else campo += c
  }
  if (campo || linha.length) {
    linha.push(campo)
    linhas.push(linha)
  }
  return linhas
}

/** As abas convertidas por `xlsx_para_csv.py` (`abas.json` + um CSV por aba). */
export function lerAbasConvertidas(pasta: string): { nome: string; linhas: string[][] }[] {
  const manifesto = join(pasta, 'abas.json')
  if (!existsSync(manifesto)) throw new Error(`sem ${manifesto}: rode xlsx_para_csv.py antes`)
  const abas = JSON.parse(readFileSync(manifesto, 'utf8')) as { nome: string; arquivo: string }[]
  return abas.map((aba) => ({
    nome: aba.nome,
    linhas: lerCsv(readFileSync(join(pasta, aba.arquivo), 'utf8')),
  }))
}

/** Python para o conversor de xlsx (`PYTHON` ou `python`). */
export function converterXlsx(arquivo: string, saida: string, abas?: string): void {
  const python = process.env.PYTHON ?? 'python'
  const script = join(RAIZ_DO_REPOSITORIO, 'ferramentas', 'itbi', 'xlsx_para_csv.py')
  execFileSync(python, ['-I', script, arquivo, saida, ...(abas ? ['--abas', abas] : [])], {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  })
}

/**
 * Roda SQL no D1 `leiloes` pelo wrangler: local (`--persist-to <raiz principal>/.wrangler/state`, o
 * mesmo de `pnpm db:migrate:local` e `pnpm dev`; `D1_LOCAL` troca a pasta) ou remoto. Devolve as
 * linhas do resultado.
 */
export function d1(
  opcoes: { arquivo?: string; comando?: string; remoto?: boolean; persistirEm?: string },
): unknown[] {
  const persistir =
    opcoes.persistirEm ?? process.env.D1_LOCAL ?? join(raizPrincipal(), '.wrangler', 'state')
  const args = [
    join(RAIZ_DO_REPOSITORIO, 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
    'd1',
    'execute',
    'leiloes',
    '--config',
    join(RAIZ_DO_REPOSITORIO, 'wrangler.jsonc'),
    ...(opcoes.remoto ? ['--remote'] : ['--local', '--persist-to', persistir]),
    ...(opcoes.arquivo ? ['--file', opcoes.arquivo] : ['--command', opcoes.comando ?? '']),
    '--json',
  ]
  // Node direto no wrangler (sem shell: no Windows o shell juntaria os argumentos do SQL).
  const saida = execFileSync(process.execPath, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 256 * 1024 * 1024,
  })
  const inicio = saida.indexOf('[')
  const resultado = JSON.parse(saida.slice(inicio)) as { results?: unknown[] }[]
  return resultado.flatMap((item) => item.results ?? [])
}
