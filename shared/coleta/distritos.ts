// Distrito do imóvel por ponto-em-polígono (coleta.md §7; D40). A malha é a dos 96 distritos do
// município de São Paulo (IBGE, Censo 2022, simplificada a 5 m), gerada por
// `ferramentas/geocodificacao/malha-distritos.R` em `distritos-sao-paulo.json`. Serve aos dois
// caminhos: o lote offline (geocodebr, na máquina) e o fallback online (OpenCage, no motor).
//
// O nome sai SEMPRE por `chaveDeLugar` (caixa alta, sem acento): é a chave com que a frente D grava
// `preco_m2.distrito`. Grafia diferente = cruzamento que falha calado.
import { chaveDeLugar } from '../contratos/mercado'
import malhaBruta from './distritos-sao-paulo.json'

/** `[lng, lat]`, como no GeoJSON. */
type Ponto = readonly [number, number]
type Anel = readonly Ponto[]
/** Anel externo seguido dos buracos. */
type Poligono = readonly Anel[]

export interface DistritoDaMalha {
  /** Código IBGE do distrito (9 dígitos: município + distrito). */
  codigo: string
  /** Nome em `chaveDeLugar` (ex.: `JARDIM ANGELA`). */
  nome: string
  /** `[oeste, sul, leste, norte]`. */
  caixa: readonly [number, number, number, number]
  poligonos: readonly Poligono[]
}

export interface MalhaDeDistritos {
  /** Município em `chaveDeLugar` (só ele tem distrito). */
  municipio: string
  distritos: readonly DistritoDaMalha[]
}

interface MalhaNoArquivo {
  municipio: string
  distritos: { codigo: string; nome: string; caixa: number[]; poligonos: number[][][][] }[]
}

function carregar(bruta: MalhaNoArquivo): MalhaDeDistritos {
  return {
    municipio: chaveDeLugar(bruta.municipio),
    distritos: bruta.distritos.map((distrito) => ({
      codigo: distrito.codigo,
      nome: chaveDeLugar(distrito.nome),
      caixa: distrito.caixa as unknown as DistritoDaMalha['caixa'],
      poligonos: distrito.poligonos as unknown as Poligono[],
    })),
  }
}

/** Malha versionada dos distritos do município de São Paulo. */
export const MALHA_SAO_PAULO: MalhaDeDistritos = carregar(malhaBruta as MalhaNoArquivo)

/**
 * Os 96 distritos de São Paulo em `chaveDeLugar`, em ordem de código IBGE: os valores possíveis de
 * `imovel.distrito` (a frente D confere os dela contra esta lista).
 */
export const DISTRITOS_SAO_PAULO: readonly string[] = MALHA_SAO_PAULO.distritos.map((d) => d.nome)

/**
 * Ponto colado na divisa (até esta distância de um distrito) entra no distrito mais próximo: a
 * simplificação de 5 m deixa frestas entre vizinhos.
 */
export const TOLERANCIA_DA_DIVISA_M = 25

const METROS_POR_GRAU_LAT = 111_320

/** Ray casting (regra par-ímpar) num anel. */
function dentroDoAnel(lng: number, lat: number, anel: Anel): boolean {
  let dentro = false
  for (let i = 0, j = anel.length - 1; i < anel.length; j = i++) {
    const [xi, yi] = anel[i]!
    const [xj, yj] = anel[j]!
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) dentro = !dentro
  }
  return dentro
}

function dentroDoPoligono(lng: number, lat: number, poligono: Poligono): boolean {
  const [externo, ...buracos] = poligono
  if (!externo || !dentroDoAnel(lng, lat, externo)) return false
  return !buracos.some((buraco) => dentroDoAnel(lng, lat, buraco))
}

function dentroDaCaixa(lng: number, lat: number, caixa: DistritoDaMalha['caixa'], folga = 0) {
  return (
    lng >= caixa[0] - folga &&
    lng <= caixa[2] + folga &&
    lat >= caixa[1] - folga &&
    lat <= caixa[3] + folga
  )
}

/** Distância em metros do ponto ao segmento (projeção plana local: basta para dezenas de metros). */
function distanciaAoSegmentoM(lng: number, lat: number, a: Ponto, b: Ponto): number {
  const kx = METROS_POR_GRAU_LAT * Math.cos((lat * Math.PI) / 180)
  const ky = METROS_POR_GRAU_LAT
  const ax = (a[0] - lng) * kx
  const ay = (a[1] - lat) * ky
  const bx = (b[0] - lng) * kx
  const by = (b[1] - lat) * ky
  const dx = bx - ax
  const dy = by - ay
  const comprimento2 = dx * dx + dy * dy
  const t = comprimento2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / comprimento2))
  return Math.hypot(ax + t * dx, ay + t * dy)
}

function distanciaAoDistritoM(lng: number, lat: number, distrito: DistritoDaMalha): number {
  let menor = Infinity
  for (const poligono of distrito.poligonos) {
    for (const anel of poligono) {
      for (let i = 1; i < anel.length; i++) {
        menor = Math.min(menor, distanciaAoSegmentoM(lng, lat, anel[i - 1]!, anel[i]!))
      }
    }
  }
  return menor
}

/**
 * O distrito (em `chaveDeLugar`) que contém o ponto, ou `null` se ele está fora do município da
 * malha. Ponto numa fresta da divisa (até `TOLERANCIA_DA_DIVISA_M`) fica com o distrito mais próximo.
 */
export function distritoDoPonto(
  lat: number,
  lng: number,
  malha: MalhaDeDistritos = MALHA_SAO_PAULO,
): string | null {
  for (const distrito of malha.distritos) {
    if (!dentroDaCaixa(lng, lat, distrito.caixa)) continue
    if (distrito.poligonos.some((poligono) => dentroDoPoligono(lng, lat, poligono))) {
      return distrito.nome
    }
  }
  // Fresta da simplificação: o mais próximo, se estiver colado.
  const folgaEmGraus = (TOLERANCIA_DA_DIVISA_M * 2) / METROS_POR_GRAU_LAT
  let melhor: { nome: string; distancia: number } | null = null
  for (const distrito of malha.distritos) {
    if (!dentroDaCaixa(lng, lat, distrito.caixa, folgaEmGraus)) continue
    const distancia = distanciaAoDistritoM(lng, lat, distrito)
    if (distancia <= TOLERANCIA_DA_DIVISA_M && (!melhor || distancia < melhor.distancia)) {
      melhor = { nome: distrito.nome, distancia }
    }
  }
  return melhor?.nome ?? null
}
