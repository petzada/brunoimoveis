// Mercado e processos da ficha (fatia 3; mercado.md §1–§3, D32, D41, D43). Deixa pronto, do lado do
// servidor, o que os blocos "Quanto vale na região" e "Processos citados" vão mostrar. As telas
// desses blocos só aparecem no mockup da fatia 3, ainda não aprovado (D31): por enquanto a ficha usa
// estes dados só no cálculo (valor de mercado pelo ITBI do distrito) e no crédito do FipeZAP.
//
// `dadosDeMercado` é PROVISÓRIO: a frente D exporta `dadosMercado(imovel) → DadosMercado`
// (plano-mvp, linha D) e o job de compatibilidade vai usá-la. Até lá, montamos o mesmo contrato a
// partir de `shared/db/mercado.ts` (pedido serial da fatia 3, I2). Quando a de D existir, troque a
// chamada em `carregarFicha` por ela, para a ficha e o feed usarem a mesma conta.
import type { D1Database } from '@cloudflare/workers-types'
import { chaveDeLugar, type ProcessoCitadoConsultado } from '@shared/contratos/mercado'
import type {
  DadosMercado,
  EntradaRegras,
  ResultadoFinanceiro,
} from '@shared/contratos/regras'
import type { TipoImovel } from '@shared/contratos/dominio'
import { aluguelM2Vigente, precosM2Vigentes } from '@shared/db/mercado'
import { area as areaDasRegras } from '@shared/regras/entradas'

/** O mínimo do imóvel que a consulta de mercado precisa (a linha do catálogo satisfaz). */
export interface ImovelParaMercado {
  cidade: string
  uf: string
  tipo: string
  distrito: string | null
  quartos: number | null
}

/** Tipos com preço do m² no ITBI (mercado.md §1: apartamento e casa no M0). */
const TIPOS_COM_PRECO: readonly TipoImovel[] = ['apartamento', 'casa']

/**
 * Dados de mercado do imóvel (provisório; ver o cabeçalho). Vendas e arrematações vêm do distrito
 * (`imovel.distrito`, já em `chaveDeLugar`); o agrupamento com distritos vizinhos quando há poucas
 * vendas é feito pela carga da frente D. Sem distrito ou sem linha → sem dado: as regras usam a
 * avaliação, com aviso. Aluguel: FipeZAP do município (pelos dormitórios, senão "todos").
 */
export async function dadosDeMercado(
  d1: D1Database,
  imovel: ImovelParaMercado,
): Promise<DadosMercado> {
  const municipio = chaveDeLugar(imovel.cidade)
  const tipo = imovel.tipo as TipoImovel
  const distrito = imovel.distrito ? chaveDeLugar(imovel.distrito) : null
  const [precos, aluguel] = await Promise.all([
    distrito && TIPOS_COM_PRECO.includes(tipo)
      ? precosM2Vigentes(d1, { municipio, tipo, distritos: [distrito] })
      : Promise.resolve([]),
    aluguelM2Vigente(d1, { municipio, uf: imovel.uf, dormitorios: imovel.quartos }),
  ])
  const dados: DadosMercado = {}
  const vendas = precos.find((p) => p.natureza === 'mercado')
  const arrematacoes = precos.find((p) => p.natureza === 'arrematacao')
  if (vendas) {
    dados.medianaMercadoM2Centavos = vendas.medianaCentavosM2
    dados.nMercado = vendas.n
  }
  if (arrematacoes) {
    dados.medianaArrematacaoM2Centavos = arrematacoes.medianaCentavosM2
    dados.nArrematacao = arrematacoes.n
  }
  const referencia = vendas ?? arrematacoes
  if (referencia) {
    dados.distritoMercado = referencia.distrito
    dados.periodoFimMercado = referencia.periodoFim
  }
  if (aluguel) {
    dados.aluguelM2Centavos = aluguel.centavosM2
    dados.referenciaAluguel = aluguel.referencia
  }
  return dados
}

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
  const area = areaDasRegras(entrada)?.valor ?? null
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
    lanceM2Centavos: lance !== null && area ? Math.round(lance / area) : null,
    areaM2: area,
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
  | 'encontrado'
  | 'nao_encontrado'
  | 'consultando'
  | 'tribunal_indisponivel'
  | 'sem_numero'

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
