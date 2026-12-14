import { describe, expect, it } from 'vitest'
import { compatibilidadeSchema, type Compatibilidade } from '../contratos/regras'
import { faixaDinheiro } from './compatibilidade'
import { avaliarCompatibilidade } from './index'
import { campo, fazerAnalise, fazerEntrada, risco, type Sobre } from './testes/fabricas'

const compat = (sobre: Sobre = {}) => avaliarCompatibilidade(fazerEntrada(sobre))
const codigos = (c: Compatibilidade) => c.motivos.map((m) => m.codigo)

describe('compatibilidade e nota (C5)', () => {
  it('caso base: cabe, nota e motivos por peso', () => {
    const c = compat()
    expect(compatibilidadeSchema.parse(c)).toEqual(c)
    expect(c.resultado).toBe('cabe')
    // dinheiro 50 + 50 × 8.590.000/36.000.000; retorno pela margem de 1,8% (alvo 20%); risco 100;
    // região 100.
    expect(c.nota).toBe(61)
    expect(c.motivos).toEqual([
      { codigo: 'dinheiro_cabe', texto: 'Cabe com R$ 86 mil de folga', peso: 40 },
      { codigo: 'retorno', texto: 'Margem estimada de 1,8%', peso: 25 },
      {
        codigo: 'ocupacao_nao_informada',
        texto: 'Ocupação não informada: contamos 6 meses de desocupação',
        peso: 15,
      },
    ])
    expect(c.perfilId).toBe('prf_teste')
    expect(c.imovelId).toBe('imv_teste')
    expect(c.calculadaEm).toBe('2026-12-14T12:00:00.000Z')
    expect(c.financeiro.lanceMaximoCentavos).toBeUndefined()
  })

  it('faixas de dinheiro: apertado na reserva, apertado acima do dinheiro, não cabe', () => {
    const reserva = compat({ perfil: { dinheiroDisponivelCentavos: 30_000_000 } })
    expect(reserva.resultado).toBe('apertado')
    expect(reserva.motivos[0].texto).toBe('Apertado: usa R$ 4 mil da sua reserva')
    const acima = compat({ perfil: { dinheiroDisponivelCentavos: 26_000_000 } })
    expect(acima.resultado).toBe('apertado')
    expect(acima.motivos[0].texto).toBe('Apertado: passa R$ 14 mil do seu dinheiro')
    const naoCabe = compat({ perfil: { dinheiroDisponivelCentavos: 20_000_000 } })
    expect(naoCabe.resultado).toBe('nao_cabe')
    expect(naoCabe.motivos[0].texto).toBe('Faltam R$ 94 mil para caber')
    expect(naoCabe.nota).toBeLessThan(reserva.nota)
  })

  it('faixa de dinheiro nas bordas', () => {
    const e = fazerEntrada({ perfil: { dinheiroDisponivelCentavos: 0 } })
    expect(faixaDinheiro(e, 0)).toMatchObject({ resultado: 'cabe', pontos: 100 })
    expect(faixaDinheiro(e, 1)).toMatchObject({ resultado: 'nao_cabe', pontos: 0 })
    const cem = fazerEntrada({ perfil: { dinheiroDisponivelCentavos: 10_000_000 } })
    expect(faixaDinheiro(cem, 9_000_000)).toMatchObject({ resultado: 'cabe', pontos: 50 })
    expect(faixaDinheiro(cem, 11_000_000)).toMatchObject({ resultado: 'apertado', pontos: 0 })
    expect(faixaDinheiro(cem, 11_000_001).resultado).toBe('nao_cabe')
  })

  it('exclusões duras viram "não cabe" com o motivo na frente', () => {
    const cidade = compat({ perfil: { cidades: [{ uf: 'SP', cidade: 'Campinas' }] } })
    expect(cidade.resultado).toBe('nao_cabe')
    expect(cidade.motivos[0]).toEqual({
      codigo: 'fora_da_cidade',
      texto: 'Fora das cidades do seu perfil (SAO PAULO)',
      peso: 100,
    })
    const tipo = compat({ imovel: { tipo: 'terreno' } })
    expect(tipo.resultado).toBe('nao_cabe')
    expect(tipo.motivos[0].texto).toBe('Tipo fora do seu perfil (terreno)')
    const encerrado = compat({ imovel: { status: 'encerrado' } })
    expect(encerrado.resultado).toBe('nao_cabe')
    expect(codigos(encerrado)[0]).toBe('encerrado')
    // Exclusão também derruba a nota da região.
    expect(cidade.nota).toBeLessThan(compat().nota)
  })

  it('bairros: cidade inteira, bairro escolhido, distrito, fora e sem bairro', () => {
    const cidades = (bairros: string[]) => ({
      cidades: [{ uf: 'SP', cidade: 'São Paulo', bairros }],
    })
    expect(compat({ perfil: cidades([]) }).resultado).toBe('cabe')
    expect(compat({ perfil: cidades(['Moóca']) }).resultado).toBe('cabe')
    expect(
      compat({
        perfil: cidades(['Mooca']),
        imovel: { bairro: 'PARQUE DA MOOCA', distrito: 'MOOCA' },
      }).resultado,
    ).toBe('cabe')
    // Com o distrito do imóvel, não bater exclui.
    const fora = compat({ perfil: cidades(['Vila Mariana']), imovel: { distrito: 'MOOCA' } })
    expect(fora.resultado).toBe('nao_cabe')
    expect(fora.motivos[0].texto).toBe('Fora dos bairros que você escolheu (MOOCA)')
    // Sem o distrito (A5, fatia 3), o bairro do anúncio não prova que está fora: não exclui, perde
    // pontos de região e ganha um motivo (pedido serial #43).
    const dentro = compat({ perfil: cidades(['Mooca']) })
    const semDistrito = compat({ perfil: cidades(['Vila Mariana']) })
    expect(semDistrito.resultado).toBe('cabe')
    expect(codigos(semDistrito)).toContain('bairro_sem_confirmacao')
    expect(semDistrito.motivos.find((m) => m.codigo === 'bairro_sem_confirmacao')?.texto).toBe(
      'Bairro MOOCA: ainda não confirmamos se fica na região escolhida',
    )
    expect(semDistrito.nota).toBeLessThan(dentro.nota)
    const semBairro = compat({ perfil: cidades(['Vila Mariana']), imovel: { bairro: undefined } })
    expect(semBairro.resultado).toBe('cabe')
    expect(semBairro.motivos.find((m) => m.codigo === 'bairro_sem_confirmacao')?.texto).toBe(
      'Bairro não informado: ainda não confirmamos se fica na região escolhida',
    )
  })

  it('ocupado só exclui quando é firme (verificado ou ajuste) e o perfil não aceita', () => {
    const perfil = { aceitaOcupado: false }
    const verificado = compat({ perfil, analise: fazerAnalise({ ocupacao: campo('ocupado') }) })
    expect(verificado.resultado).toBe('nao_cabe')
    expect(codigos(verificado)).toEqual(['ocupado_nao_aceito', 'ocupado', 'retorno'])
    expect(verificado.motivos[1].texto).toBe('Ocupado: desocupação pode levar 6 meses')
    const ajuste = compat({ perfil, ajustes: { ocupado: true } })
    expect(ajuste.resultado).toBe('nao_cabe')
    const naoVerificado = compat({
      perfil,
      analise: fazerAnalise({ ocupacao: campo('ocupado', 'nao_verificado') }),
    })
    expect(naoVerificado.resultado).toBe('cabe')
    // Risco alto (40) + campo não verificado (10).
    expect(naoVerificado.nota).toBe(compat({ analise: fazerAnalise({}) }).nota - 10)
    expect(compat({ analise: fazerAnalise({ ocupacao: campo('ocupado') }) }).resultado).toBe('cabe')
  })

  it('reforma acima do aceito não exclui: vira motivo e risco médio', () => {
    const c = compat({ perfil: { aceitaReforma: 'leve' } })
    expect(c.resultado).toBe('cabe')
    expect(c.motivos.map((m) => m.texto)).toContain('Reforma estimada acima do que você aceita')
    expect(c.nota).toBe(compat().nota - 3)
    expect(
      compat({ perfil: { aceitaReforma: 'nenhuma' }, ajustes: { nivelReforma: 'nenhuma' } }).nota,
    ).toBe(compat({ ajustes: { nivelReforma: 'nenhuma' } }).nota)
  })

  it('riscos da análise: alto e médio pesam, baixo e repetido não', () => {
    const analise = fazerAnalise({}, [
      risco('preferencia_devedor', 'alto', 'O antigo dono pode recomprar'),
      risco('preferencia_devedor', 'alto'),
      risco('sem_visitacao', 'medio', 'Sem visita antes do leilão'),
      risco('divergencia_area', 'baixo'),
    ])
    const c = compat({ analise })
    // Risco: 100 − 40 − 15 = 45 → nota cai 0,2 × 55 = 11.
    expect(c.nota).toBe(compat({ analise: fazerAnalise({}) }).nota - 11)
    expect(c.motivos.map((m) => m.texto)).toEqual([
      'Cabe com R$ 86 mil de folga',
      'O antigo dono pode recomprar',
      'Margem estimada de 1,8%',
    ])
  })

  it('condomínio sem valor: risco alto derivado, sem repetir o da análise', () => {
    // No leilão (fora da regra dos 10% da venda direta), a dívida inteira é do comprador.
    const imovel = { modalidade: 'leilao_sfi' as const }
    const campos = { condominio_atrasado_responsavel: campo('comprador' as const) }
    const derivado = compat({ imovel, analise: fazerAnalise(campos) })
    expect(derivado.motivos[1].texto).toBe(
      'Dívida de condomínio por sua conta, sem valor informado',
    )
    const daAnalise = compat({
      imovel,
      analise: fazerAnalise(campos, [risco('divida_condominio_comprador', 'alto', 'Condomínio')]),
    })
    expect(daAnalise.nota).toBe(derivado.nota)
    expect(daAnalise.motivos[1].texto).toBe('Condomínio')
  })

  it('campos não verificados tiram pontos do risco', () => {
    const c = compat({
      imovel: { modalidade: 'leilao_sfi' },
      analise: fazerAnalise({
        comissao_leiloeiro: campo(0.05, 'nao_verificado'),
        valor_avaliacao: campo(30_000_000, 'nao_verificado'),
        iptu_atrasado_responsavel: campo('comprador', 'nao_verificado'),
      }),
    })
    // Avaliação não verificada perde para o CSV: entram só comissão e IPTU.
    const base = compat({ imovel: { modalidade: 'leilao_sfi' }, analise: fazerAnalise({}) })
    expect(c.nota).toBe(base.nota - 4)
  })

  it('retorno: alugar e morar têm motivos próprios; sem dado o retorno fica neutro', () => {
    const alugar = compat({ perfil: { objetivo: 'alugar' }, mercado: { aluguelM2Centavos: 5_000 } })
    expect(alugar.motivos.map((m) => m.texto)).toContain('Rendimento estimado de 8,1% ao ano')
    const semAluguel = compat({ perfil: { objetivo: 'alugar' } })
    expect(codigos(semAluguel)).not.toContain('retorno')
    const morar = compat({ perfil: { objetivo: 'morar' } })
    expect(morar.motivos.map((m) => m.texto)).toContain(
      'Custa R$ 31 mil abaixo do valor de mercado',
    )
    const caro = compat({
      perfil: { objetivo: 'morar' },
      ajustes: { valorMercadoCentavos: 20_000_000 },
    })
    expect(caro.motivos.map((m) => m.texto)).toContain('Custa R$ 69 mil acima do valor de mercado')
    const semValor = compat({
      perfil: { objetivo: 'morar' },
      imovel: { avaliacaoCentavos: undefined },
    })
    expect(codigos(semValor)).not.toContain('retorno')
    const positiva = compat({ ajustes: { valorMercadoCentavos: 45_000_000 } })
    expect(positiva.motivos.map((m) => m.texto)).toContain('Margem estimada de 45,6%')
    expect(positiva.financeiro.lanceMaximoCentavos).toBeGreaterThan(20_000_000)
    // Alvo zero: qualquer ganho dá o máximo do componente.
    const pouca = compat({ ajustes: { valorMercadoCentavos: 36_000_000 } })
    const alvoZero = compat({
      perfil: { margemAlvo: 0 },
      ajustes: { valorMercadoCentavos: 36_000_000 },
    })
    expect(alvoZero.nota).toBeGreaterThan(pouca.nota)
  })

  it('pesos zerados dão nota 0; a nota fica sempre entre 0 e 100', () => {
    const zero = compat({
      premissas: { peso_dinheiro: 0, peso_retorno: 0, peso_risco: 0, peso_regiao: 0 },
    })
    expect(zero.nota).toBe(0)
    const ruim = compat({
      perfil: { dinheiroDisponivelCentavos: 0, cidades: [{ uf: 'RJ', cidade: 'Rio de Janeiro' }] },
      imovel: { tipo: 'rural' },
      ajustes: { valorMercadoCentavos: 1 },
      analise: fazerAnalise({}, [risco('a', 'alto'), risco('b', 'alto'), risco('c', 'alto')]),
    })
    expect(ruim.nota).toBe(0)
    expect(ruim.motivos).toHaveLength(3)
  })

  it('nenhum texto recomenda compra', () => {
    const proibidas = /recomend|compre|bom negócio|vale a pena|oportunidade/i
    const cenarios: Sobre[] = [
      {},
      { perfil: { objetivo: 'alugar' }, mercado: { aluguelM2Centavos: 5_000 } },
      { perfil: { objetivo: 'morar', usaFinanciamento: true } },
      { imovel: { cidade: 'Campinas' }, perfil: { usaFgts: true, fgtsCentavos: 1 } },
      { analise: fazerAnalise({ condominio_atrasado_responsavel: campo('comprador') }) },
    ]
    for (const sobre of cenarios) {
      const c = compat(sobre)
      const textos = [
        ...c.motivos.map((m) => m.texto),
        ...c.financeiro.avisos,
        ...c.financeiro.itens.map((i) => i.rotulo),
      ]
      for (const texto of textos) expect(texto).not.toMatch(proibidas)
    }
  })
})

describe('correções da revisão do PR #2', () => {
  it('ajuste "desocupado" desmente o risco `ocupado` da análise (não pesa nem vira motivo)', () => {
    const analise = fazerAnalise({ ocupacao: campo('ocupado') }, [risco('ocupado', 'alto')])
    const com = compat({ analise, ajustes: { ocupado: false } })
    expect(codigos(com)).not.toContain('ocupado')
    expect(com.motivos.map((m) => m.texto).join(' ')).not.toMatch(/desocupação pode levar 0/)
    const semRisco = compat({
      analise: fazerAnalise({ ocupacao: campo('ocupado') }),
      ajustes: { ocupado: false },
    })
    expect(com.nota).toBe(semRisco.nota)
  })

  it('o risco `ocupacao_nao_informada` da análise não aparece duas vezes nos motivos', () => {
    const c = compat({ analise: fazerAnalise({}, [risco('ocupacao_nao_informada', 'medio')]) })
    expect(codigos(c).filter((x) => x === 'ocupacao_nao_informada')).toHaveLength(1)
  })

  it('imóvel excluído não mostra "Cabe com R$ … de folga"', () => {
    const c = compat({ perfil: { cidades: [{ uf: 'SP', cidade: 'Campinas' }] } })
    expect(c.resultado).toBe('nao_cabe')
    expect(codigos(c)).not.toContain('dinheiro_cabe')
  })

  it('data do 1º leilão `nao_verificado` que escolhe a praça entra como não verificada', () => {
    const campos = {
      data_leilao_1: campo('2026-12-01T10:00:00Z', 'nao_verificado'),
      lance_minimo_1: campo(30_000_000),
      lance_minimo_2: campo(18_000_000),
    }
    const naoVerificada = compat({ analise: fazerAnalise(campos) })
    const verificada = compat({
      analise: fazerAnalise({ ...campos, data_leilao_1: campo('2026-12-01T10:00:00Z') }),
    })
    expect(naoVerificada.financeiro.avisos.length).toBeGreaterThan(
      verificada.financeiro.avisos.length,
    )
    expect(naoVerificada.nota).toBeLessThan(verificada.nota)
  })
})
