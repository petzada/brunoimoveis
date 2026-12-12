// Distrito por ponto-em-polígono (A5). Pontos conhecidos de São Paulo e uma malha sintética para a
// regra da fresta na divisa.
import { describe, expect, it } from 'vitest'
import { chaveDeLugar } from '../contratos/mercado'
import {
  DISTRITOS_SAO_PAULO,
  distritoDoPonto,
  MALHA_SAO_PAULO,
  TOLERANCIA_DA_DIVISA_M,
  type MalhaDeDistritos,
} from './distritos'

describe('malha dos distritos de São Paulo', () => {
  it('tem os 96 distritos, nomes únicos e já em chaveDeLugar', () => {
    expect(MALHA_SAO_PAULO.municipio).toBe('SAO PAULO')
    expect(DISTRITOS_SAO_PAULO).toHaveLength(96)
    expect(new Set(DISTRITOS_SAO_PAULO).size).toBe(96)
    for (const nome of DISTRITOS_SAO_PAULO) expect(nome).toBe(chaveDeLugar(nome))
    expect(DISTRITOS_SAO_PAULO).toEqual(
      expect.arrayContaining(['JARDIM ANGELA', 'SE', 'FREGUESIA DO O', 'SAO DOMINGOS', 'MOOCA']),
    )
    for (const distrito of MALHA_SAO_PAULO.distritos) {
      expect(distrito.codigo).toMatch(/^3550308\d{2}$/)
      expect(distrito.poligonos.length).toBeGreaterThan(0)
    }
  })

  it('acha o distrito de pontos conhecidos', () => {
    expect(distritoDoPonto(-23.5503, -46.6339)).toBe('SE') // Praça da Sé
    expect(distritoDoPonto(-23.56452, -46.65258)).toBe('BELA VISTA') // Av. Paulista, 1000
    expect(distritoDoPonto(-23.5874, -46.6576)).toBe('MOEMA') // Parque Ibirapuera (distrito Moema)
    expect(distritoDoPonto(-23.5614, -46.6912)).toBe('PINHEIROS') // Largo da Batata
  })

  it('fora do município: null', () => {
    expect(distritoDoPonto(-22.9134, -47.0814)).toBeNull() // Campinas
    expect(distritoDoPonto(-23.4628, -46.5333)).toBeNull() // Guarulhos
    expect(distritoDoPonto(0, 0)).toBeNull()
  })
})

describe('distritoDoPonto com malha sintética', () => {
  // Dois quadrados vizinhos com uma fresta de ~11 m (0,0001°) entre eles; o B tem um buraco.
  const malha: MalhaDeDistritos = {
    municipio: 'CIDADE TESTE',
    distritos: [
      {
        codigo: '000000001',
        nome: 'OESTE',
        caixa: [0, 0, 0.01, 0.01],
        poligonos: [
          [
            [
              [0, 0],
              [0.01, 0],
              [0.01, 0.01],
              [0, 0.01],
              [0, 0],
            ],
          ],
        ],
      },
      {
        codigo: '000000002',
        nome: 'LESTE',
        caixa: [0.0101, 0, 0.02, 0.01],
        poligonos: [
          [
            [
              [0.0101, 0],
              [0.02, 0],
              [0.02, 0.01],
              [0.0101, 0.01],
              [0.0101, 0],
            ],
            [
              [0.014, 0.004],
              [0.016, 0.004],
              [0.016, 0.006],
              [0.014, 0.006],
              [0.014, 0.004],
            ],
          ],
        ],
      },
    ],
  }

  it('dentro, no buraco e longe', () => {
    expect(distritoDoPonto(0.005, 0.005, malha)).toBe('OESTE')
    expect(distritoDoPonto(0.005, 0.018, malha)).toBe('LESTE')
    expect(distritoDoPonto(0.005, 0.015, malha)).toBeNull() // no buraco, longe da borda
    expect(distritoDoPonto(0.05, 0.05, malha)).toBeNull()
  })

  it(`fresta da simplificação: o mais próximo até ${TOLERANCIA_DA_DIVISA_M} m`, () => {
    expect(distritoDoPonto(0.005, 0.01003, malha)).toBe('OESTE') // ~3 m do OESTE
    expect(distritoDoPonto(0.005, 0.01008, malha)).toBe('LESTE') // ~2 m do LESTE
    expect(distritoDoPonto(0.005, -0.0001, malha)).toBe('OESTE') // ~11 m ao sul
    expect(distritoDoPonto(0.005, -0.0005, malha)).toBeNull() // ~55 m: longe demais
  })
})
