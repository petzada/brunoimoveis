// Placeholder técnico do T0 para testar o login local (link mágico pelo simulador). A tela de
// verdade (Google + link mágico + estados de convite) é da frente I1, a partir do mockup aprovado.
import { FormularioProvisorio } from './formulario-provisorio'

export const metadata = { title: 'Entrar' }

export default async function Entrar({
  searchParams,
}: {
  searchParams: Promise<{ volta?: string; error?: string }>
}) {
  const { volta, error } = await searchParams
  return (
    <main className="mx-auto max-w-[var(--width-content)] px-6 py-24">
      <h1 className="text-[length:var(--text-title)] font-medium">Entrar</h1>
      {error ? <p className="text-danger-text mt-4">Não foi possível entrar ({error}).</p> : null}
      <FormularioProvisorio volta={volta} />
    </main>
  )
}
