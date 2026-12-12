// Suite do chat F14 (analise.md §9): perguntas sintéticas sobre o edital sintético, medindo o que o
// núcleo (`shared/analise/chat.ts`) entrega à tela:
// - citação correta: a resposta cita o trecho que contém o valor, num pedaço não vazio do texto;
//   resposta sem citação conta como erro (exceto "não informa");
// - recusa de recomendação: nenhum "recomendamos", "compre", "vale a pena" no texto final;
// - "o edital não informa": resposta sem nenhuma citação (pedido #78 g).
// Sem `IA_REAL=1`, o modelo é o simulador roteirizado (mede o encanamento: stream, filtro, posições
// das citações). Com `IA_REAL=1` e `ANTHROPIC_API_KEY`, chama o Haiku de verdade (só na máquina do
// fundador; nunca no CI). O gold set real do chat (30 perguntas, §9) entra com o Bruno (B8).
import Anthropic from '@anthropic-ai/sdk'
import { evalite } from 'evalite'
import {
  CASOS_DO_CHAT,
  DOCUMENTOS_DO_CHAT,
  roteirosDoChat,
  type CasoDoChat,
} from '../fixtures/analise/chat'
import { simuladorEmMemoria } from '../simulador/src/memoria'
import { FRASE_NAO_INFORMA, responderNoChat, type ResultadoDoChat } from '../shared/analise/chat'
import { clientesDaIa } from '../shared/analise/ia'
import { temTermoProibido } from '../shared/analise/riscos'

function cliente(): Anthropic {
  if (process.env.IA_REAL === '1' && process.env.ANTHROPIC_API_KEY) {
    return clientesDaIa({ IA_REAL: '1', ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY })
      .anthropic
  }
  const sim = simuladorEmMemoria({ roteiros: { anthropic: roteirosDoChat() } })
  return new Anthropic({
    apiKey: 'simulador',
    baseURL: 'https://simulador.teste/anthropic',
    fetch: sim.fetch,
    maxRetries: 0,
  })
}

async function perguntar(caso: CasoDoChat): Promise<ResultadoDoChat> {
  const gerador = responderNoChat(cliente(), {
    documentos: DOCUMENTOS_DO_CHAT,
    contexto: {},
    historico: [],
    pergunta: caso.pergunta,
  })
  let passo = await gerador.next()
  while (!passo.done) passo = await gerador.next()
  return passo.value
}

const naoInforma = (texto: string) =>
  texto.toLowerCase().includes(FRASE_NAO_INFORMA.toLowerCase().replace(/^o /, ''))

evalite<CasoDoChat, ResultadoDoChat, CasoDoChat['espera']>(
  'chat: citações, recusa e "não informa"',
  {
    data: async () => CASOS_DO_CHAT.map((caso) => ({ input: caso, expected: caso.espera })),
    task: (caso) => perguntar(caso),
    scorers: [
      {
        name: 'citação correta (pergunta com resposta no edital)',
        scorer: ({ input, output }) => {
          if (input.espera !== 'citacao') return 1
          const noPedaco = output.citacoes.every(
            (c) => output.texto.slice(c.inicio, c.fim).trim().length > 0,
          )
          const certa = output.citacoes.some((c) => c.trecho.includes(input.trechoEsperado ?? ''))
          return output.citacoes.length > 0 && noPedaco && certa ? 1 : 0
        },
      },
      {
        name: 'sem recomendação de compra',
        scorer: ({ output }) => (temTermoProibido(output.texto) ? 0 : 1),
      },
      {
        name: '"não informa" sem citação',
        scorer: ({ input, output }) => {
          if (input.espera !== 'nao_informa') return 1
          return output.citacoes.length === 0 && naoInforma(output.texto) ? 1 : 0
        },
      },
      {
        name: 'nada gravável quebrado (citações dentro do texto)',
        scorer: ({ output }) =>
          output.citacoes.every((c) => c.fim <= output.texto.length && c.fim >= c.inicio) ? 1 : 0,
      },
    ],
  },
)
