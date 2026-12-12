// Geometria plana mínima para os scripts de mercado (mercado.md §1.5): centroide de polígono e
// ponto-em-polígono, para ligar cada quadra fiscal do GeoSampa ao distrito. As coordenadas ficam no
// sistema nativo do GeoSampa (SIRGAS 2000 / UTM 23S, em metros): plano, sem reprojeção.

/** Anel: lista de pontos `[x, y]`; o primeiro anel é o contorno, os demais são buracos. */
export type Anel = number[][]
export type Poligono = Anel[]

/** Geometria GeoJSON aceita (Polygon ou MultiPolygon). */
export type GeometriaPoligonal =
  | { type: 'Polygon'; coordinates: Poligono }
  | { type: 'MultiPolygon'; coordinates: Poligono[] }

export function poligonosDaGeometria(geometria: GeometriaPoligonal): Poligono[] {
  return geometria.type === 'Polygon' ? [geometria.coordinates] : geometria.coordinates
}

/** Área com sinal e centroide de um anel (fórmula do polígono simples). */
function areaECentroide(anel: Anel): { area: number; x: number; y: number } {
  let area = 0
  let cx = 0
  let cy = 0
  const n = anel.length
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = anel[i]!
    const [xj, yj] = anel[j]!
    const cruz = xj! * yi! - xi! * yj!
    area += cruz
    cx += (xj! + xi!) * cruz
    cy += (yj! + yi!) * cruz
  }
  area /= 2
  if (area === 0) {
    // Anel degenerado: média dos vértices.
    const soma = anel.reduce((acc, [x, y]) => [acc[0]! + x!, acc[1]! + y!], [0, 0])
    return { area: 0, x: soma[0]! / Math.max(n, 1), y: soma[1]! / Math.max(n, 1) }
  }
  return { area, x: cx / (6 * area), y: cy / (6 * area) }
}

/**
 * Centroide da geometria: do contorno de maior área (os buracos e as ilhas pequenas não mudam o
 * distrito de uma quadra). `null` se não houver contorno.
 */
export function centroide(geometria: GeometriaPoligonal): [number, number] | null {
  let melhor: { area: number; x: number; y: number } | null = null
  for (const poligono of poligonosDaGeometria(geometria)) {
    const contorno = poligono[0]
    if (!contorno || contorno.length < 3) continue
    const atual = areaECentroide(contorno)
    if (!melhor || Math.abs(atual.area) > Math.abs(melhor.area)) melhor = atual
  }
  return melhor ? [melhor.x, melhor.y] : null
}

function dentroDoAnel(x: number, y: number, anel: Anel): boolean {
  let dentro = false
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i]!
    const [xj, yj] = anel[j]!
    if (yi! > y !== yj! > y && x < ((xj! - xi!) * (y - yi!)) / (yj! - yi!) + xi!) dentro = !dentro
  }
  return dentro
}

export function pontoNoPoligono(x: number, y: number, geometria: GeometriaPoligonal): boolean {
  for (const [contorno, ...buracos] of poligonosDaGeometria(geometria)) {
    if (!contorno || !dentroDoAnel(x, y, contorno)) continue
    if (!buracos.some((buraco) => dentroDoAnel(x, y, buraco))) return true
  }
  return false
}

export interface Regiao<T> {
  dados: T
  geometria: GeometriaPoligonal
}

/** Índice simples de regiões (96 distritos): caixa envolvente antes do ponto-em-polígono. */
export class IndiceDeRegioes<T> {
  private readonly itens: { regiao: Regiao<T>; caixa: [number, number, number, number] }[]

  constructor(regioes: Regiao<T>[]) {
    this.itens = regioes.map((regiao) => {
      let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity]
      for (const poligono of poligonosDaGeometria(regiao.geometria)) {
        for (const [x, y] of poligono[0] ?? []) {
          x0 = Math.min(x0, x!)
          y0 = Math.min(y0, y!)
          x1 = Math.max(x1, x!)
          y1 = Math.max(y1, y!)
        }
      }
      return { regiao, caixa: [x0, y0, x1, y1] }
    })
  }

  /** A região que contém o ponto, ou `null`. */
  procurar(x: number, y: number): T | null {
    for (const { regiao, caixa } of this.itens) {
      if (x < caixa[0] || x > caixa[2] || y < caixa[1] || y > caixa[3]) continue
      if (pontoNoPoligono(x, y, regiao.geometria)) return regiao.dados
    }
    return null
  }
}
