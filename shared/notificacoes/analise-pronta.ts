// Aviso de "leitura do edital pronta" (F8; notificacoes.md §3, modelo `analise_pronta`). Quem conclui
// a análise de um upload (frente B, fila `analise` em modo `imediato`) põe esta mensagem na fila
// `notificar`. Uma por análise (`analise_pronta:<id>`): reprocessar não reenvia. Não é alerta: sai
// mesmo com os alertas por e-mail desligados (foi a pessoa que pediu a leitura).
import type { AmbienteComum } from '../contratos/ambiente'
import type { MensagemSaida } from '../contratos/portas'
import { emailParaAlerta } from '../db/notificacoes'

export function mensagemDeAnalisePronta(entrada: {
  usuarioId: string
  email: string
  analiseId: string
  /** Quando o edital foi enviado (`analise.criada_em`), para a frase "que você enviou em …". */
  enviadoEm?: string
}): MensagemSaida {
  return {
    destino: entrada.email,
    modelo: 'analise_pronta',
    dados: {
      destinoTipo: 'usuario',
      destinoId: entrada.usuarioId,
      analiseId: entrada.analiseId,
      ...(entrada.enviadoEm ? { enviadoEm: entrada.enviadoEm } : {}),
    },
    chaveIdempotencia: `analise_pronta:${entrada.analiseId}`,
  }
}

/**
 * Põe o aviso na fila para o dono da análise. Conta inexistente ou marcada para exclusão: não avisa.
 * Devolve se enfileirou.
 */
export async function avisarAnalisePronta(
  ambiente: Pick<AmbienteComum, 'DB' | 'FILA_NOTIFICAR'>,
  usuarioId: string,
  analiseId: string,
  enviadoEm?: string,
): Promise<boolean> {
  const email = await emailParaAlerta(ambiente.DB, usuarioId)
  if (!email) return false
  await ambiente.FILA_NOTIFICAR.send(
    mensagemDeAnalisePronta({ usuarioId, email, analiseId, enviadoEm }),
  )
  return true
}
