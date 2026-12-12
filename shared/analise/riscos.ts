// Riscos e resumo (analise.md §6, B4): Sonnet com Citations sobre os documentos (em cache) e os
// campos já validados. Código fora do catálogo é descartado (e registrado). O resumo passa por um
// filtro de termos proibidos (nada de recomendação de compra): se reprovar, regenera uma vez; se
// reprovar de novo, as frases com o termo saem.
import type Anthropic from '@anthropic-ai/sdk'
import {
  CHAVES_CAMPO,
  CODIGOS_RISCO,
  NIVEIS_RISCO,
  type CamposAnalise,
  type NivelRisco,
  type Risco,
} from '../contratos/analise'
import type { ImovelBruto } from '../contratos/dominio'
import type { CustoDeChamada } from '../db/analises'
import { conferirSemPii, custoDaResposta, MODELOS_DE_IA } from './ia'
import { normalizarEnum } from './normalizacao'
import { linhasComCitacoes, type BlocoDaResposta, type MapaDoPedido } from './parser'
import { montarPedido, type DocumentoDaAnalise, type PedidoMontado } from './pedidos'
import { PROMPT_RISCOS, REFORCO_DO_RESUMO } from './prompts/riscos.v1'

/** Termos proibidos no resumo e no chat (analise.md §6; AGENTS.md regra 6). Qualquer espaço entre as palavras. */
export const TERMOS_PROIBIDOS =
  /\b(recomend\w*|comprem?|bom\s+neg[oó]cio|vale\s+a\s+pena|oportunidade\s+imperd[ií]vel)\b/i

export function temTermoProibido(texto: string): boolean {
  return TERMOS_PROIBIDOS.test(texto)
}

/** Os campos validados, em linhas, para o modelo de riscos (sem citações, só valor e status). */
export function camposEmTexto(campos: CamposAnalise): string {
  return CHAVES_CAMPO.map((chave) => {
    const campo = campos[chave]
    const valor =
      campo.valor === null
        ? 'nao_informado'
        : typeof campo.valor === 'object'
          ? JSON.stringify(campo.valor)
          : String(campo.valor)
    return `${chave}: ${valor} (${campo.status})`
  }).join('\n')
}

export function pedidoDeRiscos(
  documentos: DocumentoDaAnalise[],
  contexto: Partial<ImovelBruto>,
  campos: CamposAnalise,
  extras: string[] = [],
): PedidoMontado {
  const pedido = montarPedido({
    modelo: MODELOS_DE_IA.sonnet,
    sistema: PROMPT_RISCOS,
    documentos,
    contexto,
    instrucoes: [`Campos já extraídos e conferidos:\n${camposEmTexto(campos)}`, ...extras],
    maxTokens: 4_000,
  })
  conferirSemPii(pedido.params)
  return pedido
}

export interface RiscosLidos {
  riscos: Risco[]
  resumo: string
  descartados: string[]
}

/** Lê as linhas `risco: …` e `resumo: …`. */
export function lerRiscos(blocos: BlocoDaResposta[], mapa: MapaDoPedido): RiscosLidos {
  const riscos: Risco[] = []
  const descartados: string[] = []
  const resumo: string[] = []
  for (const linha of linhasComCitacoes(blocos, mapa)) {
    if (linha.chave === 'resumo') {
      resumo.push(linha.valor)
      continue
    }
    if (linha.chave !== 'risco') continue
    const [codigoBruto = '', nivelBruto = '', titulo = '', ...explicacao] = linha.valor
      .split('|')
      .map((parte) => parte.trim())
    const codigo = normalizarEnum(codigoBruto)
    if (!(CODIGOS_RISCO as readonly string[]).includes(codigo)) {
      descartados.push(codigoBruto)
      continue
    }
    if (riscos.some((risco) => risco.codigo === codigo)) continue
    const nivel = normalizarEnum(nivelBruto)
    // Título e explicação também vão para a tela: sem recomendação de compra (AGENTS.md regra 6).
    riscos.push({
      codigo,
      nivel: (NIVEIS_RISCO as readonly string[]).includes(nivel) ? (nivel as NivelRisco) : 'medio',
      titulo: titulo && !temTermoProibido(titulo) ? titulo : codigo,
      explicacao: limparResumo(explicacao.join(' | ')),
      citacoes: linha.citacoes,
    })
  }
  return { riscos, resumo: resumo.join(' ').trim(), descartados }
}

/** Tira as frases com termo proibido (último recurso, depois de regenerar). */
export function limparResumo(resumo: string): string {
  return resumo
    .split(/(?<=[.!?])\s+/)
    .filter((frase) => frase.trim() && !temTermoProibido(frase))
    .join(' ')
    .trim()
}

/** Aviso das páginas que eram imagem e não foram lidas (flag `transcricao_llm` desligada, #52). */
export function avisoDePaginasSemTexto(
  semTexto: { tipo: string; paginas: number[] }[],
): string | null {
  const com = semTexto.filter((doc) => doc.paginas.length > 0)
  if (com.length === 0) return null
  const partes = com.map(
    (doc) =>
      `${doc.paginas.length === 1 ? 'a página' : 'as páginas'} ${doc.paginas.join(', ')} ${doc.tipo === 'matricula' ? 'da matrícula' : doc.tipo === 'edital' ? 'do edital' : 'do documento'}`,
  )
  return `Atenção: ${partes.join(' e ')} ${com.length === 1 && com[0]!.paginas.length === 1 ? 'é imagem e não foi lida' : 'são imagem e não foram lidas'}; confira no PDF original.`
}

export interface ContextoDosRiscos {
  anthropic: Anthropic
  documentos: DocumentoDaAnalise[]
  contexto: Partial<ImovelBruto>
  aoCustar: (custo: CustoDeChamada) => void
  log?: (evento: string, dados?: Record<string, unknown>) => void
}

/**
 * Fecha riscos e resumo a partir da resposta (do lote ou direta): descarta códigos fora do catálogo
 * e garante o resumo sem termo proibido (regenera uma vez com chamada direta).
 */
export async function concluirRiscos(
  blocos: BlocoDaResposta[],
  mapa: MapaDoPedido,
  campos: CamposAnalise,
  ctx: ContextoDosRiscos,
): Promise<{ riscos: Risco[]; resumo: string }> {
  const lidos = lerRiscos(blocos, mapa)
  if (lidos.descartados.length) ctx.log?.('risco_fora_do_catalogo', { codigos: lidos.descartados })
  let resumo = lidos.resumo
  if (!resumo || temTermoProibido(resumo)) {
    ctx.log?.('resumo_regenerado', { motivo: resumo ? 'termo_proibido' : 'vazio' })
    const pedido = pedidoDeRiscos(ctx.documentos, ctx.contexto, campos, [REFORCO_DO_RESUMO])
    const resposta = await ctx.anthropic.messages.create(pedido.params)
    ctx.aoCustar(custoDaResposta(MODELOS_DE_IA.sonnet, resposta.usage, 'riscos'))
    const novo = lerRiscos(resposta.content as BlocoDaResposta[], pedido.mapa).resumo
    if (novo) resumo = novo
  }
  resumo = limparResumo(resumo)
  if (!resumo) {
    resumo =
      lidos.riscos.length > 0
        ? `Os documentos apontam ${lidos.riscos.length} ponto(s) de atenção, listados abaixo com o trecho de onde vieram.`
        : 'Os documentos não apontam pontos de atenção do nosso catálogo; confira a ficha e os documentos originais.'
  }
  return { riscos: lidos.riscos, resumo }
}
