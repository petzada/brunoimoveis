'use client'
// Erro numa tela do app: mensagem simples e "Tentar de novo" (o detalhe vai para o log do servidor).
import Link from 'next/link'
import { Icone } from '@/componentes/app/icone'

export default function ErroDoApp({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="tela-centro" role="alert">
      <div className="vazio-ilu">
        <Icone nome="alerta" />
      </div>
      <h1 style={{ fontSize: 24, lineHeight: '30px' }}>Algo deu errado aqui</h1>
      <p>Não conseguimos carregar esta tela. Seus dados estão salvos; tente de novo.</p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary" onClick={reset}>
          Tentar de novo
        </button>
        <Link href="/inicio" className="btn btn-secondary">
          Ir para o início
        </Link>
      </div>
    </main>
  )
}
