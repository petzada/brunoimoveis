'use client'
// Regras de modalidade (mockup fatia5 › Regras de modalidade · editando): texto em markdown à esquerda,
// "como aparece na ficha" à direita, fonte e "Publicar". Quem revisou e quando ficam gravados.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { RegraModalidade } from '@shared/contratos/conteudo'
import { TAMANHO_MAXIMO_DA_CITACAO, TAMANHO_MAXIMO_DO_TEXTO_MD } from '@shared/contratos/conteudo'
import type { Modalidade } from '@shared/contratos/dominio'
import { cx } from '@/componentes/app/classes'
import { nomeDaModalidade } from '@/componentes/app/formato'
import { Icone } from '@/componentes/app/icone'
import { MarkdownCurto } from '@/componentes/app/markdown-curto'
import { chamarPainel } from './api'

export interface RegraDaTela extends RegraModalidade {
  /** "Revisada por Bruno em 10/12/2026" (ou "Ainda não revisada"). */
  revisao: string
}

export function EditorDeRegras({ regras }: { regras: RegraDaTela[] }) {
  const router = useRouter()
  const [modalidade, setModalidade] = useState<Modalidade | null>(regras[0]?.modalidade ?? null)
  const atual = regras.find((regra) => regra.modalidade === modalidade) ?? null
  const [rascunhos, setRascunhos] = useState<Record<string, { textoMd: string; fonte: string }>>({})
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [publicada, setPublicada] = useState<string | null>(null)

  if (!atual) {
    return <p className="small muted">Nenhuma regra de modalidade cadastrada.</p>
  }
  const rascunho = rascunhos[atual.modalidade] ?? {
    textoMd: atual.textoMd,
    fonte: atual.citacaoFonte,
  }
  const mudou = rascunho.textoMd !== atual.textoMd || rascunho.fonte !== atual.citacaoFonte

  function editar(parte: Partial<{ textoMd: string; fonte: string }>) {
    if (!atual) return
    setRascunhos({ ...rascunhos, [atual.modalidade]: { ...rascunho, ...parte } })
    setPublicada(null)
  }

  async function publicar() {
    if (!atual) return
    if (!rascunho.textoMd.trim() || !rascunho.fonte.trim()) {
      setErro('Preencha o texto e a fonte.')
      return
    }
    setEnviando(true)
    setErro(null)
    const resposta = await chamarPainel<RegraModalidade>(
      `/api/interno/regras-modalidade/${atual.modalidade}`,
      'PUT',
      { textoMd: rascunho.textoMd.trim(), citacaoFonte: rascunho.fonte.trim() },
    )
    setEnviando(false)
    if (!resposta.ok) {
      setErro(resposta.erro)
      return
    }
    const { [atual.modalidade]: _publicado, ...resto } = rascunhos
    void _publicado
    setRascunhos(resto)
    setPublicada(`As fichas de ${nomeDaModalidade(atual.modalidade)} já mostram o texto novo.`)
    router.refresh()
  }

  return (
    <div className="int-bloco" style={{ display: 'grid', gap: 14 }}>
      <div className="abas" role="tablist" aria-label="Modalidades">
        {regras.map((regra) => (
          <button
            key={regra.modalidade}
            type="button"
            role="tab"
            aria-selected={regra.modalidade === modalidade}
            className={cx('aba', regra.modalidade === modalidade && 'is-sel')}
            onClick={() => {
              setModalidade(regra.modalidade)
              setErro(null)
              setPublicada(null)
            }}
          >
            {nomeDaModalidade(regra.modalidade)}
            {rascunhos[regra.modalidade] ? ' •' : ''}
          </button>
        ))}
      </div>
      {publicada ? (
        <div className="aviso a-ok" role="status">
          <Icone nome="check" />
          <div>
            <strong>Regra publicada</strong>
            {publicada}
          </div>
        </div>
      ) : null}
      <div className="dois" style={{ gap: 12 }}>
        <div className="campo">
          <label htmlFor="regra-md">Texto (markdown)</label>
          <textarea
            id="regra-md"
            className="edit-md"
            value={rascunho.textoMd}
            maxLength={TAMANHO_MAXIMO_DO_TEXTO_MD}
            onChange={(evento) => editar({ textoMd: evento.target.value })}
          />
        </div>
        <div className="card" style={{ padding: 14, alignSelf: 'start' }} aria-live="polite">
          <p className="caption muted" style={{ fontWeight: 600, marginBottom: 6 }}>
            Como aparece na ficha
          </p>
          <div style={{ display: 'grid', gap: 8 }}>
            <MarkdownCurto md={rascunho.textoMd} />
          </div>
        </div>
      </div>
      <div className="campo">
        <label htmlFor="regra-fonte">Fonte</label>
        <div className="entrada">
          <input
            id="regra-fonte"
            value={rascunho.fonte}
            maxLength={TAMANHO_MAXIMO_DA_CITACAO}
            onChange={(evento) => editar({ fonte: evento.target.value })}
          />
        </div>
      </div>
      {erro ? (
        <p className="small" role="alert" style={{ color: 'var(--color-danger-text)' }}>
          {erro}
        </p>
      ) : null}
      <div
        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
      >
        <span className="caption muted">{atual.revisao}</span>
        <span style={{ display: 'flex', gap: 8 }}>
          {mudou ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                const { [atual.modalidade]: _descartado, ...resto } = rascunhos
                void _descartado
                setRascunhos(resto)
              }}
            >
              Descartar
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={enviando}
            onClick={publicar}
          >
            {enviando ? 'Publicando…' : mudou ? 'Publicar' : 'Confirmar revisão'}
          </button>
        </span>
      </div>
    </div>
  )
}
