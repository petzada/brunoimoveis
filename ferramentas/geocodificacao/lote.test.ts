// Partes puras do lote offline (A5): entrada do geocodebr, SQL de gravação e relatório de cobertura.
// Dados sintéticos; sem R e sem D1.
import { describe, expect, it } from 'vitest'
import {
  distritoDoSetor,
  entradaDoGeocodebr,
  relatorioDoLote,
  resultadosDoLote,
  sqlDaGravacao,
  sqlDosImoveisSemCoordenada,
  type ImovelExportado,
  type SaidaDoGeocodebr,
} from './lote'

const imoveis: ImovelExportado[] = [
  {
    id: 'imv_1',
    uf: 'SP',
    cidade: 'SAO PAULO',
    bairro: 'SE',
    endereco: 'RUA SINTETICA, N. 10, Apto 1',
    cep: null,
  },
  {
    id: 'imv_2',
    uf: 'SP',
    cidade: 'SAO PAULO',
    bairro: 'PINHEIROS',
    endereco: "RUA D'AJUDA SINTETICA, N. SN",
    cep: '05422-000',
  },
  { id: 'imv_3', uf: 'SP', cidade: 'CAMPINAS', bairro: 'CENTRO', endereco: null, cep: null },
  { id: 'imv_4', uf: 'SP', cidade: 'SAO PAULO', bairro: 'X', endereco: 'RUA X, N. 1', cep: null },
]

const saidas: SaidaDoGeocodebr[] = [
  {
    id: 'imv_1',
    lat: -23.5503,
    lon: -46.6339,
    precisao: 'numero',
    tipo_resultado: 'dn01',
    desvio_metros: 5,
    cod_setor: '355030878000001', // 78 = SE
    empate: false,
  },
  {
    id: 'imv_2',
    lat: -23.5614,
    lon: -46.6912,
    precisao: 'logradouro',
    tipo_resultado: 'dl01',
    desvio_metros: 300,
    cod_setor: '355030801000001', // 01 = AGUA RASA (diverge do polígono)
    empate: false,
  },
  {
    id: 'imv_3',
    lat: -22.9,
    lon: -47.06,
    precisao: 'municipio',
    tipo_resultado: 'dm01',
    desvio_metros: 5000,
    cod_setor: null,
    empate: false,
  },
  {
    id: 'imv_4',
    lat: null,
    lon: null,
    precisao: null,
    tipo_resultado: null,
    desvio_metros: null,
    cod_setor: null,
    empate: null,
  },
  {
    id: 'imv_desconhecido',
    lat: -23.5,
    lon: -46.6,
    precisao: 'numero',
    tipo_resultado: 'dn01',
    desvio_metros: 1,
    cod_setor: null,
    empate: false,
  },
]

describe('lote offline', () => {
  it('SQL da exportação: o filtro de imoveisSemCoordenada, UF validada', () => {
    expect(sqlDosImoveisSemCoordenada(['SP'])).toBe(
      "SELECT id, uf, cidade, bairro, endereco, cep FROM imovel WHERE status = 'ativo' AND lat IS NULL AND uf IN ('SP') ORDER BY id",
    )
    expect(() => sqlDosImoveisSemCoordenada(["SP') OR 1=1 --"])).toThrow('UF inválida')
  })

  it('entrada do geocodebr: logradouro e número separados, CEP só dígitos', () => {
    expect(entradaDoGeocodebr(imoveis)).toEqual([
      {
        id: 'imv_1',
        uf: 'SP',
        cidade: 'SAO PAULO',
        logradouro: 'RUA SINTETICA',
        numero: 10,
        bairro: 'SE',
        cep: null,
      },
      {
        id: 'imv_2',
        uf: 'SP',
        cidade: 'SAO PAULO',
        logradouro: "RUA D'AJUDA SINTETICA",
        numero: null,
        bairro: 'PINHEIROS',
        cep: '05422000',
      },
      {
        id: 'imv_3',
        uf: 'SP',
        cidade: 'CAMPINAS',
        logradouro: null,
        numero: null,
        bairro: 'CENTRO',
        cep: null,
      },
      {
        id: 'imv_4',
        uf: 'SP',
        cidade: 'SAO PAULO',
        logradouro: 'RUA X',
        numero: 1,
        bairro: 'X',
        cep: null,
      },
    ])
  })

  it('resultados: distrito no município de SP, nulo no nível município; sem resultado fica de fora', () => {
    const itens = resultadosDoLote(imoveis, saidas)
    expect(
      itens.map((item) => [item.imovelId, item.resultado.precisao, item.resultado.distrito]),
    ).toEqual([
      ['imv_1', 'numero', 'SE'],
      ['imv_2', 'logradouro', 'PINHEIROS'],
      ['imv_3', 'municipio', null],
    ])
  })

  it('SQL da gravação: colunas de gravarGeocodificacoes, geo_fonte geocodebr, sem passar por cima', () => {
    const sql = sqlDaGravacao(
      resultadosDoLote(imoveis, saidas),
      new Date('2026-12-12T08:00:00.000Z'),
    )
    const linhas = sql.trim().split('\n')
    expect(linhas).toHaveLength(3)
    expect(linhas[0]).toBe(
      "UPDATE imovel SET lat = -23.5503, lng = -46.6339, geo_precisao = 'numero', geo_fonte = 'geocodebr', " +
        "geohash6 = '6gyf4b', geo_em = '2026-12-12T08:00:00.000Z', distrito = 'SE' " +
        "WHERE id = 'imv_1' AND lat IS NULL;",
    )
    expect(linhas[2]).toContain('distrito = NULL')
    expect(sqlDaGravacao([])).toBe('')
    // Aspas no valor são escapadas.
    expect(
      sqlDaGravacao([
        {
          imovelId: "imv_'x",
          cidade: 'SAO PAULO',
          codSetor: null,
          resultado: {
            lat: -23.5,
            lng: -46.6,
            precisao: 'numero',
            fonte: 'geocodebr',
            distrito: 'SE',
          },
        },
      ]),
    ).toContain("WHERE id = 'imv_''x'")
  })

  it('distrito pelo setor censitário', () => {
    expect(distritoDoSetor('355030878000001')).toBe('SE')
    expect(distritoDoSetor('350950205001740')).toBeNull() // Campinas
    expect(distritoDoSetor(null)).toBeNull()
  })

  it('relatório de cobertura', () => {
    expect(relatorioDoLote(imoveis, resultadosDoLote(imoveis, saidas))).toEqual({
      imoveis: 4,
      comCoordenada: 3,
      porPrecisao: { numero: 1, logradouro: 1, cep: 0, bairro: 0, municipio: 1 },
      precisaoBoa: 2,
      precisaoBoaPct: 50,
      paraOFallback: 2,
      municipioDaMalha: {
        imoveis: 3,
        comDistrito: 2,
        comDistritoPct: 66.7,
        conferidosPeloSetor: 2,
        concordamComOSetor: 1,
        concordanciaPct: 50,
      },
    })
  })
})
