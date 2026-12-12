// Download do edital por link (F8; operacao.md §5; coleta.md §1 para a ética). Só pelo
// `linkDeEditalSeguro` (anti-SSRF: https, domínio público, sem IP nem credenciais), com:
// - robots.txt respeitado (o mesmo leitor da coleta, com o nosso User-Agent);
// - redirecionamentos seguidos à mão (até 3), cada salto conferido de novo;
// - tempo máximo e tamanho máximo (30 MB), contados enquanto lê;
// - anti-bot: 401/403/429, redirecionamento para desafio (perfdrive, captcha) ou página HTML no lugar
//   do PDF = falha amigável. Nunca tentamos contornar (AGENTS.md regra 5).
import { lerRobots, permitidoPeloRobots, regrasDaResposta } from '../coleta/robots'
import { USER_AGENT } from '../coleta/rede'
import { ehPdf, linkDeEditalSeguro, TAMANHO_MAXIMO_DO_UPLOAD } from '../contratos/upload'

/** Tempo máximo do download inteiro (robots + redirecionamentos + corpo). */
export const TEMPO_MAXIMO_DO_DOWNLOAD_MS = 25_000
const MAXIMO_DE_REDIRECIONAMENTOS = 3
/** Lemos no máximo isto do robots.txt (o resto é ignorado). */
const MAXIMO_DO_ROBOTS = 512 * 1024

const SINAIS_DE_BLOQUEIO = /perfdrive|captcha|radware|shieldsquare|cf-chl|challenge-platform/i

export const MOTIVOS_DO_LINK = [
  'link_invalido', // não passou no `linkDeEditalSeguro` (inclusive um salto do redirecionamento)
  'robots', // o robots.txt do site não permite
  'bloqueio', // o site recusou (401/403/429) ou pediu desafio anti-bot
  'grande', // passou de 30 MB
  'nao_pdf', // a resposta não é um PDF
  'indisponivel', // erro do site, tempo esgotado, rede, redirecionamentos demais
] as const
export type MotivoDoLink = (typeof MOTIVOS_DO_LINK)[number]

const MENSAGENS: Record<MotivoDoLink, string> = {
  link_invalido: 'Use um link https de um site público.',
  robots:
    'Esse site não permite que robôs baixem o arquivo. Baixe o PDF no site e envie o arquivo aqui.',
  bloqueio: 'O site não deixou baixar o arquivo. Baixe o PDF no site e envie o arquivo aqui.',
  grande: 'O arquivo desse link passa de 30 MB.',
  nao_pdf: 'Esse link não leva direto a um PDF. Abra o link, baixe o PDF e envie o arquivo aqui.',
  indisponivel: 'Não conseguimos baixar o arquivo desse link agora. Tente de novo ou envie o PDF.',
}

export class FalhaNoDownload extends Error {
  constructor(readonly motivo: MotivoDoLink) {
    super(MENSAGENS[motivo])
  }
}

export interface OpcoesDoDownload {
  /** `fetch` de verdade (Worker com `global_fetch_strictly_public`) ou simulado nos testes. */
  fetch?: (url: string, init?: RequestInit) => Promise<Response>
  tempoMs?: number
  tamanhoMaximo?: number
}

async function lerComLimite(resposta: Response, limite: number): Promise<Uint8Array> {
  const declarado = Number(resposta.headers.get('content-length') ?? '')
  if (Number.isFinite(declarado) && declarado > limite) {
    await resposta.body?.cancel()
    throw new FalhaNoDownload('grande')
  }
  if (!resposta.body) return new Uint8Array()
  const leitor = resposta.body.getReader()
  const partes: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { value, done } = await leitor.read()
    if (done) break
    total += value.byteLength
    if (total > limite) {
      await leitor.cancel()
      throw new FalhaNoDownload('grande')
    }
    partes.push(value)
  }
  const bytes = new Uint8Array(total)
  let posicao = 0
  for (const parte of partes) {
    bytes.set(parte, posicao)
    posicao += parte.byteLength
  }
  return bytes
}

async function textoCurto(resposta: Response, limite: number): Promise<string> {
  try {
    return new TextDecoder().decode(await lerComLimite(resposta, limite))
  } catch {
    return ''
  }
}

/**
 * Baixa o PDF do link. Lança `FalhaNoDownload` com o motivo (a rota responde `link_invalido` ou
 * `link_inacessivel` com a mensagem para a pessoa).
 */
export async function baixarEdital(
  link: string,
  opcoes: OpcoesDoDownload = {},
): Promise<{ pdf: Uint8Array; urlFinal: string }> {
  const buscar = opcoes.fetch ?? ((url: string, init?: RequestInit) => fetch(url, init))
  const limite = opcoes.tamanhoMaximo ?? TAMANHO_MAXIMO_DO_UPLOAD
  const sinal = AbortSignal.timeout(opcoes.tempoMs ?? TEMPO_MAXIMO_DO_DOWNLOAD_MS)
  const cabecalhos = { 'user-agent': USER_AGENT, accept: 'application/pdf,*/*;q=0.5' }
  const robotsPorOrigem = new Map<string, Awaited<ReturnType<typeof regrasDaResposta>>>()

  const pedir = async (url: string, accept?: string): Promise<Response> => {
    try {
      return await buscar(url, {
        headers: accept ? { ...cabecalhos, accept } : cabecalhos,
        redirect: 'manual',
        signal: sinal,
      })
    } catch {
      throw new FalhaNoDownload('indisponivel')
    }
  }

  const robotsPermite = async (url: URL): Promise<boolean> => {
    let regras = robotsPorOrigem.get(url.origin)
    if (!regras) {
      // RFC 9309 §2.3.1: 2xx lê; 4xx = sem robots; 5xx = bloqueado; redirecionamento é seguido
      // (até 3 saltos, cada um conferido pelo `linkDeEditalSeguro`). O comum é `exemplo.com.br` →
      // `www.exemplo.com.br`: ignorar o salto ignoraria o `Disallow` do site.
      let endereco: URL | null = new URL('/robots.txt', url.origin)
      let resposta = await pedir(endereco.href, 'text/plain,*/*;q=0.5')
      for (let saltos = 0; resposta.status >= 300 && resposta.status < 400; saltos++) {
        const destino = resposta.headers.get('location') ?? ''
        await resposta.body?.cancel()
        try {
          endereco = destino ? linkDeEditalSeguro(new URL(destino, endereco).href) : null
        } catch {
          endereco = null
        }
        // Salto inseguro ou demais: o robots fica inacessível, e na dúvida não baixamos.
        if (!endereco || saltos >= MAXIMO_DE_REDIRECIONAMENTOS) throw new FalhaNoDownload('robots')
        resposta = await pedir(endereco.href, 'text/plain,*/*;q=0.5')
      }
      regras = resposta.ok
        ? lerRobots(await textoCurto(resposta, MAXIMO_DO_ROBOTS))
        : await regrasDaResposta(resposta)
      robotsPorOrigem.set(url.origin, regras)
    }
    return permitidoPeloRobots(regras, `${url.pathname}${url.search}`)
  }

  let atual = linkDeEditalSeguro(link)
  if (!atual) throw new FalhaNoDownload('link_invalido')
  for (let saltos = 0; ; saltos++) {
    if (!(await robotsPermite(atual))) throw new FalhaNoDownload('robots')
    const resposta = await pedir(atual.href)
    if (resposta.status >= 300 && resposta.status < 400) {
      const destino = resposta.headers.get('location') ?? ''
      await resposta.body?.cancel()
      if (SINAIS_DE_BLOQUEIO.test(destino)) throw new FalhaNoDownload('bloqueio')
      if (!destino || saltos >= MAXIMO_DE_REDIRECIONAMENTOS) {
        throw new FalhaNoDownload('indisponivel')
      }
      let proximo: URL | null = null
      try {
        proximo = linkDeEditalSeguro(new URL(destino, atual).href)
      } catch {
        proximo = null
      }
      if (!proximo) throw new FalhaNoDownload('link_invalido')
      atual = proximo
      continue
    }
    if ([401, 403, 429].includes(resposta.status)) {
      await resposta.body?.cancel()
      throw new FalhaNoDownload('bloqueio')
    }
    if (!resposta.ok) {
      await resposta.body?.cancel()
      throw new FalhaNoDownload('indisponivel')
    }
    const tipo = resposta.headers.get('content-type') ?? ''
    if (/text\/html/i.test(tipo)) {
      const pagina = await textoCurto(resposta, 256 * 1024)
      throw new FalhaNoDownload(SINAIS_DE_BLOQUEIO.test(pagina) ? 'bloqueio' : 'nao_pdf')
    }
    let pdf: Uint8Array
    try {
      pdf = await lerComLimite(resposta, limite)
    } catch (erro) {
      if (erro instanceof FalhaNoDownload) throw erro
      throw new FalhaNoDownload('indisponivel')
    }
    if (!ehPdf(pdf)) throw new FalhaNoDownload('nao_pdf')
    return { pdf, urlFinal: atual.href }
  }
}
