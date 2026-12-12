// Fila `enriquecer { imovelId }` e rotina diária de revalidação (frente D, D.3; mercado.md §3).
//
// Fila (a análise concluída enfileira; a rotina também):
// 1. lê a análise vigente do imóvel (`imovel.analise_id`, só do catálogo);
// 2. registra os `processos_citados` dela (`registrarProcessosCitados`, idempotente; texto fora do
//    padrão CNJ fica `numero_invalido`);
// 3. consulta no DataJud os que precisam (pendentes, tribunal fora do ar ou resposta com mais de 7
//    dias) e grava cada resultado. Tribunal fora do ar não lança: fica `tribunal_indisponivel`, com a
//    última resposta boa preservada, e a rotina de amanhã tenta de novo.
//
// Os dados de mercado (preço do m², aluguel) não são gravados por imóvel: `dadosMercado` (shared/
// mercado) lê as tabelas na hora do cálculo.
//
// Rotina (06:30): enfileira `enriquecer` dos imóveis ativos com processo a consultar de novo.
//
// Chave recusada (401/403): o CNJ troca a chave pública de tempos em tempos. Os processos ficam
// `tribunal_indisponivel` (a rotina tenta de novo), o resto da mensagem não é consultado (todos
// falhariam) e a equipe recebe o alerta `datajud_chave` no máximo uma vez a cada 6 h por instância.
import { eq } from 'drizzle-orm'
import { alertarEquipe, type Telegram } from '../../../shared/alertas-equipe'
import { z } from 'zod'
import type { ProcessoCitado } from '../../../shared/contratos/analise'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import type { MensagensDasFilas } from '../../../shared/contratos/filas'
import type { ConsultaDatajud } from '../../../shared/contratos/mercado'
import { analisePorId } from '../../../shared/db/analises'
import { global } from '../../../shared/db/dono'
import {
  gravarConsultaDatajud,
  imoveisComProcessosParaRevalidar,
  processosAConsultar,
  registrarProcessosCitados,
} from '../../../shared/db/processos'
import { numeroCnjValido } from '../../../shared/enriquecimento/cnj'
import { MOTIVO_CHAVE_RECUSADA, consultarDatajud } from '../../../shared/enriquecimento/datajud'
import { imovel, processoCitado } from '../../../shared/db/schema'

export interface DependenciasDoEnriquecimento {
  /** `fetch` do DataJud (o do simulador em memória nos testes). */
  fetchDoDatajud?: typeof fetch
  agora?: () => Date
  log?: (evento: string, dados?: Record<string, unknown>) => void
  /** Canal do alerta da equipe (testes observam; padrão: o Telegram do ambiente). */
  telegram?: Telegram
}

/** Intervalo mínimo entre dois alertas de chave recusada (por instância do motor). */
export const INTERVALO_DO_ALERTA_DE_CHAVE_MS = 6 * 60 * 60 * 1000
let ultimoAlertaDeChave = Number.NEGATIVE_INFINITY

/** Só para testes: esquece o último alerta de chave recusada. */
export function esquecerAlertaDeChave(): void {
  ultimoAlertaDeChave = Number.NEGATIVE_INFINITY
}

export interface ResumoDoEnriquecimento {
  registrados: number
  consultados: number
  porSituacao: Partial<Record<ConsultaDatajud['situacao'], number>>
}

/**
 * Só o campo `processos_citados` da análise, lido à parte: um campo fora do contrato em outro lugar
 * da análise não pode esconder os processos.
 */
const processosCitadosSchema = z.array(
  z.looseObject({ numero: z.string(), descricao: z.string().nullish() }),
)

function processosDaLinha(campos: unknown): ProcessoCitado[] {
  const valor = (campos as { processos_citados?: { valor?: unknown } } | null)?.processos_citados
    ?.valor
  const lidos = processosCitadosSchema.safeParse(valor ?? [])
  if (!lidos.success) return []
  return lidos.data.map((item) => ({ numero: item.numero, descricao: item.descricao ?? '' }))
}

/** Mensagens por `sendBatch` (limite da Cloudflare Queues). */
const MENSAGENS_POR_LOTE = 100

export async function consumirEnriquecer(
  mensagem: MensagensDasFilas['enriquecer'],
  ambiente: AmbienteDoMotor,
  dependencias: DependenciasDoEnriquecimento = {},
): Promise<ResumoDoEnriquecimento> {
  const agora = dependencias.agora ?? (() => new Date())
  const log = dependencias.log ?? ((evento, dados) => console.log(evento, dados ?? {}))
  const resumo: ResumoDoEnriquecimento = { registrados: 0, consultados: 0, porSituacao: {} }

  // A análise vigente do imóvel (só as concluídas do catálogo viram `imovel.analise_id`). Sem ela,
  // nada a fazer: a análise enfileira de novo quando concluir.
  const linhaImovel = await global(ambiente.DB).primeiro(imovel, eq(imovel.id, mensagem.imovelId))
  const vigente = linhaImovel?.analiseId
    ? await analisePorId(ambiente.DB, null, linhaImovel.analiseId)
    : null
  if (!vigente || vigente.usuarioId || vigente.status !== 'concluida') return resumo

  const registrados = await registrarProcessosCitados(
    ambiente.DB,
    vigente.id,
    processosDaLinha(vigente.campos),
  )
  resumo.registrados = registrados.length

  for (const processo of await processosAConsultar(ambiente.DB, vigente.id, agora())) {
    if (!numeroCnjValido(processo.numeroCnj)) {
      // Dígito verificador não confere (erro de digitação no edital?): não consulta (pedido #75; a
      // ficha diz "número inválido", não "não encontrado"). Só chega aqui linha gravada antes da
      // regra de `registrarProcessosCitados`; marcar tira o número da revalidação diária.
      await global(ambiente.DB).atualizar(
        processoCitado,
        { situacao: 'numero_invalido' },
        eq(processoCitado.id, processo.id),
      )
      log('enriquecer.dv_invalido', { processoId: processo.id })
      continue
    }
    const consulta = await consultarDatajud(processo.numeroCnj, {
      ambiente,
      fetch: dependencias.fetchDoDatajud,
    })
    await gravarConsultaDatajud(ambiente.DB, processo.id, consulta, agora())
    resumo.consultados += 1
    resumo.porSituacao[consulta.situacao] = (resumo.porSituacao[consulta.situacao] ?? 0) + 1
    if (consulta.situacao === 'tribunal_indisponivel') {
      log('enriquecer.tribunal_indisponivel', {
        processoId: processo.id,
        tribunal: consulta.tribunal,
        erro: consulta.erro,
      })
      if (consulta.erro.startsWith(MOTIVO_CHAVE_RECUSADA)) {
        const instante = agora().getTime()
        if (instante - ultimoAlertaDeChave >= INTERVALO_DO_ALERTA_DE_CHAVE_MS) {
          ultimoAlertaDeChave = instante
          await alertarEquipe(
            'datajud_chave',
            { tribunal: consulta.tribunal, erro: consulta.erro },
            ambiente,
            dependencias.telegram,
          )
        }
        // Os outros processos da mensagem dariam o mesmo 401/403: ficam para a próxima rodada.
        break
      }
    }
  }
  return resumo
}

/** Rotina das 06:30: enfileira `enriquecer` dos imóveis com processo a consultar de novo. */
export async function rotinaDeRevalidacao(
  ambiente: AmbienteDoMotor,
  agora: Date = new Date(),
): Promise<number> {
  const ids = await imoveisComProcessosParaRevalidar(ambiente.DB, agora)
  for (let i = 0; i < ids.length; i += MENSAGENS_POR_LOTE) {
    await ambiente.FILA_ENRIQUECER.sendBatch(
      ids.slice(i, i + MENSAGENS_POR_LOTE).map((imovelId) => ({ body: { imovelId } })),
    )
  }
  return ids.length
}
