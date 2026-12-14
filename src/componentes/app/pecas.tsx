// Peças pequenas das telas do app (mockups docs/telas/fatia1-*.html): selo de resultado, o lugar da
// foto, logo e navegação. Semáforo sempre com cor + ícone + palavra (DESIGN.md › Restrições).
import Link from 'next/link'
import type { ResultadoCompatibilidade } from '@shared/contratos/regras'
import { cx } from './classes'
import { Icone, type NomeDoIcone } from './icone'

const SELOS: Record<
  ResultadoCompatibilidade | 'pendente',
  { classe: string; icone: NomeDoIcone; texto: string }
> = {
  cabe: { classe: 's-cabe', icone: 'check', texto: 'Cabe' },
  apertado: { classe: 's-apertado', icone: 'alerta', texto: 'Apertado' },
  nao_cabe: { classe: 's-naocabe', icone: 'menos', texto: 'Não cabe' },
  pendente: { classe: 's-pendente', icone: 'relogio', texto: 'Analisando' },
}

export function SeloResultado({
  resultado,
  pequeno = false,
  texto,
}: {
  resultado: ResultadoCompatibilidade | 'pendente'
  pequeno?: boolean
  texto?: string
}) {
  const selo = SELOS[resultado]
  return (
    <span className={cx('selo', pequeno && 'selo-sm', selo.classe)}>
      <Icone nome={selo.icone} />
      {texto ?? selo.texto}
    </span>
  )
}

/**
 * No M0 a Caixa não tem foto (D11): no lugar dela, o desenho do mapa do bairro (DESIGN.md, decisão
 * "sem foto, o mapa do bairro no mesmo espaço"). Sem coordenada, o cinza liso com a legenda.
 */
export function LugarDaFoto({
  bairro,
  semCoordenada,
  encerrado = false,
  className = '',
  children,
}: {
  bairro: string | null
  semCoordenada: boolean
  encerrado?: boolean
  className?: string
  children?: React.ReactNode
}) {
  const estilo = encerrado ? { filter: 'grayscale(1)', opacity: 0.6 } : undefined
  if (semCoordenada) {
    return (
      <div
        className={cx('foto', className)}
        style={{ ...estilo, background: 'var(--color-fill-2)' }}
        role="img"
        aria-label="Sem foto e sem endereço exato"
      >
        <span className="foto-legenda">Sem foto e sem endereço exato</span>
        {children}
      </div>
    )
  }
  return (
    <div
      className={cx('foto foto-mapa', className)}
      style={estilo}
      role="img"
      aria-label={`Sem foto. Mapa ilustrativo${bairro ? ` de ${bairro}` : ''}`}
    >
      <span className="foto-legenda">Sem foto{bairro ? ` · ${bairro}` : ''}</span>
      {children}
    </div>
  )
}

export function Logo() {
  return (
    <Link href="/inicio" className="logo" aria-label="leilões, início">
      <i aria-hidden="true" />
      leilões
    </Link>
  )
}

const DESTINOS = [
  { rotulo: 'Início', rotuloTopo: 'Início', icone: 'casa', href: '/inicio' },
  { rotulo: 'Analisar', rotuloTopo: 'Analisar edital', icone: 'upload', href: '/analisar' },
  { rotulo: 'Favoritos', rotuloTopo: 'Favoritos', icone: 'coracao', href: '/favoritos' },
  { rotulo: 'Conta', rotuloTopo: 'Conta', icone: 'usuario', href: '/conta' },
] as const

export type DestinoDoApp = (typeof DESTINOS)[number]['href']

/** Topo do app: logo e, no desktop, os 4 destinos em pílula (o atual marcado). */
export function TopoDoApp({
  titulo,
  atual = '/inicio',
}: {
  titulo?: string
  atual?: DestinoDoApp
}) {
  return (
    <header className="topo topo-app">
      <Logo />
      <nav className="nav-topo" aria-label="Principal">
        {DESTINOS.map((destino) => (
          <Link
            key={destino.rotulo}
            href={destino.href}
            className={cx(destino.href === atual && 'is-sel')}
            aria-current={destino.href === atual ? 'page' : undefined}
          >
            {destino.rotuloTopo}
          </Link>
        ))}
      </nav>
      {titulo ? <span className="sr-only">{titulo}</span> : <span style={{ width: 40 }} />}
    </header>
  )
}

/**
 * Topo de uma tela de dentro (mockup `x-topo`): voltar à esquerda, título no meio e, se houver, uma
 * ação à direita (ex.: apagar o perfil). Sem ação, um espaço do mesmo tamanho mantém o título centrado.
 */
export function TopoDeTela({
  titulo,
  voltar,
  icone = 'esquerda',
  rotuloVoltar = 'Voltar',
  acao,
}: {
  titulo: string
  voltar: string
  icone?: 'esquerda' | 'x'
  rotuloVoltar?: string
  acao?: React.ReactNode
}) {
  return (
    <header className="topo topo-tela">
      <Link href={voltar} className="redondo cinza" aria-label={rotuloVoltar}>
        <Icone nome={icone} />
      </Link>
      <h1 className="titulo-tela">{titulo}</h1>
      {acao ?? <span style={{ width: 40 }} aria-hidden="true" />}
    </header>
  )
}

/** Barra de baixo (celular), com o destino atual marcado. */
export function NavegacaoInferior({ atual = '/inicio' }: { atual?: DestinoDoApp }) {
  return (
    <nav className="nav-inf" aria-label="Principal">
      {DESTINOS.map((destino) => (
        <Link
          key={destino.rotulo}
          href={destino.href}
          className={cx('nav-item', destino.href === atual && 'is-sel')}
          aria-current={destino.href === atual ? 'page' : undefined}
        >
          <Icone nome={destino.icone} />
          {destino.rotulo}
        </Link>
      ))}
    </nav>
  )
}

/** Aviso (info, atenção, risco, ok, neutro), como `.aviso` do mockup. */
export function Aviso({
  tipo,
  icone,
  titulo,
  children,
  papel,
}: {
  tipo: 'info' | 'atencao' | 'risco' | 'ok' | 'neutro'
  icone: NomeDoIcone
  titulo?: string
  children?: React.ReactNode
  papel?: 'status' | 'alert'
}) {
  return (
    <div className={`aviso a-${tipo}`} role={papel}>
      <Icone nome={icone} />
      <div>
        {titulo && <strong>{titulo}</strong>}
        {children}
      </div>
    </div>
  )
}

export const AVISO_LEGAL =
  'Análise automática; não substitui advogado. Confira o edital oficial antes de dar lance.'
