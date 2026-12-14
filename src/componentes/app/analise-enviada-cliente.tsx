'use client'
// Peças do cliente da ficha do edital enviado (F8): recarregar enquanto lê e "Apagar agora".
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/componentes/ui/dialog'
import { Icone } from './icone'

/** Enquanto o motor lê, a página se atualiza sozinha (o servidor diz a etapa a cada vez). */
export function AtualizarEnquantoLe({ intervaloMs = 5000 }: { intervaloMs?: number }) {
  const router = useRouter()
  useEffect(() => {
    const t = setInterval(() => router.refresh(), intervaloMs)
    return () => clearInterval(t)
  }, [router, intervaloMs])
  return null
}

export function ApagarAnalise({
  analiseId,
  comoLink = false,
}: {
  analiseId: string
  comoLink?: boolean
}) {
  const router = useRouter()
  const [aberto, setAberto] = useState(false)
  const [apagando, setApagando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function apagar() {
    setApagando(true)
    setErro(null)
    try {
      const resposta = await fetch(`/api/analises/${analiseId}`, { method: 'DELETE' })
      if (!resposta.ok) {
        const corpo = (await resposta.json().catch(() => ({}))) as { erro?: string }
        throw new Error(corpo.erro ?? 'Não conseguimos apagar.')
      }
      router.push('/analisar')
      router.refresh()
    } catch (e) {
      setErro(
        e instanceof Error && e.message !== 'Failed to fetch'
          ? `${e.message} Tente de novo.`
          : 'Parece que a conexão caiu. Tente de novo.',
      )
      setApagando(false)
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      {comoLink ? (
        <button type="button" className="link-botao" onClick={() => setAberto(true)}>
          Apagar agora
        </button>
      ) : (
        <button
          type="button"
          className="redondo cinza"
          aria-label="Apagar esta análise"
          onClick={() => setAberto(true)}
        >
          <Icone nome="lixo" />
        </button>
      )}
      <DialogContent showCloseButton={false} className="app dialogo gap-0 border-0 p-6">
        <DialogTitle className="text-[20px] font-semibold">Apagar esta análise?</DialogTitle>
        <DialogDescription className="small muted" style={{ marginTop: 8 }}>
          Apagamos o arquivo, a leitura e as perguntas que você fez sobre ele. Não dá para desfazer.
        </DialogDescription>
        {erro ? (
          <p className="erro" role="alert" style={{ marginTop: 12 }}>
            <Icone nome="alerta" />
            {erro}
          </p>
        ) : null}
        <div style={{ display: 'grid', gap: 8, marginTop: 20 }}>
          <button
            type="button"
            className="btn btn-danger btn-block"
            disabled={apagando}
            onClick={apagar}
          >
            {apagando ? 'Apagando…' : 'Apagar análise'}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => setAberto(false)}
          >
            Cancelar
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
