// Contrato do provedor de e-mail (copiado do Garimpo, D20/D28). A implementação é a MillionSend
// (`shared/email/millionsend.ts`); local e testes usam o simulador.

export interface EmailParaEnviar {
  /** Um endereço. */
  para: string
  assunto: string
  texto: string
  /** Corpo HTML próprio. Sem ele, o HTML é gerado do texto (`htmlDoTexto`). O texto vai junto sempre. */
  html?: string
  /** Para onde vai a resposta. */
  responderPara?: string
  /** Nome que aparece como remetente, no lugar do nome padrão (o endereço não muda). */
  nomeDoRemetente?: string
  /** Chave de idempotência no provedor: a mesma chave em duas chamadas manda o e-mail uma vez só. */
  chaveDeIdempotencia?: string
  /**
   * Cabeçalhos extras da mensagem (campo `headers` da MillionSend; os de transporte são recusados).
   * Uso: `List-Unsubscribe` e `List-Unsubscribe-Post` dos alertas (`cabecalhosDeDescadastro`).
   */
  cabecalhos?: Record<string, string>
}

export interface ProvedorDeEmail {
  /** Devolve o identificador do e-mail no provedor. Lança `ErroDoEmail` quando não sai. */
  enviar(email: EmailParaEnviar): Promise<{ idNoProvedor: string | null }>
}

export type CodigoDoErroDoEmail =
  /** Falta `MILLIONSEND_API_KEY` ou `EMAIL_REMETENTE`. */
  | 'sem_configuracao'
  /** O provedor recusou (chave inválida, remetente não verificado, endereço inválido). */
  | 'recusado'
  /** Destinatário na lista de supressão do provedor: descartado sem virar erro. */
  | 'suprimido'
  /** Fora do ar, limite de envio ou erro de rede: vale tentar de novo mais tarde. */
  | 'temporario'

export class ErroDoEmail extends Error {
  constructor(
    readonly codigo: CodigoDoErroDoEmail,
    mensagem: string,
    readonly status: number | null = null,
  ) {
    super(mensagem)
    this.name = 'ErroDoEmail'
  }

  get tentarDeNovo(): boolean {
    return this.codigo === 'temporario'
  }
}
