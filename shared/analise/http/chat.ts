// Rotas do chat F14 (contratos.md §7; analise.md §7; B6):
// - `GET  /api/imoveis/:id/chat` e `GET  /api/analises/:id/chat` → `ConversaDoChat` (`?antesDe=`);
// - `POST /api/imoveis/:id/chat` e `POST /api/analises/:id/chat` → stream NDJSON de `EventoDoChat`.
//
// Ordem do POST: limite de taxa → pergunta válida → alvo do usuário → documentos com texto → cota →
// stream. Erros antes do stream saem como `ErroDaApi`. A cota é gasta antes do modelo e devolvida se
// o stream falhar, se o modelo recusar ou se a pessoa fechar a conexão antes de o modelo terminar; a
// troca só é gravada no fim (`gravarTrocaDoChat`, pergunta e resposta juntas).
import type { CitacaoDoChat } from '../../contratos/chat'
import {
  alvoDoChatSchema,
  linhaDoEventoDoChat,
  perguntaDoChatSchema,
  TIPO_DO_STREAM_DO_CHAT,
  type AlvoDoChat,
  type EventoDoChat,
} from '../../contratos/chat'
import { textoDoDocumentoSchema } from '../../contratos/arquivos'
import {
  CorpoGrandeDemais,
  lerJsonComLimite,
  MENSAGEM_DE_CORPO_GRANDE,
} from '../../contratos/corpo-json'
import type { TipoDocumento } from '../../contratos/dominio'
import { ehIdCom } from '../../contratos/ids'
import { consumirCota, devolverCota } from '../../cotas'
import { contextoDoImovel, type CustoDeChamada } from '../../db/analises'
import {
  alvoDoChatExiste,
  documentosDoChat,
  gravarTrocaDoChat,
  mensagensDoChat,
} from '../../db/chat'
import { rastrear } from '../../rastreio'
import { FalhaNoChat, MENSAGENS_DO_HISTORICO, responderNoChat } from '../chat'
import { registrarCustos } from '../custos'
import { clientesDaIa } from '../ia'
import type { DocumentoDaAnalise } from '../pedidos'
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

export interface DependenciasDoChat {
  /** `fetch` das chamadas de IA (nos testes, o do simulador em memória). */
  fetchDaIa?: typeof fetch
  /** Teto em memória quando o binding `LIMITE_CHAT` não existe. */
  limite?: LimitadorEmMemoria
  agora?: () => Date
  log?: (evento: string, dados?: Record<string, unknown>) => void
}

const logPadrao = (evento: string, dados?: Record<string, unknown>) =>
  console.log(JSON.stringify({ modulo: 'chat', evento, ...dados }))

/** O alvo a partir do segmento da rota (`imoveis/:id` ou `analises/:id`); `null` se o id é inválido. */
export function alvoDaRota(tipo: AlvoDoChat['tipo'], id: string): AlvoDoChat | null {
  const lido = alvoDoChatSchema.safeParse(
    tipo === 'imovel' ? { tipo, imovelId: id } : { tipo, analiseId: id },
  )
  return lido.success ? lido.data : null
}

const naoEncontrado = () => erroDaApi('nao_encontrado', MENSAGEM_NAO_ENCONTRADO)

/** `GET …/chat`: a conversa (as mais novas, da mais antiga para a mais nova) e a cota. */
export async function tratarConversa(
  requisicao: Request,
  sessao: SessaoDasRotas,
  alvoBruto: { tipo: AlvoDoChat['tipo']; id: string },
  dependencias: Pick<DependenciasDoChat, 'agora'> = {},
): Promise<Response> {
  const alvo = alvoDaRota(alvoBruto.tipo, alvoBruto.id)
  if (!alvo) return naoEncontrado()
  const { DB } = sessao.ambiente
  const antesDe = new URL(requisicao.url).searchParams.get('antesDe')
  if (antesDe !== null && !ehIdCom('msg', antesDe)) {
    return erroDaApi('pedido_invalido', 'Página da conversa inválida.', {
      detalhes: { antesDe: 'id de mensagem inválido' },
    })
  }
  if (!(await alvoDoChatExiste(DB, sessao.usuarioId, alvo))) return naoEncontrado()
  const mensagens = await mensagensDoChat(DB, sessao.usuarioId, alvo, antesDe ? { antesDe } : {})
  const cota = await cotaDoRecurso(DB, sessao.usuarioId, 'chat', dependencias.agora?.())
  return json({ mensagens, cota })
}

/** Documentos com texto pronto, lidos do R2 (texto já mascarado). */
async function documentosComTexto(
  sessao: SessaoDasRotas,
  alvo: AlvoDoChat,
): Promise<DocumentoDaAnalise[] | null> {
  const { DB, ARQUIVOS } = sessao.ambiente
  const linhas = await documentosDoChat(DB, sessao.usuarioId, alvo)
  if (linhas === null) return null
  const documentos: DocumentoDaAnalise[] = []
  for (const linha of linhas) {
    if (linha.textoStatus !== 'pronto' || !linha.textoR2Key) continue
    const objeto = await ARQUIVOS.get(linha.textoR2Key)
    if (!objeto) continue
    const texto = textoDoDocumentoSchema.safeParse(await objeto.json())
    if (!texto.success) continue
    documentos.push({
      id: linha.id,
      tipo: linha.tipo as TipoDocumento,
      paginas: texto.data.paginas,
    })
  }
  return documentos
}

const MENSAGEM_DA_FALHA =
  'A resposta parou no meio. Sua pergunta não foi descontada: tente de novo em instantes.'
const MENSAGEM_DA_RECUSA =
  'Não conseguimos responder a essa pergunta. Ela não foi descontada: tente perguntar de outro jeito.'

/** `POST …/chat`: pergunta → stream NDJSON (`TIPO_DO_STREAM_DO_CHAT`). */
export async function tratarPergunta(
  requisicao: Request,
  sessao: SessaoDasRotas,
  alvoBruto: { tipo: AlvoDoChat['tipo']; id: string },
  dependencias: DependenciasDoChat = {},
): Promise<Response> {
  const agora = dependencias.agora ?? (() => new Date())
  const log = dependencias.log ?? logPadrao
  const { usuarioId, ambiente } = sessao
  const { DB } = ambiente

  const alvo = alvoDaRota(alvoBruto.tipo, alvoBruto.id)
  if (!alvo) return naoEncontrado()
  if (!(await dentroDoLimite(ambiente.LIMITE_CHAT, dependencias.limite, `chat:${usuarioId}`))) {
    return erroDaApi('limite_de_taxa', MENSAGEM_DE_LIMITE)
  }

  let corpo: unknown
  try {
    corpo = await lerJsonComLimite(requisicao)
  } catch (erro) {
    if (erro instanceof CorpoGrandeDemais) return json({ erro: MENSAGEM_DE_CORPO_GRANDE }, 413)
    return erroDaApi(
      'pedido_invalido',
      'Não entendemos o pedido. Recarregue a página e tente de novo.',
    )
  }
  const lido = perguntaDoChatSchema.safeParse(corpo)
  if (!lido.success) {
    const problema = lido.error.issues[0]
    return erroDaApi('pedido_invalido', problema?.message ?? 'Escreva a sua pergunta.', {
      detalhes: { [problema?.path.join('.') || 'pergunta']: problema?.message ?? 'inválida' },
    })
  }
  const pergunta = lido.data.pergunta

  const documentos = await documentosComTexto(sessao, alvo)
  if (documentos === null) return naoEncontrado()
  if (documentos.length === 0) {
    return erroDaApi(
      'sem_documentos',
      'Ainda não temos o texto dos documentos deste imóvel para responder. Tente mais tarde.',
    )
  }

  // A cota volta no mesmo período em que foi gasta (o stream pode virar o mês).
  const instanteDaCota = agora()
  if (!(await consumirCota(DB, usuarioId, 'chat', instanteDaCota))) {
    return erroDaApi('cota_esgotada', 'Suas perguntas deste período acabaram.', {
      cota: await cotaDoRecurso(DB, usuarioId, 'chat', agora()),
    })
  }

  const historico = await mensagensDoChat(DB, usuarioId, alvo, { limite: MENSAGENS_DO_HISTORICO })
  const contexto = alvo.tipo === 'imovel' ? await contextoDoImovel(DB, alvo.imovelId) : {}
  const ligacao =
    alvo.tipo === 'imovel'
      ? { imovelId: alvo.imovelId, analiseId: null }
      : { imovelId: null, analiseId: alvo.analiseId }

  const codificador = new TextEncoder()
  let cancelado = false
  const corpoDoStream = new ReadableStream<Uint8Array>({
    async start(controle) {
      const escrever = (evento: EventoDoChat) => {
        if (cancelado) return
        try {
          controle.enqueue(codificador.encode(linhaDoEventoDoChat(evento)))
        } catch {
          cancelado = true
        }
      }
      const custos: CustoDeChamada[] = []
      let devolver = true
      try {
        const ia = clientesDaIa(ambiente, dependencias.fetchDaIa)
        const gerador = responderNoChat(
          ia.anthropic,
          { documentos, contexto, historico, pergunta },
          { ...ligacao, aoCustar: (custo) => custos.push(custo) },
        )
        let passo = await gerador.next()
        while (!passo.done) {
          if (cancelado) {
            await gerador.return(undefined as never)
            break
          }
          escrever(passo.value)
          passo = await gerador.next()
        }
        // Desconectou no meio: nada gravado, cota devolvida. Se o modelo já terminou, a troca é
        // gravada e a cota fica gasta mesmo que a pessoa tenha fechado a conexão (a resposta
        // inteira já saiu; devolver aqui daria pergunta de graça a quem fecha antes do `fim`).
        if (!passo.done) {
          log('chat_cancelado', { alvo: alvo.tipo })
        } else if (passo.value.recusada) {
          log('chat_recusado', { alvo: alvo.tipo })
          escrever({ tipo: 'erro', codigo: 'recusado', erro: MENSAGEM_DA_RECUSA })
        } else {
          const resultado = passo.value
          // A cota (já gasta antes do modelo) vai no `fim`; lida antes de gravar para que uma falha
          // aqui não deixe a troca gravada com um evento de erro no lugar do `fim`.
          const cota = await cotaDoRecurso(DB, usuarioId, 'chat', instanteDaCota)
          const troca = await gravarTrocaDoChat(
            DB,
            usuarioId,
            alvo,
            {
              pergunta,
              resposta: {
                texto: resultado.texto,
                citacoes: resultado.citacoes satisfies CitacaoDoChat[],
                tokensEntrada: resultado.tokensEntrada,
                tokensSaida: resultado.tokensSaida,
              },
            },
            agora(),
          )
          if (!troca) {
            escrever({ tipo: 'erro', codigo: 'falhou', erro: MENSAGEM_DA_FALHA })
          } else {
            devolver = false
            escrever({
              tipo: 'fim',
              pergunta: troca.pergunta,
              resposta: troca.resposta,
              cota,
            })
            // Depois do `fim`, nada pode escrever erro no stream nem devolver a cota.
            await rastrear(
              DB,
              'chat_pergunta',
              {
                alvo: alvo.tipo,
                citacoes: resultado.citacoes.length,
                filtrada: resultado.filtrada,
              },
              usuarioId,
            ).catch((erro: unknown) => log('chat_rastreio_falhou', { erro: mensagemDoErro(erro) }))
          }
        }
      } catch (erro) {
        if (erro instanceof FalhaNoChat && erro.custo) custos.push(erro.custo)
        log('chat_falhou', { alvo: alvo.tipo, erro: mensagemDoErro(erro) })
        escrever({ tipo: 'erro', codigo: 'falhou', erro: MENSAGEM_DA_FALHA })
      }
      try {
        if (devolver) await devolverCota(DB, usuarioId, 'chat', instanteDaCota)
        await registrarCustos(ambiente, custos, agora())
      } catch (erro) {
        log('chat_pos_stream_falhou', { erro: mensagemDoErro(erro) })
      }
      if (!cancelado) controle.close()
    },
    cancel() {
      cancelado = true
    },
  })

  return new Response(corpoDoStream, {
    status: 200,
    headers: {
      'Content-Type': TIPO_DO_STREAM_DO_CHAT,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
