// Placeholder do T0. O feed "cabe no seu bolso" é da frente I2.
import { exigirUsuario } from '@/lib/sessao'

export const metadata = { title: 'Início' }

export default async function Inicio() {
  const { usuario } = await exigirUsuario('/inicio')
  return (
    <main className="mx-auto max-w-[var(--width-content)] px-6 py-24">
      <h1 className="text-[length:var(--text-title)] font-medium">
        Olá, {usuario.nome || usuario.email}
      </h1>
      <p className="text-text-muted mt-4" data-papel={usuario.papel}>
        Sessão ativa ({usuario.papel}). O feed entra na fatia 2.
      </p>
    </main>
  )
}
