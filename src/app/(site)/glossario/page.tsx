// /glossario (público, F7): lista A–Z, busca sem acento e estado "sem resultado" (mockup aprovado
// fatia5 › "Glossário"). Só termos publicados (camada de dados `glossarioPublico`). A busca é um
// formulário GET (`?q=`): funciona sem JavaScript e o resultado fica no endereço.
import { BookOpen, Search, X } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { EMAIL_DE_CONTATO } from '@shared/contratos/legal'
import { ambiente } from '@/lib/ambiente'
import { MolduraDoSite } from '@/componentes/site/moldura'
import t from '@/componentes/site/texto.module.css'
import {
  buscarNoGlossario,
  indiceAlfabetico,
  termosParecidos,
} from '@/componentes/site/textos/glossario'
import { glossarioPublico } from '@/componentes/site/textos/glossario-dados'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Glossário do leilão',
  description: 'Os termos de leilão de imóveis explicados em português simples.',
}

const ICONE = { strokeWidth: 1.75, 'aria-hidden': true } as const

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

export default async function Glossario({ searchParams }: Props) {
  const parametros = await searchParams
  const consulta = (typeof parametros.q === 'string' ? parametros.q : '').trim().slice(0, 80)
  const termos = await glossarioPublico(ambiente().DB)
  const indice = indiceAlfabetico(termos)
  const resultado = consulta ? buscarNoGlossario(termos, consulta) : null
  const parecidos = resultado && resultado.length === 0 ? termosParecidos(termos, consulta) : []
  const sugestao = `mailto:${EMAIL_DE_CONTATO}?subject=${encodeURIComponent(
    `Sugestão para o glossário: ${consulta}`,
  )}`

  const letras = (
    <nav className={t.letras} aria-label="Letras do glossário">
      {indice.map(({ letra, termos: daLetra }) =>
        daLetra.length > 0 && !resultado ? (
          <a key={letra} href={`#letra-${letra}`}>
            {letra}
          </a>
        ) : daLetra.length > 0 ? (
          <Link key={letra} href={`/glossario#letra-${letra}`}>
            {letra}
          </Link>
        ) : (
          <span key={letra} aria-hidden>
            {letra}
          </span>
        ),
      )}
    </nav>
  )

  return (
    <MolduraDoSite atual="/glossario">
      <main className={t.corpo}>
        <aside className={t.sumarioDesk} aria-label="Índice">
          <span className={t.sumarioRotulo}>Letras</span>
          <div className={t.letrasDesk}>{letras}</div>
        </aside>
        <div className={`${t.texto} ${t.grade}`}>
          <div>
            <h1>Glossário do leilão</h1>
            <p className={t.meta}>
              {termos.length} {termos.length === 1 ? 'termo explicado' : 'termos explicados'} em
              português simples.
            </p>
          </div>
          <form className={t.busca} role="search" action="/glossario" method="get">
            <Search {...ICONE} width={18} height={18} />
            <label htmlFor="busca-glossario" className="sr-only">
              Buscar termo
            </label>
            <input
              id="busca-glossario"
              name="q"
              type="search"
              placeholder="Buscar termo"
              defaultValue={consulta}
              maxLength={80}
              autoComplete="off"
            />
            {consulta ? (
              <Link href="/glossario" aria-label="Limpar a busca">
                <X {...ICONE} width={18} height={18} />
              </Link>
            ) : null}
          </form>
          <div className={t.recolhidoLetras}>{letras}</div>

          {resultado ? (
            resultado.length > 0 ? (
              <section aria-label={`Resultados para "${consulta}"`}>
                <p className={t.meta} role="status">
                  {resultado.length} {resultado.length === 1 ? 'resultado' : 'resultados'} para
                  &quot;{consulta}&quot;
                </p>
                {resultado.map((termo) => (
                  <Link key={termo.chave} href={`/glossario/${termo.chave}`} className={t.verbete}>
                    <strong>{termo.termo}</strong>
                    <p>{termo.curto}</p>
                  </Link>
                ))}
              </section>
            ) : (
              <div className={t.vazio} role="status">
                <div className={t.vazioIlu}>
                  <BookOpen {...ICONE} width={28} height={28} />
                </div>
                <h2>Ainda não temos &quot;{consulta}&quot;</h2>
                {parecidos.length > 0 ? (
                  <p className={t.meta}>
                    Parecidos:{' '}
                    {parecidos.map((termo, i) => (
                      <span key={termo.chave}>
                        {i > 0 ? ' · ' : ''}
                        <Link href={`/glossario/${termo.chave}`}>{termo.termo}</Link>
                      </span>
                    ))}
                  </p>
                ) : null}
                <a href={sugestao}>Sugerir este termo</a>
              </div>
            )
          ) : termos.length === 0 ? (
            <div className={t.vazio} role="status">
              <div className={t.vazioIlu}>
                <BookOpen {...ICONE} width={28} height={28} />
              </div>
              <h2>O glossário ainda está sendo escrito</h2>
              <p className={t.meta}>Volte em breve.</p>
            </div>
          ) : (
            indice
              .filter(({ termos: daLetra }) => daLetra.length > 0)
              .map(({ letra, termos: daLetra }) => (
                <section
                  key={letra}
                  id={`letra-${letra}`}
                  className={t.grupoLetra}
                  aria-labelledby={`titulo-${letra}`}
                >
                  <h2 id={`titulo-${letra}`}>{letra}</h2>
                  {daLetra.map((termo) => (
                    <Link
                      key={termo.chave}
                      href={`/glossario/${termo.chave}`}
                      className={t.verbete}
                    >
                      <strong>{termo.termo}</strong>
                      <p>{termo.curto}</p>
                    </Link>
                  ))}
                </section>
              ))
          )}
        </div>
      </main>
    </MolduraDoSite>
  )
}
