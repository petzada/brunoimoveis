// Área logada: só com sessão (as rotas de API e as ações de servidor têm a própria guarda).
import { exigirUsuario } from '@/lib/sessao'

export default async function LayoutDoApp({ children }: { children: React.ReactNode }) {
  await exigirUsuario('/inicio')
  return <>{children}</>
}
