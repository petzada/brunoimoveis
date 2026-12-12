// Lote offline da geocodificação (coleta.md §7, D40). Roda na máquina depois de cada coleta:
//   1. exporta do D1 os imóveis ativos sem `lat` (o filtro de `imoveisSemCoordenada`);
//   2. geocodifica com o geocodebr (R, CNEFE 2022) em `geocodebr.R`;
//   3. calcula o distrito (ponto-em-polígono, `shared/coleta/distritos.ts`, em `chaveDeLugar`) e o
//      geohash6;
//   4. grava no D1 pelo `wrangler d1 execute --file` (as colunas de `gravarGeocodificacoes`,
//      `geo_fonte = 'geocodebr'`) e imprime a cobertura.
// O que ficar sem coordenada ou abaixo de `logradouro` vai para o fallback online (fila
// `geocodificar`, OpenCage), que a rotina das 05:00 do motor enfileira depois de
// `ESPERA_PELO_LOTE_OFFLINE_MS`.
//
// Uso (da raiz do repositório; R com geocodebr 0.7, jsonlite):
//   pnpm exec tsx ferramentas/geocodificacao/geocodificar.ts [opções]
//     --persist-to <pasta>   estado do D1 local (padrão .wrangler/state)
//     --remoto               D1 de produção (wrangler --remote; precisa de login) em vez do local
//     --ufs SP,RJ            UFs (padrão: SP)
//     --limite <n>           só os n primeiros (teste)
//     --simular              não grava: só gera o SQL e o relatório
// Variáveis: RSCRIPT (caminho do Rscript), DADOS_LOCAIS (onde ficam entrada, saída, SQL e relatório;
// padrão .dados-locais). Nada disso vai para o git (D38).
//
// Depois de gravar: a compatibilidade dos imóveis geocodificados precisa ser recalculada (o distrito
// muda o valor de mercado). O lote offline não alcança a fila: grava `geo_em`, e a rotina das 05:00
// do motor enfileira `compatibilidade` dos gravados desde a rotina anterior (pedido #71 a).
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  entradaDoGeocodebr,
  relatorioDoLote,
  resultadosDoLote,
  sqlDaGravacao,
  sqlDosImoveisSemCoordenada,
  type ImovelExportado,
  type SaidaDoGeocodebr,
} from './lote'

const AQUI = dirname(fileURLToPath(import.meta.url))
const RAIZ = resolve(AQUI, '..', '..')
const RSCRIPT_PADRAO = 'C:/Program Files/R/R-4.6.2/bin/Rscript.exe'

interface Opcoes {
  persistTo: string
  remoto: boolean
  ufs: string[]
  limite: number | null
  simular: boolean
}

function lerOpcoes(argumentos: string[]): Opcoes {
  const opcoes: Opcoes = {
    persistTo: '.wrangler/state',
    remoto: false,
    ufs: ['SP'],
    limite: null,
    simular: false,
  }
  for (let i = 0; i < argumentos.length; i++) {
    const argumento = argumentos[i]
    const valor = () => {
      const proximo = argumentos[++i]
      if (!proximo) throw new Error(`${argumento} precisa de um valor`)
      return proximo
    }
    if (argumento === '--persist-to') opcoes.persistTo = valor()
    else if (argumento === '--remoto') opcoes.remoto = true
    else if (argumento === '--ufs')
      opcoes.ufs = valor()
        .split(',')
        .map((uf) => uf.trim().toUpperCase())
    else if (argumento === '--limite') opcoes.limite = Number(valor())
    else if (argumento === '--simular') opcoes.simular = true
    else throw new Error(`opção desconhecida: ${argumento}`)
  }
  return opcoes
}

function wrangler(opcoes: Opcoes, extra: string[]): string {
  const pacote = createRequire(import.meta.url).resolve('wrangler/package.json')
  const binario = join(dirname(pacote), 'bin', 'wrangler.js')
  const alvo = opcoes.remoto ? ['--remote'] : ['--local', '--persist-to', opcoes.persistTo]
  const saida = spawnSync(
    process.execPath,
    [binario, 'd1', 'execute', 'leiloes', ...alvo, '--config', 'wrangler.jsonc', ...extra],
    { cwd: RAIZ, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  )
  if (saida.status !== 0) {
    throw new Error(`wrangler falhou (${saida.status}): ${saida.stderr || saida.stdout}`)
  }
  return saida.stdout
}

function consultar<T>(opcoes: Opcoes, sql: string): T[] {
  const saida = wrangler(opcoes, ['--json', '--command', sql])
  const blocos = JSON.parse(saida.slice(saida.indexOf('['))) as { results: T[] }[]
  return blocos.flatMap((bloco) => bloco.results)
}

function main() {
  const opcoes = lerOpcoes(process.argv.slice(2))
  const dadosLocais = resolve(RAIZ, process.env.DADOS_LOCAIS ?? '.dados-locais')
  const pasta = join(dadosLocais, 'geocodificacao', new Date().toISOString().replace(/[:.]/g, '-'))
  mkdirSync(pasta, { recursive: true })

  // O D1 precisa das colunas das migrations 0007 (geo_fonte, geo_fallback_em) e 0008 (geo_em).
  const colunas = consultar<{ name: string }>(
    opcoes,
    "SELECT name FROM pragma_table_info('imovel')",
  ).map((coluna) => coluna.name)
  if (!colunas.includes('geo_fonte') || !colunas.includes('geo_em')) {
    throw new Error('o D1 não tem imovel.geo_em: aplique as migrations (pnpm db:migrate:local)')
  }

  let imoveis = consultar<ImovelExportado>(opcoes, sqlDosImoveisSemCoordenada(opcoes.ufs))
  if (opcoes.limite !== null) imoveis = imoveis.slice(0, opcoes.limite)
  console.log(`imóveis ativos sem coordenada (${opcoes.ufs.join(', ')}): ${imoveis.length}`)
  if (imoveis.length === 0) return

  const entrada = join(pasta, 'entrada.json')
  const saida = join(pasta, 'saida.json')
  writeFileSync(entrada, JSON.stringify(entradaDoGeocodebr(imoveis)))
  const rscript = process.env.RSCRIPT ?? (existsSync(RSCRIPT_PADRAO) ? RSCRIPT_PADRAO : 'Rscript')
  const r = spawnSync(rscript, [join(AQUI, 'geocodebr.R'), entrada, saida], {
    cwd: RAIZ,
    encoding: 'utf8',
    stdio: ['ignore', 'inherit', 'inherit'],
  })
  if (r.status !== 0) throw new Error(`geocodebr.R falhou (${r.status ?? r.error?.message})`)

  const saidas = JSON.parse(readFileSync(saida, 'utf8')) as SaidaDoGeocodebr[]
  const itens = resultadosDoLote(imoveis, saidas)
  const sql = join(pasta, 'gravar.sql')
  writeFileSync(sql, sqlDaGravacao(itens))
  const relatorio = relatorioDoLote(imoveis, itens)
  writeFileSync(join(pasta, 'relatorio.json'), JSON.stringify(relatorio, null, 2))

  if (!opcoes.simular && itens.length > 0) {
    wrangler(opcoes, ['--file', sql, '--yes'])
    console.log(`gravados ${itens.length} imóveis (geo_fonte = geocodebr)`)
  } else {
    console.log(`simulação: nada gravado (SQL em ${sql})`)
  }
  console.log(JSON.stringify(relatorio, null, 2))
  console.log(`arquivos do lote: ${pasta}`)
}

main()
