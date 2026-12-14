// /termos (público): termos de uso e o aviso sobre a análise automática (#aviso). Textos finais em
// docs/legal/documentos.json; mockup aprovado fatia5 › "Páginas de texto".
import type { Metadata } from 'next'
import { PaginaDoTextoLegal } from '@/componentes/site/pagina-legal'

export const metadata: Metadata = {
  title: 'Termos de uso',
  description: 'Termos de uso do serviço e o aviso sobre a análise automática dos editais.',
}

export default function Termos() {
  return <PaginaDoTextoLegal pagina="/termos" />
}
