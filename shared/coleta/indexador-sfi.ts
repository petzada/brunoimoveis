// Indexador de editais SFI da Caixa (coleta.md §2.2, D36; spikes S1). Roda dentro da coleta da Caixa,
// depois da sincronização do CSV, com o mesmo `fetch` (User-Agent, 1 req/s, detecção de bloqueio):
//   1. varre `HEAD …/editais/EL{NNNN}{sufixo}CPARE.PDF` a partir do maior número conhecido + 1 até 5
//      erros 404 seguidos, para cada sufixo conhecido (na 1ª coleta do mês, testa também o sufixo do
//      ano seguinte com `EL0001`); cada achado vira uma linha pendente em `edital_caixa`;
//   2. processa os pendentes (mais novos primeiro, até um limite por execução, porque extrair o texto
//      de um edital de ~120 páginas custa segundos de CPU): baixa, grava no R2 e em `documento`, extrai
//      o texto com `extrairTexto` (frente B) e lê o resumo e os IDs. Falhou: fica pendente para a
//      próxima coleta;
//   3. associa: cada imóvel `leilao_sfi` da Caixa recebe o edital de 1º leilão mais recente que o lista
//      (`edital_id`, datas, leiloeiro, `imovel_documento` com papel `edital`). Quem deixou de ser SFI
//      perde a associação (o PDF não é o edital vigente dele; spikes S1).
import type { D1Database, R2Bucket } from '@cloudflare/workers-types'
import { and, eq, isNotNull, isNull, ne } from 'drizzle-orm'
import type { Transcritor } from '../contratos/portas'
import { BloqueioDetectado } from '../contratos/portas'
import { novoId } from '../contratos/ids'
import { caracteresUteis, MINIMO_DE_CARACTERES } from '../analise/texto'
import {
  guardarTexto,
  lerTextoGuardado,
  paginasSemTextoDoGuardado,
} from '../analise/texto-guardado'
import { chaveDoTexto, type TextoDoDocumento } from '../contratos/arquivos'
import { gravarDocumento, gravarTextoDoDocumento } from '../db/documentos'
import { global } from '../db/dono'
import { editalCaixa, imovel, imovelDocumento, imovelEvento } from '../db/schema'
import { BASE_CAIXA, RobotsNaoPermite } from './caixa'
import { baixarPdf, guardarPdf } from './documentos'
import {
  editalDeCadaImovel,
  LIMITE_DE_404_SEGUIDOS,
  lerEditalSfi,
  numeroDoEdital,
  ordemDoNumero,
  partesDoNumero,
  SUFIXO_INICIAL,
  sufixosDaViradaDeAno,
  urlDoEditalSfi,
} from './editais-sfi'
import { permitidoPeloRobots, type LeitorDeRobots } from './robots'

/** Editais novos processados por execução (CPU: ~6 s por edital de ~120 páginas no unpdf). */
export const LIMITE_DE_EDITAIS_POR_EXECUCAO = 20

/** Maior sequência testada por sufixo (o número tem 4 dígitos). */
const MAIOR_SEQUENCIA = 9999

/** Assinatura de `extrairTexto` (`shared/analise/texto.ts`, frente B; contratos.md §3). */
export type ExtrairTexto = (
  pdf: Uint8Array,
  opcoes?: { transcritor?: Transcritor },
) => Promise<{ numero: number; texto: string; escaneada?: boolean }[]>

export interface DependenciasDoIndexador {
  d1: D1Database
  arquivos: Pick<R2Bucket, 'head' | 'put' | 'get'>
  /**
   * `CHAVE_CIFRA_PII`: o indexador guarda o texto já mascarado em `textos/{sha256}.json` para a fila
   * `analise` não extrair o mesmo edital de novo (pedido #64). Sem ela, o edital com CPF não é
   * guardado (a fila `analise` extrai depois).
   */
  chaveCifraPii?: string
  /** `fetch` da coleta (`criarFetchDaColeta`). */
  buscar: (url: string, init?: RequestInit) => Promise<Response>
  robots: LeitorDeRobots
  extrairTexto: ExtrairTexto
  agora: Date
  /** Primeira coleta do mês (em São Paulo): testa o sufixo do ano seguinte. */
  primeiraDoMes: boolean
  limite?: number
  log: (evento: string, dados?: Record<string, unknown>) => void
}

export interface ResumoDoIndexador {
  sufixos: string[]
  /** Editais que a varredura achou nesta execução. */
  encontrados: string[]
  /** Editais processados agora (texto lido e gravado). */
  indexados: string[]
  falharam: { numero: string; motivo: string }[]
  /** Ainda pendentes depois desta execução. */
  pendentes: number
}

/** Varre um sufixo a partir de `inicio` até 5 erros 404 seguidos. Devolve os números achados. */
async function varrer(
  dependencias: DependenciasDoIndexador,
  sufixo: string,
  inicio: number,
): Promise<string[]> {
  const achados: string[] = []
  let seguidos = 0
  for (let sequencia = inicio; sequencia <= MAIOR_SEQUENCIA; sequencia++) {
    if (seguidos >= LIMITE_DE_404_SEGUIDOS) break
    const numero = numeroDoEdital(sequencia, sufixo)
    const resposta = await dependencias.buscar(urlDoEditalSfi(numero), { method: 'HEAD' })
    if (resposta.status === 404) {
      seguidos++
      continue
    }
    if (!resposta.ok) {
      // 5xx ou outro estado: a varredura deste sufixo para aqui e continua na próxima coleta, do
      // mesmo ponto (nada foi marcado).
      dependencias.log('indexador_varredura_interrompida', { numero, status: resposta.status })
      break
    }
    seguidos = 0
    achados.push(numero)
  }
  return achados
}

async function registrarAchados(d1: D1Database, numeros: string[]): Promise<void> {
  for (const numero of numeros) {
    await global(d1)
      .inserir(editalCaixa, { numero, url: urlDoEditalSfi(numero), idsImoveis: [] })
      .onConflictDoNothing()
  }
}

/**
 * Baixa, guarda e lê um edital pendente. Lança em falha (o chamador registra e segue). O texto é
 * extraído uma vez só: se `textos/{sha256}.json` já existe, lê de lá (texto mascarado: os IDs e
 * valores ficam); senão extrai e guarda mascarado para a fila `analise` (pedido #64).
 */
async function processar(dependencias: DependenciasDoIndexador, numero: string, url: string) {
  const baixado = await baixarPdf(dependencias.buscar, url)
  if (baixado.situacao === 'indisponivel') throw new Error(`edital indisponível: ${baixado.motivo}`)
  const guardado = await lerTextoGuardado(dependencias.arquivos, baixado.sha256)
  const extraidas = guardado ? null : await dependencias.extrairTexto(baixado.bytes, {})
  const textos = guardado ? guardado.paginas : extraidas!.map((pagina) => pagina.texto)
  const lido = lerEditalSfi(textos)
  if (lido.numero && lido.numero !== numero) {
    dependencias.log('indexador_numero_divergente', { numero, noTexto: lido.numero })
  }
  if (lido.idsImoveis.length === 0) dependencias.log('indexador_edital_sem_ids', { numero })
  await guardarPdf(dependencias.arquivos, baixado.sha256, baixado.bytes)
  const { documento } = await gravarDocumento(dependencias.d1, null, {
    tipo: 'edital',
    origem: 'coleta',
    urlOrigem: url,
    sha256: baixado.sha256,
    paginas: textos.length,
  })
  if (documento.textoStatus !== 'pronto') {
    await guardarTextoDoEdital(dependencias, documento.id, baixado.sha256, guardado, extraidas)
  }
  await global(dependencias.d1).atualizar(
    editalCaixa,
    {
      documentoId: documento.id,
      leiloeiro: lido.leiloeiro,
      siteLeiloeiro: lido.siteLeiloeiro,
      dataLeilao1: lido.dataLeilao1,
      dataLeilao2: lido.dataLeilao2,
      idsImoveis: lido.idsImoveis,
      indexadoEm: dependencias.agora.toISOString(),
    },
    eq(editalCaixa.numero, numero),
  )
}

/**
 * Deixa o documento do edital com o texto pronto (`textos/{sha256}.json` mascarado). Falhou (sem
 * `CHAVE_CIFRA_PII` e o edital tem CPF, por exemplo): só registra; a fila `analise` extrai depois.
 */
async function guardarTextoDoEdital(
  dependencias: DependenciasDoIndexador,
  documentoId: string,
  sha256: string,
  guardado: TextoDoDocumento | null,
  extraidas: Awaited<ReturnType<ExtrairTexto>> | null,
) {
  try {
    const pronto = guardado
      ? {
          chave: chaveDoTexto(sha256),
          paginas: guardado.paginas.length,
          paginasEscaneadas:
            paginasSemTextoDoGuardado(guardado).length + guardado.escaneadas.length,
        }
      : await guardarTexto(
          dependencias.arquivos,
          dependencias.chaveCifraPii,
          sha256,
          extraidas!.map((pagina) => ({
            numero: pagina.numero,
            texto: pagina.texto,
            transcrita: false,
            escaneada: pagina.escaneada ?? caracteresUteis(pagina.texto) < MINIMO_DE_CARACTERES,
          })),
        )
    await gravarTextoDoDocumento(dependencias.d1, null, documentoId, {
      paginas: pronto.paginas,
      paginasEscaneadas: pronto.paginasEscaneadas,
      textoR2Key: pronto.chave,
      textoStatus: 'pronto',
    })
  } catch (erro) {
    dependencias.log('indexador_texto_nao_guardado', {
      documentoId,
      motivo: (erro instanceof Error ? erro.message : String(erro)).slice(0, 200),
    })
  }
}

/**
 * Varre e indexa os editais SFI. Respeita o robots.txt (`/editais/`); `BloqueioDetectado` sobe para a
 * coleta parar a fonte e alertar. Não associa: chame `associarEditaisSfi` depois.
 */
export async function indexarEditaisSfi(
  dependencias: DependenciasDoIndexador,
): Promise<ResumoDoIndexador> {
  const { d1, log } = dependencias
  const regras = await dependencias.robots(dependencias.buscar, BASE_CAIXA)
  const caminho = new URL(urlDoEditalSfi(numeroDoEdital(1, SUFIXO_INICIAL))).pathname
  if (!permitidoPeloRobots(regras, caminho)) throw new RobotsNaoPermite(caminho)

  const conhecidos = await global(d1).selecionarCampos({ numero: editalCaixa.numero }, editalCaixa)
  const maiorPorSufixo = new Map<string, number>([[SUFIXO_INICIAL, 0]])
  for (const { numero } of conhecidos) {
    const { sequencia, sufixo } = partesDoNumero(numero)
    maiorPorSufixo.set(sufixo, Math.max(maiorPorSufixo.get(sufixo) ?? 0, sequencia))
  }

  const encontrados: string[] = []
  if (dependencias.primeiraDoMes) {
    for (const sufixo of sufixosDaViradaDeAno([...maiorPorSufixo.keys()])) {
      const numero = numeroDoEdital(1, sufixo)
      const resposta = await dependencias.buscar(urlDoEditalSfi(numero), { method: 'HEAD' })
      log('indexador_virada_de_ano', { sufixo, status: resposta.status })
      if (resposta.ok) {
        maiorPorSufixo.set(sufixo, 1)
        encontrados.push(numero)
        await registrarAchados(d1, [numero])
      }
    }
  }
  for (const [sufixo, maior] of maiorPorSufixo) {
    const achados = await varrer(dependencias, sufixo, maior + 1)
    await registrarAchados(d1, achados)
    encontrados.push(...achados)
  }

  const pendentes = (
    await global(d1).selecionarCampos(
      { numero: editalCaixa.numero, url: editalCaixa.url },
      editalCaixa,
      isNull(editalCaixa.indexadoEm),
    )
  ).sort((a, b) => ordemDoNumero(b.numero) - ordemDoNumero(a.numero))
  const limite = dependencias.limite ?? LIMITE_DE_EDITAIS_POR_EXECUCAO
  const indexados: string[] = []
  const falharam: ResumoDoIndexador['falharam'] = []
  for (const { numero, url } of pendentes.slice(0, limite)) {
    try {
      await processar(dependencias, numero, url)
      indexados.push(numero)
    } catch (erro) {
      if (erro instanceof BloqueioDetectado) throw erro
      const motivo = (erro instanceof Error ? erro.message : String(erro)).slice(0, 200)
      falharam.push({ numero, motivo })
      log('indexador_edital_falhou', { numero, motivo })
    }
  }
  const resumo: ResumoDoIndexador = {
    sufixos: [...maiorPorSufixo.keys()],
    encontrados,
    indexados,
    falharam,
    pendentes: pendentes.length - indexados.length,
  }
  log('indexador_concluido', {
    ...resumo,
    encontrados: encontrados.length,
    indexados: indexados.length,
    falharam: falharam.length,
  })
  return resumo
}

/** Instruções por lote do D1. */
const POR_LOTE = 50

export interface ResumoDaAssociacao {
  /** Imóveis cujo edital (ou datas, ou leiloeiro) mudou: vão para `compatibilidade` e `analise`. */
  alterados: string[]
  /** SFI da Caixa sem edital nenhum entre os indexados. */
  sfiSemEdital: number
  sfi: number
}

/**
 * Associa os editais indexados aos imóveis `leilao_sfi` da Caixa (coleta.md §2.2). Idempotente: só
 * escreve o que mudou. Grava `imovel_evento` (`documento`) quando o edital do imóvel muda.
 */
export async function associarEditaisSfi(
  d1: D1Database,
  opcoes: { agora: Date; log?: DependenciasDoIndexador['log'] },
): Promise<ResumoDaAssociacao> {
  const banco = global(d1)
  const em = opcoes.agora.toISOString()
  const editais = await banco.selecionarCampos(
    {
      numero: editalCaixa.numero,
      documentoId: editalCaixa.documentoId,
      leiloeiro: editalCaixa.leiloeiro,
      dataLeilao1: editalCaixa.dataLeilao1,
      dataLeilao2: editalCaixa.dataLeilao2,
      idsImoveis: editalCaixa.idsImoveis,
    },
    editalCaixa,
    and(isNotNull(editalCaixa.indexadoEm), isNotNull(editalCaixa.documentoId)),
  )
  const porNumero = new Map(editais.map((edital) => [edital.numero, edital]))
  const escolha = editalDeCadaImovel(editais)

  const imoveis = await banco.selecionarCampos(
    {
      id: imovel.id,
      chaveFonte: imovel.chaveFonte,
      modalidade: imovel.modalidade,
      editalId: imovel.editalId,
      dataLeilao1: imovel.dataLeilao1,
      dataLeilao2: imovel.dataLeilao2,
      leiloeiro: imovel.leiloeiro,
    },
    imovel,
    and(eq(imovel.fonteId, 'caixa'), ne(imovel.status, 'encerrado')),
  )
  // Ligações de edital existentes (todas as do catálogo: poucas mil linhas).
  const ligacoes = new Map<string, string[]>()
  for (const { imovelId, documentoId } of await banco.selecionarCampos(
    { imovelId: imovelDocumento.imovelId, documentoId: imovelDocumento.documentoId },
    imovelDocumento,
    eq(imovelDocumento.papel, 'edital'),
  )) {
    ligacoes.set(imovelId, [...(ligacoes.get(imovelId) ?? []), documentoId])
  }

  type Instrucao = Parameters<typeof banco.lote>[0][number]
  const grupos: Instrucao[][] = []
  const alterados: string[] = []
  let sfi = 0
  let sfiSemEdital = 0

  for (const atual of imoveis) {
    const ligados = ligacoes.get(atual.id) ?? []
    const instrucoes: Instrucao[] = []
    const desligar = (documentoIds: string[]) => {
      for (const documentoId of documentoIds) {
        instrucoes.push(
          banco.apagar(
            imovelDocumento,
            and(
              eq(imovelDocumento.imovelId, atual.id),
              eq(imovelDocumento.documentoId, documentoId),
            )!,
          ),
        )
      }
    }

    if (atual.modalidade !== 'leilao_sfi') {
      if (atual.editalId === null && ligados.length === 0) continue
      // Deixou de ser SFI: o edital não vale mais para ele.
      instrucoes.push(banco.atualizar(imovel, { editalId: null }, eq(imovel.id, atual.id)))
      desligar(ligados)
      instrucoes.push(
        banco.inserir(imovelEvento, {
          id: novoId('evt'),
          imovelId: atual.id,
          tipo: 'documento',
          antes: { editalId: atual.editalId },
          depois: { editalId: null, motivo: `modalidade ${atual.modalidade}` },
          em,
        }),
      )
      grupos.push(instrucoes)
      alterados.push(atual.id)
      continue
    }

    sfi++
    const numero = escolha.get(atual.chaveFonte)
    const edital = numero ? porNumero.get(numero) : undefined
    if (!edital || !edital.documentoId) {
      sfiSemEdital++
      continue
    }
    const novasColunas = {
      editalId: edital.numero,
      ...(edital.dataLeilao1 ? { dataLeilao1: edital.dataLeilao1 } : {}),
      ...(edital.dataLeilao2 ? { dataLeilao2: edital.dataLeilao2 } : {}),
      ...(edital.leiloeiro ? { leiloeiro: edital.leiloeiro } : {}),
    }
    const mudouColuna = (Object.keys(novasColunas) as (keyof typeof novasColunas)[]).some(
      (chave) => novasColunas[chave] !== atual[chave],
    )
    const outros = ligados.filter((documentoId) => documentoId !== edital.documentoId)
    const faltaLigar = !ligados.includes(edital.documentoId)
    if (!mudouColuna && outros.length === 0 && !faltaLigar) continue

    instrucoes.push(banco.atualizar(imovel, novasColunas, eq(imovel.id, atual.id)))
    if (faltaLigar) {
      instrucoes.push(
        banco
          .inserir(imovelDocumento, {
            imovelId: atual.id,
            documentoId: edital.documentoId,
            papel: 'edital',
          })
          .onConflictDoUpdate({
            target: [imovelDocumento.imovelId, imovelDocumento.documentoId],
            set: { papel: 'edital' },
          }),
      )
    }
    desligar(outros)
    if (atual.editalId !== edital.numero) {
      instrucoes.push(
        banco.inserir(imovelEvento, {
          id: novoId('evt'),
          imovelId: atual.id,
          tipo: 'documento',
          antes: { editalId: atual.editalId },
          depois: {
            editalId: edital.numero,
            dataLeilao1: edital.dataLeilao1,
            dataLeilao2: edital.dataLeilao2,
          },
          em,
        }),
      )
    }
    grupos.push(instrucoes)
    alterados.push(atual.id)
  }

  let lote: Instrucao[] = []
  for (const grupo of grupos) {
    if (lote.length > 0 && lote.length + grupo.length > POR_LOTE) {
      await banco.lote(lote as Parameters<typeof banco.lote>[0])
      lote = []
    }
    lote.push(...grupo)
  }
  if (lote.length > 0) await banco.lote(lote as Parameters<typeof banco.lote>[0])

  const resumo = { alterados, sfi, sfiSemEdital }
  opcoes.log?.('associacao_editais', { alterados: alterados.length, sfi, sfiSemEdital })
  return resumo
}
