'use client'
// Sumário das páginas de texto: à esquerda no computador (marca a seção que está na tela) e
// recolhido no topo no celular (mockup aprovado fatia5 › "Páginas de texto").
import { ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import t from './texto.module.css'

export interface ItemDoIndice {
  ancora: string
  titulo: string
  nivel: 2 | 3
}

export function SumarioDesk({ itens, rotulo }: { itens: ItemDoIndice[]; rotulo: string }) {
  const [atual, setAtual] = useState<string | null>(itens[0]?.ancora ?? null)
  useEffect(() => {
    const alvos = itens
      .map((item) => document.getElementById(item.ancora))
      .filter((el): el is HTMLElement => el !== null)
    if (alvos.length === 0 || typeof IntersectionObserver === 'undefined') return
    const observador = new IntersectionObserver(
      (entradas) => {
        const visivel = entradas
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (visivel) setAtual(visivel.target.id)
      },
      { rootMargin: '0px 0px -70% 0px' },
    )
    alvos.forEach((alvo) => observador.observe(alvo))
    return () => observador.disconnect()
  }, [itens])
  return (
    <nav className={`${t.sumario} ${t.sumarioDesk}`} aria-label={rotulo}>
      <span className={t.sumarioRotulo}>{rotulo}</span>
      {itens.map((item) => (
        <a
          key={item.ancora}
          href={`#${item.ancora}`}
          className={item.nivel === 3 ? t.nivel3 : undefined}
          aria-current={atual === item.ancora ? 'true' : undefined}
        >
          {item.titulo}
        </a>
      ))}
    </nav>
  )
}

export function SumarioRecolhido({ itens, rotulo }: { itens: ItemDoIndice[]; rotulo: string }) {
  const [aberto, setAberto] = useState(false)
  return (
    <details
      className={t.recolhido}
      open={aberto}
      onToggle={(e) => setAberto((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary>
        <span>
          {rotulo} · {itens.length} {itens.length === 1 ? 'seção' : 'seções'}
        </span>
        <ChevronDown width={18} height={18} strokeWidth={1.75} aria-hidden />
      </summary>
      <nav aria-label={rotulo}>
        {itens.map((item) => (
          <a
            key={item.ancora}
            href={`#${item.ancora}`}
            className={item.nivel === 3 ? t.nivel3 : undefined}
            onClick={() => setAberto(false)}
          >
            {item.titulo}
          </a>
        ))}
      </nav>
    </details>
  )
}
