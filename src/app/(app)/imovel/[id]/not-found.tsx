// Imóvel que não existe (ou saiu do catálogo).
import Link from 'next/link'
import { Icone } from '@/componentes/app/icone'

export default function ImovelNaoEncontrado() {
  return (
    <main className="tela-centro">
      <div className="vazio-ilu">
        <Icone nome="casa" />
      </div>
      <h1 style={{ fontSize: 24, lineHeight: '30px' }}>Não encontramos esse imóvel</h1>
      <p>Ele pode ter saído do catálogo. Veja os que cabem no seu bolso.</p>
      <Link href="/inicio" className="btn btn-primary">
        Ver os imóveis
      </Link>
    </main>
  )
}
