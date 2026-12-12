// Como a ficha fala da análise (analise.md §4–6, contratos.md "Contrato da análise"): o nome de cada
// campo em português, o valor formatado, o selo de status e quais campos sustentam cada risco e
// cada linha de custo. Funções puras, usadas no servidor (montagem da ficha) e testadas à parte.
import type { ChaveCampo, ValoresAnalise } from '@shared/contratos/analise'
import type { StatusCampo } from '@shared/contratos/dominio'
import { area, dataCompleta, moeda, porcentagem } from './formato'

export const ROTULO_DO_CAMPO: Record<ChaveCampo, string> = {
  natureza: 'Tipo de leilão',
  leiloeiro: 'Leiloeiro',
  comitente: 'Quem vende',
  modalidade: 'Modalidade',
  numero_edital: 'Número do edital',
  data_leilao_1: 'Data do 1º leilão',
  data_leilao_2: 'Data do 2º leilão',
  numero_matricula: 'Número da matrícula',
  cartorio: 'Cartório',
  valor_avaliacao: 'Valor de avaliação',
  lance_minimo_1: 'Lance mínimo no 1º leilão',
  lance_minimo_2: 'Lance mínimo no 2º leilão',
  valor_divida: 'Valor da dívida',
  aceita_financiamento: 'Aceita financiamento',
  aceita_fgts: 'Aceita FGTS',
  aceita_parcelamento: 'Aceita parcelamento',
  comissao_leiloeiro: 'Comissão do leiloeiro',
  iptu_atrasado_responsavel: 'Quem paga o IPTU atrasado',
  iptu_atrasado_valor: 'IPTU atrasado',
  condominio_atrasado_responsavel: 'Quem paga o condomínio atrasado',
  condominio_atrasado_valor: 'Condomínio atrasado',
  desocupacao_responsavel: 'Quem cuida da desocupação',
  despesas_transferencia_responsavel: 'Quem paga a transferência',
  ocupacao: 'Ocupação',
  visitacao_permitida: 'Visita antes do leilão',
  venda_no_estado: 'Venda no estado em que se encontra',
  direito_preferencia_devedor: 'Antigo dono pode recomprar',
  processos_citados: 'Processos citados',
  onus_matricula: 'Ônus na matrícula',
  divergencia_descricao: 'Diferença na descrição',
  regras_desistencia: 'Regras de desistência',
  consolidacao_averbada: 'Propriedade do banco registrada',
  area_privativa_m2: 'Área privativa',
  area_total_m2: 'Área total',
  titular_atual: 'Dono atual na matrícula',
}

const TEXTO_DO_ENUM: Record<string, string> = {
  sim: 'Sim',
  nao: 'Não',
  comprador: 'Você (comprador)',
  vendedor: 'O vendedor',
  sub_rogado_no_preco: 'Já descontado do preço',
  ocupado: 'Ocupado',
  desocupado: 'Desocupado',
  extrajudicial: 'Extrajudicial (banco)',
  judicial: 'Judicial',
  credor_fiduciario: 'O banco (credor)',
  pessoa_fisica: 'Uma pessoa',
  pessoa_juridica: 'Uma empresa',
}

const CAMPOS_EM_CENTAVOS = new Set<ChaveCampo>([
  'valor_avaliacao',
  'lance_minimo_1',
  'lance_minimo_2',
  'valor_divida',
  'iptu_atrasado_valor',
  'condominio_atrasado_valor',
])
const CAMPOS_DE_DATA = new Set<ChaveCampo>(['data_leilao_1', 'data_leilao_2'])
const CAMPOS_DE_AREA = new Set<ChaveCampo>(['area_privativa_m2', 'area_total_m2'])

/** O valor do campo em português, pronto para a tela. `null` quando não há valor. */
export function textoDoValor<K extends ChaveCampo>(
  chave: K,
  valor: ValoresAnalise[K] | null,
): string | null {
  if (valor === null || valor === undefined) return null
  if (CAMPOS_EM_CENTAVOS.has(chave)) return moeda(valor as number)
  if (CAMPOS_DE_DATA.has(chave)) {
    // Data sem hora ("2026-12-22") é o dia do edital: não passa pelo fuso (viraria o dia anterior).
    const soData = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor as string)
    return soData ? `${soData[3]}/${soData[2]}/${soData[1]}` : dataCompleta(valor as string)
  }
  if (CAMPOS_DE_AREA.has(chave)) return area(valor as number)
  if (chave === 'comissao_leiloeiro') return porcentagem(valor as number, 1)
  if (typeof valor === 'boolean') return valor ? 'Sim' : 'Não'
  if (chave === 'processos_citados') {
    const n = (valor as ValoresAnalise['processos_citados']).length
    return n === 0 ? 'Nenhum' : n === 1 ? '1 processo' : `${n} processos`
  }
  if (chave === 'onus_matricula') {
    const ativos = (valor as ValoresAnalise['onus_matricula']).filter((o) => !o.baixado).length
    return ativos === 0 ? 'Nenhum ativo' : ativos === 1 ? '1 ativo' : `${ativos} ativos`
  }
  if (typeof valor === 'string') {
    if (valor === 'nao_informado') return null
    return TEXTO_DO_ENUM[valor] ?? valor
  }
  return String(valor)
}

/** O que o Resumo mostra de "o que o edital diz", na ordem de importância para quem compra. */
export const CAMPOS_DO_RESUMO: ChaveCampo[] = [
  'ocupacao',
  'desocupacao_responsavel',
  'visitacao_permitida',
  'aceita_financiamento',
  'aceita_fgts',
  'iptu_atrasado_responsavel',
  'condominio_atrasado_responsavel',
  'comissao_leiloeiro',
  'direito_preferencia_devedor',
  'consolidacao_averbada',
]

/** Campos que sustentam cada código de risco (analise.md §6). */
export const CAMPOS_DO_RISCO: Record<string, ChaveCampo[]> = {
  ocupado: ['ocupacao'],
  ocupacao_nao_informada: ['ocupacao'],
  preferencia_devedor: ['direito_preferencia_devedor'],
  onus_ativo: ['onus_matricula'],
  divida_iptu_comprador: ['iptu_atrasado_responsavel', 'iptu_atrasado_valor'],
  divida_condominio_comprador: ['condominio_atrasado_responsavel', 'condominio_atrasado_valor'],
  divida_condominio_valor_desconhecido: ['condominio_atrasado_valor'],
  processo_em_andamento: ['processos_citados'],
  divergencia_area: ['divergencia_descricao', 'area_privativa_m2'],
  consolidacao_nao_averbada: ['consolidacao_averbada'],
  sem_visitacao: ['visitacao_permitida'],
  sem_financiamento: ['aceita_financiamento'],
  prazo_pagamento_curto: ['regras_desistencia'],
}

/** Campos do edital por trás de cada linha de custo das regras (`ItemCusto.chave`). */
export const CAMPOS_DO_CUSTO: Record<string, ChaveCampo[]> = {
  lance: ['lance_minimo_1', 'lance_minimo_2'],
  comissao: ['comissao_leiloeiro'],
  iptu_atrasado: ['iptu_atrasado_responsavel', 'iptu_atrasado_valor'],
  condominio_atrasado: ['condominio_atrasado_responsavel', 'condominio_atrasado_valor'],
  desocupacao: ['ocupacao', 'desocupacao_responsavel'],
}

/**
 * O status que a tela mostra para um grupo de campos: a dúvida vence (um campo não verificado
 * basta para o selo âmbar, DESIGN.md "Não verificado"), depois a correção do especialista, depois o
 * verificado. Todos `nao_informado` → `nao_informado`.
 */
export function statusDoGrupo(status: StatusCampo[]): StatusCampo | null {
  if (status.length === 0) return null
  for (const candidato of ['nao_verificado', 'corrigido', 'verificado'] as const) {
    if (status.includes(candidato)) return candidato
  }
  return 'nao_informado'
}

/** Nome curto do documento para o selo da citação ("Edital p. 7"). */
export function nomeDoPapel(papel: string): string {
  if (papel === 'edital') return 'Edital'
  if (papel === 'matricula') return 'Matrícula'
  if (papel === 'regras_modalidade') return 'Regras'
  return 'Documento'
}
