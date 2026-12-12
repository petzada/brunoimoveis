// Custo das chamadas de IA (analise.md §8): grava cada chamada em `custo_ia` e alerta a equipe quando
// o dia (São Paulo) passa de `custo_ia_alerta_usd_dia`. Quem usa: o motor (fila `analise`, lotes) e a
// web (chat F14, que chama o modelo na própria rota).
import { alertarEquipe } from '../alertas-equipe'
import type { AmbienteComum } from '../contratos/ambiente'
import { DESLOCAMENTO_DE_SAO_PAULO_MS } from '../contratos/tempo'
import { custoIaDoDia, registrarCustoIa, type CustoDeChamada } from '../db/analises'
import { carregarPremissas } from '../db/premissas'

export type AmbienteDosCustos = Pick<
  AmbienteComum,
  'DB' | 'TELEGRAM_BOT_TOKEN' | 'TELEGRAM_CHAT_ID' | 'TELEGRAM_BASE_URL'
>

const diaEmSaoPaulo = (agora: Date) =>
  new Date(agora.getTime() - DESLOCAMENTO_DE_SAO_PAULO_MS).toISOString().slice(0, 10)

/** Grava o custo das chamadas e alerta a equipe quando o dia passa do limite (só na virada). */
export async function registrarCustos(
  ambiente: AmbienteDosCustos,
  chamadas: CustoDeChamada[],
  agora: Date,
): Promise<void> {
  if (chamadas.length === 0) return
  const dia = diaEmSaoPaulo(agora)
  const antes = await custoIaDoDia(ambiente.DB, dia)
  // `registrarCustoIa` grava em blocos (limite de 100 variáveis do D1, pedido #60).
  await registrarCustoIa(
    ambiente.DB,
    chamadas.map((chamada) => ({ ...chamada, em: chamada.em ?? agora.toISOString() })),
  )
  const depois = antes + chamadas.reduce((soma, c) => soma + c.custoUsd, 0)
  const limite = (await carregarPremissas(ambiente.DB)).numeros.custo_ia_alerta_usd_dia
  if (limite > 0 && antes <= limite && depois > limite) {
    await alertarEquipe(
      'custo_ia',
      { dia, custoUsd: depois.toFixed(2), limiteUsd: limite.toFixed(2) },
      ambiente,
    )
  }
}
