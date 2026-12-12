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
  { rotulo: 'Analisar', rotuloTopo: 'Analisar edital', icone: 'upload', href: null },
  { rotulo: 'Favoritos', rotuloTopo: 'Favoritos', icone: 'coracao', href: null },
  { rotulo: 'Conta', rotuloTopo: 'Conta', icone: 'usuario', href: null },
] as const

/**
 * Topo do app: logo e, no desktop, os 4 destinos em pílula. Analisar, Favoritos e Conta chegam nas
 * fatias 4 e 5: ficam no lugar do mockup, desligados, com "em breve".
 */
export function TopoDoApp({ titulo }: { titulo?: string }) {
  return (
    <header className="topo topo-app">
      <Logo />
      <nav className="nav-topo" aria-label="Principal">
        {DESTINOS.map((destino) =>
          destino.href ? (
            <Link key={destino.rotulo} href={destino.href} className="is-sel" aria-current="page">
              {destino.rotuloTopo}
            </Link>
          ) : (
            <a
              key={destino.rotulo}
              className="is-desligado"
              aria-disabled="true"
              title="Chega em breve"
            >
              {destino.rotuloTopo}
            </a>
          ),
        )}
      </nav>
      {titulo ? <span className="sr-only">{titulo}</span> : <span style={{ width: 40 }} />}
    </header>
  )
}

/** Barra de baixo (celular), com Início ativo. */
export function NavegacaoInferior() {
  return (
    <nav className="nav-inf" aria-label="Principal">
      {DESTINOS.map((destino) =>
        destino.href ? (
          <Link
            key={destino.rotulo}
            href={destino.href}
            className="nav-item is-sel"
            aria-current="page"
          >
            <Icone nome={destino.icone} />
            {destino.rotulo}
          </Link>
        ) : (
          <a
            key={destino.rotulo}
            className="nav-item is-desligado"
            aria-disabled="true"
            title="Chega em breve"
          >
            <Icone nome={destino.icone} />
            {destino.rotulo}
          </a>
        ),
      )}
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
