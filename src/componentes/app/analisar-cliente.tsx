'use client'
// Envio do edital (F8; mockup aprovado fatia4, U1, U2 e U5): escolher ou soltar o PDF, ou colar o
// link. O servidor confere tudo de novo (tamanho, magic number, link seguro); aqui só se poupa a
// pessoa de esperar o envio para saber que o arquivo é grande demais ou não é PDF.
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import {
  CAMPO_DA_DECLARACAO,
  CAMPO_DO_ARQUIVO,
  linkDeEditalSeguro,
  TAMANHO_MAXIMO_DO_UPLOAD,
  type UploadAceito,
} from '@shared/contratos/upload'
import type { ErroDaApi } from '@shared/contratos/respostas'
import { cx } from './classes'
import { Icone } from './icone'

type ErroDoArquivo = { titulo: string; texto: string } | null

function megas(bytes: number): string {
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024)} MB`
}

export function EnviarEdital({ esgotada }: { esgotada: boolean }) {
  const router = useRouter()
  const entrada = useRef<HTMLInputElement>(null)
  const [arrastando, setArrastando] = useState(false)
  const [erroArquivo, setErroArquivo] = useState<ErroDoArquivo>(null)
  const [link, setLink] = useState('')
  const [erroLink, setErroLink] = useState<string | null>(null)
  const [declarou, setDeclarou] = useState(false)
  const [erroDeclaracao, setErroDeclaracao] = useState(false)
  const [enviando, setEnviando] = useState<string | null>(null)
  const [erroGeral, setErroGeral] = useState<string | null>(null)

  async function aceito(resposta: Response) {
    if (resposta.ok) {
      const { analiseId } = (await resposta.json()) as UploadAceito
      router.push(`/analises/${analiseId}`)
      return true
    }
    const erro = (await resposta.json().catch(() => ({}))) as Partial<ErroDaApi>
    const mensagem = erro.erro ?? 'Não conseguimos receber o edital agora. Tente de novo.'
    if (erro.codigo === 'arquivo_grande' || erro.codigo === 'arquivo_invalido') {
      setErroArquivo({ titulo: 'Não deu para usar este arquivo', texto: mensagem })
    } else if (erro.codigo === 'link_invalido' || erro.codigo === 'link_inacessivel') {
      setErroLink(
        `Não conseguimos abrir este link: ${mensagem.charAt(0).toLowerCase()}${mensagem.slice(1)} Baixe o PDF e envie o arquivo.`,
      )
    } else if (erro.codigo === 'sem_declaracao') {
      setErroDeclaracao(true)
    } else {
      setErroGeral(mensagem)
    }
    return false
  }

  function conferirDeclaracao(): boolean {
    if (declarou) return true
    setErroDeclaracao(true)
    return false
  }

  async function enviarArquivo(arquivo: File) {
    setErroArquivo(null)
    setErroGeral(null)
    if (arquivo.size > TAMANHO_MAXIMO_DO_UPLOAD) {
      setErroArquivo({
        titulo: `Este arquivo tem ${megas(arquivo.size)}`,
        texto: 'O limite é 30 MB. Tente o PDF só do edital, sem anexos de fotos, ou mande o link.',
      })
      return
    }
    const cabeca = new Uint8Array(await arquivo.slice(0, 5).arrayBuffer())
    const ehPdf = [0x25, 0x50, 0x44, 0x46, 0x2d].every((b, i) => cabeca[i] === b)
    if (!ehPdf) {
      setErroArquivo({ titulo: `"${arquivo.name}" não é PDF`, texto: 'Só lemos editais em PDF.' })
      return
    }
    if (!conferirDeclaracao()) return
    setEnviando(arquivo.name)
    try {
      const corpo = new FormData()
      corpo.set(CAMPO_DO_ARQUIVO, arquivo)
      corpo.set(CAMPO_DA_DECLARACAO, 'true')
      if (!(await aceito(await fetch('/api/uploads', { method: 'POST', body: corpo })))) {
        setEnviando(null)
      }
    } catch {
      setEnviando(null)
      setErroGeral('A conexão caiu durante o envio. Tente de novo.')
    }
  }

  async function enviarLink(e: React.FormEvent) {
    e.preventDefault()
    setErroLink(null)
    setErroGeral(null)
    if (!linkDeEditalSeguro(link)) {
      setErroLink('Use um link https de um site público.')
      return
    }
    if (!conferirDeclaracao()) return
    setEnviando(link)
    try {
      const resposta = await fetch('/api/uploads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ link: link.trim(), [CAMPO_DA_DECLARACAO]: true }),
      })
      if (!(await aceito(resposta))) setEnviando(null)
    } catch {
      setEnviando(null)
      setErroGeral('A conexão caiu durante o envio. Tente de novo.')
    }
  }

  const bloqueado = esgotada || enviando !== null
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div
        className={cx('soltar', arrastando && 'is-arrastando', erroArquivo && 'is-erro')}
        style={{ padding: '24px 16px', position: 'relative' }}
        onDragOver={(e) => {
          e.preventDefault()
          if (!bloqueado) setArrastando(true)
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => {
          e.preventDefault()
          setArrastando(false)
          const arquivo = e.dataTransfer.files[0]
          if (arquivo && !bloqueado) void enviarArquivo(arquivo)
        }}
        data-testid="soltar"
      >
        {erroArquivo ? (
          <>
            <Icone nome="alerta" />
            <strong role="alert">{erroArquivo.titulo}</strong>
            <p className="caption">{erroArquivo.texto}</p>
          </>
        ) : (
          <>
            <span className="vazio-ilu" style={{ width: 56, height: 56 }}>
              <Icone nome="upload" />
            </span>
            <strong>{arrastando ? 'Solte o PDF aqui' : 'Escolher o PDF do edital'}</strong>
            <p className="caption muted">
              {enviando ? `Enviando ${enviando}…` : 'Só PDF, até 30 MB.'}
            </p>
          </>
        )}
        <input
          ref={entrada}
          type="file"
          accept="application/pdf,.pdf"
          aria-label="Escolher o PDF do edital"
          disabled={bloqueado}
          onChange={(e) => {
            const arquivo = e.target.files?.[0]
            e.target.value = ''
            if (arquivo) void enviarArquivo(arquivo)
          }}
        />
        <button
          type="button"
          className={cx('btn btn-block', erroArquivo ? 'btn-secondary' : 'btn-primary')}
          disabled={bloqueado}
          onClick={() => entrada.current?.click()}
        >
          {erroArquivo ? 'Escolher outro arquivo' : 'Escolher arquivo'}
        </button>
      </div>

      <form className="campo" onSubmit={enviarLink} noValidate>
        <label htmlFor="link-edital">Ou cole o link do edital</label>
        <div className={cx('entrada', erroLink && 'is-erro')}>
          <Icone nome="link" />
          <input
            id="link-edital"
            type="url"
            inputMode="url"
            placeholder="https://…"
            value={link}
            disabled={bloqueado}
            onChange={(e) => {
              setLink(e.target.value)
              setErroLink(null)
            }}
            aria-invalid={!!erroLink}
            aria-describedby={erroLink ? 'erro-link' : undefined}
            style={{
              flex: 1,
              border: 0,
              outline: 'none',
              background: 'transparent',
              font: 'inherit',
            }}
          />
          {link.trim() ? (
            <button type="submit" className="btn btn-primary btn-sm" disabled={bloqueado}>
              Analisar
            </button>
          ) : null}
        </div>
        {erroLink ? (
          <p className="erro" id="erro-link" role="alert">
            <Icone nome="alerta" />
            {erroLink}
          </p>
        ) : null}
      </form>

      <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <input
          type="checkbox"
          checked={declarou}
          onChange={(e) => {
            setDeclarou(e.target.checked)
            setErroDeclaracao(false)
          }}
          style={{ marginTop: 3 }}
        />
        <span>
          Declaro que posso usar este edital. O que você envia, só você vê; apagamos 90 dias depois
          do envio.
        </span>
      </label>
      {erroDeclaracao ? (
        <p className="erro" role="alert">
          <Icone nome="alerta" />
          Confirme que você pode usar este edital.
        </p>
      ) : null}
      {erroGeral ? (
        <p className="erro" role="alert">
          <Icone nome="alerta" />
          {erroGeral}
        </p>
      ) : null}
    </div>
  )
}
