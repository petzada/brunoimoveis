// Lote offline da geocodificação (coleta.md §7, D40): as partes puras de `geocodificar.ts`
// (entrada do geocodebr, SQL de gravação e relatório de cobertura). Testadas sem R e sem D1.
import geohash from 'ngeohash'
import { MALHA_SAO_PAULO, type MalhaDeDistritos } from '../../shared/coleta/distritos'
import {
  partesDoEndereco,
  precisaoBoa,
  resultadoDoGeocodebr,
  type LinhaDoGeocodebr,
} from '../../shared/coleta/geocodificacao'
import {
  chaveDeLugar,
  resultadoGeocodificacaoSchema,
  type ResultadoGeocodificacao,
} from '../../shared/contratos/mercado'
import { PRECISOES_GEO, type PrecisaoGeo } from '../../shared/contratos/portas'

/** Colunas que o lote lê de `imovel` (as do `ImovelParaGeocodificar` da camada de dados). */
export interface ImovelExportado {
  id: string
  uf: string
  cidade: string
  bairro: string | null
  endereco: string | null
  cep: string | null
}

const UF = /^[A-Z]{2}$/

/**
 * O mesmo filtro de `imoveisSemCoordenada` (shared/db/geocodificacao.ts), em SQL para o
 * `wrangler d1 execute`: ativos, sem `lat`, nas UFs pedidas.
 */
export function sqlDosImoveisSemCoordenada(ufs: string[]): string {
  for (const uf of ufs) if (!UF.test(uf)) throw new Error(`UF inválida: ${uf}`)
  const filtroUf = ufs.length ? ` AND uf IN (${ufs.map((uf) => `'${uf}'`).join(', ')})` : ''
  return (
    'SELECT id, uf, cidade, bairro, endereco, cep FROM imovel ' +
    `WHERE status = 'ativo' AND lat IS NULL${filtroUf} ORDER BY id`
  )
}

/** Uma linha da entrada do `geocodebr.R`. */
export interface EntradaDoGeocodebr {
  id: string
  uf: string
  cidade: string
  logradouro: string | null
  numero: number | null
  bairro: string | null
  cep: string | null
}

export function entradaDoGeocodebr(imoveis: ImovelExportado[]): EntradaDoGeocodebr[] {
  return imoveis.map((imovel) => {
    const partes = imovel.endereco ? partesDoEndereco(imovel.endereco) : null
    return {
      id: imovel.id,
      uf: imovel.uf,
      cidade: imovel.cidade,
      logradouro: partes?.logradouro || null,
      numero: partes?.numero ?? null,
      bairro: imovel.bairro,
      cep: imovel.cep?.replace(/\D/g, '') || null,
    }
  })
}

/** Uma linha da saída do `geocodebr.R` (JSON). */
export interface SaidaDoGeocodebr {
  id: string
  lat: number | null
  lon: number | null
  precisao: string | null
  tipo_resultado: string | null
  desvio_metros: number | null
  cod_setor: string | null
  empate: boolean | null
}

export function linhaDoGeocodebr(saida: SaidaDoGeocodebr): LinhaDoGeocodebr {
  return {
    id: saida.id,
    lat: saida.lat,
    lon: saida.lon,
    precisao: saida.precisao,
    desvioMetros: saida.desvio_metros,
  }
}

export interface ItemGeocodificado {
  imovelId: string
  cidade: string
  resultado: ResultadoGeocodificacao
  /** Código do setor censitário do CNEFE (para conferir o distrito). */
  codSetor: string | null
}

/** Junta a saída do geocodebr aos imóveis exportados e converte (sem resultado fica de fora). */
export function resultadosDoLote(
  imoveis: ImovelExportado[],
  saidas: SaidaDoGeocodebr[],
  malha: MalhaDeDistritos = MALHA_SAO_PAULO,
): ItemGeocodificado[] {
  const porId = new Map(imoveis.map((imovel) => [imovel.id, imovel]))
  const itens: ItemGeocodificado[] = []
  for (const saida of saidas) {
    const imovel = porId.get(saida.id)
    if (!imovel) continue
    const resultado = resultadoDoGeocodebr(linhaDoGeocodebr(saida), imovel.cidade, malha)
    if (resultado) {
      itens.push({
        imovelId: imovel.id,
        cidade: imovel.cidade,
        resultado,
        codSetor: saida.cod_setor,
      })
    }
  }
  return itens
}

const texto = (valor: string) => `'${valor.replace(/'/g, "''")}'`
const numero = (valor: number) => {
  if (!Number.isFinite(valor)) throw new Error(`número inválido: ${valor}`)
  return String(valor)
}

/**
 * SQL que grava o lote (as mesmas colunas de `gravarGeocodificacoes`, com `geo_fonte = 'geocodebr'` e
 * `geo_em`, que a rotina das 05:00 usa para pedir a compatibilidade; pedido #71 a).
 * `AND lat IS NULL`: não passa por cima de coordenada gravada enquanto o lote rodava (fallback).
 */
export function sqlDaGravacao(itens: ItemGeocodificado[], agora: Date = new Date()): string {
  const em = texto(agora.toISOString())
  const linhas = itens.map(({ imovelId, resultado: bruto }) => {
    const resultado = resultadoGeocodificacaoSchema.parse(bruto)
    const hash = resultado.geohash6 ?? geohash.encode(resultado.lat, resultado.lng, 6)
    const distrito =
      resultado.distrito === undefined
        ? ''
        : `, distrito = ${resultado.distrito === null ? 'NULL' : texto(resultado.distrito)}`
    return (
      `UPDATE imovel SET lat = ${numero(resultado.lat)}, lng = ${numero(resultado.lng)}, ` +
      `geo_precisao = ${texto(resultado.precisao)}, geo_fonte = ${texto(resultado.fonte)}, ` +
      `geohash6 = ${texto(hash)}, geo_em = ${em}${distrito} WHERE id = ${texto(imovelId)} AND lat IS NULL;`
    )
  })
  return linhas.join('\n') + (linhas.length ? '\n' : '')
}

/** Distrito (em `chaveDeLugar`) pelo código do setor censitário (os 9 primeiros dígitos). */
export function distritoDoSetor(
  codSetor: string | null,
  malha: MalhaDeDistritos = MALHA_SAO_PAULO,
): string | null {
  if (!codSetor || codSetor.length < 9) return null
  const codigo = codSetor.slice(0, 9)
  return malha.distritos.find((distrito) => distrito.codigo === codigo)?.nome ?? null
}

const pct = (parte: number, todo: number) =>
  todo === 0 ? 0 : Math.round((parte / todo) * 1000) / 10

export interface RelatorioDoLote {
  imoveis: number
  comCoordenada: number
  porPrecisao: Record<PrecisaoGeo, number>
  /** `numero` + `logradouro` (dispensam o fallback online). */
  precisaoBoa: number
  precisaoBoaPct: number
  /** Para o fallback online (sem coordenada ou abaixo de `logradouro`). */
  paraOFallback: number
  municipioDaMalha: {
    imoveis: number
    comDistrito: number
    comDistritoPct: number
    /** Com distrito pelo polígono e setor do CNEFE no mesmo município: quantos batem. */
    conferidosPeloSetor: number
    concordamComOSetor: number
    concordanciaPct: number
  }
}

export function relatorioDoLote(
  imoveis: ImovelExportado[],
  itens: ItemGeocodificado[],
  malha: MalhaDeDistritos = MALHA_SAO_PAULO,
): RelatorioDoLote {
  const porPrecisao = Object.fromEntries(PRECISOES_GEO.map((p) => [p, 0])) as Record<
    PrecisaoGeo,
    number
  >
  for (const item of itens) porPrecisao[item.resultado.precisao]++
  const boa = itens.filter((item) => precisaoBoa(item.resultado.precisao)).length

  const daMalha = (cidade: string) => chaveDeLugar(cidade) === malha.municipio
  const imoveisDaMalha = imoveis.filter((imovel) => daMalha(imovel.cidade)).length
  const itensDaMalha = itens.filter((item) => daMalha(item.cidade))
  const comDistrito = itensDaMalha.filter((item) => item.resultado.distrito).length
  let conferidos = 0
  let concordam = 0
  for (const item of itensDaMalha) {
    const peloSetor = distritoDoSetor(item.codSetor, malha)
    if (!item.resultado.distrito || !peloSetor) continue
    conferidos++
    if (peloSetor === item.resultado.distrito) concordam++
  }

  return {
    imoveis: imoveis.length,
    comCoordenada: itens.length,
    porPrecisao,
    precisaoBoa: boa,
    precisaoBoaPct: pct(boa, imoveis.length),
    paraOFallback: imoveis.length - boa,
    municipioDaMalha: {
      imoveis: imoveisDaMalha,
      comDistrito,
      comDistritoPct: pct(comDistrito, imoveisDaMalha),
      conferidosPeloSetor: conferidos,
      concordamComOSetor: concordam,
      concordanciaPct: pct(concordam, conferidos),
    },
  }
}
