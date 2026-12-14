// Job da fila `coleta` (coleta.md; contratos.md §5): roda o coletor da fonte, normaliza, sincroniza o
// catálogo, enfileira `compatibilidade` e cuida dos alertas. Bloqueio (anti-bot ou robots.txt) para
// a fonte e alerta a equipe, sem nova tentativa. Outra falha não muda o catálogo e volta para a fila.
// Depois da sincronização (fatia 2): na Caixa, o indexador de editais SFI (A3) varre, indexa e associa
// os editais; em todas as fontes, os documentos que faltam vão para a fila `documentos` (A2).
import { alertarEquipe } from '../../../shared/alertas-equipe'
import { coletorCaixa, RobotsNaoPermite } from '../../../shared/coleta/caixa'
import {
  enfileirarDocumentosFaltando,
  imoveisComMatricula,
  pedirAnaliseSeCompleta,
} from '../../../shared/coleta/documentos'
import {
  associarEditaisSfi,
  indexarEditaisSfi,
  type ExtrairTexto,
  type ResumoDaAssociacao,
  type ResumoDoIndexador,
} from '../../../shared/coleta/indexador-sfi'
import { hashConteudo, normalizarImovel } from '../../../shared/coleta/normalizacao'
import {
  lerFonte,
  registrarColetaDaFonte,
  sincronizarFonte,
  type ResumoDaSincronizacao,
} from '../../../shared/coleta/persistencia'
import type { ItemColetado } from '../../../shared/coleta/plano'
import { criarFetchDaColeta, type OpcoesDoFetchDaColeta } from '../../../shared/coleta/rede'
import { criarLeitorDeRobots, type LeitorDeRobots } from '../../../shared/coleta/robots'
import { extrairTexto } from '../../../shared/analise/texto'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import type { FonteColetada, TipoDocumento } from '../../../shared/contratos/dominio'
import { DESLOCAMENTO_DE_SAO_PAULO_MS } from '../../../shared/contratos/tempo'
import {
  BloqueioDetectado,
  type Coletor,
  type ContextoColeta,
} from '../../../shared/contratos/portas'
import { flagLigada, gravarFlag } from '../../../shared/flags'

export type AmbienteDaColeta = Pick<
  AmbienteDoMotor,
  | 'DB'
  | 'ARQUIVOS'
  | 'CHAVE_CIFRA_PII'
  | 'FILA_COMPATIBILIDADE'
  | 'FILA_DOCUMENTOS'
  | 'FILA_ANALISE'
  | 'UFS_ATIVAS'
  | 'COLETA_FORA_DA_NUVEM'
  | 'TELEGRAM_BOT_TOKEN'
  | 'TELEGRAM_CHAT_ID'
  | 'TELEGRAM_BASE_URL'
>

/**
 * A fonte é coletada fora da Cloudflare (`COLETA_FORA_DA_NUVEM`)? Aí o motor na nuvem não faz
 * nenhuma requisição a ela; a máquina do fundador roda a coleta sem essa variável.
 */
export function coletaForaDaNuvem(
  ambiente: Pick<AmbienteDoMotor, 'COLETA_FORA_DA_NUVEM'>,
  fonte: string,
): boolean {
  return (ambiente.COLETA_FORA_DA_NUVEM ?? '')
    .split(',')
    .map((nome) => nome.trim())
    .includes(fonte)
}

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
  /** Leitor de robots.txt da execução (o indexador de editais reaproveita a leitura). */
  robots: LeitorDeRobots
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
  /** `extrairTexto` da frente B (os testes passam um falso). */
  extrairTexto?: ExtrairTexto
  /** Editais SFI novos processados nesta execução (padrão: `LIMITE_DE_EDITAIS_POR_EXECUCAO`). */
  limiteDeEditais?: number
}

/** O que a coleta fez com os documentos depois de sincronizar. */
export interface ResumoDosDocumentos {
  editais: ResumoDoIndexador | null
  associacao: ResumoDaAssociacao | null
  /** Mensagens enviadas à fila `documentos`. */
  documentosEnfileirados: number
  /** Análises pedidas porque o edital chegou a um imóvel que já tinha matrícula. */
  analisesPedidas: number
}

export type ResultadoDaColeta =
  | { situacao: 'desligada' | 'sem_coletor' | 'fora_da_nuvem' }
  | { situacao: 'bloqueada'; motivo: string }
  | {
      situacao: 'concluida' | 'queda_de_volume'
      resumo: ResumoDaSincronizacao
      documentos: ResumoDosDocumentos
    }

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

/** `aaaa-mm` em São Paulo. */
function mesEmSaoPaulo(instante: Date): string {
  return new Date(instante.getTime() + DESLOCAMENTO_DE_SAO_PAULO_MS).toISOString().slice(0, 7)
}

/**
 * Para a fonte depois de um bloqueio (anti-bot ou robots.txt): registra, desliga a flag do coletor
 * e alerta a equipe. A fonte PARA (AGENTS.md regra 5): sem a flag, a rotina das 05:00 não bate de
 * novo, todo dia, em quem nos bloqueou. Religar é decisão da equipe, no painel.
 */
async function pararPorBloqueio(
  ambiente: AmbienteDaColeta,
  fonte: FonteColetada,
  erro: BloqueioDetectado | RobotsNaoPermite,
  inicio: Date,
  acao: string,
): Promise<ResultadoDaColeta> {
  const robots = erro instanceof RobotsNaoPermite
  await registrarColetaDaFonte(ambiente.DB, fonte, {
    em: inicio,
    ativa: false,
    ...(robots ? { robotsOk: false } : {}),
    erro: erro.message,
  })
  await gravarFlag(ambiente.DB, `coletor_${fonte}`, { ligada: false }, POR_BLOQUEIO)
  await alertarEquipe(
    'coletor_bloqueado',
    {
      fonte,
      motivo: erro.message,
      acao: `${acao} Flag coletor_${fonte} desligada; religar à mão no painel.`,
    },
    ambiente,
  )
  return { situacao: 'bloqueada', motivo: erro.message }
}

/**
 * Depois de sincronizar: editais SFI (Caixa) e documentos que faltam. Falha do indexador que não é
 * bloqueio não derruba a coleta (o CSV já foi gravado; os editais pendentes ficam para a próxima).
 */
async function cuidarDosDocumentos(
  fonte: FonteColetada,
  dependencias: DependenciasDaColeta,
  contexto: ContextoColeta,
  robots: LeitorDeRobots,
  inicio: Date,
  primeiraDoMes: boolean,
  documentosPorChave: ReadonlyMap<string, readonly { tipo: TipoDocumento; url: string }[]>,
): Promise<ResumoDosDocumentos | { bloqueio: BloqueioDetectado }> {
  const { ambiente } = dependencias
  const log = contexto.log
  const resumo: ResumoDosDocumentos = {
    editais: null,
    associacao: null,
    documentosEnfileirados: 0,
    analisesPedidas: 0,
  }
  if (fonte === 'caixa') {
    try {
      resumo.editais = await indexarEditaisSfi({
        d1: ambiente.DB,
        arquivos: ambiente.ARQUIVOS,
        chaveCifraPii: ambiente.CHAVE_CIFRA_PII,
        buscar: contexto.fetch,
        robots,
        extrairTexto: dependencias.extrairTexto ?? extrairTexto,
        agora: inicio,
        primeiraDoMes,
        limite: dependencias.limiteDeEditais,
        log,
      })
    } catch (erro) {
      if (erro instanceof BloqueioDetectado) return { bloqueio: erro }
      const motivo = erro instanceof Error ? erro.message : String(erro)
      log('indexador_falhou', { fonte, motivo })
      if (erro instanceof RobotsNaoPermite) {
        // O robots.txt passou a proibir os editais: o indexador não roda; o CSV e as matrículas
        // seguem (cada um confere o próprio caminho).
        await alertarEquipe(
          'coletor_bloqueado',
          { fonte, motivo, acao: 'indexador de editais SFI não rodou; CSV e matrículas seguem.' },
          ambiente,
        )
      }
    }
    resumo.associacao = await associarEditaisSfi(ambiente.DB, { agora: inicio, log })
    const alterados = resumo.associacao.alterados
    await enfileirarCompatibilidade(ambiente, alterados)
    for (const imovelId of await imoveisComMatricula(ambiente.DB, alterados)) {
      const pedido = await pedirAnaliseSeCompleta(ambiente.DB, ambiente.FILA_ANALISE, imovelId, {
        agora: inicio,
      })
      if (pedido === 'pedida') resumo.analisesPedidas++
    }
  }
  resumo.documentosEnfileirados = await enfileirarDocumentosFaltando(
    ambiente.DB,
    ambiente.FILA_DOCUMENTOS,
    fonte,
    documentosPorChave,
  )
  log('documentos_enfileirados', { fonte, quantidade: resumo.documentosEnfileirados })
  return resumo
}

/** Coleta completa de uma fonte. Respeita a flag `coletor_{fonte}` (D44). */
export async function executarColeta(
  fonte: FonteColetada,
  dependencias: DependenciasDaColeta,
): Promise<ResultadoDaColeta> {
  const { ambiente } = dependencias
  const agora = dependencias.agora ?? (() => new Date())
  const log = dependencias.log ?? logPadrao

  if (coletaForaDaNuvem(ambiente, fonte)) {
    log('coleta_fora_da_nuvem', { fonte })
    return { situacao: 'fora_da_nuvem' }
  }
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
  const documentosPorChave = new Map<string, { tipo: TipoDocumento; url: string }[]>()
  const robots = criarLeitorDeRobots()
  const extras: ExtrasDoColetor = { aoRejeitar: (chave) => preservar.add(chave), robots }
  try {
    for await (const bruto of criarColetor(ambiente, extras).listar(contexto)) {
      const dados = normalizarImovel(bruto)
      coletados.push({ dados, hash: await hashConteudo(dados) })
      if (bruto.documentos.length > 0) documentosPorChave.set(bruto.chaveFonte, bruto.documentos)
    }
  } catch (erro) {
    const motivo = erro instanceof Error ? erro.message : String(erro)
    if (erro instanceof BloqueioDetectado || erro instanceof RobotsNaoPermite) {
      // Nunca insistir: a fonte para, a equipe decide (coleta.md §1, item 2).
      log('coleta_bloqueada', { fonte, motivo })
      return pararPorBloqueio(
        ambiente,
        fonte,
        erro,
        inicio,
        'coleta parada; nada foi alterado no catálogo.',
      )
    }
    // Falha comum (rede, 5xx, formato): o catálogo fica como está e a fila tenta de novo.
    await registrarColetaDaFonte(ambiente.DB, fonte, { em: inicio, ativa: false, erro: motivo })
    log('coleta_falhou', { fonte, motivo })
    throw erro
  }

  const anterior = await lerFonte(ambiente.DB, fonte)
  const primeiraDoMes =
    !anterior?.ultimaColetaEm ||
    mesEmSaoPaulo(new Date(anterior.ultimaColetaEm)) !== mesEmSaoPaulo(inicio)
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

  const documentos = await cuidarDosDocumentos(
    fonte,
    dependencias,
    contexto,
    robots,
    inicio,
    primeiraDoMes,
    documentosPorChave,
  )
  if ('bloqueio' in documentos) {
    log('coleta_bloqueada', { fonte, motivo: documentos.bloqueio.message, etapa: 'editais' })
    return pararPorBloqueio(
      ambiente,
      fonte,
      documentos.bloqueio,
      inicio,
      'bloqueio no indexador de editais SFI, depois do CSV já gravado; matrículas não enfileiradas.',
    )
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
    return { situacao: 'queda_de_volume', resumo, documentos }
  }

  await registrarColetaDaFonte(ambiente.DB, fonte, {
    em: inicio,
    ativa: true,
    robotsOk: true,
    itens: resumo.coletados - resumo.repetidos,
    erro: null,
  })
  log('coleta_concluida', { fonte, ...semIds })
  return { situacao: 'concluida', resumo, documentos }
}
