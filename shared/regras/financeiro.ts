// C1–C3 (regras.md §2–§6, §9): lance considerado, custo de aquisição e posse, financiamento SAC,
// dinheiro necessário e retorno por objetivo. Função pura: tudo vem de `EntradaRegras`.
import type { ChaveCampo } from '../contratos/analise'
import type {
  EntradaRegras,
  ItemCusto,
  NivelReforma,
  ResultadoFinanceiro,
} from '../contratos/regras'
import {
  area,
  avaliacao,
  avisoNaoVerificado,
  campoOuCsv,
  campoUsavel,
  ehSaoPaulo,
  nivelReforma,
  num,
  ocupacao,
  premissa,
  simNao,
  type EstadoOcupacao,
  type Origem,
  type ValorComOrigem,
} from './entradas'
import {
  capacidadeSac,
  parcelaSac,
  somaJurosSac,
  somaParcelasSac,
  taxaMensal,
} from './financiamento'
import { metros, porcento, reais, reaisCurto } from './formato'

/** Risco que a própria regra identifica (além dos riscos da análise). */
export interface RiscoDerivado {
  codigo: string
  nivel: 'alto' | 'medio'
  texto: string
}

/** Resultado do cálculo com o que a compatibilidade e o lance máximo precisam. */
export interface Calculo {
  resultado: ResultadoFinanceiro
  /** Lance mínimo da praça atual, sem o ajuste do usuário (piso do lance máximo, regras.md §7). */
  lanceMinimo: number
  lanceCentavos: number
  ocupacao: ValorComOrigem<EstadoOcupacao> & { firme: boolean }
  nivelReforma: NivelReforma
  mesesPosse: number
  mesesDesocupacao: number
  riscosDerivados: RiscoDerivado[]
  /** Campos `nao_verificado` que entraram na conta. */
  naoVerificados: ChaveCampo[]
}

export const AVISO_AVALIACAO =
  'Valor de mercado pela avaliação do banco: ainda não há vendas suficientes no distrito para comparar, e a avaliação costuma ser otimista.'
export const AVISO_AVALIACAO_SEM_AREA =
  'Valor de mercado pela avaliação do banco: sem a área do imóvel não dá para usar as vendas do distrito, e a avaliação costuma ser otimista.'
export const AVISO_CONDOMINIO =
  'A dívida de condomínio é por sua conta e o valor não foi informado.'
export const AVISO_CONDOMINIO_SEM_RESPONSAVEL =
  'O edital não diz quem paga o condomínio atrasado: a conta não inclui esse valor.'
export const AVISO_IR =
  'Pode haver isenção do IR sobre o ganho: venda de até R$ 440 mil (o limite é o valor da venda) do seu único imóvel, sem outra venda nos 5 anos anteriores (vaga com matrícula própria conta como imóvel), ou compra de outro imóvel em até 180 dias.'
export const AVISO_ITBI_REFERENCIA_SP =
  'ITBI calculado sobre o lance (STJ, Tema 1113). A Prefeitura de São Paulo pode cobrar sobre o valor venal de referência, se for maior.'

/** Venda Online e Compra Direta da Caixa: sem leiloeiro e com o limite de 10% da avaliação. */
const MODALIDADES_SEM_LEILOEIRO = new Set(['venda_direta_online', 'venda_online'])
/** Até esta fração da avaliação o comprador paga as dívidas (regra da Caixa, perguntas-bruno.md 12). */
export const LIMITE_DIVIDAS_CAIXA = 0.1
/** Tipos que pagam condomínio na posse (sala comercial em prédio paga como apartamento). */
const TIPOS_COM_CONDOMINIO = new Set(['apartamento', 'comercial'])
const NOME_REFORMA: Record<Exclude<NivelReforma, 'nenhuma'>, string> = {
  leve: 'leve',
  media: 'média',
  pesada: 'pesada',
}

const positivo = (n: number | undefined) => (n !== undefined && n > 0 ? n : undefined)

/** Junta origens: se o usuário mexeu em qualquer parte, a origem é dele. */
function origemDe(...origens: Origem[]): Origem {
  return origens.includes('usuario') ? 'usuario' : origens[0]
}

/** Lance mínimo da praça atual (regras.md §2), sem o ajuste do usuário. */
function lanceMinimo(
  e: EntradaRegras,
): ValorComOrigem<number> & { rotulo: string; aviso?: string; dataNaoVerificada?: ChaveCampo } {
  const data1 = campoOuCsv(e, 'data_leilao_1', e.imovel.dataLeilao1)
  const quando = data1 ? Date.parse(data1.valor) : Number.NaN
  const primeiraPassou = Number.isFinite(quando) && quando <= e.agora.getTime()
  const segunda = primeiraPassou && campoUsavel(e, 'lance_minimo_2') !== null
  const chave = segunda ? 'lance_minimo_2' : 'lance_minimo_1'
  const minimo = campoOuCsv(e, chave, positivo(e.imovel.precoCentavos), positivo)
  if (minimo) {
    const rotulo =
      minimo.origem === 'edital' && segunda ? 'Lance mínimo do 2º leilão' : 'Lance mínimo'
    // A data do 1º leilão escolhe a praça: se ela está `nao_verificado`, o lance também depende de
    // um campo não verificado (regras.md §1 e §9).
    return { ...minimo, rotulo, dataNaoVerificada: data1?.naoVerificado }
  }
  const aval = avaliacao(e)
  if (aval) {
    return {
      ...aval,
      rotulo: 'Lance (pela avaliação)',
      aviso: 'O lance mínimo não foi informado: a conta usa o valor de avaliação.',
    }
  }
  return {
    valor: 0,
    origem: 'csv',
    rotulo: 'Lance mínimo',
    aviso: 'Sem lance mínimo nem avaliação: os custos ficaram incompletos.',
  }
}

/**
 * Cálculo completo sem o lance máximo. `lanceSimulado` troca o lance (usado na busca do lance
 * máximo); fora disso vale o ajuste do usuário e depois o lance mínimo.
 */
export function calcular(e: EntradaRegras, lanceSimulado?: number): Calculo {
  const avisos: string[] = []
  const avisar = (texto: string) => {
    if (!avisos.includes(texto)) avisos.push(texto)
  }
  const naoVerificados: ChaveCampo[] = []
  const usar = <T>(valor: ValorComOrigem<T> | undefined): ValorComOrigem<T> | undefined => {
    if (valor?.naoVerificado && !naoVerificados.includes(valor.naoVerificado)) {
      naoVerificados.push(valor.naoVerificado)
    }
    return valor
  }
  const marcarNaoVerificado = (chave: ChaveCampo, campo: { verificado: boolean } | null) => {
    if (campo && !campo.verificado && !naoVerificados.includes(chave)) naoVerificados.push(chave)
  }
  const itens: ItemCusto[] = []
  const somar = (item: ItemCusto) => {
    itens.push({ ...item, valorCentavos: Math.max(0, Math.round(item.valorCentavos)) })
  }
  const riscosDerivados: RiscoDerivado[] = []
  const { perfil, imovel } = e

  // §2 Lance considerado -------------------------------------------------------------------------
  const minimo = lanceMinimo(e)
  let lance: ValorComOrigem<number> & { rotulo: string }
  if (lanceSimulado !== undefined) {
    lance = { valor: lanceSimulado, origem: 'usuario', rotulo: 'Lance simulado' }
  } else if (e.ajustes.lanceCentavos !== undefined) {
    lance = { valor: e.ajustes.lanceCentavos, origem: 'usuario', rotulo: 'Seu lance' }
  } else {
    lance = usar(minimo) as typeof minimo
    if (minimo.dataNaoVerificada && !naoVerificados.includes(minimo.dataNaoVerificada)) {
      naoVerificados.push(minimo.dataNaoVerificada)
    }
    if (minimo.aviso) avisar(minimo.aviso)
  }
  const L = lance.valor
  somar({
    chave: 'lance',
    rotulo: lance.rotulo,
    valorCentavos: L,
    origem: lance.origem,
    citacoes: lance.citacoes,
    momento: 'aquisicao',
  })

  const aval = usar(avaliacao(e))
  // O R$/m² de mercado é por área privativa; com só a área total, converte pelo fator (0,66).
  const areaPrivativa = (a: { valor: number; tipo: 'privativa' | 'total' }) =>
    a.tipo === 'privativa' ? a.valor : a.valor * premissa(e, 'fator_area_privativa').valor
  const baseIptu = aval?.valor ?? L

  // §3 Custo de aquisição ------------------------------------------------------------------------
  // Comissão: ajuste → edital → modalidade (premissa).
  const chaveComissao = MODALIDADES_SEM_LEILOEIRO.has(imovel.modalidade)
    ? 'comissao_venda_direta_caixa'
    : 'comissao_leiloeiro'
  const comissaoPremissa = premissa(e, chaveComissao)
  const comissaoEdital = campoUsavel(e, 'comissao_leiloeiro')
  const comissao: ValorComOrigem<number> =
    comissaoPremissa.origem === 'usuario' || !comissaoEdital
      ? comissaoPremissa
      : {
          valor: comissaoEdital.valor,
          origem: 'edital',
          citacoes: comissaoEdital.citacoes,
          naoVerificado: comissaoEdital.verificado ? undefined : 'comissao_leiloeiro',
        }
  usar(comissao)
  somar({
    chave: 'comissao',
    rotulo:
      comissao.valor > 0
        ? `Comissão do leiloeiro, ${porcento(comissao.valor)}`
        : 'Comissão do leiloeiro (venda direta, sem leiloeiro)',
    valorCentavos: L * comissao.valor,
    origem: comissao.origem,
    citacoes: comissao.citacoes,
    momento: 'aquisicao',
  })

  // ITBI: base = o lance (STJ, Tema 1113); o valor de referência só entra se o usuário informar.
  const sp = ehSaoPaulo(e)
  const aliquota = premissa(e, sp ? 'itbi_aliquota_sp' : 'itbi_aliquota_outros')
  if (!sp) {
    avisar(
      `ITBI calculado com a alíquota padrão de ${porcento(aliquota.valor)} fora de São Paulo: confira a alíquota do município.`,
    )
  }
  const referencia = e.ajustes.valorReferenciaItbiCentavos
  if (referencia !== undefined) {
    avisar('ITBI sobre o maior valor entre o lance e o valor de referência que você informou.')
  } else if (sp) {
    avisar(AVISO_ITBI_REFERENCIA_SP)
  }
  somar({
    chave: 'itbi',
    rotulo: `ITBI, ${porcento(aliquota.valor)}`,
    valorCentavos: Math.max(L, referencia ?? L) * aliquota.valor,
    origem: referencia !== undefined || aliquota.origem === 'usuario' ? 'usuario' : 'regra',
    momento: 'aquisicao',
  })

  // Escritura, registro e despesas fixas.
  const registro = premissa(e, 'registro_escritura')
  const fixas = premissa(e, 'despesas_fixas')
  somar({
    chave: 'registro',
    rotulo: 'Escritura, registro e certidões',
    valorCentavos: L * registro.valor + fixas.valor,
    origem: origemDe(registro.origem, fixas.origem),
    momento: 'aquisicao',
  })

  // IPTU atrasado.
  const iptuFracao = premissa(e, 'iptu_anual_fracao')
  const iptuResp = campoUsavel(e, 'iptu_atrasado_responsavel')
  marcarNaoVerificado('iptu_atrasado_responsavel', iptuResp)
  const iptuValor = campoUsavel(e, 'iptu_atrasado_valor')
  const vendaDireta = MODALIDADES_SEM_LEILOEIRO.has(imovel.modalidade)
  const limiteCaixa = aval ? aval.valor * LIMITE_DIVIDAS_CAIXA : undefined
  if (
    vendaDireta &&
    iptuValor &&
    limiteCaixa !== undefined &&
    iptuResp?.valor !== 'vendedor' &&
    iptuResp?.valor !== 'sub_rogado_no_preco' &&
    iptuValor.valor >= limiteCaixa
  ) {
    // Tributos de 10% da avaliação ou mais: a Caixa paga tudo (Venda Online e Compra Direta).
    marcarNaoVerificado('iptu_atrasado_valor', iptuValor)
    avisar(
      `O IPTU atrasado (${reais(iptuValor.valor)}) passa de 10% da avaliação: pela regra da Caixa na venda direta, ela paga. Confira no anúncio.`,
    )
    somar({
      chave: 'iptu_atrasado',
      rotulo: 'IPTU atrasado (pago pela Caixa, acima de 10% da avaliação)',
      valorCentavos: 0,
      origem: 'regra',
      citacoes: iptuValor.citacoes,
      momento: 'aquisicao',
    })
  } else if (iptuResp?.valor === 'vendedor' || iptuResp?.valor === 'sub_rogado_no_preco') {
    somar({
      chave: 'iptu_atrasado',
      rotulo:
        iptuResp.valor === 'vendedor'
          ? 'IPTU atrasado (pago pelo vendedor)'
          : 'IPTU atrasado (já descontado do preço)',
      valorCentavos: 0,
      origem: 'edital',
      citacoes: iptuResp.citacoes,
      momento: 'aquisicao',
    })
  } else if (iptuValor) {
    marcarNaoVerificado('iptu_atrasado_valor', iptuValor)
    somar({
      chave: 'iptu_atrasado',
      rotulo: 'IPTU atrasado',
      valorCentavos: iptuValor.valor,
      origem: 'edital',
      citacoes: iptuValor.citacoes,
      momento: 'aquisicao',
    })
  } else {
    // Comprador sem valor, ou responsável não informado: premissa conservadora de 1 ano de IPTU.
    avisar(
      iptuResp?.valor === 'comprador'
        ? 'O IPTU atrasado é por sua conta e o valor não foi informado: estimamos 1 ano de IPTU.'
        : 'Não sabemos quem paga o IPTU atrasado: estimamos 1 ano de IPTU por sua conta.',
    )
    somar({
      chave: 'iptu_atrasado',
      rotulo: 'IPTU atrasado (estimado, 1 ano)',
      valorCentavos: iptuFracao.valor * baseIptu,
      origem: iptuFracao.origem,
      momento: 'aquisicao',
    })
  }

  // Condomínio atrasado: nunca inventa valor. Responsável não informado não soma e vira risco; na
  // venda direta da Caixa o comprador paga até 10% da avaliação e a Caixa, o que passar.
  const condResp = campoUsavel(e, 'condominio_atrasado_responsavel')
  marcarNaoVerificado('condominio_atrasado_responsavel', condResp)
  const condValor = campoUsavel(e, 'condominio_atrasado_valor')
  const responsavelCond = condResp?.valor ?? 'nao_informado'
  if (responsavelCond === 'vendedor') {
    somar({
      chave: 'condominio_atrasado',
      rotulo: 'Condomínio atrasado (pago pelo vendedor)',
      valorCentavos: 0,
      origem: 'edital',
      citacoes: condResp?.citacoes,
      momento: 'aquisicao',
    })
  } else if (vendaDireta && limiteCaixa !== undefined) {
    if (condValor) {
      marcarNaoVerificado('condominio_atrasado_valor', condValor)
      const porSuaConta = Math.min(condValor.valor, limiteCaixa)
      if (condValor.valor > limiteCaixa) {
        avisar(
          `O condomínio atrasado passa de 10% da avaliação: pela regra da Caixa na venda direta, você paga até ${reais(Math.round(limiteCaixa))} e a Caixa paga o resto. Confira no anúncio.`,
        )
      }
      somar({
        chave: 'condominio_atrasado',
        rotulo:
          condValor.valor > limiteCaixa
            ? 'Condomínio atrasado (até 10% da avaliação)'
            : 'Condomínio atrasado',
        valorCentavos: porSuaConta,
        origem: 'edital',
        citacoes: condValor.citacoes,
        momento: 'aquisicao',
      })
    } else if (e.analise && TIPOS_COM_CONDOMINIO.has(imovel.tipo)) {
      // Só com o edital lido: o CSV não diz nada sobre dívidas.
      avisar(
        `O valor do condomínio atrasado não foi informado. Na venda direta da Caixa você paga até 10% da avaliação (${reais(Math.round(limiteCaixa))}); a Caixa paga o que passar.`,
      )
      riscosDerivados.push({
        codigo: 'divida_condominio_valor_desconhecido',
        nivel: 'medio',
        texto: 'Condomínio atrasado sem valor informado (até 10% da avaliação por sua conta)',
      })
    }
  } else if (responsavelCond === 'comprador' && condValor) {
    marcarNaoVerificado('condominio_atrasado_valor', condValor)
    somar({
      chave: 'condominio_atrasado',
      rotulo: 'Condomínio atrasado',
      valorCentavos: condValor.valor,
      origem: 'edital',
      citacoes: condValor.citacoes,
      momento: 'aquisicao',
    })
  } else if (responsavelCond === 'comprador') {
    avisar(AVISO_CONDOMINIO)
    riscosDerivados.push({
      codigo: 'divida_condominio_valor_desconhecido',
      nivel: 'alto',
      texto: 'Dívida de condomínio por sua conta, sem valor informado',
    })
  } else if (condValor || (e.analise && TIPOS_COM_CONDOMINIO.has(imovel.tipo))) {
    // Responsável não informado: não soma valor (decisão do fundador, 14/12/2026).
    if (condValor) marcarNaoVerificado('condominio_atrasado_valor', condValor)
    avisar(AVISO_CONDOMINIO_SEM_RESPONSAVEL)
    riscosDerivados.push({
      codigo: 'condominio_atrasado_sem_responsavel',
      nivel: 'medio',
      texto: condValor
        ? `O edital não diz quem paga o condomínio atrasado (${reais(condValor.valor)})`
        : 'O edital não diz quem paga o condomínio atrasado',
    })
  }

  // Desocupação: ocupado ou não informado, e não é o vendedor quem desocupa.
  const oc = ocupacao(e)
  usar(oc)
  const desocResp = campoUsavel(e, 'desocupacao_responsavel')
  const precisaDesocupar = oc.valor !== 'desocupado'
  if (precisaDesocupar) marcarNaoVerificado('desocupacao_responsavel', desocResp)
  const desocupacaoCusto = premissa(e, 'desocupacao_custo')
  const desocupacaoMeses = premissa(e, 'desocupacao_meses')
  if (precisaDesocupar && desocResp?.valor !== 'vendedor') {
    somar({
      chave: 'desocupacao',
      rotulo:
        oc.valor === 'ocupado'
          ? 'Desocupação (advogado e custas)'
          : 'Desocupação, se estiver ocupado (advogado e custas)',
      valorCentavos: desocupacaoCusto.valor,
      origem: desocupacaoCusto.origem,
      momento: 'aquisicao',
    })
  }
  if (oc.valor === 'nao_informado') {
    avisar(
      `Não sabemos se o imóvel está ocupado: a conta inclui o custo e ${desocupacaoMeses.valor} meses de uma desocupação.`,
    )
  }

  // Reforma: área × R$/m² do nível (ajuste → premissa).
  const nivel = nivelReforma(e)
  const ar = area(e)
  usar(ar)
  if (nivel.valor === 'nenhuma') {
    somar({
      chave: 'reforma',
      rotulo: 'Sem reforma',
      valorCentavos: 0,
      origem: nivel.origem,
      momento: 'aquisicao',
    })
  } else if (!ar) {
    avisar('Sem a área do imóvel, a reforma não foi estimada.')
    somar({
      chave: 'reforma',
      rotulo: `Reforma ${NOME_REFORMA[nivel.valor]} (sem área, não estimada)`,
      valorCentavos: 0,
      origem: nivel.origem,
      momento: 'aquisicao',
    })
  } else {
    const porM2 = premissa(e, `reforma_${nivel.valor}_m2`)
    somar({
      chave: 'reforma',
      rotulo: `Reforma ${NOME_REFORMA[nivel.valor]}, ${metros(ar.valor)}`,
      valorCentavos: ar.valor * porM2.valor,
      origem: origemDe(nivel.origem, porM2.origem),
      momento: 'aquisicao',
    })
  }

  const custoAquisicao = itens.reduce((soma, item) => soma + item.valorCentavos, 0)

  // §5 Financiamento (precisa vir antes da posse, por causa das parcelas) -----------------------
  let financiado = 0
  let primeiraParcela = 0
  const n = Math.max(0, Math.round(num(e, 'prazo_financiamento_meses')))
  const i = taxaMensal(num(e, 'juros_financiamento_anual'))
  if (perfil.usaFinanciamento) {
    const aceita = usar(simNao(e, 'aceita_financiamento', imovel.aceitaFinanciamento))
    if (aceita?.valor !== true) {
      avisar(
        aceita?.valor === false
          ? 'Este imóvel não aceita financiamento: a conta é à vista.'
          : 'Não sabemos se este imóvel aceita financiamento: a conta é à vista.',
      )
    } else if (!perfil.rendaMensalCentavos) {
      avisar('Informe sua renda para a conta considerar o financiamento.')
    } else {
      const teto = perfil.rendaMensalCentavos * num(e, 'comprometimento_renda_max')
      const capacidade = capacidadeSac(teto, n, i)
      financiado = Math.max(
        0,
        Math.min(Math.floor(L * (1 - num(e, 'entrada_minima_financiamento'))), capacidade),
      )
      primeiraParcela = parcelaSac(financiado, n, i, 1)
      if (financiado > 0) {
        avisar(
          `Conta com financiamento de ${reaisCurto(financiado)} (SAC, ${n} meses, 1ª parcela de ${reais(primeiraParcela)}), sujeito à aprovação do banco.`,
        )
      }
    }
  }

  // §4 Custo de posse ----------------------------------------------------------------------------
  const mesesDesocupacao = precisaDesocupar ? desocupacaoMeses.valor : 0
  // Sem reforma, sem meses de reforma.
  const mesesReforma = nivel.valor === 'nenhuma' ? 0 : num(e, 'meses_reforma')
  const mesesVenda = perfil.objetivo === 'revender' ? num(e, 'meses_ate_vender') : 0
  const mesesPosse = Math.max(0, mesesDesocupacao + mesesReforma + mesesVenda)
  const condominioMensal = premissa(e, 'condominio_mensal_apto')
  const ehApto = TIPOS_COM_CONDOMINIO.has(imovel.tipo)
  if (ehApto) {
    somar({
      chave: 'condominio_posse',
      rotulo: `Condomínio por ${mesesPosse} meses`,
      valorCentavos: condominioMensal.valor * mesesPosse,
      origem: condominioMensal.origem,
      momento: 'posse',
    })
  }
  somar({
    chave: 'iptu_posse',
    rotulo: `IPTU por ${mesesPosse} meses`,
    valorCentavos: ((iptuFracao.valor * baseIptu) / 12) * mesesPosse,
    origem: iptuFracao.origem,
    momento: 'posse',
  })
  if (financiado > 0) {
    somar({
      chave: 'juros_posse',
      rotulo: `Parcelas do financiamento por ${mesesPosse} meses`,
      valorCentavos: somaParcelasSac(financiado, n, i, 1, Math.round(mesesPosse)),
      origem: 'regra',
      momento: 'posse',
    })
  }

  const custoTotal = itens.reduce((soma, item) => soma + item.valorCentavos, 0)

  // FGTS: só se o imóvel aceitar (edital) e o perfil tiver; paga parte do preço, não as despesas.
  let fgtsUsado = 0
  if (perfil.usaFgts && (perfil.fgtsCentavos ?? 0) > 0) {
    const aceitaFgts = usar(simNao(e, 'aceita_fgts', undefined))
    if (aceitaFgts?.valor === true) {
      fgtsUsado = Math.min(perfil.fgtsCentavos ?? 0, Math.max(0, L - financiado))
    } else {
      avisar('O edital não confirma que aceita FGTS: a conta não usa seu FGTS.')
    }
  }
  const dinheiroNecessario = Math.max(0, custoTotal - financiado - fgtsUsado)

  // §6 Retorno -----------------------------------------------------------------------------------
  const resultado: ResultadoFinanceiro = {
    itens,
    custoAquisicaoCentavos: custoAquisicao,
    custoTotalCentavos: custoTotal,
    dinheiroNecessarioCentavos: dinheiroNecessario,
    avisos,
  }
  if (financiado > 0) {
    resultado.financiadoCentavos = Math.round(financiado)
    resultado.primeiraParcelaCentavos = Math.round(primeiraParcela)
  }
  if (fgtsUsado > 0) resultado.fgtsUsadoCentavos = Math.round(fgtsUsado)

  // Valor de mercado: ajuste → mediana do distrito × área → avaliação (com aviso).
  if (e.ajustes.valorMercadoCentavos !== undefined) {
    resultado.valorMercadoCentavos = e.ajustes.valorMercadoCentavos
    resultado.valorMercadoOrigem = 'usuario'
  } else if (e.mercado.medianaMercadoM2Centavos && ar) {
    resultado.valorMercadoCentavos = Math.round(
      e.mercado.medianaMercadoM2Centavos * areaPrivativa(ar),
    )
    resultado.valorMercadoOrigem = 'itbi_distrito'
  } else if (aval) {
    resultado.valorMercadoCentavos = aval.valor
    resultado.valorMercadoOrigem = 'avaliacao'
    avisar(e.mercado.medianaMercadoM2Centavos && !ar ? AVISO_AVALIACAO_SEM_AREA : AVISO_AVALIACAO)
  }
  if (e.mercado.medianaArrematacaoM2Centavos && ar) {
    resultado.medianaArrematacaoComparadaCentavos = Math.round(
      e.mercado.medianaArrematacaoM2Centavos * areaPrivativa(ar),
    )
  }
  const vm = resultado.valorMercadoCentavos

  if (perfil.objetivo === 'revender') {
    if (vm === undefined) {
      avisar('Sem valor de mercado nem avaliação: a margem não foi calculada.')
    } else {
      const corretagem = premissa(e, 'corretagem_venda')
      const valorCorretagem = Math.round(vm * corretagem.valor)
      const ir = premissa(e, 'ir_ganho_capital')
      const ganho = Math.max(0, vm - valorCorretagem - custoAquisicao)
      const valorIr = Math.round(ganho * ir.valor)
      itens.push(
        {
          chave: 'corretagem',
          rotulo: `Corretagem na venda, ${porcento(corretagem.valor)}`,
          valorCentavos: valorCorretagem,
          origem: corretagem.origem,
          momento: 'venda',
        },
        {
          chave: 'ir',
          rotulo: `IR sobre o ganho, ${porcento(ir.valor)}`,
          valorCentavos: valorIr,
          origem: ir.origem === 'usuario' ? 'usuario' : 'regra',
          momento: 'venda',
        },
      )
      const lucroBruto = vm - valorCorretagem - custoTotal
      const lucroLiquido = lucroBruto - valorIr
      resultado.lucroBrutoCentavos = lucroBruto
      resultado.lucroLiquidoCentavos = lucroLiquido
      if (custoTotal > 0) resultado.margemLiquida = lucroLiquido / custoTotal
      avisar(AVISO_IR)
    }
  } else if (perfil.objetivo === 'alugar') {
    let aluguel: number | undefined
    if (e.ajustes.aluguelMensalCentavos !== undefined) aluguel = e.ajustes.aluguelMensalCentavos
    else if (e.mercado.aluguelM2Centavos && ar) {
      aluguel = e.mercado.aluguelM2Centavos * areaPrivativa(ar)
    }
    if (aluguel === undefined) {
      avisar('Sem aluguel de referência para este imóvel: informe o aluguel esperado.')
    } else {
      aluguel = Math.round(aluguel)
      const vacancia = num(e, 'vacancia_meses_ano')
      const receitaAnual = aluguel * (12 - vacancia) * (1 - num(e, 'administracao_aluguel'))
      const jurosAno =
        financiado > 0
          ? somaJurosSac(financiado, n, i, Math.round(mesesPosse) + 1, Math.round(mesesPosse) + 12)
          : 0
      const custosAnuais =
        iptuFracao.valor * baseIptu + (ehApto ? condominioMensal.valor * vacancia : 0) + jurosAno
      const liquidoAnual = receitaAnual - custosAnuais
      resultado.aluguelMensalCentavos = aluguel
      if (dinheiroNecessario > 0) {
        resultado.yieldLiquidoAnual = liquidoAnual / dinheiroNecessario
        if (liquidoAnual > 0) resultado.paybackMeses = (dinheiroNecessario / liquidoAnual) * 12
      }
    }
  } else if (vm !== undefined) {
    resultado.economiaCentavos = vm - custoTotal
  }

  for (const chave of naoVerificados) avisar(avisoNaoVerificado(chave))

  return {
    resultado,
    lanceMinimo: minimo.valor,
    lanceCentavos: L,
    ocupacao: oc,
    nivelReforma: nivel.valor,
    mesesPosse,
    mesesDesocupacao,
    riscosDerivados,
    naoVerificados,
  }
}
