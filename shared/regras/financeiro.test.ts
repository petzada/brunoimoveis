import { describe, expect, it } from 'vitest'
import { resultadoFinanceiroSchema } from '../contratos/regras'
import {
  AVISO_AVALIACAO,
  AVISO_AVALIACAO_SEM_AREA,
  AVISO_CONDOMINIO,
  AVISO_CONDOMINIO_SEM_RESPONSAVEL,
  AVISO_IR,
  AVISO_ITBI_REFERENCIA_SP,
  calcular,
} from './financeiro'
import { parcelaSac, somaJurosSac, somaParcelasSac, taxaMensal } from './financiamento'
import { calcularFinanceiro } from './index'
import { campo, fazerAnalise, fazerEntrada, item, type Sobre } from './testes/fabricas'

const calc = (sobre: Sobre = {}) => calcular(fazerEntrada(sobre))
const fin = (sobre: Sobre = {}) => calc(sobre).resultado

describe('custo de aquisição e posse (C1)', () => {
  it('caso base: apto em SP, venda direta, só com o CSV', () => {
    const r = fin()
    expect(resultadoFinanceiroSchema.parse(r)).toEqual(r)
    expect(item(r.itens, 'lance')).toBe(20_000_000)
    expect(item(r.itens, 'comissao')).toBe(0)
    expect(item(r.itens, 'itbi')).toBe(600_000)
    expect(item(r.itens, 'registro')).toBe(450_000)
    expect(item(r.itens, 'iptu_atrasado')).toBe(240_000)
    expect(item(r.itens, 'desocupacao')).toBe(1_000_000)
    expect(item(r.itens, 'reforma')).toBe(4_000_000)
    expect(r.custoAquisicaoCentavos).toBe(26_290_000)
    // 14 meses de posse: 6 de desocupação + 2 de reforma + 6 até vender.
    expect(item(r.itens, 'condominio_posse')).toBe(840_000)
    expect(item(r.itens, 'iptu_posse')).toBe(280_000)
    expect(r.custoTotalCentavos).toBe(27_410_000)
    expect(r.dinheiroNecessarioCentavos).toBe(27_410_000)
    expect(r.itens.find((i) => i.chave === 'lance')?.origem).toBe('csv')
    expect(r.itens.find((i) => i.chave === 'itbi')?.origem).toBe('regra')
    expect(r.itens.find((i) => i.chave === 'reforma')?.rotulo).toBe('Reforma média, 50 m²')
  })

  it('leilão com leiloeiro cobra 5% de comissão', () => {
    const r = fin({ imovel: { modalidade: 'leilao_sfi' } })
    const comissao = r.itens.find((i) => i.chave === 'comissao')
    expect(comissao?.valorCentavos).toBe(1_000_000)
    expect(comissao?.rotulo).toBe('Comissão do leiloeiro, 5%')
    expect(comissao?.origem).toBe('premissa')
  })

  it('comissão do edital prevalece sobre a premissa; o ajuste prevalece sobre o edital', () => {
    const analise = fazerAnalise({ comissao_leiloeiro: campo(0.025) })
    const doEdital = fin({ imovel: { modalidade: 'leilao_sfi' }, analise })
    expect(item(doEdital.itens, 'comissao')).toBe(500_000)
    expect(doEdital.itens.find((i) => i.chave === 'comissao')?.citacoes).toHaveLength(1)
    const ajustado = fin({
      imovel: { modalidade: 'leilao_sfi' },
      analise,
      ajustes: { numeros: { comissao_leiloeiro: 0.03 } },
    })
    expect(item(ajustado.itens, 'comissao')).toBe(600_000)
    expect(ajustado.itens.find((i) => i.chave === 'comissao')?.origem).toBe('usuario')
  })

  it('campo não verificado entra na conta com aviso', () => {
    const r = fin({
      imovel: { modalidade: 'leilao_sfi' },
      analise: fazerAnalise({ comissao_leiloeiro: campo(0.04, 'nao_verificado') }),
    })
    expect(item(r.itens, 'comissao')).toBe(800_000)
    expect(r.avisos).toContain(
      'O campo "comissão do leiloeiro" não foi verificado no edital: confira antes de dar lance.',
    )
  })

  it('lance: 2º leilão depois da data do 1º; 1º antes dela; CSV sem edital', () => {
    const analise = fazerAnalise({
      data_leilao_1: campo('2026-12-10T10:00:00-03:00'),
      lance_minimo_1: campo(30_000_000),
      lance_minimo_2: campo(18_000_000),
    })
    const depois = fin({ imovel: { modalidade: 'leilao_sfi' }, analise })
    expect(item(depois.itens, 'lance')).toBe(18_000_000)
    expect(depois.itens[0].rotulo).toBe('Lance mínimo do 2º leilão')
    expect(depois.itens[0].origem).toBe('edital')
    const antes = fin({
      imovel: { modalidade: 'leilao_sfi' },
      analise,
      agora: new Date('2026-12-01'),
    })
    expect(item(antes.itens, 'lance')).toBe(30_000_000)
    // Lance do edital não verificado perde para o CSV.
    const naoVerificado = fin({
      analise: fazerAnalise({ lance_minimo_1: campo(10_000_000, 'nao_verificado') }),
    })
    expect(item(naoVerificado.itens, 'lance')).toBe(20_000_000)
    // Sem CSV, o não verificado entra com aviso.
    const semCsv = fin({
      imovel: { precoCentavos: undefined },
      analise: fazerAnalise({ lance_minimo_1: campo(10_000_000, 'nao_verificado') }),
    })
    expect(item(semCsv.itens, 'lance')).toBe(10_000_000)
    expect(semCsv.avisos.some((a) => a.includes('lance mínimo do 1º leilão'))).toBe(true)
  })

  it('lance do usuário prevalece; sem preço usa a avaliação; sem nada fica 0 com aviso', () => {
    const seu = fin({ ajustes: { lanceCentavos: 25_000_000 } })
    expect(seu.itens[0]).toMatchObject({
      valorCentavos: 25_000_000,
      origem: 'usuario',
      rotulo: 'Seu lance',
    })
    const semPreco = fin({ imovel: { precoCentavos: undefined } })
    expect(item(semPreco.itens, 'lance')).toBe(30_000_000)
    expect(semPreco.avisos).toContain(
      'O lance mínimo não foi informado: a conta usa o valor de avaliação.',
    )
    const nada = fin({ imovel: { precoCentavos: undefined, avaliacaoCentavos: undefined } })
    expect(item(nada.itens, 'lance')).toBe(0)
    expect(nada.avisos).toContain('Sem lance mínimo nem avaliação: os custos ficaram incompletos.')
    expect(nada.avisos).toContain('Sem valor de mercado nem avaliação: a margem não foi calculada.')
    expect(nada.margemLiquida).toBeUndefined()
  })

  it('ITBI: alíquota padrão fora de SP com aviso; base é o maior entre lance e referência', () => {
    const fora = fin({ imovel: { cidade: 'Campinas' } })
    expect(item(fora.itens, 'itbi')).toBe(400_000)
    expect(fora.avisos).toContain(
      'ITBI calculado com a alíquota padrão de 2% fora de São Paulo: confira a alíquota do município.',
    )
    const ref = fin({ ajustes: { valorReferenciaItbiCentavos: 25_000_000 } })
    expect(item(ref.itens, 'itbi')).toBe(750_000)
    expect(ref.itens.find((i) => i.chave === 'itbi')?.origem).toBe('usuario')
    const refMenor = fin({ ajustes: { valorReferenciaItbiCentavos: 10_000_000 } })
    expect(item(refMenor.itens, 'itbi')).toBe(600_000)
    // Cidade com acento e caixa diferentes ainda é SP.
    expect(item(fin({ imovel: { cidade: ' São  Paulo ' } }).itens, 'itbi')).toBe(600_000)
  })

  it('IPTU atrasado conforme o responsável', () => {
    const vendedor = fin({
      analise: fazerAnalise({ iptu_atrasado_responsavel: campo('vendedor') }),
    })
    expect(vendedor.itens.find((i) => i.chave === 'iptu_atrasado')).toMatchObject({
      valorCentavos: 0,
      origem: 'edital',
      rotulo: 'IPTU atrasado (pago pelo vendedor)',
    })
    const subRogado = fin({
      analise: fazerAnalise({ iptu_atrasado_responsavel: campo('sub_rogado_no_preco') }),
    })
    expect(item(subRogado.itens, 'iptu_atrasado')).toBe(0)
    const comValor = fin({
      analise: fazerAnalise({
        iptu_atrasado_responsavel: campo('comprador'),
        iptu_atrasado_valor: campo(123_456),
      }),
    })
    expect(item(comValor.itens, 'iptu_atrasado')).toBe(123_456)
    const semValor = fin({
      analise: fazerAnalise({ iptu_atrasado_responsavel: campo('comprador') }),
    })
    expect(item(semValor.itens, 'iptu_atrasado')).toBe(240_000)
    expect(semValor.avisos).toContain(
      'O IPTU atrasado é por sua conta e o valor não foi informado: estimamos 1 ano de IPTU.',
    )
    // Sem avaliação, a estimativa usa o lance.
    expect(item(fin({ imovel: { avaliacaoCentavos: undefined } }).itens, 'iptu_atrasado')).toBe(
      160_000,
    )
  })

  it('condomínio atrasado nunca soma valor inventado', () => {
    // Leilão (fora da venda direta): o comprador paga tudo o que o edital disser.
    const leilao = { modalidade: 'leilao_sfi' as const }
    const semValor = calc({
      imovel: leilao,
      analise: fazerAnalise({ condominio_atrasado_responsavel: campo('comprador') }),
    })
    expect(semValor.resultado.itens.some((i) => i.chave === 'condominio_atrasado')).toBe(false)
    expect(semValor.resultado.avisos).toContain(AVISO_CONDOMINIO)
    expect(semValor.riscosDerivados[0]).toMatchObject({ nivel: 'alto' })
    const comValor = fin({
      imovel: leilao,
      analise: fazerAnalise({
        condominio_atrasado_responsavel: campo('comprador'),
        condominio_atrasado_valor: campo(420_000, 'nao_verificado'),
      }),
    })
    expect(item(comValor.itens, 'condominio_atrasado')).toBe(420_000)
    expect(comValor.avisos.some((a) => a.includes('"condomínio atrasado"'))).toBe(true)
    const vendedor = fin({
      analise: fazerAnalise({ condominio_atrasado_responsavel: campo('vendedor') }),
    })
    expect(vendedor.itens.find((i) => i.chave === 'condominio_atrasado')?.valorCentavos).toBe(0)
    expect(fin().itens.some((i) => i.chave === 'condominio_atrasado')).toBe(false)
  })

  it('condomínio atrasado sem responsável no edital: não soma e vira risco (14/12/2026)', () => {
    const r = calc({
      imovel: { modalidade: 'leilao_sfi' },
      analise: fazerAnalise({ condominio_atrasado_valor: campo(500_000) }),
    })
    expect(r.resultado.itens.some((i) => i.chave === 'condominio_atrasado')).toBe(false)
    expect(r.resultado.avisos).toContain(AVISO_CONDOMINIO_SEM_RESPONSAVEL)
    expect(r.riscosDerivados).toContainEqual({
      codigo: 'condominio_atrasado_sem_responsavel',
      nivel: 'medio',
      texto: 'O edital não diz quem paga o condomínio atrasado (R$ 5.000)',
    })
    // Casa sem valor e sem responsável: nada a dizer sobre condomínio.
    const casa = calc({
      imovel: { modalidade: 'leilao_sfi', tipo: 'casa' },
      analise: fazerAnalise({}),
    })
    expect(casa.riscosDerivados.some((x) => x.codigo.startsWith('condominio'))).toBe(false)
  })

  it('venda direta da Caixa: condomínio até 10% da avaliação; tributos acima de 10% são da Caixa', () => {
    // Avaliação de R$ 300 mil: o limite é R$ 30 mil.
    const abaixo = fin({ analise: fazerAnalise({ condominio_atrasado_valor: campo(2_000_000) }) })
    expect(item(abaixo.itens, 'condominio_atrasado')).toBe(2_000_000)
    const acima = fin({
      analise: fazerAnalise({
        condominio_atrasado_responsavel: campo('comprador'),
        condominio_atrasado_valor: campo(4_500_000),
      }),
    })
    expect(item(acima.itens, 'condominio_atrasado')).toBe(3_000_000)
    expect(acima.avisos.some((a) => a.includes('a Caixa paga o resto'))).toBe(true)
    const semValor = calc({ analise: fazerAnalise({}) })
    expect(semValor.riscosDerivados[0]).toMatchObject({
      codigo: 'divida_condominio_valor_desconhecido',
      nivel: 'medio',
    })
    // IPTU: abaixo de 10% o comprador paga; de 10% para cima a Caixa paga tudo.
    const iptuBaixo = fin({ analise: fazerAnalise({ iptu_atrasado_valor: campo(2_900_000) }) })
    expect(item(iptuBaixo.itens, 'iptu_atrasado')).toBe(2_900_000)
    const iptuAlto = fin({ analise: fazerAnalise({ iptu_atrasado_valor: campo(3_000_000) }) })
    expect(item(iptuAlto.itens, 'iptu_atrasado')).toBe(0)
    // No leilão, o comprador paga o que o edital disser.
    const leilao = fin({
      imovel: { modalidade: 'leilao_sfi' },
      analise: fazerAnalise({
        iptu_atrasado_responsavel: campo('comprador'),
        iptu_atrasado_valor: campo(3_000_000),
      }),
    })
    expect(item(leilao.itens, 'iptu_atrasado')).toBe(3_000_000)
  })

  it('ITBI sobre o lance, com aviso do valor de referência em São Paulo', () => {
    expect(fin().avisos).toContain(AVISO_ITBI_REFERENCIA_SP)
    expect(fin({ imovel: { cidade: 'Campinas' } }).avisos).not.toContain(AVISO_ITBI_REFERENCIA_SP)
  })

  it('valor de mercado com só a área total usa o fator de área privativa (0,66)', () => {
    const r = fin({
      imovel: { areaPrivativaM2: undefined, areaTotalM2: 100 },
      mercado: { medianaMercadoM2Centavos: 1_000_000 },
    })
    expect(r.valorMercadoCentavos).toBe(66_000_000)
  })

  it('desocupação: desocupado não custa nem espera; vendedor desocupa sem custo para você', () => {
    const desocupado = calc({ analise: fazerAnalise({ ocupacao: campo('desocupado') }) })
    expect(item(desocupado.resultado.itens, 'desocupacao')).toBe(0)
    expect(desocupado.mesesPosse).toBe(8)
    const vendedor = calc({
      analise: fazerAnalise({
        ocupacao: campo('ocupado'),
        desocupacao_responsavel: campo('vendedor'),
      }),
    })
    expect(vendedor.resultado.itens.some((i) => i.chave === 'desocupacao')).toBe(false)
    expect(vendedor.mesesPosse).toBe(14)
    const ocupado = fin({ analise: fazerAnalise({ ocupacao: campo('ocupado') }) })
    expect(ocupado.itens.find((i) => i.chave === 'desocupacao')?.rotulo).toBe(
      'Desocupação (advogado e custas)',
    )
    const ajuste = calc({ ajustes: { ocupado: false } })
    expect(ajuste.ocupacao).toMatchObject({ valor: 'desocupado', firme: true })
    expect(item(ajuste.resultado.itens, 'desocupacao')).toBe(0)
  })

  it('reforma: ajuste de nível e de R$/m², sem área, área total como reserva', () => {
    const nenhuma = fin({ ajustes: { nivelReforma: 'nenhuma' } })
    expect(nenhuma.itens.find((i) => i.chave === 'reforma')).toMatchObject({
      valorCentavos: 0,
      origem: 'usuario',
    })
    const leve = fin({ ajustes: { nivelReforma: 'leve' } })
    expect(item(leve.itens, 'reforma')).toBe(1_500_000)
    const pesada = fin({ reformaPadrao: 'pesada' })
    expect(item(pesada.itens, 'reforma')).toBe(7_500_000)
    const porM2 = fin({ ajustes: { numeros: { reforma_media_m2: 50_000 } } })
    expect(porM2.itens.find((i) => i.chave === 'reforma')).toMatchObject({
      valorCentavos: 2_500_000,
      origem: 'usuario',
    })
    const semArea = fin({ imovel: { areaPrivativaM2: undefined } })
    expect(item(semArea.itens, 'reforma')).toBe(0)
    expect(semArea.avisos).toContain('Sem a área do imóvel, a reforma não foi estimada.')
    const total = fin({ imovel: { areaPrivativaM2: undefined, areaTotalM2: 70 } })
    expect(item(total.itens, 'reforma')).toBe(5_600_000)
    const doEdital = fin({ analise: fazerAnalise({ area_privativa_m2: campo(42.5) }) })
    expect(item(doEdital.itens, 'reforma')).toBe(3_400_000)
  })

  it('casa não paga condomínio na posse; morar e alugar não esperam a venda', () => {
    const casa = calc({ imovel: { tipo: 'casa' } })
    expect(casa.resultado.itens.some((i) => i.chave === 'condominio_posse')).toBe(false)
    expect(calc({ perfil: { objetivo: 'morar' } }).mesesPosse).toBe(8)
    expect(calc({ perfil: { objetivo: 'alugar' } }).mesesPosse).toBe(8)
    // Sala comercial paga condomínio como apartamento (perguntas-bruno.md item 4).
    const sala = calc({ imovel: { tipo: 'comercial' } })
    expect(item(sala.resultado.itens, 'condominio_posse')).toBe(840_000)
    // Sem reforma, sem meses de reforma: 6 de desocupação + 6 até vender.
    expect(calc({ ajustes: { nivelReforma: 'nenhuma' } }).mesesPosse).toBe(12)
  })
})

describe('financiamento SAC e dinheiro necessário (C2)', () => {
  const comFinanciamento: Sobre = {
    imovel: { aceitaFinanciamento: true },
    perfil: { usaFinanciamento: true, rendaMensalCentavos: 2_000_000 },
  }

  it('financia até 80% do lance quando a renda comporta', () => {
    const r = fin(comFinanciamento)
    const i = taxaMensal(0.115)
    const financiado = 16_000_000
    const parcelas = somaParcelasSac(financiado, 420, i, 1, 14)
    expect(item(r.itens, 'juros_posse')).toBe(Math.round(parcelas))
    expect(r.custoTotalCentavos).toBe(27_410_000 + Math.round(parcelas))
    expect(r.dinheiroNecessarioCentavos).toBe(r.custoTotalCentavos - financiado)
    // Campos opcionais para a ficha mostrar a conta do financiamento (pedido serial #26).
    expect(r.financiadoCentavos).toBe(financiado)
    expect(r.primeiraParcelaCentavos).toBe(Math.round(parcelaSac(financiado, 420, i, 1)))
    expect(r.fgtsUsadoCentavos).toBeUndefined()
    expect(
      r.avisos.some((a) =>
        /^Conta com financiamento de R\$ 160 mil \(SAC, 420 meses, 1ª parcela de R\$ [\d.]+\), sujeito à aprovação do banco\.$/.test(
          a,
        ),
      ),
    ).toBe(true)
  })

  it('a renda limita o financiamento pela 1ª parcela', () => {
    const r = fin({
      ...comFinanciamento,
      perfil: { usaFinanciamento: true, rendaMensalCentavos: 500_000 },
    })
    const i = taxaMensal(0.115)
    const capacidade = Math.floor(150_000 / (1 / 420 + i))
    expect(parcelaSac(capacidade, 420, i, 1)).toBeLessThanOrEqual(150_000)
    const parcelas = Math.round(somaParcelasSac(capacidade, 420, i, 1, 14))
    expect(r.dinheiroNecessarioCentavos).toBe(27_410_000 + parcelas - capacidade)
  })

  it('sem aceitar financiamento, ou sem renda, a conta é à vista', () => {
    const naoAceita = fin({ perfil: comFinanciamento.perfil })
    expect(naoAceita.dinheiroNecessarioCentavos).toBe(27_410_000)
    expect(naoAceita.financiadoCentavos).toBeUndefined()
    expect(naoAceita.primeiraParcelaCentavos).toBeUndefined()
    expect(naoAceita.avisos).toContain('Este imóvel não aceita financiamento: a conta é à vista.')
    const naoSabe = fin({
      imovel: { aceitaFinanciamento: undefined },
      perfil: comFinanciamento.perfil,
    })
    expect(naoSabe.avisos).toContain(
      'Não sabemos se este imóvel aceita financiamento: a conta é à vista.',
    )
    const semRenda = fin({ ...comFinanciamento, perfil: { usaFinanciamento: true } })
    expect(semRenda.avisos).toContain('Informe sua renda para a conta considerar o financiamento.')
    expect(semRenda.dinheiroNecessarioCentavos).toBe(27_410_000)
    // Edital verificado dizendo "não" vence o CSV dizendo "sim".
    const edital = fin({
      ...comFinanciamento,
      analise: fazerAnalise({ aceita_financiamento: campo('nao') }),
    })
    expect(edital.dinheiroNecessarioCentavos).toBe(27_410_000)
  })

  it('FGTS só entra se o edital confirmar, e só no preço', () => {
    const perfil = { usaFgts: true, fgtsCentavos: 5_000_000 }
    const semEdital = fin({ perfil })
    expect(semEdital.dinheiroNecessarioCentavos).toBe(27_410_000)
    expect(semEdital.avisos).toContain(
      'O edital não confirma que aceita FGTS: a conta não usa seu FGTS.',
    )
    const comEdital = fin({ perfil, analise: fazerAnalise({ aceita_fgts: campo('sim') }) })
    expect(comEdital.dinheiroNecessarioCentavos).toBe(22_410_000)
    expect(comEdital.fgtsUsadoCentavos).toBe(5_000_000)
    const muitoFgts = fin({
      perfil: { usaFgts: true, fgtsCentavos: 90_000_000 },
      analise: fazerAnalise({ aceita_fgts: campo('sim') }),
    })
    expect(muitoFgts.dinheiroNecessarioCentavos).toBe(7_410_000)
  })
})

describe('retorno por objetivo (C3)', () => {
  it('revender pela avaliação: corretagem, IR e margem com avisos', () => {
    const r = fin()
    expect(r.valorMercadoCentavos).toBe(30_000_000)
    expect(r.valorMercadoOrigem).toBe('avaliacao')
    expect(item(r.itens, 'corretagem')).toBe(1_800_000)
    // Ganho sobre a aquisição: 30.000.000 − 1.800.000 − 26.290.000 = 1.910.000; IR 15%.
    expect(item(r.itens, 'ir')).toBe(286_500)
    expect(r.lucroBrutoCentavos).toBe(790_000)
    expect(r.lucroLiquidoCentavos).toBe(503_500)
    expect(r.margemLiquida).toBeCloseTo(503_500 / 27_410_000, 10)
    expect(r.avisos).toContain(AVISO_AVALIACAO)
    expect(r.avisos).toContain(AVISO_IR)
    expect(r.itens.filter((i) => i.momento === 'venda').map((i) => i.chave)).toEqual([
      'corretagem',
      'ir',
    ])
  })

  it('mediana do distrito vence a avaliação; ajuste vence tudo', () => {
    const mercado = { medianaMercadoM2Centavos: 800_000, medianaArrematacaoM2Centavos: 500_000 }
    const distrito = fin({ mercado })
    expect(distrito.valorMercadoCentavos).toBe(40_000_000)
    expect(distrito.valorMercadoOrigem).toBe('itbi_distrito')
    expect(distrito.medianaArrematacaoComparadaCentavos).toBe(25_000_000)
    expect(distrito.avisos).not.toContain(AVISO_AVALIACAO)
    const usuario = fin({ mercado, ajustes: { valorMercadoCentavos: 35_000_000 } })
    expect(usuario.valorMercadoCentavos).toBe(35_000_000)
    expect(usuario.valorMercadoOrigem).toBe('usuario')
    // Sem área, a mediana não serve: volta para a avaliação.
    const semArea = fin({ mercado, imovel: { areaPrivativaM2: undefined } })
    expect(semArea.valorMercadoOrigem).toBe('avaliacao')
  })

  it('IR nunca é negativo quando não há ganho', () => {
    const r = fin({ ajustes: { valorMercadoCentavos: 20_000_000 } })
    expect(item(r.itens, 'ir')).toBe(0)
    expect(r.lucroLiquidoCentavos).toBe(r.lucroBrutoCentavos)
  })

  it('alugar: rendimento e payback com o aluguel do FipeZAP', () => {
    const r = fin({ perfil: { objetivo: 'alugar' }, mercado: { aluguelM2Centavos: 5_000 } })
    // Custo total: aquisição 26.290.000 + posse de 8 meses (condomínio 480.000 + IPTU 160.000).
    expect(r.custoTotalCentavos).toBe(26_930_000)
    expect(r.aluguelMensalCentavos).toBe(250_000)
    const receita = 250_000 * 11 * 0.9
    const custos = 240_000 + 60_000
    expect(r.yieldLiquidoAnual).toBeCloseTo((receita - custos) / 26_930_000, 10)
    expect(r.paybackMeses).toBeCloseTo((26_930_000 / (receita - custos)) * 12, 8)
    expect(r.avisos).not.toContain(AVISO_IR)
    expect(r.itens.some((i) => i.momento === 'venda')).toBe(false)
  })

  it('alugar: ajuste do aluguel, financiamento e casa sem condomínio', () => {
    const r = fin({
      perfil: { objetivo: 'alugar', usaFinanciamento: true, rendaMensalCentavos: 2_000_000 },
      imovel: { tipo: 'casa', aceitaFinanciamento: true },
      ajustes: { aluguelMensalCentavos: 300_000 },
    })
    const i = taxaMensal(0.115)
    const juros = somaJurosSac(16_000_000, 420, i, 9, 20)
    const receita = 300_000 * 11 * 0.9
    const liquido = receita - (240_000 + juros)
    expect(r.yieldLiquidoAnual).toBeCloseTo(liquido / r.dinheiroNecessarioCentavos, 10)
  })

  it('alugar sem aluguel de referência, e prejuízo sem payback', () => {
    const sem = fin({ perfil: { objetivo: 'alugar' } })
    expect(sem.yieldLiquidoAnual).toBeUndefined()
    expect(sem.avisos).toContain(
      'Sem aluguel de referência para este imóvel: informe o aluguel esperado.',
    )
    const prejuizo = fin({
      perfil: { objetivo: 'alugar' },
      ajustes: { aluguelMensalCentavos: 1_000 },
    })
    expect(prejuizo.yieldLiquidoAnual).toBeLessThan(0)
    expect(prejuizo.paybackMeses).toBeUndefined()
  })

  it('morar: economia = valor de mercado − custo total', () => {
    const r = fin({ perfil: { objetivo: 'morar' } })
    expect(r.economiaCentavos).toBe(30_000_000 - 26_930_000)
    expect(r.margemLiquida).toBeUndefined()
    const semValor = fin({
      perfil: { objetivo: 'morar' },
      imovel: { avaliacaoCentavos: undefined },
    })
    expect(semValor.economiaCentavos).toBeUndefined()
  })

  it('calcularFinanceiro traz o lance máximo quando existe', () => {
    const e = fazerEntrada({ ajustes: { valorMercadoCentavos: 45_000_000 } })
    const r = calcularFinanceiro(e)
    expect(r.lanceMaximoCentavos).toBeGreaterThanOrEqual(20_000_000)
    const semLance = calcularFinanceiro(fazerEntrada())
    expect(semLance.lanceMaximoCentavos).toBeUndefined()
    expect(semLance.lanceMaximoMotivo).toBe('Nem o lance mínimo atinge sua margem.')
    expect(r.lanceMaximoMotivo).toBeUndefined()
  })
})

describe('aviso do valor de mercado sem área (revisão do PR #2)', () => {
  it('com mediana do distrito mas sem área, o aviso diz que falta a área', () => {
    const r = calcular(
      fazerEntrada({
        imovel: { areaPrivativaM2: undefined, areaTotalM2: undefined },
        mercado: { medianaMercadoM2Centavos: 1_000_000 },
      }),
    ).resultado
    expect(r.valorMercadoOrigem).toBe('avaliacao')
    expect(r.avisos).toContain(AVISO_AVALIACAO_SEM_AREA)
    expect(r.avisos).not.toContain(AVISO_AVALIACAO)
  })
})
