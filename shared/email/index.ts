// Ponto de entrada do envio de e-mail. O resto do código usa a interface `ProvedorDeEmail`
// (`shared/contratos/email.ts`) e pega a implementação por `provedorDeEmailDoAmbiente(env)`.
// Local e testes: `MILLIONSEND_BASE_URL` aponta para o simulador (`simulador/`, porta 8788), que
// guarda o e-mail e mostra o link no painel em vez de enviar.
import { enderecoSoNoLocal, type AmbienteComum } from '../contratos/ambiente'
import { ErroDoEmail, type ProvedorDeEmail } from '../contratos/email'
import { criarProvedorMillionSend } from './millionsend'

export { comNome, criarProvedorMillionSend, URL_DA_MILLIONSEND } from './millionsend'
export { htmlDoTexto, tituloDoAssunto } from './modelo-html'

/**
 * O provedor de e-mail configurado no Worker. Sem a chave ou sem o remetente, lança `ErroDoEmail`
 * com `sem_configuracao` e uma mensagem clara (quem chama decide se o e-mail é obrigatório).
 */
export function provedorDeEmailDoAmbiente(
  ambiente: Pick<
    AmbienteComum,
    'MILLIONSEND_API_KEY' | 'EMAIL_REMETENTE' | 'MILLIONSEND_BASE_URL' | 'AMBIENTE'
  >,
  opcoes: { fetch?: typeof fetch } = {},
): ProvedorDeEmail {
  const apiKey = ambiente.MILLIONSEND_API_KEY?.trim()
  if (!apiKey) {
    throw new ErroDoEmail(
      'sem_configuracao',
      'E-mail desligado: falta o segredo MILLIONSEND_API_KEY no Worker.',
    )
  }
  const remetente = ambiente.EMAIL_REMETENTE?.trim()
  if (!remetente) {
    throw new ErroDoEmail(
      'sem_configuracao',
      'E-mail desligado: falta a variável EMAIL_REMETENTE no Worker.',
    )
  }
  return criarProvedorMillionSend({
    apiKey,
    remetente,
    // Simulador só no local; fora dele, sempre a API oficial (pedido #91, P9).
    baseUrl: enderecoSoNoLocal(ambiente, ambiente.MILLIONSEND_BASE_URL),
    fetch: opcoes.fetch,
  })
}
