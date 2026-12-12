// Convites do beta (frente H, H4; notificacoes.md §4, D30). `convidar(email)` cria a linha em
// `convite`, marca a inscrição da lista de espera como convidada e põe na fila `notificar` o e-mail
// `convite`. O painel (I3) chama pela rota `/api/interno/convites`. A trava de convite no cadastro é
// do T0 (`shared/auth`): ela procura o convite pelo e-mail em minúsculas, como gravado aqui.
import { and, eq, isNull } from 'drizzle-orm'
import type { AmbienteComum } from '../contratos/ambiente'
import { novoId } from '../contratos/ids'
import type { MensagemSaida } from '../contratos/portas'
import { global } from '../db/dono'
import { convite, listaEspera } from '../db/schema'
import { emailSchema } from './lista-espera'

export interface ResultadoDoConvite {
  conviteId: string
  /** O e-mail já tinha convite: nada foi criado nem enviado de novo. */
  jaConvidado: boolean
}

/** Mensagem da fila `notificar` com o convite. */
export function mensagemDoConvite(linha: { id: string; email: string }): MensagemSaida {
  return {
    destino: linha.email,
    modelo: 'convite',
    dados: { destinoTipo: 'convite', destinoId: linha.id },
    chaveIdempotencia: `convite:${linha.id}`,
  }
}

/**
 * Convida o e-mail (normalizado para minúsculas). E-mail inválido lança `z.ZodError`. Convidar de
 * novo quem já tem convite devolve `jaConvidado: true` e não reenvia. O convite não expira.
 */
export async function convidar(
  email: string,
  ambiente: Pick<AmbienteComum, 'DB' | 'FILA_NOTIFICAR'>,
  convidadoPor?: string,
  agora: Date = new Date(),
): Promise<ResultadoDoConvite> {
  const normalizado = emailSchema.parse(email)
  const banco = global(ambiente.DB)
  const [criado] = await banco
    .inserir(convite, {
      id: novoId('cnv', agora.getTime()),
      email: normalizado,
      criadoPor: convidadoPor ?? null,
    })
    .onConflictDoNothing()
    .returning()

  if (!criado) {
    const existente = await banco.primeiro(convite, eq(convite.email, normalizado))
    if (!existente) throw new Error('convite: linha sumiu durante a gravação')
    return { conviteId: existente.id, jaConvidado: true }
  }

  try {
    await ambiente.FILA_NOTIFICAR.send(mensagemDoConvite({ id: criado.id, email: normalizado }))
  } catch (erro) {
    // Sem o e-mail na fila, o convite volta atrás para poder ser feito de novo.
    await banco.apagar(convite, eq(convite.id, criado.id))
    throw erro
  }
  await banco.atualizar(
    listaEspera,
    { convidadoEm: agora.toISOString() },
    and(eq(listaEspera.email, normalizado), isNull(listaEspera.convidadoEm))!,
  )
  return { conviteId: criado.id, jaConvidado: false }
}
