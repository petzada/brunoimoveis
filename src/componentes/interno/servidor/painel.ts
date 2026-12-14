// Painel interno, fatia 5 (F13, frente I3; contratos.md §7): premissas, regras de modalidade,
// glossário, convites e lista de espera, flags, custos de IA, métricas e reprocessamento.
//
// A camada de dados (`shared/db/painel.ts`, `shared/flags`) não confere papel: quem confere é a rota
// (`comPapel('especialista', …)` + `soFundador`/`exigirFundador`, ./http.ts). Toda escrita grava quem
// mudou e quando (premissa: `atualizado_por/em`; regra: `revisado_por/em`; flag: `atualizado_por/em`;
// convite: `criado_por`) e deixa um registro no log, só com identificadores (nunca e-mail ou valor de
// dado pessoal).
import { VERSAO_PROMPT } from '@shared/analise/versao'
import type { RegraModalidade, TermoGlossario } from '@shared/contratos/conteudo'
import type { Modalidade } from '@shared/contratos/dominio'
import type { ChaveFlag } from '@shared/contratos/flags'
import type {
  PedidoDeFlag,
  PedidoDePremissa,
  PedidoDeRegraModalidade,
  PedidoDeReprocessar,
  PremissaEditavel,
  ResultadoDoReprocessar,
} from '@shared/contratos/painel'
import {
  apagarTermo,
  gravarPremissa,
  gravarRegraModalidade,
  gravarTermo,
  imoveisParaReprocessar,
  perfisParaRecalcular,
} from '@shared/db/painel'
import { gravarFlag, listarFlags, type EstadoDaFlag } from '@shared/flags'
import { convidar, type ResultadoDoConvite } from '@shared/notificacoes/convites'
import { ehPremissaTecnica } from '../premissas-tela'
import { ErroDoPainel, exigirFundador, type SessaoDoPainel } from './http'

/** Máximo de mensagens num `sendBatch` das Queues da Cloudflare. */
export const MENSAGENS_POR_LOTE = 100

// Premissas -------------------------------------------------------------------------------------

export type PremissaGravada = PremissaEditavel & {
  /** Perfis com o recálculo de compatibilidade na fila. */
  perfisEnfileirados: number
  /** `false` se a premissa foi gravada mas parte do recálculo não entrou na fila. */
  recalculoEnfileirado: boolean
}

/**
 * Enfileira `compatibilidade` `{ perfilId }` de todos os perfis, em páginas de 100 (o limite do
 * `sendBatch`). Devolve quantos entraram e se algum lote falhou (o resto segue).
 */
export async function enfileirarRecalculoDeTodosOsPerfis(
  ambiente: SessaoDoPainel['ambiente'],
): Promise<{ enfileirados: number; falhou: boolean }> {
  let enfileirados = 0
  let falhou = false
  let depoisDe: string | undefined
  for (;;) {
    const ids = await perfisParaRecalcular(ambiente.DB, { depoisDe, limite: MENSAGENS_POR_LOTE })
    if (ids.length === 0) break
    try {
      await ambiente.FILA_COMPATIBILIDADE.sendBatch(ids.map((perfilId) => ({ body: { perfilId } })))
      enfileirados += ids.length
    } catch (erro) {
      falhou = true
      console.error('recálculo de perfis não entrou na fila depois de mudar premissa', {
        perfis: ids.length,
        erro: erro instanceof Error ? erro.message : String(erro),
      })
    }
    if (ids.length < MENSAGENS_POR_LOTE) break
    depoisDe = ids.at(-1)
  }
  return { enfileirados, falhou }
}

/** Grava a premissa (quem e quando) e pede o recálculo de todos os perfis. */
export async function alterarPremissa(
  sessao: SessaoDoPainel,
  chave: string,
  pedido: PedidoDePremissa,
  agora?: Date,
): Promise<PremissaGravada> {
  // Parâmetros técnicos (limiar do Jev, alerta de custo, pesos da nota): só o fundador (mockup fatia5).
  if (ehPremissaTecnica(chave)) exigirFundador(sessao)
  const resultado = await gravarPremissa(sessao.ambiente.DB, chave, pedido, sessao.usuarioId, agora)
  if (!resultado.ok) {
    if (resultado.motivo === 'chave_desconhecida') {
      throw new ErroDoPainel(404, 'Não encontramos essa premissa.')
    }
    throw new ErroDoPainel(
      400,
      chave === 'reforma_padrao'
        ? 'Escolha um nível de reforma (leve, média ou pesada).'
        : 'Informe um número.',
      { valor: 'valor_invalido' },
    )
  }
  console.info('premissa alterada no painel', { chave, por: sessao.usuarioId })
  // Mesmo valor (só fonte ou descrição mudou): nenhum número muda, sem recálculo (pedido #89 d).
  if (!resultado.valorMudou) {
    return { ...resultado.premissa, perfisEnfileirados: 0, recalculoEnfileirado: true }
  }
  const { enfileirados, falhou } = await enfileirarRecalculoDeTodosOsPerfis(sessao.ambiente)
  return { ...resultado.premissa, perfisEnfileirados: enfileirados, recalculoEnfileirado: !falhou }
}

// Regras de modalidade --------------------------------------------------------------------------

export async function alterarRegraModalidade(
  sessao: SessaoDoPainel,
  modalidade: Modalidade,
  pedido: PedidoDeRegraModalidade,
  agora?: Date,
): Promise<RegraModalidade> {
  const regra = await gravarRegraModalidade(
    sessao.ambiente.DB,
    modalidade,
    pedido,
    sessao.usuarioId,
    agora,
  )
  console.info('regra de modalidade revisada no painel', { modalidade, por: sessao.usuarioId })
  return regra
}

// Glossário -------------------------------------------------------------------------------------

export async function salvarTermo(
  sessao: SessaoDoPainel,
  termo: TermoGlossario,
): Promise<TermoGlossario> {
  const gravado = await gravarTermo(sessao.ambiente.DB, termo)
  console.info('termo do glossário gravado no painel', {
    chave: termo.chave,
    publicado: termo.publicado,
    por: sessao.usuarioId,
  })
  return gravado
}

export async function removerTermo(sessao: SessaoDoPainel, chave: string): Promise<boolean> {
  const apagado = await apagarTermo(sessao.ambiente.DB, chave)
  if (apagado)
    console.info('termo do glossário apagado no painel', { chave, por: sessao.usuarioId })
  return apagado
}

// Convites --------------------------------------------------------------------------------------

export type ConviteFeito = { email: string } & ResultadoDoConvite

/**
 * Um `convidar()` (frente H) por e-mail, em ordem, sem repetir. Os e-mails chegam já validados e
 * normalizados (`emailSchema`). Mais de um e-mail é convite em massa: só fundador (403).
 * Se a fila falhar no meio, responde 503 dizendo quantos foram: `convidar()` é idempotente, então
 * mandar a mesma lista de novo não reenvia os que já foram.
 */
export async function convidarEmails(
  sessao: SessaoDoPainel,
  emails: string[],
): Promise<ConviteFeito[]> {
  const unicos = [...new Set(emails)]
  if (unicos.length > 1) exigirFundador(sessao)
  const resultados: ConviteFeito[] = []
  for (const email of unicos) {
    try {
      resultados.push({ email, ...(await convidar(email, sessao.ambiente, sessao.usuarioId)) })
    } catch (erro) {
      console.error('convite não saiu', {
        feitos: resultados.length,
        total: unicos.length,
        erro: erro instanceof Error ? erro.message : String(erro),
      })
      throw new ErroDoPainel(
        503,
        `Convidamos ${resultados.length} de ${unicos.length}. Tente de novo em instantes: quem já foi convidado não recebe outro e-mail.`,
      )
    }
  }
  console.info('convites feitos no painel', {
    novos: resultados.filter((r) => !r.jaConvidado).length,
    repetidos: resultados.filter((r) => r.jaConvidado).length,
    por: sessao.usuarioId,
  })
  return resultados
}

// Flags -----------------------------------------------------------------------------------------

/** Liga ou desliga a flag (só fundador; a rota confere) e devolve o estado gravado. */
export async function alterarFlag(
  sessao: SessaoDoPainel,
  chave: ChaveFlag,
  pedido: PedidoDeFlag,
): Promise<EstadoDaFlag> {
  exigirFundador(sessao)
  await gravarFlag(
    sessao.ambiente.DB,
    chave,
    { ligada: pedido.ligada, ...(pedido.escopo !== undefined ? { escopo: pedido.escopo } : {}) },
    sessao.usuarioId,
  )
  console.info('flag alterada no painel', { chave, ligada: pedido.ligada, por: sessao.usuarioId })
  const estado = (await listarFlags(sessao.ambiente.DB)).find((flag) => flag.chave === chave)
  if (!estado) throw new Error(`flag sumiu depois de gravar: ${chave}`)
  return estado
}

// Reprocessar análises --------------------------------------------------------------------------

/**
 * Enfileira `analise` (modo `lote`) de uma página de imóveis (até 100) e devolve o cursor da próxima.
 * Só fundador: custa dinheiro de IA (pedido #82h). Na mesma versão do prompt o consumidor (B) não
 * repete análise concluída.
 */
export async function reprocessarAnalises(
  sessao: SessaoDoPainel,
  pedido: PedidoDeReprocessar,
  opcoes: { depoisDe?: string; agora?: Date } = {},
): Promise<ResultadoDoReprocessar> {
  exigirFundador(sessao)
  const { itens, proximo } = await imoveisParaReprocessar(sessao.ambiente.DB, pedido, {
    versaoAtual: VERSAO_PROMPT,
    depoisDe: opcoes.depoisDe,
    limite: MENSAGENS_POR_LOTE,
    agora: opcoes.agora,
  })
  if (itens.length > 0) {
    try {
      await sessao.ambiente.FILA_ANALISE.sendBatch(
        itens.map(({ imovelId, documentoIds }) => ({
          body: { imovelId, documentoIds, modo: 'lote' as const },
        })),
      )
    } catch (erro) {
      console.error('reprocessamento não entrou na fila', {
        imoveis: itens.length,
        erro: erro instanceof Error ? erro.message : String(erro),
      })
      throw new ErroDoPainel(
        503,
        'A fila de análise não respondeu. Nada foi enfileirado; tente de novo.',
      )
    }
  }
  console.info('reprocessamento pedido no painel', {
    alvo: pedido.alvo,
    enfileirados: itens.length,
    por: sessao.usuarioId,
  })
  return { enfileirados: itens.length, proximo }
}
