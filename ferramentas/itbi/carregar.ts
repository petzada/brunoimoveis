// Carga mensal do preço do m² de São Paulo (D.1; mercado.md §1). Roda na máquina (e, quando o
// repositório remoto existir, no GitHub Actions mensal `mercado.yml`).
//
//   1. baixar os xlsx do ITBI (ano corrente e anterior) em `$DADOS_LOCAIS/itbi-sp/` — página
//      https://prefeitura.sp.gov.br/web/fazenda/w/acesso_a_informacao/31501 (robots.txt permite);
//   2. converter as abas mensais em CSV:
//        python -I ferramentas/itbi/xlsx_para_csv.py <xlsx> $DADOS_LOCAIS/itbi-sp/csv/<ano> --abas "^[A-Z]{3}-\d{4}$"
//      (ou `--xlsx <arquivo>` aqui, que chama o conversor);
//   3. baixar as quadras e os distritos do GeoSampa (`geosampa.ts`, uma vez);
//   4. pnpm exec tsx ferramentas/itbi/carregar.ts [--fim AAAA-MM] [--fator 1.0] [--aplicar | --remoto]
//
// Saída: `$DADOS_LOCAIS/itbi-sp/preco_m2_<fim>.sql` (upsert com as chaves de `preco_m2`) e um
// relatório no stderr (descartes por motivo, distrito achado, grupos com e sem dado). `--aplicar`
// grava no D1 local da raiz (`.wrangler/state`, o de `pnpm db:migrate:local`); `--remoto`, no D1 de
// produção (só pelo GitHub Actions, AGENTS.md regra 9).
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { PrecoM2 } from '../../shared/contratos/mercado'
import { PREMISSAS_INICIAIS } from '../../shared/db/seeds/inicial'
import { sqlDosPrecosM2 } from '../../shared/mercado/carga-sql'
import {
  calcularPrecosM2,
  classificar,
  indicesDasColunas,
  transacaoDaLinha,
  type MotivoDescarte,
  type TransacaoClassificada,
} from '../../shared/mercado/itbi'
import {
  argumento,
  converterXlsx,
  d1,
  lerAbasConvertidas,
  pastaDosDadosLocais,
  temOpcao,
} from './comum'
import { carregarBaseDeDistritos } from './distritos'

const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ']

/** `OUT-2026` → `2026-10`. */
function mesDaAba(nome: string): string | null {
  const achado = nome.trim().toUpperCase().match(/^([A-Z]{3})-(\d{4})$/)
  if (!achado) return null
  const mes = MESES.indexOf(achado[1]!)
  return mes < 0 ? null : `${achado[2]}-${String(mes + 1).padStart(2, '0')}`
}

export interface ResultadoDoItbi {
  precos: PrecoM2[]
  grupos: ReturnType<typeof calcularPrecosM2>['grupos']
  descartes: Partial<Record<MotivoDescarte | 'linha', number>>
  niveis: { quadra: number; setor: number; nenhum: number }
  lidas: number
  classificadas: number
  quadrasComDistrito: number
  fim: string
}

/** Lê as abas convertidas de `<dados>/itbi-sp/csv/<ano>/`, acha os distritos e calcula as medianas. */
export function processarItbi(opcoes: {
  dados: string
  fim?: string
  fator: number
  geosampa?: string
}): ResultadoDoItbi {
  const pastaCsv = join(opcoes.dados, 'itbi-sp', 'csv')
  if (!existsSync(pastaCsv)) throw new Error(`sem ${pastaCsv}: converta os xlsx antes`)
  const base = carregarBaseDeDistritos(opcoes.geosampa ?? join(opcoes.dados, 'geosampa'))

  const descartes: ResultadoDoItbi['descartes'] = {}
  const niveis = { quadra: 0, setor: 0, nenhum: 0 }
  const classificadas: { transacao: TransacaoClassificada; distrito: string | null }[] = []
  let ultimoMes = ''
  let lidas = 0

  for (const ano of readdirSync(pastaCsv).sort()) {
    for (const aba of lerAbasConvertidas(join(pastaCsv, ano))) {
      const mes = mesDaAba(aba.nome)
      if (!mes) continue
      if (mes > ultimoMes) ultimoMes = mes
      const [cabecalho, ...linhas] = aba.linhas
      const indices = cabecalho ? indicesDasColunas(cabecalho) : null
      if (!indices) {
        console.error(`aba ${aba.nome} (${ano}) sem as colunas esperadas: ignorada`)
        continue
      }
      for (const linha of linhas) {
        lidas += 1
        const transacao = transacaoDaLinha(linha, indices)
        if (!transacao) {
          descartes.linha = (descartes.linha ?? 0) + 1
          continue
        }
        const resultado = classificar(transacao)
        if (!resultado.ok) {
          descartes[resultado.motivo] = (descartes[resultado.motivo] ?? 0) + 1
          continue
        }
        const { distrito, nivel } = base.distritoDoSql(resultado.transacao.sql)
        niveis[nivel] += 1
        classificadas.push({ transacao: resultado.transacao, distrito })
      }
    }
  }

  const fim = opcoes.fim ?? ultimoMes
  if (!/^\d{4}-\d{2}$/.test(fim)) throw new Error('fim precisa ser AAAA-MM')
  const { precos, grupos } = calcularPrecosM2(classificadas, {
    fim,
    fatorAreaPrivativa: opcoes.fator,
    subprefeituraDoDistrito: base.subprefeituraDoDistrito,
  })
  return {
    precos,
    grupos,
    descartes,
    niveis,
    lidas,
    classificadas: classificadas.length,
    quadrasComDistrito: base.quadras,
    fim,
  }
}

function main() {
  const dados = pastaDosDadosLocais()
  const pastaItbi = join(dados, 'itbi-sp')
  const xlsx = argumento('--xlsx')
  if (xlsx) {
    const ano = basename(xlsx).match(/20\d{2}/)?.[0] ?? 'ano'
    converterXlsx(xlsx, join(pastaItbi, 'csv', ano), '^[A-Z]{3}-\\d{4}$')
  }
  const fator = Number(argumento('--fator') ?? PREMISSAS_INICIAIS.fator_area_privativa.valor)
  const { precos, grupos, descartes, niveis, lidas, classificadas, quadrasComDistrito, fim } =
    processarItbi({ dados, fim: argumento('--fim'), fator, geosampa: argumento('--geosampa') })

  const saida = argumento('--saida') ?? join(pastaItbi, `preco_m2_${fim}.sql`)
  writeFileSync(saida, `${sqlDosPrecosM2(precos)}\n`)

  const contagem = (filtro: (g: (typeof grupos)[number]) => boolean) => grupos.filter(filtro).length
  console.error(
    JSON.stringify(
      {
        linhasLidas: lidas,
        descartes,
        classificadas,
        distritoAchado: niveis,
        fim,
        fatorAreaPrivativa: fator,
        quadrasComDistrito,
        linhasPrecoM2: precos.length,
        grupos: Object.fromEntries(
          (['apartamento', 'casa'] as const).flatMap((tipo) =>
            (['mercado', 'arrematacao'] as const).map((natureza) => [
              `${tipo}/${natureza}`,
              {
                distrito: contagem((g) => g.tipo === tipo && g.natureza === natureza && g.origem === 'distrito'),
                subprefeitura: contagem(
                  (g) => g.tipo === tipo && g.natureza === natureza && g.origem === 'subprefeitura',
                ),
                semDado: contagem((g) => g.tipo === tipo && g.natureza === natureza && g.origem === 'sem_dado'),
              },
            ]),
          ),
        ),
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

// Só roda como script (o teste local importa `processarItbi`).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
