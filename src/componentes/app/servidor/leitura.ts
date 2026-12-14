// A leitura dos documentos na ficha (F6, fatia 2): resumo, riscos com citação, selos de status dos
// campos, a lista de documentos e cada página com o trecho marcado. Só o catálogo: o imóvel da ficha
// é sempre do catálogo, e `documentosDoImovel` só junta documentos sem dono (um PDF enviado por um
// usuário, F8, nunca aparece aqui, nem por id). O texto vem do R2 já mascarado pela frente B
// (`textos/{sha256}.json`) e passa por `ocultarDadosPessoais` antes de sair: nome e CPF nunca vão
// para a tela. O PDF original não é servido (ele tem os dados sem máscara): o "original" é o link
// do site oficial.
import type { D1Database, R2Bucket } from '@cloudflare/workers-types'
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { chaveDoTexto, textoDoDocumentoSchema } from '@shared/contratos/arquivos'
import {
  CHAVES_CAMPO,
  NIVEIS_RISCO,
  type Analise,
  type ChaveCampo,
  type ValoresAnalise,
} from '@shared/contratos/analise'
import type { Citacao, StatusCampo } from '@shared/contratos/dominio'
import { analiseDoImovel, type AnaliseDoImovel } from '@shared/db/analises'
import { documentosDoImovel, documentosPorIds, type LinhaDocumento } from '@shared/db/documentos'
import { global } from '@shared/db/dono'
import { campoRevisao, glossario } from '@shared/db/schema'
import {
  CAMPOS_DO_CUSTO,
  CAMPOS_DO_RESUMO,
  CAMPOS_DO_RISCO,
  ROTULO_DO_CAMPO,
  nomeDoPapel,
  statusDoGrupo,
  textoDoValor,
} from '../leitura'
import { ocultarDadosPessoais } from '../mascara'
import { naoEncontrado } from './http'

export type EstadoDaAnalise = 'concluida' | 'pendente' | 'falhou' | 'sem_analise'

export interface CitacaoDaTela {
  documentoId: string
  pagina: number
  /** Trecho citado, sem nome nem CPF. */
  trecho: string
  /** "Edital p. 7". */
  rotulo: string
  /** O documento está ligado ao imóvel e tem texto: dá para abrir a página no app. */
  podeAbrir: boolean
}

export interface CampoDaTela {
  chave: ChaveCampo
  rotulo: string
  /** Valor em português; `null` quando o documento não informa. */
  valor: string | null
  status: StatusCampo
  citacoes: CitacaoDaTela[]
  /** Data em que o especialista conferiu (status `corrigido`). */
  conferidoEm: string | null
}

export interface RiscoDaTela {
  codigo: string
  nivel: 'alto' | 'medio' | 'baixo'
  titulo: string
  explicacao: string
  citacoes: CitacaoDaTela[]
  /** Status dos campos que sustentam o risco (o pior deles), se houver. */
  status: StatusCampo | null
  conferidoEm: string | null
  termo: { chave: string; termo: string; curto: string } | null
}

export interface DocumentoDaTela {
  id: string
  papel: string
  titulo: string
  paginas: number | null
  paginasEscaneadas: number | null
  textoStatus: 'pendente' | 'pronto' | 'falhou'
  urlOrigem: string | null
  /** Quantas citações da análise apontam para este documento. */
  citacoes: number
  coletadoEm: string
}

/** Páginas que eram imagem e ficaram sem texto (`Analise.paginasSemTexto`, pedido #55). */
export interface PaginasSemTextoDaTela {
  documentoId: string
  papel: string
  paginas: number[]
  /** O documento está ligado ao imóvel e tem texto: dá para abrir a página no app. */
  podeAbrir: boolean
}

export interface LeituraDaFicha {
  estado: EstadoDaAnalise
  /** Há uma análise concluída e outra mais nova rodando (o edital mudou). */
  atualizando: boolean
  concluidaEm: string | null
  resumo: string | null
  riscos: RiscoDaTela[]
  /** "O que o edital diz" no Resumo. */
  campos: CampoDaTela[]
  /** Campos não verificados que nenhum risco cobre (contam como risco até a revisão). */
  naoVerificados: CampoDaTela[]
  /** Status dos campos por trás de cada linha de custo (`ItemCusto.chave`). */
  custos: Record<string, { status: StatusCampo; conferidoEm: string | null }>
  documentos: DocumentoDaTela[]
  /** Páginas não lidas: a ficha avisa à parte (o resumo não leva esse aviso). */
  paginasSemTexto: PaginasSemTextoDaTela[]
}

function estadoDe(estado: AnaliseDoImovel): EstadoDaAnalise {
  if (estado.concluida) return 'concluida'
  if (estado.emAndamento) return 'pendente'
  if (estado.ultimaFalhou) return 'falhou'
  return 'sem_analise'
}

const STATUS_DE_TEXTO = new Set(['pendente', 'pronto', 'falhou'])

function tituloDoDocumento(papel: string, analise: Analise | null): string {
  const numero = (chave: 'numero_edital' | 'numero_matricula') => {
    const campo = analise?.campos[chave]
    return campo && campo.valor && campo.status !== 'nao_verificado'
      ? ocultarDadosPessoais(campo.valor)
      : null
  }
  if (papel === 'edital') {
    const n = numero('numero_edital')
    return n ? `Edital nº ${n}` : 'Edital'
  }
  if (papel === 'matricula') {
    const n = numero('numero_matricula')
    return n ? `Matrícula nº ${n}` : 'Matrícula'
  }
  if (papel === 'regras_modalidade') return 'Regras da modalidade'
  return 'Documento'
}

/** Todas as citações da análise (campos e riscos), com o item que cita. */
function citacoesDaAnalise(analise: Analise): { citacao: Citacao; item: string }[] {
  const lista: { citacao: Citacao; item: string }[] = []
  for (const chave of CHAVES_CAMPO) {
    for (const citacao of analise.campos[chave].citacoes) {
      lista.push({ citacao, item: ROTULO_DO_CAMPO[chave] })
    }
  }
  for (const risco of analise.riscos) {
    for (const citacao of risco.citacoes) {
      lista.push({ citacao, item: ocultarDadosPessoais(risco.titulo) })
    }
  }
  return lista
}

function documentoDaTela(
  { documento, papel }: { documento: LinhaDocumento; papel: string },
  analise: Analise | null,
): DocumentoDaTela {
  const citacoes = analise
    ? citacoesDaAnalise(analise).filter((c) => c.citacao.documentoId === documento.id).length
    : 0
  return {
    id: documento.id,
    papel,
    titulo: tituloDoDocumento(papel, analise),
    paginas: documento.paginas,
    paginasEscaneadas: documento.paginasEscaneadas,
    textoStatus: STATUS_DE_TEXTO.has(documento.textoStatus)
      ? (documento.textoStatus as DocumentoDaTela['textoStatus'])
      : 'pendente',
    urlOrigem: documento.urlOrigem,
    citacoes,
    coletadoEm: documento.criadoEm,
  }
}

const ORDEM_DO_NIVEL = Object.fromEntries(NIVEIS_RISCO.map((nivel, i) => [nivel, i]))

/** Monta a leitura da ficha a partir do estado da análise e dos documentos do imóvel. */
export async function carregarLeitura(
  d1: D1Database,
  imovelId: string,
  estado?: AnaliseDoImovel,
): Promise<LeituraDaFicha> {
  const situacao = estado ?? (await analiseDoImovel(d1, imovelId))
  return montarLeitura(d1, situacao, () => documentosDoImovel(d1, imovelId))
}

/**
 * A leitura de um edital enviado pelo usuário (F8, `/analises/[id]`): os documentos do upload são
 * do dono (`documentosPorIds` com o usuário) e o papel de cada um é o tipo do documento.
 */
export async function carregarLeituraDoUpload(
  d1: D1Database,
  usuarioId: string,
  situacao: AnaliseDoImovel,
  documentoIds: string[],
): Promise<LeituraDaFicha> {
  return montarLeitura(d1, situacao, async () =>
    (await documentosPorIds(d1, usuarioId, documentoIds)).map((documento) => ({
      documento,
      papel: documento.tipo,
    })),
  )
}

async function montarLeitura(
  d1: D1Database,
  situacao: AnaliseDoImovel,
  carregarDocumentos: () => Promise<{ documento: LinhaDocumento; papel: string }[]>,
): Promise<LeituraDaFicha> {
  const analise = situacao.concluida
  const catalogo = global(d1)
  const chavesDosTermos = [
    ...new Set(
      (analise?.riscos ?? []).map((r) => r.termoGlossario).filter((t): t is string => !!t),
    ),
  ]
  const [ligados, revisoes, termos] = await Promise.all([
    carregarDocumentos(),
    analise
      ? catalogo.selecionar(
          campoRevisao,
          and(eq(campoRevisao.analiseId, analise.id), isNotNull(campoRevisao.revisadoEm)),
        )
      : [],
    chavesDosTermos.length > 0
      ? catalogo.selecionar(
          glossario,
          and(inArray(glossario.chave, chavesDosTermos), eq(glossario.publicado, true)),
        )
      : [],
  ])

  const documentos = ligados.map((ligado) => documentoDaTela(ligado, analise))
  const porId = new Map(documentos.map((doc) => [doc.id, doc]))
  const conferidoEm = new Map<string, string>()
  for (const revisao of revisoes) {
    const anterior = conferidoEm.get(revisao.campo)
    if (revisao.revisadoEm && (!anterior || revisao.revisadoEm > anterior)) {
      conferidoEm.set(revisao.campo, revisao.revisadoEm)
    }
  }

  const citacaoDaTela = (citacao: Citacao): CitacaoDaTela => {
    const doc = porId.get(citacao.documentoId)
    return {
      documentoId: citacao.documentoId,
      pagina: citacao.pagina,
      trecho: ocultarDadosPessoais(citacao.trecho),
      rotulo: `${nomeDoPapel(doc?.papel ?? 'outro')} p. ${citacao.pagina}`,
      podeAbrir: !!doc && doc.textoStatus === 'pronto',
    }
  }

  const campoDaTela = (chave: ChaveCampo): CampoDaTela => {
    const campo = analise!.campos[chave]
    // Nome do leiloeiro nunca vai para a tela (D37 e PRD 4.4).
    const valor =
      chave === 'leiloeiro'
        ? null
        : textoDoValor(chave, campo.valor as ValoresAnalise[typeof chave] | null)
    return {
      chave,
      rotulo: ROTULO_DO_CAMPO[chave],
      valor: valor === null ? null : ocultarDadosPessoais(valor),
      status: campo.status,
      citacoes: campo.citacoes.map(citacaoDaTela),
      conferidoEm: campo.status === 'corrigido' ? (conferidoEm.get(chave) ?? null) : null,
    }
  }

  const statusDe = (chaves: ChaveCampo[]) => {
    const status = statusDoGrupo(chaves.map((chave) => analise!.campos[chave].status))
    if (!status) return { status: null, conferidoEm: null }
    const datas = chaves
      .filter((chave) => analise!.campos[chave].status === 'corrigido')
      .map((chave) => conferidoEm.get(chave))
      .filter((data): data is string => !!data)
      .sort()
    return { status, conferidoEm: status === 'corrigido' ? (datas.at(-1) ?? null) : null }
  }

  const termoPorChave = new Map(termos.map((t) => [t.chave, t]))
  const riscos: RiscoDaTela[] = (analise?.riscos ?? [])
    .map((risco) => {
      const chaves = CAMPOS_DO_RISCO[risco.codigo] ?? []
      const { status, conferidoEm: data } = statusDe(chaves)
      const termo = risco.termoGlossario ? termoPorChave.get(risco.termoGlossario) : undefined
      return {
        codigo: risco.codigo,
        nivel: risco.nivel,
        titulo: ocultarDadosPessoais(risco.titulo),
        explicacao: ocultarDadosPessoais(risco.explicacao),
        citacoes: risco.citacoes.map(citacaoDaTela),
        status,
        conferidoEm: data,
        termo: termo ? { chave: termo.chave, termo: termo.termo, curto: termo.curto } : null,
      }
    })
    .sort((a, b) => ORDEM_DO_NIVEL[a.nivel]! - ORDEM_DO_NIVEL[b.nivel]!)

  const cobertos = new Set(
    (analise?.riscos ?? []).flatMap((risco) => CAMPOS_DO_RISCO[risco.codigo] ?? []),
  )
  const custos: LeituraDaFicha['custos'] = {}
  if (analise) {
    for (const [item, chaves] of Object.entries(CAMPOS_DO_CUSTO)) {
      const { status, conferidoEm: data } = statusDe(chaves)
      if (status) custos[item] = { status, conferidoEm: data }
    }
  }

  return {
    estado: estadoDe(situacao),
    atualizando: !!analise && !!situacao.emAndamento,
    concluidaEm: situacao.concluidaEm,
    resumo: analise?.resumo ? ocultarDadosPessoais(analise.resumo) : null,
    riscos,
    campos: analise ? CAMPOS_DO_RESUMO.map(campoDaTela) : [],
    naoVerificados: analise
      ? CHAVES_CAMPO.filter(
          (chave) => analise.campos[chave].status === 'nao_verificado' && !cobertos.has(chave),
        ).map(campoDaTela)
      : [],
    custos,
    documentos,
    paginasSemTexto: (analise?.paginasSemTexto ?? []).map((item) => {
      const doc = porId.get(item.documentoId)
      return {
        documentoId: item.documentoId,
        papel: doc?.papel ?? item.tipo,
        paginas: item.paginas,
        podeAbrir: !!doc && doc.textoStatus === 'pronto',
      }
    }),
  }
}

// Página do documento ------------------------------------------------------------------------------

export interface PaginaDaTela {
  documento: DocumentoDaTela
  pagina: number
  /** Total de páginas do texto (ou da linha do documento, se o texto não está pronto). */
  total: number | null
  /** A página era imagem e o texto veio da transcrição. */
  escaneada: boolean
  /**
   * `ok`: texto pronto; `sem_texto`: página (quase) vazia, em geral escaneada sem transcrição;
   * `lendo`: o texto ainda não foi extraído; `falhou`: não deu para ler o documento.
   */
  estado: 'ok' | 'sem_texto' | 'lendo' | 'falhou'
  /** Texto da página, sem nome nem CPF (`[nome oculto]`, `[CPF oculto]`). */
  texto: string | null
  /** Trechos citados nesta página, para marcar. */
  marcas: string[]
  /** Itens da ficha que citam esta página. */
  citadoEm: string[]
}

/** Menos que isto numa página é "sem texto" (a extração marca escaneada abaixo de 200, analise.md §2). */
const MINIMO_DE_TEXTO = 20

/**
 * Uma página de um documento do imóvel, do texto mascarado no R2. 404 se o documento não é do
 * catálogo ligado a este imóvel ou se a página não existe.
 */
export async function carregarPagina(
  ambiente: { DB: D1Database; ARQUIVOS: R2Bucket },
  imovelId: string,
  documentoId: string,
  pagina: number,
): Promise<PaginaDaTela> {
  if (!Number.isInteger(pagina) || pagina < 1) throw naoEncontrado('Essa página não existe.')
  const [ligados, estado] = await Promise.all([
    documentosDoImovel(ambiente.DB, imovelId),
    analiseDoImovel(ambiente.DB, imovelId),
  ])
  return montarPagina(ambiente, ligados, estado.concluida, documentoId, pagina)
}

/** Página de um documento de edital enviado (F8): só documento do dono, da própria análise. */
export async function carregarPaginaDoUpload(
  ambiente: { DB: D1Database; ARQUIVOS: R2Bucket },
  usuarioId: string,
  analise: Analise | null,
  documentoIds: string[],
  documentoId: string,
  pagina: number,
): Promise<PaginaDaTela> {
  if (!Number.isInteger(pagina) || pagina < 1) throw naoEncontrado('Essa página não existe.')
  if (!documentoIds.includes(documentoId)) {
    throw naoEncontrado('Não encontramos esse documento nesta análise.')
  }
  const ligados = (await documentosPorIds(ambiente.DB, usuarioId, [documentoId])).map(
    (documento) => ({ documento, papel: documento.tipo }),
  )
  return montarPagina(ambiente, ligados, analise, documentoId, pagina)
}

async function montarPagina(
  ambiente: { DB: D1Database; ARQUIVOS: R2Bucket },
  ligados: { documento: LinhaDocumento; papel: string }[],
  analise: Analise | null,
  documentoId: string,
  pagina: number,
): Promise<PaginaDaTela> {
  const ligado = ligados.find((item) => item.documento.id === documentoId)
  if (!ligado) throw naoEncontrado('Não encontramos esse documento neste imóvel.')
  const documento = documentoDaTela(ligado, analise)
  const citacoes = analise
    ? citacoesDaAnalise(analise).filter(
        (c) => c.citacao.documentoId === documentoId && c.citacao.pagina === pagina,
      )
    : []
  const base = {
    documento,
    pagina,
    escaneada: false,
    texto: null,
    marcas: citacoes.map((c) => ocultarDadosPessoais(c.citacao.trecho)),
    citadoEm: [...new Set(citacoes.map((c) => c.item))],
  }
  if (documento.paginas !== null && pagina > documento.paginas) {
    throw naoEncontrado('Essa página não existe.')
  }
  if (documento.textoStatus !== 'pronto') {
    return {
      ...base,
      total: documento.paginas,
      estado: documento.textoStatus === 'falhou' ? 'falhou' : 'lendo',
    }
  }

  const chave = ligado.documento.textoR2Key ?? chaveDoTexto(ligado.documento.sha256)
  const objeto = await ambiente.ARQUIVOS.get(chave)
  // JSON corrompido no R2 vira `falhou` na tela, não 500 na ficha inteira.
  const json = objeto ? await objeto.json().catch(() => null) : null
  const lido = json ? textoDoDocumentoSchema.safeParse(json) : null
  if (!lido?.success) {
    console.error('ficha: texto do documento ilegível no R2', { documentoId })
    return { ...base, total: documento.paginas, estado: 'falhou' }
  }
  const { paginas, escaneadas } = lido.data
  if (pagina > paginas.length) throw naoEncontrado('Essa página não existe.')
  const bruto = paginas[pagina - 1] ?? ''
  const escaneada = escaneadas.includes(pagina)
  if (bruto.trim().length < MINIMO_DE_TEXTO) {
    return { ...base, total: paginas.length, escaneada, estado: 'sem_texto' }
  }
  return {
    ...base,
    total: paginas.length,
    escaneada,
    estado: 'ok',
    texto: ocultarDadosPessoais(bruto),
  }
}
