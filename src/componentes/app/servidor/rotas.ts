// Tratadores das rotas de API da frente I2 (contratos.md §7). Os `route.ts` só embrulham estes com
// `comUsuario` (sessão + mesma origem). Os testes chamam daqui, com a sessão de um usuário sintético.
import { z } from 'zod'
import { ajustesUsuarioSchema } from '@shared/contratos/regras'
import { LIMITES } from '@shared/assinatura'
import { planoEfetivo } from '@shared/cotas'
import { entradaPerfilSchema } from '../perfil-entrada'
import { carregarFeed, filtrosDaUrl } from './feed'
import { carregarFicha, salvarAjustes } from './ficha'
import { ErroDoApp, json, lerCorpo, responder, type ContextoComId, type SessaoDoApp } from './http'
import {
  apagarPerfil,
  criarPerfil,
  editarPerfil,
  listarPerfis,
  obterPerfil,
  perfilAtivo,
  perfilParaTela,
} from './perfis'

type Tratador<C = unknown> = (
  requisicao: Request,
  sessao: SessaoDoApp,
  contexto: C,
) => Promise<Response>

/** Perfil pedido em `?perfil=` (ou o primeiro). Id de outra pessoa → 404, sem perfil → 409. */
async function perfilDoPedido(sessao: SessaoDoApp, requisicao: Request) {
  const pedido = new URL(requisicao.url).searchParams.get('perfil')
  const perfis = await perfilAtivo(sessao, pedido)
  if (!perfis) throw new ErroDoApp(409, 'Crie seu perfil para ver o que cabe no seu bolso.')
  if (pedido && perfis.ativo.id !== pedido) throw new ErroDoApp(404, 'Não encontramos esse perfil.')
  return perfis.ativo
}

export const listarPerfisRota: Tratador = (_requisicao, sessao) =>
  responder(async () => {
    const [perfis, plano] = await Promise.all([
      listarPerfis(sessao),
      planoEfetivo(sessao.ambiente.DB, sessao.usuarioId),
    ])
    return json({ perfis: perfis.map(perfilParaTela), limite: LIMITES[plano].perfis })
  })

export const criarPerfilRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const entrada = await lerCorpo(requisicao, entradaPerfilSchema)
    const perfil = await criarPerfil(sessao, entrada)
    return json({ perfil: perfilParaTela(perfil) }, 201)
  })

export const obterPerfilRota: Tratador<ContextoComId> = (_requisicao, sessao, { params }) =>
  responder(async () => {
    const { id } = await params
    const perfil = await obterPerfil(sessao, id)
    if (!perfil) throw new ErroDoApp(404, 'Não encontramos esse perfil.')
    return json({ perfil: perfilParaTela(perfil) })
  })

export const editarPerfilRota: Tratador<ContextoComId> = (requisicao, sessao, { params }) =>
  responder(async () => {
    const { id } = await params
    const entrada = await lerCorpo(requisicao, entradaPerfilSchema)
    const perfil = await editarPerfil(sessao, id, entrada)
    return json({ perfil: perfilParaTela(perfil) })
  })

export const apagarPerfilRota: Tratador<ContextoComId> = (_requisicao, sessao, { params }) =>
  responder(async () => {
    const { id } = await params
    await apagarPerfil(sessao, id)
    return json({ apagado: true })
  })

export const feedRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const perfil = await perfilDoPedido(sessao, requisicao)
    const filtros = filtrosDaUrl(new URL(requisicao.url).searchParams)
    return json(await carregarFeed(sessao, perfil, filtros))
  })

export const fichaRota: Tratador<ContextoComId> = (requisicao, sessao, { params }) =>
  responder(async () => {
    const { id } = await params
    const perfil = await perfilDoPedido(sessao, requisicao)
    return json(await carregarFicha(sessao, id, perfil))
  })

const corpoDosAjustes = z.object({ ajustes: ajustesUsuarioSchema })

export const ajustesRota: Tratador<ContextoComId> = (requisicao, sessao, { params }) =>
  responder(async () => {
    const { id } = await params
    const { ajustes } = await lerCorpo(requisicao, corpoDosAjustes)
    const perfil = await perfilDoPedido(sessao, requisicao)
    await salvarAjustes(sessao, id, ajustes)
    return json(await carregarFicha(sessao, id, perfil))
  })
