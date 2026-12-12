// `pnpm test:local`: os editais SFI reais de `.dados-locais/caixa/editais/` (D38: fora do git) e o
// CSV real de SP. Confere a leitura de cada edital e a cobertura dos SFI (coleta.md §8: ≥ 98% dos
// SFI com edital associado). O texto sai do unpdf, como no `extrairTexto` (frente B); o resultado
// fica em cache em `editais/unpdf/` (também fora do git), porque cada edital leva segundos.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { extractText, getDocumentProxy } from 'unpdf'
import { describe, expect, it } from 'vitest'
import { decodificarCsv, lerCsvCaixa, normalizarLinhaCaixa } from './caixa'
import { editalDeCadaImovel, lerEditalSfi, type EditalLido } from './editais-sfi'

const base = join(process.env.DADOS_LOCAIS ?? '.dados-locais', 'caixa')
const pastaEditais = join(base, 'editais')
const arquivoCsv = join(base, 'Lista_imoveis_SP.csv')
const pdfs = existsSync(pastaEditais)
  ? readdirSync(pastaEditais).filter((nome) => /^EL\d{8}CPARE\.PDF$/i.test(nome))
  : []
const temDados = pdfs.length > 0 && existsSync(arquivoCsv)

async function paginasDoEdital(nome: string): Promise<string[]> {
  const cache = join(pastaEditais, 'unpdf', nome.replace(/\.PDF$/i, '.json'))
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8')) as string[]
  const pdf = await getDocumentProxy(new Uint8Array(readFileSync(join(pastaEditais, nome))))
  const { text } = await extractText(pdf, { mergePages: false })
  mkdirSync(join(pastaEditais, 'unpdf'), { recursive: true })
  writeFileSync(cache, JSON.stringify(text))
  return text
}

describe.skipIf(!temDados)('editais SFI reais', () => {
  it('cada edital: número, leiloeiro, site, datas e IDs; ≥ 98% dos SFI de SP com edital', async () => {
    const lidos: (EditalLido & { arquivo: string })[] = []
    for (const nome of pdfs) {
      lidos.push({ ...lerEditalSfi(await paginasDoEdital(nome)), arquivo: nome })
    }
    for (const edital of lidos) {
      expect(edital.numero, edital.arquivo).toBe(edital.arquivo.slice(2, 10))
      expect(edital.leiloeiro, edital.arquivo).toMatch(/^[A-ZÀ-Ú][A-ZÀ-Ú .'-]+$/i)
      expect(edital.leiloeiro, edital.arquivo).not.toMatch(/\d/)
      expect(edital.siteLeiloeiro, edital.arquivo).toMatch(/\./)
      expect(edital.dataLeilao1, edital.arquivo).toMatch(/^\d{4}-\d{2}-\d{2}T/)
      expect(edital.dataLeilao2, edital.arquivo).toMatch(/^\d{4}-\d{2}-\d{2}T/)
      expect(Date.parse(edital.dataLeilao2!)).toBeGreaterThan(Date.parse(edital.dataLeilao1!))
      expect(edital.idsImoveis.length, edital.arquivo).toBeGreaterThan(10)
    }

    const csv = lerCsvCaixa(decodificarCsv(readFileSync(arquivoCsv)))
    const sfi = csv.linhas
      .map((linha) => normalizarLinhaCaixa(linha, 'SP'))
      .flatMap((r) => (r.ok && r.imovel.modalidade === 'leilao_sfi' ? [r.imovel.chaveFonte] : []))
    const escolha = editalDeCadaImovel(
      lidos.map((edital) => ({ ...edital, numero: edital.numero! })),
    )
    const cobertos = sfi.filter((id) => escolha.has(id))
    const curtos = sfi.filter((id) => id.startsWith('00000'))
    const cobertura = cobertos.length / sfi.length
    console.info(
      `[test:local] ${lidos.length} editais lidos; ${cobertos.length} de ${sfi.length} SFI de SP ` +
        `com edital (${(cobertura * 100).toFixed(2)}%); IDs de 8 dígitos: ` +
        `${curtos.filter((id) => escolha.has(id)).length} de ${curtos.length}`,
    )
    expect(cobertura).toBeGreaterThanOrEqual(0.98)
  }, 600_000)
})
