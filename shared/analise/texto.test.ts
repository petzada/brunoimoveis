// Extração de texto (B1) com PDF sintético: texto nativo pelo unpdf, página "escaneada" (sem texto)
// detectada, transcrição só quando há transcritor (flag `transcricao_llm`, pedido #52).
import Anthropic from '@anthropic-ai/sdk'
import { describe, expect, it, vi } from 'vitest'
import { EDITAL_SFI, matriculaSintetica } from '../../fixtures/analise/documentos'
import { pdfSintetico } from '../../fixtures/analise/pdf-sintetico'
import { simuladorEmMemoria } from '../../simulador/src/memoria'
import type { Transcritor } from '../contratos/portas'
import { extrairTexto, paginasSemTexto } from './texto'
import { lerTranscricao, TranscritorClaude } from './transcritor'

const semEspacos = (texto: string) => texto.replace(/\s+/g, '')

// O unpdf (pdf.js) demora para carregar na primeira chamada.
describe('extrairTexto', { timeout: 30_000 }, () => {
  it('lê o texto nativo de cada página', async () => {
    const paginas = await extrairTexto(pdfSintetico(EDITAL_SFI))
    expect(paginas).toHaveLength(3)
    expect(paginas.every((p) => !p.escaneada && !p.transcrita)).toBe(true)
    expect(semEspacos(paginas[0]!.texto)).toContain(semEspacos('Lei nº 9.514/1997'))
    expect(semEspacos(paginas[2]!.texto)).toContain(semEspacos('R$ 350.000,00'))
  })

  it('sem transcritor, a página sem texto fica marcada e a extração segue', async () => {
    const paginas = await extrairTexto(pdfSintetico([...matriculaSintetica(), null]))
    expect(paginas).toHaveLength(3)
    expect(paginas[2]).toMatchObject({ numero: 3, escaneada: true, transcrita: false, texto: '' })
    expect(paginasSemTexto(paginas)).toEqual([3])
  })

  it('com transcritor, só as páginas escaneadas vão para a transcrição', async () => {
    const transcrever = vi.fn<Transcritor['transcrever']>(async ({ paginas }) => ({
      paginas: paginas.map((numero) => ({
        numero,
        texto: `Av.5 - Página transcrita ${numero}, texto sintético.`,
      })),
      custoUsd: 0.002,
    }))
    const aoTranscrever = vi.fn()
    const paginas = await extrairTexto(pdfSintetico([...matriculaSintetica(), null]), {
      transcritor: { transcrever },
      aoTranscrever,
    })
    expect(transcrever).toHaveBeenCalledOnce()
    expect(transcrever.mock.calls[0]![0].paginas).toEqual([3])
    expect(aoTranscrever).toHaveBeenCalledWith(0.002, [3])
    expect(paginas[2]).toMatchObject({ escaneada: true, transcrita: true })
    expect(paginas[2]!.texto).toContain('Página transcrita 3')
    expect(paginasSemTexto(paginas)).toEqual([])
  })

  it('PDF ilegível usa o fallback (Workers AI) quando há', async () => {
    const lixo = new TextEncoder().encode('não é um PDF')
    await expect(extrairTexto(lixo)).rejects.toThrow()
    const paginas = await extrairTexto(lixo, { fallback: async () => ['x'.repeat(300)] })
    expect(paginas).toHaveLength(1)
    expect(paginas[0]!.escaneada).toBe(false)
  })
})

describe('TranscritorClaude', () => {
  it('lê a transcrição marcada por página', () => {
    expect(
      lerTranscricao('<pagina numero="2">texto dois</pagina>\n<pagina numero="5">cinco</pagina>', [2, 5]),
    ).toEqual([
      { numero: 2, texto: 'texto dois' },
      { numero: 5, texto: 'cinco' },
    ])
    expect(lerTranscricao('texto solto', [4])).toEqual([{ numero: 4, texto: 'texto solto' }])
  })

  it('manda o PDF ao Haiku e registra o custo (simulador, sem rede)', async () => {
    const sim = simuladorEmMemoria()
    const anthropic = new Anthropic({
      apiKey: 'simulador',
      baseURL: 'https://simulador.teste/anthropic',
      fetch: sim.fetch,
      maxRetries: 0,
    })
    const custos: number[] = []
    const transcritor = new TranscritorClaude(anthropic, (custo) => custos.push(custo.custoUsd))
    const resultado = await transcritor.transcrever({
      pdf: pdfSintetico([null]),
      paginas: [1],
    })
    expect(resultado.paginas).toHaveLength(1)
    expect(resultado.paginas[0]!.texto).toContain('TRANSCRIÇÃO SIMULADA')
    expect(custos).toHaveLength(1)
    expect(resultado.custoUsd).toBe(custos[0])
    const corpo = JSON.parse(sim.pedidos()[0]!.corpo) as { model: string; temperature?: number }
    expect(corpo.model).toBe('claude-haiku-5-5')
    expect(corpo.temperature).toBeUndefined()
  })
})
