// Logo provisório, só texto (DESIGN.md, marca: o nome sai depois, D23).
import Link from 'next/link'
import s from './site.module.css'

export function Logo({ comLink = true }: { comLink?: boolean }) {
  const conteudo = (
    <>
      <i aria-hidden />
      leilões
    </>
  )
  return comLink ? (
    <Link href="/" className={s.logo} aria-label="leilões, página inicial">
      {conteudo}
    </Link>
  ) : (
    <span className={s.logo}>{conteudo}</span>
  )
}
