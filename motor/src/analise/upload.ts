// Fila `analise` para o upload F8 (B7): `{ imovelId: null, documentoIds, modo: 'imediato', usuarioId }`.
// A rota `POST /api/uploads` já gravou o PDF, o documento do usuário e a análise `pendente`
// (`registrarUpload`). Aqui, tudo pela camada com dono do `usuarioId` da mensagem:
//   1. acha a(s) análise(s) `pendente` do usuário com esses documentos;
//   2. confere o teto de 300 páginas ANTES de qualquer IA;
//   3. extrai o texto (transcrição só com a flag `transcricao_llm`, desligada por padrão: o PDF do
//      usuário nunca vai ao modelo sem máscara), mascara e guarda;
//   4. analisa no modo imediato (o mesmo núcleo B1–B5) e grava como análise do usuário.
// Falhou: a análise fica `falhou` (motivo em `analise.erro`) e a cota de upload volta se nenhuma IA
// foi gasta (pedido #78 d, `POLITICA_DO_UPLOAD`). Upload não abre revisão no painel nem enfileira
// `enriquecer`/`compatibilidade` (não é imóvel do catálogo).
import { and, eq, isNull } from 'drizzle-orm'
import {
  analisarImediato,
  Custos,
  type ConfiguracaoDaAnalise,
} from '../../../shared/analise/analisar'
import { registrarCustos } from '../../../shared/analise/custos'
import { clientesDaIa } from '../../../shared/analise/ia'
import { contarPaginas } from '../../../shared/analise/texto'
import { lerTextoGuardado } from '../../../shared/analise/texto-guardado'
import { TranscritorClaude } from '../../../shared/analise/transcritor'
import { devolverCotaNaFalha, MOTIVOS_DA_FALHA_DO_UPLOAD } from '../../../shared/analise/upload'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import type { MensagensDasFilas } from '../../../shared/contratos/filas'
import { PAGINAS_MAXIMAS_DO_UPLOAD } from '../../../shared/contratos/upload'
import { devolverCota } from '../../../shared/cotas'
import {
  gravarResultadoDaAnalise,
  marcarAnaliseFalhou,
  type CustoDeChamada,
  type LinhaAnalise,
} from '../../../shared/db/analises'
import { documentosPorIds, type LinhaDocumento } from '../../../shared/db/documentos'
import { doUsuario } from '../../../shared/db/dono'
import { carregarPremissas } from '../../../shared/db/premissas'
import { analise } from '../../../shared/db/schema'
import { flagLigada } from '../../../shared/flags'
import { avisarAnalisePronta } from '../../../shared/notificacoes/analise-pronta'
import { documentosParaAnalise, fallbackDoWorkersAi, transcricaoLigada } from './textos'

export type Log = (evento: string, dados?: Record<string, unknown>) => void

export interface DependenciasDoUpload {
  fetchDaIa?: typeof fetch
  agora?: () => Date
  log?: Log
}

const logPadrao: Log = (evento, dados) =>
  console.log(JSON.stringify({ modulo: 'analise', evento, ...dados }))

const mesmoConjunto = (a: string[], b: string[]) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())

/** Análises `pendente` do usuário (upload: sem imóvel) com exatamente esses documentos, mais velha primeiro. */
async function pendentesDoUpload(
  ambiente: AmbienteDoMotor,
  usuarioId: string,
  documentoIds: string[],
): Promise<LinhaAnalise[]> {
  const linhas = await doUsuario(ambiente.DB, usuarioId)
    .selecionar(analise, and(eq(analise.status, 'pendente'), isNull(analise.imovelId)))
    .orderBy(analise.criadaEm, analise.id)
  return linhas.filter((linha) => mesmoConjunto(linha.documentoIds, documentoIds))
}

/** Páginas de cada documento ainda sem texto (lendo o PDF do R2), para o teto de 300. */
async function paginasDoDocumento(
  ambiente: AmbienteDoMotor,
  documento: LinhaDocumento,
): Promise<number | null> {
  if (documento.paginas !== null && documento.textoStatus !== 'pendente') return documento.paginas
  const guardado = await lerTextoGuardado(ambiente.ARQUIVOS, documento.sha256)
  if (guardado) return guardado.paginas.length
  const objeto = await ambiente.ARQUIVOS.get(documento.r2Key)
  if (!objeto) return null
  return contarPaginas(await objeto.arrayBuffer())
}

class FalhaDoUpload extends Error {
  constructor(motivo: string, detalhe: string) {
    super(`${motivo}: ${detalhe}`)
  }
}

/** A pessoa apagou a análise ("Apagar agora") enquanto ela era lida: não há o que marcar nem devolver. */
class AnaliseApagada extends Error {}

/** A análise do upload ainda existe? Conferido antes de cada etapa que gasta IA. */
async function analiseAindaExiste(
  ambiente: AmbienteDoMotor,
  usuarioId: string,
  analiseId: string,
): Promise<boolean> {
  return (await doUsuario(ambiente.DB, usuarioId).contar(analise, eq(analise.id, analiseId))) > 0
}

/**
 * E-mail `analise_pronta` (pedido #87, cola serial): só quando a análise conclui; falha não manda
 * e-mail (a tela mostra o motivo). Melhor esforço: a fila fora não desfaz a análise já gravada
 * (registra no log; a pessoa vê a ficha pronta em `/analises/[id]`).
 */
async function avisarQueFicouPronta(
  ambiente: AmbienteDoMotor,
  usuarioId: string,
  linha: { id: string; criadaEm: string },
  log: NonNullable<DependenciasDoUpload['log']>,
): Promise<void> {
  try {
    const avisou = await avisarAnalisePronta(ambiente, usuarioId, linha.id, linha.criadaEm)
    log('upload_aviso', { analiseId: linha.id, enfileirado: avisou })
  } catch (erro) {
    log('upload_aviso_falhou', {
      analiseId: linha.id,
      erro: erro instanceof Error ? erro.message.slice(0, 200) : 'erro',
    })
  }
}

export async function consumirUpload(
  mensagem: MensagensDasFilas['analise'],
  ambiente: AmbienteDoMotor,
  dependencias: DependenciasDoUpload = {},
): Promise<string[]> {
  const { usuarioId, documentoIds } = mensagem
  if (!usuarioId) throw new Error('análise de upload sem usuarioId (pedido #58)')
  const log = dependencias.log ?? logPadrao
  const agora = dependencias.agora ?? (() => new Date())

  const pendentes = await pendentesDoUpload(ambiente, usuarioId, documentoIds)
  if (pendentes.length === 0) {
    // Reentrega de uma análise já concluída ou que já falhou: nada a fazer.
    log('upload_sem_pendente', { documentos: documentoIds.length })
    return []
  }

  const ia = clientesDaIa(ambiente, dependencias.fetchDaIa)
  const premissas = await carregarPremissas(ambiente.DB)
  const config: ConfiguracaoDaAnalise = {
    ia,
    jevLigado: await flagLigada(ambiente.DB, 'jev_verificador'),
    limiarJev: premissas.numeros.limiar_jev,
    log,
  }

  const feitas: string[] = []
  for (const linha of pendentes) {
    const custos = new Custos(linha.id, null)
    try {
      const documentos = await documentosPorIds(ambiente.DB, usuarioId, documentoIds)
      if (documentos.length !== documentoIds.length) {
        throw new FalhaDoUpload(
          MOTIVOS_DA_FALHA_DO_UPLOAD.documento_ausente,
          'documento do upload não encontrado',
        )
      }
      for (const documento of documentos) {
        const paginas = await paginasDoDocumento(ambiente, documento)
        if (paginas !== null && paginas > PAGINAS_MAXIMAS_DO_UPLOAD) {
          throw new FalhaDoUpload(
            MOTIVOS_DA_FALHA_DO_UPLOAD.paginas_demais,
            `${paginas} páginas (máximo ${PAGINAS_MAXIMAS_DO_UPLOAD})`,
          )
        }
      }
      if (!(await analiseAindaExiste(ambiente, usuarioId, linha.id))) throw new AnaliseApagada()
      const transcritor = (await transcricaoLigada(ambiente.DB))
        ? new TranscritorClaude(ia.anthropic, (custo: CustoDeChamada) => custos.registrar(custo))
        : undefined
      const comTexto = await documentosParaAnalise(
        ambiente,
        usuarioId,
        documentos,
        { transcritor, fallback: fallbackDoWorkersAi(ambiente) },
        log,
      )
      if (comTexto.length === 0) {
        throw new FalhaDoUpload(MOTIVOS_DA_FALHA_DO_UPLOAD.sem_texto, 'nenhum documento com texto')
      }
      // A leitura do texto pode demorar: confere de novo antes da análise, a etapa que mais gasta IA.
      // Apagada no meio da própria chamada, a gravação abaixo não acha a linha e nada fica salvo.
      if (!(await analiseAindaExiste(ambiente, usuarioId, linha.id))) throw new AnaliseApagada()
      const resultado = await analisarImediato(
        { imovelId: null, documentos: comTexto, contexto: {}, modo: 'imediato' },
        config,
        { id: linha.id, criadaEm: linha.criadaEm, custos },
      )
      if (!(await gravarResultadoDaAnalise(ambiente.DB, usuarioId, resultado.analise, agora()))) {
        throw new FalhaDoUpload(MOTIVOS_DA_FALHA_DO_UPLOAD.analise, 'análise sumiu antes de gravar')
      }
      if (resultado.revisoes.length > 0) {
        // `campo_revisao` é só do catálogo: no upload, o campo fica `nao_verificado` na tela.
        log('upload_revisoes_ignoradas', { analiseId: linha.id, campos: resultado.revisoes.length })
      }
      log('upload_concluido', { analiseId: linha.id, custoUsd: custos.totalUsd })
      feitas.push(linha.id)
      await avisarQueFicouPronta(ambiente, usuarioId, linha, log)
    } catch (erro) {
      if (erro instanceof AnaliseApagada) {
        log('upload_apagado', { analiseId: linha.id })
        await registrarCustos(ambiente, custos.chamadas, agora())
        continue
      }
      const motivo =
        erro instanceof FalhaDoUpload
          ? erro.message
          : `${MOTIVOS_DA_FALHA_DO_UPLOAD.analise}: ${erro instanceof Error ? erro.message : String(erro)}`
      await marcarAnaliseFalhou(ambiente.DB, usuarioId, linha.id, motivo)
      const devolveu = devolverCotaNaFalha(custos.chamadas.length > 0)
      // Devolve no período do aceite (a cota foi gasta quando a análise nasceu), não no de agora.
      if (devolveu) await devolverCota(ambiente.DB, usuarioId, 'upload', new Date(linha.criadaEm))
      log('upload_falhou', {
        analiseId: linha.id,
        motivo: motivo.split(':')[0],
        cotaDevolvida: devolveu,
      })
    }
    await registrarCustos(ambiente, custos.chamadas, agora())
  }
  return feitas
}
