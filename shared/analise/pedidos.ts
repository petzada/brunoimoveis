// Montagem dos pedidos à Messages API (analise.md §3 e §8): documentos como custom content (um bloco
// de texto por página, `citations.enabled`, `cache_control` no documento e no sistema), edital e
// matrícula na mesma requisição, e o recorte do edital longo (o SFI lista centenas de imóveis).
import type Anthropic from '@anthropic-ai/sdk'
import type { ImovelBruto, TipoDocumento } from '../contratos/dominio'
import type { MapaDoPedido } from './parser'

/** Documento já com o texto mascarado, como a análise recebe (`EntradaAnalise.documentos`). */
export interface DocumentoDaAnalise {
  id: string
  tipo: TipoDocumento
  /** Texto de cada página (índice 0 = página 1), JÁ MASCARADO. */
  paginas: string[]
}

/** Acima disso (tokens estimados, ~4 caracteres por token), o documento é recortado (§8). */
export const LIMITE_DE_TOKENS = 90_000
const caracteresPorToken = 4

/** Texto que vai no bloco de uma página sem texto (imagem não transcrita). */
export const PAGINA_SEM_TEXTO = '[página sem texto: imagem não transcrita]'

const PALAVRAS_DAS_CONDICOES = [
  'condições',
  'condicoes',
  'pagamento',
  'despesas',
  'comissão',
  'comissao',
  'financiamento',
  'fgts',
  'desocupação',
  'desocupacao',
  'preferência',
  'preferencia',
  'débitos',
  'debitos',
  'condomínio',
  'iptu',
  'desistência',
  'visitação',
  'visita',
  'data do leilão',
  'sessão pública',
]

export const tokensEstimados = (texto: string) => Math.ceil(texto.length / caracteresPorToken)

/** Formas do número do imóvel no texto (`8787700012345` e `8.7877.0001234-5`). */
function formasDaChave(chave: string): RegExp {
  const digitos = chave.replace(/\D/g, '')
  return new RegExp(digitos.split('').join('[.\\-/\\s]?'))
}

/** Página de lista: tem vários números de imóvel de 13 dígitos. */
const IDS_DE_IMOVEL = /\b\d(?:[.\-\s]?\d){12}\b/g

/**
 * Páginas que vão para o modelo (§8). Documento curto: todas. Edital longo: as duas primeiras
 * (resumo), as de condições gerais e as que citam o imóvel; numa página de lista, só as linhas do
 * imóvel. Devolve pares (página 1-based, texto).
 */
export function recortarDocumento(
  documento: DocumentoDaAnalise,
  chaveImovel: string | undefined,
  limite = LIMITE_DE_TOKENS,
): { pagina: number; texto: string }[] {
  const todas = documento.paginas.map((texto, i) => ({ pagina: i + 1, texto }))
  const total = todas.reduce((soma, p) => soma + tokensEstimados(p.texto), 0)
  if (total <= limite) return todas

  const daChave = chaveImovel ? formasDaChave(chaveImovel) : null
  const escolhidas: { pagina: number; texto: string; prioridade: number }[] = []
  for (const { pagina, texto } of todas) {
    if (daChave?.test(texto)) {
      const ehLista = (texto.match(IDS_DE_IMOVEL) ?? []).length >= 3
      const recorte = ehLista
        ? texto
            .split('\n')
            // A linha do imóvel e a continuação dela (linha seguinte que não começa outro imóvel).
            .filter(
              (linha, i, linhas) =>
                daChave.test(linha) ||
                (daChave.test(linhas[i - 1] ?? '') && !new RegExp(IDS_DE_IMOVEL.source).test(linha)),
            )
            .join('\n')
        : texto
      escolhidas.push({ pagina, texto: recorte, prioridade: 0 })
    } else if (pagina <= 2) {
      escolhidas.push({ pagina, texto, prioridade: 1 })
    } else {
      const minusculo = texto.toLowerCase()
      const acertos = PALAVRAS_DAS_CONDICOES.filter((p) => minusculo.includes(p)).length
      const ehLista = (texto.match(IDS_DE_IMOVEL) ?? []).length >= 3
      if (acertos >= 2 && !ehLista) escolhidas.push({ pagina, texto, prioridade: 2 })
    }
  }
  // Cabe no limite pela prioridade (imóvel > resumo > condições), mantendo a ordem das páginas.
  let orcamento = limite
  const cabem = new Set<number>()
  for (const item of [...escolhidas].sort(
    (a, b) => a.prioridade - b.prioridade || a.pagina - b.pagina,
  )) {
    const custo = tokensEstimados(item.texto)
    if (custo > orcamento) continue
    orcamento -= custo
    cabem.add(item.pagina)
  }
  return escolhidas
    .filter((item) => cabem.has(item.pagina))
    .map(({ pagina, texto }) => ({ pagina, texto }))
}

const NOME_DO_TIPO: Record<TipoDocumento, string> = {
  edital: 'Edital',
  matricula: 'Matrícula',
  regras_modalidade: 'Regras da modalidade',
  outro: 'Documento',
}

/** Blocos `document` (custom content) e o mapa bloco → página de cada um. */
export function blocosDosDocumentos(
  documentos: DocumentoDaAnalise[],
  chaveImovel?: string,
): { blocos: Anthropic.DocumentBlockParam[]; mapa: MapaDoPedido } {
  const mapa: MapaDoPedido = { documentos: [] }
  const blocos = documentos.map((documento, i): Anthropic.DocumentBlockParam => {
    const paginas = recortarDocumento(documento, chaveImovel)
    mapa.documentos.push({ id: documento.id, paginas: paginas.map((p) => p.pagina) })
    return {
      type: 'document',
      title: `${NOME_DO_TIPO[documento.tipo]} (${documento.id})`,
      source: {
        type: 'content',
        content: paginas.map(({ pagina, texto }) => ({
          type: 'text',
          text: `Página ${pagina}:\n${texto.trim() || PAGINA_SEM_TEXTO}`,
        })),
      },
      citations: { enabled: true },
      // O último documento leva o marcador: o prefixo inteiro (sistema + documentos) fica em cache.
      ...(i === documentos.length - 1 ? { cache_control: { type: 'ephemeral' as const } } : {}),
    }
  })
  return { blocos, mapa }
}

/** Identificação do imóvel para o modelo (dados públicos do CSV, sem dado pessoal). */
export function instrucaoDoImovel(contexto: Partial<ImovelBruto>): string {
  const partes = [
    contexto.chaveFonte ? `número ${contexto.chaveFonte}` : null,
    contexto.endereco ?? null,
    contexto.bairro ?? null,
    contexto.cidade && contexto.uf ? `${contexto.cidade}/${contexto.uf}` : null,
  ].filter(Boolean)
  return partes.length > 0
    ? `Imóvel analisado: ${partes.join(', ')}.`
    : 'Analise o imóvel descrito nos documentos.'
}

export interface PedidoMontado {
  params: Anthropic.MessageCreateParamsNonStreaming
  mapa: MapaDoPedido
}

/** Pedido com o prompt de sistema em cache, os documentos e as instruções finais. */
export function montarPedido(opcoes: {
  modelo: string
  sistema: string
  documentos: DocumentoDaAnalise[]
  contexto: Partial<ImovelBruto>
  instrucoes: string[]
  maxTokens: number
}): PedidoMontado {
  const { blocos, mapa } = blocosDosDocumentos(opcoes.documentos, opcoes.contexto.chaveFonte)
  return {
    mapa,
    params: {
      model: opcoes.modelo,
      max_tokens: opcoes.maxTokens,
      system: [{ type: 'text', text: opcoes.sistema, cache_control: { type: 'ephemeral' } }],
      messages: [
        {
          role: 'user',
          content: [
            ...blocos,
            {
              type: 'text',
              text: [instrucaoDoImovel(opcoes.contexto), ...opcoes.instrucoes].join('\n\n'),
            },
          ],
        },
      ],
    },
  }
}
