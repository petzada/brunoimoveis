// Documentos SINTÉTICOS da análise (D38): um edital SFI (com página de lista de imóveis) e uma
// matrícula, com valores conhecidos para os testes e para o gold set sintético. Nenhum nome, CPF,
// endereço ou número é de pessoa ou imóvel real. Os CPFs entram em tempo de execução
// (`comCpfsSinteticos`), para nenhum CPF formatado ficar escrito no repositório.
import type { BlocoDoRoteiro } from '../../simulador/src/anthropic'
import { comCpfsSinteticos } from './pii-sintetica'

/** Número do imóvel na fonte (13 dígitos, sintético). */
export const CHAVE_DO_IMOVEL = '8787700012345'

const ENCHIMENTO =
  'Este texto é sintético e serve só para testes automatizados do sistema, sem relação com imóvel, pessoa ou leilão real.'

/** Edital SFI sintético: 1) resumo, 2) condições gerais, 3) lista de imóveis. */
export const EDITAL_SFI: string[] = [
  [
    'EDITAL DE LEILÃO PÚBLICO SFI Nº 0001/2026 - EDITAL ÚNICO',
    'Comitente: Caixa Econômica Federal, credora fiduciária.',
    'Venda de imóveis retomados com base na Lei nº 9.514/1997 (alienação fiduciária), leilão extrajudicial.',
    'Leiloeiro Oficial: Leilões Exemplo Sintético Ltda, matrícula de leiloeiro 000.',
    '1º leilão: 10/02/2027 às 10h00. 2º leilão: 24/02/2027 às 10h00, no sítio do leiloeiro.',
    ENCHIMENTO,
  ].join('\n'),
  [
    'CONDIÇÕES GERAIS DE PAGAMENTO E DESPESAS',
    'Pagamento somente à vista. Não é permitido o uso de financiamento, de FGTS nem de parcelamento.',
    'Comissão do leiloeiro: 5% (cinco por cento) do valor do lance, paga pelo arrematante.',
    'Débitos de IPTU e de condomínio, vencidos ou não, são de responsabilidade do comprador.',
    'A desocupação do imóvel e as despesas de transferência correm por conta do comprador.',
    'Não há visitação aos imóveis. Os imóveis são vendidos no estado em que se encontram.',
    'Fica assegurado ao devedor fiduciante o direito de preferência na aquisição do imóvel.',
    ENCHIMENTO,
  ].join('\n'),
  [
    'RELAÇÃO DE IMÓVEIS',
    '8787700099901 - Rua Sintética, 1 - Bairro Teste - São Paulo/SP - Avaliação R$ 120.000,00',
    `${CHAVE_DO_IMOVEL} - Rua Exemplo Sintética, 100, apto 12 - São Paulo/SP - Avaliação R$ 350.000,00 - Lance mínimo 1º leilão R$ 280.000,00 - Lance mínimo 2º leilão R$ 210.000,00 - Imóvel ocupado`,
    '8787700099902 - Rua Fictícia, 2 - Bairro Teste - São Paulo/SP - Avaliação R$ 90.000,00',
    '8787700099903 - Rua Inventada, 3 - Bairro Teste - São Paulo/SP - Avaliação R$ 75.000,00',
    ENCHIMENTO,
  ].join('\n'),
]

/** Matrícula sintética com dois CPFs (marcadores trocados em tempo de execução). */
export const MATRICULA_COM_MARCADORES: string[] = [
  [
    'MATRÍCULA Nº 123.456 - 99º Oficial de Registro de Imóveis de São Paulo',
    'IMÓVEL: apartamento nº 12 do Edifício Sintético, com área privativa de 65,40 m² e área total de 98,10 m².',
    'R.1 - Venda a PESSOA SINTÉTICA A, CPF {{CPF_A}}, RG 12.345.678-9 SSP/SP.',
    ENCHIMENTO,
  ].join('\n'),
  [
    'R.2 - Alienação fiduciária em garantia à Caixa Econômica Federal, devedora PESSOA SINTÉTICA A, CPF {{CPF_A}}.',
    'Av.3 - Consolidação da propriedade em nome da credora fiduciária Caixa Econômica Federal, averbada nos termos da Lei nº 9.514/1997.',
    'Av.4 - Intimação da cônjuge PESSOA SINTÉTICA B, CPF {{CPF_B}}.',
    ENCHIMENTO,
  ].join('\n'),
]

export const matriculaSintetica = (): string[] => MATRICULA_COM_MARCADORES.map(comCpfsSinteticos)

// Resposta esperada da extração (para o simulador e o gold set) ------------------------------------

/** Linha esperada: valor como o modelo escreveria e onde citar (documento no pedido e bloco). */
export interface LinhaEsperada {
  linha: string
  /** 0 = edital, 1 = matrícula (a ordem dos documentos no pedido). */
  documento?: number
  bloco?: number
}

/** O que um bom extrator responderia para o par edital + matrícula acima. */
export const EXTRACAO_ESPERADA: LinhaEsperada[] = [
  { linha: 'natureza: extrajudicial', documento: 0, bloco: 0 },
  { linha: 'leiloeiro: Leilões Exemplo Sintético Ltda', documento: 0, bloco: 0 },
  { linha: 'comitente: Caixa Econômica Federal', documento: 0, bloco: 0 },
  { linha: 'modalidade: leilao_sfi', documento: 0, bloco: 0 },
  { linha: 'numero_edital: 0001/2026', documento: 0, bloco: 0 },
  { linha: 'data_leilao_1: 10/02/2027 às 10h00', documento: 0, bloco: 0 },
  { linha: 'data_leilao_2: 24/02/2027 às 10h00', documento: 0, bloco: 0 },
  { linha: 'numero_matricula: 123.456', documento: 1, bloco: 0 },
  { linha: 'cartorio: 99º Oficial de Registro de Imóveis de São Paulo', documento: 1, bloco: 0 },
  { linha: 'valor_avaliacao: R$ 350.000,00', documento: 0, bloco: 2 },
  { linha: 'lance_minimo_1: R$ 280.000,00', documento: 0, bloco: 2 },
  { linha: 'lance_minimo_2: R$ 210.000,00', documento: 0, bloco: 2 },
  { linha: 'valor_divida: nao_informado' },
  { linha: 'aceita_financiamento: nao', documento: 0, bloco: 1 },
  { linha: 'aceita_fgts: nao', documento: 0, bloco: 1 },
  { linha: 'aceita_parcelamento: nao', documento: 0, bloco: 1 },
  { linha: 'comissao_leiloeiro: 5%', documento: 0, bloco: 1 },
  { linha: 'iptu_atrasado_responsavel: comprador', documento: 0, bloco: 1 },
  { linha: 'iptu_atrasado_valor: nao_informado' },
  { linha: 'condominio_atrasado_responsavel: comprador', documento: 0, bloco: 1 },
  { linha: 'condominio_atrasado_valor: nao_informado' },
  { linha: 'desocupacao_responsavel: comprador', documento: 0, bloco: 1 },
  { linha: 'despesas_transferencia_responsavel: comprador', documento: 0, bloco: 1 },
  { linha: 'ocupacao: ocupado', documento: 0, bloco: 2 },
  { linha: 'visitacao_permitida: nao', documento: 0, bloco: 1 },
  { linha: 'venda_no_estado: sim', documento: 0, bloco: 1 },
  { linha: 'direito_preferencia_devedor: sim', documento: 0, bloco: 1 },
  { linha: 'processos_citados: nao_informado' },
  {
    linha: 'onus_matricula[]: outro | R.2 alienação fiduciária à Caixa Econômica Federal | nao',
    documento: 1,
    bloco: 1,
  },
  { linha: 'divergencia_descricao: nao_informado' },
  { linha: 'regras_desistencia: nao_informado' },
  { linha: 'consolidacao_averbada: sim', documento: 1, bloco: 1 },
  { linha: 'area_privativa_m2: 65,40 m²', documento: 1, bloco: 0 },
  { linha: 'area_total_m2: 98,10 m²', documento: 1, bloco: 0 },
  { linha: 'titular_atual: credor_fiduciario', documento: 1, bloco: 1 },
]

/** Blocos de resposta do simulador (texto + citação) a partir das linhas esperadas. */
export function blocosDaResposta(linhas: LinhaEsperada[]): BlocoDoRoteiro[] {
  return linhas.map(({ linha, documento, bloco }) =>
    documento === undefined || bloco === undefined
      ? { texto: `${linha}\n` }
      : { texto: `${linha}\n`, citacoes: [{ documento, bloco }] },
  )
}

/** A mesma resposta com uma linha trocada (ex.: valor errado para testar a conferência). */
export function comLinha(
  linhas: LinhaEsperada[],
  prefixo: string,
  nova: Partial<LinhaEsperada> | null,
): LinhaEsperada[] {
  return linhas.flatMap((linha) =>
    linha.linha.startsWith(prefixo) ? (nova === null ? [] : [{ ...linha, ...nova }]) : [linha],
  )
}

/** Riscos e resumo esperados (formato `risco: codigo | nivel | titulo | explicacao`). */
export const RISCOS_ESPERADOS: LinhaEsperada[] = [
  {
    linha:
      'risco: ocupado | alto | Imóvel ocupado | O edital diz que o imóvel está ocupado; a desocupação fica por conta de quem comprar.',
    documento: 0,
    bloco: 2,
  },
  {
    linha:
      'risco: preferencia_devedor | medio | Direito de preferência do antigo dono | O antigo dono pode exercer preferência na compra.',
    documento: 0,
    bloco: 1,
  },
  {
    linha:
      'risco: divida_condominio_comprador | medio | Condomínio atrasado é de quem compra | Débitos de condomínio ficam com o comprador, e o valor não foi informado.',
    documento: 0,
    bloco: 1,
  },
  {
    linha:
      'resumo: Apartamento em leilão extrajudicial da Caixa, com avaliação de R$ 350.000,00 e lance mínimo de R$ 210.000,00 no segundo leilão. O imóvel está ocupado e a desocupação é de quem comprar. O pagamento é só à vista, sem financiamento nem FGTS. Dívidas de IPTU e condomínio ficam com o comprador.',
  },
]

/** Valores convertidos que a análise deve chegar (gold set sintético; `null` = não informado). */
export const VALORES_ESPERADOS: Record<string, unknown> = {
  natureza: 'extrajudicial',
  leiloeiro: 'Leilões Exemplo Sintético Ltda',
  comitente: 'Caixa Econômica Federal',
  modalidade: 'leilao_sfi',
  numero_edital: '0001/2026',
  data_leilao_1: '2027-02-10T10:00:00-03:00',
  data_leilao_2: '2027-02-24T10:00:00-03:00',
  numero_matricula: '123.456',
  cartorio: '99º Oficial de Registro de Imóveis de São Paulo',
  valor_avaliacao: 35_000_000,
  lance_minimo_1: 28_000_000,
  lance_minimo_2: 21_000_000,
  valor_divida: null,
  aceita_financiamento: 'nao',
  aceita_fgts: 'nao',
  aceita_parcelamento: 'nao',
  comissao_leiloeiro: 0.05,
  iptu_atrasado_responsavel: 'comprador',
  iptu_atrasado_valor: null,
  condominio_atrasado_responsavel: 'comprador',
  condominio_atrasado_valor: null,
  desocupacao_responsavel: 'comprador',
  despesas_transferencia_responsavel: 'comprador',
  ocupacao: 'ocupado',
  visitacao_permitida: 'nao',
  venda_no_estado: true,
  direito_preferencia_devedor: 'sim',
  processos_citados: null,
  onus_matricula: [
    { tipo: 'outro', descricao: 'R.2 alienação fiduciária à Caixa Econômica Federal', baixado: false },
  ],
  divergencia_descricao: null,
  regras_desistencia: null,
  consolidacao_averbada: 'sim',
  area_privativa_m2: 65.4,
  area_total_m2: 98.1,
  titular_atual: 'credor_fiduciario',
}

/** Riscos anotados do caso sintético (recall na eval de riscos). */
export const RISCOS_ANOTADOS = ['ocupado', 'preferencia_devedor', 'divida_condominio_comprador']
