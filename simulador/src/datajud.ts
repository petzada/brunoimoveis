// Simulador da API pública do DataJud (CNJ), para a frente D (D.3; mercado.md §3). Determinístico.
//
// Rota: `POST <prefixo>/api_publica_{tribunal}/_search` (o cliente usa
// `enderecoDoServico(env, 'datajud')` = `<simulador>/datajud`). Cabeçalho
// `Authorization: APIKey <chave>`; corpo Elasticsearch, ex.
// `{ "query": { "match": { "numeroProcesso": "00012345620208260100" } } }` (o simulador acha os 20
// dígitos em qualquer lugar do corpo).
//
// Resposta:
// 1. o primeiro ROTEIRO que casar (`RoteiroDatajud`: por tribunal e/ou número);
// 2. sem roteiro: processo `encontrado`, com classe e dois movimentos sintéticos (fora de ordem,
//    como a API real pode mandar: quem consome ordena por `dataHora`).
// Alias de tribunal desconhecido → 404 `index_not_found_exception`, como o Elasticsearch real.
// "Tribunal fora do ar" (`fora_do_ar`: 503 com HTML; `tempo_esgotado`: 504) é diferente de
// "processo inexistente" (`nao_encontrado`: 200 com `hits.total.value = 0`).
type Json = Record<string, unknown>

export interface ProcessoSimulado {
  classe?: string
  grau?: string
  orgaoJulgador?: string
  dataAjuizamento?: string
  movimentos?: { nome: string; dataHora: string; codigo?: number }[]
}

export interface RoteiroDatajud {
  /** Sem `quando`, casa com tudo. `numero`: com máscara ou só os 20 dígitos. */
  quando?: { tribunal?: string; numero?: string }
  resultado: 'encontrado' | 'nao_encontrado' | 'fora_do_ar' | 'tempo_esgotado'
  /** Dados do processo em `encontrado` (o que faltar vem do padrão). */
  processo?: ProcessoSimulado
}

/** Aliases aceitos (os índices `api_publica_*` do DataJud). */
export const ALIAS_DE_TRIBUNAL =
  /^(tj(ac|al|am|ap|ba|ce|dft|es|go|ma|mg|ms|mt|pa|pb|pe|pi|pr|rj|rn|ro|rr|rs|sc|se|sp|to)|trf[1-6]|trt([1-9]|1\d|2[0-4])|tre-[a-z]{2}|tjm(mg|rs|sp)|stj|tst|tse|stm)$/

const json = (corpo: unknown, status = 200) => Response.json(corpo, { status })

const digitos = (texto: string) => texto.replace(/\D/g, '')

export const PROCESSO_PADRAO: Required<ProcessoSimulado> = {
  classe: 'Execução de Título Extrajudicial',
  grau: 'G1',
  orgaoJulgador: '1ª Vara Cível (sintética)',
  dataAjuizamento: '2020-03-10T00:00:00.000Z',
  movimentos: [
    { codigo: 26, nome: 'Distribuição', dataHora: '2020-03-10T09:12:00.000Z' },
    { codigo: 11010, nome: 'Mero expediente', dataHora: '2026-11-03T14:22:00.000Z' },
  ],
}

function casa(roteiro: RoteiroDatajud, tribunal: string, numero: string): boolean {
  const quando = roteiro.quando
  if (!quando) return true
  if (quando.tribunal && quando.tribunal.toLowerCase() !== tribunal) return false
  if (quando.numero && digitos(quando.numero) !== numero) return false
  return true
}

function respostaDeBusca(hits: Json[]) {
  return {
    took: 3,
    timed_out: false,
    _shards: { total: 1, successful: 1, skipped: 0, failed: 0 },
    hits: {
      total: { value: hits.length, relation: 'eq' },
      max_score: hits.length ? 1 : null,
      hits,
    },
  }
}

export async function tratarDatajud(
  pedido: Request,
  caminho: string,
  roteiros: RoteiroDatajud[],
): Promise<Response> {
  const achado = caminho.match(/^\/api_publica_([a-z0-9-]+)\/_search$/)
  if (pedido.method !== 'POST' || !achado) {
    return json({ erro: 'rota não simulada' }, 404)
  }
  const tribunal = achado[1]!
  if (!ALIAS_DE_TRIBUNAL.test(tribunal)) {
    return json(
      {
        error: {
          root_cause: [{ type: 'index_not_found_exception', reason: 'no such index' }],
          type: 'index_not_found_exception',
          reason: `no such index [api_publica_${tribunal}]`,
        },
        status: 404,
      },
      404,
    )
  }
  const corpo = await pedido.text()
  const numero = corpo.match(/\d{20}/)?.[0] ?? digitos(corpo).slice(0, 20)
  if (numero.length !== 20) {
    return json(
      { error: { type: 'parsing_exception', reason: 'numeroProcesso ausente' }, status: 400 },
      400,
    )
  }
  const roteiro = roteiros.find((item) => casa(item, tribunal, numero))
  const resultado = roteiro?.resultado ?? 'encontrado'
  if (resultado === 'fora_do_ar') {
    return new Response('<html><body><h1>503 Service Temporarily Unavailable</h1></body></html>', {
      status: 503,
      headers: { 'content-type': 'text/html' },
    })
  }
  if (resultado === 'tempo_esgotado') {
    return new Response('<html><body><h1>504 Gateway Time-out</h1></body></html>', {
      status: 504,
      headers: { 'content-type': 'text/html' },
    })
  }
  if (resultado === 'nao_encontrado') return json(respostaDeBusca([]))

  const processo = { ...PROCESSO_PADRAO, ...roteiro?.processo }
  const fonte = {
    numeroProcesso: numero,
    classe: { codigo: 12154, nome: processo.classe },
    sistema: { codigo: 1, nome: 'Sintético' },
    formato: { codigo: 1, nome: 'Eletrônico' },
    tribunal: tribunal.toUpperCase(),
    dataHoraUltimaAtualizacao: '2026-11-03T14:22:00.000Z',
    grau: processo.grau,
    '@timestamp': '2026-11-04T03:00:00.000Z',
    dataAjuizamento: processo.dataAjuizamento,
    movimentos: [...processo.movimentos].reverse().map((movimento) => ({
      codigo: movimento.codigo ?? 1,
      nome: movimento.nome,
      dataHora: movimento.dataHora,
    })),
    id: `${tribunal.toUpperCase()}_G1_${numero}`,
    nivelSigilo: 0,
    orgaoJulgador: { codigo: 1, nome: processo.orgaoJulgador, codigoMunicipioIBGE: 3550308 },
    assuntos: [{ codigo: 4949, nome: 'Alienação Fiduciária' }],
  }
  return json(
    respostaDeBusca([
      { _index: `api_publica_${tribunal}`, _id: fonte.id, _score: 1, _source: fonte },
    ]),
  )
}
