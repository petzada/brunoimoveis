// Fila `analise` no upload F8 (B7), ponta a ponta contra o D1 e o R2 de teste, com a IA no simulador
// em memória: a rota registra (`registrarUpload`) → o motor extrai o texto, mascara, analisa no modo
// imediato e grava como análise DO USUÁRIO. Falhas antes de gastar IA devolvem a cota (#78 d), e
// a mensagem de outro usuário não mexe no upload de ninguém. Nada sai para a rede.
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import {
  EDITAL_SFI,
  EXTRACAO_ESPERADA,
  matriculaSintetica,
  RISCOS_ESPERADOS,
} from '../../../fixtures/analise/documentos'
import { pdfSintetico } from '../../../fixtures/analise/pdf-sintetico'
import { roteirosDaAnalise } from '../../../fixtures/analise/roteiros'
import { simuladorEmMemoria } from '../../../simulador/src/memoria'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import { chaveDoPdf, sha256DoConteudo } from '../../../shared/contratos/arquivos'
import { PAGINAS_MAXIMAS_DO_UPLOAD } from '../../../shared/contratos/upload'
import { consumirCota, situacaoDaCota } from '../../../shared/cotas'
import { doUsuario, global } from '../../../shared/db/dono'
import { analise, campoRevisao, custoIa } from '../../../shared/db/schema'
import { criarUsuarioDeTeste } from '../../../shared/db/testes/isolamento'
import { registrarUpload, situacaoDoUpload } from '../../../shared/db/uploads'
import { consumirAnalise } from './analise'

// Relógio real: a cota volta no período em que a análise nasceu (`criada_em`, gravado com a hora atual).
const AGORA = new Date()
let sequencia = 0

function preparar(opcoes: { semIa?: boolean } = {}) {
  // Upload = só o edital (documento 0): as linhas que citam a matrícula ficam de fora.
  const doEdital = <T extends { documento?: number }>(linhas: T[]) =>
    linhas.filter((linha) => linha.documento !== 1)
  const sim = simuladorEmMemoria({
    roteiros: opcoes.semIa
      ? { anthropic: [{ erro: { status: 400, tipo: 'invalid_request_error' } }] }
      : roteirosDaAnalise({
          extracao: doEdital(EXTRACAO_ESPERADA),
          riscos: doEdital(RISCOS_ESPERADOS),
        }),
  })
  const fila = { send: vi.fn(async () => {}), sendBatch: vi.fn(async () => {}) }
  const notificar = { send: vi.fn(async (_mensagem: unknown) => {}), sendBatch: vi.fn() }
  const ambiente = {
    ...env,
    FILA_ENRIQUECER: fila,
    FILA_COMPATIBILIDADE: fila,
    FILA_LOTE_ANALISE: fila,
    FILA_NOTIFICAR: notificar,
  } as unknown as AmbienteDoMotor
  const eventos: string[] = []
  return {
    sim,
    ambiente,
    fila,
    notificar,
    eventos,
    dependencias: {
      fetchDaIa: sim.fetch,
      agora: () => AGORA,
      log: (e: string) => void eventos.push(e),
    },
  }
}

/** O que a rota faz: PDF no R2, documento + análise pendente e a cota gasta no aceite. */
async function enviar(usuarioId: string, paginas: (string | null)[] = [...EDITAL_SFI]) {
  const pdf = pdfSintetico([...paginas, `Controle ${++sequencia} ${Math.random()}`])
  const sha256 = await sha256DoConteudo(pdf)
  await env.ARQUIVOS.put(chaveDoPdf(sha256), pdf)
  expect(await consumirCota(env.DB, usuarioId, 'upload', AGORA)).toBe(true)
  const registrado = await registrarUpload(
    env.DB,
    usuarioId,
    { sha256, versaoPrompt: 'teste' },
    AGORA,
  )
  return {
    ...registrado,
    mensagem: {
      imovelId: null,
      documentoIds: [registrado.documentoId],
      modo: 'imediato' as const,
      usuarioId,
    },
  }
}

const usados = async (usuarioId: string) =>
  (await situacaoDaCota(env.DB, usuarioId, 'upload', AGORA)).usados

describe('fila `analise`: upload F8', () => {
  it('analisa no modo imediato e grava a análise do usuário (sem revisão nem filas do catálogo)', async () => {
    const { ambiente, fila, notificar, sim, dependencias } = preparar()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'upload')
    // Edital judicial enviado com a matrícula no mesmo PDF (CPFs sintéticos nas páginas 4 e 5).
    const { analiseId, mensagem } = await enviar(usuarioId, [
      ...EDITAL_SFI,
      ...matriculaSintetica(),
    ])

    expect(await consumirAnalise(mensagem, ambiente, dependencias)).toBe(analiseId)

    const situacao = await situacaoDoUpload(env.DB, usuarioId, analiseId)
    expect(situacao?.etapa).toBe('concluida')
    expect(situacao?.documentos[0]).toMatchObject({
      textoStatus: 'pronto',
      paginas: EDITAL_SFI.length + 3,
    })
    // O PDF do usuário só vai ao modelo como texto mascarado (AGENTS.md regra 6).
    for (const pedido of sim.pedidos())
      expect(pedido.corpo).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/)
    expect(sim.pedidos().some((p) => p.corpo.includes('[CPF_1]'))).toBe(true)
    expect(situacao?.analise?.campos.numero_edital.valor).toBe('0001/2026')
    expect(situacao?.analise?.campos.numero_edital.status).not.toBe('nao_informado')
    expect(situacao?.analise?.resumo).toBeTruthy()
    // Extração com o Sonnet (modo imediato) e nada pela Batch API.
    expect(sim.pedidos().some((p) => p.url.includes('/batches'))).toBe(false)
    expect(sim.pedidos().some((p) => p.corpo.includes('sonnet'))).toBe(true)
    expect(fila.send).not.toHaveBeenCalled()
    expect(await global(env.DB).contar(campoRevisao, eq(campoRevisao.analiseId, analiseId))).toBe(0)
    const custos = await global(env.DB).selecionar(custoIa, eq(custoIa.analiseId, analiseId))
    expect(custos.length).toBeGreaterThan(0)
    expect(await usados(usuarioId)).toBe(1)
    // O e-mail "análise pronta" entrou na fila uma vez (pedido #87), com a data do envio.
    expect(notificar.send).toHaveBeenCalledTimes(1)
    expect(notificar.send.mock.calls[0]![0]).toMatchObject({
      modelo: 'analise_pronta',
      chaveIdempotencia: `analise_pronta:${analiseId}`,
      dados: { destinoTipo: 'usuario', destinoId: usuarioId, analiseId },
    })

    // Reentrega: nada a fazer (nem outro aviso).
    expect(await consumirAnalise(mensagem, ambiente, dependencias)).toBeNull()
    expect(notificar.send).toHaveBeenCalledTimes(1)
  })

  it('mais de 300 páginas: falha antes de qualquer IA e devolve a cota', async () => {
    const { ambiente, sim, notificar, dependencias } = preparar()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'paginas')
    const paginas = Array.from({ length: PAGINAS_MAXIMAS_DO_UPLOAD }, (_, i) => `Página ${i + 1}`)
    const { analiseId, mensagem } = await enviar(usuarioId, paginas)
    await consumirAnalise(mensagem, ambiente, dependencias)
    const linha = await doUsuario(env.DB, usuarioId).primeiro(analise, eq(analise.id, analiseId))
    expect(linha?.status).toBe('falhou')
    expect(linha?.erro).toMatch(/^paginas_demais:/)
    expect((await situacaoDoUpload(env.DB, usuarioId, analiseId))?.motivoDaFalha).toBe(
      'paginas_demais',
    )
    expect(sim.pedidos()).toHaveLength(0)
    expect(await usados(usuarioId)).toBe(0)
    // Falha não manda e-mail: a tela mostra o motivo.
    expect(notificar.send).not.toHaveBeenCalled()
  })

  it('IA fora do ar no meio: falha, e a cota só volta se nada foi gasto', async () => {
    const { ambiente, dependencias } = preparar({ semIa: true })
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'ia-caiu')
    const { analiseId, mensagem } = await enviar(usuarioId)
    await consumirAnalise(mensagem, ambiente, dependencias)
    const linha = await doUsuario(env.DB, usuarioId).primeiro(analise, eq(analise.id, analiseId))
    expect(linha?.status).toBe('falhou')
    expect(linha?.erro).toMatch(/^analise:/)
    // A primeira chamada já falhou (nenhum custo): a cota volta.
    expect(await usados(usuarioId)).toBe(0)
  })

  it('apagada pela pessoa no meio da leitura: não chama a IA, não marca falha nem devolve cota', async () => {
    const { ambiente, sim, notificar, eventos, dependencias } = preparar()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'apagou-no-meio')
    const { analiseId, mensagem } = await enviar(usuarioId)
    // "Apagar agora" enquanto o motor lê o PDF do R2 (a rota apaga a análise; o texto fica no R2).
    const arquivos = ambiente.ARQUIVOS
    const comApagarNoMeio = {
      ...ambiente,
      ARQUIVOS: {
        head: arquivos.head.bind(arquivos),
        put: arquivos.put.bind(arquivos),
        delete: arquivos.delete.bind(arquivos),
        list: arquivos.list.bind(arquivos),
        get: async (...args: Parameters<R2Bucket['get']>) => {
          await doUsuario(env.DB, usuarioId).apagar(analise, eq(analise.id, analiseId))
          return arquivos.get(...args)
        },
      },
    } as unknown as AmbienteDoMotor

    expect(await consumirAnalise(mensagem, comApagarNoMeio, dependencias)).toBeNull()
    expect(sim.pedidos()).toHaveLength(0)
    expect(eventos).toContain('upload_apagado')
    expect(eventos).not.toContain('upload_falhou')
    expect(await doUsuario(env.DB, usuarioId).contar(analise, eq(analise.id, analiseId))).toBe(0)
    // A cota gasta no envio continua gasta: a pessoa apagou, não houve falha nossa.
    expect(await usados(usuarioId)).toBe(1)
    expect(notificar.send).not.toHaveBeenCalled()
  })

  it('isolamento: a mensagem com outro usuarioId não analisa nem altera o upload de A', async () => {
    const { ambiente, sim, dependencias } = preparar()
    const usuarioA = await criarUsuarioDeTeste(env.DB, 'a')
    const usuarioB = await criarUsuarioDeTeste(env.DB, 'b')
    const { analiseId, mensagem } = await enviar(usuarioA)
    expect(
      await consumirAnalise({ ...mensagem, usuarioId: usuarioB }, ambiente, dependencias),
    ).toBeNull()
    const linha = await doUsuario(env.DB, usuarioA).primeiro(analise, eq(analise.id, analiseId))
    expect(linha?.status).toBe('pendente')
    expect(sim.pedidos()).toHaveLength(0)
  })

  it('sem usuarioId a mensagem de upload é recusada', async () => {
    const { ambiente, dependencias } = preparar()
    await expect(
      consumirAnalise(
        { imovelId: null, documentoIds: ['doc_x'], modo: 'imediato' },
        ambiente,
        dependencias,
      ),
    ).rejects.toThrow(/usuarioId/)
  })
})
