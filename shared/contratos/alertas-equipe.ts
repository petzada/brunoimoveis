// Alertas para a equipe por Telegram (operacao.md §3). Implementação em `shared/alertas-equipe`.
export const TIPOS_ALERTA_EQUIPE = [
  'coletor_bloqueado', // frente A
  'queda_volume', // frente A: coleta com 30% menos itens
  'dlq', // motor (T0): mensagens na fila de mortas
  'custo_ia', // frente B: custo do dia acima de custo_ia_alerta_usd_dia
  'erro_pagamento', // M1
  'rastreio_email', // frente H: manutenção achou o rastreio da MillionSend ligado no domínio
  'datajud_chave', // frente D: o DataJud recusou a DATAJUD_API_KEY (401/403; a chave pública do CNJ mudou)
] as const
export type TipoAlertaEquipe = (typeof TIPOS_ALERTA_EQUIPE)[number]
