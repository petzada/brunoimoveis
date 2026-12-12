// Frente H (notificacoes.md §4). Stub do T0: a frente H troca o corpo sem mudar a assinatura.
// `convidar(email)` cria a linha em `convite` e envia o e-mail `convite`. O painel (I3) chama pela
// rota `/api/interno/convites`. A trava de convite no cadastro é do T0 (src/lib/auth).
import type { AmbienteComum } from '../contratos/ambiente'

export interface ResultadoDoConvite {
  conviteId: string
  /** O e-mail já tinha convite: nada foi criado nem enviado de novo. */
  jaConvidado: boolean
}

export async function convidar(
  _email: string,
  _ambiente: AmbienteComum,
  _convidadoPor?: string,
): Promise<ResultadoDoConvite> {
  throw new Error('não implementado')
}
