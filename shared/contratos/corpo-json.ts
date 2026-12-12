// Leitura do corpo JSON das rotas com teto de tamanho (pedido #91, P5). Sem teto, `request.json()`
// junta o corpo inteiro na memória do Worker antes de validar: um pedido de dezenas de MB gastaria
// memória e CPU à toa. Os formulários e o chat mandam poucos KB; 64 KiB dá folga a todos (o maior texto
// editável no painel tem 20 mil caracteres, `TAMANHO_MAXIMO_DO_TEXTO_MD`).

/** Teto do corpo JSON das rotas (bytes). Acima disso a rota responde 413. */
export const TAMANHO_MAXIMO_DO_CORPO_JSON = 64 * 1024

/** O corpo passou de `TAMANHO_MAXIMO_DO_CORPO_JSON` (a rota responde 413). */
export class CorpoGrandeDemais extends Error {
  constructor(readonly limite: number) {
    super(`Corpo do pedido acima de ${limite} bytes.`)
    this.name = 'CorpoGrandeDemais'
  }
}

/** O corpo não é JSON (a rota responde 400). */
export class CorpoInvalido extends Error {
  constructor() {
    super('Corpo do pedido não é JSON.')
    this.name = 'CorpoInvalido'
  }
}

export const MENSAGEM_DE_CORPO_GRANDE = 'O pedido é grande demais. Encurte o texto e tente de novo.'

/**
 * Lê e interpreta o corpo JSON sem passar de `limite` bytes: recusa pelo `Content-Length` declarado e,
 * sem ele (ou se mentir), para de ler no primeiro pedaço que estoura. Lança `CorpoGrandeDemais` ou
 * `CorpoInvalido`.
 */
export async function lerJsonComLimite(
  requisicao: Request,
  limite: number = TAMANHO_MAXIMO_DO_CORPO_JSON,
): Promise<unknown> {
  const declarado = Number(requisicao.headers.get('content-length') ?? '')
  if (Number.isFinite(declarado) && declarado > limite) throw new CorpoGrandeDemais(limite)
  if (!requisicao.body) throw new CorpoInvalido()

  const leitor = requisicao.body.getReader()
  const pedacos: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await leitor.read()
    if (done) break
    total += value.byteLength
    if (total > limite) {
      await leitor.cancel().catch(() => undefined)
      throw new CorpoGrandeDemais(limite)
    }
    pedacos.push(value)
  }
  const bytes = new Uint8Array(total)
  let posicao = 0
  for (const pedaco of pedacos) {
    bytes.set(pedaco, posicao)
    posicao += pedaco.byteLength
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new CorpoInvalido()
  }
}
