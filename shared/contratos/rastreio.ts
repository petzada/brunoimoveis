// Eventos de rastreio (contratos.md §6, D44). Gravados em `rastreio_evento` por `shared/rastreio`.
// Fonte única: mudar aqui é tarefa serial. Nunca dado pessoal nas props (e-mail, nome, CPF, valores
// do perfil financeiro).
export const EVENTOS_RASTREIO = [
  'lista_espera_inscrito',
  'convite_aceito',
  'cadastro_concluido',
  'exclusao_cancelada', // pedido #17: login no prazo de exclusão cancela o pedido
  'perfil_criado',
  'perfil_editado',
  'feed_visto',
  'ficha_aberta',
  'ajuste_feito',
  'chat_pergunta',
  'upload_edital',
  'favorito_adicionado',
  'comparacao_aberta',
  'alerta_enviado',
  'alerta_clicado',
  'isca_a_enviada',
  'isca_b_enviada', // M1
  'checkout_iniciado',
  'assinatura_ativa', // M1
] as const
export type EventoRastreio = (typeof EVENTOS_RASTREIO)[number]

/** Props de cada evento (as que o contrato cita; os demais aceitam props livres e sem PII). */
export interface PropsDoEvento {
  ficha_aberta: { imovelId: string; resultado: 'cabe' | 'apertado' | 'nao_cabe' | null }
  ajuste_feito: { chave: string }
}
export type PropsDe<E extends EventoRastreio> = E extends keyof PropsDoEvento
  ? PropsDoEvento[E]
  : Record<string, string | number | boolean | null> | undefined
