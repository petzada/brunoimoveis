import { describe, expect, it } from 'vitest'
import { imovelSchema, type AjustesUsuario } from '../contratos/regras'
import { ajustesDasLinhas, imovelDaLinha, linhasDosAjustes } from './conversores'
import type { imovel } from './schema'

describe('conversores do banco para o contrato', () => {
  it('imóvel: nulos viram ausentes e o resultado passa no Zod do contrato', () => {
    const linha = {
      id: 'imv_1',
      fonteId: 'caixa',
      chaveFonte: '0000000000001',
      natureza: 'extrajudicial',
      modalidade: 'leilao_sfi',
      status: 'ativo',
      uf: 'SP',
      cidade: 'São Paulo',
      bairro: 'Mooca',
      distrito: null,
      endereco: 'Rua Exemplo, 10',
      enderecoNormalizado: null,
      cep: null,
      lat: null,
      lng: null,
      geoPrecisao: null,
      geohash6: null,
      geoFonte: null,
      geoFallbackEm: null,
      tipo: 'apartamento',
      areaPrivativaM2: 48.5,
      areaTotalM2: null,
      quartos: 2,
      vagas: null,
      precoCentavos: 18_000_000,
      avaliacaoCentavos: 25_000_000,
      desconto: 0.28,
      aceitaFinanciamento: false,
      dataLeilao1: null,
      dataLeilao2: null,
      comitente: null,
      leiloeiro: null,
      linkOficial: 'https://exemplo.invalid',
      editalId: null,
      analiseId: null,
      analisePedidaEm: null,
      analisePedidaDocumentos: null,
      geoEm: null,
      vistoPrimeiroEm: '2026-12-12T00:00:00.000Z',
      vistoUltimoEm: '2026-12-12T00:00:00.000Z',
      hashConteudo: null,
    } satisfies (typeof imovel)['$inferSelect']
    const convertido = imovelDaLinha(linha)
    expect(convertido).toMatchObject({ fonte: 'caixa', aceitaFinanciamento: false, quartos: 2 })
    expect('distrito' in convertido && convertido.distrito === undefined).toBe(true)
    expect(imovelSchema.parse(convertido)).toEqual(
      Object.fromEntries(Object.entries(convertido).filter(([, v]) => v !== undefined)),
    )
  })

  it('ajustes: ida e volta pelas linhas, ignorando chave ou valor estranho', () => {
    const ajustes: AjustesUsuario = {
      lanceCentavos: 15_000_000,
      nivelReforma: 'leve',
      ocupado: true,
      numeros: { meses_reforma: 4, corretagem_venda: 0.05 },
    }
    const linhas = linhasDosAjustes(ajustes)
    expect(linhas.map((l) => l.chave).sort()).toEqual([
      'lanceCentavos',
      'nivelReforma',
      'numeros.corretagem_venda',
      'numeros.meses_reforma',
      'ocupado',
    ])
    expect(ajustesDasLinhas(linhas)).toEqual(ajustes)

    expect(
      ajustesDasLinhas([
        ...linhas,
        { chave: 'chave_que_nao_existe', valor: '1' },
        { chave: 'valorMercadoCentavos', valor: '"texto"' },
        { chave: 'aluguelMensalCentavos', valor: '{quebrado' },
        { chave: 'numeros.meses_ate_vender', valor: '"seis"' },
      ]),
    ).toEqual(ajustes)
    expect(() => linhasDosAjustes({ lanceCentavos: -1 })).toThrow()
  })
})
