// Cobertura do `preco_m2` (mercado.md §5): % dos imóveis ativos da Caixa em São Paulo (apartamento e
// casa) cujo distrito tem mediana de mercado com `n ≥ 10`, no D1 local da raiz.
//
//   pnpm exec tsx ferramentas/itbi/cobertura.ts
//
// O distrito oficial do imóvel é o que a frente A grava (A5, geocodificação + ponto-em-polígono). Para
// os imóveis ainda sem distrito, o relatório estima um pelo bairro do CSV da Caixa: o distrito mais
// comum desse bairro nas guias do ITBI (SQL → quadra → distrito). É só uma estimativa para medir a
// cobertura antes do A5; o cálculo da ficha usa apenas `imovel.distrito`.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { chaveDeLugar } from '../../shared/contratos/mercado'
import { MINIMO_DE_TRANSACOES, MUNICIPIO_SAO_PAULO, indicesDasColunas } from '../../shared/mercado/itbi'
import { d1, lerAbasConvertidas, pastaDosDadosLocais } from './comum'
import { carregarBaseDeDistritos } from './distritos'

interface LinhaImovel {
  id: string
  tipo: 'apartamento' | 'casa'
  bairro: string | null
  distrito: string | null
}

function bairroParaDistrito(dados: string): Map<string, string> {
  const base = carregarBaseDeDistritos(join(dados, 'geosampa'))
  const contagem = new Map<string, Map<string, number>>()
  const pasta = join(dados, 'itbi-sp', 'csv')
  for (const ano of readdirSync(pasta)) {
    for (const aba of lerAbasConvertidas(join(pasta, ano))) {
      const [cabecalho, ...linhas] = aba.linhas
      if (!cabecalho || !indicesDasColunas(cabecalho)) continue
      const nomes = cabecalho.map((nome) => chaveDeLugar(nome ?? ''))
      const colunaSql = nomes.findIndex((nome) => nome.includes('CADASTRO'))
      const colunaBairro = nomes.findIndex((nome) => nome === 'BAIRRO')
      for (const linha of linhas) {
        const bairro = chaveDeLugar(linha[colunaBairro] ?? '')
        if (!bairro) continue
        const { distrito } = base.distritoDoSql(linha[colunaSql] ?? '')
        if (!distrito) continue
        const porDistrito = contagem.get(bairro) ?? new Map<string, number>()
        porDistrito.set(distrito, (porDistrito.get(distrito) ?? 0) + 1)
        contagem.set(bairro, porDistrito)
      }
    }
  }
  return new Map(
    [...contagem].map(([bairro, porDistrito]) => [
      bairro,
      [...porDistrito].sort((a, b) => b[1] - a[1])[0]![0],
    ]),
  )
}

function main() {
  const imoveis = d1({
    comando:
      "select id, tipo, bairro, distrito from imovel where fonte_id = 'caixa' and uf = 'SP' " +
      `and cidade = '${MUNICIPIO_SAO_PAULO}' and status = 'ativo' and tipo in ('apartamento', 'casa')`,
  }) as LinhaImovel[]
  const precos = d1({
    comando:
      "select distrito, tipo, n from preco_m2 p where natureza = 'mercado' and distrito <> '' " +
      `and municipio = '${MUNICIPIO_SAO_PAULO}' and periodo_fim = (select max(periodo_fim) from preco_m2 ` +
      'where municipio = p.municipio and natureza = p.natureza)',
  }) as { distrito: string; tipo: string; n: number }[]
  const comDado = new Set(
    precos.filter((p) => p.n >= MINIMO_DE_TRANSACOES).map((p) => `${p.distrito}|${p.tipo}`),
  )

  const estimar = bairroParaDistrito(pastaDosDadosLocais())
  const resumo = {
    imoveis: imoveis.length,
    comDistritoOficial: 0,
    cobertosPeloDistritoOficial: 0,
    estimadosPeloBairro: 0,
    cobertosPelaEstimativa: 0,
    semDistrito: 0,
  }
  const descobertos = new Map<string, number>()
  for (const imovel of imoveis) {
    if (imovel.distrito) {
      resumo.comDistritoOficial += 1
      if (comDado.has(`${imovel.distrito}|${imovel.tipo}`)) resumo.cobertosPeloDistritoOficial += 1
      continue
    }
    const estimado = imovel.bairro ? estimar.get(chaveDeLugar(imovel.bairro)) : undefined
    if (!estimado) {
      resumo.semDistrito += 1
      const chave = imovel.bairro ? chaveDeLugar(imovel.bairro) : '(sem bairro)'
      descobertos.set(chave, (descobertos.get(chave) ?? 0) + 1)
      continue
    }
    resumo.estimadosPeloBairro += 1
    if (comDado.has(`${estimado}|${imovel.tipo}`)) resumo.cobertosPelaEstimativa += 1
  }
  const pct = (parte: number, todo: number) => (todo ? `${((100 * parte) / todo).toFixed(1)}%` : '—')
  console.log(
    JSON.stringify(
      {
        ...resumo,
        coberturaOficial: pct(resumo.cobertosPeloDistritoOficial, resumo.comDistritoOficial),
        coberturaEstimada: pct(
          resumo.cobertosPeloDistritoOficial + resumo.cobertosPelaEstimativa,
          resumo.comDistritoOficial + resumo.estimadosPeloBairro,
        ),
        coberturaSobreTodos: pct(
          resumo.cobertosPeloDistritoOficial + resumo.cobertosPelaEstimativa,
          resumo.imoveis,
        ),
        bairrosSemEstimativa: Object.fromEntries(
          [...descobertos].sort((a, b) => b[1] - a[1]).slice(0, 15),
        ),
      },
      null,
      2,
    ),
  )
}

main()
