'use client'
// Estado compartilhado da landing: o valor que a pessoa pôs na barra do topo ("quanto você tem")
// aparece no título da lista de espera ("Veja quais imóveis cabem com R$ 50 mil").
import { createContext, useCallback, useContext, useMemo, useState } from 'react'

export const VALOR_INICIAL = 50_000
export const VALOR_MAXIMO = 2_000_000 // onboarding: "por enquanto calculamos até R$ 2 milhões"

export const OBJETIVOS = [
  { valor: 'revenda', rotulo: 'Revender' },
  { valor: 'aluguel', rotulo: 'Alugar' },
  { valor: 'moradia', rotulo: 'Morar' },
] as const

export const REGIOES = [
  { valor: 'toda', rotulo: 'Toda São Paulo' },
  { valor: 'sul', rotulo: 'Zona Sul' },
  { valor: 'leste', rotulo: 'Zona Leste' },
  { valor: 'norte', rotulo: 'Zona Norte' },
  { valor: 'oeste', rotulo: 'Zona Oeste' },
  { valor: 'centro', rotulo: 'Centro' },
] as const

export const ID_LISTA = 'lista-espera'
export const ID_EMAIL_LISTA = 'lista-email'

interface Simulacao {
  /** Valor confirmado em "Ver o que cabe" (reais). */
  valor: number
  confirmar(valor: number): void
}

const Contexto = createContext<Simulacao>({ valor: VALOR_INICIAL, confirmar: () => {} })

export function ProvedorSimulacao({ children }: { children: React.ReactNode }) {
  const [valor, setValor] = useState(VALOR_INICIAL)
  const confirmar = useCallback((novo: number) => setValor(novo), [])
  const simulacao = useMemo(() => ({ valor, confirmar }), [valor, confirmar])
  return <Contexto.Provider value={simulacao}>{children}</Contexto.Provider>
}

export const useSimulacao = () => useContext(Contexto)

/** Leva a pessoa até a lista de espera e põe o cursor no e-mail (respeita "reduzir movimento"). */
export function irParaLista() {
  const secao = document.getElementById(ID_LISTA)
  if (!secao) return
  const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  secao.scrollIntoView({ behavior: reduzir ? 'auto' : 'smooth', block: 'start' })
  const campo = document.getElementById(ID_EMAIL_LISTA)
  if (campo instanceof HTMLInputElement) campo.focus({ preventScroll: true })
  else secao.focus({ preventScroll: true })
}
