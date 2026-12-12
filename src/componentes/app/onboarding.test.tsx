// Onboarding (/comecar): uma pergunta por tela, validação de cada passo, voltar sem perder o que já
// foi respondido e o envio do perfil (mockup fatia1-acesso.html › Onboarding).
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Onboarding } from './onboarding'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
}))

function respostaJson(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('Onboarding', () => {
  beforeEach(() => {
    sessionStorage.clear()
    push.mockReset()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('segue os 4 passos, valida o dinheiro e cria o perfil', async () => {
    const pedidos: { url: string; corpo: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') {
          pedidos.push({ url, corpo: JSON.parse(String(init.body)) })
          return respostaJson({ perfil: { id: 'pfl_1' } }, 201)
        }
        return respostaJson({ estado: 'pronto', contagens: { cabe: 23, apertado: 11 } })
      }),
    )
    const usuario = userEvent.setup()
    render(<Onboarding bairrosDoCatalogo={['Mooca']} temOutroPerfil={false} />)

    expect(screen.getByText('1 de 4')).toBeInTheDocument()
    const continuar = screen.getByRole('button', { name: 'Continuar' })
    expect(continuar).toBeDisabled()
    await usuario.click(screen.getByRole('radio', { name: /Revender/ }))
    await usuario.click(continuar)

    // Passo 2: zero e acima de R$ 2 milhões não passam.
    const campo = screen.getByLabelText('Quanto você tem para investir')
    await usuario.type(campo, '0')
    expect(await screen.findByRole('alert')).toHaveTextContent('Digite um valor acima de zero')
    await usuario.clear(campo)
    await usuario.type(campo, '2500000')
    expect(screen.getByRole('alert')).toHaveTextContent('Por enquanto calculamos até R$ 2 milhões')
    await usuario.click(screen.getByRole('button', { name: 'R$ 50 mil' }))
    expect(campo).toHaveValue('50.000')
    await usuario.click(screen.getByRole('button', { name: 'Continuar' }))

    // Passo 3: com financiamento, pede a renda.
    await usuario.click(screen.getByRole('radio', { name: /Sim, se o leilão aceitar/ }))
    await usuario.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByText('3 de 4')).toBeInTheDocument()
    await usuario.type(screen.getByLabelText('Sua renda mensal'), '8000')
    // Voltar não perde o que já foi respondido.
    await usuario.click(screen.getByRole('button', { name: 'Voltar' }))
    expect(screen.getByLabelText('Quanto você tem para investir')).toHaveValue('50.000')
    await usuario.click(screen.getByRole('button', { name: 'Continuar' }))
    expect(screen.getByLabelText('Sua renda mensal')).toHaveValue('8.000')
    await usuario.click(screen.getByRole('button', { name: 'Continuar' }))

    // Passo 4: só SP por enquanto; zona leste marca os distritos.
    expect(screen.getByText('Por enquanto, só a cidade de São Paulo')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Zona Leste' }))
    await usuario.click(screen.getByRole('button', { name: 'Ver o que cabe' }))

    expect(await screen.findByText('23 imóveis cabem no seu bolso')).toBeInTheDocument()
    expect(pedidos).toHaveLength(1)
    expect(pedidos[0]!.corpo).toMatchObject({
      objetivo: 'revender',
      dinheiroDisponivelCentavos: 5_000_000,
      financiamento: 'sim',
      rendaMensalCentavos: 800_000,
    })
    expect((pedidos[0]!.corpo as { bairros: string[] }).bairros.length).toBeGreaterThan(3)
    await usuario.click(screen.getByRole('button', { name: 'Ver os imóveis' }))
    expect(push).toHaveBeenCalledWith('/inicio?perfil=pfl_1')
  })

  it('erro de rede mantém as respostas e avisa', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('rede')
      }),
    )
    sessionStorage.setItem(
      'onboarding-rascunho',
      JSON.stringify({
        passo: 4,
        respostas: { objetivo: 'alugar', dinheiro: '30.000', financiamento: 'nao', bairros: [] },
      }),
    )
    const usuario = userEvent.setup()
    render(<Onboarding bairrosDoCatalogo={[]} temOutroPerfil={false} />)
    expect(await screen.findByText('4 de 4')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: 'Ver o que cabe' }))
    expect(await screen.findByText('Não conseguimos salvar')).toBeInTheDocument()
    expect(screen.getByText('4 de 4')).toBeInTheDocument()
  })
})
