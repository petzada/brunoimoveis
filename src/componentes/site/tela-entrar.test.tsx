// Estados de /entrar (interface.md §2): link enviado, link expirado, fora do convite, erro do Google.
// As rotas do Better Auth são simuladas (nenhuma rede de verdade).
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TelaEntrar } from './tela-entrar'

const empurrar = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: empurrar }) }))

const resposta = (status: number, corpo: unknown) =>
  Promise.resolve(new Response(JSON.stringify(corpo), { status }))

describe('/entrar', () => {
  let fetchSimulado: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchSimulado = vi.fn()
    vi.stubGlobal('fetch', fetchSimulado)
    localStorage.clear()
    sessionStorage.clear()
    empurrar.mockClear()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('sem Google configurado (beta só com link mágico): nenhum botão do Google', () => {
    render(<TelaEntrar volta="/inicio" inicial={{ tipo: 'formulario' }} />)
    expect(screen.getByRole('button', { name: 'Receber link' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /Google/ })).toBeNull()
    expect(screen.queryByText('ou')).toBeNull()
  })

  it('vazio: e-mail, link e Google, com os termos', () => {
    render(<TelaEntrar comGoogle volta="/inicio" inicial={{ tipo: 'formulario' }} />)
    expect(screen.getByRole('heading', { name: 'Entrar' })).toBeVisible()
    expect(screen.getByLabelText('E-mail')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Receber link' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Continuar com Google' })).toBeEnabled()
    expect(screen.getByRole('link', { name: 'Voltar para o início' })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: 'termos' })).toHaveAttribute('href', '/termos')
  })

  it('e-mail inválido não chama a rota', async () => {
    render(<TelaEntrar volta="/inicio" inicial={{ tipo: 'formulario' }} />)
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana')
    await userEvent.click(screen.getByRole('button', { name: 'Receber link' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Falta o @')
    expect(fetchSimulado).not.toHaveBeenCalled()
  })

  it('link enviado: pede o link com volta e erro de volta para /entrar, e conta o reenvio', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    fetchSimulado.mockReturnValue(resposta(200, { status: true }))
    render(<TelaEntrar volta="/imovel/imv_1" inicial={{ tipo: 'formulario' }} />)
    await userEvent.type(screen.getByLabelText('E-mail'), 'Ana@Gmail.com')
    await userEvent.click(screen.getByRole('button', { name: 'Receber link' }))

    expect(await screen.findByRole('heading', { name: 'Confira seu e-mail' })).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent(
      'Mandamos um link para ana@gmail.com. Ele vale por 15 minutos.',
    )
    expect(screen.getByRole('link', { name: 'Abrir o Gmail' })).toHaveAttribute('target', '_blank')
    const [url, init] = fetchSimulado.mock.calls[0]!
    expect(url).toBe('/api/auth/sign-in/magic-link')
    expect(JSON.parse(init.body)).toEqual({
      email: 'ana@gmail.com',
      callbackURL: '/imovel/imv_1',
      errorCallbackURL: '/entrar?via=link&volta=%2Fimovel%2Fimv_1',
    })
    expect(screen.getByText(/reenviar em/)).toHaveTextContent('reenviar em 1:00')
    expect(localStorage.getItem('leiloes:entrar:email')).toBe('ana@gmail.com')

    for (let i = 0; i < 60; i++) {
      await act(() => vi.advanceTimersByTimeAsync(1000))
    }
    await userEvent.click(screen.getByRole('button', { name: 'reenviar' }))
    expect(await screen.findByText('Mandamos outro link. Use o mais recente.')).toBeVisible()
    expect(fetchSimulado).toHaveBeenCalledTimes(2)
  })

  it('fora do convite (pedido do link): mostra o e-mail e leva à lista de espera', async () => {
    fetchSimulado.mockReturnValue(
      resposta(403, { code: 'SEM_CONVITE', message: 'Este e-mail ainda não tem convite.' }),
    )
    render(<TelaEntrar volta="/inicio" inicial={{ tipo: 'formulario' }} />)
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@gmail.com')
    await userEvent.click(screen.getByRole('button', { name: 'Receber link' }))

    expect(
      await screen.findByRole('heading', { name: 'Ainda não abrimos para você' }),
    ).toBeVisible()
    expect(screen.getByText('ana@gmail.com')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Entrar na lista de espera' }))
    expect(sessionStorage.getItem('leiloes:lista:email')).toBe('ana@gmail.com')
    expect(empurrar).toHaveBeenCalledWith('/#lista-espera')
  })

  it('fora do convite vindo do Google: sem e-mail na frase', () => {
    localStorage.setItem('leiloes:entrar:email', 'outra@gmail.com')
    render(<TelaEntrar volta="/inicio" inicial={{ tipo: 'sem_convite', via: 'google' }} />)
    expect(screen.getByText(/Essa conta não tem convite ainda/)).toBeVisible()
    expect(screen.queryByText('outra@gmail.com')).toBeNull()
  })

  it('link expirado: reenvia para o último e-mail usado neste aparelho', async () => {
    localStorage.setItem('leiloes:entrar:email', 'ana@gmail.com')
    fetchSimulado.mockReturnValue(resposta(200, { status: true }))
    render(<TelaEntrar volta="/inicio" inicial={{ tipo: 'expirado' }} />)
    expect(screen.getByRole('heading', { name: 'Esse link expirou' })).toBeVisible()
    await userEvent.click(
      await screen.findByRole('button', { name: 'Mandar novo link para ana@gmail.com' }),
    )
    expect(await screen.findByRole('heading', { name: 'Confira seu e-mail' })).toBeVisible()
  })

  it('link expirado sem e-mail guardado: volta ao formulário', async () => {
    render(<TelaEntrar volta="/inicio" inicial={{ tipo: 'expirado' }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Pedir novo link' }))
    expect(screen.getByLabelText('E-mail')).toHaveValue('')
  })

  it('erro do Google: aviso e "Tentar Google de novo"', async () => {
    render(
      <TelaEntrar comGoogle volta="/inicio" inicial={{ tipo: 'formulario', aviso: 'google' }} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('O Google não completou a entrada')
    expect(screen.getByRole('button', { name: 'Tentar Google de novo' })).toBeVisible()
  })

  it('Google: pede a URL ao Better Auth; se falhar, mostra o erro do Google', async () => {
    fetchSimulado.mockReturnValueOnce(resposta(500, {}))
    render(<TelaEntrar comGoogle volta="/inicio" inicial={{ tipo: 'formulario' }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Continuar com Google' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('O Google não completou a entrada')
    const [url, init] = fetchSimulado.mock.calls[0]!
    expect(url).toBe('/api/auth/sign-in/social')
    expect(JSON.parse(init.body)).toEqual({
      provider: 'google',
      callbackURL: '/inicio',
      errorCallbackURL: '/entrar?via=google&volta=%2Finicio',
    })
  })

  it('falhas no pedido do link: rede e excesso de tentativas', async () => {
    fetchSimulado.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    render(<TelaEntrar volta="/inicio" inicial={{ tipo: 'formulario' }} />)
    await userEvent.type(screen.getByLabelText('E-mail'), 'ana@gmail.com')
    await userEvent.click(screen.getByRole('button', { name: 'Receber link' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Parece que a conexão caiu')
    expect(screen.getByLabelText('E-mail')).toHaveValue('ana@gmail.com')

    fetchSimulado.mockReturnValueOnce(resposta(429, { code: 'MUITAS_TENTATIVAS' }))
    await userEvent.click(screen.getByRole('button', { name: 'Receber link' }))
    expect(await screen.findByText('Muitas tentativas seguidas')).toBeVisible()
  })
})
