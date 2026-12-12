// Linhas do banco ↔ tipos do contrato que as funções da frente C recebem (contratos.md §2–3). Ficam
// aqui para o job de compatibilidade (H) e a ficha (I2) montarem a mesma `EntradaRegras`.
import {
  ajustesUsuarioSchema,
  CHAVES_PREMISSA,
  compatibilidadeSchema,
  type AjustesUsuario,
  type ChavePremissa,
  type Compatibilidade,
  type Imovel,
} from '../contratos/regras'
import { analiseSchema, type Analise } from '../contratos/analise'
import type { FonteId, Modalidade, StatusImovel, TipoImovel } from '../contratos/dominio'
import type { Linha } from './dono'
import type { ajusteUsuario, analise, compatibilidade, imovel } from './schema'

const semNulo = <T>(valor: T | null): T | undefined => (valor === null ? undefined : valor)

/** `Imovel` do contrato a partir da linha de `imovel` (nulos viram ausentes). */
export function imovelDaLinha(linha: Linha<typeof imovel>): Imovel {
  return {
    id: linha.id,
    fonte: linha.fonteId as FonteId,
    modalidade: linha.modalidade as Modalidade,
    natureza: linha.natureza as Imovel['natureza'],
    status: linha.status as StatusImovel,
    uf: linha.uf,
    cidade: linha.cidade,
    bairro: semNulo(linha.bairro),
    distrito: semNulo(linha.distrito),
    tipo: linha.tipo as TipoImovel,
    areaPrivativaM2: semNulo(linha.areaPrivativaM2),
    areaTotalM2: semNulo(linha.areaTotalM2),
    quartos: semNulo(linha.quartos),
    precoCentavos: semNulo(linha.precoCentavos),
    avaliacaoCentavos: semNulo(linha.avaliacaoCentavos),
    aceitaFinanciamento: semNulo(linha.aceitaFinanciamento),
    dataLeilao1: semNulo(linha.dataLeilao1),
    dataLeilao2: semNulo(linha.dataLeilao2),
    lat: semNulo(linha.lat),
    lng: semNulo(linha.lng),
  }
}

/**
 * `Analise` do contrato a partir da linha de `analise`, ou `null` se ainda não está completa ou não
 * casa com o `analiseSchema` (pendente, em lote, falhou ou sem campos). Usada pelo job de
 * compatibilidade (H1) e pela ficha (I2), para as duas montarem a mesma `EntradaRegras`.
 */
export function analiseDaLinha(linha: Linha<typeof analise>): Analise | null {
  const lida = analiseSchema.safeParse({
    id: linha.id,
    imovelId: linha.imovelId,
    documentoIds: linha.documentoIds,
    campos: linha.campos,
    riscos: linha.riscos ?? [],
    resumo: linha.resumo ?? '',
    versaoPrompt: linha.versaoPrompt,
    modelos: linha.modelos,
    custoUsd: linha.custoUsd,
    status: linha.status,
    criadaEm: linha.criadaEm,
    ...(linha.paginasSemTexto?.length ? { paginasSemTexto: linha.paginasSemTexto } : {}),
  })
  return lida.success ? (lida.data as Analise) : null
}

/**
 * `Compatibilidade` do contrato a partir da linha gravada pelo motor, ou `null` se não casar com o
 * `compatibilidadeSchema` (linha antiga ou corrompida). Usada pela comparação (F10).
 */
export function compatibilidadeDaLinha(
  linha: Linha<typeof compatibilidade>,
): Compatibilidade | null {
  const lida = compatibilidadeSchema.safeParse({
    perfilId: linha.perfilId,
    imovelId: linha.imovelId,
    resultado: linha.resultado,
    nota: linha.nota,
    motivos: linha.motivos,
    financeiro: linha.financeiro,
    calculadaEm: linha.calculadaEm,
  })
  return lida.success ? lida.data : null
}

/**
 * Chaves de `ajuste_usuario.chave` (contratos.md §4): o nome do campo de `AjustesUsuario`
 * (`lanceCentavos`, `nivelReforma`, …) ou `numeros.<ChavePremissa>` para sobrescrever uma premissa
 * só naquele imóvel. `valor` é o JSON do valor.
 */
export const CHAVES_AJUSTE = [
  'lanceCentavos',
  'valorMercadoCentavos',
  'aluguelMensalCentavos',
  'nivelReforma',
  'ocupado',
  'valorReferenciaItbiCentavos',
  ...CHAVES_PREMISSA.map((chave) => `numeros.${chave}` as const),
] as const
export type ChaveAjuste = (typeof CHAVES_AJUSTE)[number]

export function ehChaveAjuste(chave: string): chave is ChaveAjuste {
  return (CHAVES_AJUSTE as readonly string[]).includes(chave)
}

/** `AjustesUsuario` a partir das linhas de um usuário num imóvel. Chave ou valor estranho é ignorado. */
export function ajustesDasLinhas(
  linhas: Pick<Linha<typeof ajusteUsuario>, 'chave' | 'valor'>[],
): AjustesUsuario {
  const bruto: Record<string, unknown> = {}
  const numeros: Record<string, unknown> = {}
  for (const { chave, valor } of linhas) {
    if (!ehChaveAjuste(chave)) continue
    let lido: unknown
    try {
      lido = JSON.parse(valor)
    } catch {
      continue
    }
    if (chave.startsWith('numeros.')) numeros[chave.slice('numeros.'.length)] = lido
    else bruto[chave] = lido
  }
  if (Object.keys(numeros).length > 0) bruto.numeros = numeros
  // Valida campo a campo: um valor ruim não derruba os outros ajustes.
  const ajustes: Record<string, unknown> = {}
  for (const [campo, valor] of Object.entries(bruto)) {
    if (campo === 'numeros') {
      const validos = Object.entries(valor as Record<string, unknown>).filter(
        ([, numero]) => typeof numero === 'number' && Number.isFinite(numero),
      )
      if (validos.length > 0) ajustes.numeros = Object.fromEntries(validos)
      continue
    }
    const um = ajustesUsuarioSchema.safeParse({ [campo]: valor })
    if (um.success) Object.assign(ajustes, um.data)
  }
  return ajustes as AjustesUsuario
}

/** Linhas (`chave`, `valor`) para gravar `ajustes` em `ajuste_usuario` (uma por campo presente). */
export function linhasDosAjustes(ajustes: AjustesUsuario): { chave: ChaveAjuste; valor: string }[] {
  const valido = ajustesUsuarioSchema.parse(ajustes)
  const linhas: { chave: ChaveAjuste; valor: string }[] = []
  for (const [campo, valor] of Object.entries(valido)) {
    if (valor === undefined) continue
    if (campo === 'numeros') {
      for (const [chave, numero] of Object.entries(
        valor as Partial<Record<ChavePremissa, number>>,
      )) {
        if (numero !== undefined) {
          linhas.push({ chave: `numeros.${chave as ChavePremissa}`, valor: JSON.stringify(numero) })
        }
      }
      continue
    }
    linhas.push({ chave: campo as ChaveAjuste, valor: JSON.stringify(valor) })
  }
  return linhas
}
