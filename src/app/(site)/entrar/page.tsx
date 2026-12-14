// /entrar (frente I1; mockup aprovado docs/telas/fatia1-acesso.html): link mágico e Google, com os
// estados de convite. Quem já tem sessão vai direto para o destino.
import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { estadoInicialEntrar } from '@/componentes/site/entrar-estado'
import { TelaEntrar } from '@/componentes/site/tela-entrar'
import { ambiente } from '@/lib/ambiente'
import { destinoSeguro, sessaoAtual } from '@/lib/sessao'

export const metadata: Metadata = { title: 'Entrar' }

type Parametro = string | string[] | undefined
const um = (valor: Parametro) => (Array.isArray(valor) ? valor[0] : valor)

export default async function Entrar({
  searchParams,
}: {
  searchParams: Promise<Record<string, Parametro>>
}) {
  const parametros = await searchParams
  const volta = destinoSeguro(um(parametros.volta))
  if (await sessaoAtual()) redirect(volta)
  const inicial = estadoInicialEntrar({ error: um(parametros.error), via: um(parametros.via) })
  // O botão do Google só aparece com o provedor configurado (o beta abre só com link mágico).
  const env = ambiente()
  const comGoogle = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)
  return (
    <TelaEntrar
      key={JSON.stringify(inicial)}
      volta={volta}
      inicial={inicial}
      comGoogle={comGoogle}
    />
  )
}
