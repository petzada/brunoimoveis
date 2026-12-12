// Landing com lista de espera (frente I1; mockup aprovado docs/telas/fatia1-acesso.html).
// Dinâmica: os números da faixa vêm do banco a cada visita (DESIGN.md: "ao vivo").
import type { Metadata } from 'next'
import { Landing } from '@/componentes/site/landing'
import { numerosDaLanding } from '@/componentes/site/numeros'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: { absolute: 'Imóveis de leilão que cabem no seu bolso' },
  description:
    'Lemos o edital de cada imóvel de leilão em São Paulo, somamos todos os custos e mostramos o que dá para comprar com o seu dinheiro.',
}

export default async function Inicio() {
  return <Landing numeros={await numerosDaLanding()} />
}
