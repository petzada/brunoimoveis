import { describe, expect, it } from 'vitest'
import {
  CorpoGrandeDemais,
  CorpoInvalido,
  lerJsonComLimite,
  TAMANHO_MAXIMO_DO_CORPO_JSON,
} from './corpo-json'

const URL_DE_TESTE = 'https://leiloes.exemplo.invalid/api/x'

/** Corpo em pedaços, sem `Content-Length` (como um envio `chunked`). */
function emPedacos(...pedacos: string[]): Request {
  const codificador = new TextEncoder()
  const corpo = new ReadableStream<Uint8Array>({
    start(controle) {
      for (const pedaco of pedacos) controle.enqueue(codificador.encode(pedaco))
      controle.close()
    },
  })
  return new Request(URL_DE_TESTE, { method: 'POST', body: corpo, duplex: 'half' } as RequestInit)
}

describe('lerJsonComLimite (pedido #91, P5)', () => {
  it('lê o JSON dentro do limite', async () => {
    const pedido = new Request(URL_DE_TESTE, { method: 'POST', body: '{"a":"ção"}' })
    expect(await lerJsonComLimite(pedido)).toEqual({ a: 'ção' })
    expect(await lerJsonComLimite(emPedacos('{"a":', '1}'))).toEqual({ a: 1 })
  })

  it('recusa pelo Content-Length declarado e pelo que chega sem ele', async () => {
    const grande = JSON.stringify({ a: 'x'.repeat(TAMANHO_MAXIMO_DO_CORPO_JSON) })
    await expect(
      lerJsonComLimite(new Request(URL_DE_TESTE, { method: 'POST', body: grande })),
    ).rejects.toBeInstanceOf(CorpoGrandeDemais)
    const pedaco = 'x'.repeat(16 * 1024)
    await expect(
      lerJsonComLimite(emPedacos('{"a":"', pedaco, pedaco, pedaco, pedaco, pedaco, '"}')),
    ).rejects.toBeInstanceOf(CorpoGrandeDemais)
    await expect(
      lerJsonComLimite(new Request(URL_DE_TESTE, { method: 'POST', body: '{"a":12}' }), 4),
    ).rejects.toBeInstanceOf(CorpoGrandeDemais)
  })

  it('corpo vazio ou que não é JSON → CorpoInvalido', async () => {
    await expect(
      lerJsonComLimite(new Request(URL_DE_TESTE, { method: 'POST' })),
    ).rejects.toBeInstanceOf(CorpoInvalido)
    await expect(
      lerJsonComLimite(new Request(URL_DE_TESTE, { method: 'POST', body: '{ não é' })),
    ).rejects.toBeInstanceOf(CorpoInvalido)
  })
})
