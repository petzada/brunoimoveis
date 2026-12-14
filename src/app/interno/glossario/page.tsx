// Glossário (mockup fatia5 › Glossário): todos os termos, com rascunhos.
import { listarGlossario } from '@shared/db/painel'
import { ListaDoGlossario } from '@/componentes/interno/cliente/glossario'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Glossário' }
export const dynamic = 'force-dynamic'

export default async function Glossario() {
  const sessao = await exigirPapel('especialista', '/interno/glossario')
  return <ListaDoGlossario termos={await listarGlossario(sessao.ambiente.DB)} />
}
