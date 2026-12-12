// Peças puras da análise: máscara de PII, normalização, conferência no trecho, parser das citações,
// riscos e filtro do resumo. Dados sintéticos (fixtures/analise).
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { cpfSintetico } from '../../fixtures/analise/pii-sintetica'
import { candidatoDaChave } from './extracao'
import { centavos, dataIso, fracao, area, numeroBrasileiro } from './normalizacao'
import { valorNoTrecho } from './conferencia'
import { linhasComCitacoes, type BlocoDaResposta, type MapaDoPedido } from './parser'
import { cifrarMapa, decifrarMapa, mascararPII, temCpf } from './pii'
import { recortarDocumento } from './pedidos'
import { avisoDePaginasSemTexto, lerRiscos, limparResumo, temTermoProibido } from './riscos'

const CPF_FORMATADO = /\d{3}\.\d{3}\.\d{3}-\d{2}/

describe('máscara de PII', () => {
  it('troca CPF (com e sem pontuação) e RG por placeholders estáveis', () => {
    const cpf = cpfSintetico('529982247')
    const cpfSemPontos = cpfSintetico('529982247', false)
    const outro = cpfSintetico('123456789')
    const { paginas, mapa } = mascararPII([
      `Venda a PESSOA SINTÉTICA A, CPF ${cpf}, RG 12.345.678-9 SSP/SP.`,
      `Devedora com CPF ${cpfSemPontos} e cônjuge com CPF ${outro}.`,
    ])
    expect(paginas[0]).toBe('Venda a [NOME_1], CPF [CPF_1], RG [RG_1] SSP/SP.')
    // O mesmo CPF, escrito de outro jeito, recebe o mesmo marcador.
    expect(paginas[1]).toBe('Devedora com CPF [CPF_1] e cônjuge com CPF [CPF_2].')
    expect(mapa).toEqual({
      '[NOME_1]': 'PESSOA SINTÉTICA A',
      '[CPF_1]': cpf,
      '[RG_1]': '12.345.678-9',
      '[CPF_2]': outro,
    })
    expect(paginas.join('\n')).not.toMatch(CPF_FORMATADO)
  })

  it('nomes de pessoa física em contexto claro viram [NOME_n]; empresa e banco ficam (pedido #67)', () => {
    const { paginas, mapa } = mascararPII([
      [
        'R.2 - Alienação fiduciária à Caixa Econômica Federal, devedora Fulana Sintética de Teste.',
        'Imóvel ocupado por Beltrano Exemplo Silva; proprietário: Fulana Sintética de Teste.',
        'Penhora em favor de Ciclano Fictício Souza. Hipoteca em favor do Banco Sintético S.A.',
        'Venda a Construtora Exemplo Ltda. Cônjuge: Maria Inventada Costa.',
        'DEVEDORES FIDUCIANTES: JOAO SINTETICO PEREIRA E MARIA SINTETICA PEREIRA.',
        'Leiloeiro Oficial: Leilões Exemplo Sintético Ltda. Rua Sintética, 100.',
        'Proprietário:',
        'Tício Quebrado Sintético, brasileiro.',
      ].join('\n'),
    ])
    const texto = paginas[0]!
    for (const nome of [
      'Fulana Sintética de Teste',
      'Beltrano Exemplo Silva',
      'Ciclano Fictício Souza',
      'Maria Inventada Costa',
      'JOAO SINTETICO PEREIRA',
      'Tício Quebrado Sintético',
    ]) {
      expect(texto).not.toContain(nome)
    }
    // O mesmo nome nas duas linhas recebe o mesmo marcador.
    expect(texto.match(/\[NOME_1\]/g)).toHaveLength(2)
    expect(texto).toContain('Caixa Econômica Federal')
    expect(texto).toContain('Banco Sintético S.A.')
    expect(texto).toContain('Construtora Exemplo Ltda')
    expect(texto).toContain('Leilões Exemplo Sintético Ltda')
    expect(texto).toContain('Rua Sintética, 100')
    expect(Object.keys(mapa).filter((k) => k.startsWith('[NOME_'))).toHaveLength(6)
  })

  it('não mascara número que não é CPF válido nem CNPJ', () => {
    // Montado em tempo de execução: o CI recusa número com cara de CPF escrito no repositório.
    const invalido = ['111', '222', '333'].join('.') + '-44'
    const texto = `Processo ${invalido}; CNPJ 00.360.305/0001-04; valor R$ 350.000,00.`
    expect(mascararPII([texto]).paginas[0]).toBe(texto)
  })

  it('acha CPF válido em qualquer texto (a trava antes de chamar o LLM)', () => {
    expect(temCpf(`dados: ${cpfSintetico('987654321')}`)).toBe(true)
    expect(temCpf('sem dado pessoal: [CPF_1]')).toBe(false)
  })

  it('cifra o mapa com a chave e o sha256 do documento e decifra de volta', async () => {
    const mapa = { '[CPF_1]': cpfSintetico('529982247') }
    const sha = 'a'.repeat(64)
    const cifrado = await cifrarMapa(mapa, sha, env.CHAVE_CIFRA_PII)
    expect(cifrado).not.toBeNull()
    expect(cifrado).not.toContain(mapa['[CPF_1]'])
    expect(await decifrarMapa(cifrado!, sha, env.CHAVE_CIFRA_PII)).toEqual(mapa)
    // Outro documento (AAD diferente) não abre o mapa.
    await expect(decifrarMapa(cifrado!, 'b'.repeat(64), env.CHAVE_CIFRA_PII)).rejects.toThrow()
    expect(await cifrarMapa({}, sha, env.CHAVE_CIFRA_PII)).toBeNull()
  })
})

describe('normalização', () => {
  it('converte dinheiro, datas, percentuais e áreas do jeito brasileiro', () => {
    expect(centavos('R$ 350.000,00')).toBe(35_000_000)
    expect(centavos('150 mil')).toBe(15_000_000)
    expect(centavos('R$ 1,2 milhão')).toBe(120_000_000)
    expect(numeroBrasileiro('150.000')).toBe(150_000)
    expect(dataIso('10/02/2027 às 10h00')).toBe('2027-02-10T10:00:00-03:00')
    expect(dataIso('24 de fevereiro de 2027')).toBe('2027-02-24')
    expect(fracao('5% (cinco por cento)')).toBe(0.05)
    expect(area('65,40 m²')).toBe(65.4)
  })
})

describe('conferência no trecho', () => {
  const trecho = 'Avaliação R$ 350.000,00 - Lance mínimo 1º leilão R$ 280.000,00'

  it('confirma o valor que está no trecho, mesmo com quebra de linha', () => {
    expect(valorNoTrecho('dinheiro', 35_000_000, trecho)).toBe(true)
    expect(valorNoTrecho('dinheiro', 28_000_000, 'Lance mínimo R$ 280.\n000,00')).toBe(true)
    expect(
      valorNoTrecho('data', '2027-02-10T10:00:00-03:00', '1º leilão: 10/02/2027 às 10h00'),
    ).toBe(true)
    expect(valorNoTrecho('fracao', 0.05, 'Comissão do leiloeiro: 5% do lance')).toBe(true)
    expect(valorNoTrecho('area', 65.4, 'área privativa de 65,40 m²')).toBe(true)
  })

  it('recusa um dígito trocado (a tolerância é para a quebra do PDF, não para o número)', () => {
    expect(valorNoTrecho('dinheiro', 36_000_000, trecho)).toBe(false)
    expect(valorNoTrecho('data', '2027-02-11', '1º leilão: 10/02/2027')).toBe(false)
  })
})

describe('parser das citações', () => {
  const mapa: MapaDoPedido = { documentos: [{ id: 'doc_edital', paginas: [1, 2, 7] }] }
  const citacao = (bloco: number, texto: string) => ({
    type: 'content_block_location',
    cited_text: texto,
    document_index: 0,
    start_block_index: bloco,
    end_block_index: bloco + 1,
  })

  it('junta linha partida em blocos e leva a página certa do recorte', () => {
    const blocos: BlocoDaResposta[] = [
      { type: 'text', text: 'ocupacao: ' },
      { type: 'text', text: 'ocupado', citations: [citacao(2, 'Página 7:\nImóvel ocupado')] },
      { type: 'text', text: '\nvalor_divida: nao_informado\n' },
    ]
    expect(linhasComCitacoes(blocos, mapa)).toEqual([
      {
        chave: 'ocupacao',
        lista: false,
        valor: 'ocupado',
        citacoes: [{ documentoId: 'doc_edital', pagina: 7, trecho: 'Página 7:\nImóvel ocupado' }],
      },
      { chave: 'valor_divida', lista: false, valor: 'nao_informado', citacoes: [] },
    ])
  })

  it('confere o campo: sem citação, fora do enum e valor fora do trecho não passam', () => {
    const linha = (valor: string, trecho?: string) => [
      {
        chave: 'valor_avaliacao',
        lista: false,
        valor,
        citacoes: trecho ? [{ documentoId: 'doc', pagina: 1, trecho }] : [],
      },
    ]
    const ok = candidatoDaChave(
      'valor_avaliacao',
      linha('R$ 350.000,00', 'Avaliação R$ 350.000,00'),
      'haiku',
    )
    expect(ok.campo).toMatchObject({ valor: 35_000_000, status: 'verificado' })
    const fora = candidatoDaChave(
      'valor_avaliacao',
      linha('R$ 360.000,00', 'Avaliação R$ 350.000,00'),
      'haiku',
    )
    expect(fora).toMatchObject({
      campo: { status: 'nao_verificado' },
      motivo: 'valor_fora_do_trecho',
    })
    const semCitacao = candidatoDaChave('valor_avaliacao', linha('R$ 350.000,00'), 'haiku')
    expect(semCitacao.motivo).toBe('sem_citacao')
    const foraDoEnum = candidatoDaChave(
      'ocupacao',
      [
        {
          chave: 'ocupacao',
          lista: false,
          valor: 'talvez',
          citacoes: [{ documentoId: 'doc', pagina: 1, trecho: 'x' }],
        },
      ],
      'haiku',
    )
    expect(foraDoEnum.motivo).toBe('fora_do_enum')
    // Enum com a opção "nao_informado" guarda a opção (as regras comparam o valor).
    expect(candidatoDaChave('ocupacao', [], 'haiku').campo).toMatchObject({
      valor: 'nao_informado',
      status: 'nao_informado',
    })
    expect(candidatoDaChave('valor_divida', [], 'haiku').campo).toMatchObject({
      valor: null,
      status: 'nao_informado',
    })
  })
})

describe('recorte do edital longo (§8)', () => {
  it('manda a página do imóvel (só as linhas dele numa lista), o resumo e as condições', () => {
    const longa = 'x'.repeat(80_000)
    const lista = [
      '8787700099901 - outro imóvel',
      '8787700012345 - Rua Exemplo, Avaliação R$ 350.000,00',
      '8787700099902 - outro imóvel',
      '8787700099903 - outro imóvel',
    ].join('\n')
    const paginas = recortarDocumento(
      {
        id: 'doc',
        tipo: 'edital',
        paginas: [
          'resumo',
          'condições de pagamento e despesas',
          longa,
          longa,
          longa,
          longa,
          longa,
          longa,
          longa,
          lista,
        ],
      },
      '8787700012345',
    )
    expect(paginas.map((p) => p.pagina)).toEqual([1, 2, 10])
    expect(paginas.at(-1)!.texto).toBe('8787700012345 - Rua Exemplo, Avaliação R$ 350.000,00')
  })
})

describe('riscos e resumo', () => {
  const mapa: MapaDoPedido = { documentos: [{ id: 'doc', paginas: [1] }] }

  it('lê só códigos do catálogo, sem repetir, e o resumo', () => {
    const blocos: BlocoDaResposta[] = [
      { type: 'text', text: 'risco: ocupado | alto | Imóvel ocupado | Precisa desocupar.\n' },
      { type: 'text', text: 'risco: ocupado | baixo | Repetido | x\n' },
      { type: 'text', text: 'risco: inventado | alto | Fora | x\n' },
      { type: 'text', text: 'risco: sem_visitacao | grave | Sem visita | Não dá para visitar.\n' },
      { type: 'text', text: 'resumo: Apartamento ocupado. Pagamento à vista.' },
    ]
    const lidos = lerRiscos(blocos, mapa)
    expect(lidos.riscos.map((r) => [r.codigo, r.nivel])).toEqual([
      ['ocupado', 'alto'],
      ['sem_visitacao', 'medio'],
    ])
    expect(lidos.descartados).toEqual(['inventado'])
    expect(lidos.resumo).toBe('Apartamento ocupado. Pagamento à vista.')
  })

  it('pega recomendação de compra e tira só as frases com o termo', () => {
    expect(temTermoProibido('Recomendamos a compra.')).toBe(true)
    expect(temTermoProibido('Compre já.')).toBe(true)
    expect(temTermoProibido('Parece um bom negócio.')).toBe(true)
    expect(temTermoProibido('O comprador paga o IPTU.')).toBe(false)
    expect(limparResumo('Imóvel ocupado. Vale a pena arrematar. Pagamento à vista.')).toBe(
      'Imóvel ocupado. Pagamento à vista.',
    )
  })

  it('tira recomendação de compra também do título e da explicação do risco', () => {
    const blocos: BlocoDaResposta[] = [
      {
        type: 'text',
        text: 'risco: ocupado | alto | Compre mesmo assim | Imóvel ocupado. Recomendamos arrematar.\n',
      },
    ]
    const [risco] = lerRiscos(blocos, mapa).riscos
    expect(risco).toMatchObject({ titulo: 'ocupado', explicacao: 'Imóvel ocupado.' })
  })

  it('avisa as páginas que eram imagem e não foram lidas', () => {
    expect(avisoDePaginasSemTexto([{ tipo: 'matricula', paginas: [3] }])).toBe(
      'Atenção: a página 3 da matrícula é imagem e não foi lida; confira no PDF original.',
    )
    expect(avisoDePaginasSemTexto([{ tipo: 'edital', paginas: [] }])).toBeNull()
  })
})
