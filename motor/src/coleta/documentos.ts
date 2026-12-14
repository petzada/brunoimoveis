// Job da fila `documentos` (coleta.md §6; contratos.md §5): baixa o PDF de um documento do imóvel
// (A2: a matrícula da Caixa), grava em `pdfs/{sha256}.pdf` e em `documento` + `imovel_documento`, e
// pede a `analise` quando o imóvel tem todos os documentos esperados (uma vez por conjunto).
//
// Coleta ética (coleta.md §1): robots.txt respeitado, 1 req/s por domínio também entre mensagens
// (o `fetch` e o robots ficam no isolate; o consumidor roda com `max_concurrency: 1`), flag
// `coletor_{fonte}` desligada = nenhuma requisição, e bloqueio (302 → perfdrive, 403, captcha) para a
// fonte, desliga a flag e alerta a equipe, sem nova tentativa.
import { eq } from 'drizzle-orm'
import { alertarEquipe } from '../../../shared/alertas-equipe'
import {
  baixarPdf,
  guardarPdf,
  pedirAnaliseSeCompleta,
  type PedidoDeAnalise,
} from '../../../shared/coleta/documentos'
import { criarFetchDaColeta } from '../../../shared/coleta/rede'
import {
  criarLeitorDeRobots,
  permitidoPeloRobots,
  type LeitorDeRobots,
} from '../../../shared/coleta/robots'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import { FONTES_COLETADAS, type FonteColetada } from '../../../shared/contratos/dominio'
import type { MensagensDasFilas } from '../../../shared/contratos/filas'
import { BloqueioDetectado } from '../../../shared/contratos/portas'
import {
  documentosDoImovel,
  gravarDocumento,
  ligarDocumentoAoImovel,
} from '../../../shared/db/documentos'
import { global } from '../../../shared/db/dono'
import { imovel } from '../../../shared/db/schema'
import { flagLigada, gravarFlag } from '../../../shared/flags'
import { coletaForaDaNuvem } from './coleta'

export type AmbienteDosDocumentos = Pick<
  AmbienteDoMotor,
  | 'DB'
  | 'ARQUIVOS'
  | 'FILA_ANALISE'
  | 'COLETA_FORA_DA_NUVEM'
  | 'TELEGRAM_BOT_TOKEN'
  | 'TELEGRAM_CHAT_ID'
  | 'TELEGRAM_BASE_URL'
>

/** Quem desliga a flag do coletor ao detectar bloqueio nesta fila (`flag.atualizado_por`). */
export const POR_BLOQUEIO_DOCUMENTOS = 'motor:documentos (bloqueio detectado)'

/** robots.txt relido a cada 6 h no mesmo isolate. */
const VALIDADE_DO_ROBOTS_MS = 6 * 60 * 60 * 1000

// Um por isolate: o limite de taxa vale entre as mensagens, não só dentro de uma.
const fetchDoIsolate = criarFetchDaColeta()
const robotsDoIsolate = criarLeitorDeRobots({ validadeMs: VALIDADE_DO_ROBOTS_MS })

export interface DependenciasDosDocumentos {
  ambiente: AmbienteDosDocumentos
  /** `fetch` da coleta; os testes passam um com a rede simulada. */
  buscar?: (url: string, init?: RequestInit) => Promise<Response>
  robots?: LeitorDeRobots
  agora?: () => Date
  log?: (evento: string, dados?: Record<string, unknown>) => void
}

export type ResultadoDoDocumento =
  | {
      situacao: 'imovel_inexistente' | 'imovel_encerrado' | 'coletor_desligado' | 'fora_da_nuvem'
    }
  | {
      situacao: 'robots_nao_permite' | 'bloqueada' | 'indisponivel'
      motivo: string
      analise?: PedidoDeAnalise
    }
  | { situacao: 'ja_existia' | 'gravado'; documentoId: string; analise: PedidoDeAnalise }

const logPadrao: NonNullable<DependenciasDosDocumentos['log']> = (evento, dados) =>
  console.log(JSON.stringify({ modulo: 'coleta', fila: 'documentos', evento, ...dados }))

/** Trata uma mensagem da fila `documentos`. Idempotente; lança só o que deve voltar para a fila. */
export async function consumirDocumento(
  mensagem: MensagensDasFilas['documentos'],
  dependencias: DependenciasDosDocumentos,
): Promise<ResultadoDoDocumento> {
  const { ambiente } = dependencias
  const buscar = dependencias.buscar ?? fetchDoIsolate
  const robots = dependencias.robots ?? robotsDoIsolate
  const agora = dependencias.agora ?? (() => new Date())
  const log = dependencias.log ?? logPadrao
  const { imovelId, tipo, url } = mensagem

  const linha = await global(ambiente.DB).primeiro(imovel, eq(imovel.id, imovelId))
  if (!linha) {
    log('documento_imovel_inexistente', { imovelId })
    return { situacao: 'imovel_inexistente' }
  }
  if (linha.status === 'encerrado') return { situacao: 'imovel_encerrado' }
  const fonte = linha.fonteId as FonteColetada
  if (coletaForaDaNuvem(ambiente, fonte)) {
    // A máquina do fundador baixa os documentos desta fonte; a próxima coleta dela enfileira o que
    // faltar.
    log('documento_fora_da_nuvem', { imovelId, fonte })
    return { situacao: 'fora_da_nuvem' }
  }
  if (
    !(FONTES_COLETADAS as readonly string[]).includes(fonte) ||
    !(await flagLigada(ambiente.DB, `coletor_${fonte}`))
  ) {
    // A coleta da fonte está parada (bloqueio ou decisão da equipe): nenhuma requisição. A próxima
    // coleta enfileira de novo o que faltar.
    log('documento_coletor_desligado', { imovelId, fonte })
    return { situacao: 'coletor_desligado' }
  }

  const pedirAnalise = (matriculaIndisponivel = false) =>
    pedirAnaliseSeCompleta(ambiente.DB, ambiente.FILA_ANALISE, imovelId, {
      agora: agora(),
      matriculaIndisponivel,
    })

  const existente = (await documentosDoImovel(ambiente.DB, imovelId)).find(
    (doc) => doc.papel === tipo && doc.documento.urlOrigem === url,
  )
  if (existente) {
    // Mensagem repetida (ou a anterior caiu entre a ligação e o pedido de análise).
    return {
      situacao: 'ja_existia',
      documentoId: existente.documento.id,
      analise: await pedirAnalise(),
    }
  }

  const caminho = new URL(url).pathname
  try {
    const regras = await robots(buscar, url)
    if (!permitidoPeloRobots(regras, caminho)) {
      log('documento_robots_nao_permite', { imovelId, caminho })
      return { situacao: 'robots_nao_permite', motivo: `robots.txt não permite ${caminho}` }
    }
    const baixado = await baixarPdf(buscar, url)
    if (baixado.situacao === 'indisponivel') {
      log('documento_indisponivel', { imovelId, tipo, motivo: baixado.motivo })
      return {
        situacao: 'indisponivel',
        motivo: baixado.motivo,
        analise: await pedirAnalise(tipo === 'matricula'),
      }
    }
    await guardarPdf(ambiente.ARQUIVOS, baixado.sha256, baixado.bytes)
    const { documento } = await gravarDocumento(ambiente.DB, null, {
      tipo,
      origem: 'coleta',
      urlOrigem: url,
      sha256: baixado.sha256,
    })
    await ligarDocumentoAoImovel(ambiente.DB, { imovelId, documentoId: documento.id, papel: tipo })
    log('documento_gravado', { imovelId, tipo, documentoId: documento.id })
    return { situacao: 'gravado', documentoId: documento.id, analise: await pedirAnalise() }
  } catch (erro) {
    if (!(erro instanceof BloqueioDetectado)) throw erro
    // Nunca insistir (coleta.md §1, item 2): para a fonte, desliga a flag e alerta.
    await gravarFlag(ambiente.DB, `coletor_${fonte}`, { ligada: false }, POR_BLOQUEIO_DOCUMENTOS)
    await alertarEquipe(
      'coletor_bloqueado',
      {
        fonte,
        motivo: erro.message,
        acao: `fila documentos parada e flag coletor_${fonte} desligada. Religar à mão no painel.`,
      },
      ambiente,
    )
    log('documento_bloqueado', { imovelId, fonte, motivo: erro.message })
    return { situacao: 'bloqueada', motivo: erro.message }
  }
}
