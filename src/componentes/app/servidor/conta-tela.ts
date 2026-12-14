// Dados das telas /conta, /conta/apagar e /perfis (mockup aprovado fatia5-conta-perfis-glossario-
// painel). Tudo pela camada com dono: só o que é do usuário da sessão.
import 'server-only'
import { eq } from 'drizzle-orm'
import type { DadosDaConta } from '@shared/contratos/notificacoes'
import type { PerfilFinanceiro } from '@shared/contratos/regras'
import { LIMITES, type Plano } from '@shared/assinatura'
import { planoEfetivo } from '@shared/cotas'
import { doUsuario } from '@shared/db/dono'
import { dadosDaConta } from '@shared/db/notificacoes'
import {
  ajusteUsuario,
  chatMensagem,
  compatibilidade,
  conta,
  documento,
  favorito,
  perfilFinanceiro,
} from '@shared/db/schema'
import { naoEncontrado, type SessaoDoApp } from './http'
import { listarPerfis } from './perfis'

export const NOME_DO_PLANO: Record<Plano, string> = {
  gratis: 'Grátis',
  iniciante: 'Iniciante',
  investidor: 'Investidor',
}

export interface ContaNaTela {
  dados: DadosDaConta
  plano: Plano
  /** Como a pessoa entra: `email` (link mágico) e/ou `google`. */
  provedores: string[]
  perfis: number
}

export async function contaNaTela(sessao: SessaoDoApp): Promise<ContaNaTela> {
  const { DB } = sessao.ambiente
  const eu = doUsuario(DB, sessao.usuarioId)
  const [dados, plano, contas, perfis] = await Promise.all([
    dadosDaConta(DB, sessao.usuarioId),
    planoEfetivo(DB, sessao.usuarioId),
    eu.selecionarCampos({ provedor: conta.provedor }, conta),
    eu.contar(perfilFinanceiro),
  ])
  if (!dados) throw naoEncontrado('Não encontramos a sua conta.')
  return { dados, plano, provedores: [...new Set(contas.map((c) => c.provedor))], perfis }
}

/** O que some quando a conta é apagada (lista da confirmação). */
export interface ODaConta {
  perfis: number
  favoritos: number
  ajustes: number
  perguntas: number
  editais: number
}

export async function oQueSomeComAConta(sessao: SessaoDoApp): Promise<ODaConta> {
  const eu = doUsuario(sessao.ambiente.DB, sessao.usuarioId)
  const [perfis, favoritos, ajustes, perguntas, editais] = await Promise.all([
    eu.contar(perfilFinanceiro),
    eu.contar(favorito),
    eu.contar(ajusteUsuario),
    eu.contar(chatMensagem, eq(chatMensagem.papel, 'usuario')),
    eu.contar(documento),
  ])
  return { perfis, favoritos, ajustes, perguntas, editais }
}

export interface PerfilDaLista {
  perfil: PerfilFinanceiro
  contagens: Record<'cabe' | 'apertado' | 'nao_cabe', number>
  /** Ainda sem nenhum resultado calculado (motor recalculando). */
  calculando: boolean
}

/** Perfis com as contagens de cada um, e o limite do plano. */
export async function perfisDaLista(
  sessao: SessaoDoApp,
): Promise<{ perfis: PerfilDaLista[]; limite: number }> {
  const { DB } = sessao.ambiente
  const eu = doUsuario(DB, sessao.usuarioId)
  const [perfis, plano] = await Promise.all([
    listarPerfis(sessao),
    planoEfetivo(DB, sessao.usuarioId),
  ])
  const lista = await Promise.all(
    perfis.map(async (perfil) => {
      const contagens = await eu.contarCompatibilidades(eq(compatibilidade.perfilId, perfil.id))
      const total = contagens.cabe + contagens.apertado + contagens.nao_cabe
      return { perfil, contagens, calculando: total === 0 }
    }),
  )
  return { perfis: lista, limite: LIMITES[plano].perfis }
}
