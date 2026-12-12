// Job da fila `coleta` (coleta.md; contratos.md §5): roda o coletor da fonte, normaliza, sincroniza o
// catálogo, enfileira `compatibilidade` e cuida dos alertas. Bloqueio (anti-bot ou robots.txt) para
// a fonte e alerta a equipe, sem nova tentativa. Outra falha não muda o catálogo e volta para a fila.
import { alertarEquipe } from '../../../shared/alertas-equipe'
import { coletorCaixa, RobotsNaoPermite } from '../../../shared/coleta/caixa'
import { hashConteudo, normalizarImovel } from '../../../shared/coleta/normalizacao'
import {
  lerFonte,
  registrarColetaDaFonte,
  sincronizarFonte,
  type ResumoDaSincronizacao,
} from '../../../shared/coleta/persistencia'
import type { ItemColetado } from '../../../shared/coleta/plano'
import { criarFetchDaColeta, type OpcoesDoFetchDaColeta } from '../../../shared/coleta/rede'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import type { FonteColetada } from '../../../shared/contratos/dominio'
import {
  BloqueioDetectado,
  type Coletor,
  type ContextoColeta,
} from '../../../shared/contratos/portas'
import { flagLigada, gravarFlag } from '../../../shared/flags'

export type AmbienteDaColeta = Pick<
  AmbienteDoMotor,
  | 'DB'
  | 'FILA_COMPATIBILIDADE'
  | 'UFS_ATIVAS'
  | 'TELEGRAM_BOT_TOKEN'
  | 'TELEGRAM_CHAT_ID'
  | 'TELEGRAM_BASE_URL'
>

/** UFs de `UFS_ATIVAS` (`"SP"`, `"SP,RJ"`). */
export function ufsAtivas(texto: string | undefined): string[] {
  return (texto ?? '')
    .split(',')
    .map((uf) => uf.trim().toUpperCase())
    .filter((uf) => /^[A-Z]{2}$/.test(uf))
}

/** Extras que a coleta passa ao coletor. */
export interface ExtrasDoColetor {
  /** Chave vista na fonte que não normalizou (o imóvel não é encerrado). */
  aoRejeitar: (chaveFonte: string) => void
}

/** Coletores implementados. Mega e Frazão chegam no M1 (coleta.md §3–4). */
export const COLETORES: Partial<
  Record<FonteColetada, (ambiente: AmbienteDaColeta, extras: ExtrasDoColetor) => Coletor>
> = {
  caixa: (ambiente, extras) => coletorCaixa(ufsAtivas(ambiente.UFS_ATIVAS), extras),
}

/** Quem desliga a flag do coletor ao detectar bloqueio (`flag.atualizado_por`). */
export const POR_BLOQUEIO = 'motor:coleta (bloqueio detectado)'

export interface DependenciasDaColeta {
  ambiente: AmbienteDaColeta
  agora?: () => Date
  /** `fetch` cru e espera do limite de taxa (testes trocam pelos simulados). */
  rede?: Pick<OpcoesDoFetchDaColeta, 'fetch' | 'esperar' | 'agora'>
  log?: ContextoColeta['log']
}

export type ResultadoDaColeta =
  | { situacao: 'desligada' | 'sem_coletor' }
  | { situacao: 'bloqueada'; motivo: string }
  | { situacao: 'concluida' | 'queda_de_volume'; resumo: ResumoDaSincronizacao }

/** Mensagens por `sendBatch` (limite das Queues). */
const MENSAGENS_POR_ENVIO = 100

const logPadrao: ContextoColeta['log'] = (evento, dados) =>
  console.log(JSON.stringify({ modulo: 'coleta', evento, ...dados }))

async function enfileirarCompatibilidade(ambiente: AmbienteDaColeta, ids: string[]) {
  for (let i = 0; i < ids.length; i += MENSAGENS_POR_ENVIO) {
    await ambiente.FILA_COMPATIBILIDADE.sendBatch(
      ids.slice(i, i + MENSAGENS_POR_ENVIO).map((imovelId) => ({ body: { imovelId } })),
    )
  }
}

/** Coleta completa de uma fonte. Respeita a flag `coletor_{fonte}` (D44). */
export async function executarColeta(
  fonte: FonteColetada,
  dependencias: DependenciasDaColeta,
): Promise<ResultadoDaColeta> {
  const { ambiente } = dependencias
  const agora = dependencias.agora ?? (() => new Date())
  const log = dependencias.log ?? logPadrao

  if (!(await flagLigada(ambiente.DB, `coletor_${fonte}`))) {
    log('coletor_desligado', { fonte })
    return { situacao: 'desligada' }
  }
  const criarColetor = COLETORES[fonte]
  if (!criarColetor) {
    log('coletor_inexistente', { fonte })
    return { situacao: 'sem_coletor' }
  }

  const inicio = agora()
  const contexto: ContextoColeta = {
    fetch: criarFetchDaColeta(dependencias.rede),
    agora,
    log,
  }

  const coletados: ItemColetado[] = []
  const preservar = new Set<string>()
  const extras: ExtrasDoColetor = { aoRejeitar: (chave) => preservar.add(chave) }
  try {
    for await (const bruto of criarColetor(ambiente, extras).listar(contexto)) {
      const dados = normalizarImovel(bruto)
      coletados.push({ dados, hash: await hashConteudo(dados) })
    }
  } catch (erro) {
    const motivo = erro instanceof Error ? erro.message : String(erro)
    if (erro instanceof BloqueioDetectado || erro instanceof RobotsNaoPermite) {
      // Nunca insistir: a fonte para, a equipe decide (coleta.md §1, item 2).
      const robots = erro instanceof RobotsNaoPermite
      await registrarColetaDaFonte(ambiente.DB, fonte, {
        em: inicio,
        ativa: false,
        ...(robots ? { robotsOk: false } : {}),
        erro: motivo,
      })
      // A fonte PARA (AGENTS.md regra 5): desliga a flag do coletor, senão a rotina das 05:00 bateria
      // de novo, todo dia, em quem nos bloqueou. Religar é decisão da equipe, no painel.
      await gravarFlag(ambiente.DB, `coletor_${fonte}`, { ligada: false }, POR_BLOQUEIO)
      await alertarEquipe(
        'coletor_bloqueado',
        {
          fonte,
          motivo,
          acao: `coleta parada e flag coletor_${fonte} desligada; nada foi alterado no catálogo. Religar à mão no painel.`,
        },
        ambiente,
      )
      log('coleta_bloqueada', { fonte, motivo })
      return { situacao: 'bloqueada', motivo }
    }
    // Falha comum (rede, 5xx, formato): o catálogo fica como está e a fila tenta de novo.
    await registrarColetaDaFonte(ambiente.DB, fonte, { em: inicio, ativa: false, erro: motivo })
    log('coleta_falhou', { fonte, motivo })
    throw erro
  }

  const anterior = await lerFonte(ambiente.DB, fonte)
  let resumo: ResumoDaSincronizacao
  try {
    resumo = await sincronizarFonte(ambiente.DB, fonte, coletados, {
      agora: inicio,
      volumeAnterior: anterior?.ultimaColetaItens ?? null,
      log,
      preservar,
      // Enfileira a cada lote confirmado: uma falha no meio não perde a compatibilidade do que já
      // foi gravado (na nova tentativa esses imóveis aparecem como inalterados).
      aoGravar: (ids) => enfileirarCompatibilidade(ambiente, ids),
    })
  } catch (erro) {
    const motivo = erro instanceof Error ? erro.message : String(erro)
    await registrarColetaDaFonte(ambiente.DB, fonte, {
      em: inicio,
      ativa: false,
      erro: `sincronização: ${motivo}`,
    })
    log('coleta_falhou', { fonte, motivo, etapa: 'sincronizacao' })
    throw erro
  }

  const { idsParaCompatibilidade: _ids, ...semIds } = resumo
  if (resumo.quedaDeVolume) {
    const { anterior: antes, atual } = resumo.quedaDeVolume
    // Mantém o volume de referência: a próxima coleta ainda compara com o número normal.
    await registrarColetaDaFonte(ambiente.DB, fonte, {
      em: inicio,
      ativa: true,
      robotsOk: true,
      erro: `queda de volume: ${atual} itens contra ${antes}; nada foi encerrado`,
    })
    await alertarEquipe(
      'queda_volume',
      { fonte, anterior: antes, atual, acao: 'nenhum imóvel foi encerrado' },
      ambiente,
    )
    log('coleta_queda_de_volume', { fonte, ...semIds })
    return { situacao: 'queda_de_volume', resumo }
  }

  await registrarColetaDaFonte(ambiente.DB, fonte, {
    em: inicio,
    ativa: true,
    robotsOk: true,
    itens: resumo.coletados - resumo.repetidos,
    erro: null,
  })
  log('coleta_concluida', { fonte, ...semIds })
  return { situacao: 'concluida', resumo }
}
