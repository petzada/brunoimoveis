// `pnpm test:local`: o cálculo do preço do m² e do aluguel contra os arquivos reais de `.dados-locais/`
// (ITBI convertido, GeoSampa, FipeZAP). Só na máquina; sem os arquivos, pula com aviso.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MUNICIPIO_INTEIRO } from '../../shared/contratos/mercado'
import { aluguelDaAba } from '../../shared/mercado/fipezap'
import { processarItbi } from './carregar'
import { lerAbasConvertidas } from './comum'

const dados = process.env.DADOS_LOCAIS ?? ''
const temItbi = existsSync(join(dados, 'itbi-sp', 'csv')) && existsSync(join(dados, 'geosampa'))
const temFipezap = existsSync(join(dados, 'fipezap', 'csv', 'abas.json'))

describe.skipIf(!temItbi)('ITBI-SP real', { timeout: 600_000 }, () => {
  it('acha o distrito de quase tudo e publica mediana para quase todos os distritos', () => {
    const resultado = processarItbi({ dados, fator: 1 })
    const achadas = resultado.niveis.quadra + resultado.niveis.setor
    expect(achadas / resultado.classificadas).toBeGreaterThan(0.99)
    const comDado = (tipo: string, natureza: string) =>
      resultado.grupos.filter((g) => g.tipo === tipo && g.natureza === natureza && g.origem !== 'sem_dado')
        .length
    // 96 distritos: apartamento e casa de mercado com dado em pelo menos 90.
    expect(comDado('apartamento', 'mercado')).toBeGreaterThanOrEqual(90)
    expect(comDado('casa', 'mercado')).toBeGreaterThanOrEqual(90)
    const municipio = resultado.precos.find(
      (p) => p.distrito === MUNICIPIO_INTEIRO && p.tipo === 'apartamento' && p.natureza === 'mercado',
    )!
    // Sanidade: R$/m² (área do IPTU) entre R$ 3 mil e R$ 15 mil no município.
    expect(municipio.medianaCentavosM2).toBeGreaterThan(300_000)
    expect(municipio.medianaCentavosM2).toBeLessThan(1_500_000)
    expect(municipio.n).toBeGreaterThan(10_000)
  })
})

describe.skipIf(!temFipezap)('FipeZAP real', () => {
  it('São Paulo tem aluguel total e por dormitórios', () => {
    const aba = lerAbasConvertidas(join(dados, 'fipezap', 'csv')).find((a) => a.nome === 'São Paulo')!
    const linhas = aluguelDaAba(aba.nome, aba.linhas)!
    const total = linhas.find((l) => l.dormitorios === 0)!
    expect(total.centavosM2).toBeGreaterThan(2_000)
    expect(total.centavosM2).toBeLessThan(20_000)
    expect(linhas.length).toBeGreaterThanOrEqual(4)
  })
})
