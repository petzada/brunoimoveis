// Geometria mínima dos scripts de mercado: centroide e ponto-em-polígono (com buraco e multipolígono).
import { describe, expect, it } from 'vitest'
import { centroide, IndiceDeRegioes, pontoNoPoligono, type GeometriaPoligonal } from './geo'

const quadrado = (x: number, y: number, lado: number) => [
  [x, y],
  [x + lado, y],
  [x + lado, y + lado],
  [x, y + lado],
  [x, y],
]

describe('geometria', () => {
  it('centroide de um quadrado e do maior pedaço de um multipolígono', () => {
    expect(centroide({ type: 'Polygon', coordinates: [quadrado(0, 0, 10)] })).toEqual([5, 5])
    expect(
      centroide({
        type: 'MultiPolygon',
        coordinates: [[quadrado(100, 100, 2)], [quadrado(0, 0, 10)]],
      }),
    ).toEqual([5, 5])
    expect(centroide({ type: 'Polygon', coordinates: [] })).toBeNull()
  })

  it('ponto-em-polígono respeita buracos', () => {
    const comBuraco: GeometriaPoligonal = {
      type: 'Polygon',
      coordinates: [quadrado(0, 0, 10), quadrado(4, 4, 2)],
    }
    expect(pontoNoPoligono(1, 1, comBuraco)).toBe(true)
    expect(pontoNoPoligono(5, 5, comBuraco)).toBe(false)
    expect(pontoNoPoligono(11, 5, comBuraco)).toBe(false)
  })

  it('índice de regiões acha a região certa ou nenhuma', () => {
    const indice = new IndiceDeRegioes([
      { dados: 'OESTE', geometria: { type: 'Polygon', coordinates: [quadrado(0, 0, 10)] } },
      { dados: 'LESTE', geometria: { type: 'Polygon', coordinates: [quadrado(10, 0, 10)] } },
    ])
    expect(indice.procurar(3, 3)).toBe('OESTE')
    expect(indice.procurar(15, 3)).toBe('LESTE')
    expect(indice.procurar(50, 50)).toBeNull()
  })
})
