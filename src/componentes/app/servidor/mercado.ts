// Mercado e processos da ficha (fatia 3; mercado.md §1–§3, D32, D41, D43). Deixa pronto, do lado do
// servidor, o que os blocos "Quanto vale na região" e "Processos citados" vão mostrar. As telas
// desses blocos só aparecem no mockup da fatia 3, ainda não aprovado (D31): por enquanto a ficha usa
// estes dados só no cálculo (valor de mercado pelo ITBI do distrito) e no crédito do FipeZAP.
//
// Os `DadosMercado` vêm de `dadosMercado(d1, imovel)` da frente D (`@shared/mercado`), a mesma função
// que o job de compatibilidade usa: o "precisa ter" e a margem da ficha e do feed batem.
import type { ProcessoCitadoConsultado } from '@shared/contratos/mercado'
import type { EntradaRegras, ResultadoFinanceiro } from '@shared/contratos/regras'
import { area as areaDasRegras } from '@shared/regras/entradas'

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** `2026-11` → `nov/2026`. */
export function mesAno(referencia: string): string {
  const [ano, mes] = referencia.split('-')
  const nome = MESES[Number(mes) - 1]
  return nome && ano ? `${nome}/${ano}` : referencia
}

/** Crédito exigido pelo FipeZAP (mercado.md §2: não redistribuir a série, só o número usado). */
export function creditoFipeZap(referencia: string): string {
  return `Fonte: Índice FipeZAP (${mesAno(referencia)})`
}

/** `JARDIM ANGELA` → `Jardim Angela` (a chave não guarda acento; é só para leitura). */
export function nomeDoLugar(chave: string): string {
  return chave
    .toLowerCase()
    .split(' ')
    .map((parte, i) =>
      i > 0 && ['de', 'da', 'do', 'das', 'dos', 'e'].includes(parte)
        ? parte
        : parte.charAt(0).toUpperCase() + parte.slice(1),
    )
    .join(' ')
}

/** Uma mediana de R$/m² com quantas transações a sustentam. */
export interface MedianaM2 {
  medianaM2Centavos: number
  n: number
}

/**
 * O bloco "Quanto vale na região" pronto para a tela (mockup fatia3-mapa, estados 5–7; ainda não
 * aprovado). Todos os valores em centavos; `null` = sem dado.
 */
export interface MercadoDaFicha {
  /** De onde vem o valor de venda usado na margem (o mesmo das regras). */
  origem: ResultadoFinanceiro['valorMercadoOrigem'] | null
  /** Distrito das medianas (`chaveDeLugar`) e o nome para leitura. */
  distrito: string | null
  nomeDoDistrito: string | null
  vendas: MedianaM2 | null
  arrematacoes: MedianaM2 | null
  /** O lance usado no cálculo (seu ajuste ou o lance mínimo) por m² da área das regras. */
  lanceM2Centavos: number | null
  /** Área usada pelas regras (privativa, senão total). */
  areaM2: number | null
  /**
   * Área privativa que entra no valor de venda e no aluguel: a privativa, ou a total ×
   * `fator_area_privativa` quando o imóvel só tem a total (decisão de 14/12/2026).
   */
  areaPrivativaM2: number | null
  /** `true` quando a área privativa foi estimada pela total. */
  areaEstimada: boolean
  /** Valor de venda usado na margem (ajuste, ITBI × área ou avaliação). */
  valorDeVendaCentavos: number | null
  /** Sem o ajuste do usuário (o "era R$ … pelo ITBI"); só quando a origem é `usuario`. */
  valorDeVendaSemAjusteCentavos: number | null
  /** Mediana das arrematações × área (D43). */
  arrematacaoComparadaCentavos: number | null
  avaliacaoCentavos: number | null
  /** Fim do período de 12 meses das medianas (AAAA-MM-DD). */
  periodoFim: string | null
  aluguel: { m2Centavos: number; referencia: string; credito: string } | null
}

function lanceDoCalculo(financeiro: ResultadoFinanceiro): number | null {
  return financeiro.itens.find((item) => item.chave === 'lance')?.valorCentavos ?? null
}

/**
 * Monta o bloco de mercado a partir da entrada das regras e do financeiro calculado (com e sem os
 * ajustes). Sem cálculo, só o que vem dos dados de mercado.
 */
export function mercadoDaFicha(
  entrada: EntradaRegras,
  financeiro: ResultadoFinanceiro | null,
  padrao: ResultadoFinanceiro | null,
): MercadoDaFicha {
  const { mercado } = entrada
  const areaDaEntrada = areaDasRegras(entrada)
  const area = areaDaEntrada?.valor ?? null
  const areaEstimada = areaDaEntrada?.tipo === 'total'
  const fator = entrada.premissas.numeros.fator_area_privativa
  const areaPrivativaM2 =
    area === null ? null : areaEstimada ? Math.round(area * fator * 10) / 10 : area
  const lance = financeiro ? lanceDoCalculo(financeiro) : (entrada.imovel.precoCentavos ?? null)
  const distrito = mercado.distritoMercado || null
  return {
    origem: financeiro?.valorMercadoOrigem ?? null,
    distrito,
    nomeDoDistrito: distrito ? nomeDoLugar(distrito) : null,
    vendas:
      mercado.medianaMercadoM2Centavos && mercado.nMercado
        ? { medianaM2Centavos: mercado.medianaMercadoM2Centavos, n: mercado.nMercado }
        : null,
    arrematacoes:
      mercado.medianaArrematacaoM2Centavos && mercado.nArrematacao
        ? { medianaM2Centavos: mercado.medianaArrematacaoM2Centavos, n: mercado.nArrematacao }
        : null,
    lanceM2Centavos: lance !== null && areaPrivativaM2 ? Math.round(lance / areaPrivativaM2) : null,
    areaM2: area,
    areaPrivativaM2,
    areaEstimada,
    valorDeVendaCentavos: financeiro?.valorMercadoCentavos ?? null,
    valorDeVendaSemAjusteCentavos:
      financeiro?.valorMercadoOrigem === 'usuario' ? (padrao?.valorMercadoCentavos ?? null) : null,
    arrematacaoComparadaCentavos: financeiro?.medianaArrematacaoComparadaCentavos ?? null,
    avaliacaoCentavos: entrada.imovel.avaliacaoCentavos ?? null,
    periodoFim: mercado.periodoFimMercado ?? null,
    aluguel:
      mercado.aluguelM2Centavos && mercado.referenciaAluguel
        ? {
            m2Centavos: mercado.aluguelM2Centavos,
            referencia: mercado.referenciaAluguel,
            credito: creditoFipeZap(mercado.referenciaAluguel),
          }
        : null,
  }
}

/** Como a ficha resume a situação de um processo (mockup fatia3-mapa, estados 8a/8b). */
export type EstadoDoProcesso =
  'encontrado' | 'nao_encontrado' | 'consultando' | 'tribunal_indisponivel' | 'sem_numero'

/** Processo citado pronto para a tela. */
export interface ProcessoDaFicha extends ProcessoCitadoConsultado {
  estado: EstadoDoProcesso
}

const ESTADO_POR_SITUACAO: Record<ProcessoCitadoConsultado['situacao'], EstadoDoProcesso> = {
  pendente: 'consultando',
  encontrado: 'encontrado',
  nao_encontrado: 'nao_encontrado',
  tribunal_indisponivel: 'tribunal_indisponivel',
  numero_invalido: 'sem_numero',
}

/**
 * Processos da ficha: os com número primeiro (pela ordem do número), os sem número no fim. Só
 * número do processo, nunca nome ou CPF (mercado.md §3).
 */
export function processosDaFicha(processos: ProcessoCitadoConsultado[]): ProcessoDaFicha[] {
  return processos
    .map((p) => ({ ...p, estado: ESTADO_POR_SITUACAO[p.situacao] }))
    .sort((a, b) => {
      const semA = a.estado === 'sem_numero' ? 1 : 0
      const semB = b.estado === 'sem_numero' ? 1 : 0
      return semA - semB || a.numeroCnj.localeCompare(b.numeroCnj)
    })
}
