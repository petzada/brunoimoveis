// Lista de espera (frente H, H4; notificacoes.md §4, D30). A rota `POST /api/lista-espera` chama
// `inscreverNaListaDeEspera`; o limite de taxa por IP fica na rota.
//
// - E-mail em minúsculas e validado; dedupe pelo e-mail (repetir devolve a data da primeira vez).
// - Grava a versão e a data do aceite LGPD.
// - Só na primeira inscrição: põe na fila `notificar` o e-mail `lista_espera` e registra o evento
//   anônimo `lista_espera_inscrito` (sem o e-mail nas props).
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { AmbienteComum } from '../contratos/ambiente'
import { novoId } from '../contratos/ids'
import type { MensagemSaida } from '../contratos/portas'
import { global } from '../db/dono'
import { listaEspera } from '../db/schema'
import { rastrear } from '../rastreio'

/** E-mail como a lista guarda: sem espaços nas pontas e em minúsculas. */
export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase()
}

export const emailSchema = z
  .string({ error: 'Informe o e-mail.' })
  .transform(normalizarEmail)
  .pipe(z.email({ error: 'E-mail inválido.' }).max(254, { error: 'E-mail longo demais.' }))

/** Corpo do `POST /api/lista-espera` (contratos.md §7). */
export const inscricaoSchema = z.object({
  email: emailSchema,
  /**
   * Versão do texto de privacidade aceito. A web manda `VERSAO_ACEITE_LISTA` (shared/contratos/aceite);
   * versões antigas continuam aceitas (página em cache), por isso o schema não exige a atual.
   */
  aceiteVersao: z
    .string({ error: 'Falta a versão do aceite.' })
    .trim()
    .min(1, { error: 'Falta a versão do aceite.' })
    .max(40, { error: 'Versão do aceite longa demais.' }),
})
export type Inscricao = z.input<typeof inscricaoSchema>

export interface ResultadoDaInscricao {
  /** `false` quando o e-mail já estava na lista (nada foi gravado nem enviado de novo). */
  criado: boolean
  /** ISO da inscrição (a primeira, se repetida). */
  desde: string
}

/** Mensagem da fila `notificar` com a confirmação da lista de espera. */
export function mensagemDaListaDeEspera(linha: {
  id: string
  email: string
  criadoEm: string
}): MensagemSaida {
  return {
    destino: linha.email,
    modelo: 'lista_espera',
    dados: { destinoTipo: 'lista_espera', destinoId: linha.id, desde: linha.criadoEm },
    chaveIdempotencia: `lista_espera:${linha.id}`,
  }
}

/**
 * Inscreve o e-mail. Entrada inválida lança `z.ZodError` (a rota responde 400). Repetir o e-mail
 * (com qualquer caixa) devolve `{ criado: false, desde }` sem gravar nem enviar nada.
 */
export async function inscreverNaListaDeEspera(
  ambiente: Pick<AmbienteComum, 'DB' | 'FILA_NOTIFICAR'>,
  entrada: Inscricao,
  agora: Date = new Date(),
): Promise<ResultadoDaInscricao> {
  const { email, aceiteVersao } = inscricaoSchema.parse(entrada)
  const banco = global(ambiente.DB)
  const instante = agora.toISOString()
  const [criada] = await banco
    .inserir(listaEspera, {
      id: novoId('lst', agora.getTime()),
      email,
      aceiteVersao,
      aceiteEm: instante,
      criadoEm: instante,
    })
    .onConflictDoNothing()
    .returning()

  if (!criada) {
    const existente = await banco.primeiro(listaEspera, eq(listaEspera.email, email))
    if (!existente) throw new Error('lista de espera: inscrição sumiu durante a gravação')
    return { criado: false, desde: existente.criadoEm }
  }

  try {
    await ambiente.FILA_NOTIFICAR.send(mensagemDaListaDeEspera(criada))
  } catch (erro) {
    // Sem a confirmação na fila, a inscrição volta atrás: a pessoa tenta de novo e recebe o e-mail.
    await banco.apagar(listaEspera, eq(listaEspera.id, criada.id))
    throw erro
  }
  await rastrear(ambiente.DB, 'lista_espera_inscrito', undefined)
  return { criado: true, desde: criada.criadoEm }
}
