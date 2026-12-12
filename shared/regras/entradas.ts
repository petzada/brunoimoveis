// Leitura das entradas com a regra de precedência de regras.md §1:
// ajuste do usuário > campo `verificado`/`corrigido` > CSV > campo `nao_verificado` (com aviso) > premissa.
// Campo `nao_informado` (ou sem valor) é como se não existisse: cai na premissa conservadora.
import type { ChaveCampo, ValoresAnalise } from '../contratos/analise'
import type { Citacao } from '../contratos/dominio'
import type {
  ChavePremissa,
  EntradaRegras,
  ItemCusto,
  NivelReforma,
} from '../contratos/regras'

export type Origem = ItemCusto['origem']

/** Um valor com a origem dele, para a ficha mostrar "de onde veio cada número". */
export interface ValorComOrigem<T> {
  valor: T
  origem: Origem
  citacoes?: Citacao[]
  /** Chave do campo da análise que deu o valor, quando ele está `nao_verificado`. */
  naoVerificado?: ChaveCampo
}

/** Nome legível do campo, para o aviso de campo não verificado (regras.md §9). */
const NOME_CAMPO: Partial<Record<ChaveCampo, string>> = {
  data_leilao_1: 'data do 1º leilão',
  lance_minimo_1: 'lance mínimo do 1º leilão',
  lance_minimo_2: 'lance mínimo do 2º leilão',
  valor_avaliacao: 'valor de avaliação',
  aceita_financiamento: 'aceita financiamento',
  aceita_fgts: 'aceita FGTS',
  comissao_leiloeiro: 'comissão do leiloeiro',
  iptu_atrasado_responsavel: 'quem paga o IPTU atrasado',
  iptu_atrasado_valor: 'IPTU atrasado',
  condominio_atrasado_responsavel: 'quem paga o condomínio atrasado',
  condominio_atrasado_valor: 'condomínio atrasado',
  desocupacao_responsavel: 'quem paga a desocupação',
  ocupacao: 'ocupação',
  area_privativa_m2: 'área privativa',
  area_total_m2: 'área total',
}

export function nomeCampo(chave: ChaveCampo): string {
  return NOME_CAMPO[chave] ?? chave.replace(/_/g, ' ')
}

export function avisoNaoVerificado(chave: ChaveCampo): string {
  return `O campo "${nomeCampo(chave)}" não foi verificado no edital: confira antes de dar lance.`
}

/** Campo usável da análise: tem valor e não está `nao_informado`. */
export function campoUsavel<K extends ChaveCampo>(
  e: EntradaRegras,
  chave: K,
): { valor: ValoresAnalise[K]; verificado: boolean; citacoes: Citacao[] } | null {
  const campo = e.analise?.campos?.[chave]
  if (!campo || campo.valor === null || campo.valor === undefined) return null
  if (campo.status === 'nao_informado') return null
  return {
    valor: campo.valor as ValoresAnalise[K],
    verificado: campo.status === 'verificado' || campo.status === 'corrigido',
    citacoes: campo.citacoes ?? [],
  }
}

/**
 * Escolhe entre o campo da análise e o valor do CSV pela precedência: campo verificado > CSV >
 * campo não verificado. `undefined` quando nenhum dos dois existe.
 */
export function campoOuCsv<K extends ChaveCampo, T>(
  e: EntradaRegras,
  chave: K,
  csv: T | undefined,
  converter: (valor: ValoresAnalise[K]) => T | undefined = (valor) => valor as unknown as T,
): ValorComOrigem<T> | undefined {
  const campo = campoUsavel(e, chave)
  const doCampo = campo ? converter(campo.valor) : undefined
  if (campo && doCampo !== undefined && campo.verificado) {
    return { valor: doCampo, origem: 'edital', citacoes: campo.citacoes }
  }
  if (csv !== undefined) return { valor: csv, origem: 'csv' }
  if (campo && doCampo !== undefined) {
    return { valor: doCampo, origem: 'edital', citacoes: campo.citacoes, naoVerificado: chave }
  }
  return undefined
}

/** Premissa com o ajuste do usuário por cima (AjustesUsuario.numeros). */
export function premissa(e: EntradaRegras, chave: ChavePremissa): ValorComOrigem<number> {
  const ajuste = e.ajustes.numeros?.[chave]
  if (ajuste !== undefined && Number.isFinite(ajuste)) return { valor: ajuste, origem: 'usuario' }
  return { valor: e.premissas.numeros[chave], origem: 'premissa' }
}

export function num(e: EntradaRegras, chave: ChavePremissa): number {
  return premissa(e, chave).valor
}

const positivo = (n: number | undefined) => (n !== undefined && n > 0 ? n : undefined)

/** Valor de avaliação (edital verificado > CSV > edital não verificado). */
export function avaliacao(e: EntradaRegras): ValorComOrigem<number> | undefined {
  return campoOuCsv(e, 'valor_avaliacao', positivo(e.imovel.avaliacaoCentavos), positivo)
}

/** Área usada nas contas: privativa → total → nenhuma (regras.md §6). */
export function area(
  e: EntradaRegras,
): (ValorComOrigem<number> & { tipo: 'privativa' | 'total' }) | undefined {
  const privativa = campoOuCsv(e, 'area_privativa_m2', positivo(e.imovel.areaPrivativaM2), positivo)
  if (privativa) return { ...privativa, tipo: 'privativa' }
  const total = campoOuCsv(e, 'area_total_m2', positivo(e.imovel.areaTotalM2), positivo)
  if (total) return { ...total, tipo: 'total' }
  return undefined
}

export type EstadoOcupacao = 'ocupado' | 'desocupado' | 'nao_informado'

/**
 * Ocupação: ajuste > campo da análise > não informado. `firme` = veio de ajuste ou de campo
 * verificado/corrigido (só assim exclui do perfil que não aceita ocupado, regras.md §8.1).
 */
export function ocupacao(
  e: EntradaRegras,
): ValorComOrigem<EstadoOcupacao> & { firme: boolean } {
  if (e.ajustes.ocupado !== undefined) {
    return { valor: e.ajustes.ocupado ? 'ocupado' : 'desocupado', origem: 'usuario', firme: true }
  }
  const campo = campoUsavel(e, 'ocupacao')
  if (campo) {
    return {
      valor: campo.valor,
      origem: 'edital',
      citacoes: campo.citacoes,
      naoVerificado: campo.verificado ? undefined : 'ocupacao',
      firme: campo.verificado,
    }
  }
  return { valor: 'nao_informado', origem: 'premissa', firme: false }
}

/** Nível de reforma: ajuste → premissa `reforma_padrao` (nenhum campo extraído traz o nível). */
export function nivelReforma(e: EntradaRegras): ValorComOrigem<NivelReforma> {
  if (e.ajustes.nivelReforma) return { valor: e.ajustes.nivelReforma, origem: 'usuario' }
  return { valor: e.premissas.reformaPadrao, origem: 'premissa' }
}

const ORDEM_REFORMA: Record<NivelReforma, number> = { nenhuma: 0, leve: 1, media: 2, pesada: 3 }

export function reformaAcima(usado: NivelReforma, aceito: NivelReforma): boolean {
  return ORDEM_REFORMA[usado] > ORDEM_REFORMA[aceito]
}

/** Sim/não da análise ou do CSV; `nao_informado` vira `undefined`. */
export function simNao(
  e: EntradaRegras,
  chave: 'aceita_financiamento' | 'aceita_fgts',
  csv: boolean | undefined,
): ValorComOrigem<boolean> | undefined {
  return campoOuCsv(e, chave, csv, (valor) =>
    valor === 'sim' ? true : valor === 'nao' ? false : undefined,
  )
}

/** Texto comparável: sem acento, minúsculo, espaços simples. */
export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function ehSaoPaulo(e: EntradaRegras): boolean {
  return e.imovel.uf === 'SP' && normalizar(e.imovel.cidade) === 'sao paulo'
}
