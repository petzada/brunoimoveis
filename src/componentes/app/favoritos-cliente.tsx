'use client'
// Seleção dos favoritos para comparar (mockup fatia4 F1 e F3): marcar de 2 a 4; o 5º mostra o
// aviso "Dá para comparar até 4 por vez". O botão fixo no pé abre /comparar com os marcados.
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { MAXIMO_NA_COMPARACAO } from '@shared/contratos/favoritos'
import { cx } from './classes'
import { Icone } from './icone'

export interface ItemSelecionavel {
  imovelId: string
  titulo: string
  encerrado: boolean
  conteudo: React.ReactNode
}

export function ListaDeFavoritos({
  itens,
  perfilId,
}: {
  itens: ItemSelecionavel[]
  perfilId: string
}) {
  const [marcados, setMarcados] = useState<string[]>([])
  const [aviso, setAviso] = useState(false)

  useEffect(() => {
    if (!aviso) return
    const t = setTimeout(() => setAviso(false), 2600)
    return () => clearTimeout(t)
  }, [aviso])

  function alternar(id: string) {
    setMarcados((atuais) => {
      if (atuais.includes(id)) return atuais.filter((x) => x !== id)
      if (atuais.length >= MAXIMO_NA_COMPARACAO) {
        setAviso(true)
        return atuais
      }
      return [...atuais, id]
    })
  }

  const href = `/comparar?ids=${marcados.join(',')}&perfil=${perfilId}`
  return (
    <>
      {itens.map((item) => {
        const ligado = marcados.includes(item.imovelId)
        return (
          <div key={item.imovelId} style={{ display: 'grid', gap: 8 }}>
            <div className="fav-item">
              <div>{item.conteudo}</div>
              <button
                type="button"
                className={cx('marcar', ligado && 'is-on')}
                role="checkbox"
                aria-checked={ligado}
                aria-label={`Comparar ${item.titulo}`}
                disabled={item.encerrado}
                style={item.encerrado ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
                onClick={() => alternar(item.imovelId)}
              >
                {ligado ? <Icone nome="check" /> : null}
              </button>
            </div>
          </div>
        )
      })}
      {aviso ? (
        <div className="toast-pos" style={{ bottom: 148 }} role="status">
          <span className="toast">Dá para comparar até {MAXIMO_NA_COMPARACAO} por vez</span>
        </div>
      ) : null}
      {marcados.length >= 2 ? (
        <div className="rodape-comparar">
          <Link
            className="btn btn-primary btn-block"
            href={href}
            style={{ boxShadow: 'var(--shadow)' }}
          >
            <Icone nome="colunas" />
            Comparar {marcados.length} imóveis
          </Link>
        </div>
      ) : null}
    </>
  )
}
