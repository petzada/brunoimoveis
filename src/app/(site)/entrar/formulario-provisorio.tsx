'use client'
// Formulário provisório do T0 (sem design): pede o link mágico. A frente I1 substitui.
import { useState } from 'react'

function destino(volta: string | undefined): string {
  return volta && volta.startsWith('/') && !volta.startsWith('//') ? volta : '/inicio'
}

export function FormularioProvisorio({ volta }: { volta?: string }) {
  const [estado, setEstado] = useState<'parado' | 'enviando' | 'enviado' | string>('parado')

  async function enviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const email = String(new FormData(evento.currentTarget).get('email') ?? '')
    setEstado('enviando')
    const resposta = await fetch('/api/auth/sign-in/magic-link', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, callbackURL: destino(volta), errorCallbackURL: '/entrar' }),
    })
    if (resposta.ok) return setEstado('enviado')
    const corpo = (await resposta.json().catch(() => ({}))) as { message?: string }
    setEstado(corpo.message ?? 'Não foi possível enviar o link.')
  }

  return (
    <form onSubmit={enviar} className="mt-8 flex flex-col gap-3">
      <label htmlFor="email">E-mail</label>
      <input
        id="email"
        name="email"
        type="email"
        required
        autoComplete="email"
        className="h-[var(--height-control)] rounded-[var(--radius-md)] bg-fill-1 px-4"
      />
      <button
        type="submit"
        disabled={estado === 'enviando'}
        className="h-[var(--height-control)] rounded-full bg-primary text-primary-foreground"
      >
        Receber link de acesso
      </button>
      {estado === 'enviado' ? <p role="status">Link enviado. Confira seu e-mail.</p> : null}
      {estado !== 'parado' && estado !== 'enviando' && estado !== 'enviado' ? (
        <p role="alert">{estado}</p>
      ) : null}
    </form>
  )
}
