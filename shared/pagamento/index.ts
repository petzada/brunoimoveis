// Pagamento (D13): Pix Automático pela Woovi e cartão pela AbacatePay, com a integração do Garimpo.
// Entra no M1 (contratos.md §4: `assinatura` e `pagamento` "copiados do Garimpo (M1)"). No T0 só o
// vocabulário comum, para o schema e o painel; a cópia da integração é o pedido serial #11.

export const MEIOS_DE_PAGAMENTO = ['pix', 'cartao'] as const
export type MeioDePagamento = (typeof MEIOS_DE_PAGAMENTO)[number]

export const PROVEDORES_DE_PAGAMENTO = ['woovi', 'abacatepay'] as const
export type ProvedorDePagamento = (typeof PROVEDORES_DE_PAGAMENTO)[number]

export const ESTADOS_DO_PAGAMENTO = ['pendente', 'pago', 'falhou', 'reembolsado'] as const
export type EstadoDoPagamento = (typeof ESTADOS_DO_PAGAMENTO)[number]

/** Provedor de cada meio (D13). */
export const PROVEDOR_DO_MEIO: Record<MeioDePagamento, ProvedorDePagamento> = {
  pix: 'woovi',
  cartao: 'abacatepay',
}
