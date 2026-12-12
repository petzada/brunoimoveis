// Estado de saúde (operacao.md §3), usado pelo `/saude` da web e do motor: D1, R2, filas e a última
// coleta de cada fonte (tabela `fonte`). Sem dado pessoal: pode ser público.
import { count, isNull } from 'drizzle-orm'
import type { AmbienteComum } from '../contratos/ambiente'
import { BINDING_DA_FILA, NOMES_DAS_FILAS } from '../contratos/filas'
import { global } from './dono'
import { fonte, mensagemMorta } from './schema'

export interface EstadoDeSaude {
  ok: boolean
  commit: string | null
  d1: { ok: boolean; erro?: string }
  r2: { ok: boolean; erro?: string }
  /** Binding de produtor presente para cada fila. */
  filas: Record<string, boolean>
  /** Mensagens na fila de mortas ainda não resolvidas. */
  mensagensMortas: number | null
  fontes: {
    id: string
    ativa: boolean
    ultimaColetaEm: string | null
    ultimaColetaItens: number | null
    ultimaColetaErro: string | null
  }[]
}

function texto(erro: unknown): string {
  return (erro instanceof Error ? erro.message : String(erro)).slice(0, 200)
}

export async function estadoDeSaude(ambiente: AmbienteComum): Promise<EstadoDeSaude> {
  const filas = Object.fromEntries(
    NOMES_DAS_FILAS.map((fila) => [fila, Boolean(ambiente[BINDING_DA_FILA[fila]])]),
  )

  let d1: EstadoDeSaude['d1'] = { ok: true }
  let fontes: EstadoDeSaude['fontes'] = []
  let mensagensMortas: number | null = null
  try {
    const banco = global(ambiente.DB)
    const linhas = await banco.selecionar(fonte).orderBy(fonte.id)
    fontes = linhas.map((linha) => ({
      id: linha.id,
      ativa: linha.ativa,
      ultimaColetaEm: linha.ultimaColetaEm,
      ultimaColetaItens: linha.ultimaColetaItens,
      ultimaColetaErro: linha.ultimaColetaErro,
    }))
    const [mortas] = await banco.selecionarCampos(
      { total: count() },
      mensagemMorta,
      isNull(mensagemMorta.resolvidaEm),
    )
    mensagensMortas = mortas?.total ?? 0
  } catch (erro) {
    d1 = { ok: false, erro: texto(erro) }
  }

  let r2: EstadoDeSaude['r2'] = { ok: true }
  try {
    await ambiente.ARQUIVOS.list({ limit: 1 })
  } catch (erro) {
    r2 = { ok: false, erro: texto(erro) }
  }

  return {
    ok: d1.ok && r2.ok && Object.values(filas).every(Boolean),
    commit: ambiente.COMMIT ?? null,
    d1,
    r2,
    filas,
    mensagensMortas,
    fontes,
  }
}

/** Resposta HTTP do `/saude`: 200 com tudo certo, 503 com o motivo. */
export async function respostaDeSaude(ambiente: AmbienteComum): Promise<Response> {
  const estado = await estadoDeSaude(ambiente)
  return Response.json(estado, {
    status: estado.ok ? 200 : 503,
    headers: { 'cache-control': 'no-store' },
  })
}
