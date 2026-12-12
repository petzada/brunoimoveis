// Execução de um caso do gold set para as suites (analise.md §9). Mesmo caminho do motor no modo lote,
// mas com chamadas diretas: texto do PDF (B1) → máscara → extração pelo Haiku com Citations (B2) →
// conferência + Jev + Sonnet (B3) → riscos e resumo (B4).
//
// - Sem `IA_REAL=1` (CI e máquina sem chaves): a IA é o simulador em memória, roteirizado com a
//   resposta esperada do caso (e os erros que a variação injeta). Mede o encanamento (parser,
//   conversão, conferência, decisão do Jev, filtro do resumo), não o modelo.
// - Com `IA_REAL=1`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY` e `DADOS_LOCAIS`: chama as APIs de
//   verdade e inclui os casos locais anotados. Só na máquina do fundador; nunca no CI.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import {
  blocosDaResposta,
  CHAVE_DO_IMOVEL,
  comLinha,
  EDITAL_SFI,
  EXTRACAO_ESPERADA,
  matriculaSintetica,
  RISCOS_ANOTADOS,
  VALORES_ESPERADOS,
  type LinhaEsperada,
} from '../fixtures/analise/documentos'
import { pdfSintetico } from '../fixtures/analise/pdf-sintetico'
import { MARCAS, roteirosDaAnalise } from '../fixtures/analise/roteiros'
import { simuladorEmMemoria } from '../simulador/src/memoria'
import { verificarCampos, pedidoDeExtracao, candidatosDaResposta } from '../shared/analise/extracao'
import { clientesDaIa, MODELOS_DE_IA, type AmbienteDaIa } from '../shared/analise/ia'
import { VerificadorJev } from '../shared/analise/jev'
import { linhasComCitacoes, type BlocoDaResposta } from '../shared/analise/parser'
import type { DocumentoDaAnalise } from '../shared/analise/pedidos'
import { mascararPII, temCpf } from '../shared/analise/pii'
import { concluirRiscos, pedidoDeRiscos } from '../shared/analise/riscos'
import { extrairTexto } from '../shared/analise/texto'
import type { CamposAnalise, ChaveCampo, Risco } from '../shared/contratos/analise'
import type { VerificadorCategorico } from '../shared/contratos/portas'
import type { PedidoDeRevisao } from '../shared/db/revisoes'
import manifestoBruto from './gold/manifesto.json'

const documentoSchema = z.object({
  tipo: z.enum(['edital', 'matricula', 'regras_modalidade', 'outro']),
  fixture: z.enum(['EDITAL_SFI', 'MATRICULA']).optional(),
  /** Caso local: caminho relativo a `DADOS_LOCAIS/gold/`. */
  arquivo: z.string().optional(),
  paginaEscaneada: z.boolean().optional(),
})

const casoSchema = z.object({
  id: z.string(),
  origem: z.enum(['sintetico', 'local']),
  fonte: z.string(),
  descricao: z.string(),
  anotado: z.boolean(),
  escaneada: z.boolean(),
  documentos: z.array(documentoSchema).min(1),
  variacao: z.object({ erros: z.record(z.string(), z.string()) }).nullable(),
})
export type CasoDoGold = z.infer<typeof casoSchema>

export const manifesto = z
  .object({ versao: z.number(), descricao: z.string(), casos: z.array(casoSchema) })
  .parse(manifestoBruto)

const ambienteReal = (): AmbienteDaIa | null =>
  process.env.IA_REAL === '1' && process.env.ANTHROPIC_API_KEY
    ? {
        AMBIENTE: 'local',
        IA_REAL: '1',
        ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
        OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
      }
    : null

export const usaIaReal = () => ambienteReal() !== null

/** Esperado de um caso local: `DADOS_LOCAIS/gold/<id>/esperado.json` (`valores` e `riscos`). */
const esperadoLocalSchema = z.object({
  valores: z.record(z.string(), z.unknown()),
  riscos: z.array(z.string()),
})

/** Casos que entram na conta agora (sintéticos sempre; locais só com IA real e anotados). */
export function casosDoGold(): CasoDoGold[] {
  const dados = process.env.DADOS_LOCAIS
  return manifesto.casos.filter(
    (caso) =>
      caso.origem === 'sintetico' ||
      (usaIaReal() && caso.anotado && !!dados && existsSync(join(dados, 'gold', caso.id))),
  )
}

export function esperadoDoCaso(caso: CasoDoGold): { valores: Record<string, unknown>; riscos: string[] } {
  if (caso.origem === 'sintetico') return { valores: VALORES_ESPERADOS, riscos: RISCOS_ANOTADOS }
  const arquivo = join(process.env.DADOS_LOCAIS!, 'gold', caso.id, 'esperado.json')
  return esperadoLocalSchema.parse(JSON.parse(readFileSync(arquivo, 'utf8')))
}

async function pdfDoDocumento(caso: CasoDoGold, doc: CasoDoGold['documentos'][number]) {
  if (doc.fixture === 'EDITAL_SFI') return pdfSintetico(EDITAL_SFI)
  if (doc.fixture === 'MATRICULA') {
    return pdfSintetico(doc.paginaEscaneada ? [...matriculaSintetica(), null] : matriculaSintetica())
  }
  return new Uint8Array(readFileSync(join(process.env.DADOS_LOCAIS!, 'gold', caso.id, doc.arquivo!)))
}

/** Linhas da extração simulada com os erros da variação. */
function extracaoDoCaso(caso: CasoDoGold): LinhaEsperada[] {
  let linhas = EXTRACAO_ESPERADA
  for (const [chave, valor] of Object.entries(caso.variacao?.erros ?? {})) {
    linhas = comLinha(linhas, `${chave}:`, { linha: `${chave}: ${valor}` })
  }
  return linhas
}

export interface DecisaoDoJev {
  campo: string
  escolha: string
  probabilidade: number
}

export interface SaidaDoCaso {
  campos: CamposAnalise
  revisoes: PedidoDeRevisao[]
  /** O que a extração (Haiku) disse, antes de conferência e Jev. */
  extraido: Partial<Record<ChaveCampo, unknown>>
  /** Primeira opinião do Jev por campo (a que decide se o Haiku é confirmado). */
  jev: DecisaoDoJev[]
  riscos: Risco[]
  resumo: string
  /** Pedidos à IA com CPF (tem de ser 0). */
  pedidosComCpf: number
  limiarJev: number
}

const cache = new Map<string, Promise<SaidaDoCaso>>()

/** Roda o caso uma vez por processo (as suites dividem o resultado). */
export function rodarCaso(caso: CasoDoGold): Promise<SaidaDoCaso> {
  if (!cache.has(caso.id)) cache.set(caso.id, executar(caso))
  return cache.get(caso.id)!
}

async function executar(caso: CasoDoGold): Promise<SaidaDoCaso> {
  const real = ambienteReal()
  const sim = real
    ? null
    : simuladorEmMemoria({ roteiros: roteirosDaAnalise({ extracao: extracaoDoCaso(caso) }) })
  const ia = clientesDaIa(
    real ?? {
      AMBIENTE: 'local',
      ANTHROPIC_BASE_URL: 'https://simulador.teste/anthropic',
      OPENROUTER_BASE_URL: 'https://simulador.teste/openrouter/api/v1',
      ANTHROPIC_API_KEY: 'simulador',
      OPENROUTER_API_KEY: 'simulador',
    },
    sim?.fetch,
  )

  const documentos: DocumentoDaAnalise[] = []
  for (const [i, doc] of caso.documentos.entries()) {
    const paginas = await extrairTexto(await pdfDoDocumento(caso, doc))
    documentos.push({
      id: `doc_${i}`,
      tipo: doc.tipo,
      paginas: mascararPII(paginas.map((p) => p.texto)).paginas,
    })
  }
  const contexto = { chaveFonte: CHAVE_DO_IMOVEL, cidade: 'SAO PAULO', uf: 'SP' }
  const limiarJev = 0.85

  const extracao = pedidoDeExtracao(documentos, contexto, MODELOS_DE_IA.haiku)
  const resposta = await ia.anthropic.messages.create(extracao.params)
  const linhas = linhasComCitacoes(resposta.content as BlocoDaResposta[], extracao.mapa)
  const extraido = Object.fromEntries(
    [...candidatosDaResposta(linhas, 'haiku')].map(([chave, c]) => [chave, c.campo.valor]),
  )

  const jev: DecisaoDoJev[] = []
  const verificador = new VerificadorJev(ia.openrouter)
  const comRegistro: VerificadorCategorico = {
    async verificar(campo, valor, opcoes, trechos) {
      const decisao = await verificador.verificar(campo, valor, opcoes, trechos)
      if (!jev.some((d) => d.campo === campo)) jev.push({ campo, ...decisao })
      return decisao
    },
  }
  const semCusto = () => {}
  const { campos, revisoes } = await verificarCampos(linhas, {
    anthropic: ia.anthropic,
    jev: comRegistro,
    limiarJev,
    documentos,
    contexto,
    aoCustar: semCusto,
  })

  const pedido = pedidoDeRiscos(documentos, contexto, campos)
  const respostaRiscos = await ia.anthropic.messages.create(pedido.params)
  const { riscos, resumo } = await concluirRiscos(
    respostaRiscos.content as BlocoDaResposta[],
    pedido.mapa,
    campos,
    { anthropic: ia.anthropic, documentos, contexto, aoCustar: semCusto },
  )

  const pedidosComCpf = sim ? sim.pedidos().filter((p) => temCpf(p.corpo)).length : 0
  return { campos, revisoes, extraido, jev, riscos, resumo, pedidosComCpf, limiarJev }
}

/** Marcas e blocos reexportados para as suites montarem variações. */
export { MARCAS, blocosDaResposta }
