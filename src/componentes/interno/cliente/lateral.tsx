'use client'
// Barra lateral do painel (mockup fatia2: 240 px, destinos em grupos; o número ao lado de "Revisões" é
// a fila). No celular vira um menu no topo. "Flags" só aparece para o fundador.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { cx } from '@/componentes/app/classes'
import { Icone, type NomeDoIcone } from '@/componentes/app/icone'

interface Item {
  rotulo: string
  href: string
  icone: NomeDoIcone
  so?: 'fundador'
}

const GRUPOS: { rotulo: string; itens: Item[] }[] = [
  {
    rotulo: 'Operação',
    itens: [
      { rotulo: 'Saúde', href: '/interno', icone: 'pulso' },
      { rotulo: 'Fila e lotes', href: '/interno/fila', icone: 'camadas' },
      { rotulo: 'Revisões', href: '/interno/revisoes', icone: 'alerta' },
      { rotulo: 'Reprocessar', href: '/interno/reprocessar', icone: 'atualizar' },
    ],
  },
  {
    rotulo: 'Conteúdo',
    itens: [
      { rotulo: 'Premissas', href: '/interno/premissas', icone: 'ajuste' },
      { rotulo: 'Regras de modalidade', href: '/interno/regras', icone: 'livro' },
      { rotulo: 'Glossário', href: '/interno/glossario', icone: 'livro' },
    ],
  },
  {
    rotulo: 'Pessoas',
    itens: [{ rotulo: 'Convites e lista', href: '/interno/convites', icone: 'usuarios' }],
  },
  {
    rotulo: 'Números',
    itens: [
      { rotulo: 'Custos', href: '/interno/custos', icone: 'grafico' },
      { rotulo: 'Métricas', href: '/interno/metricas', icone: 'grafico' },
    ],
  },
  {
    rotulo: 'Só fundador',
    itens: [{ rotulo: 'Flags', href: '/interno/flags', icone: 'bandeira', so: 'fundador' }],
  },
]

function ativo(caminho: string, href: string): boolean {
  return href === '/interno' ? caminho === '/interno' : caminho.startsWith(href)
}

export interface PropsDaLateral {
  papel: 'especialista' | 'fundador'
  nome: string
  email: string
  revisoes: number
  /** Saúde com problema de todo o sistema (mostra "!" no item). */
  alertaNaSaude: boolean
  aguardandoConvite: number
}

function Itens({
  papel,
  revisoes,
  alertaNaSaude,
  aguardandoConvite,
}: Omit<PropsDaLateral, 'nome' | 'email'>) {
  const caminho = usePathname() ?? '/interno'
  return GRUPOS.map((grupo) => {
    const itens = grupo.itens.filter((item) => !item.so || item.so === papel)
    if (itens.length === 0) return null
    return (
      <div
        key={grupo.rotulo}
        role="group"
        aria-label={grupo.rotulo}
        style={{ display: 'contents' }}
      >
        <p className="grupo-rot">{grupo.rotulo}</p>
        {itens.map((item) => {
          const sel = ativo(caminho, item.href)
          const contador =
            item.rotulo === 'Saúde' && alertaNaSaude ? (
              <span className="cont alerta" aria-label="com alerta">
                !
              </span>
            ) : item.rotulo === 'Revisões' && revisoes > 0 ? (
              <span className="cont" aria-label={`${revisoes} esperando`}>
                {revisoes}
              </span>
            ) : item.rotulo === 'Convites e lista' && aguardandoConvite > 0 ? (
              <span className="cont" aria-label={`${aguardandoConvite} na lista`}>
                {aguardandoConvite}
              </span>
            ) : null
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cx('int-item', sel && 'is-sel')}
              aria-current={sel ? 'page' : undefined}
            >
              <Icone nome={item.icone} />
              {item.rotulo}
              {contador}
            </Link>
          )
        })}
      </div>
    )
  })
}

export function LateralDoPainel(props: PropsDaLateral) {
  return (
    <aside className="int-lateral" aria-label="Painel interno">
      <span className="logo">
        <i aria-hidden="true" />
        leilões{' '}
        <span className="caption muted" style={{ fontWeight: 500 }}>
          interno
        </span>
      </span>
      <Itens {...props} />
      <div className="int-quem">
        <b>{props.papel === 'fundador' ? 'Fundador' : 'Especialista'}</b>
        {props.email}
      </div>
    </aside>
  )
}

/** Celular: a barra lateral vira um menu no topo (fecha ao trocar de página). */
export function MenuDoPainel(props: PropsDaLateral) {
  const caminho = usePathname()
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (menu.current) menu.current.open = false
  }, [caminho])
  return (
    <details className="topo-painel" ref={menu}>
      <summary>
        <span className="logo">
          <i aria-hidden="true" />
          interno
        </span>
        <span className="redondo cinza" aria-label="Abrir o menu do painel">
          <Icone nome="lista" />
        </span>
      </summary>
      <nav aria-label="Painel interno">
        <Itens {...props} />
      </nav>
    </details>
  )
}
