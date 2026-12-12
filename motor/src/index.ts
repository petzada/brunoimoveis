// Worker `leiloes-motor`: cron único (dispatcher por minuto) e consumidor das filas (contratos.md
// §5). Aqui só há despacho; a lógica fica nos módulos das frentes (ver `registro.ts`).
// Arquivo serial: só o T0/Z altera.
import type {
  ExecutionContext,
  Message,
  MessageBatch,
  ScheduledController,
} from '@cloudflare/workers-types'
import { alertarEquipe } from '../../shared/alertas-equipe'
import type { AmbienteDoMotor } from '../../shared/contratos/ambiente'
import {
  SCHEMAS_DAS_FILAS,
  atrasoDaNovaTentativa,
  filaDeMortas,
  filaPeloNomeNaCloudflare,
  type NomeDaFila,
} from '../../shared/contratos/filas'
import { novoId } from '../../shared/contratos/ids'
import { global } from '../../shared/db/dono'
import { respostaDeSaude } from '../../shared/db/saude'
import { mensagemMorta } from '../../shared/db/schema'
import { enviarErroAoSentry } from '../../shared/sentry/envelope'
import type { ContextoDoMotor } from './modulo'
import { CONSUMIDORES, MODULOS, rotinasDoMinuto } from './registro'

function texto(erro: unknown): string {
  return (erro instanceof Error ? erro.message : String(erro)).slice(0, 500)
}

/** Relata ao Sentry (quando há SENTRY_DSN). Nunca lança nem segura o motor. */
function relatar(
  ambiente: AmbienteDoMotor,
  execucao: ExecutionContext,
  erro: unknown,
  etiquetas: Record<string, string>,
): void {
  const falha = erro instanceof Error ? erro : new Error(String(erro))
  execucao.waitUntil(
    enviarErroAoSentry(
      ambiente.SENTRY_DSN,
      {
        tipo: falha.name,
        mensagem: falha.message,
        pilha: falha.stack,
        origem: 'servidor',
        worker: 'leiloes-motor',
        etiquetas,
      },
      { release: ambiente.COMMIT, ambiente: ambiente.AMBIENTE },
    ),
  )
}

/** Roda as rotinas do minuto, uma de cada vez. Erro de uma não impede as outras. */
export async function rodarRotinas(
  agendadoPara: number,
  ambiente: AmbienteDoMotor,
  execucao: ExecutionContext,
): Promise<void> {
  for (const { modulo: nome } of rotinasDoMinuto(agendadoPara)) {
    const rotina = MODULOS[nome].rotina
    if (!rotina) continue
    try {
      await rotina({ ambiente, execucao, agora: Date.now(), agendadoPara })
    } catch (falha) {
      console.error('rotina falhou', { modulo: nome, erro: texto(falha) })
      relatar(ambiente, execucao, falha, { modulo: nome, gatilho: 'rotina' })
    }
  }
}

/** Grava a mensagem morta e alerta a equipe. */
async function registrarMorta(
  fila: NomeDaFila,
  mensagem: Message<unknown>,
  erro: string | null,
  ambiente: AmbienteDoMotor,
): Promise<void> {
  await global(ambiente.DB).inserir(mensagemMorta, {
    id: novoId('mrt'),
    fila,
    corpo: mensagem.body ?? null,
    tentativas: mensagem.attempts,
    erro,
  })
  await alertarEquipe(
    'dlq',
    { fila: filaDeMortas(fila), mensagem: mensagem.id, tentativas: mensagem.attempts, erro },
    ambiente,
  )
}

export async function consumirLote(
  lote: MessageBatch<unknown>,
  ambiente: AmbienteDoMotor,
  execucao: ExecutionContext,
): Promise<void> {
  const destino = filaPeloNomeNaCloudflare(lote.queue)
  if (!destino) {
    console.error('fila desconhecida', { fila: lote.queue })
    lote.ackAll()
    return
  }
  const { fila, morta } = destino

  for (const mensagem of lote.messages) {
    if (morta) {
      try {
        await registrarMorta(fila, mensagem, 'esgotou as tentativas', ambiente)
        mensagem.ack()
      } catch (falha) {
        console.error('não foi possível registrar a mensagem morta', { fila, erro: texto(falha) })
        mensagem.retry({ delaySeconds: 60 })
      }
      continue
    }

    const validada = SCHEMAS_DAS_FILAS[fila].safeParse(mensagem.body)
    if (!validada.success) {
      // Mensagem fora do contrato: repetir não resolve. Vai direto para as mortas.
      console.error('mensagem fora do contrato', { fila, id: mensagem.id })
      try {
        await registrarMorta(fila, mensagem, 'fora do contrato', ambiente)
        mensagem.ack()
      } catch {
        mensagem.retry({ delaySeconds: 60 })
      }
      continue
    }

    const nome = CONSUMIDORES[fila]
    const consumir = MODULOS[nome].consumir
    if (!consumir) {
      console.error('fila sem consumidor', { fila, modulo: nome })
      mensagem.ack()
      continue
    }
    const contexto: ContextoDoMotor = { ambiente, execucao, agora: Date.now() }
    try {
      await consumir(fila, validada.data as never, contexto, {
        id: mensagem.id,
        tentativa: mensagem.attempts,
      })
      mensagem.ack()
    } catch (falha) {
      console.error('mensagem falhou', {
        fila,
        modulo: nome,
        tentativa: mensagem.attempts,
        erro: texto(falha),
      })
      relatar(ambiente, execucao, falha, { modulo: nome, fila, gatilho: 'fila' })
      mensagem.retry({ delaySeconds: atrasoDaNovaTentativa(mensagem.attempts) })
    }
  }
}

const motor = {
  async fetch(requisicao: Request, ambiente: AmbienteDoMotor): Promise<Response> {
    const { pathname } = new URL(requisicao.url)
    if (pathname === '/saude') return respostaDeSaude(ambiente)
    return new Response('não encontrado', { status: 404 })
  },

  async scheduled(
    gatilho: ScheduledController,
    ambiente: AmbienteDoMotor,
    execucao: ExecutionContext,
  ): Promise<void> {
    await rodarRotinas(gatilho.scheduledTime, ambiente, execucao)
  },

  async queue(
    lote: MessageBatch<unknown>,
    ambiente: AmbienteDoMotor,
    execucao: ExecutionContext,
  ): Promise<void> {
    await consumirLote(lote, ambiente, execucao)
  },
}

export default motor
