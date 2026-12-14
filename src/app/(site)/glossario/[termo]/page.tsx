// /glossario/[termo] (público, F7): um termo publicado, com a explicação longa e os termos
// relacionados (mockup aprovado fatia5 › "Glossário", termo aberto). Rascunho ou chave inválida → 404.
import { ChevronLeft } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ambiente } from '@/lib/ambiente'
import { Markdown } from '@/componentes/site/markdown'
import { MolduraDoSite } from '@/componentes/site/moldura'
import t from '@/componentes/site/texto.module.css'
import { termosRelacionados } from '@/componentes/site/textos/glossario'
import { glossarioPublico, termoPublico } from '@/componentes/site/textos/glossario-dados'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ termo: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { termo: chave } = await params
  const termo = await termoPublico(ambiente().DB, chave)
  return termo
    ? { title: `${termo.termo} · Glossário`, description: termo.curto }
    : { title: 'Glossário' }
}

export default async function TermoDoGlossario({ params }: Props) {
  const { termo: chave } = await params
  const d1 = ambiente().DB
  const termo = await termoPublico(d1, chave)
  if (!termo) notFound()
  const relacionados = termosRelacionados(termo, await glossarioPublico(d1))
  return (
    <MolduraDoSite atual="/glossario">
      <main className={t.corpo}>
        <aside className={t.sumarioDesk} aria-label="Glossário">
          <Link href="/glossario" className={t.voltar}>
            <ChevronLeft width={18} height={18} strokeWidth={1.75} aria-hidden />
            Todos os termos
          </Link>
        </aside>
        <article className={t.texto}>
          <Link href="/glossario" className={`${t.voltar} ${t.soCelular}`}>
            <ChevronLeft width={18} height={18} strokeWidth={1.75} aria-hidden />
            Glossário
          </Link>
          <h1>{termo.termo}</h1>
          <p>{termo.curto}</p>
          <Markdown md={termo.longoMd} />
          {relacionados.length > 0 ? (
            <p className={`${t.meta} ${t.relacionados}`}>
              Termos relacionados:{' '}
              {relacionados.map((outro, i) => (
                <span key={outro.chave}>
                  {i > 0 ? ' · ' : ''}
                  <Link href={`/glossario/${outro.chave}`}>{outro.termo}</Link>
                </span>
              ))}
            </p>
          ) : null}
        </article>
      </main>
    </MolduraDoSite>
  )
}
