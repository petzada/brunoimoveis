import { describe, expect, it, vi } from 'vitest'
import { alertarEquipe, criarTelegram, textoDoAlerta } from './index'

describe('alertarEquipe', () => {
  it('monta o texto mascarado', () => {
    expect(
      textoDoAlerta('dlq', { fila: 'leiloes-coleta', erro: 'falhou para ana@exemplo.com' }),
    ).toBe('[leiloes] Mensagens na fila de mortas\nfila: leiloes-coleta\nerro: falhou para [email]')
  })

  it('sem Telegram configurado, só registra e devolve false', async () => {
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await alertarEquipe('custo_ia', { usd: 21 }, {})).toBe(false)
    expect(aviso).toHaveBeenCalled()
  })

  it('envia pelo Telegram (simulado) e não lança se ele recusar', async () => {
    const pedidos: { url: string; corpo: unknown }[] = []
    const buscar = (async (url: string, init?: RequestInit) => {
      pedidos.push({ url, corpo: JSON.parse(String(init?.body)) })
      return new Response('{}', { status: pedidos.length === 1 ? 200 : 400 })
    }) as typeof fetch
    const telegram = criarTelegram({
      token: 'T',
      chatId: '42',
      baseUrl: 'https://tg.teste',
      fetch: buscar,
    })
    expect(await alertarEquipe('coletor_bloqueado', { fonte: 'caixa' }, {}, telegram)).toBe(true)
    expect(pedidos[0]).toMatchObject({
      url: 'https://tg.teste/botT/sendMessage',
      corpo: { chat_id: '42', text: '[leiloes] Coletor bloqueado\nfonte: caixa' },
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await alertarEquipe('dlq', {}, {}, telegram)).toBe(false)
  })
})
