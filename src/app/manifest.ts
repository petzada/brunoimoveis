import type { MetadataRoute } from 'next'

// Manifesto do PWA (Serwist). Ícones entram com a identidade visual (frente E).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Leilões que cabem no seu bolso',
    short_name: 'Leilões',
    lang: 'pt-BR',
    start_url: '/inicio',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#ffffff',
  }
}
