import { describe, expect, it } from 'vitest'
import csvSintetico from '../../fixtures/coleta/Lista_imoveis_SP.sintetico.utf8.csv?raw'
import robotsCaixa from '../../fixtures/coleta/robots-caixa.sintetico.txt?raw'
import { imovelBrutoSchema, type ImovelBruto } from '../contratos/dominio'
import {
  coletorCaixa,
  decodificarCsv,
  FormatoInesperado,
  lerCsvCaixa,
  modalidadeDaCaixa,
  normalizarLinhaCaixa,
  RobotsNaoPermite,
  urlDoCsv,
} from './caixa'
import { criarFetchDaColeta } from './rede'
import { codificarCp1252, redeSimulada, semEspera } from './testes/rede-simulada'

const CABECALHO =
  ' N° do imóvel;UF;Cidade;Bairro;Endereço;Preço;Valor de avaliação;Desconto;Financiamento;Descrição;Modalidade de venda;Link de acesso'

describe('CSV da Caixa', () => {
  it('decodifica windows-1252 (acentos e a faixa 0x80–0x9F)', () => {
    expect(decodificarCsv(codificarCp1252('Imóvel; ação; €'))).toBe('Imóvel; ação; €')
  })

  it('pula a linha em branco e a de título, guarda a data de geração e faz trim', () => {
    const csv = lerCsvCaixa(csvSintetico)
    expect(csv.dataGeracao).toBe('2026-12-10')
    expect(csv.linhas).toHaveLength(30)
    expect(csv.linhas[0]).toMatchObject({ id: '8800000000001', uf: 'SP', cidade: 'SAO PAULO' })
  })

  it('aceita o CSV sem a linha de título e com CRLF', () => {
    const texto = `${CABECALHO}\r\n 12345678 ;SP ;SANTOS ;; RUA X ;1,00;2,00;50.00;Sim;Casa;Venda Online;x\r\n\r\n`
    const csv = lerCsvCaixa(texto)
    expect(csv.dataGeracao).toBeNull()
    expect(csv.linhas).toEqual([expect.objectContaining({ id: '12345678', endereco: 'RUA X' })])
  })

  it('sem cabeçalho ou sem coluna conhecida, falha com FormatoInesperado', () => {
    expect(() => lerCsvCaixa('a;b;c\n1;2;3')).toThrow(FormatoInesperado)
    expect(() => lerCsvCaixa(CABECALHO.replace('Preço', 'Valor'))).toThrow(/"preco"/)
  })

  it.each([
    ['Leilão SFI - Edital Único', 'leilao_sfi'],
    ['Licitação Aberta', 'licitacao_aberta'],
    ['Venda Direta Online', 'venda_direta_online'],
    ['Venda Online', 'venda_online'],
    ['Concorrência Nova', 'outra'],
  ] as const)('modalidade "%s" → %s', (texto, modalidade) => {
    expect(modalidadeDaCaixa(texto)).toBe(modalidade)
  })

  it('normaliza as 30 linhas da fixture no contrato ImovelBruto', () => {
    const { linhas } = lerCsvCaixa(csvSintetico)
    const imoveis = linhas.map((linha) => normalizarLinhaCaixa(linha, 'SP'))
    expect(imoveis.every((resultado) => resultado.ok)).toBe(true)
    for (const resultado of imoveis) {
      if (resultado.ok) expect(imovelBrutoSchema.parse(resultado.imovel)).toEqual(resultado.imovel)
    }
    const modalidades = new Set(imoveis.map((r) => r.ok && r.imovel.modalidade))
    expect(modalidades).toEqual(
      new Set(['leilao_sfi', 'licitacao_aberta', 'venda_direta_online', 'venda_online']),
    )
  })

  it('ID de 8 dígitos vira 13, e a matrícula usa o ID completo', () => {
    const { linhas } = lerCsvCaixa(csvSintetico)
    const resultado = normalizarLinhaCaixa(
      linhas.find((l) => l.id === '99900013')!,
      'SP',
    )
    expect(resultado).toMatchObject({
      ok: true,
      imovel: {
        chaveFonte: '0000099900013',
        precoCentavos: 41370554,
        avaliacaoCentavos: 54164119,
        descontoFracao: 0.2362,
        aceitaFinanciamento: false,
        modalidade: 'venda_online',
        natureza: 'extrajudicial',
        documentos: [
          {
            tipo: 'matricula',
            url: 'https://venda-imoveis.caixa.gov.br/editais/matricula/SP/0000099900013.pdf',
          },
        ],
      },
    })
  })

  it('linha sem ID válido é rejeitada com motivo', () => {
    const { linhas } = lerCsvCaixa(
      `${CABECALHO}\nABC;SP;SANTOS;;R;1,00;1,00;0;Sim;Casa;Venda Online;x`,
    )
    expect(normalizarLinhaCaixa(linhas[0]!, 'SP')).toEqual({
      ok: false,
      motivo: 'ID do imóvel inválido',
    })
  })
})

describe('coletor da Caixa', () => {
  const ROBOTS = 'https://venda-imoveis.caixa.gov.br/robots.txt'

  async function listar(rede: ReturnType<typeof redeSimulada>): Promise<ImovelBruto[]> {
    const eventos: string[] = []
    const ctx = {
      fetch: criarFetchDaColeta({ fetch: rede.fetch, esperar: semEspera }),
      agora: () => new Date('2026-12-12T08:00:00Z'),
      log: (evento: string) => void eventos.push(evento),
    }
    const saida: ImovelBruto[] = []
    for await (const imovel of coletorCaixa(['SP']).listar(ctx)) saida.push(imovel)
    return saida
  }

  it('lê o robots.txt antes e depois baixa só o CSV da UF', async () => {
    const rede = redeSimulada({
      [ROBOTS]: () => new Response(robotsCaixa),
      [urlDoCsv('SP')]: () => new Response(codificarCp1252(csvSintetico)),
    })
    const imoveis = await listar(rede)
    expect(rede.pedidas).toEqual([ROBOTS, urlDoCsv('SP')])
    expect(imoveis).toHaveLength(30)
    expect(imoveis[0]!.endereco).toBe('RUA DAS ACÁCIAS FICTÍCIAS, N. 2373, Apto 12, BL 2')
  })

  it('robots.txt que proíbe o CSV para a coleta sem baixar nada', async () => {
    const rede = redeSimulada({
      [ROBOTS]: () => new Response('User-agent: *\nDisallow: /listaweb/\n'),
    })
    await expect(listar(rede)).rejects.toThrow(RobotsNaoPermite)
    expect(rede.pedidas).toEqual([ROBOTS])
  })

  it('CSV com erro HTTP falha a coleta inteira', async () => {
    const rede = redeSimulada({
      [ROBOTS]: () => new Response(robotsCaixa),
      [urlDoCsv('SP')]: () => new Response('erro', { status: 500 }),
    })
    await expect(listar(rede)).rejects.toThrow(/respondeu 500/)
  })
})

describe('correções da revisão do PR #2', () => {
  const linha = (meio: string) =>
    `${CABECALHO}\n 8800000000001 ;SP ;SAO PAULO ;MOOCA ;RUA X, N. 1 ;100.000,00;200.000,00;50.00;Não;${meio};Venda Online;https://venda-imoveis.caixa.gov.br/sistema/detalhe-imovel.asp?hdnimovel=8800000000001`

  it('aspas soltas no meio do campo não desalinham as colunas', () => {
    const [registro] = lerCsvCaixa(linha('Sala 2" com vista; ruim')).linhas
    // A descrição tem um `;` fora de aspas: vira duas colunas, mas a modalidade e o link ficam no lugar.
    expect(registro).toMatchObject({ preco: '100.000,00', descricao: 'Sala 2" com vista' })
    const [semPontoEVirgula] = lerCsvCaixa(linha('Sala 2" com vista')).linhas
    expect(semPontoEVirgula).toMatchObject({
      descricao: 'Sala 2" com vista',
      modalidade: 'Venda Online',
      link: expect.stringContaining('venda-imoveis.caixa.gov.br'),
    })
  })

  it('link oficial só aceita https no domínio da Caixa', () => {
    const [registro] = lerCsvCaixa(linha('Casa')).linhas
    for (const link of [
      'javascript:alert(1)',
      'https://golpe.exemplo/x',
      'http://venda-imoveis.caixa.gov.br/x',
    ]) {
      const resultado = normalizarLinhaCaixa({ ...registro!, link }, 'SP')
      expect(resultado.ok && resultado.imovel.linkOficial).toMatch(
        /^https:\/\/venda-imoveis\.caixa\.gov\.br\/sistema\/detalhe-imovel/,
      )
    }
  })
})
