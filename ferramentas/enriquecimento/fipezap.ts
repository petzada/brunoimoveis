// Carga mensal do aluguel por m² (D.2; mercado.md §2, D32).
//
//   1. baixar https://downloads.fipe.org.br/indices/fipezap/fipezap-serieshistoricas.xlsx em
//      `$DADOS_LOCAIS/fipezap/` (ou `--baixar`, que baixa com User-Agent identificado);
//   2. pnpm exec tsx ferramentas/enriquecimento/fipezap.ts [--baixar] [--aplicar | --remoto]
//
// Converte as abas (xlsx_para_csv.py), lê o R$/m² de locação mais recente de cada cidade (total e
// por dormitórios) e gera `$DADOS_LOCAIS/fipezap/aluguel_m2_<AAAA-MM>.sql`. A série é "todos os
// direitos reservados": nada dela vai para o git; o banco guarda só o número usado e o mês.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AluguelM2 } from '../../shared/contratos/mercado'
import { sqlDosAlugueisM2 } from '../../shared/mercado/carga-sql'
import { aluguelDaAba } from '../../shared/mercado/fipezap'
import {
  converterXlsx,
  d1,
  lerAbasConvertidas,
  pastaDosDadosLocais,
  temOpcao,
  USER_AGENT,
} from '../itbi/comum'

const ENDERECO = 'https://downloads.fipe.org.br/indices/fipezap/fipezap-serieshistoricas.xlsx'

async function main() {
  const pasta = join(pastaDosDadosLocais(), 'fipezap')
  mkdirSync(pasta, { recursive: true })
  const xlsx = join(pasta, 'fipezap-serieshistoricas.xlsx')
  if (temOpcao('--baixar')) {
    const resposta = await fetch(ENDERECO, { headers: { 'user-agent': USER_AGENT }, redirect: 'manual' })
    if (resposta.status !== 200) throw new Error(`FipeZAP respondeu ${resposta.status}: parando.`)
    writeFileSync(xlsx, Buffer.from(await resposta.arrayBuffer()))
  }
  const csv = join(pasta, 'csv')
  converterXlsx(xlsx, csv)

  const linhas: AluguelM2[] = []
  const ignoradas: string[] = []
  for (const aba of lerAbasConvertidas(csv)) {
    const daCidade = aluguelDaAba(aba.nome, aba.linhas)
    if (daCidade?.length) linhas.push(...daCidade)
    else ignoradas.push(aba.nome)
  }
  if (linhas.length === 0) throw new Error('nenhuma cidade com aluguel: o formato da planilha mudou?')
  const referencia = linhas.map((linha) => linha.referencia).sort().at(-1)!
  const saida = join(pasta, `aluguel_m2_${referencia}.sql`)
  writeFileSync(saida, `${sqlDosAlugueisM2(linhas)}\n`)
  const saoPaulo = linhas.filter((linha) => linha.municipio === 'SAO PAULO')
  console.error(
    JSON.stringify(
      {
        cidades: new Set(linhas.map((linha) => linha.municipio)).size,
        linhas: linhas.length,
        referencia,
        saoPaulo,
        abasIgnoradas: ignoradas,
        sql: saida,
      },
      null,
      2,
    ),
  )
  if (temOpcao('--aplicar') || temOpcao('--remoto')) {
    d1({ arquivo: saida, remoto: temOpcao('--remoto') })
    console.error(`aplicado no D1 ${temOpcao('--remoto') ? 'remoto' : 'local'}`)
  }
}

main().catch((erro) => {
  console.error(erro instanceof Error ? erro.message : erro)
  process.exit(1)
})
