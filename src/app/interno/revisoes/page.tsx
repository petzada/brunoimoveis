// Revisões (mockup fatia2 › 4 e 5b): abre na primeira da fila; sem fila, o estado vazio.
import { telaDeRevisoes } from '@/componentes/interno/revisoes-tela'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Revisões' }
export const dynamic = 'force-dynamic'

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const texto = (valor: string | string[] | undefined) => (typeof valor === 'string' ? valor : null)

function paginaPedida(valor: string | null): number | null {
  const n = Number(valor)
  return Number.isInteger(n) && n > 0 ? n : null
}

export default async function Revisoes({ searchParams }: Props) {
  const sessao = await exigirPapel('especialista', '/interno/revisoes')
  const busca = await searchParams
  // Chamada direta (não `<Componente>`): a sessão leva os bindings da Cloudflare, que o React não
  // serializa nas props de depuração.
  return telaDeRevisoes({
    sessao,
    revisaoId: null,
    salvo: texto(busca.salvo),
    documento: texto(busca.doc),
    pagina: paginaPedida(texto(busca.p)),
  })
}
