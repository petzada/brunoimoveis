// Premissas do cálculo (contratos.md §2, docs/premissas.md) lidas do D1 no formato que as funções
// da frente C recebem (`Premissas`). Usado pelo job de compatibilidade (H1) e pela ficha (I2). O banco
// é a fonte da verdade: o painel (I3) edita a tabela `premissa`.
import type { D1Database } from '@cloudflare/workers-types'
import {
  CHAVE_REFORMA_PADRAO,
  CHAVES_PREMISSA,
  premissasSchema,
  type ChavePremissa,
  type Premissas,
} from '../contratos/regras'
import { global } from './dono'
import { premissa } from './schema'

/** Monta `Premissas` a partir das linhas da tabela. Falta ou valor inválido lança com a chave. */
export function premissasDasLinhas(linhas: { chave: string; valor: string }[]): Premissas {
  const porChave = new Map(linhas.map((linha) => [linha.chave, linha.valor]))
  const numeros = {} as Record<ChavePremissa, number>
  for (const chave of CHAVES_PREMISSA) {
    const texto = porChave.get(chave)
    const valor = texto === undefined || texto.trim() === '' ? Number.NaN : Number(texto)
    if (!Number.isFinite(valor)) {
      throw new Error(`premissa '${chave}' ausente ou não numérica no banco`)
    }
    numeros[chave] = valor
  }
  const resultado = premissasSchema.safeParse({
    numeros,
    reformaPadrao: porChave.get(CHAVE_REFORMA_PADRAO),
  })
  if (!resultado.success) {
    throw new Error(`premissa '${CHAVE_REFORMA_PADRAO}' inválida no banco`)
  }
  return resultado.data
}

/** Lê todas as premissas do D1. */
export async function carregarPremissas(d1: D1Database): Promise<Premissas> {
  const linhas = await global(d1).selecionarCampos(
    { chave: premissa.chave, valor: premissa.valor },
    premissa,
  )
  return premissasDasLinhas(linhas)
}
