// O que cada chave do contrato (shared/contratos/analise.ts) é para a frente B: como converter o
// texto do modelo, se o valor é conferido no trecho (§4.4), a pergunta do Jev (§5) e as palavras que
// acham as páginas relevantes quando falta citação. As chaves e os enums vêm do contrato.
import { MODALIDADES } from '../contratos/dominio'
import {
  CAMPOS_CATEGORICOS,
  NATUREZA_ANALISE,
  OCUPACAO,
  RESPONSAVEL,
  RESPONSAVEL_IPTU,
  SIM_NAO,
  TIPOS_ONUS,
  TITULAR_ATUAL,
  type CampoCategorico,
  type ChaveCampo,
} from '../contratos/analise'
import type { TipoConferido } from './conferencia'

export type Conversao =
  | { tipo: 'texto' }
  | { tipo: 'enum'; opcoes: readonly string[] }
  | { tipo: 'booleano' }
  | { tipo: 'lista_processos' }
  | { tipo: 'lista_onus' }
  | { tipo: TipoConferido }

export interface DefinicaoDoCampo {
  conversao: Conversao
  /** Instrução curta para o prompt de extração. */
  descricao: string
  /** Pergunta em português para o Jev (só categóricos). */
  pergunta?: string
  /** Palavras para achar páginas relevantes quando o campo não tem citação (Jev, §5). */
  palavras: string[]
}

const opcoes = (lista: readonly string[]) => ({ tipo: 'enum' as const, opcoes: lista })

export const CAMPOS: Record<ChaveCampo, DefinicaoDoCampo> = {
  natureza: {
    conversao: opcoes(NATUREZA_ANALISE),
    descricao: 'leilão extrajudicial (Lei 9.514, venda pelo banco) ou judicial (ordem de juiz)',
    pergunta: 'O leilão é extrajudicial (alienação fiduciária, Lei 9.514) ou judicial?',
    palavras: ['judicial', 'extrajudicial', '9.514', 'alienação fiduciária', 'vara'],
  },
  leiloeiro: {
    conversao: { tipo: 'texto' },
    descricao: 'nome do leiloeiro oficial ou da empresa leiloeira (pessoa jurídica ou cargo público)',
    palavras: ['leiloeiro'],
  },
  comitente: {
    conversao: { tipo: 'texto' },
    descricao: 'quem vende: banco credor ou comitente',
    palavras: ['comitente', 'credor', 'caixa econômica'],
  },
  modalidade: {
    conversao: opcoes(MODALIDADES),
    descricao: 'modalidade da venda',
    palavras: ['modalidade', 'leilão', 'licitação', 'venda direta'],
  },
  numero_edital: {
    conversao: { tipo: 'texto' },
    descricao: 'número do edital',
    palavras: ['edital'],
  },
  data_leilao_1: {
    conversao: { tipo: 'data' },
    descricao: 'data e hora do 1º leilão (ou da única praça)',
    palavras: ['1º leilão', 'primeiro leilão', 'data'],
  },
  data_leilao_2: {
    conversao: { tipo: 'data' },
    descricao: 'data e hora do 2º leilão',
    palavras: ['2º leilão', 'segundo leilão'],
  },
  numero_matricula: {
    conversao: { tipo: 'texto' },
    descricao: 'número da matrícula do imóvel',
    palavras: ['matrícula'],
  },
  cartorio: {
    conversao: { tipo: 'texto' },
    descricao: 'cartório de registro de imóveis',
    palavras: ['cartório', 'oficial de registro', 'registro de imóveis'],
  },
  valor_avaliacao: {
    conversao: { tipo: 'dinheiro' },
    descricao: 'valor de avaliação, em R$',
    palavras: ['avaliação', 'avaliado'],
  },
  lance_minimo_1: {
    conversao: { tipo: 'dinheiro' },
    descricao: 'lance mínimo do 1º leilão (ou preço mínimo de venda), em R$',
    palavras: ['lance mínimo', 'valor mínimo', 'preço mínimo'],
  },
  lance_minimo_2: {
    conversao: { tipo: 'dinheiro' },
    descricao: 'lance mínimo do 2º leilão, em R$',
    palavras: ['2º leilão', 'lance mínimo'],
  },
  valor_divida: {
    conversao: { tipo: 'dinheiro' },
    descricao: 'valor da dívida que originou a venda, em R$',
    palavras: ['dívida', 'débito'],
  },
  aceita_financiamento: {
    conversao: opcoes(SIM_NAO),
    descricao: 'aceita financiamento bancário',
    pergunta: 'O edital permite comprar este imóvel com financiamento bancário?',
    palavras: ['financiamento', 'financiado', 'à vista'],
  },
  aceita_fgts: {
    conversao: opcoes(SIM_NAO),
    descricao: 'aceita uso do FGTS',
    pergunta: 'O edital permite usar o FGTS na compra deste imóvel?',
    palavras: ['fgts', 'fundo de garantia'],
  },
  aceita_parcelamento: {
    conversao: opcoes(SIM_NAO),
    descricao: 'aceita pagamento parcelado direto com o vendedor',
    pergunta: 'O edital permite pagar o imóvel em parcelas direto com o vendedor?',
    palavras: ['parcelado', 'parcelamento', 'parcelas'],
  },
  comissao_leiloeiro: {
    conversao: { tipo: 'fracao' },
    descricao: 'comissão do leiloeiro, em % (ex.: 5%)',
    palavras: ['comissão', 'leiloeiro'],
  },
  iptu_atrasado_responsavel: {
    conversao: opcoes(RESPONSAVEL_IPTU),
    descricao:
      'quem paga o IPTU e tributos atrasados (sub_rogado_no_preco = quitados com o valor da venda)',
    pergunta: 'Quem paga o IPTU e os tributos atrasados do imóvel?',
    palavras: ['iptu', 'tributos', 'impostos', 'débitos fiscais'],
  },
  iptu_atrasado_valor: {
    conversao: { tipo: 'dinheiro' },
    descricao: 'valor do IPTU atrasado, em R$',
    palavras: ['iptu', 'tributos'],
  },
  condominio_atrasado_responsavel: {
    conversao: opcoes(RESPONSAVEL),
    descricao: 'quem paga o condomínio atrasado',
    pergunta: 'Quem paga as taxas de condomínio atrasadas?',
    palavras: ['condomínio', 'condominiais'],
  },
  condominio_atrasado_valor: {
    conversao: { tipo: 'dinheiro' },
    descricao: 'valor do condomínio atrasado, em R$',
    palavras: ['condomínio', 'condominiais'],
  },
  desocupacao_responsavel: {
    conversao: opcoes(RESPONSAVEL),
    descricao: 'quem cuida e paga a desocupação do imóvel',
    pergunta: 'Quem é responsável pela desocupação do imóvel e pelos custos dela?',
    palavras: ['desocupação', 'imissão na posse', 'ocupante'],
  },
  despesas_transferencia_responsavel: {
    conversao: opcoes(RESPONSAVEL),
    descricao: 'quem paga ITBI, escritura e registro',
    pergunta: 'Quem paga as despesas de transferência (ITBI, escritura e registro)?',
    palavras: ['itbi', 'escritura', 'registro', 'transferência'],
  },
  ocupacao: {
    conversao: opcoes(OCUPACAO),
    descricao: 'situação de ocupação do imóvel',
    pergunta: 'O imóvel está ocupado ou desocupado?',
    palavras: ['ocupado', 'desocupado', 'ocupação'],
  },
  visitacao_permitida: {
    conversao: opcoes(SIM_NAO),
    descricao: 'é possível visitar o imóvel antes do leilão',
    pergunta: 'O edital permite visitar o imóvel antes da compra?',
    palavras: ['visita', 'visitação'],
  },
  venda_no_estado: {
    conversao: { tipo: 'booleano' },
    descricao: 'vendido no estado em que se encontra (sim/nao)',
    palavras: ['estado em que se encontra', 'ad corpus'],
  },
  direito_preferencia_devedor: {
    conversao: opcoes(SIM_NAO),
    descricao: 'o antigo dono (devedor) tem direito de preferência para recomprar',
    pergunta: 'O antigo dono (devedor fiduciante) tem direito de preferência na compra?',
    palavras: ['preferência', 'devedor fiduciante', '27, § 2º-b'],
  },
  processos_citados: {
    conversao: { tipo: 'lista_processos' },
    descricao: 'processos judiciais citados; uma linha por processo: `numero | descricao curta`',
    palavras: ['processo', 'autos', 'ação'],
  },
  onus_matricula: {
    conversao: { tipo: 'lista_onus' },
    descricao: `ônus na matrícula; uma linha por ônus: \`tipo | descricao curta | baixado (sim/nao)\`; tipo: ${TIPOS_ONUS.join(', ')}`,
    palavras: ['penhora', 'hipoteca', 'indisponibilidade', 'usufruto', 'arresto', 'ônus'],
  },
  divergencia_descricao: {
    conversao: { tipo: 'texto' },
    descricao: 'divergência entre a descrição do edital e a matrícula (área, endereço), se houver',
    palavras: ['divergência', 'área'],
  },
  regras_desistencia: {
    conversao: { tipo: 'texto' },
    descricao: 'o que acontece se o comprador desistir (multa, perda do sinal)',
    palavras: ['desistência', 'multa', 'penalidade'],
  },
  consolidacao_averbada: {
    conversao: opcoes(SIM_NAO),
    descricao: 'a consolidação da propriedade em nome do banco está averbada na matrícula',
    pergunta: 'A matrícula registra a consolidação da propriedade em nome do credor fiduciário?',
    palavras: ['consolidação', 'consolidada', 'averbação'],
  },
  area_privativa_m2: {
    conversao: { tipo: 'area' },
    descricao: 'área privativa em m²',
    palavras: ['área privativa', 'área útil'],
  },
  area_total_m2: {
    conversao: { tipo: 'area' },
    descricao: 'área total em m²',
    palavras: ['área total', 'área do terreno'],
  },
  titular_atual: {
    conversao: opcoes(TITULAR_ATUAL),
    descricao: 'tipo do titular atual na matrícula; NUNCA escreva o nome da pessoa',
    pergunta: 'Quem é o titular atual do imóvel na matrícula?',
    palavras: ['proprietário', 'titular', 'adquirente', 'consolidação'],
  },
}

export const ehCategorico = (chave: ChaveCampo): chave is CampoCategorico =>
  (CAMPOS_CATEGORICOS as readonly string[]).includes(chave)

/** Campos cujo valor é número, data ou R$: conferidos no trecho. */
export function tipoConferido(chave: ChaveCampo): TipoConferido | null {
  const tipo = CAMPOS[chave].conversao.tipo
  return tipo === 'dinheiro' || tipo === 'data' || tipo === 'fracao' || tipo === 'area'
    ? tipo
    : null
}

/** Opções do enum de um campo categórico. */
export function opcoesDoCampo(chave: ChaveCampo): readonly string[] {
  const conversao = CAMPOS[chave].conversao
  return conversao.tipo === 'enum' ? conversao.opcoes : []
}

