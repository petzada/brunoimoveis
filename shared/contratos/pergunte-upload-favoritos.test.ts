// Contratos da fatia 4: chat (F14), upload (F8), favoritos e comparação (F10). Dados sintéticos.
import { describe, expect, it } from 'vitest'
import {
  alvoDoChatSchema,
  lerEventosDoChat,
  linhaDoEventoDoChat,
  perguntaDoChatSchema,
  TAMANHO_MAXIMO_DA_PERGUNTA,
  type EventoDoChat,
  type MensagemDoChat,
} from './chat'
import { MAXIMO_NA_COMPARACAO, pedidoDeComparacaoSchema, pedidoDeFavoritoSchema } from './favoritos'
import { ehIdCom, novoId } from './ids'
import { CODIGOS_DE_ERRO, erroDaApiSchema, STATUS_DO_ERRO } from './respostas'
import {
  apagarUploadEm,
  ehPdf,
  linkDeEditalSeguro,
  motivoDaFalhaDoUpload,
  pedidoDeUploadPorLinkSchema,
  TAMANHO_MAXIMO_DO_UPLOAD,
} from './upload'

const mensagem = (papel: 'usuario' | 'assistente', texto: string): MensagemDoChat => ({
  id: novoId('msg'),
  papel,
  texto,
  citacoes: [],
  criadoEm: '2026-12-12T12:00:00.000Z',
})

function streamDe(pedacos: string[]): ReadableStream<Uint8Array> {
  const codificador = new TextEncoder()
  return new ReadableStream({
    start(controle) {
      for (const pedaco of pedacos) controle.enqueue(codificador.encode(pedaco))
      controle.close()
    },
  })
}

describe('ids', () => {
  it('ehIdCom reconhece o formato de novoId', () => {
    expect(ehIdCom('imv', novoId('imv'))).toBe(true)
    expect(ehIdCom('imv', novoId('ana'))).toBe(false)
    expect(ehIdCom('imv', 'imv_teste')).toBe(false)
    expect(ehIdCom('imv', 42)).toBe(false)
  })
})

describe('chat', () => {
  it('a pergunta é aparada e tem teto de tamanho', () => {
    expect(perguntaDoChatSchema.parse({ pergunta: '  Está ocupado?  ' })).toEqual({
      pergunta: 'Está ocupado?',
    })
    expect(perguntaDoChatSchema.safeParse({ pergunta: '   ' }).success).toBe(false)
    expect(
      perguntaDoChatSchema.safeParse({ pergunta: 'a'.repeat(TAMANHO_MAXIMO_DA_PERGUNTA + 1) })
        .success,
    ).toBe(false)
  })

  it('o alvo é um imóvel ou uma análise, com o id do prefixo certo', () => {
    expect(alvoDoChatSchema.safeParse({ tipo: 'imovel', imovelId: novoId('imv') }).success).toBe(
      true,
    )
    expect(alvoDoChatSchema.safeParse({ tipo: 'analise', analiseId: novoId('imv') }).success).toBe(
      false,
    )
  })

  it('o stream NDJSON vai e volta, mesmo com linhas partidas entre pedaços', async () => {
    const eventos: EventoDoChat[] = [
      { tipo: 'texto', texto: 'O edital diz que o imóvel está ' },
      { tipo: 'texto', texto: 'ocupado.' },
      {
        tipo: 'citacao',
        citacao: {
          documentoId: 'doc_1',
          pagina: 2,
          trecho: 'encontra-se ocupado',
          inicio: 0,
          fim: 39,
        },
      },
      {
        tipo: 'fim',
        pergunta: mensagem('usuario', 'Está ocupado?'),
        resposta: mensagem('assistente', 'O edital diz que o imóvel está ocupado.'),
        cota: { limite: 300, usados: 1, restantes: 299 },
      },
    ]
    const texto = eventos.map(linhaDoEventoDoChat).join('')
    const pedacos = [texto.slice(0, 7), texto.slice(7, 90), texto.slice(90)]
    const lidos: EventoDoChat[] = []
    for await (const evento of lerEventosDoChat(streamDe(pedacos))) lidos.push(evento)
    expect(lidos).toEqual(eventos)
  })

  it('evento fora do contrato não é escrito nem lido', async () => {
    expect(() =>
      linhaDoEventoDoChat({ tipo: 'erro', codigo: 'outro' as never, erro: 'x' }),
    ).toThrow()
    const lidos = lerEventosDoChat(streamDe(['{"tipo":"desconhecido"}\n']))
    await expect(lidos.next()).rejects.toThrow()
  })

  it('a citação não pode terminar antes de começar', () => {
    expect(() =>
      linhaDoEventoDoChat({
        tipo: 'citacao',
        citacao: { documentoId: 'doc_1', pagina: 1, trecho: 't', inicio: 5, fim: 2 },
      }),
    ).toThrow()
  })
})

describe('upload', () => {
  it('reconhece PDF pelo magic number', () => {
    expect(ehPdf(new TextEncoder().encode('%PDF-1.7\n…'))).toBe(true)
    expect(ehPdf(new TextEncoder().encode('<html>'))).toBe(false)
    expect(ehPdf(new Uint8Array())).toBe(false)
    expect(TAMANHO_MAXIMO_DO_UPLOAD).toBe(31_457_280)
  })

  it('link só https, de domínio público, sem credenciais nem IP', () => {
    expect(linkDeEditalSeguro('https://www.exemplo.com.br/edital.pdf')?.hostname).toBe(
      'www.exemplo.com.br',
    )
    for (const ruim of [
      'http://www.exemplo.com.br/edital.pdf',
      'https://usuario:senha@exemplo.com.br/a.pdf',
      'https://exemplo.com.br:8443/a.pdf',
      'https://10.0.0.1/a.pdf',
      'https://127.0.0.1/a.pdf',
      'https://[::1]/a.pdf',
      'https://localhost/a.pdf',
      'https://intranet/a.pdf',
      'https://servidor.local/a.pdf',
      'https://localhost./a.pdf',
      'https://servidor.local./a.pdf',
      'https://app.localhost./a.pdf',
      'https://intranet./a.pdf',
      'https://0177.0.0.1/a.pdf',
      'https://0x7f000001/a.pdf',
      'https://2130706433/a.pdf',
      'https://[::ffff:127.0.0.1]/a.pdf',
      'file:///etc/passwd',
      'não é link',
    ]) {
      expect(linkDeEditalSeguro(ruim), ruim).toBeNull()
    }
  })

  it('o pedido por link exige a declaração de direito de uso', () => {
    const link = 'https://www.exemplo.com.br/edital.pdf'
    expect(pedidoDeUploadPorLinkSchema.safeParse({ link, declaraDireitoDeUso: true }).success).toBe(
      true,
    )
    expect(pedidoDeUploadPorLinkSchema.safeParse({ link }).success).toBe(false)
    expect(
      pedidoDeUploadPorLinkSchema.safeParse({
        link: 'http://x.com/a.pdf',
        declaraDireitoDeUso: true,
      }).success,
    ).toBe(false)
  })

  it('a retenção é de 90 dias', () => {
    expect(apagarUploadEm(new Date('2026-12-12T00:00:00Z'))).toBe('2027-03-12T00:00:00.000Z')
  })

  it('o motivo da falha é só o prefixo conhecido de `analise.erro` (#80)', () => {
    expect(motivoDaFalhaDoUpload('paginas_demais: 412 páginas (máximo 300)')).toBe('paginas_demais')
    expect(motivoDaFalhaDoUpload('sem_texto: nenhum documento com texto')).toBe('sem_texto')
    expect(motivoDaFalhaDoUpload('documento_ausente: x')).toBe('documento_ausente')
    expect(motivoDaFalhaDoUpload('analise: TypeError em /motor/x.ts')).toBe('analise')
    expect(motivoDaFalhaDoUpload('stack interno qualquer')).toBe('analise')
    expect(motivoDaFalhaDoUpload(null)).toBe('analise')
  })
})

describe('favoritos e comparação', () => {
  it('favorito pede um id de imóvel', () => {
    expect(pedidoDeFavoritoSchema.safeParse({ imovelId: novoId('imv') }).success).toBe(true)
    expect(pedidoDeFavoritoSchema.safeParse({ imovelId: 'x' }).success).toBe(false)
  })

  it('comparação: 1 a 4 ids distintos, na ordem pedida', () => {
    const ids = Array.from({ length: 5 }, (_, i) => novoId('imv', Date.UTC(2026, 0, 1 + i)))
    const pedido = pedidoDeComparacaoSchema.parse({ ids: `${ids[1]}, ${ids[0]},${ids[1]}` })
    expect(pedido.ids).toEqual([ids[1], ids[0]])
    expect(pedidoDeComparacaoSchema.safeParse({ ids: '' }).success).toBe(false)
    expect(
      pedidoDeComparacaoSchema.safeParse({ ids: ids.slice(0, MAXIMO_NA_COMPARACAO + 1).join(',') })
        .success,
    ).toBe(false)
    expect(pedidoDeComparacaoSchema.safeParse({ ids: ids[0], perfil: 'prf_x' }).success).toBe(false)
  })
})

describe('erros da API', () => {
  it('todo código tem status HTTP', () => {
    for (const codigo of CODIGOS_DE_ERRO) expect(STATUS_DO_ERRO[codigo]).toBeGreaterThanOrEqual(400)
    expect(
      erroDaApiSchema.safeParse({
        erro: 'Suas perguntas do mês acabaram.',
        codigo: 'cota_esgotada',
        cota: { limite: 3, usados: 3, restantes: 0 },
      }).success,
    ).toBe(true)
  })
})
