// Área logada: só com sessão (as rotas de API e as ações de servidor têm a própria guarda).
// O contêiner `.app` liga os estilos dos mockups aprovados (src/componentes/app/app.css).
import { exigirUsuario } from '@/lib/sessao'
import '@/componentes/app/app.css'

export default async function LayoutDoApp({ children }: { children: React.ReactNode }) {
  await exigirUsuario('/inicio')
  return <div className="app flex min-h-dvh flex-col">{children}</div>
}
