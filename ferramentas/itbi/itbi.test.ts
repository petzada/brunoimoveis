// Scripts offline de mercado com dados sintéticos: leitura de CSV e distrito pelo SQL (quadra fiscal
// → distrito, com recuo para o setor), numa base do GeoSampa inventada.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { lerCsv } from './comum'
import { carregarBaseDeDistritos } from './distritos'

describe('lerCsv', () => {
  it('aspas, vírgula e quebra de linha dentro do campo, CRLF e última linha sem quebra', () => {
    expect(lerCsv('a,b,c\r\n"1,5","diz ""oi""","linha\nnova"\n,,\nx,y,z')).toEqual([
      ['a', 'b', 'c'],
      ['1,5', 'diz "oi"', 'linha\nnova'],
      ['', '', ''],
      ['x', 'y', 'z'],
    ])
  })
})

describe('distrito pelo SQL', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'geosampa-'))
  afterAll(() => rmSync(pasta, { recursive: true, force: true }))

  const quadrado = (x: number, y: number, lado: number) => [
    [
      [x, y],
      [x + lado, y],
      [x + lado, y + lado],
      [x, y + lado],
      [x, y],
    ],
  ]
  writeFileSync(
    join(pasta, 'distritos.json'),
    JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          properties: { nm_distrito_municipal: 'JARDIM ÂNGELA', cd_identificador_subprefeitura: 19 },
          geometry: { type: 'Polygon', coordinates: quadrado(0, 0, 100) },
        },
        {
          properties: { nm_distrito_municipal: 'CAPAO REDONDO', cd_identificador_subprefeitura: 19 },
          geometry: { type: 'Polygon', coordinates: quadrado(100, 0, 100) },
        },
      ],
    }),
  )
  writeFileSync(
    join(pasta, 'quadras.json'),
    JSON.stringify([
      { setor: '170', quadra: '001', x: 50, y: 50 },
      // Quadra com duas subquadras: uma em cada distrito, vale a maioria.
      { setor: '170', quadra: '002', x: 150, y: 10 },
      { setor: '170', quadra: '002', x: 150, y: 20 },
      { setor: '170', quadra: '002', x: 90, y: 20 },
      { setor: '170', quadra: '003', x: 60, y: 60 },
      // Fora de todos os distritos.
      { setor: '999', quadra: '001', x: 5000, y: 5000 },
    ]),
  )

  it('quadra → distrito (maioria das subquadras), setor como recuo, nada fora da base', () => {
    const base = carregarBaseDeDistritos(pasta)
    expect([...base.subprefeituraDoDistrito]).toEqual([
      ['JARDIM ANGELA', '19'],
      ['CAPAO REDONDO', '19'],
    ])
    expect(base.distritoDoSql('17000101234')).toEqual({ distrito: 'JARDIM ANGELA', nivel: 'quadra' })
    expect(base.distritoDoSql('17000201234')).toEqual({ distrito: 'CAPAO REDONDO', nivel: 'quadra' })
    // Quadra 050 não existe: o setor 170 tem 3 subquadras em Jardim Ângela e 2 em Capão Redondo.
    expect(base.distritoDoSql('17005001234')).toEqual({ distrito: 'JARDIM ANGELA', nivel: 'setor' })
    expect(base.distritoDoSql('99900101234')).toEqual({ distrito: null, nivel: 'nenhum' })
    expect(base.distritoDoSql('')).toEqual({ distrito: null, nivel: 'nenhum' })
  })
})
