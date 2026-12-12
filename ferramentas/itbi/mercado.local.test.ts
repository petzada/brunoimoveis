// `pnpm test:local`: o cálculo do preço do m² e do aluguel contra os arquivos reais de `.dados-locais/`
// (ITBI convertido, GeoSampa, FipeZAP). Só na máquina; sem os arquivos, pula com aviso.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DISTRITOS_SAO_PAULO } from '../../shared/coleta/distritos'
import { chaveDeLugar, MUNICIPIO_INTEIRO } from '../../shared/contratos/mercado'
import { aluguelDaAba } from '../../shared/mercado/fipezap'
import { processarItbi } from './carregar'
import { lerAbasConvertidas } from './comum'

const dados = process.env.DADOS_LOCAIS ?? ''
const temItbi = existsSync(join(dados, 'itbi-sp', 'csv')) && existsSync(join(dados, 'geosampa'))
const temFipezap = existsSync(join(dados, 'fipezap', 'csv', 'abas.json'))

// Integração da fatia 3: o distrito do imóvel (A, malha do IBGE) e o das medianas (D, GeoSampa) têm
// de ser a mesma chave, senão o cruzamento em `dadosMercado` falha calado.
describe.skipIf(!existsSync(join(dados, 'geosampa', 'distritos.json')))('distritos: A × D', () => {
  it('os 96 distritos do GeoSampa são os 96 da malha do IBGE (chaveDeLugar)', () => {
    const colecao = JSON.parse(readFileSync(join(dados, 'geosampa', 'distritos.json'), 'utf8')) as {
      features: { properties: Record<string, unknown> }[]
    }
    const doGeosampa = colecao.features
      .map((feicao) => chaveDeLugar(String(feicao.properties.nm_distrito_municipal)))
      .sort()
    expect(doGeosampa).toEqual([...DISTRITOS_SAO_PAULO].sort())
  })
})

describe.skipIf(!temItbi)('ITBI-SP real', { timeout: 600_000 }, () => {
  it('acha o distrito de quase tudo e publica mediana para quase todos os distritos', () => {
    const resultado = processarItbi({ dados, fator: 1 })
    const achadas = resultado.niveis.quadra + resultado.niveis.setor
    expect(achadas / resultado.classificadas).toBeGreaterThan(0.99)
    const comDado = (tipo: string, natureza: string) =>
      resultado.grupos.filter(
        (g) => g.tipo === tipo && g.natureza === natureza && g.origem !== 'sem_dado',
      ).length
    // 96 distritos: apartamento e casa de mercado com dado em pelo menos 90.
    expect(comDado('apartamento', 'mercado')).toBeGreaterThanOrEqual(90)
    expect(comDado('casa', 'mercado')).toBeGreaterThanOrEqual(90)
    const municipio = resultado.precos.find(
      (p) =>
        p.distrito === MUNICIPIO_INTEIRO && p.tipo === 'apartamento' && p.natureza === 'mercado',
    )!
    // Sanidade: R$/m² (área do IPTU) entre R$ 3 mil e R$ 15 mil no município.
    expect(municipio.medianaCentavosM2).toBeGreaterThan(300_000)
    expect(municipio.medianaCentavosM2).toBeLessThan(1_500_000)
    expect(municipio.n).toBeGreaterThan(10_000)
    // Toda mediana por distrito usa um nome que o imóvel (A) pode ter.
    const distritos = new Set(DISTRITOS_SAO_PAULO)
    const forDaMalha = resultado.precos
      .map((p) => p.distrito)
      .filter((d) => d !== MUNICIPIO_INTEIRO && !distritos.has(d))
    expect(forDaMalha).toEqual([])
  })
})

describe.skipIf(!temFipezap)('FipeZAP real', () => {
  it('São Paulo tem aluguel total e por dormitórios', () => {
    const aba = lerAbasConvertidas(join(dados, 'fipezap', 'csv')).find(
      (a) => a.nome === 'São Paulo',
    )!
    const linhas = aluguelDaAba(aba.nome, aba.linhas)!
    const total = linhas.find((l) => l.dormitorios === 0)!
    expect(total.centavosM2).toBeGreaterThan(2_000)
    expect(total.centavosM2).toBeLessThan(20_000)
    expect(linhas.length).toBeGreaterThanOrEqual(4)
  })
})
