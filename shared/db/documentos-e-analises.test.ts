// Camada de dados da fatia 2: documentos, pedido de análise, resultado, lotes, revisão de campo e
// custo de IA. Dados sintéticos.
import type { D1Database } from '@cloudflare/workers-types'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  CHAVES_CAMPO,
  camposVazios,
  MAXIMO_DE_PEDIDOS_POR_LOTE,
  type Analise,
} from '../contratos/analise'
import { novoId } from '../contratos/ids'
import {
  adicionarAoLote,
  analiseDoImovel,
  analiseExistente,
  analisePorId,
  analisesDoCatalogo,
  analisesQueFalharam,
  concluirLote,
  contextoDoImovel,
  criarAnalise,
  custoIaDoDia,
  custoIaDoImovel,
  gravarResultadoDaAnalise,
  limitesDoDiaEmSaoPaulo,
  loteMontando,
  lotePorId,
  lotesPendentes,
  lotesRecentes,
  marcarAnaliseFalhou,
  marcarLoteEnviado,
  registrarCustoIa,
  resumoDaFila,
} from './analises'
import {
  documentosDoImovel,
  documentosPorIds,
  gravarDocumento,
  gravarTextoDoDocumento,
  ligarDocumentoAoImovel,
  marcarAnalisePedida,
} from './documentos'
import { doUsuario, global } from './dono'
import {
  abrirRevisoes,
  corrigirCampo,
  revisaoPorId,
  revisoesAbertas,
  totalDeRevisoesFechadas,
} from './revisoes'
import { analise, campoRevisao, custoIa, documento, imovel, loteAnalise } from './schema'
import { bancoDeTeste, criarUsuarioDeTeste, testarIsolamento } from './testes/isolamento'

const sha = (letra: string) => letra.repeat(64)

async function novoImovel(d1: D1Database): Promise<string> {
  const id = novoId('imv')
  await global(d1).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: id,
    modalidade: 'leilao_sfi',
    uf: 'SP',
    cidade: 'SAO PAULO',
    tipo: 'apartamento',
    linkOficial: 'https://exemplo.invalid/imovel',
  })
  return id
}

function analiseConcluida(id: string, imovelId: string | null, documentoIds: string[]): Analise {
  const campos = camposVazios('haiku')
  campos.ocupacao = {
    valor: 'ocupado',
    status: 'nao_verificado',
    citacoes: [{ documentoId: documentoIds[0]!, pagina: 2, trecho: 'imóvel ocupado' }],
    origem: 'haiku',
  }
  return {
    id,
    imovelId,
    documentoIds,
    campos,
    riscos: [],
    resumo: 'Resumo sintético.',
    versaoPrompt: 'extracao.v1',
    modelos: ['claude-haiku-5-5'],
    custoUsd: 0.01,
    status: 'concluida',
    criadaEm: new Date().toISOString(),
  }
}

describe('documentos', () => {
  it('reaproveita o documento do mesmo dono pelo sha256 e separa donos diferentes', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const novo = { tipo: 'matricula' as const, origem: 'coleta' as const, sha256: sha('a') }

    const primeiro = await gravarDocumento(d1, null, novo)
    const repetido = await gravarDocumento(d1, null, novo)
    const doUpload = await gravarDocumento(d1, usuario, { ...novo, origem: 'upload' })

    expect(primeiro.novo).toBe(true)
    expect(primeiro.documento.r2Key).toBe(`pdfs/${sha('a')}.pdf`)
    expect(repetido).toEqual({ documento: primeiro.documento, novo: false })
    expect(doUpload.novo).toBe(true)
    expect(doUpload.documento.id).not.toBe(primeiro.documento.id)
    expect(doUpload.documento.usuarioId).toBe(usuario)
  })

  it('liga ao imóvel e lista só os do catálogo, com o papel', async () => {
    const d1 = bancoDeTeste()
    const imovelId = await novoImovel(d1)
    const { documento: matricula } = await gravarDocumento(d1, null, {
      tipo: 'matricula',
      origem: 'coleta',
      sha256: sha('b'),
    })
    await ligarDocumentoAoImovel(d1, { imovelId, documentoId: matricula.id, papel: 'outro' })
    await ligarDocumentoAoImovel(d1, { imovelId, documentoId: matricula.id, papel: 'matricula' })

    const usuario = await criarUsuarioDeTeste(d1)
    const { documento: doUsuarioDoc } = await gravarDocumento(d1, usuario, {
      tipo: 'edital',
      origem: 'upload',
      sha256: sha('c'),
    })
    await expect(
      ligarDocumentoAoImovel(d1, { imovelId, documentoId: doUsuarioDoc.id, papel: 'edital' }),
    ).rejects.toThrow()

    const lista = await documentosDoImovel(d1, imovelId)
    expect(lista.map((item) => [item.documento.id, item.papel])).toEqual([
      [matricula.id, 'matricula'],
    ])
  })

  it('grava o resultado da extração de texto', async () => {
    const d1 = bancoDeTeste()
    const { documento: doc } = await gravarDocumento(d1, null, {
      tipo: 'edital',
      origem: 'coleta',
      sha256: sha('d'),
    })
    expect(
      await gravarTextoDoDocumento(d1, null, doc.id, {
        paginas: 3,
        paginasEscaneadas: 1,
        textoR2Key: `textos/${sha('d')}.json`,
        textoStatus: 'pronto',
      }),
    ).toBe(true)
    const lida = await global(d1).primeiro(documento, eq(documento.id, doc.id))
    expect(lida).toMatchObject({ paginas: 3, paginasEscaneadas: 1, textoStatus: 'pronto' })
  })

  it('marca o pedido de análise uma vez por conjunto de documentos', async () => {
    const d1 = bancoDeTeste()
    const imovelId = await novoImovel(d1)
    expect(await marcarAnalisePedida(d1, imovelId, ['doc_b', 'doc_a'])).toBe(true)
    expect(await marcarAnalisePedida(d1, imovelId, ['doc_a', 'doc_b', 'doc_a'])).toBe(false)
    expect(await marcarAnalisePedida(d1, imovelId, ['doc_a', 'doc_b', 'doc_c'])).toBe(true)
    const lido = await global(d1).primeiro(imovel, eq(imovel.id, imovelId))
    expect(lido?.analisePedidaDocumentos).toEqual(['doc_a', 'doc_b', 'doc_c'])
    expect(await marcarAnalisePedida(d1, 'imv_inexistente', ['doc_a'])).toBe(false)
  })
})

describe('análises', () => {
  it('grava o resultado, aponta o imóvel e mostra o estado na ficha', async () => {
    const d1 = bancoDeTeste()
    const imovelId = await novoImovel(d1)
    expect(await analiseDoImovel(d1, imovelId)).toEqual({
      concluida: null,
      concluidaEm: null,
      emAndamento: null,
      ultimaFalhou: false,
    })

    const id = await criarAnalise(d1, null, {
      imovelId,
      documentoIds: ['doc_1'],
      versaoPrompt: 'extracao.v1',
    })
    expect((await analiseDoImovel(d1, imovelId)).emAndamento?.id).toBe(id)

    const agora = new Date('2026-12-12T15:00:00.000Z')
    expect(
      await gravarResultadoDaAnalise(d1, null, analiseConcluida(id, imovelId, ['doc_1']), agora),
    ).toBe(true)
    const estado = await analiseDoImovel(d1, imovelId)
    expect(estado.concluida?.id).toBe(id)
    expect(estado.concluida?.campos.ocupacao.valor).toBe('ocupado')
    expect(estado.concluidaEm).toBe(agora.toISOString())
    expect(estado.emAndamento).toBeNull()

    const outra = await criarAnalise(d1, null, {
      imovelId,
      documentoIds: ['doc_1'],
      versaoPrompt: 'extracao.v2',
    })
    await marcarAnaliseFalhou(d1, null, outra, 'x'.repeat(900))
    const depois = await analiseDoImovel(d1, imovelId)
    expect(depois.concluida?.id).toBe(id)
    expect(depois.ultimaFalhou).toBe(true)
    expect((await analisePorId(d1, null, outra))?.erro).toHaveLength(500)
  })

  it('recusa resultado fora do contrato', async () => {
    const d1 = bancoDeTeste()
    const id = await criarAnalise(d1, null, {
      imovelId: null,
      documentoIds: ['doc_1'],
      versaoPrompt: 'v1',
    })
    const ruim = { ...analiseConcluida(id, null, ['doc_1']), resumo: 3 } as unknown as Analise
    await expect(gravarResultadoDaAnalise(d1, null, ruim)).rejects.toThrow()
  })

  it('análise de upload não aponta imóvel e fica só com o dono', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const id = await criarAnalise(d1, usuario, {
      imovelId: null,
      documentoIds: ['doc_1'],
      versaoPrompt: 'v1',
    })
    expect(await gravarResultadoDaAnalise(d1, usuario, analiseConcluida(id, null, ['doc_1']))).toBe(
      true,
    )
    expect(await analisePorId(d1, null, id)).toBeNull()
    expect((await analisePorId(d1, usuario, id))?.status).toBe('concluida')
  })
})

describe('lotes', () => {
  it('junta análises no lote montando, sem repetir, e para depois de enviado', async () => {
    const d1 = bancoDeTeste()
    const antes = await resumoDaFila(d1)
    const lote = await loteMontando(d1, 'extracao')
    expect((await loteMontando(d1, 'extracao')).id).toBe(lote.id)
    expect((await loteMontando(d1, 'riscos')).id).not.toBe(lote.id)

    const a = await criarAnalise(d1, null, {
      imovelId: null,
      documentoIds: ['d'],
      versaoPrompt: 'v',
    })
    const b = await criarAnalise(d1, null, {
      imovelId: null,
      documentoIds: ['d'],
      versaoPrompt: 'v',
    })
    expect(await adicionarAoLote(d1, lote.id, [a])).toBe(true)
    expect(await adicionarAoLote(d1, lote.id, [a, b])).toBe(true)
    const lido = await global(d1).primeiro(loteAnalise, eq(loteAnalise.id, lote.id))
    expect([...(lido?.itens ?? [])].sort()).toEqual([a, b].sort())
    expect(await analisePorId(d1, null, a)).toMatchObject({ status: 'em_lote', loteId: lote.id })

    await global(d1).atualizar(loteAnalise, { status: 'enviado' }, eq(loteAnalise.id, lote.id))
    const c = await criarAnalise(d1, null, {
      imovelId: null,
      documentoIds: ['d'],
      versaoPrompt: 'v',
    })
    expect(await adicionarAoLote(d1, lote.id, [c])).toBe(false)
    expect((await analisePorId(d1, null, c))?.status).toBe('pendente')

    const resumo = await resumoDaFila(d1)
    expect(resumo.analises.em_lote ?? 0).toBe((antes.analises.em_lote ?? 0) + 2)
    expect(resumo.analises.pendente ?? 0).toBe((antes.analises.pendente ?? 0) + 1)
    expect(resumo.lotes).toEqual(
      expect.arrayContaining([{ status: 'enviado', etapa: 'extracao', total: 1 }]),
    )
  })
})

describe('lotes: ciclo da Batch API (pedido #56)', () => {
  it('loteMontando respeita 500 itens; enviar, pendentes, concluir e lotes recentes', async () => {
    const d1 = bancoDeTeste()
    const cheio = await loteMontando(d1, 'riscos')
    const ids = Array.from({ length: MAXIMO_DE_PEDIDOS_POR_LOTE }, (_, i) => `ana_cheio_${i}`)
    await global(d1).atualizar(loteAnalise, { itens: ids }, eq(loteAnalise.id, cheio.id))
    const outro = await loteMontando(d1, 'riscos')
    expect(outro.id).not.toBe(cheio.id)

    const a = await criarAnalise(d1, null, {
      imovelId: null,
      documentoIds: ['d'],
      versaoPrompt: 'v',
    })
    expect(await adicionarAoLote(d1, outro.id, [a])).toBe(true)
    const pendentes = (await lotesPendentes(d1)).map((lote) => lote.id)
    expect(pendentes).toEqual(expect.arrayContaining([cheio.id, outro.id]))

    const agora = new Date('2026-12-12T12:00:00.000Z')
    expect(await marcarLoteEnviado(d1, outro.id, 'msgbatch_x', agora)).toBe(true)
    expect(await marcarLoteEnviado(d1, outro.id, 'msgbatch_y', agora)).toBe(false)
    expect(await lotePorId(d1, outro.id)).toMatchObject({
      status: 'enviado',
      batchIdAnthropic: 'msgbatch_x',
    })
    await concluirLote(d1, outro.id, { status: 'concluido', custoUsd: 0.5 }, agora)
    expect((await lotesPendentes(d1)).map((lote) => lote.id)).not.toContain(outro.id)
    const recente = (await lotesRecentes(d1, 200)).find((lote) => lote.id === outro.id)
    expect(recente).toMatchObject({ status: 'concluido', custoUsd: 0.5, itens: [a] })
    expect((await analisesDoCatalogo(d1, [a, 'ana_nenhuma'])).map((l) => l.id)).toEqual([a])
  })

  it('analiseExistente, analisesQueFalharam e contextoDoImovel (só catálogo)', async () => {
    const d1 = bancoDeTeste()
    const imovelId = await novoImovel(d1)
    const id = await criarAnalise(d1, null, {
      imovelId,
      documentoIds: ['doc_b', 'doc_a'],
      versaoPrompt: 'v1',
    })
    expect(await analiseExistente(d1, imovelId, ['doc_a', 'doc_b'], 'v1')).toEqual({
      id,
      status: 'pendente',
    })
    expect(await analiseExistente(d1, imovelId, ['doc_a'], 'v1')).toBeNull()
    await marcarAnaliseFalhou(d1, null, id, 'sintético')
    expect(await analiseExistente(d1, imovelId, ['doc_a', 'doc_b'], 'v1')).toBeNull()
    const falhas = await analisesQueFalharam(d1, { dias: 1 })
    expect(falhas.find((f) => f.id === id)).toMatchObject({ imovelId, erro: 'sintético' })
    expect(await contextoDoImovel(d1, imovelId)).toMatchObject({
      fonte: 'caixa',
      uf: 'SP',
      modalidade: 'leilao_sfi',
    })
    expect(await contextoDoImovel(d1, null)).toEqual({})
  })

  it('documentosPorIds: na ordem pedida e só do dono', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const { documento: a } = await gravarDocumento(d1, null, {
      tipo: 'edital',
      origem: 'coleta',
      sha256: sha('7'),
    })
    const { documento: b } = await gravarDocumento(d1, null, {
      tipo: 'matricula',
      origem: 'coleta',
      sha256: sha('8'),
    })
    const { documento: deUsuario } = await gravarDocumento(d1, usuario, {
      tipo: 'edital',
      origem: 'upload',
      sha256: sha('9'),
    })
    expect((await documentosPorIds(d1, null, [b.id, a.id, deUsuario.id])).map((d) => d.id)).toEqual(
      [b.id, a.id],
    )
    expect((await documentosPorIds(d1, usuario, [a.id, deUsuario.id])).map((d) => d.id)).toEqual([
      deUsuario.id,
    ])
  })
})

describe('limite de 100 variáveis do D1 (pedido #60)', () => {
  /** O D1 de produção recusa instrução com mais de 100 variáveis; o local aceita. Aqui, recusa. */
  function comLimiteDoD1(d1: D1Database): D1Database {
    return new Proxy(d1, {
      get(alvo, chave) {
        if (chave === 'prepare') {
          return (consulta: string) => {
            const instrucao = alvo.prepare(consulta)
            return new Proxy(instrucao, {
              get(st, k) {
                if (k === 'bind') {
                  return (...valores: unknown[]) => {
                    if (valores.length > 100) throw new Error('too many SQL variables')
                    return st.bind(...valores)
                  }
                }
                const v = Reflect.get(st, k)
                return typeof v === 'function' ? v.bind(st) : v
              },
            })
          }
        }
        const v = Reflect.get(alvo, chave)
        return typeof v === 'function' ? v.bind(alvo) : v
      },
    })
  }

  it('analisesDoCatalogo lê um lote de 150 análises', async () => {
    const d1 = bancoDeTeste()
    const imovelId = await novoImovel(d1)
    const ids: string[] = []
    for (let i = 0; i < 150; i++) {
      ids.push(
        await criarAnalise(d1, null, { imovelId, documentoIds: [`d${i}`], versaoPrompt: 'v' }),
      )
    }
    const lidas = await analisesDoCatalogo(comLimiteDoD1(d1), [...ids, ids[0]!])
    expect(lidas.map((linha) => linha.id).sort()).toEqual([...ids].sort())
    await global(d1).apagar(analise, eq(analise.imovelId, imovelId))
  })

  it('registrarCustoIa grava 20 linhas de uma vez', async () => {
    const d1 = bancoDeTeste()
    const imovelId = await novoImovel(d1)
    await registrarCustoIa(
      d1,
      Array.from({ length: 20 }, () => ({
        provedor: 'openrouter' as const,
        modelo: 'typesafe/jev-1.14',
        operacao: 'jev' as const,
        imovelId,
        tokensEntrada: 10,
        tokensSaida: 1,
        tokensEmCache: 0,
        custoUsd: 0.001,
        // Dia sem outro custo nos testes deste arquivo (a soma do dia é testada abaixo).
        em: '2020-01-01T12:00:00.000Z',
      })),
    )
    expect(await global(d1).contar(custoIa, eq(custoIa.imovelId, imovelId))).toBe(20)
  })

  it('abrirRevisoes abre todos os campos de uma vez', async () => {
    const d1 = bancoDeTeste()
    const imovelId = await novoImovel(d1)
    const id = await criarAnalise(d1, null, { imovelId, documentoIds: ['d'], versaoPrompt: 'v' })
    await gravarResultadoDaAnalise(d1, null, analiseConcluida(id, imovelId, ['d']))
    const pedidos = CHAVES_CAMPO.map((campo) => ({
      campo,
      motivo: 'outro' as const,
      valorSugerido: null,
    }))
    const fechadasAntes = await totalDeRevisoesFechadas(d1)
    expect(await abrirRevisoes(d1, id, pedidos)).toBe(CHAVES_CAMPO.length)
    const [uma] = await global(d1).selecionar(campoRevisao, eq(campoRevisao.analiseId, id))
    expect(await revisaoPorId(d1, uma!.id)).toMatchObject({
      revisao: { id: uma!.id },
      analise: { id, imovelId },
      imovel: { id: imovelId },
    })
    expect(await totalDeRevisoesFechadas(d1)).toBe(fechadasAntes)
    // Não deixa revisões abertas para os testes seguintes do arquivo.
    await global(d1).apagar(campoRevisao, eq(campoRevisao.analiseId, id))
  })
})

describe('revisão de campo', () => {
  async function analiseComRevisao(d1: D1Database) {
    const imovelId = await novoImovel(d1)
    const id = await criarAnalise(d1, null, {
      imovelId,
      documentoIds: ['doc_1'],
      versaoPrompt: 'v',
    })
    await gravarResultadoDaAnalise(d1, null, analiseConcluida(id, imovelId, ['doc_1']))
    return { imovelId, analiseId: id }
  }

  it('abre uma revisão por campo, lista com o campo atual e corrige na análise', async () => {
    const d1 = bancoDeTeste()
    const { imovelId, analiseId } = await analiseComRevisao(d1)
    const pedido = {
      campo: 'ocupacao' as const,
      motivo: 'divergencia_jev' as const,
      valorSugerido: 'ocupado',
    }
    expect(await abrirRevisoes(d1, analiseId, [pedido])).toBe(1)
    expect(await abrirRevisoes(d1, analiseId, [pedido])).toBe(0)

    const [aberta] = await revisoesAbertas(d1)
    expect(aberta?.revisao.campo).toBe('ocupacao')
    expect(aberta?.campoAtual?.valor).toBe('ocupado')
    expect(aberta?.imovel?.id).toBe(imovelId)

    expect(
      await corrigirCampo(d1, {
        revisaoId: aberta!.revisao.id,
        valor: 'xyz',
        revisadoPor: 'usr_x',
      }),
    ).toEqual({ ok: false, motivo: 'valor_invalido' })
    expect(
      await corrigirCampo(d1, {
        revisaoId: aberta!.revisao.id,
        valor: 'desocupado',
        revisadoPor: 'usr_especialista',
      }),
    ).toEqual({ ok: true, analiseId, imovelId })
    expect(
      await corrigirCampo(d1, {
        revisaoId: aberta!.revisao.id,
        valor: 'ocupado',
        revisadoPor: 'x',
      }),
    ).toEqual({ ok: false, motivo: 'ja_revisada' })

    const campo = (await analiseDoImovel(d1, imovelId)).concluida?.campos.ocupacao
    expect(campo).toMatchObject({
      valor: 'desocupado',
      status: 'corrigido',
      origem: 'especialista',
    })
    expect(campo?.citacoes).toHaveLength(1)
    expect(await revisoesAbertas(d1)).toEqual([])
    // Fechada a anterior, o mesmo campo pode ganhar nova revisão (ex.: reprocessamento).
    expect(await abrirRevisoes(d1, analiseId, [pedido])).toBe(1)
  })

  it('análise substituída por uma mais nova: a revisão fecha sem valor e a análise antiga não muda (#69 b)', async () => {
    const d1 = bancoDeTeste()
    const { imovelId, analiseId } = await analiseComRevisao(d1)
    await abrirRevisoes(d1, analiseId, [
      { campo: 'ocupacao', motivo: 'divergencia_jev', valorSugerido: 'ocupado' },
    ])
    const aberta = (await revisoesAbertas(d1)).find((r) => r.revisao.analiseId === analiseId)
    const nova = await criarAnalise(d1, null, {
      imovelId,
      documentoIds: ['doc_1', 'doc_2'],
      versaoPrompt: 'v',
    })
    await gravarResultadoDaAnalise(d1, null, analiseConcluida(nova, imovelId, ['doc_1', 'doc_2']))

    expect(
      await corrigirCampo(d1, {
        revisaoId: aberta!.revisao.id,
        valor: 'desocupado',
        revisadoPor: 'usr_especialista',
      }),
    ).toEqual({ ok: false, motivo: 'substituida' })
    expect((await revisoesAbertas(d1)).some((r) => r.revisao.id === aberta!.revisao.id)).toBe(false)
    const fechada = await revisaoPorId(d1, aberta!.revisao.id)
    expect(fechada?.revisao).toMatchObject({ revisadoPor: null, valorCorrigido: null })
    const antiga = await global(d1).primeiro(analise, eq(analise.id, analiseId))
    expect(antiga?.campos?.ocupacao).toMatchObject({ valor: 'ocupado' })
  })

  it('não abre revisão para análise de upload', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const id = await criarAnalise(d1, usuario, {
      imovelId: null,
      documentoIds: ['d'],
      versaoPrompt: 'v',
    })
    await expect(
      abrirRevisoes(d1, id, [{ campo: 'ocupacao', motivo: 'outro', valorSugerido: null }]),
    ).rejects.toThrow()
  })

  it('pagina pelo id', async () => {
    const d1 = bancoDeTeste()
    const { analiseId } = await analiseComRevisao(d1)
    await abrirRevisoes(d1, analiseId, [
      { campo: 'ocupacao', motivo: 'outro', valorSugerido: null },
      { campo: 'aceita_fgts', motivo: 'outro', valorSugerido: null },
    ])
    const todas = await revisoesAbertas(d1)
    const [primeira] = await revisoesAbertas(d1, { limite: 1 })
    expect(primeira?.revisao.id).toBe(todas[0]?.revisao.id)
    const resto = await revisoesAbertas(d1, { depoisDe: primeira!.revisao.id })
    expect(resto).toHaveLength(todas.length - 1)
    expect(resto[0]!.revisao.id > primeira!.revisao.id).toBe(true)
  })
})

describe('custo de IA', () => {
  it('soma por dia de São Paulo e por imóvel', async () => {
    const d1 = bancoDeTeste()
    const imovelId = await novoImovel(d1)
    expect(limitesDoDiaEmSaoPaulo('2026-12-12')).toEqual({
      inicio: '2026-12-12T03:00:00.000Z',
      fim: '2026-12-13T03:00:00.000Z',
    })
    const chamada = {
      provedor: 'anthropic' as const,
      modelo: 'claude-haiku-5-5',
      operacao: 'extracao' as const,
    }
    await registrarCustoIa(d1, [
      { ...chamada, custoUsd: 1, em: '2026-12-12T02:59:59.000Z', imovelId },
      { ...chamada, custoUsd: 2, em: '2026-12-12T03:00:00.000Z', imovelId },
      { ...chamada, custoUsd: 0.5, em: '2026-12-13T02:59:59.999Z', lote: true },
    ])
    expect(await custoIaDoDia(d1, '2026-12-12')).toBeCloseTo(2.5)
    expect(await custoIaDoDia(d1, '2026-12-11')).toBeCloseTo(1)
    expect(await custoIaDoImovel(d1, imovelId)).toBeCloseTo(3)
  })
})

testarIsolamento('documentos e análises de upload', {
  async semear(d1, usuarioA) {
    const { documento: doc } = await gravarDocumento(d1, usuarioA, {
      tipo: 'edital',
      origem: 'upload',
      sha256: sha('e'),
    })
    const analiseId = await criarAnalise(d1, usuarioA, {
      imovelId: null,
      documentoIds: [doc.id],
      versaoPrompt: 'v1',
    })
    return { documentoId: doc.id, analiseId }
  },
  tentativas: {
    'ler a análise de upload de A': (d1, b, { analiseId }) => analisePorId(d1, b, analiseId),
    'gravar resultado na análise de A': (d1, b, { analiseId, documentoId }) =>
      gravarResultadoDaAnalise(d1, b, analiseConcluida(analiseId, null, [documentoId])),
    'marcar a análise de A como falha': (d1, b, { analiseId }) =>
      marcarAnaliseFalhou(d1, b, analiseId, 'erro'),
    'gravar o texto no documento de A': (d1, b, { documentoId }) =>
      gravarTextoDoDocumento(d1, b, documentoId, {
        paginas: 1,
        paginasEscaneadas: 0,
        textoR2Key: null,
        textoStatus: 'falhou',
      }),
    'ler o documento de A pelo catálogo': (d1, _b, { documentoId }) =>
      global(d1).primeiro(documento, eq(documento.id, documentoId)),
    'ver a análise de A pelo catálogo': (d1, _b, { analiseId }) =>
      analisePorId(d1, null, analiseId),
    'reaproveitar o documento de A subindo o mesmo PDF': async (d1, b, { documentoId }) => {
      const { documento: doB } = await gravarDocumento(d1, b, {
        tipo: 'edital',
        origem: 'upload',
        sha256: sha('e'),
      })
      return doB.id === documentoId
    },
    'pôr a análise de A num lote': async (d1, _b, { analiseId }) => {
      const lote = await loteMontando(d1, 'extracao')
      await adicionarAoLote(d1, lote.id, [analiseId])
      return (await doUsuario(d1, _b).primeiro(analise, eq(analise.id, analiseId))) ?? null
    },
  },
})
