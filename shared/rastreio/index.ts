// Rastreio de produto (contratos.md §6, D44): grava eventos em `rastreio_evento` no D1. Diferente do
// Garimpo (Meta Pixel), aqui o rastreio é só interno, para as métricas do painel. Nunca lança: um
// evento perdido não pode quebrar a ação do usuário. Nunca dado pessoal nas props.
import type { D1Database } from '@cloudflare/workers-types'
import { novoId } from '../contratos/ids'
import type { EventoRastreio, PropsDe } from '../contratos/rastreio'
import { doUsuario, global } from '../db/dono'
import { rastreioEvento } from '../db/schema'
import { mascarar } from '../sentry/opcoes'

/** Tira das props qualquer texto com cara de dado pessoal (e-mail, CPF, telefone). */
function limpar(props: Record<string, unknown> | undefined): Record<string, unknown> {
  const limpas: Record<string, unknown> = {}
  for (const [chave, valor] of Object.entries(props ?? {})) {
    limpas[chave] = typeof valor === 'string' ? mascarar(valor) : valor
  }
  return limpas
}

/** Registra um evento. Sem `usuarioId`, o evento é anônimo (ex.: inscrição na lista de espera). */
export async function rastrear<E extends EventoRastreio>(
  d1: D1Database,
  evento: E,
  props: PropsDe<E>,
  usuarioId?: string | null,
): Promise<void> {
  const linha = {
    id: novoId('evt'),
    nome: evento,
    props: limpar(props as Record<string, unknown> | undefined),
  }
  try {
    if (usuarioId) await doUsuario(d1, usuarioId).inserir(rastreioEvento, linha)
    else await global(d1).inserir(rastreioEvento, linha)
  } catch (erro) {
    console.error('rastreio não gravou', {
      evento,
      erro: erro instanceof Error ? erro.message : String(erro),
    })
  }
}
