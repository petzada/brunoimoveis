// Máscara de dado pessoal (analise.md §2, AGENTS.md regra 6, D38). O LLM só recebe texto mascarado:
// CPF e RG viram placeholders (`[CPF_1]`, `[RG_1]`) ANTES de qualquer chamada de extração, riscos,
// Jev ou chat. O mapa placeholder → valor real é cifrado (AES-GCM, `CHAVE_CIFRA_PII`) e guardado com
// o texto em `textos/{sha256}.json`; nunca vai ao LLM nem à tela.
//
// - CPF: `\d{3}\.?\d{3}\.?\d{3}-?\d{2}`, só se o dígito verificador bater (brazilian-utils).
// - RG: número perto de "RG", "R.G.", "identidade" ou seguido de órgão emissor ("SSP").
// - CNPJ: NÃO é mascarado (identifica banco, leiloeiro, condomínio).
// O mesmo valor recebe o mesmo placeholder em todas as páginas do documento.
import { isValidCPF } from '@brazilian-utils/brazilian-utils'

export type MapaDePii = Record<string, string>

/** CPF com ou sem pontuação, sem dígito colado antes ou depois. */
const CPF = /(?<![\d.])\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?![\d])/g

/**
 * RG: o número logo depois do rótulo ("RG nº 12.345.678-9", "R.G. 1234567", "identidade 12345678")
 * ou antes do órgão emissor ("12.345.678-9 SSP/SP", "12.345.678-X/SSP").
 */
const RG_DEPOIS_DO_ROTULO =
  /(\b(?:RG|R\.\s?G\.?|C[ée]dula de identidade|identidade)(?:\s*(?:n[º°o.]*|sob o n[º°o.]*|de n[º°o.]*))?\s*[:-]?\s*)(\d{1,2}\.?\d{3}\.?\d{3}(?:-?[\dxX])?)(?![\d])/gi
const RG_ANTES_DO_ORGAO =
  /(?<![\d.])(\d{1,2}\.?\d{3}\.?\d{3}(?:-?[\dxX])?)(\s*[-/]?\s*(?:SSP|SESP|SSPDS|DETRAN|IFP|PC)\b)/gi

export interface ResultadoDaMascara {
  paginas: string[]
  mapa: MapaDePii
}

/** Placeholders já usados (para reaproveitar o mesmo número no mesmo valor). */
class Placeholders {
  private readonly porValor = new Map<string, string>()
  private readonly contagem: Record<string, number> = {}
  readonly mapa: MapaDePii = {}

  para(tipo: 'CPF' | 'RG', valor: string): string {
    const chave = `${tipo}:${valor.replace(/\D/g, '').toUpperCase()}${valor.match(/[xX]$/) ? 'X' : ''}`
    const existente = this.porValor.get(chave)
    if (existente) return existente
    const numero = (this.contagem[tipo] = (this.contagem[tipo] ?? 0) + 1)
    const placeholder = `[${tipo}_${numero}]`
    this.porValor.set(chave, placeholder)
    this.mapa[placeholder] = valor
    return placeholder
  }
}

/** Troca CPF e RG por placeholders em todas as páginas. */
export function mascararPII(paginas: string[]): ResultadoDaMascara {
  const placeholders = new Placeholders()
  const mascaradas = paginas.map((pagina) =>
    pagina
      .replace(CPF, (achado) =>
        isValidCPF(achado) ? placeholders.para('CPF', achado) : achado,
      )
      .replace(
        RG_DEPOIS_DO_ROTULO,
        (_tudo, rotulo: string, numero: string) => `${rotulo}${placeholders.para('RG', numero)}`,
      )
      .replace(
        RG_ANTES_DO_ORGAO,
        (_tudo, numero: string, orgao: string) => `${placeholders.para('RG', numero)}${orgao}`,
      ),
  )
  return { paginas: mascaradas, mapa: placeholders.mapa }
}

/** Sobrou algo com cara de CPF válido? (guarda antes de mandar texto ao LLM) */
export function temCpf(texto: string): boolean {
  for (const achado of texto.match(CPF) ?? []) if (isValidCPF(achado)) return true
  return false
}

// Cifra do mapa -------------------------------------------------------------------------------------

const deBase64 = (texto: string) => Uint8Array.from(atob(texto), (c) => c.charCodeAt(0))
const paraBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))

async function chaveAes(chaveBase64: string | undefined): Promise<CryptoKey> {
  if (!chaveBase64) throw new Error('CHAVE_CIFRA_PII ausente: não dá para guardar o mapa de PII')
  const bruta = deBase64(chaveBase64)
  if (bruta.length !== 32) throw new Error('CHAVE_CIFRA_PII precisa ter 32 bytes (base64)')
  return crypto.subtle.importKey('raw', bruta, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** Dado adicional autenticado: o mapa só abre junto do texto do mesmo documento. */
const dadoAdicional = (sha256: string) => new TextEncoder().encode(`textos/${sha256}`)

/** Cifra o mapa (base64 de `iv || cifrado`). Mapa vazio → `null` (nada a guardar). */
export async function cifrarMapa(
  mapa: MapaDePii,
  sha256: string,
  chaveBase64: string | undefined,
): Promise<string | null> {
  if (Object.keys(mapa).length === 0) return null
  const chave = await chaveAes(chaveBase64)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cifrado = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: dadoAdicional(sha256) },
      chave,
      new TextEncoder().encode(JSON.stringify(mapa)),
    ),
  )
  const juntos = new Uint8Array(iv.length + cifrado.length)
  juntos.set(iv)
  juntos.set(cifrado, iv.length)
  return paraBase64(juntos)
}

/** Abre o mapa (só para a equipe, em caso de necessidade legal; nunca vai ao LLM nem à tela). */
export async function decifrarMapa(
  mapaCifrado: string,
  sha256: string,
  chaveBase64: string | undefined,
): Promise<MapaDePii> {
  const chave = await chaveAes(chaveBase64)
  const juntos = deBase64(mapaCifrado)
  const aberto = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: juntos.slice(0, 12), additionalData: dadoAdicional(sha256) },
    chave,
    juntos.slice(12),
  )
  return JSON.parse(new TextDecoder().decode(aberto)) as MapaDePii
}
