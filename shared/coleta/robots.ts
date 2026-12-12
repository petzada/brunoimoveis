// robots.txt (coleta.md §1, item 1; RFC 9309). Lido a cada coleta, antes de qualquer outra
// requisição à fonte; o resultado vai para `fonte.robots_ok`.

export interface RegrasRobots {
  permitir: string[]
  bloquear: string[]
}

/** Nome do nosso robô no `User-agent` (o produto do User-Agent, sem a versão). */
export const NOME_DO_ROBO = 'leiloesbot'

/**
 * Regras que valem para o nosso robô: o grupo com o nosso nome, se existir; senão o grupo `*`.
 * Sem grupo nenhum, tudo liberado.
 */
export function lerRobots(texto: string, robo = NOME_DO_ROBO): RegrasRobots {
  const grupos: { agentes: string[]; regras: RegrasRobots }[] = []
  let atual: { agentes: string[]; regras: RegrasRobots } | null = null
  let lendoAgentes = false
  for (const linhaCrua of texto.split(/\r?\n/)) {
    const linha = linhaCrua.replace(/#.*/, '').trim()
    const separador = linha.indexOf(':')
    if (separador < 0) continue
    const campo = linha.slice(0, separador).trim().toLowerCase()
    const valor = linha.slice(separador + 1).trim()
    if (campo === 'user-agent') {
      if (!atual || !lendoAgentes) {
        atual = { agentes: [], regras: { permitir: [], bloquear: [] } }
        grupos.push(atual)
      }
      atual.agentes.push(valor.toLowerCase())
      lendoAgentes = true
      continue
    }
    lendoAgentes = false
    if (!atual) continue
    if (campo === 'allow' && valor) atual.regras.permitir.push(valor)
    if (campo === 'disallow' && valor) atual.regras.bloquear.push(valor)
  }
  const nosso = grupos.filter((grupo) => grupo.agentes.some((agente) => agente === robo))
  const escolhidos = nosso.length > 0 ? nosso : grupos.filter((g) => g.agentes.includes('*'))
  return {
    permitir: escolhidos.flatMap((grupo) => grupo.regras.permitir),
    bloquear: escolhidos.flatMap((grupo) => grupo.regras.bloquear),
  }
}

/** Casa um padrão do robots.txt (`*` qualquer coisa, `$` fim) com o caminho. Devolve o tamanho. */
function casa(padrao: string, caminho: string): number {
  const ancorado = padrao.endsWith('$')
  const corpo = (ancorado ? padrao.slice(0, -1) : padrao)
    .split('*')
    .map((pedaco) => pedaco.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${corpo}${ancorado ? '$' : ''}`).test(caminho) ? padrao.length : -1
}

/** O caminho (com a query) pode ser buscado? Vence a regra mais longa; empate favorece `Allow`. */
export function permitidoPeloRobots(regras: RegrasRobots, caminho: string): boolean {
  const maiorPermitir = Math.max(-1, ...regras.permitir.map((padrao) => casa(padrao, caminho)))
  const maiorBloquear = Math.max(-1, ...regras.bloquear.map((padrao) => casa(padrao, caminho)))
  return maiorBloquear < 0 || maiorPermitir >= maiorBloquear
}

/**
 * Regras do robots.txt a partir da resposta HTTP (RFC 9309 §2.3.1): 2xx lê o texto; 4xx quer dizer
 * "sem robots", tudo liberado; 5xx ou falha de rede quer dizer "inacessível", tudo bloqueado.
 */
export async function regrasDaResposta(resposta: Response): Promise<RegrasRobots> {
  if (resposta.ok) return lerRobots(await resposta.text())
  if (resposta.status >= 400 && resposta.status < 500) return { permitir: [], bloquear: [] }
  return { permitir: [], bloquear: ['/'] }
}
