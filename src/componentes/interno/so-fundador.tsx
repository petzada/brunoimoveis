// Tela do especialista nas áreas só do fundador (mockup fatia5 › Flags · especialista sem permissão).
import Link from 'next/link'
import { Icone } from '@/componentes/app/icone'

export function SoFundador({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div
      className="int-bloco centro"
      style={{ display: 'grid', gap: 12, justifyItems: 'center', padding: '56px 24px' }}
    >
      <div className="vazio-ilu" style={{ width: 80, height: 80 }}>
        <Icone nome="cadeado" />
      </div>
      <h3 style={{ fontSize: 20 }}>{titulo}</h3>
      <p className="small muted" style={{ maxWidth: 380 }}>
        {texto}
      </p>
      <Link className="btn btn-secondary btn-sm" href="/interno">
        Voltar para Saúde
      </Link>
    </div>
  )
}
