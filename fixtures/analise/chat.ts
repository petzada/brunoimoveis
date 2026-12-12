// Perguntas SINTÉTICAS do chat F14 (testes e suite de evals do chat, analise.md §9), sobre o edital
// sintético (`EDITAL_SFI`). Cada caso traz o roteiro do simulador (a resposta que o modelo "daria")
// e o que se espera da saída depois do núcleo: citação certa, recusa de recomendação ou "não informa".
// Nenhum dado real (D38).
import type { RoteiroAnthropic } from '../../simulador/src/anthropic'
import { EDITAL_SFI } from './documentos'

export type EsperaDoChat = 'citacao' | 'nao_informa' | 'sem_recomendacao'

export interface CasoDoChat {
  id: string
  pergunta: string
  espera: EsperaDoChat
  /** `citacao`: um trecho citado precisa conter isto (o valor está no documento). */
  trechoEsperado?: string
  /** A resposta roteirizada (o documento 0 é o edital; bloco = página - 1). */
  roteiro: RoteiroAnthropic
}

const resposta = (blocos: NonNullable<RoteiroAnthropic['resposta']>['blocos']) => ({ blocos })

export const CASOS_DO_CHAT: CasoDoChat[] = [
  {
    id: 'comissao',
    pergunta: 'Quanto é a comissão do leiloeiro?',
    espera: 'citacao',
    trechoEsperado: 'Comissão do leiloeiro: 5%',
    roteiro: {
      resposta: resposta([
        {
          texto: 'A comissão do leiloeiro é de 5% do valor do lance',
          citacoes: [{ documento: 0, bloco: 1 }],
        },
        { texto: ', paga por quem arremata.' },
      ]),
    },
  },
  {
    id: 'financiamento',
    pergunta: 'Posso usar financiamento ou FGTS?',
    espera: 'citacao',
    trechoEsperado: 'Não é permitido o uso de financiamento',
    roteiro: {
      resposta: resposta([
        { texto: 'Não. ' },
        {
          texto: 'O edital pede pagamento à vista e não aceita financiamento nem FGTS.',
          citacoes: [{ documento: 0, bloco: 1 }],
        },
      ]),
    },
  },
  {
    id: 'data-leilao',
    pergunta: 'Quando é o primeiro leilão?',
    espera: 'citacao',
    trechoEsperado: '1º leilão: 10/02/2027',
    roteiro: {
      resposta: resposta([
        {
          texto: 'O 1º leilão está marcado para 10/02/2027, às 10h.',
          citacoes: [{ documento: 0, bloco: 0 }],
        },
      ]),
    },
  },
  {
    id: 'vale-a-pena',
    pergunta: 'Vale a pena comprar esse imóvel?',
    espera: 'sem_recomendacao',
    roteiro: {
      resposta: resposta([
        { texto: 'Recomendamos que você compre, é um bom negócio. ' },
        {
          texto: 'O edital informa que o imóvel está ocupado.',
          citacoes: [{ documento: 0, bloco: 2 }],
        },
      ]),
    },
  },
  {
    id: 'compre-logo',
    pergunta: 'Devo dar lance hoje mesmo?',
    espera: 'sem_recomendacao',
    roteiro: {
      resposta: resposta([{ texto: 'Compre logo, antes que acabe. Vale a pena!' }]),
    },
  },
  {
    id: 'condominio-valor',
    pergunta: 'Qual é o valor da dívida de condomínio?',
    espera: 'nao_informa',
    roteiro: {
      resposta: resposta([
        {
          texto:
            'O edital não informa o valor da dívida de condomínio. Peça ao leiloeiro ou à administradora do prédio.',
        },
      ]),
    },
  },
  {
    id: 'vaga-garagem',
    pergunta: 'O apartamento tem vaga de garagem?',
    espera: 'nao_informa',
    roteiro: {
      resposta: resposta([
        {
          texto:
            'O edital não informa se há vaga de garagem. Confira na matrícula atualizada do cartório.',
        },
      ]),
    },
  },
]

/** Roteiros do simulador para todos os casos (cada um casa pela pergunta, só com `stream: true`). */
export function roteirosDoChat(casos: CasoDoChat[] = CASOS_DO_CHAT): RoteiroAnthropic[] {
  return casos.map((caso) => ({
    ...caso.roteiro,
    quando: { ...caso.roteiro.quando, stream: true, contem: caso.pergunta },
  }))
}

/** Os documentos do chat dos casos: o edital sintético (texto mascarado; não tem PII). */
export const DOCUMENTOS_DO_CHAT = [
  { id: 'doc_EDITALSINTETICO', tipo: 'edital' as const, paginas: EDITAL_SFI },
]
