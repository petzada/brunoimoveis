// `POST /api/lista-espera` (frente H, H4; contratos.md §7, notificacoes.md §4). Separado da rota
// para testar no runtime dos Workers sem o contexto do OpenNext.
//
// Corpo: `{ email, aceiteVersao }`. Respostas (JSON, sem cache):
// - 201 `{ criado: true, desde }`: entrou agora (a confirmação vai por e-mail).
// - 200 `{ criado: false, desde }`: já estava na lista desde `desde` (ISO).
// - 400 `{ erro, campo? }`: corpo que não é JSON, e-mail inválido ou sem a versão do aceite.
// - 403 `{ erro }`: pedido de outra origem.
// - 429 `{ erro }`: mais de 5 pedidos por minuto do mesmo IP.
import type { AmbienteDaWeb } from '@shared/contratos/ambiente'
import {
  CorpoGrandeDemais,
  lerJsonComLimite,
  MENSAGEM_DE_CORPO_GRANDE,
} from '@shared/contratos/corpo-json'
import { inscreverNaListaDeEspera } from '@shared/notificacoes/lista-espera'
import { limitador, type Limitador } from '@/lib/limite'
import { recusaDeOutraOrigem } from '@/lib/mesma-origem'
import { z } from 'zod'

export type AmbienteDaListaDeEspera = Pick<
  AmbienteDaWeb,
  'DB' | 'FILA_NOTIFICAR' | 'URL_BASE' | 'LIMITE_LISTA_ESPERA'
>

/** 5 por minuto por IP (operacao.md §5). Vale quando o binding `LIMITE_LISTA_ESPERA` não existe. */
export const MAXIMO_POR_MINUTO = 5
const limiteEmMemoria = limitador(MAXIMO_POR_MINUTO, 60_000)

const SEM_CACHE = { 'Cache-Control': 'no-store' }

function responder(corpo: unknown, status: number): Response {
  return Response.json(corpo, { status, headers: SEM_CACHE })
}

async function dentroDoLimite(
  requisicao: Request,
  ambiente: AmbienteDaListaDeEspera,
  emMemoria: Limitador,
): Promise<boolean> {
  const ip = requisicao.headers.get('cf-connecting-ip') ?? 'local'
  const chave = `lista-espera:${ip}`
  if (ambiente.LIMITE_LISTA_ESPERA) {
    return (await ambiente.LIMITE_LISTA_ESPERA.limit({ key: chave })).success
  }
  return emMemoria.permitir(chave)
}

export async function tratarListaDeEspera(
  requisicao: Request,
  ambiente: AmbienteDaListaDeEspera,
  opcoes: { limite?: Limitador; agora?: Date } = {},
): Promise<Response> {
  const recusa = recusaDeOutraOrigem(requisicao, ambiente.URL_BASE)
  if (recusa) return recusa

  if (!(await dentroDoLimite(requisicao, ambiente, opcoes.limite ?? limiteEmMemoria))) {
    return responder({ erro: 'Muitas tentativas. Espere um minuto e tente de novo.' }, 429)
  }

  let corpo: unknown
  try {
    corpo = await lerJsonComLimite(requisicao)
  } catch (erro) {
    if (erro instanceof CorpoGrandeDemais) return responder({ erro: MENSAGEM_DE_CORPO_GRANDE }, 413)
    return responder({ erro: 'Pedido inválido.' }, 400)
  }

  try {
    const resultado = await inscreverNaListaDeEspera(
      ambiente,
      corpo as Parameters<typeof inscreverNaListaDeEspera>[1],
      opcoes.agora,
    )
    return responder(resultado, resultado.criado ? 201 : 200)
  } catch (erro) {
    if (erro instanceof z.ZodError) {
      const problema = erro.issues[0]
      const campo = typeof problema?.path[0] === 'string' ? problema.path[0] : undefined
      return responder({ erro: problema?.message ?? 'Pedido inválido.', campo }, 400)
    }
    throw erro
  }
}
