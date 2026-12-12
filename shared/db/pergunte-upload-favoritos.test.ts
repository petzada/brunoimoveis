// Camada de dados da fatia 4: conversas do chat (F14), uploads (F8), favoritos e comparação (F10),
// com isolamento entre usuários. Dados sintéticos.
import type { D1Database } from '@cloudflare/workers-types'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { camposVazios, type Analise } from '../contratos/analise'
import type { AlvoDoChat } from '../contratos/chat'
import { novoId } from '../contratos/ids'
import type { ResultadoFinanceiro } from '../contratos/regras'
import {
  analisePorId,
  criarAnalise,
  gravarResultadoDaAnalise,
  marcarAnaliseFalhou,
} from './analises'
import { alvoDoChatExiste, documentosDoChat, gravarTrocaDoChat, mensagensDoChat } from './chat'
import { dadosDaComparacao, perfilDaComparacao } from './comparacao'
import { gravarDocumento, gravarTextoDoDocumento, ligarDocumentoAoImovel } from './documentos'
import { doUsuario, entreUsuarios, global } from './dono'
import {
  adicionarFavorito,
  contarFavoritos,
  favoritosDoUsuario,
  quaisSaoFavoritos,
  removerFavorito,
} from './favoritos'
import { analise, chatMensagem, documento, favorito, imovel, perfilFinanceiro } from './schema'
import { bancoDeTeste, criarUsuarioDeTeste, testarIsolamento } from './testes/isolamento'
import {
  analiseDeUploadDoDocumento,
  registrarUpload,
  situacaoDoUpload,
  uploadsDoUsuario,
} from './uploads'

const sha = (letra: string) => letra.repeat(64)
let sequencia = 0
const shaUnico = () => (++sequencia).toString(16).padStart(64, 'a')

async function novoImovel(d1: D1Database, dados: { analiseId?: string; status?: string } = {}) {
  const id = novoId('imv')
  await global(d1).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: id,
    modalidade: 'leilao_sfi',
    status: dados.status ?? 'ativo',
    uf: 'SP',
    cidade: 'SAO PAULO',
    endereco: 'Rua Sintética, 100',
    tipo: 'apartamento',
    precoCentavos: 15_000_000,
    linkOficial: 'https://exemplo.invalid/imovel',
  })
  return id
}

async function novoPerfil(d1: D1Database, usuarioId: string, criadoEm?: string) {
  const id = novoId('prf')
  await doUsuario(d1, usuarioId).inserir(perfilFinanceiro, {
    id,
    nome: 'Perfil sintético',
    dadosCifrados: 'cifrado-sintetico',
    objetivo: 'revender',
    cidades: [{ uf: 'SP', cidade: 'São Paulo' }],
    tipos: ['apartamento'],
    margemAlvo: 0.2,
    ...(criadoEm ? { criadoEm } : {}),
  })
  return id
}

const financeiro = (custo: number): ResultadoFinanceiro => ({
  itens: [],
  custoAquisicaoCentavos: custo,
  custoTotalCentavos: custo,
  dinheiroNecessarioCentavos: custo,
  avisos: [],
})

function analiseConcluida(id: string, imovelId: string | null, documentoIds: string[]): Analise {
  const campos = camposVazios('sonnet')
  campos.numero_edital = {
    valor: '0001/2026',
    status: 'verificado',
    citacoes: [{ documentoId: documentoIds[0]!, pagina: 1, trecho: 'EDITAL Nº 0001/2026' }],
    origem: 'sonnet',
  }
  return {
    id,
    imovelId,
    documentoIds,
    campos,
    riscos: [],
    resumo: 'Resumo sintético.',
    versaoPrompt: 'f8.v1',
    modelos: ['claude-sonnet-5-5'],
    custoUsd: 0.2,
    status: 'concluida',
    criadaEm: new Date().toISOString(),
  }
}

/** Um upload do usuário, com o texto já extraído. */
async function uploadPronto(d1: D1Database, usuarioId: string) {
  const registrado = await registrarUpload(d1, usuarioId, {
    sha256: shaUnico(),
    versaoPrompt: 'f8.v1',
  })
  await gravarTextoDoDocumento(d1, usuarioId, registrado.documentoId, {
    paginas: 3,
    paginasEscaneadas: 0,
    textoR2Key: 'textos/x.json',
    textoStatus: 'pronto',
  })
  return registrado
}

const resposta = {
  texto: 'O edital diz que o imóvel está ocupado.',
  citacoes: [
    { documentoId: 'doc_x', pagina: 2, trecho: 'encontra-se ocupado', inicio: 0, fim: 39 },
  ],
  tokensEntrada: 1200,
  tokensSaida: 40,
}

// Chat -------------------------------------------------------------------------------------------

describe('chat', () => {
  it('grava a troca junta e devolve a conversa em ordem, com paginação', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const alvo: AlvoDoChat = { tipo: 'imovel', imovelId: await novoImovel(d1) }
    const inicio = Date.parse('2026-12-12T12:00:00Z')
    for (let i = 0; i < 3; i++) {
      const troca = await gravarTrocaDoChat(
        d1,
        usuario,
        alvo,
        { pergunta: `Pergunta ${i}?`, resposta },
        new Date(inicio + i * 1000),
      )
      expect(troca?.pergunta).toMatchObject({
        papel: 'usuario',
        texto: `Pergunta ${i}?`,
        citacoes: [],
      })
      expect(troca?.resposta.citacoes).toEqual(resposta.citacoes)
    }
    const conversa = await mensagensDoChat(d1, usuario, alvo)
    expect(conversa.map((m) => `${m.papel}:${m.texto.slice(0, 11)}`)).toEqual([
      'usuario:Pergunta 0?',
      'assistente:O edital di',
      'usuario:Pergunta 1?',
      'assistente:O edital di',
      'usuario:Pergunta 2?',
      'assistente:O edital di',
    ])
    const ultimas = await mensagensDoChat(d1, usuario, alvo, { limite: 2 })
    expect(ultimas.map((m) => m.texto)).toEqual(['Pergunta 2?', resposta.texto])
    const anteriores = await mensagensDoChat(d1, usuario, alvo, {
      limite: 2,
      antesDe: ultimas[0]!.id,
    })
    expect(anteriores.map((m) => m.texto)).toEqual(['Pergunta 1?', resposta.texto])
    const linhas = await doUsuario(d1, usuario).selecionar(chatMensagem)
    expect(linhas.find((l) => l.papel === 'assistente')).toMatchObject({
      tokensEntrada: 1200,
      tokensSaida: 40,
      analiseId: null,
    })
  })

  it('conversas de imóveis e de análises diferentes não se misturam', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const imovelA: AlvoDoChat = { tipo: 'imovel', imovelId: await novoImovel(d1) }
    const imovelB: AlvoDoChat = { tipo: 'imovel', imovelId: await novoImovel(d1) }
    const upload: AlvoDoChat = {
      tipo: 'analise',
      analiseId: (await uploadPronto(d1, usuario)).analiseId,
    }
    await gravarTrocaDoChat(d1, usuario, imovelA, { pergunta: 'A?', resposta })
    await gravarTrocaDoChat(d1, usuario, upload, { pergunta: 'Upload?', resposta })
    expect((await mensagensDoChat(d1, usuario, imovelA))[0]?.texto).toBe('A?')
    expect(await mensagensDoChat(d1, usuario, imovelB)).toEqual([])
    expect((await mensagensDoChat(d1, usuario, upload))[0]?.texto).toBe('Upload?')
  })

  it('recusa citação fora do texto e alvo que não existe', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const alvo: AlvoDoChat = { tipo: 'imovel', imovelId: await novoImovel(d1) }
    const fora = { ...resposta, citacoes: [{ ...resposta.citacoes[0]!, fim: 400 }] }
    await expect(
      gravarTrocaDoChat(d1, usuario, alvo, { pergunta: 'x', resposta: fora }),
    ).rejects.toThrow()
    const inexistente: AlvoDoChat = { tipo: 'imovel', imovelId: novoId('imv') }
    expect(
      await gravarTrocaDoChat(d1, usuario, inexistente, { pergunta: 'x', resposta }),
    ).toBeNull()
    expect(await alvoDoChatExiste(d1, usuario, inexistente)).toBe(false)
    // Análise do catálogo não é alvo do chat de upload.
    const doCatalogo = await criarAnalise(d1, null, {
      imovelId: alvo.imovelId,
      documentoIds: [],
      versaoPrompt: 'v',
    })
    expect(await alvoDoChatExiste(d1, usuario, { tipo: 'analise', analiseId: doCatalogo })).toBe(
      false,
    )
    expect(await mensagensDoChat(d1, usuario, alvo)).toEqual([])
  })

  it('documentos do chat: os do imóvel no catálogo e os da análise de upload', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const imovelId = await novoImovel(d1)
    const { documento: edital } = await gravarDocumento(d1, null, {
      tipo: 'edital',
      origem: 'coleta',
      sha256: shaUnico(),
    })
    await ligarDocumentoAoImovel(d1, { imovelId, documentoId: edital.id, papel: 'edital' })
    expect(
      (await documentosDoChat(d1, usuario, { tipo: 'imovel', imovelId }))?.map((d) => d.id),
    ).toEqual([edital.id])
    const upload = await uploadPronto(d1, usuario)
    const doUpload = await documentosDoChat(d1, usuario, {
      tipo: 'analise',
      analiseId: upload.analiseId,
    })
    expect(doUpload?.map((d) => [d.id, d.textoStatus])).toEqual([[upload.documentoId, 'pronto']])
    expect(
      await documentosDoChat(d1, usuario, { tipo: 'imovel', imovelId: novoId('imv') }),
    ).toBeNull()
  })

  it('a conversa do upload some com a análise', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const { analiseId } = await uploadPronto(d1, usuario)
    const alvo: AlvoDoChat = { tipo: 'analise', analiseId }
    await gravarTrocaDoChat(d1, usuario, alvo, { pergunta: 'x?', resposta })
    await entreUsuarios(d1, 'teste: manutenção apaga o upload vencido').apagar(
      analise,
      eq(analise.id, analiseId),
    )
    expect(await doUsuario(d1, usuario).contar(chatMensagem)).toBe(0)
  })
})

testarIsolamento<{ alvoImovel: AlvoDoChat; alvoAnalise: AlvoDoChat }>('chat', {
  async semear(d1, usuarioA) {
    const alvoImovel: AlvoDoChat = { tipo: 'imovel', imovelId: await novoImovel(d1) }
    const alvoAnalise: AlvoDoChat = {
      tipo: 'analise',
      analiseId: (await uploadPronto(d1, usuarioA)).analiseId,
    }
    await gravarTrocaDoChat(d1, usuarioA, alvoImovel, { pergunta: 'De A?', resposta })
    await gravarTrocaDoChat(d1, usuarioA, alvoAnalise, { pergunta: 'Upload de A?', resposta })
    return { alvoImovel, alvoAnalise }
  },
  tentativas: {
    'ler a conversa de A sobre o imóvel': (d1, b, { alvoImovel }) =>
      mensagensDoChat(d1, b, alvoImovel),
    'ler a conversa de A sobre o upload': (d1, b, { alvoAnalise }) =>
      mensagensDoChat(d1, b, alvoAnalise),
    'conversar sobre o upload de A': (d1, b, { alvoAnalise }) =>
      gravarTrocaDoChat(d1, b, alvoAnalise, { pergunta: 'x', resposta }),
    'ler os documentos do upload de A': (d1, b, { alvoAnalise }) =>
      documentosDoChat(d1, b, alvoAnalise),
    'ver que o upload de A existe': (d1, b, { alvoAnalise }) =>
      alvoDoChatExiste(d1, b, alvoAnalise),
  },
})

// Uploads ----------------------------------------------------------------------------------------

describe('uploads', () => {
  it('registra documento + análise e acompanha as etapas', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const agora = new Date('2026-12-12T12:00:00Z')
    const registrado = await registrarUpload(
      d1,
      usuario,
      {
        sha256: sha('b'),
        urlOrigem: 'https://www.exemplo.com.br/edital.pdf',
        versaoPrompt: 'f8.v1',
      },
      agora,
    )
    expect(registrado.documentoNovo).toBe(true)
    const doc = await doUsuario(d1, usuario).primeiro(
      documento,
      eq(documento.id, registrado.documentoId),
    )
    expect(doc).toMatchObject({
      origem: 'upload',
      tipo: 'edital',
      apagarEm: '2027-03-12T12:00:00.000Z',
      r2Key: `pdfs/${sha('b')}.pdf`,
    })
    const linha = await analisePorId(d1, usuario, registrado.analiseId)
    expect(linha).toMatchObject({ imovelId: null, status: 'pendente', documentoIds: [doc!.id] })

    expect(await situacaoDoUpload(d1, usuario, registrado.analiseId)).toMatchObject({
      etapa: 'lendo_documento',
      motivoDaFalha: null,
      escaneado: false,
      analise: null,
      apagarEm: '2027-03-12T12:00:00.000Z',
      documentos: [
        {
          id: doc!.id,
          textoStatus: 'pendente',
          urlOrigem: 'https://www.exemplo.com.br/edital.pdf',
        },
      ],
    })
    await gravarTextoDoDocumento(d1, usuario, doc!.id, {
      paginas: 12,
      paginasEscaneadas: 4,
      textoR2Key: 'textos/b.json',
      textoStatus: 'pronto',
    })
    expect(await situacaoDoUpload(d1, usuario, registrado.analiseId)).toMatchObject({
      etapa: 'analisando',
      escaneado: true,
    })
    await gravarResultadoDaAnalise(
      d1,
      usuario,
      analiseConcluida(registrado.analiseId, null, [doc!.id]),
      agora,
    )
    const concluida = await situacaoDoUpload(d1, usuario, registrado.analiseId)
    expect(concluida?.etapa).toBe('concluida')
    expect(concluida?.analise?.campos.numero_edital.valor).toBe('0001/2026')
    expect(concluida?.concluidaEm).toBe(agora.toISOString())
    expect(await uploadsDoUsuario(d1, usuario)).toEqual([
      expect.objectContaining({
        analiseId: registrado.analiseId,
        status: 'concluida',
        numeroEdital: '0001/2026',
        urlOrigem: 'https://www.exemplo.com.br/edital.pdf',
      }),
    ])
  })

  it('PDF repetido reaproveita o documento, renova a retenção e acha a análise anterior', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const primeiro = await registrarUpload(
      d1,
      usuario,
      { sha256: sha('c'), versaoPrompt: 'f8.v1' },
      new Date('2026-12-01T00:00:00Z'),
    )
    expect((await analiseDeUploadDoDocumento(d1, usuario, primeiro.documentoId))?.id).toBe(
      primeiro.analiseId,
    )
    await marcarAnaliseFalhou(d1, usuario, primeiro.analiseId, 'falha sintética')
    expect(await analiseDeUploadDoDocumento(d1, usuario, primeiro.documentoId)).toBeNull()
    expect(await situacaoDoUpload(d1, usuario, primeiro.analiseId)).toMatchObject({
      etapa: 'falhou',
      motivoDaFalha: 'analise',
    })

    const segundo = await registrarUpload(
      d1,
      usuario,
      { sha256: sha('c'), versaoPrompt: 'f8.v1' },
      new Date('2026-12-10T00:00:00Z'),
    )
    expect(segundo).toMatchObject({ documentoId: primeiro.documentoId, documentoNovo: false })
    expect(segundo.analiseId).not.toBe(primeiro.analiseId)
    const doc = await doUsuario(d1, usuario).primeiro(
      documento,
      eq(documento.id, segundo.documentoId),
    )
    expect(doc?.apagarEm).toBe('2027-03-10T00:00:00.000Z')
    expect((await analiseDeUploadDoDocumento(d1, usuario, segundo.documentoId))?.id).toBe(
      segundo.analiseId,
    )
    expect((await uploadsDoUsuario(d1, usuario)).map((u) => u.analiseId)).toEqual([
      segundo.analiseId,
      primeiro.analiseId,
    ])
  })

  it('o mesmo PDF de dois usuários são dois uploads', async () => {
    const d1 = bancoDeTeste()
    const a = await criarUsuarioDeTeste(d1, 'a')
    const b = await criarUsuarioDeTeste(d1, 'b')
    const deA = await registrarUpload(d1, a, { sha256: sha('d'), versaoPrompt: 'v' })
    const deB = await registrarUpload(d1, b, { sha256: sha('d'), versaoPrompt: 'v' })
    expect(deB.documentoNovo).toBe(true)
    expect(deB.documentoId).not.toBe(deA.documentoId)
  })
})

testarIsolamento<{ analiseId: string; documentoId: string }>('uploads', {
  async semear(d1, usuarioA) {
    return uploadPronto(d1, usuarioA)
  },
  tentativas: {
    'ver a situação do upload de A': (d1, b, { analiseId }) => situacaoDoUpload(d1, b, analiseId),
    'listar os uploads de A': (d1, b) => uploadsDoUsuario(d1, b),
    'achar a análise do documento de A': (d1, b, { documentoId }) =>
      analiseDeUploadDoDocumento(d1, b, documentoId),
  },
})

// Favoritos --------------------------------------------------------------------------------------

describe('favoritos', () => {
  it('adiciona, repete sem duplicar, lista do mais novo e remove', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const [x, y] = [await novoImovel(d1), await novoImovel(d1)]
    expect(
      await adicionarFavorito(d1, usuario, x, { limite: null }, new Date('2026-12-01T00:00:00Z')),
    ).toEqual({ resultado: 'adicionado', total: 1 })
    expect(await adicionarFavorito(d1, usuario, x, { limite: null })).toEqual({
      resultado: 'ja_era',
      total: 1,
    })
    await adicionarFavorito(d1, usuario, y, { limite: null }, new Date('2026-12-02T00:00:00Z'))
    const lista = await favoritosDoUsuario(d1, usuario)
    expect(lista.map((f) => f.imovelId)).toEqual([y, x])
    expect(lista[0]).toMatchObject({
      endereco: 'Rua Sintética, 100',
      linkOficial: 'https://exemplo.invalid/imovel',
      imovel: { id: y, precoCentavos: 15_000_000, status: 'ativo' },
    })
    expect(await removerFavorito(d1, usuario, x)).toBe(true)
    expect(await removerFavorito(d1, usuario, x)).toBe(false)
    expect(await contarFavoritos(d1, usuario)).toBe(1)
  })

  it('respeita o teto do plano e não aceita imóvel inexistente', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const ids = await Promise.all(Array.from({ length: 6 }, () => novoImovel(d1)))
    for (const id of ids.slice(0, 5)) {
      expect((await adicionarFavorito(d1, usuario, id, { limite: 5 })).resultado).toBe('adicionado')
    }
    expect(await adicionarFavorito(d1, usuario, ids[5]!, { limite: 5 })).toEqual({
      resultado: 'limite',
      total: 5,
    })
    expect((await adicionarFavorito(d1, usuario, ids[0]!, { limite: 5 })).resultado).toBe('ja_era')
    expect((await adicionarFavorito(d1, usuario, novoId('imv'), { limite: null })).resultado).toBe(
      'imovel_inexistente',
    )
  })

  it('dois favoritos ao mesmo tempo não furam o teto', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const ids = await Promise.all(Array.from({ length: 6 }, () => novoImovel(d1)))
    for (const id of ids.slice(0, 4)) await adicionarFavorito(d1, usuario, id, { limite: 5 })
    const resultados = await Promise.all(
      ids.slice(4).map((id) => adicionarFavorito(d1, usuario, id, { limite: 5 })),
    )
    expect(resultados.map((r) => r.resultado).sort()).toEqual(['adicionado', 'limite'])
    expect(await contarFavoritos(d1, usuario)).toBe(5)
  })

  it('quais são favoritos: em blocos (limite de 100 variáveis do D1)', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const ids = Array.from({ length: 130 }, (_, i) => novoId('imv', Date.UTC(2026, 0, 1, 0, 0, i)))
    await global(d1).lote(
      ids.map((id) =>
        global(d1).inserir(imovel, {
          id,
          fonteId: 'caixa',
          chaveFonte: id,
          modalidade: 'leilao_sfi',
          uf: 'SP',
          cidade: 'SAO PAULO',
          tipo: 'casa',
          linkOficial: 'https://exemplo.invalid/imovel',
        }),
      ) as never,
    )
    const escolhidos = [ids[0]!, ids[95]!, ids[129]!]
    await doUsuario(d1, usuario).inserir(
      favorito,
      escolhidos.map((imovelId) => ({ imovelId })),
    )
    expect([...(await quaisSaoFavoritos(d1, usuario, ids))].sort()).toEqual([...escolhidos].sort())
    expect(await favoritosDoUsuario(d1, usuario, { limite: 500 })).toHaveLength(3)
  })
})

testarIsolamento<{ imovelId: string }>('favoritos', {
  async semear(d1, usuarioA) {
    const imovelId = await novoImovel(d1)
    await adicionarFavorito(d1, usuarioA, imovelId, { limite: null })
    return { imovelId }
  },
  tentativas: {
    'listar os favoritos de A': (d1, b) => favoritosDoUsuario(d1, b),
    'ver que o imóvel é favorito de A': (d1, b, { imovelId }) =>
      quaisSaoFavoritos(d1, b, [imovelId]).then((s) => [...s]),
    'tirar o favorito de A': (d1, b, { imovelId }) => removerFavorito(d1, b, imovelId),
    'contar os favoritos de A': (d1, b) => contarFavoritos(d1, b),
  },
})

// Comparação -------------------------------------------------------------------------------------

describe('comparação', () => {
  it('junta catálogo, análise, compatibilidade do perfil e favorito, na ordem pedida', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const perfilAntigo = await novoPerfil(d1, usuario, '2026-01-01T00:00:00.000Z')
    const perfilNovo = await novoPerfil(d1, usuario, '2026-06-01T00:00:00.000Z')
    const comAnalise = await novoImovel(d1)
    const encerrado = await novoImovel(d1, { status: 'encerrado' })
    const analiseId = await criarAnalise(d1, null, {
      imovelId: comAnalise,
      documentoIds: ['doc_1'],
      versaoPrompt: 'v',
    })
    await gravarResultadoDaAnalise(d1, null, analiseConcluida(analiseId, comAnalise, ['doc_1']))
    await entreUsuarios(d1, 'teste: job de compatibilidade').gravarCompatibilidades([
      {
        perfilId: perfilAntigo,
        imovelId: comAnalise,
        resultado: 'cabe',
        nota: 80,
        motivos: [],
        financeiro: financeiro(10_000_000),
      },
      {
        perfilId: perfilNovo,
        imovelId: comAnalise,
        resultado: 'nao_cabe',
        nota: 10,
        motivos: [],
        financeiro: financeiro(90_000_000),
      },
    ])
    await adicionarFavorito(d1, usuario, encerrado, { limite: null })
    const inexistente = novoId('imv')

    const dados = await dadosDaComparacao(d1, usuario, {
      imovelIds: [encerrado, comAnalise, inexistente, encerrado],
    })
    expect(dados.perfilId).toBe(perfilAntigo)
    expect(dados.naoEncontrados).toEqual([inexistente])
    expect(dados.itens.map((i) => i.imovel.id)).toEqual([encerrado, comAnalise])
    expect(dados.itens[0]).toMatchObject({
      imovel: { status: 'encerrado' },
      compatibilidade: null,
      analise: null,
      favorito: true,
    })
    expect(dados.itens[1]?.compatibilidade).toMatchObject({ resultado: 'cabe', nota: 80 })
    expect(dados.itens[1]?.analise?.campos.numero_edital.valor).toBe('0001/2026')
    expect(dados.itens[1]?.favorito).toBe(false)

    const comOutroPerfil = await dadosDaComparacao(d1, usuario, {
      imovelIds: [comAnalise],
      perfilId: perfilNovo,
    })
    expect(comOutroPerfil.itens[0]?.compatibilidade?.resultado).toBe('nao_cabe')
  })

  it('sem perfil, sem compatibilidade; mais de 4 imóveis lança', async () => {
    const d1 = bancoDeTeste()
    const usuario = await criarUsuarioDeTeste(d1)
    const id = await novoImovel(d1)
    expect(await dadosDaComparacao(d1, usuario, { imovelIds: [id] })).toMatchObject({
      perfilId: null,
      itens: [{ compatibilidade: null }],
    })
    await expect(
      dadosDaComparacao(d1, usuario, {
        imovelIds: Array.from({ length: 5 }, () => novoId('imv')),
      }),
    ).rejects.toThrow()
  })
})

testarIsolamento<{ perfilId: string; imovelId: string }>('comparação', {
  async semear(d1, usuarioA) {
    const perfilId = await novoPerfil(d1, usuarioA)
    const imovelId = await novoImovel(d1)
    await entreUsuarios(d1, 'teste: job de compatibilidade').gravarCompatibilidades([
      { perfilId, imovelId, resultado: 'cabe', nota: 90, motivos: [], financeiro: financeiro(1) },
    ])
    await adicionarFavorito(d1, usuarioA, imovelId, { limite: null })
    return { perfilId, imovelId }
  },
  tentativas: {
    'usar o perfil de A na comparação': async (d1, b, { perfilId, imovelId }) => {
      const dados = await dadosDaComparacao(d1, b, { imovelIds: [imovelId], perfilId })
      return [
        dados.perfilId,
        ...dados.itens.flatMap((i) => [i.compatibilidade, i.favorito || null]),
      ].filter((v) => v !== null)
    },
    'descobrir o perfil de A': (d1, b, { perfilId }) => perfilDaComparacao(d1, b, perfilId),
  },
})
