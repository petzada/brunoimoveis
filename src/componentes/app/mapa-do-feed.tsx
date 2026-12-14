'use client'
// Carrega o mapa do feed só quando ele aparece: no celular, na vista "Mapa" (o feed abre nela,
// mockup fatia1-feed-ficha); no desktop, sempre (lista ao lado do mapa). Na vista "Lista" do
// celular o MapLibre nem é baixado: a lista nunca depende do mapa.
import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'

const MapaInterativo = dynamic(() => import('./mapa-interativo'), {
  ssr: false,
  loading: () => <div className="mapa-feed foto-mapa" aria-busy="true" />,
})

const DESKTOP = '(min-width: 1024px)'

export function MapaDoFeed(props: {
  perfilId: string
  consulta: string
  estiloUrl: string | null
  rotuloDaFolha: string
  linkDaLista: string
  totalNaAba?: number
  /** A vista "Mapa" do celular está aberta. */
  vistaMapa: boolean
}) {
  const { vistaMapa, ...resto } = props
  const [desktop, setDesktop] = useState<boolean | null>(null)
  useEffect(() => {
    const consulta = window.matchMedia(DESKTOP)
    const mudar = () => setDesktop(consulta.matches)
    mudar()
    consulta.addEventListener('change', mudar)
    return () => consulta.removeEventListener('change', mudar)
  }, [])
  if (desktop === null || (!desktop && !vistaMapa)) {
    return <div className="mapa-feed foto-mapa" aria-hidden="true" />
  }
  return <MapaInterativo {...resto} />
}
