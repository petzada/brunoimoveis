// E-mails da conta (pedido #86; textos `conta_exclusao_pedida` e `conta_apagada` da G). Os dois vão
// pela fila `notificar`, com a trava de idempotência da tabela `notificacao` como os outros.
//
// - `conta_exclusao_pedida`: logo depois do `DELETE /api/conta`. Uma por pedido
//   (`conta_exclusao_pedida:<usuario>:<apagarEm>`): repetir o DELETE não reenvia; pedir de novo depois
//   de cancelar (outro `apagarEm`) avisa de novo.
// - `conta_apagada`: a manutenção enfileira ANTES de apagar a linha do usuário (depois disso o endereço
//   não existe em lugar nenhum) e com atraso; o consumidor só envia se a conta já tiver sumido
//   (`destinoAtualDoAlerta`): se a pessoa entrou de novo no meio e cancelou, nada sai. A linha de
//   `notificacao` fica com `destinoTipo = 'conta_apagada'` e o id antigo (sem e-mail nem nome).
import type { AmbienteComum } from '../contratos/ambiente'
import type { MensagemSaida } from '../contratos/portas'

/** Atraso do e-mail de conta apagada na fila: tempo de sobra para a exclusão terminar. */
export const ATRASO_DO_EMAIL_DE_CONTA_APAGADA_S = 120

export const DESTINO_DE_CONTA_APAGADA = 'conta_apagada'

export function mensagemDeContaApagada(entrada: { usuarioId: string; email: string }): {
  mensagem: MensagemSaida
  atrasoS: number
} {
  return {
    mensagem: {
      destino: entrada.email,
      modelo: 'conta_apagada',
      dados: { destinoTipo: DESTINO_DE_CONTA_APAGADA, destinoId: entrada.usuarioId },
      chaveIdempotencia: `conta_apagada:${entrada.usuarioId}`,
    },
    atrasoS: ATRASO_DO_EMAIL_DE_CONTA_APAGADA_S,
  }
}

export function mensagemDeExclusaoPedida(entrada: {
  usuarioId: string
  email: string
  apagarEm: string
}): MensagemSaida {
  return {
    destino: entrada.email,
    modelo: 'conta_exclusao_pedida',
    dados: { destinoTipo: 'usuario', destinoId: entrada.usuarioId, apagarEm: entrada.apagarEm },
    chaveIdempotencia: `conta_exclusao_pedida:${entrada.usuarioId}:${entrada.apagarEm}`,
  }
}

/**
 * Põe na fila o aviso de exclusão pedida. Melhor esforço: a conta já está marcada e as sessões
 * caíram; a fila fora não muda a resposta do `DELETE` (registra no log, sem o endereço).
 */
export async function avisarExclusaoPedida(
  ambiente: Pick<AmbienteComum, 'FILA_NOTIFICAR'>,
  entrada: { usuarioId: string; email: string; apagarEm: string },
): Promise<boolean> {
  try {
    await ambiente.FILA_NOTIFICAR.send(mensagemDeExclusaoPedida(entrada))
    return true
  } catch (erro) {
    console.error('conta: aviso de exclusão pedida não entrou na fila', {
      erro: erro instanceof Error ? erro.message.slice(0, 200) : 'erro',
    })
    return false
  }
}
