// Leitura dos documentos na ficha (fatia 2) contra o D1 e o R2 do Miniflare, com dados sintéticos
// (D38): estados da análise, selos dos campos, riscos, documentos, a página com o trecho marcado e o
// isolamento (PDF de upload de um usuário nunca aparece na ficha de ninguém).
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { chaveDoTexto, type TextoDoDocumento } from '@shared/contratos/arquivos'
import { camposVazios, type Analise, type CamposAnalise } from '@shared/contratos/analise'
import { criarAnalise, gravarResultadoDaAnalise, marcarAnaliseFalhou } from '@shared/db/analises'
import {
  gravarDocumento,
  gravarTextoDoDocumento,
  ligarDocumentoAoImovel,
} from '@shared/db/documentos'
import { global } from '@shared/db/dono'
import { abrirRevisoes, corrigirCampo } from '@shared/db/revisoes'
import { campoRevisao, glossario, imovelDocumento } from '@shared/db/schema'
import { criarUsuarioDeTeste, testarIsolamento } from '@shared/db/testes/isolamento'
import { carregarLeitura, carregarPagina } from './leitura'
import { documentosRota, paginaRota } from './rotas'
import { comId, criarImovel, pedido, sessaoDe } from './testes/semear'

const d1 = env.DB
const ambiente = { DB: env.DB, ARQUIVOS: env.ARQUIVOS }

let contador = 0
function sha(): string {
  contador += 1
  return `${Date.now().toString(16)}${contador.toString(16)}`.padEnd(64, 'a').slice(0, 64)
}

/** Documento do catálogo ligado ao imóvel, com o texto (mascarado, como a B grava) no R2. */
async function documentoComTexto(
  imovelId: string,
  papel: 'edital' | 'matricula',
  texto: TextoDoDocumento | null,
  status: 'pronto' | 'pendente' | 'falhou' = 'pronto',
): Promise<string> {
  const hash = sha()
  const { documento } = await gravarDocumento(d1, null, {
    tipo: papel,
    origem: 'coleta',
    urlOrigem: `https://exemplo.invalid/${papel}.pdf`,
    sha256: hash,
    paginas: texto?.paginas.length ?? 3,
  })
  await ligarDocumentoAoImovel(d1, { imovelId, documentoId: documento.id, papel })
  if (status !== 'pendente') {
    await gravarTextoDoDocumento(d1, null, documento.id, {
      paginas: texto?.paginas.length ?? 3,
      paginasEscaneadas: texto?.escaneadas.length ?? 0,
      textoR2Key: status === 'pronto' ? chaveDoTexto(hash) : null,
      textoStatus: status,
    })
  }
  if (texto && status === 'pronto') {
    await env.ARQUIVOS.put(chaveDoTexto(hash), JSON.stringify(texto))
  }
  return documento.id
}

const PAGINA_7 =
  '7. DA SITUAÇÃO DO IMÓVEL\n7.1 Conforme vistoria, o imóvel encontra-se ocupado,\ncabendo ao adquirente as providências e despesas relativas à desocupação.\n7.2 Ocupante: Fulano de Tal Souza, CPF [CPF_1].'

function textoDoEdital(): TextoDoDocumento {
  const paginas = Array.from(
    { length: 8 },
    (_, i) => `Página ${i + 1} do edital sintético, condições gerais da venda.`,
  )
  paginas[6] = PAGINA_7
  paginas[4] = 'O arrematante pagará ao leiloeiro a comissão de 5% (cinco por cento) sobre o valor.'
  return { paginas, escaneadas: [], mapaCifrado: 'cifrado-sintetico' }
}

function textoDaMatricula(): TextoDoDocumento {
  return {
    paginas: [
      'MATRÍCULA 112.448 — Apartamento sintético.',
      '',
      'AV.7 PENHORA EM FAVOR DE JOÃO DA SILVA, processo nº 0001234-56.2024.8.26.0100.',
    ],
    escaneadas: [2, 3],
    mapaCifrado: null,
  }
}

async function analiseConcluida(
  imovelId: string,
  edital: string,
  matricula: string,
  mexer: (campos: CamposAnalise) => void = () => undefined,
): Promise<string> {
  const id = await criarAnalise(d1, null, {
    imovelId,
    documentoIds: [edital, matricula],
    versaoPrompt: 'extracao.v1',
  })
  const campos = camposVazios('haiku')
  campos.ocupacao = {
    valor: 'ocupado',
    status: 'verificado',
    origem: 'haiku',
    confiancaJev: 0.97,
    citacoes: [
      {
        documentoId: edital,
        pagina: 7,
        trecho: '…o imóvel encontra-se ocupado, cabendo ao adquirente…',
      },
    ],
  }
  campos.comissao_leiloeiro = {
    valor: 0.05,
    status: 'verificado',
    origem: 'haiku',
    citacoes: [{ documentoId: edital, pagina: 5, trecho: 'comissão de 5% (cinco por cento)' }],
  }
  campos.condominio_atrasado_valor = {
    valor: 420_000,
    status: 'nao_verificado',
    origem: 'sonnet',
    citacoes: [{ documentoId: edital, pagina: 5, trecho: 'débitos condominiais de R$ 4.200,00' }],
  }
  campos.onus_matricula = {
    valor: [{ tipo: 'penhora', descricao: 'penhora trabalhista', baixado: false }],
    status: 'nao_verificado',
    origem: 'haiku',
    citacoes: [{ documentoId: matricula, pagina: 3, trecho: 'PENHORA EM FAVOR DE JOÃO DA SILVA' }],
  }
  campos.numero_edital = { valor: '0061/2026', status: 'verificado', origem: 'haiku', citacoes: [] }
  campos.numero_matricula = {
    valor: '112.448',
    status: 'verificado',
    origem: 'haiku',
    citacoes: [],
  }
  campos.leiloeiro = {
    valor: 'Leiloeira Fulana Oficial',
    status: 'nao_verificado',
    origem: 'haiku',
    citacoes: [],
  }
  mexer(campos)
  const analise: Analise = {
    id,
    imovelId,
    documentoIds: [edital, matricula],
    campos,
    riscos: [
      {
        codigo: 'sem_visitacao',
        nivel: 'baixo',
        titulo: 'Sem visita antes do leilão',
        explicacao: 'Não dá para ver o estado por dentro.',
        citacoes: [],
      },
      {
        codigo: 'ocupado',
        nivel: 'alto',
        titulo: 'Imóvel ocupado',
        explicacao: 'Quem mora lá (Ocupante: Fulano de Tal) precisa sair; a desocupação é sua.',
        citacoes: [
          {
            documentoId: edital,
            pagina: 7,
            trecho: '…encontra-se ocupado, cabendo ao adquirente…',
          },
        ],
        termoGlossario: 'imissao_na_posse',
      },
      {
        codigo: 'onus_ativo',
        nivel: 'medio',
        titulo: 'Penhora na matrícula',
        explicacao: 'Pode travar o registro.',
        citacoes: [{ documentoId: matricula, pagina: 3, trecho: 'PENHORA EM FAVOR DE [CPF_2]' }],
      },
    ],
    resumo:
      'Apartamento ocupado. A comissão é de 5%. O devedor fiduciante Ciclano Pereira deve condomínio.',
    versaoPrompt: 'extracao.v1',
    modelos: ['haiku', 'sonnet'],
    custoUsd: 0.01,
    status: 'concluida',
    criadaEm: new Date().toISOString(),
    paginasSemTexto: [{ documentoId: matricula, tipo: 'matricula', paginas: [2] }],
  }
  expect(await gravarResultadoDaAnalise(d1, null, analise)).toBe(true)
  return id
}

async function cenarioCompleto() {
  const imovelId = await criarImovel(d1)
  const edital = await documentoComTexto(imovelId, 'edital', textoDoEdital())
  const matricula = await documentoComTexto(imovelId, 'matricula', textoDaMatricula())
  const analiseId = await analiseConcluida(imovelId, edital, matricula)
  return { imovelId, edital, matricula, analiseId }
}

describe('carregarLeitura', () => {
  it('sem análise nem documento: sem_analise', async () => {
    const imovelId = await criarImovel(d1)
    const leitura = await carregarLeitura(d1, imovelId)
    expect(leitura).toMatchObject({
      estado: 'sem_analise',
      riscos: [],
      documentos: [],
      resumo: null,
    })
  })

  it('análise rodando: pendente; a mais nova falhou: falhou', async () => {
    const imovelId = await criarImovel(d1)
    const edital = await documentoComTexto(imovelId, 'edital', null, 'pendente')
    const id = await criarAnalise(d1, null, {
      imovelId,
      documentoIds: [edital],
      versaoPrompt: 'v1',
    })
    expect((await carregarLeitura(d1, imovelId)).estado).toBe('pendente')
    await marcarAnaliseFalhou(d1, null, id, 'timeout sintético')
    expect((await carregarLeitura(d1, imovelId)).estado).toBe('falhou')
  })

  it('concluída: riscos por gravidade, selos dos campos, resumo e documentos sem nome nem CPF', async () => {
    const { imovelId, edital, matricula } = await cenarioCompleto()
    // A semente da G (migration 0011) traz o termo como rascunho; o teste quer um publicado.
    await global(d1).apagar(glossario, eq(glossario.chave, 'imissao_na_posse'))
    await global(d1)
      .inserir(glossario, {
        chave: 'imissao_na_posse',
        termo: 'Imissão na posse',
        curto: 'Pedido à Justiça para entrar no imóvel.',
        publicado: true,
      })
      .onConflictDoNothing()
    const leitura = await carregarLeitura(d1, imovelId)

    expect(leitura.estado).toBe('concluida')
    expect(leitura.atualizando).toBe(false)
    // Páginas que eram imagem: campo próprio, fora do resumo (pedido #55).
    expect(leitura.paginasSemTexto).toEqual([
      { documentoId: matricula, papel: 'matricula', paginas: [2], podeAbrir: true },
    ])
    expect(leitura.riscos.map((r) => r.nivel)).toEqual(['alto', 'medio', 'baixo'])
    const [ocupado, penhora] = leitura.riscos
    expect(ocupado).toMatchObject({
      status: 'verificado',
      termo: { termo: 'Imissão na posse' },
      citacoes: [{ documentoId: edital, pagina: 7, rotulo: 'Edital p. 7', podeAbrir: true }],
    })
    expect(ocupado!.explicacao).toContain('Ocupante: [nome oculto]')
    expect(penhora).toMatchObject({
      status: 'nao_verificado',
      citacoes: [{ rotulo: 'Matrícula p. 3' }],
    })
    expect(penhora!.citacoes[0]!.trecho).toBe('PENHORA EM FAVOR DE [CPF oculto]')

    expect(leitura.resumo).toContain('devedor fiduciante [nome oculto]')
    expect(leitura.resumo).not.toContain('Ciclano')

    const ocupacao = leitura.campos.find((c) => c.chave === 'ocupacao')!
    expect(ocupacao).toMatchObject({ valor: 'Ocupado', status: 'verificado' })
    expect(leitura.campos.find((c) => c.chave === 'comissao_leiloeiro')).toMatchObject({
      valor: '5%',
    })
    expect(leitura.campos.find((c) => c.chave === 'aceita_fgts')).toMatchObject({
      valor: null,
      status: 'nao_informado',
    })
    // Não verificado sem risco que o cubra: condomínio e leiloeiro (sem mostrar o nome).
    expect(leitura.naoVerificados.map((c) => c.chave).sort()).toEqual([
      'condominio_atrasado_valor',
      'leiloeiro',
    ])
    expect(leitura.naoVerificados.find((c) => c.chave === 'leiloeiro')!.valor).toBeNull()
    expect(leitura.custos).toMatchObject({
      comissao: { status: 'verificado' },
      condominio_atrasado: { status: 'nao_verificado' },
      iptu_atrasado: { status: 'nao_informado' },
    })

    expect(leitura.documentos).toEqual([
      expect.objectContaining({
        id: edital,
        titulo: 'Edital nº 0061/2026',
        citacoes: 4,
        paginas: 8,
      }),
      expect.objectContaining({
        id: matricula,
        titulo: 'Matrícula nº 112.448',
        paginasEscaneadas: 2,
        citacoes: 2,
      }),
    ])
    expect(JSON.stringify(leitura)).not.toMatch(/Fulano|Ciclano|JOÃO|cifrado-sintetico/)
  })

  it('campo corrigido pelo especialista: selo com a data; nova análise rodando: atualizando', async () => {
    const { imovelId, analiseId } = await cenarioCompleto()
    const especialista = await criarUsuarioDeTeste(d1, 'esp', 'especialista')
    await abrirRevisoes(d1, analiseId, [
      { campo: 'onus_matricula', motivo: 'divergencia_jev', valorSugerido: null },
    ])
    const revisao = await global(d1).primeiro(campoRevisao, eq(campoRevisao.analiseId, analiseId))
    const resultado = await corrigirCampo(d1, {
      revisaoId: revisao!.id,
      valor: [{ tipo: 'penhora', descricao: 'penhora cancelada', baixado: true }],
      revisadoPor: especialista,
      agora: new Date('2026-12-13T15:00:00Z'),
    })
    expect(resultado.ok).toBe(true)
    await criarAnalise(d1, null, { imovelId, documentoIds: [], versaoPrompt: 'extracao.v2' })

    const leitura = await carregarLeitura(d1, imovelId)
    expect(leitura.atualizando).toBe(true)
    expect(leitura.estado).toBe('concluida')
    expect(leitura.riscos.find((r) => r.codigo === 'onus_ativo')).toMatchObject({
      status: 'corrigido',
      conferidoEm: '2026-12-13T15:00:00.000Z',
    })
  })
})

describe('carregarPagina', () => {
  it('serve o texto mascarado, marca os trechos citados e diz quem cita a página', async () => {
    const { imovelId, edital } = await cenarioCompleto()
    const pagina = await carregarPagina(ambiente, imovelId, edital, 7)
    expect(pagina).toMatchObject({ estado: 'ok', pagina: 7, total: 8, escaneada: false })
    expect(pagina.texto).toContain('Ocupante: [nome oculto], CPF [CPF oculto].')
    expect(pagina.texto).not.toContain('Fulano')
    expect(pagina.marcas.length).toBe(2)
    expect(pagina.citadoEm).toEqual(['Ocupação', 'Imóvel ocupado'])
    expect(JSON.stringify(pagina)).not.toContain('cifrado-sintetico')
  })

  it('página escaneada com e sem texto', async () => {
    const { imovelId, matricula } = await cenarioCompleto()
    expect(await carregarPagina(ambiente, imovelId, matricula, 2)).toMatchObject({
      estado: 'sem_texto',
      escaneada: true,
      texto: null,
    })
    const comTexto = await carregarPagina(ambiente, imovelId, matricula, 3)
    expect(comTexto).toMatchObject({ estado: 'ok', escaneada: true })
    expect(comTexto.texto).toBe(
      'AV.7 PENHORA EM FAVOR DE [nome oculto], processo nº 0001234-56.2024.8.26.0100.',
    )
  })

  it('texto ainda não extraído, falhou ou ilegível no R2', async () => {
    const imovelId = await criarImovel(d1)
    const lendo = await documentoComTexto(imovelId, 'edital', null, 'pendente')
    const falhou = await documentoComTexto(imovelId, 'matricula', null, 'falhou')
    expect((await carregarPagina(ambiente, imovelId, lendo, 1)).estado).toBe('lendo')
    expect((await carregarPagina(ambiente, imovelId, falhou, 1)).estado).toBe('falhou')

    const outro = await criarImovel(d1)
    const hash = sha()
    const { documento } = await gravarDocumento(d1, null, {
      tipo: 'edital',
      origem: 'coleta',
      sha256: hash,
      paginas: 2,
    })
    await ligarDocumentoAoImovel(d1, {
      imovelId: outro,
      documentoId: documento.id,
      papel: 'edital',
    })
    await gravarTextoDoDocumento(d1, null, documento.id, {
      paginas: 2,
      paginasEscaneadas: 0,
      textoR2Key: chaveDoTexto(hash),
      textoStatus: 'pronto',
    })
    await env.ARQUIVOS.put(chaveDoTexto(hash), '{"formato":"errado"}')
    expect((await carregarPagina(ambiente, outro, documento.id, 1)).estado).toBe('falhou')
    // JSON corrompido (não só fora do formato): também `falhou`, sem derrubar a ficha.
    await env.ARQUIVOS.put(chaveDoTexto(hash), '{"paginas": [')
    expect((await carregarPagina(ambiente, outro, documento.id, 1)).estado).toBe('falhou')
  })

  it('página fora do documento ou documento de outro imóvel: 404', async () => {
    const { imovelId, edital } = await cenarioCompleto()
    const outro = await criarImovel(d1)
    await expect(carregarPagina(ambiente, imovelId, edital, 9)).rejects.toMatchObject({
      status: 404,
    })
    await expect(carregarPagina(ambiente, imovelId, edital, 0)).rejects.toMatchObject({
      status: 404,
    })
    await expect(carregarPagina(ambiente, outro, edital, 1)).rejects.toMatchObject({ status: 404 })
  })
})

describe('rotas de documentos', () => {
  it('GET /api/imoveis/:id/documentos e a página, com qualquer usuário logado (catálogo)', async () => {
    const { imovelId, edital } = await cenarioCompleto()
    const { sessao } = sessaoDe(await criarUsuarioDeTeste(d1, 'doc'))
    const lista = await documentosRota(
      pedido(`/api/imoveis/${imovelId}/documentos`),
      sessao,
      comId(imovelId),
    )
    expect(lista.status).toBe(200)
    const corpo = (await lista.json()) as { estado: string; documentos: { id: string }[] }
    expect(corpo.estado).toBe('concluida')
    expect(corpo.documentos.map((d) => d.id)).toContain(edital)

    const pagina = await paginaRota(pedido('/'), sessao, {
      params: Promise.resolve({ id: imovelId, documentoId: edital, pagina: '7' }),
    })
    expect(pagina.status).toBe(200)
    expect(pagina.headers.get('Cache-Control')).toBe('no-store')
    const invalida = await paginaRota(pedido('/'), sessao, {
      params: Promise.resolve({ id: imovelId, documentoId: edital, pagina: '7abc' }),
    })
    expect(invalida.status).toBe(404)
    const semImovel = await documentosRota(pedido('/'), sessao, comId('imv_inexistente'))
    expect(semImovel.status).toBe(404)
  })
})

// Isolamento: o PDF enviado por A (upload F8) nunca aparece na ficha de um imóvel do catálogo, nem
// pelo id, mesmo que alguém o ligue ao imóvel por engano.
interface UploadDeA {
  imovelId: string
  documentoId: string
}

async function semearUpload(_d1: unknown, usuarioA: string): Promise<UploadDeA> {
  const imovelId = await criarImovel(d1)
  const hash = sha()
  const { documento } = await gravarDocumento(d1, usuarioA, {
    tipo: 'edital',
    origem: 'upload',
    sha256: hash,
    paginas: 1,
  })
  await gravarTextoDoDocumento(d1, usuarioA, documento.id, {
    paginas: 1,
    paginasEscaneadas: 0,
    textoR2Key: chaveDoTexto(hash),
    textoStatus: 'pronto',
  })
  await env.ARQUIVOS.put(
    chaveDoTexto(hash),
    JSON.stringify({
      paginas: ['Edital enviado por A, texto privado do upload.'],
      escaneadas: [],
      mapaCifrado: null,
    }),
  )
  // Ligação indevida (a camada recusa; aqui é forçada para provar a segunda barreira).
  await global(d1).inserir(imovelDocumento, {
    imovelId,
    documentoId: documento.id,
    papel: 'edital',
  })
  return { imovelId, documentoId: documento.id }
}

const comPagina = (id: string, documentoId: string, pagina = '1') => ({
  params: Promise.resolve({ id, documentoId, pagina }),
})

async function soSeDeu(resposta: Response, campo?: string): Promise<unknown> {
  if (resposta.status >= 400) return null
  const dados = (await resposta.json()) as Record<string, unknown>
  return campo ? dados[campo] : dados
}

testarIsolamento<UploadDeA>('documentos de upload na ficha (I2)', {
  semear: semearUpload,
  tentativas: {
    'listar o upload de A nos documentos do imóvel (GET /api/imoveis/:id/documentos)': async (
      _d1,
      b,
      a,
    ) =>
      soSeDeu(
        await documentosRota(pedido('/'), sessaoDe(b).sessao, comId(a.imovelId)),
        'documentos',
      ),
    'abrir a página do upload de A pelo imóvel (GET …/documentos/:doc/paginas/1)': async (
      _d1,
      b,
      a,
    ) =>
      soSeDeu(
        await paginaRota(pedido('/'), sessaoDe(b).sessao, comPagina(a.imovelId, a.documentoId)),
      ),
    'abrir a página do upload de A por outro imóvel': async (_d1, b, a) => {
      const outro = await criarImovel(d1)
      return soSeDeu(
        await paginaRota(pedido('/'), sessaoDe(b).sessao, comPagina(outro, a.documentoId)),
      )
    },
    'ver o upload de A na leitura da ficha': async (_d1, _b, a) =>
      (await carregarLeitura(d1, a.imovelId)).documentos,
  },
})

it('nem o próprio dono abre o upload pela ficha do catálogo (o upload tem a sua tela, F8)', async () => {
  const usuario = await criarUsuarioDeTeste(d1, 'dono')
  const { imovelId, documentoId } = await semearUpload(null, usuario)
  const resposta = await paginaRota(
    pedido('/'),
    sessaoDe(usuario).sessao,
    comPagina(imovelId, documentoId),
  )
  expect(resposta.status).toBe(404)
})
