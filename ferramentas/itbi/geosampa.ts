// Baixa do GeoSampa (WFS público da Prefeitura de SP) o que o ITBI precisa para achar o distrito de
// cada transação (mercado.md §1.5):
// - `distrito_municipal` (96 polígonos, com a subprefeitura de cada um) → `distritos.json`;
// - `quadra_fiscal` (cerca de 64 mil polígonos) → só o centroide de cada quadra, em `quadras.json`
//   (`[{ setor, quadra, x, y }]`). O SQL do ITBI começa por setor (3 dígitos) e quadra (3 dígitos).
// Coordenadas no sistema nativo do GeoSampa (SIRGAS 2000 / UTM 23S), as mesmas dos distritos.
//
// Uso (uma vez por ano basta; as quadras mudam pouco):
//   pnpm exec tsx ferramentas/itbi/geosampa.ts [--saida <pasta>]
// Padrão: `$DADOS_LOCAIS/geosampa` (ou `.dados-locais/geosampa`). Coleta educada: páginas de 5.000
// feições, 2 s entre pedidos, User-Agent identificado; 403/429/captcha → para.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { centroide, type GeometriaPoligonal } from '../../shared/mercado/geo'
import { argumento, pastaDosDadosLocais, USER_AGENT } from './comum'

const WFS = 'https://wfs.geosampa.prefeitura.sp.gov.br/geoserver/geoportal/wfs'
const POR_PAGINA = 5000
const PAUSA_MS = 2000

interface Feicao {
  properties: Record<string, unknown>
  geometry: GeometriaPoligonal | null
}

const esperar = (ms: number) => new Promise((resolver) => setTimeout(resolver, ms))

async function pagina(camada: string, propriedades: string[], inicio: number, ordem: string) {
  const url = new URL(WFS)
  url.search = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'GetFeature',
    outputFormat: 'application/json',
    typeNames: `geoportal:${camada}`,
    propertyName: propriedades.join(','),
    sortBy: ordem,
    count: String(POR_PAGINA),
    startIndex: String(inicio),
  }).toString()
  const resposta = await fetch(url, { headers: { 'user-agent': USER_AGENT }, redirect: 'manual' })
  if (resposta.status !== 200) {
    throw new Error(
      `GeoSampa respondeu ${resposta.status} em ${camada} (início ${inicio}): parando (coleta ética).`,
    )
  }
  const corpo = (await resposta.json()) as { features: Feicao[] }
  return corpo.features
}

async function todas(
  camada: string,
  propriedades: string[],
  ordem: string,
  aoReceber: (feicoes: Feicao[]) => void,
) {
  for (let inicio = 0; ; inicio += POR_PAGINA) {
    const feicoes = await pagina(camada, propriedades, inicio, ordem)
    aoReceber(feicoes)
    console.error(`${camada}: ${inicio + feicoes.length}`)
    if (feicoes.length < POR_PAGINA) return
    await esperar(PAUSA_MS)
  }
}

async function main() {
  const saida = argumento('--saida') ?? join(pastaDosDadosLocais(), 'geosampa')
  await mkdir(saida, { recursive: true })

  const distritos: Feicao[] = []
  await todas(
    'distrito_municipal',
    ['cd_distrito_municipal', 'nm_distrito_municipal', 'sg_distrito_municipal', 'cd_identificador_subprefeitura', 'ge_poligono'],
    'cd_distrito_municipal',
    (feicoes) => distritos.push(...feicoes),
  )
  await writeFile(
    join(saida, 'distritos.json'),
    JSON.stringify({ type: 'FeatureCollection', features: distritos }),
  )
  await esperar(PAUSA_MS)

  const quadras: { setor: string; quadra: string; x: number; y: number }[] = []
  let semGeometria = 0
  await todas(
    'quadra_fiscal',
    ['cd_setor_fiscal', 'cd_quadra_fiscal', 'cd_identificador', 'ge_poligono'],
    'cd_identificador',
    (feicoes) => {
      for (const feicao of feicoes) {
        const ponto = feicao.geometry ? centroide(feicao.geometry) : null
        const setor = String(feicao.properties.cd_setor_fiscal ?? '').trim()
        const quadra = String(feicao.properties.cd_quadra_fiscal ?? '').trim()
        if (!ponto || !setor || !quadra) {
          semGeometria += 1
          continue
        }
        quadras.push({ setor, quadra, x: Math.round(ponto[0]), y: Math.round(ponto[1]) })
      }
    },
  )
  await writeFile(join(saida, 'quadras.json'), JSON.stringify(quadras))
  console.error(
    `ok: ${distritos.length} distritos, ${quadras.length} quadras (${semGeometria} sem geometria) em ${saida}`,
  )
}

main().catch((erro) => {
  console.error(erro instanceof Error ? erro.message : erro)
  process.exit(1)
})
