// Estados da lista de espera (interface.md §2), com a rota simulada (nenhuma rede de verdade).
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BarraConta } from './barra-conta'
import { VERSAO_ACEITE_LISTA } from './chamadas'
import { ListaEspera } from './lista-espera'
import { ProvedorSimulacao } from './simulacao'

function montar() {
  return render(
    <ProvedorSimulacao>
      <BarraConta />
      <ListaEspera />
    </ProvedorSimulacao>,
  )
}

const resposta = (status: number, corpo: unknown) =>
  Promise.resolve(new Response(JSON.stringify(corpo), { status }))

describe('lista de espera', () => {
  let fetchSimulado: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchSimulado = vi.fn()
    vi.stubGlobal('fetch', fetchSimulado)
    Element.prototype.scrollIntoView = vi.fn()
    sessionStorage.clear()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('vazio: título com o valor da barra e o formulário', () => {
    montar()
    expect(
      screen.getByRole('heading', { name: 'Veja quais imóveis cabem com R$ 50 mil' }),
    ).toBeVisible()
    expect(screen.getByLabelText('Seu e-mail')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Entrar na lista' })).toBeEnabled()
  })

  it('e-mail inválido: explica e não chama a rota', async () => {
    montar()
    await userEvent.type(screen.getByLabelText('Seu e-mail'), 'ana@gmail')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar na lista' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Parece que falta o final, como .com')
    expect(screen.getByLabelText('Seu e-mail')).toHaveAttribute('aria-invalid', 'true')
    expect(fetchSimulado).not.toHaveBeenCalled()
  })

  it('enviado: manda o contrato { email, aceiteVersao } e mostra "você está na lista"', async () => {
    fetchSimulado.mockReturnValue(resposta(200, { criado: true, desde: '2026-12-12T12:00:00Z' }))
    montar()
    await userEvent.type(screen.getByLabelText('Seu e-mail'), ' Ana@Gmail.com')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar na lista' }))
    expect(await screen.findByRole('heading', { name: 'Você está na lista' })).toBeVisible()
    expect(screen.getByText('ana@gmail.com')).toBeVisible()
    expect(fetchSimulado).toHaveBeenCalledWith(
      '/api/lista-espera',
      expect.objectContaining({ method: 'POST' }),
    )
    const corpo = JSON.parse(fetchSimulado.mock.calls[0]![1].body as string)
    expect(corpo).toEqual({ email: 'ana@gmail.com', aceiteVersao: VERSAO_ACEITE_LISTA })

    await userEvent.click(screen.getByRole('button', { name: 'Usar outro e-mail' }))
    expect(screen.getByLabelText('Seu e-mail')).toHaveValue('')
  })

  it('já inscrito: avisa com a data de entrada', async () => {
    fetchSimulado.mockReturnValue(resposta(200, { criado: false, desde: '2026-11-03T15:00:00Z' }))
    montar()
    await userEvent.type(screen.getByLabelText('Seu e-mail'), 'ana@gmail.com')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar na lista' }))
    const aviso = await screen.findByRole('status')
    expect(aviso).toHaveTextContent('Esse e-mail já está na lista')
    expect(aviso).toHaveTextContent('Na lista desde 03/11/2026')
    expect(screen.getByRole('link', { name: 'entrar' })).toHaveAttribute('href', '/entrar')
  })

  it('erro de rede: mantém o e-mail e oferece tentar de novo', async () => {
    fetchSimulado.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    montar()
    await userEvent.type(screen.getByLabelText('Seu e-mail'), 'ana@gmail.com')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar na lista' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Parece que a conexão caiu')
    expect(screen.getByLabelText('Seu e-mail')).toHaveValue('ana@gmail.com')

    fetchSimulado.mockReturnValue(resposta(201, { criado: true, desde: '2026-12-12T12:00:00Z' }))
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByRole('heading', { name: 'Você está na lista' })).toBeVisible()
  })

  it('muitas tentativas (429) e falha do servidor têm mensagens próprias', async () => {
    fetchSimulado.mockReturnValueOnce(resposta(429, {}))
    montar()
    await userEvent.type(screen.getByLabelText('Seu e-mail'), 'ana@gmail.com')
    await userEvent.click(screen.getByRole('button', { name: 'Entrar na lista' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Muitas tentativas seguidas')

    fetchSimulado.mockReturnValueOnce(resposta(500, {}))
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Algo falhou do nosso lado'),
    )
  })

  it('a barra do topo muda o valor do título e valida o valor', async () => {
    montar()
    const valor = screen.getByLabelText('Quanto você tem')
    await userEvent.clear(valor)
    await userEvent.click(screen.getByRole('button', { name: 'Ver o que cabe' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Digite um valor acima de zero')

    await userEvent.type(valor, '120000')
    expect(valor).toHaveValue('R$ 120.000')
    await userEvent.click(screen.getByRole('button', { name: 'Ver o que cabe' }))
    expect(
      screen.getByRole('heading', { name: 'Veja quais imóveis cabem com R$ 120 mil' }),
    ).toBeVisible()
    expect(screen.getByLabelText('Seu e-mail')).toHaveFocus()

    await userEvent.clear(valor)
    await userEvent.type(valor, '3500000')
    await userEvent.click(screen.getByRole('button', { name: 'Ver o que cabe' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Por enquanto calculamos até R$ 2 milhões')
  })

  it('quem vem de /entrar sem convite chega com o e-mail preenchido', () => {
    sessionStorage.setItem('leiloes:lista:email', 'ana@gmail.com')
    montar()
    expect(screen.getByLabelText('Seu e-mail')).toHaveValue('ana@gmail.com')
    expect(sessionStorage.getItem('leiloes:lista:email')).toBeNull()
  })
})
