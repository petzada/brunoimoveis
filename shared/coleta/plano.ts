// O que uma coleta muda no catálogo (coleta.md §5), calculado sem tocar no banco: imóveis novos,
// alterados (com os eventos), só vistos de novo, e os que sumiram e serão encerrados. A queda de
// volume (30% ou mais) suspende o encerramento.
import type { DadosDoImovel } from './normalizacao'

/** Fração mínima do volume anterior para a coleta contar como normal (coleta.md §5). */
export const VOLUME_MINIMO = 0.7

/** O que a sincronização precisa saber de um imóvel que já está no banco. */
export interface ImovelExistente {
  id: string
  chaveFonte: string
  status: string
  hashConteudo: string | null
  precoCentavos: number | null
  avaliacaoCentavos: number | null
  desconto: number | null
  modalidade: string
  dataLeilao1: string | null
  dataLeilao2: string | null
}

export interface ItemColetado {
  dados: DadosDoImovel
  hash: string
}

export type TipoEvento = 'novo' | 'preco' | 'praca' | 'status' | 'documento'

export interface EventoPlanejado {
  tipo: TipoEvento
  antes: Record<string, unknown> | null
  depois: Record<string, unknown> | null
}

export interface Alteracao {
  existente: ImovelExistente
  item: ItemColetado
  eventos: EventoPlanejado[]
}

export interface PlanoDeSincronizacao {
  novos: { item: ItemColetado; eventos: EventoPlanejado[] }[]
  alterados: Alteracao[]
  /** Iguais ao que já estava: só atualiza `visto_ultimo_em`. */
  inalterados: ImovelExistente[]
  encerrar: { existente: ImovelExistente; eventos: EventoPlanejado[] }[]
  /** Itens repetidos na mesma coleta (mesma chave da fonte): vale o último. */
  repetidos: number
  quedaDeVolume: { anterior: number; atual: number } | null
}

const iguais = (a: unknown, b: unknown) => (a ?? null) === (b ?? null)

function eventosDaAlteracao(existente: ImovelExistente, dados: DadosDoImovel): EventoPlanejado[] {
  const eventos: EventoPlanejado[] = []
  const preco = (x: Pick<ImovelExistente, 'precoCentavos' | 'avaliacaoCentavos' | 'desconto'>) => ({
    precoCentavos: x.precoCentavos,
    avaliacaoCentavos: x.avaliacaoCentavos,
    desconto: x.desconto,
  })
  if (
    !iguais(existente.precoCentavos, dados.precoCentavos) ||
    !iguais(existente.avaliacaoCentavos, dados.avaliacaoCentavos) ||
    !iguais(existente.desconto, dados.desconto)
  ) {
    eventos.push({ tipo: 'preco', antes: preco(existente), depois: preco(dados) })
  }
  // Datas só contam quando a fonte traz (a Caixa não traz: vêm do edital).
  const data1 = dados.dataLeilao1 ?? existente.dataLeilao1
  const data2 = dados.dataLeilao2 ?? existente.dataLeilao2
  if (
    existente.modalidade !== dados.modalidade ||
    !iguais(existente.dataLeilao1, data1) ||
    !iguais(existente.dataLeilao2, data2)
  ) {
    eventos.push({
      tipo: 'praca',
      antes: {
        modalidade: existente.modalidade,
        dataLeilao1: existente.dataLeilao1,
        dataLeilao2: existente.dataLeilao2,
      },
      depois: { modalidade: dados.modalidade, dataLeilao1: data1, dataLeilao2: data2 },
    })
  }
  if (existente.status !== 'ativo') {
    eventos.push({
      tipo: 'status',
      antes: { status: existente.status },
      depois: { status: 'ativo' },
    })
  }
  return eventos
}

/**
 * Compara a coleta com o que a fonte já tem no banco.
 *
 * - `volumeAnterior`: itens da última coleta normal da fonte (`fonte.ultima_coleta_itens`). Sem ele,
 *   vale o número de imóveis ativos da fonte. Coleta com 70% ou menos disso é queda de volume: nada
 *   é encerrado (coleta.md §5).
 */
export function planejarSincronizacao(entrada: {
  existentes: ImovelExistente[]
  coletados: ItemColetado[]
  volumeAnterior: number | null
  /** Chaves vistas na fonte que não normalizaram: o imóvel segue lá, então não se encerra. */
  preservar?: ReadonlySet<string>
}): PlanoDeSincronizacao {
  const porChave = new Map<string, ItemColetado>()
  for (const item of entrada.coletados) porChave.set(item.dados.chaveFonte, item)
  const repetidos = entrada.coletados.length - porChave.size

  const existentesPorChave = new Map(entrada.existentes.map((e) => [e.chaveFonte, e]))
  const plano: PlanoDeSincronizacao = {
    novos: [],
    alterados: [],
    inalterados: [],
    encerrar: [],
    repetidos,
    quedaDeVolume: null,
  }

  for (const item of porChave.values()) {
    const existente = existentesPorChave.get(item.dados.chaveFonte)
    if (!existente) {
      plano.novos.push({
        item,
        eventos: [
          {
            tipo: 'novo',
            antes: null,
            depois: {
              modalidade: item.dados.modalidade,
              precoCentavos: item.dados.precoCentavos,
              avaliacaoCentavos: item.dados.avaliacaoCentavos,
            },
          },
        ],
      })
    } else if (existente.hashConteudo !== item.hash || existente.status !== 'ativo') {
      plano.alterados.push({ existente, item, eventos: eventosDaAlteracao(existente, item.dados) })
    } else {
      plano.inalterados.push(existente)
    }
  }

  const ativos = entrada.existentes.filter((e) => e.status !== 'encerrado').length
  const anterior = entrada.volumeAnterior ?? ativos
  const atual = porChave.size
  if (anterior > 0 && atual <= anterior * VOLUME_MINIMO) {
    plano.quedaDeVolume = { anterior, atual }
    return plano
  }

  for (const existente of entrada.existentes) {
    if (
      existente.status === 'encerrado' ||
      porChave.has(existente.chaveFonte) ||
      entrada.preservar?.has(existente.chaveFonte)
    ) {
      continue
    }
    plano.encerrar.push({
      existente,
      eventos: [
        { tipo: 'status', antes: { status: existente.status }, depois: { status: 'encerrado' } },
      ],
    })
  }
  return plano
}
