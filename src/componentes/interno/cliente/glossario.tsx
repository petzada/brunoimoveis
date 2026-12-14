'use client'
// Glossário (mockup fatia5 › Glossário · lista com rascunho): termos com a explicação curta e o
// interruptor "Publicado"; rascunho (da IA ou novo) fica fora do /glossario público até publicar.
// "Novo termo" e "Editar" abrem o formulário com a explicação longa em markdown.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import {
  CHAVE_GLOSSARIO,
  TAMANHO_MAXIMO_DO_TERMO,
  TAMANHO_MAXIMO_DO_TEXTO_MD,
  type TermoGlossario,
} from '@shared/contratos/conteudo'
import { cx } from '@/componentes/app/classes'
import { Icone } from '@/componentes/app/icone'
import { MarkdownCurto } from '@/componentes/app/markdown-curto'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/componentes/ui/dialog'
import { chamarPainel } from './api'

/** "Imissão na posse" → "imissao_na_posse" (a chave do contrato: minúsculas, dígitos e `_`). */
export function chaveDoTermo(termo: string): string {
  return termo
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80)
}

function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

const VAZIO: TermoGlossario = { chave: '', termo: '', curto: '', longoMd: '', publicado: false }

export function ListaDoGlossario({ termos }: { termos: TermoGlossario[] }) {
  const router = useRouter()
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<{ termo: TermoGlossario; novo: boolean } | null>(null)
  const [apagando, setApagando] = useState<TermoGlossario | null>(null)
  const [mudandoChave, setMudandoChave] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const publicados = termos.filter((termo) => termo.publicado).length
  const filtro = semAcento(busca.trim())
  const visiveis = filtro
    ? termos.filter((termo) => semAcento(`${termo.termo} ${termo.curto}`).includes(filtro))
    : termos
  const existentes = new Set(termos.map((termo) => termo.chave))

  async function gravar(termo: TermoGlossario): Promise<boolean> {
    const resposta = await chamarPainel<TermoGlossario>('/api/interno/glossario', 'POST', termo)
    if (!resposta.ok) {
      setErro(resposta.erro)
      return false
    }
    router.refresh()
    return true
  }

  async function alternar(termo: TermoGlossario) {
    setMudandoChave(termo.chave)
    setErro(null)
    const ok = await gravar({ ...termo, publicado: !termo.publicado })
    setMudandoChave(null)
    if (ok) setAviso(`${termo.termo}: ${termo.publicado ? 'voltou a rascunho' : 'publicado'}.`)
  }

  async function salvarFormulario() {
    if (!editando) return
    const termo = editando.termo
    const chave = editando.novo ? chaveDoTermo(termo.termo) : termo.chave
    if (!termo.termo.trim() || !termo.curto.trim() || !termo.longoMd.trim()) {
      setErro('Preencha o termo, a explicação curta e a explicação longa.')
      return
    }
    if (!CHAVE_GLOSSARIO.test(chave)) {
      setErro('O termo precisa ter ao menos uma letra ou número.')
      return
    }
    if (editando.novo && existentes.has(chave)) {
      setErro('Já existe um termo com esse nome. Edite o que já está na lista.')
      return
    }
    setEnviando(true)
    setErro(null)
    const ok = await gravar({ ...termo, chave })
    setEnviando(false)
    if (ok) {
      setEditando(null)
      setAviso(
        `${termo.termo} ${editando.novo ? 'criado' : 'salvo'}${termo.publicado ? ' e publicado' : ' como rascunho'}.`,
      )
    }
  }

  async function apagar() {
    if (!apagando) return
    setEnviando(true)
    const resposta = await chamarPainel<{ apagado: boolean }>(
      `/api/interno/glossario/${apagando.chave}`,
      'DELETE',
    )
    setEnviando(false)
    if (!resposta.ok) {
      setErro(resposta.erro)
      return
    }
    setAviso(`${apagando.termo} apagado.`)
    setApagando(null)
    setEditando(null)
    router.refresh()
  }

  return (
    <>
      <div className="int-cab">
        <div>
          <h2>Glossário</h2>
          <p>
            {publicados} {publicados === 1 ? 'publicado' : 'publicados'} ·{' '}
            {termos.length - publicados}{' '}
            {termos.length - publicados === 1 ? 'rascunho' : 'rascunhos'}
          </p>
        </div>
        <div className="acoes">
          <div className="busca" style={{ width: 240 }}>
            <Icone nome="busca" />
            <input
              type="search"
              aria-label="Buscar termo"
              placeholder="Buscar termo"
              value={busca}
              onChange={(evento) => setBusca(evento.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => {
              setErro(null)
              setEditando({ termo: VAZIO, novo: true })
            }}
          >
            <Icone nome="mais" />
            Novo termo
          </button>
        </div>
      </div>

      {aviso ? (
        <div className="aviso a-ok" role="status">
          <Icone nome="check" />
          <div>{aviso}</div>
        </div>
      ) : null}
      {erro && !editando ? (
        <div className="aviso a-risco" role="alert">
          <Icone nome="alerta" />
          <div>{erro}</div>
        </div>
      ) : null}

      <div className="int-bloco rolagem">
        {visiveis.length === 0 ? (
          <p className="small muted">
            {filtro ? `Nenhum termo com "${busca.trim()}".` : 'Nenhum termo ainda.'}
          </p>
        ) : (
          <table className="tabela densa">
            <thead>
              <tr>
                <th>Termo</th>
                <th>Explicação curta</th>
                <th>Publicado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visiveis.map((termo) => (
                <tr key={termo.chave}>
                  <td>
                    <b>{termo.termo}</b>
                    <span className="sub">
                      <code>{termo.chave}</code>
                    </span>
                  </td>
                  <td className="muted">
                    {termo.publicado ? '' : 'Rascunho · '}
                    {termo.curto.length > 90 ? `${termo.curto.slice(0, 90)}…` : termo.curto}
                  </td>
                  <td>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={termo.publicado}
                      aria-label={`${termo.termo} publicado`}
                      disabled={mudandoChave === termo.chave}
                      className={cx(
                        'interruptor',
                        termo.publicado && 'is-on',
                        mudandoChave === termo.chave && 'is-disabled',
                      )}
                      onClick={() => alternar(termo)}
                    />
                  </td>
                  <td className="acao">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      aria-label={`Editar ${termo.termo}`}
                      onClick={() => {
                        setErro(null)
                        setEditando({ termo, novo: false })
                      }}
                    >
                      Editar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Dialog open={editando !== null} onOpenChange={(aberto) => !aberto && setEditando(null)}>
        <DialogContent
          showCloseButton={false}
          className="app dialogo gap-0 border-0 p-6"
          style={{
            maxWidth: 720,
            width: 'calc(100vw - 32px)',
            maxHeight: '90dvh',
            overflowY: 'auto',
          }}
        >
          <DialogTitle className="text-[20px] font-semibold">
            {editando?.novo ? 'Novo termo' : `Editar ${editando?.termo.termo ?? ''}`}
          </DialogTitle>
          <DialogDescription className="small muted" style={{ marginTop: 6 }}>
            Rascunho não aparece no glossário público nem nas explicações da ficha.
          </DialogDescription>
          {editando ? (
            <div style={{ display: 'grid', gap: 12, marginTop: 16 }}>
              <div className="campo">
                <label htmlFor="termo-nome">Termo</label>
                <div className="entrada">
                  <input
                    id="termo-nome"
                    value={editando.termo.termo}
                    maxLength={TAMANHO_MAXIMO_DO_TERMO}
                    onChange={(evento) =>
                      setEditando({
                        ...editando,
                        termo: { ...editando.termo, termo: evento.target.value },
                      })
                    }
                  />
                </div>
                {editando.novo && editando.termo.termo.trim() ? (
                  <span className="ajuda">
                    Endereço: /glossario/{chaveDoTermo(editando.termo.termo) || '…'}
                  </span>
                ) : null}
              </div>
              <div className="campo">
                <label htmlFor="termo-curto">Explicação curta (aparece ao tocar no termo)</label>
                <div className="entrada">
                  <textarea
                    id="termo-curto"
                    value={editando.termo.curto}
                    maxLength={280}
                    onChange={(evento) =>
                      setEditando({
                        ...editando,
                        termo: { ...editando.termo, curto: evento.target.value },
                      })
                    }
                  />
                </div>
                <span className="ajuda">{editando.termo.curto.length} de 280</span>
              </div>
              <div className="dois" style={{ gap: 12 }}>
                <div className="campo">
                  <label htmlFor="termo-longo">Explicação longa (markdown)</label>
                  <textarea
                    id="termo-longo"
                    className="edit-md"
                    value={editando.termo.longoMd}
                    maxLength={TAMANHO_MAXIMO_DO_TEXTO_MD}
                    onChange={(evento) =>
                      setEditando({
                        ...editando,
                        termo: { ...editando.termo, longoMd: evento.target.value },
                      })
                    }
                  />
                </div>
                <div className="card" style={{ padding: 14, alignSelf: 'start' }}>
                  <p className="caption muted" style={{ fontWeight: 600, marginBottom: 6 }}>
                    Como aparece
                  </p>
                  <div style={{ display: 'grid', gap: 8 }}>
                    <MarkdownCurto md={editando.termo.longoMd} />
                  </div>
                </div>
              </div>
              <div className="linha-ajuste" style={{ padding: 0 }}>
                <div>
                  <strong>Publicado</strong>
                  <span>Aparece em /glossario e nas explicações da ficha</span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={editando.termo.publicado}
                  aria-label="Publicado"
                  className={cx('interruptor', editando.termo.publicado && 'is-on')}
                  onClick={() =>
                    setEditando({
                      ...editando,
                      termo: { ...editando.termo, publicado: !editando.termo.publicado },
                    })
                  }
                />
              </div>
              {erro ? (
                <p className="small" role="alert" style={{ color: 'var(--color-danger-text)' }}>
                  {erro}
                </p>
              ) : null}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                {!editando.novo ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ color: 'var(--color-danger-text)' }}
                    onClick={() => setApagando(editando.termo)}
                  >
                    <Icone nome="lixo" />
                    Apagar
                  </button>
                ) : (
                  <span />
                )}
                <span style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setEditando(null)}
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={enviando}
                    onClick={salvarFormulario}
                  >
                    {enviando ? 'Salvando…' : 'Salvar'}
                  </button>
                </span>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={apagando !== null} onOpenChange={(aberto) => !aberto && setApagando(null)}>
        <DialogContent showCloseButton={false} className="app dialogo gap-0 border-0 p-6">
          <DialogTitle className="text-[20px] font-semibold">Apagar {apagando?.termo}?</DialogTitle>
          <DialogDescription className="small muted" style={{ marginTop: 8 }}>
            O termo sai do glossário e das explicações da ficha. Não dá para desfazer.
          </DialogDescription>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setApagando(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={enviando}
              onClick={apagar}
            >
              Apagar
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
