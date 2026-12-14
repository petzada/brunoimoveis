// Envio das mensagens da fila `notificar` (contratos.md §3 e §5): um `Notifier` de e-mail sobre o
// provedor do T0 (MillionSend; local e testes, o simulador) e a trava de idempotência na tabela
// `notificacao` (único por `chave_idempotencia`). Reprocessar a mesma mensagem nunca manda de novo
// o que já saiu (notificacoes.md §6); se a entrega anterior caiu no meio do envio, o provedor recebe
// a mesma `Idempotency-Key` e também não duplica.
//
// Convenção de `MensagemSaida.dados`: `destinoTipo` (`usuario`/`lead`/`lista_espera`/`convite`/
// `conta_apagada`) e
// `destinoId` dizem a quem a mensagem se refere, para a linha de `notificacao`. O resto dos dados é
// do modelo.
import { eq } from 'drizzle-orm'
import type { AmbienteComum } from '../contratos/ambiente'
import { ErroDoEmail } from '../contratos/email'
import { novoId } from '../contratos/ids'
import type { MensagemSaida, Notifier } from '../contratos/portas'
import { global } from '../db/dono'
import { notificacao } from '../db/schema'
import { provedorDeEmailDoAmbiente } from '../email'
import { montarEmail } from '../email/modelos'
import { EMAIL_DE_CONTATO } from '../contratos/legal'

type AmbienteDoEnvio = Pick<
  AmbienteComum,
  'DB' | 'URL_BASE' | 'MILLIONSEND_API_KEY' | 'EMAIL_REMETENTE' | 'MILLIONSEND_BASE_URL'
>

export interface OpcoesDoEnvio {
  /** `fetch` do provedor (testes usam um simulado; nenhum teste chama a MillionSend). */
  fetch?: typeof fetch
}

/**
 * `Notifier` de e-mail. Destinatário na lista de supressão do provedor volta como `suprimido`; os
 * demais erros do provedor são lançados (`ErroDoEmail`), para a fila tentar de novo.
 */
export function notifierDeEmail(ambiente: AmbienteDoEnvio, opcoes: OpcoesDoEnvio = {}): Notifier {
  return {
    canal: 'email',
    async enviar(msg) {
      const email = await montarEmail(msg.modelo, msg.dados, {
        urlBase: ambiente.URL_BASE,
        // Contato e encarregado (textos legais; decisão do fundador, 14/12/2026).
        emailContato: EMAIL_DE_CONTATO,
      })
      const provedor = provedorDeEmailDoAmbiente(ambiente, { fetch: opcoes.fetch })
      try {
        const { idNoProvedor } = await provedor.enviar({
          para: msg.destino,
          assunto: email.assunto,
          texto: email.texto,
          html: email.html,
          chaveDeIdempotencia: msg.chaveIdempotencia,
          ...(email.cabecalhos ? { cabecalhos: email.cabecalhos } : {}),
        })
        return { id: idNoProvedor ?? msg.chaveIdempotencia, status: 'enviado' }
      } catch (erro) {
        if (erro instanceof ErroDoEmail && erro.codigo === 'suprimido') {
          return { id: msg.chaveIdempotencia, status: 'suprimido' }
        }
        throw erro
      }
    },
  }
}

function canalDoDestino(destino: string): 'email' | 'whatsapp' {
  return destino.includes('@') ? 'email' : 'whatsapp'
}

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() ? valor : null
}

export type ResultadoDoEnvio = 'enviado' | 'suprimido' | 'repetido'

/**
 * Envia a mensagem uma vez por `chaveIdempotencia`. Já enviada (ou suprimida) antes: não faz nada e
 * devolve `repetido`. Falha: grava `falhou` com o erro e lança (a fila tenta de novo e, persistindo,
 * manda para a DLQ, que alerta a equipe).
 */
export async function enviarNotificacao(
  ambiente: AmbienteDoEnvio,
  msg: MensagemSaida,
  opcoes: OpcoesDoEnvio & { notifier?: Notifier } = {},
): Promise<ResultadoDoEnvio> {
  const canal = canalDoDestino(msg.destino)
  if (canal === 'whatsapp') {
    // WhatsApp é M1 (notificacoes.md §5): sem Notifier ainda.
    throw new Error('notificação por WhatsApp ainda não existe (M1)')
  }
  const banco = global(ambiente.DB)
  await banco
    .inserir(notificacao, {
      id: novoId('ntf'),
      destinoTipo: texto(msg.dados.destinoTipo) ?? 'desconhecido',
      destinoId: texto(msg.dados.destinoId) ?? msg.chaveIdempotencia,
      canal,
      modelo: msg.modelo,
      chaveIdempotencia: msg.chaveIdempotencia,
      status: 'pendente',
    })
    .onConflictDoNothing()
  const linha = await banco.primeiro(
    notificacao,
    eq(notificacao.chaveIdempotencia, msg.chaveIdempotencia),
  )
  if (linha && (linha.status === 'enviado' || linha.status === 'suprimido')) return 'repetido'

  const notifier = opcoes.notifier ?? notifierDeEmail(ambiente, opcoes)
  try {
    const { status } = await notifier.enviar(msg)
    if (status === 'falhou') throw new Error('o provedor não enviou')
    await banco.atualizar(
      notificacao,
      { status, enviadoEm: new Date().toISOString(), erro: null },
      eq(notificacao.chaveIdempotencia, msg.chaveIdempotencia),
    )
    return status
  } catch (erro) {
    await banco.atualizar(
      notificacao,
      {
        status: 'falhou',
        erro: (erro instanceof Error ? erro.message : String(erro)).slice(0, 500),
      },
      eq(notificacao.chaveIdempotencia, msg.chaveIdempotencia),
    )
    throw erro
  }
}
