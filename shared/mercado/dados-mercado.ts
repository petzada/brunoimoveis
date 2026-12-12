// `dadosMercado(imovel) → DadosMercado` (frente D; mercado.md §1 e §2, regras.md §6).
//
// Lê as tabelas carregadas pelos scripts offline (`ferramentas/itbi`, `ferramentas/enriquecimento`):
// - `preco_m2`: medianas de R$/m² (já em área privativa) do distrito do imóvel, por natureza
//   (`mercado` e `arrematacao`). Imóvel sem distrito (fora de SP ou ainda sem geocodificação) ou
//   distrito sem linha → sem mediana: as regras usam a avaliação, com aviso (mercado.md §1.6, lido
//   literalmente: a mediana é por distrito e, sem dado, "a ficha usa a avaliação"). A linha do
//   município inteiro (`MUNICIPIO_INTEIRO`) que a carga grava não é usada como recuo (integração da
//   fatia 3, pedido #77: dúvida registrada para o fundador);
// - `aluguel_m2`: R$/m² de locação do FipeZAP da cidade, pelo número de dormitórios (1 a 4+) com
//   recuo para "todos".
// Só `apartamento` e `casa` têm dado (os usos residenciais do ITBI e do FipeZAP).
import type { D1Database } from '@cloudflare/workers-types'
import type { TipoImovel } from '../contratos/dominio'
import { chaveDeLugar } from '../contratos/mercado'
import type { DadosMercado, Imovel } from '../contratos/regras'
import { aluguelM2Vigente, precosM2Vigentes } from '../db/mercado'

/** Tipos com mediana de ITBI e aluguel do FipeZAP. */
export const TIPOS_COM_MERCADO: readonly TipoImovel[] = ['apartamento', 'casa']

/** O FipeZAP separa 1, 2, 3 e 4 ou mais dormitórios. */
export function dormitoriosDoFipezap(quartos: number | null | undefined): number | null {
  if (!quartos || quartos < 1 || !Number.isFinite(quartos)) return null
  return Math.min(4, Math.floor(quartos))
}

export type ImovelParaMercado = Pick<Imovel, 'uf' | 'cidade' | 'distrito' | 'tipo' | 'quartos'>

export async function dadosMercado(d1: D1Database, imovel: ImovelParaMercado): Promise<DadosMercado> {
  if (!TIPOS_COM_MERCADO.includes(imovel.tipo) || !imovel.cidade) return {}
  const municipio = chaveDeLugar(imovel.cidade)
  if (!municipio) return {}
  const distrito = imovel.distrito ? chaveDeLugar(imovel.distrito) : ''

  const [precos, aluguel] = await Promise.all([
    distrito
      ? precosM2Vigentes(d1, { municipio, tipo: imovel.tipo, distritos: [distrito] })
      : Promise.resolve([]),
    aluguelM2Vigente(d1, {
      municipio,
      uf: imovel.uf,
      dormitorios: dormitoriosDoFipezap(imovel.quartos),
    }),
  ])

  const dados: DadosMercado = {}
  const mercado = precos.find((linha) => linha.natureza === 'mercado')
  const arrematacao = precos.find((linha) => linha.natureza === 'arrematacao')
  if (mercado) {
    dados.medianaMercadoM2Centavos = mercado.medianaCentavosM2
    dados.nMercado = mercado.n
  }
  if (arrematacao) {
    dados.medianaArrematacaoM2Centavos = arrematacao.medianaCentavosM2
    dados.nArrematacao = arrematacao.n
  }
  const referencia = mercado ?? arrematacao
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

/**
 * `dadosMercado` presa a um D1, no formato que o recálculo de compatibilidade e a ficha recebem
 * (`(imovel) => Promise<DadosMercado>`).
 */
export function fonteDeDadosMercado(
  d1: D1Database,
): (imovel: ImovelParaMercado) => Promise<DadosMercado> {
  return (imovel) => dadosMercado(d1, imovel)
}
