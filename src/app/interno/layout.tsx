// Painel interno (F13): especialista ou fundador (D35). Os demais recebem 404.
import { exigirPapel } from '@/lib/sessao'

export default async function LayoutInterno({ children }: { children: React.ReactNode }) {
  await exigirPapel('especialista', '/interno')
  return <>{children}</>
}
