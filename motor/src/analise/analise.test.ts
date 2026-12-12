// Análise no motor, ponta a ponta contra o D1 e o R2 de teste, com a IA no simulador em memória:
// fila `analise` (texto, máscara, lote) → rotina → fila `lote_analise` (envia, coleta extração, envia
// e coleta riscos) → análise concluída, revisões, custo_ia e filas seguintes. Nada sai para a rede.
import { env } from 'cloudflare:workers'
import { eq, isNull } from 'drizzle-orm'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  CHAVE_DO_IMOVEL,
  EDITAL_SFI,
  matriculaSintetica,
} from '../../../fixtures/analise/documentos'
import { pdfSintetico } from '../../../fixtures/analise/pdf-sintetico'
import { roteirosDaAnalise, type RoteirosDaAnalise } from '../../../fixtures/analise/roteiros'
import { simuladorEmMemoria } from '../../../simulador/src/memoria'
import { VERSAO_PROMPT } from '../../../shared/analise/analisar'
import { decifrarMapa } from '../../../shared/analise/pii'
import { chaveDoTexto, sha256DoConteudo, textoDoDocumentoSchema } from '../../../shared/contratos/arquivos'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import { novoId } from '../../../shared/contratos/ids'
import {
  analisePorId,
  criarAnalise,
  custoIaDoDia,
  lotePorId,
  registrarCustoIa,
} from '../../../shared/db/analises'
import { gravarDocumento } from '../../../shared/db/documentos'
import { global } from '../../../shared/db/dono'
import { revisoesAbertas } from '../../../shared/db/revisoes'
import { analise, campoRevisao, custoIa, documento, imovel, loteAnalise } from '../../../shared/db/schema'
import { gravarFlag } from '../../../shared/flags'
import { consumirAnalise, consumirLote, rotinaDosLotes } from './analise'
import { transcricaoLigada } from './textos'

const CPF_FORMATADO = /\d{3}\.\d{3}\.\d{3}-\d{2}/
const AGORA = new Date('2026-12-12T13:00:00Z')

interface Filas {
  loteAnalise: { loteId: string }[]
  enriquecer: unknown[]
  compatibilidade: unknown[]
}

function ambienteDeTeste(): { ambiente: AmbienteDoMotor; filas: Filas } {
  const filas: Filas = { loteAnalise: [], enriquecer: [], compatibilidade: [] }
  const fila = <T,>(destino: T[]) => ({
    send: vi.fn(async (corpo: T) => void destino.push(corpo)),
    sendBatch: vi.fn(async (mensagens: { body: T }[]) => void destino.push(...mensagens.map((m) => m.body))),
  })
  return {
    filas,
    ambiente: {
      ...env,
      FILA_LOTE_ANALISE: fila(filas.loteAnalise),
      FILA_ENRIQUECER: fila(filas.enriquecer),
      FILA_COMPATIBILIDADE: fila(filas.compatibilidade),
    } as unknown as AmbienteDoMotor,
  }
}

/** Imóvel do catálogo com edital SFI e matrícula (página 3 "escaneada") no R2 e no D1. */
async function imovelComDocumentos(): Promise<{ imovelId: string; documentoIds: string[] }> {
  const imovelId = novoId('imv')
  await global(env.DB).inserir(imovel, {
    id: imovelId,
    fonteId: 'caixa',
    chaveFonte: `${CHAVE_DO_IMOVEL}-${imovelId}`,
    modalidade: 'leilao_sfi',
    uf: 'SP',
    cidade: 'SAO PAULO',
    tipo: 'apartamento',
    linkOficial: 'https://exemplo.invalid/imovel',
  })
  const documentoIds: string[] = []
  for (const [tipo, paginas] of [
    ['edital', EDITAL_SFI],
    // A 4ª página deixa o PDF único por teste (o sha256 é por conteúdo).
    ['matricula', [...matriculaSintetica(), null, `Página de controle ${imovelId}. ${'Texto sintético de teste. '.repeat(12)}`]],
  ] as const) {
    const pdf = pdfSintetico([...paginas])
    const sha256 = await sha256DoConteudo(pdf)
    const { documento: linha } = await gravarDocumento(env.DB, null, { tipo, origem: 'coleta', sha256 })
    await env.ARQUIVOS.put(linha.r2Key, pdf)
    documentoIds.push(linha.id)
  }
  return { imovelId, documentoIds }
}

function preparar(roteiros: RoteirosDaAnalise = {}) {
  const sim = simuladorEmMemoria({ roteiros: roteirosDaAnalise(roteiros) })
  const { ambiente, filas } = ambienteDeTeste()
  const eventos: string[] = []
  const dependencias = {
    fetchDaIa: sim.fetch,
    agora: () => AGORA,
    log: (evento: string) => void eventos.push(evento),
  }
  return { sim, ambiente, filas, eventos, dependencias }
}

/** Roda a rotina e consome as mensagens de `lote_analise` até não sobrar lote pendente. */
async function rodarLotes(
  ambiente: AmbienteDoMotor,
  filas: Filas,
  dependencias: ReturnType<typeof preparar>['dependencias'],
) {
  for (let rodada = 0; rodada < 8; rodada++) {
    filas.loteAnalise.length = 0
    if ((await rotinaDosLotes(ambiente)) === 0) return rodada
    for (const mensagem of [...filas.loteAnalise]) await consumirLote(mensagem, ambiente, dependencias)
  }
  throw new Error('lotes não terminaram')
}

beforeEach(async () => {
  await global(env.DB).apagar(campoRevisao, isNull(campoRevisao.revisadoEm))
  await global(env.DB).apagar(loteAnalise, eq(loteAnalise.status, 'montando'))
})

describe('fila analise + lotes da Batch API', { timeout: 60_000 }, () => {
  it('extrai o texto mascarado, analisa em duas etapas de lote e grava a análise concluída', async () => {
    const { sim, ambiente, filas, eventos, dependencias } = preparar()
    const { imovelId, documentoIds } = await imovelComDocumentos()
    expect(await transcricaoLigada(env.DB)).toBe(false)

    const id = await consumirAnalise({ imovelId, documentoIds, modo: 'lote' }, ambiente, dependencias)
    expect(id).toBeTruthy()

    // Texto guardado no R2, mascarado, com o mapa cifrado; documento marcado como pronto.
    const [, matricula] = await Promise.all(
      documentoIds.map((docId) => global(env.DB).primeiro(documento, eq(documento.id, docId))),
    )
    expect(matricula).toMatchObject({ textoStatus: 'pronto', paginas: 4, paginasEscaneadas: 1 })
    const guardado = textoDoDocumentoSchema.parse(
      await (await env.ARQUIVOS.get(chaveDoTexto(matricula!.sha256)))!.json(),
    )
    expect(guardado.paginas.join('\n')).not.toMatch(CPF_FORMATADO)
    expect(guardado.paginas[0]).toContain('[CPF_1]')
    expect(guardado.escaneadas).toEqual([])
    const mapa = await decifrarMapa(guardado.mapaCifrado!, matricula!.sha256, env.CHAVE_CIFRA_PII)
    expect(Object.keys(mapa)).toEqual(['[NOME_1]', '[CPF_1]', '[RG_1]', '[NOME_2]', '[CPF_2]'])
    expect(guardado.paginas.join('\n')).not.toContain('PESSOA SINTÉTICA')
    expect(eventos).toContain('paginas_sem_texto')

    expect((await analisePorId(env.DB, null, id!))?.status).toBe('em_lote')
    expect(sim.pedidos()).toHaveLength(0) // nada vai à IA antes do lote

    expect(await rodarLotes(ambiente, filas, dependencias)).toBeGreaterThanOrEqual(2)

    const linha = await analisePorId(env.DB, null, id!)
    expect(linha).toMatchObject({ status: 'concluida' })
    expect(linha!.campos!.valor_avaliacao).toMatchObject({ valor: 35_000_000, status: 'verificado' })
    expect(linha!.campos!.valor_avaliacao.citacoes[0]).toMatchObject({
      documentoId: documentoIds[0],
      pagina: 3,
    })
    expect(linha!.riscos!.map((r) => r.codigo)).toContain('ocupado')
    expect(linha!.paginasSemTexto).toEqual([
      { documentoId: documentoIds[1], tipo: 'matricula', paginas: [3] },
    ])
    expect(linha!.resumo).not.toContain('não foi lida')
    expect(linha!.custoUsd).toBeGreaterThan(0)
    expect((await global(env.DB).primeiro(imovel, eq(imovel.id, imovelId)))?.analiseId).toBe(id)

    // Duas etapas pela Batch API, com o custo do lote registrado.
    const lotes = await global(env.DB).selecionar(loteAnalise, eq(loteAnalise.status, 'concluido'))
    expect(lotes.filter((l) => l.itens.includes(id!)).map((l) => l.etapa).sort()).toEqual([
      'extracao',
      'riscos',
    ])
    const custos = await global(env.DB).selecionar(custoIa, eq(custoIa.analiseId, id!))
    expect(custos.map((c) => [c.operacao, c.lote])).toEqual(
      expect.arrayContaining([
        ['extracao', true],
        ['riscos', true],
      ]),
    )
    expect(filas.enriquecer).toEqual([{ imovelId }])
    expect(filas.compatibilidade).toEqual([{ imovelId }])

    // O que foi à IA: só lotes, sem CPF.
    const pedidos = sim.pedidos()
    expect(pedidos.some((p) => p.url.includes('/v1/messages/batches'))).toBe(true)
    for (const pedido of pedidos) expect(pedido.corpo).not.toMatch(CPF_FORMATADO)

    // A mesma mensagem de novo não cria outra análise.
    expect(
      await consumirAnalise({ imovelId, documentoIds, modo: 'lote' }, ambiente, dependencias),
    ).toBe(id)
  })

  it('com o Jev ligado, divergência abre revisão para o especialista', async () => {
    await gravarFlag(env.DB, 'jev_verificador', { ligada: true }, 'usr_teste')
    onTestFinished(() => gravarFlag(env.DB, 'jev_verificador', { ligada: false }, 'usr_teste'))
    const { ambiente, filas, dependencias } = preparar({
      jev: { ocupacao: { escolha: 'desocupado', probabilidade: 0.95 } },
    })
    const { imovelId, documentoIds } = await imovelComDocumentos()
    const id = await consumirAnalise({ imovelId, documentoIds, modo: 'lote' }, ambiente, dependencias)
    await rodarLotes(ambiente, filas, dependencias)

    const linha = await analisePorId(env.DB, null, id!)
    expect(linha?.status).toBe('concluida')
    expect(linha!.campos!.ocupacao.status).toBe('nao_verificado')
    expect(linha!.campos!.aceita_fgts).toMatchObject({ status: 'verificado', confiancaJev: 0.97 })
    const abertas = await revisoesAbertas(env.DB)
    expect(abertas.map((r) => [r.revisao.analiseId, r.revisao.campo, r.revisao.motivo])).toEqual([
      [id, 'ocupacao', 'divergencia_jev'],
    ])
    const jev = await global(env.DB).selecionar(custoIa, eq(custoIa.operacao, 'jev'))
    expect(jev.length).toBeGreaterThan(0)
  })

  it('modo imediato analisa na hora com o Sonnet, sem lote', async () => {
    const { sim, ambiente, filas, dependencias } = preparar()
    const { imovelId, documentoIds } = await imovelComDocumentos()
    const id = await consumirAnalise({ imovelId, documentoIds, modo: 'imediato' }, ambiente, dependencias)
    expect((await analisePorId(env.DB, null, id!))?.status).toBe('concluida')
    expect(sim.pedidos().some((p) => p.url.includes('batches'))).toBe(false)
    expect(filas.compatibilidade).toEqual([{ imovelId }])
  })

  it('alerta a equipe só quando o custo do dia cruza o limite', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dia = '2026-12-12'
    const antes = await custoIaDoDia(env.DB, dia)
    // Deixa o dia logo abaixo do limite (premissa custo_ia_alerta_usd_dia = 20).
    await registrarCustoIa(env.DB, {
      provedor: 'anthropic',
      modelo: 'claude-haiku-5-5',
      operacao: 'extracao',
      custoUsd: Math.max(20 - antes - 1e-9, 0),
      em: AGORA.toISOString(),
    })
    const { ambiente, dependencias } = preparar()
    const { imovelId, documentoIds } = await imovelComDocumentos()
    await consumirAnalise({ imovelId, documentoIds, modo: 'imediato' }, ambiente, dependencias)
    const alertas = aviso.mock.calls.filter(([texto, dados]) =>
      String(texto).includes('alerta da equipe') && JSON.stringify(dados).includes('custo_ia'),
    )
    expect(alertas).toHaveLength(1)
  })

  it('reentrega com a análise ainda pendente (caiu antes do lote) retoma e põe no lote', async () => {
    const { ambiente, eventos, dependencias } = preparar()
    const { imovelId, documentoIds } = await imovelComDocumentos()
    // Simula a queda: a análise foi criada, mas não chegou ao lote.
    const id = await criarAnalise(env.DB, null, { imovelId, documentoIds, versaoPrompt: VERSAO_PROMPT })
    expect(
      await consumirAnalise({ imovelId, documentoIds, modo: 'lote' }, ambiente, dependencias),
    ).toBe(id)
    expect(eventos).toContain('analise_retomada_no_lote')
    const linha = await global(env.DB).primeiro(analise, eq(analise.id, id))
    expect(linha).toMatchObject({ status: 'em_lote' })
    expect(await lotePorId(env.DB, linha!.loteId!)).toMatchObject({ etapa: 'extracao', itens: [id] })
    // De novo: já está no lote, não duplica.
    await consumirAnalise({ imovelId, documentoIds, modo: 'lote' }, ambiente, dependencias)
    expect(eventos).toContain('analise_repetida')
    expect((await lotePorId(env.DB, linha!.loteId!))?.itens).toEqual([id])
  })

  it('upload (imovelId nulo) ainda não é tratado nesta fatia', async () => {
    const { ambiente, dependencias } = preparar()
    await expect(
      consumirAnalise({ imovelId: null, documentoIds: ['doc_x'], modo: 'imediato' }, ambiente, dependencias),
    ).rejects.toThrow(/fatia 4/)
  })
})
