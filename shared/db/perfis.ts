// Perfil financeiro ↔ linha de `perfil_financeiro` (contratos.md §4). Os valores em R$ (dinheiro,
// renda, FGTS) e as escolhas de financiamento e FGTS vão cifrados em `dados_cifrados` com AES-GCM e a
// chave `CHAVE_CIFRA_PERFIL` (base64 de 32 bytes, operacao.md §2). O resto fica aberto porque o motor
// filtra por ele (cidades, tipos, objetivo).
//
// Quem usa: a frente I2 (`/api/perfis`, grava e lê o perfil do usuário pela porta `doUsuario`) e o job
// de compatibilidade da frente H (lê os perfis pela porta `entreUsuarios`). Ninguém decifra em outro
// lugar.
//
// Formato: `v1.<iv base64>.<cifrado base64>`. O dado adicional autenticado é `perfil.id:usuario.id`:
// o cifrado de um perfil não abre se for copiado para outra linha.
import { perfilFinanceiroSchema, type PerfilFinanceiro } from '../contratos/regras'
import type { AmbienteComum } from '../contratos/ambiente'
import type { Linha, NovaLinhaDoUsuario } from './dono'
import type { perfilFinanceiro } from './schema'

const VERSAO = 'v1'

/** O que vai cifrado. */
interface DadosCifrados {
  dinheiroDisponivelCentavos: number
  usaFinanciamento: boolean
  rendaMensalCentavos?: number
  usaFgts: boolean
  fgtsCentavos?: number
}

/** A chave do ambiente, com erro claro quando falta (rode `node scripts/credenciais.mjs`). */
export function chaveDoPerfil(ambiente: Pick<AmbienteComum, 'CHAVE_CIFRA_PERFIL'>): string {
  const chave = ambiente.CHAVE_CIFRA_PERFIL
  if (!chave) throw new Error('CHAVE_CIFRA_PERFIL não configurada (veja operacao.md §2).')
  return chave
}

function deBase64(texto: string): Uint8Array<ArrayBuffer> {
  const binario = atob(texto)
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return bytes
}

function paraBase64(bytes: Uint8Array): string {
  let binario = ''
  for (const byte of bytes) binario += String.fromCharCode(byte)
  return btoa(binario)
}

async function importarChave(chaveBase64: string): Promise<CryptoKey> {
  const bruta = deBase64(chaveBase64)
  if (bruta.length !== 32) throw new Error('CHAVE_CIFRA_PERFIL precisa ter 32 bytes em base64.')
  return crypto.subtle.importKey('raw', bruta, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

const dadoAdicional = (perfilId: string, usuarioId: string) =>
  new TextEncoder().encode(`${perfilId}:${usuarioId}`)

async function cifrar(
  dados: DadosCifrados,
  chaveBase64: string,
  perfilId: string,
  usuarioId: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const cifrado = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: dadoAdicional(perfilId, usuarioId) },
    await importarChave(chaveBase64),
    new TextEncoder().encode(JSON.stringify(dados)),
  )
  return `${VERSAO}.${paraBase64(iv)}.${paraBase64(new Uint8Array(cifrado))}`
}

async function decifrar(
  texto: string,
  chaveBase64: string,
  perfilId: string,
  usuarioId: string,
): Promise<DadosCifrados> {
  const [versao, iv, cifrado] = texto.split('.')
  if (versao !== VERSAO || !iv || !cifrado)
    throw new Error('perfil com cifra em formato desconhecido')
  const aberto = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: deBase64(iv), additionalData: dadoAdicional(perfilId, usuarioId) },
    await importarChave(chaveBase64),
    deBase64(cifrado),
  )
  return JSON.parse(new TextDecoder().decode(aberto)) as DadosCifrados
}

/**
 * Linha para gravar pela porta `doUsuario(d1, perfil.usuarioId).inserir(perfilFinanceiro, …)` (ou
 * `.atualizar`). Valida o perfil antes (Zod do contrato).
 */
export async function linhaDoPerfil(
  perfil: PerfilFinanceiro,
  chaveBase64: string,
): Promise<NovaLinhaDoUsuario<typeof perfilFinanceiro>> {
  const valido = perfilFinanceiroSchema.parse(perfil)
  const dados: DadosCifrados = {
    dinheiroDisponivelCentavos: valido.dinheiroDisponivelCentavos,
    usaFinanciamento: valido.usaFinanciamento,
    rendaMensalCentavos: valido.rendaMensalCentavos,
    usaFgts: valido.usaFgts,
    fgtsCentavos: valido.fgtsCentavos,
  }
  return {
    id: valido.id,
    nome: valido.nome,
    dadosCifrados: await cifrar(dados, chaveBase64, valido.id, valido.usuarioId),
    objetivo: valido.objetivo,
    cidades: valido.cidades,
    tipos: valido.tipos,
    aceitaOcupado: valido.aceitaOcupado,
    aceitaReforma: valido.aceitaReforma,
    margemAlvo: valido.margemAlvo,
    yieldAlvo: valido.yieldAlvo ?? null,
  }
}

/** Perfil do contrato a partir da linha lida do banco. Cifra adulterada ou de outra linha lança. */
export async function perfilDaLinha(
  linha: Linha<typeof perfilFinanceiro>,
  chaveBase64: string,
): Promise<PerfilFinanceiro> {
  const dados = await decifrar(linha.dadosCifrados, chaveBase64, linha.id, linha.usuarioId)
  return perfilFinanceiroSchema.parse({
    id: linha.id,
    usuarioId: linha.usuarioId,
    nome: linha.nome,
    ...dados,
    objetivo: linha.objetivo,
    cidades: linha.cidades,
    tipos: linha.tipos,
    aceitaOcupado: linha.aceitaOcupado,
    aceitaReforma: linha.aceitaReforma,
    margemAlvo: linha.margemAlvo,
    yieldAlvo: linha.yieldAlvo ?? undefined,
  })
}
