// Rotas do upload F8 (contratos.md §7; analise.md §3 "F8 usa o modo imediato"; operacao.md §4–5; B7):
// - `POST /api/uploads`: PDF (`multipart/form-data`, campo `arquivo`) ou link (JSON), sempre com a
//   declaração de direito de uso → `UploadAceito { analiseId }` (202; 200 quando o PDF repetido
//   devolve a análise que já existe, pedido #78 c);
// - `GET  /api/uploads`: os uploads do usuário (`ResumoDoUpload[]`);
// - `GET  /api/analises/:id`: a situação do upload (`SituacaoDoUpload`), só para o dono.
//
// Ordem do POST: limite de taxa → declaração → arquivo (tamanho, magic number) ou link (seguro,
// baixado com robots e limites) → PDF repetido? → cota (gasta no aceite, #78 d) → PDF no R2 →
// `registrarUpload` → fila `analise` (modo `imediato`). Se algo falhar depois da cota, ela volta.
// As páginas (até 300) são contadas no motor, antes de qualquer IA.
import { chaveDoPdf, sha256DoConteudo } from '../../contratos/arquivos'
import { ehIdCom } from '../../contratos/ids'
import {
  CAMPO_DA_DECLARACAO,
  CAMPO_DO_ARQUIVO,
  ehPdf,
  linkDeEditalSeguro,
  TAMANHO_MAXIMO_DO_UPLOAD,
  type UploadAceito,
} from '../../contratos/upload'
import { consumirCota, devolverCota } from '../../cotas'
import { marcarAnaliseFalhou } from '../../db/analises'
import { registrarUpload, situacaoDoUpload, uploadsDoUsuario } from '../../db/uploads'
import { rastrear } from '../../rastreio'
import { baixarEdital, FalhaNoDownload } from '../baixar-edital'
import { analiseDoPdfRepetido } from '../upload'
import { VERSAO_PROMPT } from '../versao'
import {
  cotaDoRecurso,
  dentroDoLimite,
  erroDaApi,
  json,
  MENSAGEM_DE_LIMITE,
  MENSAGEM_NAO_ENCONTRADO,
  mensagemDoErro,
  type LimitadorEmMemoria,
  type SessaoDasRotas,
} from './comum'

export interface DependenciasDoUpload {
  /** Teto em memória quando o binding `LIMITE_UPLOAD` não existe. */
  limite?: LimitadorEmMemoria
  /** `fetch` do download por link (nos testes, um simulado). */
  fetchDoLink?: (url: string, init?: RequestInit) => Promise<Response>
  agora?: () => Date
  log?: (evento: string, dados?: Record<string, unknown>) => void
}

const logPadrao = (evento: string, dados?: Record<string, unknown>) =>
  console.log(JSON.stringify({ modulo: 'upload', evento, ...dados }))

/** Folga do multipart (cabeçalhos e campos) sobre o tamanho do PDF. */
const FOLGA_DO_FORMULARIO = 64 * 1024
/** O pedido por link é só `{ link, declaraDireitoDeUso }` (o link tem até 2048 caracteres). */
const TAMANHO_MAXIMO_DO_PEDIDO_JSON = 16 * 1024

const MENSAGEM_SEM_DECLARACAO = 'Confirme que você pode usar este edital.'
const MENSAGEM_GRANDE = 'O PDF pode ter até 30 MB.'
const MENSAGEM_NAO_PDF = 'O arquivo precisa ser um PDF.'

type Recebido =
  | { tipo: 'arquivo'; pdf: Uint8Array }
  | { tipo: 'link'; pdf: Uint8Array; link: string }
  | { tipo: 'erro'; resposta: Response }

/** O corpo inteiro, lido aos pedaços e cortado ao passar de `limite` bytes (`'grande'`). */
async function corpoComLimite(requisicao: Request, limite: number): Promise<Uint8Array | 'grande'> {
  if (!requisicao.body) return new Uint8Array()
  const leitor = requisicao.body.getReader()
  const partes: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { value, done } = await leitor.read()
    if (done) break
    total += value.byteLength
    if (total > limite) {
      await leitor.cancel().catch(() => undefined)
      return 'grande'
    }
    partes.push(value)
  }
  const bytes = new Uint8Array(total)
  let posicao = 0
  for (const parte of partes) {
    bytes.set(parte, posicao)
    posicao += parte.byteLength
  }
  return bytes
}

const declarou = (valor: unknown) => valor === true || valor === 'true' || valor === 'on'

async function lerPedido(
  requisicao: Request,
  dependencias: DependenciasDoUpload,
): Promise<Recebido> {
  const tipo = requisicao.headers.get('content-type') ?? ''
  const declarado = Number(requisicao.headers.get('content-length') ?? '')

  if (/^multipart\/form-data/i.test(tipo)) {
    if (Number.isFinite(declarado) && declarado > TAMANHO_MAXIMO_DO_UPLOAD + FOLGA_DO_FORMULARIO) {
      return { tipo: 'erro', resposta: erroDaApi('arquivo_grande', MENSAGEM_GRANDE) }
    }
    // Lê o corpo contando os bytes: sem `content-length` (envio em pedaços) ou com um valor falso,
    // o `formData()` direto guardaria tudo na memória antes de qualquer conferência de tamanho.
    const corpo = await corpoComLimite(requisicao, TAMANHO_MAXIMO_DO_UPLOAD + FOLGA_DO_FORMULARIO)
    if (corpo === 'grande') {
      return { tipo: 'erro', resposta: erroDaApi('arquivo_grande', MENSAGEM_GRANDE) }
    }
    let formulario: FormData
    try {
      formulario = await new Response(corpo as BodyInit, {
        headers: { 'content-type': tipo },
      }).formData()
    } catch {
      return {
        tipo: 'erro',
        resposta: erroDaApi('pedido_invalido', 'Não conseguimos ler o envio. Tente de novo.'),
      }
    }
    if (!declarou(formulario.get(CAMPO_DA_DECLARACAO))) {
      return { tipo: 'erro', resposta: erroDaApi('sem_declaracao', MENSAGEM_SEM_DECLARACAO) }
    }
    const arquivo = formulario.get(CAMPO_DO_ARQUIVO)
    if (!arquivo || typeof arquivo === 'string') {
      return {
        tipo: 'erro',
        resposta: erroDaApi('pedido_invalido', 'Escolha o PDF do edital.', {
          detalhes: { [CAMPO_DO_ARQUIVO]: 'obrigatório' },
        }),
      }
    }
    if (arquivo.size > TAMANHO_MAXIMO_DO_UPLOAD) {
      return { tipo: 'erro', resposta: erroDaApi('arquivo_grande', MENSAGEM_GRANDE) }
    }
    const pdf = new Uint8Array(await arquivo.arrayBuffer())
    if (!ehPdf(pdf))
      return { tipo: 'erro', resposta: erroDaApi('arquivo_invalido', MENSAGEM_NAO_PDF) }
    return { tipo: 'arquivo', pdf }
  }

  if (/^application\/json/i.test(tipo)) {
    let corpo: { link?: unknown; declaraDireitoDeUso?: unknown }
    try {
      const bruto = await corpoComLimite(requisicao, TAMANHO_MAXIMO_DO_PEDIDO_JSON)
      if (bruto === 'grande') throw new Error('pedido JSON grande demais')
      corpo = (JSON.parse(new TextDecoder().decode(bruto)) ?? {}) as typeof corpo
    } catch {
      return {
        tipo: 'erro',
        resposta: erroDaApi(
          'pedido_invalido',
          'Não entendemos o pedido. Recarregue a página e tente de novo.',
        ),
      }
    }
    if (corpo.declaraDireitoDeUso !== true) {
      return { tipo: 'erro', resposta: erroDaApi('sem_declaracao', MENSAGEM_SEM_DECLARACAO) }
    }
    const link = typeof corpo.link === 'string' && corpo.link.length <= 2048 ? corpo.link : ''
    if (!linkDeEditalSeguro(link)) {
      return {
        tipo: 'erro',
        resposta: erroDaApi('link_invalido', 'Use um link https de um site público.'),
      }
    }
    try {
      const { pdf } = await baixarEdital(link, { fetch: dependencias.fetchDoLink })
      return { tipo: 'link', pdf, link: link.trim() }
    } catch (erro) {
      if (!(erro instanceof FalhaNoDownload)) throw erro
      ;(dependencias.log ?? logPadrao)('link_falhou', { motivo: erro.motivo })
      const codigo =
        erro.motivo === 'link_invalido'
          ? 'link_invalido'
          : erro.motivo === 'grande'
            ? 'arquivo_grande'
            : 'link_inacessivel'
      return { tipo: 'erro', resposta: erroDaApi(codigo, erro.message) }
    }
  }

  return {
    tipo: 'erro',
    resposta: erroDaApi('pedido_invalido', 'Envie o PDF do edital ou o link dele.'),
  }
}

/** `POST /api/uploads`. */
export async function tratarUpload(
  requisicao: Request,
  sessao: SessaoDasRotas,
  dependencias: DependenciasDoUpload = {},
): Promise<Response> {
  const agora = dependencias.agora ?? (() => new Date())
  const log = dependencias.log ?? logPadrao
  const { usuarioId, ambiente } = sessao
  const { DB, ARQUIVOS } = ambiente

  if (!(await dentroDoLimite(ambiente.LIMITE_UPLOAD, dependencias.limite, `upload:${usuarioId}`))) {
    return erroDaApi('limite_de_taxa', MENSAGEM_DE_LIMITE)
  }
  const recebido = await lerPedido(requisicao, { ...dependencias, log })
  if (recebido.tipo === 'erro') return recebido.resposta

  const sha256 = await sha256DoConteudo(recebido.pdf)
  const repetida = await analiseDoPdfRepetido(DB, usuarioId, sha256, agora())
  if (repetida) {
    await rastrear(DB, 'upload_edital', { origem: recebido.tipo, repetido: true }, usuarioId)
    return json({ analiseId: repetida } satisfies UploadAceito, 200)
  }

  if (!(await consumirCota(DB, usuarioId, 'upload', agora()))) {
    return erroDaApi('cota_esgotada', 'Suas análises de edital deste período acabaram.', {
      cota: await cotaDoRecurso(DB, usuarioId, 'upload', agora()),
    })
  }

  let analiseId: string | null = null
  try {
    const chave = chaveDoPdf(sha256)
    if (!(await ARQUIVOS.head(chave))) {
      await ARQUIVOS.put(chave, recebido.pdf, {
        httpMetadata: { contentType: 'application/pdf' },
      })
    }
    const registrado = await registrarUpload(
      DB,
      usuarioId,
      {
        sha256,
        tipo: 'edital',
        urlOrigem: recebido.tipo === 'link' ? recebido.link : null,
        versaoPrompt: VERSAO_PROMPT,
      },
      agora(),
    )
    analiseId = registrado.analiseId
    await ambiente.FILA_ANALISE.send({
      imovelId: null,
      documentoIds: [registrado.documentoId],
      modo: 'imediato',
      usuarioId,
    })
  } catch (erro) {
    log('upload_falhou', { erro: mensagemDoErro(erro) })
    await devolverCota(DB, usuarioId, 'upload', agora())
    if (analiseId) await marcarAnaliseFalhou(DB, usuarioId, analiseId, 'upload: não enfileirou')
    return json(
      { erro: 'Não conseguimos receber o edital agora. Tente de novo em instantes.' },
      500,
    )
  }
  await rastrear(DB, 'upload_edital', { origem: recebido.tipo, repetido: false }, usuarioId)
  return json({ analiseId } satisfies UploadAceito, 202)
}

/** `GET /api/uploads`: os uploads do usuário, mais novo primeiro. */
export async function tratarUploads(
  _requisicao: Request,
  sessao: SessaoDasRotas,
): Promise<Response> {
  return json(await uploadsDoUsuario(sessao.ambiente.DB, sessao.usuarioId))
}

/** `GET /api/analises/:id`: a situação do upload, só para o dono (404 para os demais). */
export async function tratarSituacao(
  _requisicao: Request,
  sessao: SessaoDasRotas,
  analiseId: string,
): Promise<Response> {
  if (!ehIdCom('ana', analiseId)) return erroDaApi('nao_encontrado', MENSAGEM_NAO_ENCONTRADO)
  const situacao = await situacaoDoUpload(sessao.ambiente.DB, sessao.usuarioId, analiseId)
  if (!situacao) return erroDaApi('nao_encontrado', MENSAGEM_NAO_ENCONTRADO)
  return json(situacao)
}
