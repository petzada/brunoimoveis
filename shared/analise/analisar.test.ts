// Análise ponta a ponta no modo imediato (B2–B4) contra o simulador em memória: extração com
// citações, conferência no trecho, Jev, reextração pelo Sonnet, riscos e resumo. Nenhum CPF sai.
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import {
  CHAVE_DO_IMOVEL,
  comLinha,
  EDITAL_SFI,
  EXTRACAO_ESPERADA,
  matriculaSintetica,
  RISCOS_ESPERADOS,
} from '../../fixtures/analise/documentos'
import { roteirosDaAnalise, type RoteirosDaAnalise } from '../../fixtures/analise/roteiros'
import { simuladorEmMemoria } from '../../simulador/src/memoria'
import { analisarImediato, type DocumentoComAvisos } from './analisar'
import { clientesDaIa } from './ia'
import { mascararPII } from './pii'

const CPF_FORMATADO = /\d{3}\.\d{3}\.\d{3}-\d{2}/

function documentos(): DocumentoComAvisos[] {
  return [
    { id: 'doc_edital', tipo: 'edital', paginas: EDITAL_SFI },
    { id: 'doc_matricula', tipo: 'matricula', paginas: mascararPII(matriculaSintetica()).paginas },
  ]
}

async function analisar(roteiros: RoteirosDaAnalise = {}, opcoes: { jev?: boolean } = {}) {
  const sim = simuladorEmMemoria({ roteiros: roteirosDaAnalise(roteiros) })
  const resultado = await analisarImediato(
    {
      imovelId: 'imv_teste',
      documentos: documentos(),
      contexto: { chaveFonte: CHAVE_DO_IMOVEL, cidade: 'SAO PAULO', uf: 'SP' },
      modo: 'imediato',
    },
    {
      ia: clientesDaIa(env, sim.fetch),
      jevLigado: opcoes.jev ?? true,
      limiarJev: 0.85,
    },
    { id: 'ana_teste', criadaEm: '2026-12-12T10:00:00.000Z' },
  )
  return { sim, ...resultado }
}

describe('analisarImediato', () => {
  it('extrai os campos com citação clicável, confere e não manda CPF a nenhum modelo', async () => {
    const { sim, analise, revisoes, custos } = await analisar()

    expect(analise.status).toBe('concluida')
    expect(revisoes).toEqual([])
    const { campos } = analise
    expect(campos.valor_avaliacao).toMatchObject({ valor: 35_000_000, status: 'verificado' })
    expect(campos.valor_avaliacao.citacoes[0]).toMatchObject({ documentoId: 'doc_edital', pagina: 3 })
    expect(campos.valor_avaliacao.citacoes[0]!.trecho).toContain('R$ 350.000,00')
    expect(campos.lance_minimo_2.valor).toBe(21_000_000)
    expect(campos.data_leilao_1.valor).toBe('2027-02-10T10:00:00-03:00')
    expect(campos.comissao_leiloeiro.valor).toBe(0.05)
    expect(campos.area_privativa_m2).toMatchObject({ valor: 65.4, status: 'verificado' })
    expect(campos.area_privativa_m2.citacoes[0]).toMatchObject({ documentoId: 'doc_matricula', pagina: 1 })
    expect(campos.ocupacao).toMatchObject({ valor: 'ocupado', status: 'verificado', confiancaJev: 0.97 })
    expect(campos.titular_atual.valor).toBe('credor_fiduciario')
    expect(campos.onus_matricula.valor).toEqual([
      { tipo: 'outro', descricao: 'R.2 alienação fiduciária à Caixa Econômica Federal', baixado: false },
    ])
    expect(campos.valor_divida).toMatchObject({ valor: null, status: 'nao_informado' })
    // Todo campo verificado tem citação (AGENTS.md regra 6).
    for (const campo of Object.values(campos)) {
      if (campo.status === 'verificado') expect(campo.citacoes.length).toBeGreaterThan(0)
    }

    expect(analise.riscos.map((r) => r.codigo)).toEqual([
      'ocupado',
      'preferencia_devedor',
      'divida_condominio_comprador',
    ])
    expect(analise.riscos[0]!.citacoes[0]).toMatchObject({ documentoId: 'doc_edital', pagina: 3 })
    expect(analise.resumo).toMatch(/^Apartamento em leilão extrajudicial/)

    // Custo de cada chamada: extração e riscos (Sonnet) + 13 categóricos no Jev.
    expect(custos.filter((c) => c.provedor === 'anthropic').map((c) => c.operacao)).toEqual([
      'extracao',
      'riscos',
    ])
    expect(custos.filter((c) => c.operacao === 'jev')).toHaveLength(13)
    expect(analise.custoUsd).toBeCloseTo(custos.reduce((s, c) => s + c.custoUsd, 0), 10)
    expect(analise.modelos).toContain('claude-sonnet-5-5')

    // Só texto mascarado sai: nenhum pedido (Anthropic ou OpenRouter) leva CPF.
    const pedidos = sim.pedidos()
    expect(pedidos.length).toBe(15)
    for (const pedido of pedidos) expect(pedido.corpo).not.toMatch(CPF_FORMATADO)
    expect(pedidos.some((p) => p.corpo.includes('[CPF_1]'))).toBe(true)
    // Nem os nomes sintéticos das fixtures (pedido #67): a máscara troca por [NOME_n].
    for (const pedido of pedidos) {
      expect(pedido.corpo).not.toMatch(/PESSOA SINT[ÉE]TICA|PESSOA SINT\\u00c9TICA/i)
    }
    expect(pedidos.some((p) => p.corpo.includes('[NOME_1]'))).toBe(true)
    // Citations ligadas, cache no sistema e no último documento, sem temperature.
    const extracao = JSON.parse(pedidos[0]!.corpo) as Record<string, unknown>
    expect(JSON.stringify(extracao)).toContain('"citations":{"enabled":true}')
    expect(extracao.temperature).toBeUndefined()
  })

  it('valor fora do trecho: o Sonnet reextrai; se errar de novo, fica nao_verificado e vai à revisão', async () => {
    const errada = comLinha(EXTRACAO_ESPERADA, 'valor_avaliacao:', {
      linha: 'valor_avaliacao: R$ 360.000,00',
    })
    const corrigida = await analisar({ extracao: errada })
    expect(corrigida.analise.campos.valor_avaliacao).toMatchObject({
      valor: 35_000_000,
      status: 'verificado',
      origem: 'sonnet',
    })
    expect(corrigida.revisoes).toEqual([])
    expect(corrigida.custos.map((c) => c.operacao)).toContain('reextracao')

    const deNovo = await analisar({ extracao: errada, reextracao: errada })
    expect(deNovo.analise.campos.valor_avaliacao.status).toBe('nao_verificado')
    expect(deNovo.revisoes).toEqual([
      { campo: 'valor_avaliacao', motivo: 'valor_fora_do_trecho', valorSugerido: 36_000_000 },
    ])
  })

  it('campo sem citação não passa: vai ao Sonnet', async () => {
    const semCitacao = comLinha(EXTRACAO_ESPERADA, 'lance_minimo_1:', {
      documento: undefined,
      bloco: undefined,
    })
    const { analise, sim } = await analisar({ extracao: semCitacao, reextracao: semCitacao })
    expect(analise.campos.lance_minimo_1.status).toBe('nao_verificado')
    expect(sim.pedidos().some((p) => p.corpo.includes('lance_minimo_1') && p.corpo.includes('Confira de novo'))).toBe(true)
  })

  it('Jev discorda com confiança: Sonnet confirma o Jev → verificado; senão → divergencia_jev', async () => {
    // O Jev diz "desocupado"; o Sonnet também → vale a escolha do Jev.
    const desocupado = comLinha(EXTRACAO_ESPERADA, 'ocupacao:', { linha: 'ocupacao: desocupado' })
    const resolvido = await analisar({
      reextracao: desocupado,
      jev: { ocupacao: { escolha: 'desocupado', probabilidade: 0.95 } },
    })
    expect(resolvido.analise.campos.ocupacao).toMatchObject({
      valor: 'desocupado',
      status: 'verificado',
      origem: 'sonnet',
      confiancaJev: 0.95,
    })
    expect(resolvido.revisoes).toEqual([])

    // O Sonnet mantém "ocupado" e o Jev, de novo, insiste em "desocupado" → especialista.
    const aberto = await analisar({ jev: { ocupacao: { escolha: 'desocupado', probabilidade: 0.95 } } })
    expect(aberto.analise.campos.ocupacao.status).toBe('nao_verificado')
    expect(aberto.revisoes).toEqual([
      { campo: 'ocupacao', motivo: 'divergencia_jev', valorSugerido: 'ocupado' },
    ])
  })

  it('Jev abaixo do limiar: o Sonnet desempata (concorda com o Jev → verificado; senão → revisão)', async () => {
    // Jev concorda, mas com 0,6: o Sonnet reextrai e também diz "nao" → os três batem.
    const concorda = await analisar({ jev: { aceita_fgts: { escolha: 'nao', probabilidade: 0.6 } } })
    expect(concorda.analise.campos.aceita_fgts).toMatchObject({
      valor: 'nao',
      status: 'verificado',
      origem: 'sonnet',
      confiancaJev: 0.6,
    })
    expect(concorda.custos.map((c) => c.operacao)).toContain('reextracao')

    // Jev aponta outra opção com 0,6: o Sonnet mantém "nao", o Jev não chega ao limiar → revisão.
    const diverge = await analisar({ jev: { aceita_fgts: { escolha: 'sim', probabilidade: 0.6 } } })
    expect(diverge.analise.campos.aceita_fgts.status).toBe('nao_verificado')
    expect(diverge.revisoes).toEqual([
      { campo: 'aceita_fgts', motivo: 'divergencia_jev', valorSugerido: 'nao' },
    ])
  })

  it('com a flag jev_verificador desligada, categórico citado vale e o OpenRouter não é chamado', async () => {
    const { analise, sim } = await analisar({}, { jev: false })
    expect(analise.campos.ocupacao).toMatchObject({ status: 'verificado' })
    expect(analise.campos.ocupacao.confiancaJev).toBeUndefined()
    expect(sim.pedidos().some((p) => p.url.includes('openrouter'))).toBe(false)
  })

  it('resumo com recomendação de compra é regenerado; persistindo, a frase sai', async () => {
    const comTermo = comLinha(RISCOS_ESPERADOS, 'resumo:', {
      linha: 'resumo: Apartamento ocupado em São Paulo. Recomendamos a compra. Pagamento à vista.',
    })
    const regenerado = await analisar({
      riscos: comTermo,
      reforcoDoResumo: [{ linha: 'resumo: Apartamento ocupado em São Paulo. Pagamento só à vista.' }],
    })
    expect(regenerado.analise.resumo).toBe('Apartamento ocupado em São Paulo. Pagamento só à vista.')

    const insistente = await analisar({ riscos: comTermo, reforcoDoResumo: comTermo })
    expect(insistente.analise.resumo).toBe('Apartamento ocupado em São Paulo. Pagamento à vista.')
    expect(insistente.analise.resumo).not.toMatch(/recomend|compre/i)
  })

  it('página escaneada sem texto: segue com o que há e sinaliza em campo próprio (fora do resumo)', async () => {
    const sim = simuladorEmMemoria({ roteiros: roteirosDaAnalise() })
    const docs = documentos()
    docs[1] = { ...docs[1]!, paginas: [...docs[1]!.paginas, ''], paginasSemTexto: [3] }
    const { analise } = await analisarImediato(
      { imovelId: 'imv_teste', documentos: docs, contexto: {}, modo: 'imediato' },
      { ia: clientesDaIa(env, sim.fetch), jevLigado: false, limiarJev: 0.85 },
    )
    expect(analise.paginasSemTexto).toEqual([
      { documentoId: 'doc_matricula', tipo: 'matricula', paginas: [3] },
    ])
    expect(analise.resumo).not.toContain('não foi lida')
    expect(sim.pedidos()[0]!.corpo).toContain('[página sem texto: imagem não transcrita]')
  })
})
