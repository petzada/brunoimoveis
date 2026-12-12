'use client'
// Coração de favoritar (mockup aprovado fatia1-feed-ficha: sobre a foto do card e no topo da ficha).
// Troca na hora e confirma com `POST`/`DELETE /api/favoritos`; se a API recusar (teto do plano,
// imóvel que saiu do catálogo, conexão), volta ao estado anterior e explica num aviso curto.
import { useState } from 'react'
import { toast } from 'sonner'
import type { ErroDaApi } from '@shared/contratos/respostas'
import { cx } from './classes'
import { Icone } from './icone'

export async function pedirFavorito(imovelId: string, favoritar: boolean): Promise<string | null> {
  try {
    const resposta = await fetch(
      favoritar ? '/api/favoritos' : `/api/favoritos?imovelId=${encodeURIComponent(imovelId)}`,
      favoritar
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ imovelId }),
          }
        : { method: 'DELETE' },
    )
    if (resposta.ok) return null
    const corpo = (await resposta.json().catch(() => ({}))) as Partial<ErroDaApi>
    return corpo.erro ?? 'Não conseguimos guardar agora. Tente de novo.'
  } catch {
    return 'Parece que a conexão caiu. Tente de novo.'
  }
}

export function BotaoFavorito({
  imovelId,
  inicial,
  cinza = false,
  className,
}: {
  imovelId: string
  inicial: boolean
  /** Fundo cinza (topo da ficha no desktop), como `.redondo.cinza` do mockup. */
  cinza?: boolean
  className?: string
}) {
  const [favorito, setFavorito] = useState(inicial)
  const [enviando, setEnviando] = useState(false)

  async function alternar(evento: React.MouseEvent) {
    // O card inteiro é um link: o coração não abre a ficha.
    evento.preventDefault()
    evento.stopPropagation()
    if (enviando) return
    const proximo = !favorito
    setFavorito(proximo)
    setEnviando(true)
    const erro = await pedirFavorito(imovelId, proximo)
    setEnviando(false)
    if (erro) {
      setFavorito(!proximo)
      toast(erro)
    }
  }

  return (
    <button
      type="button"
      className={cx('redondo', cinza && 'cinza', favorito && 'is-on', className)}
      aria-pressed={favorito}
      aria-label={favorito ? 'Tirar dos favoritos' : 'Guardar nos favoritos'}
      title={favorito ? 'Tirar dos favoritos' : 'Guardar nos favoritos'}
      onClick={alternar}
      data-testid="favoritar"
    >
      <Icone nome="coracao" />
    </button>
  )
}
