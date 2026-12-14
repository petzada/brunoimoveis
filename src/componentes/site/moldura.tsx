// Moldura das páginas públicas de texto (mockup aprovado fatia5 › "Páginas de texto" e "Glossário"):
// no celular, logo e "Entrar"; no computador, logo, "Como funciona · Glossário · Sobre o robô" e
// "Entrar". O rodapé repete o aviso fixo e os links legais, como na landing.
import Link from 'next/link'
import { Logo } from './logo'
import s from './site.module.css'

export type PaginaDoSite = '/glossario' | '/robo' | '/termos' | '/privacidade'

const NAV: { href: string; rotulo: string; pagina?: PaginaDoSite }[] = [
  { href: '/#como-funciona', rotulo: 'Como funciona' },
  { href: '/glossario', rotulo: 'Glossário', pagina: '/glossario' },
  { href: '/robo', rotulo: 'Sobre o robô', pagina: '/robo' },
]

export const AVISO_DO_RODAPE =
  'Análise automática; não substitui advogado. Confira o edital oficial antes de dar lance.'

export function RodapeDoSite() {
  return (
    <footer className={s.rodape}>
      <Logo />
      <span className={`${s.caption} ${s.muted}`}>{AVISO_DO_RODAPE}</span>
      <span className={`${s.caption} ${s.muted}`}>
        <Link href="/glossario">Glossário</Link> · <Link href="/robo">Sobre o robô</Link> ·{' '}
        <Link href="/termos">Termos</Link> · <Link href="/privacidade">Privacidade</Link>
      </span>
    </footer>
  )
}

export function MolduraDoSite({
  atual,
  children,
}: {
  atual?: PaginaDoSite
  children: React.ReactNode
}) {
  return (
    <div className={s.raiz}>
      <header className={s.topoCelular}>
        <Logo />
        <Link href="/entrar" className={`${s.btn} ${s.btnSecundario} ${s.btnSm}`}>
          Entrar
        </Link>
      </header>
      <header className={s.navDesk}>
        <Logo />
        <nav aria-label="Principal">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.pagina && item.pagina === atual ? 'page' : undefined}
            >
              {item.rotulo}
            </Link>
          ))}
        </nav>
        <div className={s.navAcoes}>
          <Link href="/entrar" className={`${s.btn} ${s.btnSecundario} ${s.btnSm}`}>
            Entrar
          </Link>
        </div>
      </header>
      {children}
      <RodapeDoSite />
    </div>
  )
}
