// Fallback online da geocodificação (A5; coleta.md §7, D40): fila `geocodificar` → OpenCage.
//
// Quem chega aqui: imóvel ativo que o lote offline (geocodebr, na máquina) deixou sem coordenada ou
// abaixo de `logradouro`, e cujo fallback nunca foi tentado (`imoveisParaFallback`). O resultado é
// guardado para sempre (`geo_fallback_em`), com ou sem coordenada: a cota não é gasta de novo.
//
// - Produtor: a rotina das 05:00 do módulo `coleta` (`enfileirarFallbacks`), antes da coleta do
//   dia. Só entram imóveis vistos pela primeira vez há mais de `ESPERA_PELO_LOTE_OFFLINE_MS`: o lote
//   offline roda depois de cada coleta e tem esse tempo para resolver de graça.
// - Cota: no máximo `LIMITE_DIARIO_OPENCAGE` consultas por dia (o dia do OpenCage vira à 00:00 UTC),
//   contadas por `consultasDeFallbackDesde`. Estourou: a mensagem sai sem consultar e o imóvel
//   continua elegível para o dia seguinte. 402 do OpenCage: idem.
// - Coordenada nova (melhor que a atual) → grava com o distrito e enfileira `compatibilidade` (o
//   distrito muda o valor de mercado).
import { eq, inArray } from 'drizzle-orm'
import {
  consultaDoOpencage,
  CotaDoOpencageEsgotada,
  criarGeocoderOpencage,
  montarResultado,
  precisaoBoa,
  precisaoMelhor,
} from '../../../shared/coleta/geocodificacao'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import { ufSchema } from '../../../shared/contratos/dominio'
import type { MensagensDasFilas } from '../../../shared/contratos/filas'
import {
  ENDERECO_OFICIAL_OPENCAGE,
  enderecoDoServico,
  LIMITE_DIARIO_OPENCAGE,
} from '../../../shared/contratos/mercado'
import type { Geocoder, PrecisaoGeo } from '../../../shared/contratos/portas'
import { global } from '../../../shared/db/dono'
import {
  consultasDeFallbackDesde,
  geocodificadosPeloLoteDesde,
  gravarGeocodificacao,
  imoveisParaFallback,
  registrarFallbackSemResultado,
} from '../../../shared/db/geocodificacao'
import { imovel } from '../../../shared/db/schema'
import { ufsAtivas } from './coleta'

export type AmbienteDaGeocodificacao = Pick<
  AmbienteDoMotor,
  | 'DB'
  | 'AMBIENTE'
  | 'OPENCAGE_API_KEY'
  | 'OPENCAGE_BASE_URL'
  | 'DATAJUD_BASE_URL'
  | 'FILA_GEOCODIFICAR'
  | 'FILA_COMPATIBILIDADE'
  | 'UFS_ATIVAS'
>

/** Tempo que o lote offline tem para geocodificar de graça antes do fallback pago em cota. */
export const ESPERA_PELO_LOTE_OFFLINE_MS = 20 * 60 * 60 * 1000

/** Mensagens por `sendBatch` (limite da Cloudflare: 100). */
const POR_ENVIO = 100
/** Ids por `where id in (…)` (o D1 aceita até 100 parâmetros por instrução). */
const IDS_POR_INSTRUCAO = 90

/** 00:00 UTC do dia de `agora`: quando a cota diária do OpenCage recomeça. */
export function inicioDoDiaDaCota(agora: Date): Date {
  return new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate()))
}

/** Consultas que ainda cabem na cota de hoje. */
export async function cotaRestante(
  d1: AmbienteDaGeocodificacao['DB'],
  agora: Date,
  limiteDiario: number = LIMITE_DIARIO_OPENCAGE,
) {
  const usadas = await consultasDeFallbackDesde(d1, inicioDoDiaDaCota(agora))
  return Math.max(0, limiteDiario - usadas)
}

// Um por isolate: o intervalo de 1 s vale entre as mensagens, não só dentro de uma.
let geocoderDoIsolate: { chave: string; base: string; geocoder: Geocoder } | null = null

function geocoderPadrao(ambiente: AmbienteDaGeocodificacao): Geocoder {
  const chave = ambiente.OPENCAGE_API_KEY
  if (!chave) throw new Error('OPENCAGE_API_KEY ausente: o fallback da geocodificação não roda')
  const base = enderecoDoServico(ambiente, 'opencage')
  if (geocoderDoIsolate?.chave !== chave || geocoderDoIsolate.base !== base) {
    geocoderDoIsolate = { chave, base, geocoder: criarGeocoderOpencage({ base, chave }) }
  }
  return geocoderDoIsolate.geocoder
}

export interface DependenciasDaGeocodificacao {
  ambiente: AmbienteDaGeocodificacao
  /** Os testes passam um com o `fetch` do simulador. */
  geocoder?: Geocoder
  agora?: () => Date
  /** Padrão `LIMITE_DIARIO_OPENCAGE` (os testes usam um menor). */
  limiteDiario?: number
}

export type DesfechoDoFallback =
  | 'gravado' // coordenada nova, melhor que a atual
  | 'sem_melhora' // o OpenCage respondeu, mas não melhorou a precisão (tentativa registrada)
  | 'sem_resultado' // o OpenCage não achou (tentativa registrada)
  | 'dispensado' // imóvel sumiu, não está ativo, já tem precisão boa ou já foi tentado
  | 'sem_cota' // cota do dia esgotada: fica para amanhã

function registrar(desfecho: DesfechoDoFallback, imovelId: string, extra: object = {}) {
  console.log(
    JSON.stringify({ modulo: 'coleta', evento: 'geocodificar', desfecho, imovelId, ...extra }),
  )
}

/** Consumidor da fila `geocodificar`. Idempotente: repetir a mensagem não gasta cota de novo. */
export async function consumirGeocodificacao(
  mensagem: MensagensDasFilas['geocodificar'],
  dependencias: DependenciasDaGeocodificacao,
): Promise<DesfechoDoFallback> {
  const { ambiente } = dependencias
  const agora = dependencias.agora?.() ?? new Date()
  const { imovelId } = mensagem

  const alvo = await global(ambiente.DB).primeiro(imovel, eq(imovel.id, imovelId))
  if (
    !alvo ||
    alvo.status !== 'ativo' ||
    alvo.geoFallbackEm !== null ||
    (alvo.lat !== null && precisaoBoa(alvo.geoPrecisao))
  ) {
    registrar('dispensado', imovelId)
    return 'dispensado'
  }
  const uf = ufSchema.safeParse(alvo.uf)
  if (!uf.success) {
    registrar('dispensado', imovelId, { motivo: 'uf_desconhecida' })
    return 'dispensado'
  }

  if ((await cotaRestante(ambiente.DB, agora, dependencias.limiteDiario)) <= 0) {
    registrar('sem_cota', imovelId)
    return 'sem_cota'
  }

  const geocoder = dependencias.geocoder ?? geocoderPadrao(ambiente)
  let ponto: Awaited<ReturnType<Geocoder['geocodificar']>>
  try {
    ponto = await geocoder.geocodificar(consultaDoOpencage(alvo), alvo.cidade, uf.data)
  } catch (erro) {
    if (erro instanceof CotaDoOpencageEsgotada) {
      registrar('sem_cota', imovelId, { origem: 'opencage_402' })
      return 'sem_cota'
    }
    throw erro
  }

  const atual = alvo.lat === null ? null : ((alvo.geoPrecisao as PrecisaoGeo | null) ?? null)
  const resultado = ponto ? montarResultado(ponto, 'opencage', alvo.cidade) : null
  if (!resultado) {
    await registrarFallbackSemResultado(ambiente.DB, imovelId, agora)
    registrar('sem_resultado', imovelId)
    return 'sem_resultado'
  }
  if (!precisaoMelhor(resultado.precisao, atual)) {
    await registrarFallbackSemResultado(ambiente.DB, imovelId, agora)
    registrar('sem_melhora', imovelId, { precisao: resultado.precisao, atual })
    return 'sem_melhora'
  }

  await gravarGeocodificacao(ambiente.DB, imovelId, resultado, agora)
  await ambiente.FILA_COMPATIBILIDADE.send({ imovelId })
  registrar('gravado', imovelId, { precisao: resultado.precisao, distrito: resultado.distrito })
  return 'gravado'
}

/**
 * Janela da rotina que pede a compatibilidade dos imóveis geocodificados pelo lote offline. A rotina
 * roda uma vez por dia; a janela de dois dias cobre uma rotina que falhou. Pedir de novo não custa
 * escrita: o recálculo só regrava o que mudou (`soSeMudou`).
 */
export const JANELA_DA_COMPATIBILIDADE_DO_LOTE_MS = 48 * 60 * 60 * 1000

/**
 * Rotina (05:00): o lote offline grava pelo `wrangler d1 execute` e não alcança a fila. Enfileira
 * `compatibilidade` (`{ imovelId }`) para cada imóvel que ele geocodificou na janela (pedido #71 a):
 * o distrito novo muda o valor de mercado. Devolve quantos enfileirou.
 */
export async function enfileirarCompatibilidadeDoLote(
  ambiente: Pick<AmbienteDaGeocodificacao, 'DB' | 'FILA_COMPATIBILIDADE'>,
  agora: Date = new Date(),
): Promise<number> {
  const desde = new Date(agora.getTime() - JANELA_DA_COMPATIBILIDADE_DO_LOTE_MS)
  let enviados = 0
  let depoisDe: string | undefined
  for (;;) {
    const ids = await geocodificadosPeloLoteDesde(ambiente.DB, desde, { limite: 500, depoisDe })
    if (ids.length === 0) break
    depoisDe = ids.at(-1)
    for (let i = 0; i < ids.length; i += POR_ENVIO) {
      await ambiente.FILA_COMPATIBILIDADE.sendBatch(
        ids.slice(i, i + POR_ENVIO).map((imovelId) => ({ body: { imovelId } })),
      )
    }
    enviados += ids.length
  }
  console.log(
    JSON.stringify({ modulo: 'coleta', evento: 'compatibilidade_do_lote_enfileirada', enviados }),
  )
  return enviados
}

/** Dos `ids`, os que foram vistos pela primeira vez até `limite`. */
async function vistosAte(
  d1: AmbienteDaGeocodificacao['DB'],
  ids: string[],
  limite: Date,
): Promise<Set<string>> {
  const vistos = new Set<string>()
  for (let i = 0; i < ids.length; i += IDS_POR_INSTRUCAO) {
    const linhas = await global(d1).selecionarCampos(
      { id: imovel.id, vistoPrimeiroEm: imovel.vistoPrimeiroEm },
      imovel,
      inArray(imovel.id, ids.slice(i, i + IDS_POR_INSTRUCAO)),
    )
    for (const linha of linhas) {
      if (linha.vistoPrimeiroEm <= limite.toISOString()) vistos.add(linha.id)
    }
  }
  return vistos
}

/**
 * Rotina (05:00, antes da coleta do dia): enfileira `geocodificar` para os imóveis que o lote
 * offline não resolveu, até a cota que resta hoje. Sem `OPENCAGE_API_KEY` não enfileira nada (o
 * consumidor não teria como responder). Devolve quantos enfileirou.
 */
export async function enfileirarFallbacks(
  ambiente: AmbienteDaGeocodificacao,
  agora: Date = new Date(),
  limiteDiario: number = LIMITE_DIARIO_OPENCAGE,
): Promise<number> {
  if (!ambiente.OPENCAGE_API_KEY) {
    console.warn(JSON.stringify({ modulo: 'coleta', evento: 'geocodificar_sem_chave' }))
    return 0
  }
  // Local com o simulador: ele devolve pontos sintéticos, que sujariam o mapa do D1 local (o mesmo
  // que o `pnpm dev` lê). A rotina só enfileira no local se a variável apontar para o OpenCage real.
  if (
    ambiente.AMBIENTE === 'local' &&
    enderecoDoServico(ambiente, 'opencage') !== ENDERECO_OFICIAL_OPENCAGE
  ) {
    console.warn(JSON.stringify({ modulo: 'coleta', evento: 'geocodificar_simulador_na_rotina' }))
    return 0
  }
  let restante = await cotaRestante(ambiente.DB, agora, limiteDiario)
  const limiteDeVisto = new Date(agora.getTime() - ESPERA_PELO_LOTE_OFFLINE_MS)
  const ufs = ufsAtivas(ambiente.UFS_ATIVAS)
  let enviados = 0
  let depoisDe: string | undefined
  while (restante > 0) {
    const pagina = await imoveisParaFallback(ambiente.DB, {
      limite: 500,
      depoisDe,
      ...(ufs.length ? { ufs } : {}),
    })
    if (pagina.length === 0) break
    depoisDe = pagina.at(-1)!.id
    const prontos = await vistosAte(
      ambiente.DB,
      pagina.map((item) => item.id),
      limiteDeVisto,
    )
    const ids = pagina.filter((item) => prontos.has(item.id)).map((item) => item.id)
    const escolhidos = ids.slice(0, restante)
    for (let i = 0; i < escolhidos.length; i += POR_ENVIO) {
      await ambiente.FILA_GEOCODIFICAR.sendBatch(
        escolhidos.slice(i, i + POR_ENVIO).map((imovelId) => ({ body: { imovelId } })),
      )
    }
    enviados += escolhidos.length
    restante -= escolhidos.length
  }
  console.log(JSON.stringify({ modulo: 'coleta', evento: 'geocodificar_enfileirados', enviados }))
  return enviados
}
