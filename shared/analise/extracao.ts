// Extração dos campos (analise.md §3–§5, B2 e B3): monta o pedido, converte as linhas `chave: valor`
// em `CampoExtraido`, confere em código (citação, enum, valor no trecho), passa os categóricos pelo
// Jev e reextrai com o Sonnet o que não passou. O que ainda diverge fica `nao_verificado` e vira
// pedido de revisão (fila do especialista).
import type Anthropic from '@anthropic-ai/sdk'
import {
  camposAnaliseSchema,
  camposVazios,
  CHAVES_CAMPO,
  TIPOS_ONUS,
  VALORES_ANALISE_SCHEMA,
  type CamposAnalise,
  type ChaveCampo,
  type MotivoRevisao,
  type OnusMatricula,
  type ProcessoCitado,
} from '../contratos/analise'
import type { CampoExtraido, Citacao, ImovelBruto } from '../contratos/dominio'
import type { VerificadorCategorico } from '../contratos/portas'
import type { CustoDeChamada } from '../db/analises'
import type { PedidoDeRevisao } from '../db/revisoes'
import { CAMPOS, ehCategorico, opcoesDoCampo, tipoConferido } from './campos'
import { valorNoTrecho } from './conferencia'
import { conferirSemPii, custoDaResposta, MODELOS_DE_IA } from './ia'
import {
  area,
  booleano,
  centavos,
  dataIso,
  ehNaoInformado,
  fracao,
  normalizarEnum,
  semAcento,
} from './normalizacao'
import { linhasComCitacoes, type BlocoDaResposta, type LinhaCitada } from './parser'
import { montarPedido, type DocumentoDaAnalise, type PedidoMontado } from './pedidos'
import { PROMPT_EXTRACAO, promptDeReextracao } from './prompts/extracao.v1'

type Origem = CampoExtraido<unknown>['origem']
type Campo = CampoExtraido<unknown>

/** Resultado da conversão de uma chave, antes do Jev. */
export interface Candidato {
  campo: Campo
  /** Por que não verificou (se `nao_verificado`). */
  motivo?: MotivoRevisao
  /** Texto como o modelo escreveu (para a revisão). */
  bruto?: string
}

// Pedido -------------------------------------------------------------------------------------------

export function pedidoDeExtracao(
  documentos: DocumentoDaAnalise[],
  contexto: Partial<ImovelBruto>,
  modelo: string = MODELOS_DE_IA.haiku,
): PedidoMontado {
  const pedido = montarPedido({
    modelo,
    sistema: PROMPT_EXTRACAO,
    documentos,
    contexto,
    instrucoes: ['Extraia as chaves, uma linha por chave, na ordem pedida.'],
    maxTokens: 8_000,
  })
  conferirSemPii(pedido.params)
  return pedido
}

// Conversão ----------------------------------------------------------------------------------------

/** Valor nulo para "não informado": enums que têm a opção `nao_informado` guardam a opção. */
function valorNaoInformado(chave: ChaveCampo): unknown {
  return opcoesDoCampo(chave).includes('nao_informado') ? 'nao_informado' : null
}

function naoInformado(chave: ChaveCampo, origem: Origem): Candidato {
  return {
    campo: { valor: valorNaoInformado(chave), status: 'nao_informado', citacoes: [], origem },
  }
}

function naoVerificado(
  valor: unknown,
  citacoes: Citacao[],
  origem: Origem,
  motivo: MotivoRevisao,
  bruto?: string,
): Candidato {
  return { campo: { valor, status: 'nao_verificado', citacoes, origem }, motivo, bruto }
}

function converterSimples(chave: ChaveCampo, bruto: string): unknown | undefined {
  const conversao = CAMPOS[chave].conversao
  switch (conversao.tipo) {
    case 'texto':
      return bruto.replace(/^["']|["']$/g, '').trim() || undefined
    case 'enum': {
      const valor = normalizarEnum(bruto)
      return conversao.opcoes.includes(valor) ? valor : undefined
    }
    case 'booleano':
      return booleano(bruto) ?? undefined
    case 'dinheiro':
      return centavos(bruto) ?? undefined
    case 'data':
      return dataIso(bruto) ?? undefined
    case 'fracao':
      return fracao(bruto) ?? undefined
    case 'area':
      return area(bruto) ?? undefined
    default:
      return undefined
  }
}

function itemDaLista(chave: ChaveCampo, bruto: string): unknown | undefined {
  const partes = bruto.split('|').map((parte) => parte.trim())
  if (CAMPOS[chave].conversao.tipo === 'lista_processos') {
    const [numero, ...resto] = partes
    if (!numero) return undefined
    return { numero, descricao: resto.join(' | ') } satisfies ProcessoCitado
  }
  const [tipoBruto, descricao = '', baixadoBruto = ''] = partes
  if (!tipoBruto) return undefined
  const tipo = normalizarEnum(tipoBruto)
  return {
    tipo: (TIPOS_ONUS as readonly string[]).includes(tipo)
      ? (tipo as OnusMatricula['tipo'])
      : 'outro',
    descricao: descricao || tipoBruto,
    baixado: booleano(baixadoBruto) ?? /\b(baixad|cancelad)/.test(semAcento(descricao).toLowerCase()),
  } satisfies OnusMatricula
}

/** Converte e confere uma chave a partir das linhas da resposta (§4.2–§4.5). */
export function candidatoDaChave(
  chave: ChaveCampo,
  linhas: LinhaCitada[],
  origem: Origem,
): Candidato {
  const daChave = linhas.filter((linha) => linha.chave === chave)
  if (daChave.length === 0) return naoInformado(chave, origem)
  const tipo = CAMPOS[chave].conversao.tipo

  if (tipo === 'lista_processos' || tipo === 'lista_onus') {
    const itens = daChave.filter((linha) => !ehNaoInformado(linha.valor))
    if (itens.length === 0) return naoInformado(chave, origem)
    const valores = itens.map((linha) => itemDaLista(chave, linha.valor))
    const citacoes = itens.flatMap((linha) => linha.citacoes)
    const bruto = itens.map((linha) => linha.valor).join('\n')
    if (valores.some((valor) => valor === undefined)) {
      return naoVerificado(null, citacoes, origem, 'outro', bruto)
    }
    if (itens.some((linha) => linha.citacoes.length === 0)) {
      return naoVerificado(valores, citacoes, origem, 'sem_citacao', bruto)
    }
    return { campo: { valor: valores, status: 'verificado', citacoes, origem }, bruto }
  }

  const [linha] = daChave as [LinhaCitada]
  if (ehNaoInformado(linha.valor)) return naoInformado(chave, origem)
  const convertido = converterSimples(chave, linha.valor)
  if (convertido === undefined) {
    return naoVerificado(
      null,
      linha.citacoes,
      origem,
      tipo === 'enum' || tipo === 'booleano' ? 'fora_do_enum' : 'outro',
      linha.valor,
    )
  }
  const valido = VALORES_ANALISE_SCHEMA[chave].safeParse(convertido)
  if (!valido.success) return naoVerificado(null, linha.citacoes, origem, 'outro', linha.valor)
  if (linha.citacoes.length === 0) {
    return naoVerificado(valido.data, [], origem, 'sem_citacao', linha.valor)
  }
  const conferido = tipoConferido(chave)
  if (
    conferido &&
    !linha.citacoes.some((citacao) =>
      valorNoTrecho(conferido, valido.data as number | string, citacao.trecho, linha.valor),
    )
  ) {
    return naoVerificado(valido.data, linha.citacoes, origem, 'valor_fora_do_trecho', linha.valor)
  }
  return {
    campo: { valor: valido.data, status: 'verificado', citacoes: linha.citacoes, origem },
    bruto: linha.valor,
  }
}

/** Todas as chaves a partir da resposta (só conversão e conferência em código, sem Jev). */
export function candidatosDaResposta(
  linhas: LinhaCitada[],
  origem: Origem,
  chaves: readonly ChaveCampo[] = CHAVES_CAMPO,
): Map<ChaveCampo, Candidato> {
  return new Map(chaves.map((chave) => [chave, candidatoDaChave(chave, linhas, origem)]))
}

// Verificação (Jev + Sonnet) -------------------------------------------------------------------------

export interface ContextoDaVerificacao {
  anthropic: Anthropic
  /** Jev; `null` = flag `jev_verificador` desligada (o passo é pulado, §5). */
  jev: VerificadorCategorico | null
  limiarJev: number
  documentos: DocumentoDaAnalise[]
  contexto: Partial<ImovelBruto>
  aoCustar: (custo: CustoDeChamada) => void
  log?: (evento: string, dados?: Record<string, unknown>) => void
}

/** Páginas com mais palavras do campo, quando ele não tem citação (estado do Jev, §5). */
export function paginasRelevantes(
  chave: ChaveCampo,
  documentos: DocumentoDaAnalise[],
  quantas = 3,
): string[] {
  const palavras = CAMPOS[chave].palavras.map((p) => semAcento(p).toLowerCase())
  return documentos
    .flatMap((doc) => doc.paginas)
    .map((texto) => {
      const minusculo = semAcento(texto).toLowerCase()
      return { texto, pontos: palavras.filter((p) => minusculo.includes(p)).length }
    })
    .filter((p) => p.pontos > 0)
    .sort((a, b) => b.pontos - a.pontos)
    .slice(0, quantas)
    .map((p) => p.texto)
}

const trechosDe = (campo: Campo) => campo.citacoes.map((citacao) => citacao.trecho)

interface Divergencia {
  motivo: MotivoRevisao
  jev?: { escolha: string; probabilidade: number }
}

/** Reextrai as chaves com o Sonnet numa chamada só (direta, mesmo no modo lote). */
async function reextrair(
  chaves: ChaveCampo[],
  ctx: ContextoDaVerificacao,
): Promise<Map<ChaveCampo, Candidato>> {
  const pedido = montarPedido({
    modelo: MODELOS_DE_IA.sonnet,
    sistema: PROMPT_EXTRACAO,
    documentos: ctx.documentos,
    contexto: ctx.contexto,
    instrucoes: [promptDeReextracao(chaves)],
    maxTokens: 4_000,
  })
  conferirSemPii(pedido.params)
  const resposta = await ctx.anthropic.messages.create(pedido.params)
  ctx.aoCustar(custoDaResposta(MODELOS_DE_IA.sonnet, resposta.usage, 'reextracao'))
  if (resposta.stop_reason === 'refusal') {
    ctx.log?.('reextracao_recusada', { chaves })
    return new Map()
  }
  const linhas = linhasComCitacoes(resposta.content as BlocoDaResposta[], pedido.mapa)
  return candidatosDaResposta(linhas, 'sonnet', chaves)
}

export interface CamposVerificados {
  campos: CamposAnalise
  revisoes: PedidoDeRevisao[]
}

/**
 * Do resultado da extração aos campos finais (§4.4, §4.5 e §5):
 * 1. conversão e conferência em código;
 * 2. categóricos pelo Jev (se ligado): concorda com probabilidade ≥ limiar → verificado;
 * 3. o que falhou vai ao Sonnet numa chamada só;
 * 4. ainda diverge → `nao_verificado` + pedido de revisão.
 */
export async function verificarCampos(
  linhas: LinhaCitada[],
  ctx: ContextoDaVerificacao,
  origem: Origem = 'haiku',
): Promise<CamposVerificados> {
  const candidatos = candidatosDaResposta(linhas, origem)
  const divergentes = new Map<ChaveCampo, Divergencia>()

  for (const [chave, candidato] of candidatos) {
    if (candidato.campo.status === 'nao_verificado') {
      divergentes.set(chave, { motivo: candidato.motivo ?? 'outro' })
      continue
    }
    if (!ehCategorico(chave) || !ctx.jev) continue
    const naoInformou = candidato.campo.status === 'nao_informado'
    const trechos = naoInformou
      ? paginasRelevantes(chave, ctx.documentos)
      : trechosDe(candidato.campo)
    if (trechos.length === 0) continue
    const opcoes = [...opcoesDoCampo(chave)]
    const jev = await ctx.jev.verificar(chave, String(candidato.campo.valor), opcoes, trechos)
    if (naoInformou) {
      // O Haiku disse "não informado": só reabre se o Jev aponta outra opção com confiança.
      if (jev.escolha !== 'nao_informado' && jev.probabilidade >= ctx.limiarJev) {
        divergentes.set(chave, { motivo: 'divergencia_jev', jev })
      }
      continue
    }
    if (jev.escolha === candidato.campo.valor && jev.probabilidade >= ctx.limiarJev) {
      candidato.campo.confiancaJev = jev.probabilidade
    } else {
      candidato.campo.status = 'nao_verificado'
      candidato.campo.confiancaJev = jev.escolha === candidato.campo.valor ? jev.probabilidade : 0
      divergentes.set(chave, { motivo: 'divergencia_jev', jev })
    }
  }

  if (divergentes.size > 0) {
    const novos = await reextrair([...divergentes.keys()], ctx)
    for (const [chave, divergencia] of divergentes) {
      const atual = candidatos.get(chave)!
      const novo = novos.get(chave)
      const resolvido = novo ? await resolver(chave, novo, divergencia, ctx) : null
      if (resolvido) candidatos.set(chave, resolvido)
      else {
        atual.campo.status =
          atual.campo.status === 'nao_informado' && divergencia.motivo !== 'divergencia_jev'
            ? 'nao_informado'
            : 'nao_verificado'
        atual.motivo = divergencia.motivo
      }
    }
  }

  const campos = camposVazios(origem)
  const revisoes: PedidoDeRevisao[] = []
  for (const chave of CHAVES_CAMPO) {
    const candidato = candidatos.get(chave)!
    ;(campos as Record<string, Campo>)[chave] = candidato.campo
    if (candidato.campo.status === 'nao_verificado') {
      revisoes.push({
        campo: chave,
        motivo: candidato.motivo ?? divergentes.get(chave)?.motivo ?? 'outro',
        valorSugerido: candidato.campo.valor ?? candidato.bruto ?? null,
      })
    }
  }
  return { campos: camposAnaliseSchema.parse(campos) as CamposAnalise, revisoes }
}

/** O Sonnet resolveu a divergência? Devolve o candidato verificado, ou `null`. */
async function resolver(
  chave: ChaveCampo,
  novo: Candidato,
  divergencia: Divergencia,
  ctx: ContextoDaVerificacao,
): Promise<Candidato | null> {
  if (novo.campo.status === 'nao_verificado') return null
  if (novo.campo.status === 'nao_informado') {
    // O Sonnet também não achou: some a divergência de código (§4); com Jev contra, segue aberta.
    return divergencia.motivo === 'divergencia_jev' ? null : novo
  }
  if (!ehCategorico(chave) || !ctx.jev) return novo
  if (divergencia.jev && divergencia.jev.escolha === novo.campo.valor) {
    novo.campo.confiancaJev = divergencia.jev.probabilidade
    return novo
  }
  // O Jev de novo, com os trechos que o Sonnet citou.
  const jev = await ctx.jev.verificar(
    chave,
    String(novo.campo.valor),
    [...opcoesDoCampo(chave)],
    trechosDe(novo.campo),
  )
  if (jev.escolha === novo.campo.valor && jev.probabilidade >= ctx.limiarJev) {
    novo.campo.confiancaJev = jev.probabilidade
    return novo
  }
  return null
}
