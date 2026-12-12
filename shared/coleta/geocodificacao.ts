// Geocodificação dos imóveis (A5; coleta.md §7, D40). Funções puras, usadas pelos dois caminhos:
// - lote offline (`ferramentas/geocodificacao/`, R + geocodebr/CNEFE): `partesDoEndereco` monta a
//   entrada e `resultadoDoGeocodebr` converte a saída;
// - fallback online (fila `geocodificar`, OpenCage): `consultaDoOpencage` monta o `q`,
//   `criarGeocoderOpencage` chama a API e `precisaoDoOpencage` converte o `_type`.
// Os dois terminam num `ResultadoGeocodificacao` com o distrito (`distritoDoPonto`, em
// `chaveDeLugar`) quando a precisão permite dizer o distrito.
import {
  chaveDeLugar,
  PRECISOES_GEO_BOAS,
  resultadoGeocodificacaoSchema,
  type FonteGeo,
  type ResultadoGeocodificacao,
} from '../contratos/mercado'
import { PRECISOES_GEO, type Geocoder, type PrecisaoGeo } from '../contratos/portas'
import type { Uf } from '../contratos/dominio'
import { distritoDoPonto, MALHA_SAO_PAULO, type MalhaDeDistritos } from './distritos'

// Precisão ------------------------------------------------------------------------------------------

/** Posição na escala (0 = `numero`, a melhor). */
function posicao(precisao: PrecisaoGeo): number {
  return PRECISOES_GEO.indexOf(precisao)
}

/** A precisão `nova` é estritamente melhor que a `atual` (nula = sem coordenada). */
export function precisaoMelhor(nova: PrecisaoGeo, atual: PrecisaoGeo | null): boolean {
  return atual === null || posicao(nova) < posicao(atual)
}

/** Precisão que dispensa o fallback online (`PRECISOES_GEO_BOAS`). */
export function precisaoBoa(precisao: string | null): boolean {
  return precisao !== null && (PRECISOES_GEO_BOAS as readonly string[]).includes(precisao)
}

/**
 * Quando o ponto diz o distrito: até `bairro`. No nível `municipio` o ponto é o centro da cidade e o
 * distrito sairia errado (vale mais "sem distrito" do que um distrito inventado).
 */
export function precisaoDizODistrito(precisao: PrecisaoGeo): boolean {
  return precisao !== 'municipio'
}

/** Desvio (m) até onde o número interpolado pelo geocodebr ainda conta como `numero`. */
export const DESVIO_MAXIMO_NUMERO_APROXIMADO_M = 100

/**
 * `precisao` do geocodebr (0.7) → `PrecisaoGeo`:
 * - `numero` → `numero`;
 * - `numero_aproximado` (número interpolado na mesma rua) → `numero` até
 *   `DESVIO_MAXIMO_NUMERO_APROXIMADO_M` de desvio, senão `logradouro`;
 * - `logradouro` → `logradouro`; `cep` → `cep`; `localidade` (bairro do CNEFE) → `bairro`;
 * - `municipio` → `municipio`. Qualquer outra coisa (ou vazio) → `null` (sem resultado).
 */
export function precisaoDoGeocodebr(
  precisao: string | null | undefined,
  desvioMetros?: number | null,
): PrecisaoGeo | null {
  switch ((precisao ?? '').trim().toLowerCase()) {
    case 'numero':
      return 'numero'
    case 'numero_aproximado':
      return desvioMetros !== null &&
        desvioMetros !== undefined &&
        Number.isFinite(desvioMetros) &&
        desvioMetros <= DESVIO_MAXIMO_NUMERO_APROXIMADO_M
        ? 'numero'
        : 'logradouro'
    case 'logradouro':
      return 'logradouro'
    case 'cep':
      return 'cep'
    case 'localidade':
      return 'bairro'
    case 'municipio':
      return 'municipio'
    default:
      return null
  }
}

const TIPOS_OPENCAGE: Record<string, PrecisaoGeo> = {
  building: 'numero',
  house: 'numero',
  road: 'logradouro',
  street: 'logradouro',
  path: 'logradouro',
  postcode: 'cep',
  neighbourhood: 'bairro',
  suburb: 'bairro',
  quarter: 'bairro',
  residential: 'bairro',
  city_district: 'bairro',
  hamlet: 'bairro',
  city: 'municipio',
  town: 'municipio',
  village: 'municipio',
  municipality: 'municipio',
}

/**
 * `components._type` do OpenCage → `PrecisaoGeo`. Tipos mais grossos que o município (`county`,
 * `state`, `country`…) ou desconhecidos → `null` (não serve para o mapa). Confiança 1 ou 2 (caixa de
 * dezenas de km) também é descartada.
 */
export function precisaoDoOpencage(
  tipo: string | null | undefined,
  confianca?: number | null,
): PrecisaoGeo | null {
  const precisao = TIPOS_OPENCAGE[(tipo ?? '').trim().toLowerCase()] ?? null
  if (precisao && confianca !== null && confianca !== undefined && confianca < 3) return null
  return precisao
}

// Endereço -----------------------------------------------------------------------------------------

export interface PartesDoEndereco {
  /** Tipo + nome do logradouro, sem complemento (`RUA VISCONDE SINTETICO`). */
  logradouro: string
  /** Número do imóvel; `null` em "SN", "S/N" ou sem número. */
  numero: number | null
}

/**
 * Separa logradouro e número do endereço como a Caixa escreve
 * (`RUA X, N. 766, Apto 18, TR B`). Tira o que atrapalha o casamento com o CNEFE: o nome antigo
 * (`… ANTIGA RUA UM`, `(ANTIGA RUA PROJETADA 04)`), o segundo logradouro de esquina (`A / B`) e o
 * complemento.
 */
export function partesDoEndereco(endereco: string): PartesDoEndereco {
  const texto = endereco.replace(/\s+/g, ' ').trim()
  const comNumero = /^(.*?),\s*N\s*[.º°]?\s*(.*)$/i.exec(texto)
  const antesDoNumero = comNumero ? comNumero[1]! : texto.split(',')[0]!
  let numero: number | null = null
  if (comNumero) {
    const depois = comNumero[2]!.split(',')[0]!.trim()
    const digitos = /^(?:N\s*[º°.]?\s*)?(\d{1,3}(?:\.\d{3})+|\d+)\b/i.exec(depois)
    if (digitos && !/^S\s*\/?\s*N\b/i.test(depois)) {
      const valor = Number(digitos[1]!.replace(/\./g, ''))
      numero = valor > 0 ? valor : null
    }
  }
  const logradouro = antesDoNumero
    .replace(/\([^)]*\)?/g, ' ') // (ANTIGA RUA PROJETADA 04)
    .split(' / ')[0]! // esquina: fica o primeiro
    .replace(/\s+ANTIGA\b.*$/i, '') // … ANTIGA RUA UM
    .replace(/\s+/g, ' ')
    .trim()
  return { logradouro, numero }
}

/** O que a geocodificação precisa saber do imóvel (o `ImovelParaGeocodificar` da camada de dados). */
export interface ImovelDoEndereco {
  uf: string
  cidade: string
  bairro: string | null
  endereco: string | null
  cep: string | null
}

/** `q` do OpenCage: `logradouro, número, bairro, cidade - UF, CEP, Brasil`. */
export function consultaDoOpencage(imovel: ImovelDoEndereco): string {
  const partes = imovel.endereco ? partesDoEndereco(imovel.endereco) : null
  const rua = partes?.logradouro
    ? partes.numero
      ? `${partes.logradouro}, ${partes.numero}`
      : partes.logradouro
    : null
  return [rua, imovel.bairro, `${imovel.cidade} - ${imovel.uf}`, imovel.cep, 'Brasil']
    .filter((parte): parte is string => !!parte && parte.trim().length > 0)
    .map((parte) => parte.trim())
    .join(', ')
}

// Resultado ----------------------------------------------------------------------------------------

/**
 * Monta o `ResultadoGeocodificacao` com o distrito: só no município da malha (São Paulo) e quando a
 * precisão diz o distrito; fora disso `null` (o contrato: nulo fora de SP ou sem polígono). Devolve
 * `null` se a coordenada não passar no contrato.
 */
export function montarResultado(
  ponto: { lat: number; lng: number; precisao: PrecisaoGeo },
  fonte: FonteGeo,
  cidade: string,
  malha: MalhaDeDistritos = MALHA_SAO_PAULO,
): ResultadoGeocodificacao | null {
  const distrito =
    chaveDeLugar(cidade) === malha.municipio && precisaoDizODistrito(ponto.precisao)
      ? distritoDoPonto(ponto.lat, ponto.lng, malha)
      : null
  const resultado = resultadoGeocodificacaoSchema.safeParse({
    lat: ponto.lat,
    lng: ponto.lng,
    precisao: ponto.precisao,
    fonte,
    distrito,
  })
  return resultado.success ? resultado.data : null
}

/** Uma linha da saída do script R (`geocodebr.R`). */
export interface LinhaDoGeocodebr {
  id: string
  lat: number | null
  lon: number | null
  precisao: string | null
  desvioMetros: number | null
}

/** Linha do geocodebr → resultado para gravar (ou `null` se o geocodebr não achou nada). */
export function resultadoDoGeocodebr(
  linha: LinhaDoGeocodebr,
  cidade: string,
  malha: MalhaDeDistritos = MALHA_SAO_PAULO,
): ResultadoGeocodificacao | null {
  const precisao = precisaoDoGeocodebr(linha.precisao, linha.desvioMetros)
  if (precisao === null || linha.lat === null || linha.lon === null) return null
  if (!Number.isFinite(linha.lat) || !Number.isFinite(linha.lon)) return null
  return montarResultado({ lat: linha.lat, lng: linha.lon, precisao }, 'geocodebr', cidade, malha)
}

// OpenCage -------------------------------------------------------------------------------------------

/** O OpenCage respondeu 402: a cota do dia acabou (a conta deles, não a nossa). Tentar amanhã. */
export class CotaDoOpencageEsgotada extends Error {
  constructor() {
    super('OpenCage: cota diária esgotada (402)')
    this.name = 'CotaDoOpencageEsgotada'
  }
}

/** Resposta do `GET {base}/json`, só com o que usamos. */
interface RespostaOpencage {
  results?: {
    geometry?: { lat?: number; lng?: number }
    confidence?: number
    components?: { _type?: string; state_code?: string; country_code?: string }
  }[]
}

/**
 * Primeiro resultado do OpenCage → ponto, ou `null` se não houver resultado útil (sem resultado,
 * fora do Brasil, em outra UF ou grosso demais).
 */
export function pontoDaRespostaOpencage(
  corpo: RespostaOpencage,
  uf: string,
): { lat: number; lng: number; precisao: PrecisaoGeo } | null {
  const primeiro = corpo.results?.[0]
  if (!primeiro) return null
  const { lat, lng } = primeiro.geometry ?? {}
  if (typeof lat !== 'number' || typeof lng !== 'number') return null
  const componentes = primeiro.components ?? {}
  if (componentes.country_code && componentes.country_code.toLowerCase() !== 'br') return null
  if (componentes.state_code && componentes.state_code.toUpperCase() !== uf.toUpperCase())
    return null
  const precisao = precisaoDoOpencage(componentes._type, primeiro.confidence)
  return precisao ? { lat, lng, precisao } : null
}

export interface OpcoesDoOpencage {
  /** `enderecoDoServico(ambiente, 'opencage')`. */
  base: string
  chave: string
  fetch?: typeof fetch
  /** Intervalo mínimo entre chamadas no mesmo isolate (plano grátis: 1 por segundo). */
  intervaloMs?: number
  esperar?: (ms: number) => Promise<void>
  agora?: () => number
}

const esperarDeVerdade = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms))

/**
 * `Geocoder` (porta do contrato) pelo OpenCage. Sem resultado útil → `null`. 402 lança
 * `CotaDoOpencageEsgotada`; 401, 403, 429 e 5xx lançam `Error` (a fila tenta de novo e, esgotadas as
 * tentativas, a mensagem vai para as mortas com alerta).
 */
export function criarGeocoderOpencage(opcoes: OpcoesDoOpencage): Geocoder {
  const buscar = opcoes.fetch ?? fetch
  const intervalo = opcoes.intervaloMs ?? 1100
  const esperar = opcoes.esperar ?? esperarDeVerdade
  const agora = opcoes.agora ?? Date.now
  let ultima = -Infinity

  return {
    async geocodificar(endereco: string, cidade: string, uf: Uf) {
      const falta = ultima + intervalo - agora()
      if (falta > 0) await esperar(falta)
      ultima = agora()
      // `consultaDoOpencage` já traz cidade e UF; endereço solto ganha as duas.
      const jaTemACidade = chaveDeLugar(endereco).includes(chaveDeLugar(cidade))
      const parametros = new URLSearchParams({
        q: jaTemACidade ? endereco : `${endereco}, ${cidade} - ${uf}, Brasil`,
        key: opcoes.chave,
        countrycode: 'br',
        limit: '1',
        no_annotations: '1',
        language: 'pt-BR',
      })
      const resposta = await buscar(`${opcoes.base.replace(/\/+$/, '')}/json?${parametros}`)
      if (resposta.status === 402) throw new CotaDoOpencageEsgotada()
      if (!resposta.ok) throw new Error(`OpenCage respondeu ${resposta.status}`)
      return pontoDaRespostaOpencage((await resposta.json()) as RespostaOpencage, uf)
    },
  }
}
