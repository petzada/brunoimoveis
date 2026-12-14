// Uma revisão de campo (mockup fatia2 › 4): fila à esquerda, decisão à direita.
import { telaDeRevisoes } from '@/componentes/interno/revisoes-tela'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Revisão' }
export const dynamic = 'force-dynamic'

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const texto = (valor: string | string[] | undefined) => (typeof valor === 'string' ? valor : null)

export default async function Revisao({ params, searchParams }: Props) {
  const { id } = await params
  const sessao = await exigirPapel('especialista', `/interno/revisoes/${id}`)
  const busca = await searchParams
  const pagina = Number(texto(busca.p))
  // Chamada direta (não `<Componente>`): a sessão leva os bindings da Cloudflare, que o React não
  // serializa nas props de depuração.
  return telaDeRevisoes({
    sessao,
    revisaoId: id.slice(0, 64),
    salvo: texto(busca.salvo),
    documento: texto(busca.doc),
    pagina: Number.isInteger(pagina) && pagina > 0 ? pagina : null,
  })
}
