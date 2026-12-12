// Camada de dados do painel interno (fatia 5, I3) e do glossário público (I1/I2). Dados sintéticos.
import type { D1Database } from '@cloudflare/workers-types'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { camposVazios, type Analise } from '../contratos/analise'
import { novoId } from '../contratos/ids'
import { CHAVES_EDITAVEIS_DE_PREMISSA, pedidoDeReprocessarSchema } from '../contratos/painel'
import { rastrear } from '../rastreio'
import { convidar } from '../notificacoes/convites'
import { inscreverNaListaDeEspera } from '../notificacoes/lista-espera'
import {
  criarAnalise,
  gravarResultadoDaAnalise,
  marcarAnaliseFalhou,
  registrarCustoIa,
} from './analises'
import { gravarDocumento, ligarDocumentoAoImovel } from './documentos'
import { doUsuario, entreUsuarios, global } from './dono'
import {
  apagarTermo,
  custosDeIa,
  gravarPremissa,
  gravarRegraModalidade,
  gravarTermo,
  imoveisParaReprocessar,
  listaDeEspera,
  listarConvites,
  listarGlossario,
  listarPremissas,
  listarRegrasModalidade,
  metricasDoPainel,
  perfisParaRecalcular,
  regraDaModalidade,
  resumoDosConvites,
  termoDoGlossario,
} from './painel'
import { carregarPremissas } from './premissas'
import { abrirRevisoes, corrigirCampo } from './revisoes'
import { analise, imovel, perfilFinanceiro, usuario } from './schema'
import { bancoDeTeste, criarUsuarioDeTeste } from './testes/isolamento'

let sequencia = 0
const shaUnico = () => (++sequencia).toString(16).padStart(64, 'd')

async function novoImovel(d1: D1Database, status = 'ativo') {
  const id = novoId('imv')
  await global(d1).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: id,
    modalidade: 'leilao_sfi',
    status,
    uf: 'SP',
    cidade: 'SAO PAULO',
    endereco: 'Rua Sintética, 100',
    tipo: 'apartamento',
    linkOficial: 'https://exemplo.invalid/imovel',
  })
  return id
}

async function imovelComDocumento(d1: D1Database, status = 'ativo') {
  const imovelId = await novoImovel(d1, status)
  const { documento } = await gravarDocumento(d1, null, {
    tipo: 'matricula',
    origem: 'coleta',
    sha256: shaUnico(),
  })
  await ligarDocumentoAoImovel(d1, { imovelId, documentoId: documento.id, papel: 'matricula' })
  return { imovelId, documentoId: documento.id }
}

function concluida(
  id: string,
  imovelId: string,
  versaoPrompt: string,
  campos = camposVazios('haiku'),
): Analise {
  return {
    id,
    imovelId,
    documentoIds: [],
    campos,
    riscos: [],
    resumo: 'Resumo sintético.',
    versaoPrompt,
    modelos: [],
    custoUsd: 0,
    status: 'concluida',
    criadaEm: new Date().toISOString(),
  }
}

/** Fila falsa: guarda o que foi enviado (nenhum serviço externo). */
function filaFalsa() {
  const enviadas: unknown[] = []
  return { enviadas, send: async (m: unknown) => void enviadas.push(m) }
}

describe('premissas', () => {
  it('lista todas na ordem do contrato e grava com autor; valor inválido ou chave estranha recusa', async () => {
    const d1 = bancoDeTeste()
    const lista = await listarPremissas(d1)
    expect(lista.map((p) => p.chave)).toEqual([...CHAVES_EDITAVEIS_DE_PREMISSA])

    const agora = new Date('2026-12-12T12:00:00.000Z')
    const gravada = await gravarPremissa(
      d1,
      'comissao_leiloeiro',
      { valor: '0,06', fonte: 'Edital X' },
      'usr_fundador',
      agora,
    )
    expect(gravada).toMatchObject({
      ok: true,
      premissa: {
        valor: '0.06',
        fonte: 'Edital X',
        atualizadoPor: 'usr_fundador',
        atualizadoEm: agora.toISOString(),
      },
    })
    expect((await carregarPremissas(d1)).numeros.comissao_leiloeiro).toBe(0.06)

    expect(await gravarPremissa(d1, 'reforma_padrao', { valor: 'pesada' }, 'x')).toMatchObject({
      ok: true,
    })
    expect(await gravarPremissa(d1, 'reforma_padrao', { valor: 'nenhuma' }, 'x')).toEqual({
      ok: false,
      motivo: 'valor_invalido',
    })
    expect(await gravarPremissa(d1, 'juros_financiamento_anual', { valor: 'abc' }, 'x')).toEqual({
      ok: false,
      motivo: 'valor_invalido',
    })
    expect(await gravarPremissa(d1, 'inventada', { valor: 1 }, 'x')).toEqual({
      ok: false,
      motivo: 'chave_desconhecida',
    })
  })

  it('perfis para recalcular: todos os usuários, paginado por id', async () => {
    const d1 = bancoDeTeste()
    const ids: string[] = []
    for (const apelido of ['p1', 'p2', 'p3']) {
      const usuarioId = await criarUsuarioDeTeste(d1, apelido)
      const id = novoId('prf')
      await doUsuario(d1, usuarioId).inserir(perfilFinanceiro, {
        id,
        nome: 'P',
        dadosCifrados: 'x',
        objetivo: 'morar',
        cidades: [],
        tipos: [],
        margemAlvo: 0.2,
      })
      ids.push(id)
    }
    const primeira = await perfisParaRecalcular(d1, { limite: 2 })
    const segunda = await perfisParaRecalcular(d1, { limite: 2, depoisDe: primeira.at(-1) })
    expect([...primeira, ...segunda]).toEqual(expect.arrayContaining(ids))
    expect(primeira).toHaveLength(2)
  })
})

describe('regras de modalidade e glossário', () => {
  // As sementes da G (migration 0011) já povoam as duas tabelas; estes testes partem delas vazias.
  beforeEach(async () => {
    await bancoDeTeste().batch([
      bancoDeTeste().prepare('delete from glossario'),
      bancoDeTeste().prepare('delete from regra_modalidade'),
    ])
  })

  it('regra: cria, troca e marca o revisor', async () => {
    const d1 = bancoDeTeste()
    const agora = new Date('2026-12-12T12:00:00.000Z')
    await gravarRegraModalidade(
      d1,
      'licitacao_aberta',
      { textoMd: 'Regra 1', citacaoFonte: 'https://exemplo.invalid/regras' },
      'usr_bruno',
      agora,
    )
    const trocada = await gravarRegraModalidade(
      d1,
      'licitacao_aberta',
      { textoMd: 'Regra 2', citacaoFonte: 'https://exemplo.invalid/regras' },
      'usr_bruno',
      agora,
    )
    expect(trocada).toEqual({
      modalidade: 'licitacao_aberta',
      textoMd: 'Regra 2',
      citacaoFonte: 'https://exemplo.invalid/regras',
      revisadoPor: 'usr_bruno',
      revisadoEm: agora.toISOString(),
    })
    expect(await regraDaModalidade(d1, 'licitacao_aberta')).toEqual(trocada)
    expect(await regraDaModalidade(d1, 'venda_online')).toBeNull()
    expect((await listarRegrasModalidade(d1)).map((r) => r.modalidade)).toContain(
      'licitacao_aberta',
    )
  })

  it('glossário: rascunho não aparece no público; ordem alfabética; apagar', async () => {
    const d1 = bancoDeTeste()
    const termo = (chave: string, nome: string, publicado: boolean) => ({
      chave,
      termo: nome,
      curto: `O que é ${nome}.`,
      longoMd: `**${nome}** em detalhe.`,
      publicado,
    })
    await gravarTermo(d1, termo('zona', 'Zona', true))
    await gravarTermo(d1, termo('arrematacao', 'arrematação', true))
    await gravarTermo(d1, termo('rascunho', 'Rascunho', false))
    // Inicial acentuada fica na letra dela (o `collate nocase` do SQLite a mandaria para o fim).
    await gravarTermo(d1, termo('onus', 'Ônus', true))
    await gravarTermo(d1, termo('agio', 'Ágio', true))
    expect((await listarGlossario(d1, { soPublicados: true })).map((t) => t.chave)).toEqual([
      'agio',
      'arrematacao',
      'onus',
      'zona',
    ])
    expect(await listarGlossario(d1)).toHaveLength(5)
    expect(await termoDoGlossario(d1, 'rascunho', { soPublicado: true })).toBeNull()
    expect((await termoDoGlossario(d1, 'rascunho'))?.termo).toBe('Rascunho')
    await gravarTermo(d1, termo('rascunho', 'Rascunho', true))
    expect(await termoDoGlossario(d1, 'rascunho', { soPublicado: true })).not.toBeNull()
    expect(await apagarTermo(d1, 'rascunho')).toBe(true)
    expect(await apagarTermo(d1, 'rascunho')).toBe(false)
  })
})

describe('convites e lista de espera', () => {
  it('situação de cada inscrição, filtros, paginação e resumo', async () => {
    const d1 = bancoDeTeste()
    const fila = filaFalsa()
    const ambiente = { DB: d1, FILA_NOTIFICAR: fila } as never
    const base = Date.UTC(2026, 11, 1)
    for (const [i, email] of ['aguarda@teste.invalid', 'convidada@teste.invalid'].entries()) {
      await inscreverNaListaDeEspera(
        ambiente,
        { email, aceiteVersao: '2026-12-12' },
        new Date(base + i * 1000),
      )
    }
    await convidar('convidada@teste.invalid', ambiente, 'usr_fundador')
    // Quem se cadastrou: o e-mail da linha do usuário bate com a inscrição.
    const cadastradoId = await criarUsuarioDeTeste(d1, 'cadastrado')
    const [cadastrado] = await entreUsuarios(d1, 'teste').selecionar(
      usuario,
      eq(usuario.id, cadastradoId),
    )
    await inscreverNaListaDeEspera(
      ambiente,
      { email: cadastrado.email, aceiteVersao: '2026-12-12' },
      new Date(base + 5000),
    )

    const todos = await listaDeEspera(d1)
    expect(todos.map((i) => i.situacao)).toEqual(['aguardando', 'convidado', 'cadastrado'])
    expect((await listaDeEspera(d1, { situacao: 'aguardando' })).map((i) => i.email)).toEqual([
      'aguarda@teste.invalid',
    ])
    const pagina2 = await listaDeEspera(d1, { depoisDe: todos[0].id, limite: 1 })
    expect(pagina2.map((i) => i.email)).toEqual(['convidada@teste.invalid'])

    const convites = await listarConvites(d1)
    expect(convites).toHaveLength(1)
    expect(convites[0]).toMatchObject({
      email: 'convidada@teste.invalid',
      criadoPor: 'usr_fundador',
      usadoEm: null,
    })
    expect(await resumoDosConvites(d1)).toEqual({
      inscritos: 3,
      aguardando: 1,
      convites: 1,
      convitesUsados: 0,
    })
  })
})

describe('custos de IA', () => {
  it('agrega por dia de São Paulo, operação e modelo, só no período', async () => {
    const d1 = bancoDeTeste()
    const chamada = (em: string, custoUsd: number, operacao: 'extracao' | 'jev', lote = false) => ({
      em,
      provedor: operacao === 'jev' ? ('openrouter' as const) : ('anthropic' as const),
      modelo: operacao === 'jev' ? 'jev' : 'claude-haiku-5-5',
      operacao,
      lote,
      tokensEntrada: 1,
      tokensSaida: 1,
      custoUsd,
    })
    await registrarCustoIa(d1, [
      // 02:00 UTC do dia 12 ainda é dia 11 em São Paulo.
      chamada('2026-12-12T02:00:00.000Z', 1, 'extracao', true),
      chamada('2026-12-12T15:00:00.000Z', 2, 'extracao'),
      chamada('2026-12-12T16:00:00.000Z', 0.5, 'jev'),
      chamada('2026-12-20T16:00:00.000Z', 100, 'extracao'),
    ])
    const custos = await custosDeIa(d1, { de: '2026-12-11', ate: '2026-12-12' })
    expect(custos.totalUsd).toBeCloseTo(3.5)
    expect(custos.chamadas).toBe(3)
    expect(custos.emLoteUsd).toBeCloseTo(1)
    expect(custos.porDia).toEqual([
      { dia: '2026-12-11', usd: 1, chamadas: 1 },
      { dia: '2026-12-12', usd: 2.5, chamadas: 2 },
    ])
    expect(custos.porOperacao.map((o) => o.operacao)).toEqual(['extracao', 'jev'])
    expect(custos.porModelo[0]).toMatchObject({
      provedor: 'anthropic',
      modelo: 'claude-haiku-5-5',
      usd: 3,
    })
  })
})

describe('métricas (PRD 7.3)', () => {
  it('ativação, momento aha, north star, qualidade da IA e correções', async () => {
    const d1 = bancoDeTeste()
    // Um dia sem outros cadastros (os usuários dos outros testes nascem "agora").
    const dia = '2026-11-20'
    const em = (hora: number) => new Date(Date.UTC(2026, 10, 20, hora + 3)).toISOString()
    const ativo = await criarUsuarioDeTeste(d1, 'ativo')
    const parado = await criarUsuarioDeTeste(d1, 'parado')
    const rotina = entreUsuarios(d1, 'teste: datas de cadastro')
    for (const u of [ativo, parado]) {
      await rotina.atualizar(usuario, { criadoEm: em(8) }, eq(usuario.id, u))
    }
    await doUsuario(d1, ativo).inserir(perfilFinanceiro, {
      id: novoId('prf'),
      nome: 'P',
      dadosCifrados: 'x',
      objetivo: 'morar',
      cidades: [],
      tipos: [],
      margemAlvo: 0.2,
      criadoEm: em(9),
    })
    const imovelId = await novoImovel(d1)
    for (const [hora, resultado] of [
      [10, 'cabe'],
      [11, 'nao_cabe'],
      [12, 'apertado'],
    ] as const) {
      await rastrear(d1, 'ficha_aberta', { imovelId, resultado }, ativo)
      // Datas dos eventos controladas pelo teste.
      await d1
        .prepare(
          `update rastreio_evento set em = ? where id = (select max(id) from rastreio_evento)`,
        )
        .bind(em(hora))
        .run()
    }

    // Uma análise concluída com 1 campo não verificado e uma correção.
    const analiseId = await criarAnalise(d1, null, {
      imovelId,
      documentoIds: [],
      versaoPrompt: 'v1',
    })
    const campos = camposVazios('haiku')
    campos.ocupacao = { valor: 'ocupado', status: 'nao_verificado', citacoes: [], origem: 'haiku' }
    await gravarResultadoDaAnalise(d1, null, concluida(analiseId, imovelId, 'v1', campos))
    await global(d1).atualizar(analise, { concluidaEm: em(13) }, eq(analise.id, analiseId))
    await abrirRevisoes(d1, analiseId, [
      { campo: 'ocupacao', motivo: 'sem_citacao', valorSugerido: 'ocupado' },
    ])
    const { results } = await d1.prepare('select id from campo_revisao').all<{ id: string }>()
    await corrigirCampo(d1, {
      revisaoId: results[0].id,
      valor: 'desocupado',
      revisadoPor: 'usr_bruno',
      agora: new Date(em(14)),
    })

    const metricas = await metricasDoPainel(d1, { de: dia, ate: dia })
    expect(metricas.ativacao).toMatchObject({ numerador: 1, denominador: 2, valor: 0.5, meta: 0.5 })
    expect(metricas.momentoAha).toMatchObject({ numerador: 1, denominador: 1, valor: 1 })
    expect(metricas.northStar.numerador).toBe(3)
    const totalDeCampos = Object.keys(campos).length
    expect(metricas.qualidadeIa).toMatchObject({
      numerador: 1,
      denominador: totalDeCampos,
      sentido: 'maximo',
    })
    expect(metricas.correcoes).toMatchObject({ numerador: 1, denominador: totalDeCampos })
    expect(metricas.conversaoPago.valor).toBeNull()
    expect(metricas.custoIaPorUsuarioUsd.meta).toBeNull()
  })
})

describe('reprocessar análises', () => {
  it('falhas recentes, versão antiga e lista dada; só com documento; paginado', async () => {
    const d1 = bancoDeTeste()
    const agora = new Date('2026-12-12T12:00:00.000Z')
    const falhou = await imovelComDocumento(d1)
    const idFalha = await criarAnalise(d1, null, {
      imovelId: falhou.imovelId,
      documentoIds: [falhou.documentoId],
      versaoPrompt: 'v2',
    })
    await marcarAnaliseFalhou(d1, null, idFalha, 'analise: teste')

    const antiga = await imovelComDocumento(d1)
    const idAntiga = await criarAnalise(d1, null, {
      imovelId: antiga.imovelId,
      documentoIds: [antiga.documentoId],
      versaoPrompt: 'v1',
    })
    await gravarResultadoDaAnalise(d1, null, concluida(idAntiga, antiga.imovelId, 'v1'))
    const semDocumento = await novoImovel(d1)
    const encerrado = await imovelComDocumento(d1, 'encerrado')

    const falhas = await imoveisParaReprocessar(
      d1,
      pedidoDeReprocessarSchema.parse({ alvo: 'falhas' }),
      { versaoAtual: 'v2', agora },
    )
    expect(falhas.itens).toEqual([
      { imovelId: falhou.imovelId, documentoIds: [falhou.documentoId] },
    ])

    const versao = await imoveisParaReprocessar(
      d1,
      { alvo: 'versao_antiga' },
      { versaoAtual: 'v2' },
    )
    expect(versao.itens.map((i) => i.imovelId)).toEqual([antiga.imovelId])

    const lista = await imoveisParaReprocessar(
      d1,
      { alvo: 'imoveis', imovelIds: [semDocumento, encerrado.imovelId, antiga.imovelId] },
      { versaoAtual: 'v2', limite: 1 },
    )
    expect(lista.itens).toHaveLength(1)
    expect(lista.proximo).toBe(lista.itens[0].imovelId)
    const resto = await imoveisParaReprocessar(
      d1,
      { alvo: 'imoveis', imovelIds: [semDocumento, encerrado.imovelId, antiga.imovelId] },
      { versaoAtual: 'v2', depoisDe: lista.proximo! },
    )
    expect([...lista.itens, ...resto.itens].map((i) => i.imovelId).sort()).toEqual(
      [encerrado.imovelId, antiga.imovelId].sort(),
    )
    expect(resto.proximo).toBeNull()
    expect(
      pedidoDeReprocessarSchema.safeParse({ alvo: 'imoveis', imovelIds: Array(91).fill('x') })
        .success,
    ).toBe(false)
  })
})
