'use client'
// Convites e lista de espera (mockup fatia5 › Convites · 3 selecionados): a lista em ordem de inscrição
// (D30), seleção e "Convidar N"; "Convidar por e-mail" para quem não está na lista. Mais de um e-mail
// por vez é convite em massa: só o fundador (a rota também confere). `convidar()` não repete convite.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { MAXIMO_DE_CONVITES_POR_PEDIDO, type InscricaoNaLista } from '@shared/contratos/painel'
import { cx } from '@/componentes/app/classes'
import { dataCompleta, diaMes } from '@/componentes/app/formato'
import { Icone } from '@/componentes/app/icone'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/componentes/ui/dialog'
import { chamarPainel } from './api'

type Resultado = { email: string; conviteId: string; jaConvidado: boolean }

function resumoDoEnvio(resultados: Resultado[]): string {
  const novos = resultados.filter((r) => !r.jaConvidado).length
  const repetidos = resultados.length - novos
  const partes = [novos === 1 ? '1 convite enviado' : `${novos} convites enviados`]
  if (repetidos > 0) {
    partes.push(
      repetidos === 1
        ? '1 e-mail já tinha convite (não mandamos de novo)'
        : `${repetidos} e-mails já tinham convite (não mandamos de novo)`,
    )
  }
  return `${partes.join('; ')}. O e-mail sai pela fila em alguns minutos.`
}

const SITUACAO: Record<InscricaoNaLista['situacao'], { classe: string; texto: string }> = {
  aguardando: { classe: 'parado', texto: 'Esperando' },
  convidado: { classe: 'atencao', texto: 'Convidado' },
  cadastrado: { classe: 'ok', texto: 'Entrou' },
}

export function ListaDeEspera({
  inscricoes,
  fundador,
}: {
  inscricoes: InscricaoNaLista[]
  fundador: boolean
}) {
  const router = useRouter()
  const [selecionados, setSelecionados] = useState<string[]>([])
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const limite = fundador ? MAXIMO_DE_CONVITES_POR_PEDIDO : 1
  const aguardando = inscricoes.filter((i) => i.situacao === 'aguardando')

  function alternar(email: string) {
    setAviso(null)
    setErro(null)
    setSelecionados((atuais) =>
      atuais.includes(email)
        ? atuais.filter((e) => e !== email)
        : atuais.length >= limite
          ? fundador
            ? atuais
            : [email]
          : [...atuais, email],
    )
  }

  async function convidar() {
    setEnviando(true)
    setErro(null)
    const resposta = await chamarPainel<{ resultados: Resultado[] }>(
      '/api/interno/convites',
      'POST',
      {
        emails: selecionados,
      },
    )
    setEnviando(false)
    if (!resposta.ok) {
      setErro(resposta.erro)
      return
    }
    setAviso(resumoDoEnvio(resposta.dados.resultados))
    setSelecionados([])
    router.refresh()
  }

  return (
    <>
      {aviso ? (
        <div className="aviso a-ok" role="status">
          <Icone nome="check" />
          <div>{aviso}</div>
        </div>
      ) : null}
      {erro ? (
        <div className="aviso a-risco" role="alert">
          <Icone nome="alerta" />
          <div>
            <strong>O convite não saiu</strong>
            {erro}
          </div>
        </div>
      ) : null}
      <div className="int-bloco">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 8,
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <span className="small">
            <b style={{ fontWeight: 600 }}>
              {selecionados.length === 1 ? '1 selecionado' : `${selecionados.length} selecionados`}
            </b>{' '}
            · mais antigos primeiro
            {!fundador ? ' · um por vez (convite em massa é do fundador)' : ''}
          </span>
          <span style={{ display: 'flex', gap: 8 }}>
            {fundador && aguardando.length > 0 ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelecionados(aguardando.slice(0, limite).map((i) => i.email))}
              >
                Selecionar os {Math.min(limite, aguardando.length)} mais antigos
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={selecionados.length === 0 || enviando}
              onClick={convidar}
            >
              {enviando
                ? 'Convidando…'
                : selecionados.length > 1
                  ? `Convidar ${selecionados.length}`
                  : 'Convidar'}
            </button>
          </span>
        </div>
        {inscricoes.length === 0 ? (
          <p className="small muted">Ninguém na lista de espera ainda.</p>
        ) : (
          <div className="rolagem">
            <table className="tabela densa">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <span className="sr-only">Selecionar</span>
                  </th>
                  <th>E-mail</th>
                  <th>Entrou na lista</th>
                  <th>Aceite LGPD</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {inscricoes.map((inscricao) => {
                  const sel = selecionados.includes(inscricao.email)
                  const situacao = SITUACAO[inscricao.situacao]
                  return (
                    <tr key={inscricao.id} className={cx(sel && 'is-sel')}>
                      <td>
                        {inscricao.situacao === 'aguardando' ? (
                          <input
                            type="checkbox"
                            checked={sel}
                            onChange={() => alternar(inscricao.email)}
                            aria-label={`Selecionar ${inscricao.email}`}
                            style={{ width: 18, height: 18, accentColor: 'var(--color-primary)' }}
                          />
                        ) : null}
                      </td>
                      <td>{inscricao.email}</td>
                      <td className="sem-quebra">{dataCompleta(inscricao.criadoEm)}</td>
                      <td className="sem-quebra">
                        {inscricao.aceiteVersao} · {diaMes(inscricao.criadoEm)}
                      </td>
                      <td>
                        <span className={cx('estado', situacao.classe)}>
                          {situacao.texto}
                          {inscricao.situacao === 'convidado' && inscricao.convidadoEm
                            ? ` em ${diaMes(inscricao.convidadoEm)}`
                            : ''}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  )
}

/** "Convidar por e-mail": um e-mail (especialista) ou vários, um por linha (fundador). */
export function ConvidarPorEmail({ fundador }: { fundador: boolean }) {
  const router = useRouter()
  const [aberto, setAberto] = useState(false)
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const emails = [
    ...new Set(
      texto
        .split(/[\s,;]+/)
        .map((e) => e.trim())
        .filter(Boolean),
    ),
  ]

  async function enviar() {
    if (emails.length === 0) {
      setErro('Digite um e-mail.')
      return
    }
    if (!fundador && emails.length > 1) {
      setErro('Um e-mail por vez. Convite em massa é do fundador.')
      return
    }
    setEnviando(true)
    setErro(null)
    const resposta = await chamarPainel<{ resultados: Resultado[] }>(
      '/api/interno/convites',
      'POST',
      {
        emails,
      },
    )
    setEnviando(false)
    if (!resposta.ok) {
      setErro(resposta.erro)
      return
    }
    setAviso(resumoDoEnvio(resposta.dados.resultados))
    setTexto('')
    setAberto(false)
    router.refresh()
  }

  return (
    <>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={() => {
          setErro(null)
          setAberto(true)
        }}
      >
        <Icone nome="mais" />
        Convidar por e-mail
      </button>
      {aviso ? (
        <span className="caption" role="status" style={{ color: 'var(--color-success-text)' }}>
          {aviso}
        </span>
      ) : null}
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent showCloseButton={false} className="app dialogo gap-0 border-0 p-6">
          <DialogTitle className="text-[20px] font-semibold">Convidar por e-mail</DialogTitle>
          <DialogDescription className="small muted" style={{ marginTop: 8 }}>
            {fundador
              ? `Um e-mail por linha (até ${MAXIMO_DE_CONVITES_POR_PEDIDO}). Quem já tem convite não recebe outro.`
              : 'Um e-mail por vez. Quem já tem convite não recebe outro.'}
          </DialogDescription>
          <div className="campo" style={{ marginTop: 14 }}>
            <label htmlFor="emails-convite" className="sr-only">
              E-mails
            </label>
            <div className={cx('entrada', erro && 'is-erro')}>
              {fundador ? (
                <textarea
                  id="emails-convite"
                  value={texto}
                  onChange={(evento) => setTexto(evento.target.value)}
                  placeholder="nome@exemplo.com"
                />
              ) : (
                <input
                  id="emails-convite"
                  type="email"
                  value={texto}
                  onChange={(evento) => setTexto(evento.target.value)}
                  placeholder="nome@exemplo.com"
                />
              )}
            </div>
            {erro ? (
              <span className="erro" role="alert">
                {erro}
              </span>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAberto(false)}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={enviando}
              onClick={enviar}
            >
              {enviando
                ? 'Convidando…'
                : emails.length > 1
                  ? `Convidar ${emails.length}`
                  : 'Convidar'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
