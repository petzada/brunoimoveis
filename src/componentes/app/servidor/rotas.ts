// Tratadores das rotas de API da frente I2 (contratos.md §7). Os `route.ts` só embrulham estes com
// `comUsuario` (sessão + mesma origem). Os testes chamam daqui, com a sessão de um usuário sintético.
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { ajustesUsuarioSchema } from '@shared/contratos/regras'
import { LIMITES } from '@shared/assinatura'
import { planoEfetivo } from '@shared/cotas'
import { entradaPerfilSchema } from '../perfil-entrada'
import { carregarFeed, filtrosDaUrl } from './feed'
import { global } from '@shared/db/dono'
import { imovel } from '@shared/db/schema'
import { carregarFicha, salvarAjustes } from './ficha'
import { ErroDoApp, json, lerCorpo, responder, type ContextoComId, type SessaoDoApp } from './http'
import { carregarLeitura, carregarPagina } from './leitura'
import { cardDoMapa, carregarMapa, pedidoDoMapaDaUrl } from './mapa'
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

/**
 * Pinos do mapa (`?perfil=&bbox=&depoisDe=` + os filtros do feed: `resultado`, `tipo`,
 * `financiamento`, `desocupado`, `busca`).
 */
export const mapaRota: Tratador = (requisicao, sessao) =>
  responder(async () => {
    const perfil = await perfilDoPedido(sessao, requisicao)
    const parametros = new URL(requisicao.url).searchParams
    const pedido = pedidoDoMapaDaUrl(parametros)
    return json(await carregarMapa(sessao, perfil, filtrosDaUrl(parametros), pedido))
  })

/**
 * Ficha do imóvel. Com `?card=1`, só o card do feed (o pino tocado no mapa): os mesmos números do
 * feed, sem montar a ficha inteira.
 */
export const fichaRota: Tratador<ContextoComId> = (requisicao, sessao, { params }) =>
  responder(async () => {
    const { id } = await params
    const perfil = await perfilDoPedido(sessao, requisicao)
    if (new URL(requisicao.url).searchParams.get('card') === '1') {
      const card = await cardDoMapa(sessao, perfil, id)
      if (!card) throw new ErroDoApp(404, 'Não encontramos esse imóvel no seu perfil.')
      return json({ card })
    }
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

async function exigirImovel(sessao: SessaoDoApp, id: string): Promise<void> {
  const existe = await global(sessao.ambiente.DB).primeiro(imovel, eq(imovel.id, id))
  if (!existe) throw new ErroDoApp(404, 'Não encontramos esse imóvel.')
}

/** Documentos do catálogo ligados ao imóvel (aba Documentos), com quantas citações cada um tem. */
export const documentosRota: Tratador<ContextoComId> = (_requisicao, sessao, { params }) =>
  responder(async () => {
    const { id } = await params
    await exigirImovel(sessao, id)
    const leitura = await carregarLeitura(sessao.ambiente.DB, id)
    return json({ estado: leitura.estado, documentos: leitura.documentos })
  })

export type ContextoDaPagina = {
  params: Promise<{ id: string; documentoId: string; pagina: string }>
}

/**
 * Uma página de um documento do imóvel: texto mascarado do R2, trechos citados e itens que citam.
 * Documento de upload (de qualquer usuário) ou de outro imóvel → 404.
 */
export const paginaRota: Tratador<ContextoDaPagina> = (_requisicao, sessao, { params }) =>
  responder(async () => {
    const { id, documentoId, pagina } = await params
    const numero = /^\d{1,4}$/.test(pagina) ? Number(pagina) : Number.NaN
    return json(await carregarPagina(sessao.ambiente, id, documentoId, numero))
  })
