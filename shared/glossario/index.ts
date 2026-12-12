// Glossário (F7, frente G). O seed (`seed.json`) é rascunho até a revisão do Bruno: os pontos em
// aberto estão em `docs/conteudo/pendencias-bruno.json`. A tarefa Z carrega o seed no D1 (tabela
// `glossario`); a partir daí o banco, editável no painel, é a fonte da verdade.
import { seedGlossarioSchema, type CodigoRisco, type TermoGlossario } from '@shared/contratos'
import seed from './seed.json'

/** Termos do seed, validados pelo schema do contrato (falha no import se o JSON quebrar). */
export const TERMOS_GLOSSARIO: readonly TermoGlossario[] = seedGlossarioSchema.parse(seed)

/**
 * Termo do glossário que explica cada código de risco (analise.md §6). A frente B pode usar para
 * preencher `Risco.termoGlossario`; a ficha (I2) liga o risco ao termo pela `chave`.
 */
export const TERMO_DO_RISCO = {
  ocupado: 'imovel_ocupado',
  ocupacao_nao_informada: 'imovel_ocupado',
  preferencia_devedor: 'direito_de_preferencia',
  onus_ativo: 'onus',
  divida_iptu_comprador: 'iptu',
  divida_condominio_comprador: 'condominio_atrasado',
  divida_condominio_valor_desconhecido: 'condominio_atrasado',
  processo_em_andamento: 'processo_judicial',
  divergencia_area: 'divergencia_de_area',
  consolidacao_nao_averbada: 'consolidacao',
  sem_visitacao: 'visitacao',
  sem_financiamento: 'financiamento_habitacional',
  prazo_pagamento_curto: 'prazo_de_pagamento',
} as const satisfies Record<CodigoRisco, string>
