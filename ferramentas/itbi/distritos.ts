// Distrito de cada SQL do ITBI (mercado.md §1.5): quadra fiscal do GeoSampa (centroide) → distrito
// (ponto-em-polígono). Quadra que não está na base (quadra nova, SQL antigo) → distrito mais comum do
// setor fiscal. Os arquivos vêm de `geosampa.ts` (em `.dados-locais/geosampa/`).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chaveDeLugar } from '../../shared/contratos/mercado'
import { IndiceDeRegioes, type GeometriaPoligonal } from '../../shared/mercado/geo'
import { setorQuadraDoSql } from '../../shared/mercado/itbi'

interface DistritoGeo {
  distrito: string
  subprefeitura: string
}

export interface BaseDeDistritos {
  /** Distrito (`chaveDeLugar`) → id da subprefeitura. */
  subprefeituraDoDistrito: Map<string, string>
  /** SQL → distrito (`null` se nem o setor tiver distrito) e o nível em que achou. */
  distritoDoSql(sql: string): { distrito: string | null; nivel: 'quadra' | 'setor' | 'nenhum' }
  quadras: number
}

/** Mais frequente de uma contagem. */
function maisComum(contagem: Map<string, number>): string | null {
  let melhor: string | null = null
  let maior = 0
  for (const [valor, vezes] of contagem) {
    if (vezes > maior || (vezes === maior && melhor !== null && valor < melhor)) {
      melhor = valor
      maior = vezes
    }
  }
  return melhor
}

export function carregarBaseDeDistritos(pasta: string): BaseDeDistritos {
  const colecao = JSON.parse(readFileSync(join(pasta, 'distritos.json'), 'utf8')) as {
    features: { properties: Record<string, unknown>; geometry: GeometriaPoligonal }[]
  }
  const regioes = colecao.features.map((feicao) => ({
    dados: {
      distrito: chaveDeLugar(String(feicao.properties.nm_distrito_municipal)),
      subprefeitura: String(feicao.properties.cd_identificador_subprefeitura),
    } satisfies DistritoGeo,
    geometria: feicao.geometry,
  }))
  const indice = new IndiceDeRegioes(regioes)
  const subprefeituraDoDistrito = new Map(
    regioes.map((regiao) => [regiao.dados.distrito, regiao.dados.subprefeitura]),
  )

  const quadras = JSON.parse(readFileSync(join(pasta, 'quadras.json'), 'utf8')) as {
    setor: string
    quadra: string
    x: number
    y: number
  }[]
  // Uma quadra fiscal pode ter várias subquadras: vale o distrito da maioria.
  const porQuadra = new Map<string, Map<string, number>>()
  const porSetor = new Map<string, Map<string, number>>()
  const contar = (mapa: Map<string, Map<string, number>>, chave: string, distrito: string) => {
    const contagem = mapa.get(chave) ?? new Map<string, number>()
    contagem.set(distrito, (contagem.get(distrito) ?? 0) + 1)
    mapa.set(chave, contagem)
  }
  for (const quadra of quadras) {
    const achado = indice.procurar(quadra.x, quadra.y)
    if (!achado) continue
    contar(porQuadra, `${quadra.setor}${quadra.quadra}`, achado.distrito)
    contar(porSetor, quadra.setor, achado.distrito)
  }
  const distritoDaQuadra = new Map([...porQuadra].map(([k, c]) => [k, maisComum(c)!]))
  const distritoDoSetor = new Map([...porSetor].map(([k, c]) => [k, maisComum(c)!]))

  return {
    subprefeituraDoDistrito,
    quadras: distritoDaQuadra.size,
    distritoDoSql(sql) {
      const chave = setorQuadraDoSql(sql)
      if (!chave) return { distrito: null, nivel: 'nenhum' }
      const quadra = distritoDaQuadra.get(chave)
      if (quadra) return { distrito: quadra, nivel: 'quadra' }
      const setor = distritoDoSetor.get(chave.slice(0, 3))
      if (setor) return { distrito: setor, nivel: 'setor' }
      return { distrito: null, nivel: 'nenhum' }
    },
  }
}
