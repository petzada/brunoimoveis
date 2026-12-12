// Dados sintéticos para os testes da frente H (nenhum dado real, D38).
import type { D1Database } from '@cloudflare/workers-types'
import { env } from 'cloudflare:workers'
import { novoId } from '../../contratos/ids'
import type { PerfilFinanceiro } from '../../contratos/regras'
import { doUsuario, global } from '../../db/dono'
import { chaveDoPerfil, linhaDoPerfil } from '../../db/perfis'
import { imovel, perfilFinanceiro } from '../../db/schema'

export const CHAVE_PERFIL = chaveDoPerfil(env)

export type NovoImovel = Partial<typeof imovel.$inferInsert>

export function linhaDeImovel(dados: NovoImovel = {}): typeof imovel.$inferInsert {
  const id = dados.id ?? novoId('imv')
  return {
    id,
    fonteId: 'caixa',
    chaveFonte: id,
    modalidade: 'venda_online',
    status: 'ativo',
    uf: 'SP',
    cidade: 'SAO PAULO',
    tipo: 'apartamento',
    precoCentavos: 150_000_00,
    avaliacaoCentavos: 250_000_00,
    linkOficial: 'https://exemplo.invalid/imovel',
    ...dados,
  }
}

/** Grava imóveis sintéticos em lotes (o D1 aceita até 100 parâmetros por consulta). */
export async function criarImoveis(d1: D1Database, linhas: NovoImovel[]): Promise<string[]> {
  const prontas = linhas.map(linhaDeImovel)
  const banco = global(d1)
  const consultas = []
  for (let i = 0; i < prontas.length; i += 4) {
    consultas.push(banco.inserir(imovel, prontas.slice(i, i + 4)))
  }
  for (let i = 0; i < consultas.length; i += 100) {
    const [primeira, ...resto] = consultas.slice(i, i + 100)
    await banco.lote([primeira!, ...resto])
  }
  return prontas.map((linha) => linha.id)
}

export function perfilSintetico(
  usuarioId: string,
  dados: Partial<PerfilFinanceiro> = {},
): PerfilFinanceiro {
  return {
    id: novoId('prf'),
    usuarioId,
    nome: 'Revenda em SP',
    dinheiroDisponivelCentavos: 200_000_00,
    usaFinanciamento: false,
    usaFgts: false,
    objetivo: 'revender',
    cidades: [{ uf: 'SP', cidade: 'São Paulo' }],
    tipos: ['apartamento'],
    aceitaOcupado: false,
    aceitaReforma: 'leve',
    margemAlvo: 0.2,
    ...dados,
  }
}

/** Grava o perfil cifrado pela porta do dono (como a rota de perfis da I2 faz). */
export async function criarPerfil(
  d1: D1Database,
  usuarioId: string,
  dados: Partial<PerfilFinanceiro> = {},
): Promise<PerfilFinanceiro> {
  const perfil = perfilSintetico(usuarioId, dados)
  await doUsuario(d1, usuarioId).inserir(
    perfilFinanceiro,
    await linhaDoPerfil(perfil, CHAVE_PERFIL),
  )
  return perfil
}
