// /privacidade (público): política de privacidade e a avaliação de legítimo interesse (#lia). Textos
// finais em docs/legal/documentos.json; mockup aprovado fatia5 › "Páginas de texto".
import type { Metadata } from 'next'
import { PaginaDoTextoLegal } from '@/componentes/site/pagina-legal'

export const metadata: Metadata = {
  title: 'Política de privacidade',
  description: 'Que dados guardamos, por quê, com quem compartilhamos e como pedir para apagar.',
}

export default function Privacidade() {
  return <PaginaDoTextoLegal pagina="/privacidade" />
}
