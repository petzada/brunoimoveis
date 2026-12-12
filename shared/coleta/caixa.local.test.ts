// `pnpm test:local`: o CSV real da Caixa em `.dados-locais/caixa/` (D38: fora do git). Confere o
// critério de pronto da coleta (coleta.md §8): 100% dos imóveis do CSV normalizados no contrato.
// Sem o arquivo, os testes são pulados.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { imovelBrutoSchema, type ImovelBruto } from '../contratos/dominio'
import { decodificarCsv, lerCsvCaixa, normalizarLinhaCaixa } from './caixa'
import { normalizarImovel } from './normalizacao'
import { planejarSincronizacao } from './plano'

const arquivo = join(process.env.DADOS_LOCAIS ?? '.dados-locais', 'caixa', 'Lista_imoveis_SP.csv')
const temArquivo = existsSync(arquivo)

describe.skipIf(!temArquivo)('CSV real da Caixa (SP)', () => {
  const csv = temArquivo ? lerCsvCaixa(decodificarCsv(readFileSync(arquivo))) : null
  const resultados = csv ? csv.linhas.map((linha) => normalizarLinhaCaixa(linha, 'SP')) : []
  const imoveis = resultados.flatMap((r) => (r.ok ? [r.imovel] : [])) as ImovelBruto[]

  it('100% das linhas normalizadas e válidas no contrato', () => {
    expect(csv!.linhas.length).toBeGreaterThan(1000)
    const rejeitadas = resultados.filter((r) => !r.ok)
    expect(rejeitadas).toEqual([])
    for (const imovel of imoveis) expect(imovelBrutoSchema.safeParse(imovel).success).toBe(true)
    console.info(
      `[test:local] ${imoveis.length} imóveis de SP normalizados (CSV gerado em ${csv!.dataGeracao})`,
    )
  })

  it('IDs com 13 dígitos e únicos; preço e avaliação presentes', () => {
    const chaves = new Set(imoveis.map((i) => i.chaveFonte))
    expect(chaves.size).toBe(imoveis.length)
    expect(imoveis.every((i) => /^\d{13}$/.test(i.chaveFonte))).toBe(true)
    expect(imoveis.every((i) => i.precoCentavos !== undefined && i.precoCentavos > 0)).toBe(true)
    expect(imoveis.every((i) => i.avaliacaoCentavos !== undefined)).toBe(true)
    expect(imoveis.every((i) => i.aceitaFinanciamento !== undefined)).toBe(true)
  })

  it('modalidades conhecidas e descrições lidas', () => {
    expect(imoveis.filter((i) => i.modalidade === 'outra')).toEqual([])
    const dados = imoveis.map(normalizarImovel)
    const porTipo = new Map<string, number>()
    for (const d of dados) porTipo.set(d.tipo, (porTipo.get(d.tipo) ?? 0) + 1)
    console.info('[test:local] tipos:', Object.fromEntries(porTipo))
    // Só a linha com descrição vazia (ou "Outros") pode ficar como `outro`.
    expect((porTipo.get('outro') ?? 0) / dados.length).toBeLessThan(0.005)
    const apartamentos = dados.filter((d) => d.tipo === 'apartamento')
    const comArea = apartamentos.filter((d) => d.areaPrivativaM2 !== null)
    expect(comArea.length / apartamentos.length).toBeGreaterThan(0.98)
  })

  it('primeira sincronização: tudo novo, sem queda de volume', () => {
    const plano = planejarSincronizacao({
      existentes: [],
      coletados: imoveis.map((i) => ({ dados: normalizarImovel(i), hash: i.chaveFonte })),
      volumeAnterior: null,
    })
    expect(plano.novos).toHaveLength(imoveis.length)
    expect(plano.repetidos).toBe(0)
    expect(plano.quedaDeVolume).toBeNull()
  })
})
