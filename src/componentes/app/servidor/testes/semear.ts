// Dados sintéticos para os testes das rotas da frente I2 (D38: nada real). Imóveis de um catálogo
// inventado em SP e compatibilidades gravadas como o motor gravaria.
import type { D1Database } from '@cloudflare/workers-types'
import { env } from 'cloudflare:workers'
import { vi } from 'vitest'
import { novoId } from '@shared/contratos/ids'
import type { ResultadoFinanceiro } from '@shared/contratos/regras'
import { entreUsuarios, global } from '@shared/db/dono'
import { imovel } from '@shared/db/schema'
import type { SessaoDoApp } from '../http'

export interface ImovelSintetico {
  id?: string
  tipo?: string
  bairro?: string
  quartos?: number | null
  precoCentavos?: number
  aceitaFinanciamento?: boolean
  status?: string
  modalidade?: string
  lat?: number | null
  analiseId?: string | null
}

let sequencia = 0

export async function criarImovel(d1: D1Database, dados: ImovelSintetico = {}): Promise<string> {
  sequencia += 1
  const id = dados.id ?? novoId('imv')
  await global(d1).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: `teste-${id}`,
    modalidade: dados.modalidade ?? 'venda_direta_online',
    status: dados.status ?? 'ativo',
    uf: 'SP',
    cidade: 'São Paulo',
    bairro: dados.bairro ?? 'Bairro Teste',
    endereco: `Rua Sintética, ${sequencia}`,
    tipo: dados.tipo ?? 'apartamento',
    quartos: dados.quartos === undefined ? 2 : dados.quartos,
    vagas: 1,
    areaPrivativaM2: 60,
    precoCentavos: dados.precoCentavos ?? 20_000_000,
    avaliacaoCentavos: 30_000_000,
    aceitaFinanciamento: dados.aceitaFinanciamento ?? false,
    lat: dados.lat === undefined ? -23.55 : dados.lat,
    lng: dados.lat === null ? null : -46.63,
    analiseId: dados.analiseId ?? null,
    linkOficial: 'https://exemplo.invalid/imovel',
  })
  return id
}

export function financeiroSintetico(
  necessarioCentavos: number,
  extra: Partial<ResultadoFinanceiro> = {},
): ResultadoFinanceiro {
  return {
    itens: [
      {
        chave: 'lance',
        rotulo: 'Lance mínimo',
        valorCentavos: 20_000_000,
        origem: 'csv',
        momento: 'aquisicao',
      },
    ],
    custoAquisicaoCentavos: necessarioCentavos,
    custoTotalCentavos: necessarioCentavos,
    dinheiroNecessarioCentavos: necessarioCentavos,
    margemLiquida: 0.25,
    avisos: [],
    ...extra,
  }
}

export async function gravarCompat(
  d1: D1Database,
  perfilId: string,
  imovelId: string,
  resultado: 'cabe' | 'apertado' | 'nao_cabe',
  necessarioCentavos: number,
  nota = 50,
): Promise<void> {
  await entreUsuarios(d1, 'teste: compatibilidade como o motor grava').gravarCompatibilidades([
    {
      perfilId,
      imovelId,
      resultado,
      nota,
      motivos: [{ codigo: 'teste', texto: `Motivo de ${resultado}`, peso: 1 }],
      financeiro: financeiroSintetico(necessarioCentavos),
    },
  ])
}

/** Sessão de teste com as filas de compatibilidade e de notificação espionadas. */
export function sessaoDe(usuarioId: string, d1: D1Database = env.DB) {
  const enviados: unknown[] = []
  const notificacoes: unknown[] = []
  const sessao: SessaoDoApp = {
    usuarioId,
    ambiente: {
      DB: d1,
      ARQUIVOS: env.ARQUIVOS,
      CHAVE_CIFRA_PERFIL: env.CHAVE_CIFRA_PERFIL,
      FILA_COMPATIBILIDADE: {
        send: vi.fn(async (mensagem: unknown) => {
          enviados.push(mensagem)
        }),
        sendBatch: vi.fn(),
      } as unknown as SessaoDoApp['ambiente']['FILA_COMPATIBILIDADE'],
      FILA_NOTIFICAR: {
        send: vi.fn(async (mensagem: unknown) => {
          notificacoes.push(mensagem)
        }),
        sendBatch: vi.fn(),
      } as unknown as SessaoDoApp['ambiente']['FILA_NOTIFICAR'],
    },
  }
  return { sessao, enviados, notificacoes }
}

export const ENTRADA_BASICA = {
  objetivo: 'revender',
  dinheiroDisponivelCentavos: 5_000_000,
  financiamento: 'nao',
  bairros: [],
} as const

export function pedido(caminho: string, metodo = 'GET', corpo?: unknown): Request {
  return new Request(`http://localhost:3000${caminho}`, {
    method: metodo,
    headers: corpo === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
}

export const comId = (id: string) => ({ params: Promise.resolve({ id }) })
