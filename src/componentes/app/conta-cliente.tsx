'use client'
// Partes interativas de /conta (mockup aprovado fatia5 › Conta): alertas (canal e frequência), sair
// e a confirmação de apagar a conta. Falam com `/api/conta` (PUT e DELETE) e com o Better Auth.
import { useRouter } from 'next/navigation'
import { useId, useState, useTransition } from 'react'
import {
  CONFIRMACAO_DE_APAGAR,
  type FrequenciaDeAlerta,
  type PreferenciasDeAlerta,
} from '@shared/contratos/notificacoes'
import { cx } from './classes'
import { diaEHora } from './formato'
import { Icone } from './icone'

const FREQUENCIAS: { valor: FrequenciaDeAlerta; rotulo: string; texto?: string }[] = [
  { valor: 'imediato', rotulo: 'Na hora', texto: 'Até 5 imóveis por e-mail, juntados em 15 min' },
  { valor: 'diario', rotulo: 'Resumo diário, 8h' },
  { valor: 'semanal', rotulo: 'Resumo semanal, segunda 8h' },
]

async function lerErro(resposta: Response, padrao: string): Promise<string> {
  const corpo = (await resposta.json().catch(() => ({}))) as { erro?: string }
  return corpo.erro ?? padrao
}

/** Interruptor acessível (`role="switch"`), com o visual `.interruptor` do mockup. */
export function Interruptor({
  ligado,
  rotulo,
  desligado = false,
  aoMudar,
}: {
  ligado: boolean
  rotulo: string
  desligado?: boolean
  aoMudar?: (ligado: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      aria-label={rotulo}
      disabled={desligado}
      className={cx('interruptor', ligado && 'is-on', desligado && 'is-disabled')}
      onClick={() => aoMudar?.(!ligado)}
    />
  )
}

export function AlertasDaConta({ inicial }: { inicial: PreferenciasDeAlerta }) {
  const router = useRouter()
  const [preferencias, setPreferencias] = useState(inicial)
  const [erro, setErro] = useState<string | null>(null)
  const [, iniciar] = useTransition()
  const idFrequencia = useId()

  async function mudar(mudanca: Partial<Pick<PreferenciasDeAlerta, 'emailLigado' | 'frequencia'>>) {
    const antes = preferencias
    setPreferencias({ ...antes, ...mudanca })
    setErro(null)
    try {
      const resposta = await fetch('/api/conta', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferencias: mudanca }),
      })
      if (!resposta.ok) throw new Error(await lerErro(resposta, 'Não conseguimos salvar.'))
      iniciar(() => router.refresh())
    } catch (e) {
      setPreferencias(antes)
      setErro(
        e instanceof Error && e.message !== 'Failed to fetch'
          ? `${e.message} Tente de novo.`
          : 'Parece que a conexão caiu. Tente de novo.',
      )
    }
  }

  return (
    <>
      {!preferencias.emailLigado ? (
        <div className="aviso a-neutro" role="status">
          <Icone nome="sino" />
          <div>
            <strong>Você está sem alertas por e-mail</strong>
            Seus perfis e favoritos continuam aqui.{' '}
            <button
              type="button"
              className="link-botao"
              onClick={() => mudar({ emailLigado: true })}
            >
              Religar alertas por e-mail
            </button>
          </div>
        </div>
      ) : null}
      <h2 className="small rotulo-secao">Alertas</h2>
      <div className="card cartao-linhas">
        <div className="linha-ajuste">
          <div>
            <strong>Por e-mail</strong>
            <span>Imóveis novos que cabem e mudanças nos favoritos</span>
          </div>
          <Interruptor
            ligado={preferencias.emailLigado}
            rotulo="Alertas por e-mail"
            aoMudar={(ligado) => mudar({ emailLigado: ligado })}
          />
        </div>
        <div className="linha-ajuste">
          <div>
            <strong>Por WhatsApp</strong>
            <span>Em breve</span>
          </div>
          <Interruptor ligado={false} rotulo="Alertas por WhatsApp (em breve)" desligado />
        </div>
      </div>
      <h2 className="small rotulo-secao" id={idFrequencia}>
        Com que frequência
      </h2>
      <div role="radiogroup" aria-labelledby={idFrequencia} className="opcoes-compactas">
        {FREQUENCIAS.map((f) => (
          <button
            key={f.valor}
            type="button"
            role="radio"
            aria-checked={preferencias.frequencia === f.valor}
            className={cx('opcao', preferencias.frequencia === f.valor && 'is-sel')}
            disabled={!preferencias.emailLigado}
            onClick={() => mudar({ frequencia: f.valor })}
          >
            <div>
              <strong>{f.rotulo}</strong>
              {f.texto ? <span>{f.texto}</span> : null}
            </div>
            <i className="radio" aria-hidden="true" />
          </button>
        ))}
      </div>
      {erro ? (
        <p className="erro" role="alert">
          <Icone nome="alerta" />
          {erro}
        </p>
      ) : null}
    </>
  )
}

export function BotaoSair() {
  const router = useRouter()
  const [saindo, setSaindo] = useState(false)
  async function sair() {
    setSaindo(true)
    await fetch('/api/auth/sign-out', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    }).catch(() => undefined)
    router.replace('/')
    router.refresh()
  }
  return (
    <button type="button" className="btn btn-secondary btn-block" onClick={sair} disabled={saindo}>
      <Icone nome="sair" />
      {saindo ? 'Saindo…' : 'Sair'}
    </button>
  )
}

/** Confirmação de apagar a conta: digitar APAGAR libera o botão; depois, a tela "marcada". */
export function ConfirmarApagarConta({ children }: { children?: React.ReactNode }) {
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [apagarEm, setApagarEm] = useState<string | null>(null)
  const idCampo = useId()
  const confere = texto.trim().toUpperCase() === CONFIRMACAO_DE_APAGAR

  async function apagar() {
    if (!confere) return
    setEnviando(true)
    setErro(null)
    try {
      const resposta = await fetch('/api/conta', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmacao: texto }),
      })
      if (!resposta.ok)
        throw new Error(await lerErro(resposta, 'Não conseguimos pedir a exclusão.'))
      const corpo = (await resposta.json()) as { apagarEm: string }
      setApagarEm(corpo.apagarEm)
    } catch (e) {
      setErro(
        e instanceof Error && e.message !== 'Failed to fetch'
          ? `${e.message} Tente de novo.`
          : 'Parece que a conexão caiu. Tente de novo.',
      )
    } finally {
      setEnviando(false)
    }
  }

  if (apagarEm) {
    return (
      <div className="tela-centro" role="status">
        <div className="vazio-ilu vazio-perigo">
          <Icone nome="lixo" />
        </div>
        <h2>Sua conta será apagada em {diaEHora(apagarEm)}</h2>
        <p className="small">
          Você saiu do app. Se mudar de ideia até lá, é só entrar de novo: a exclusão é cancelada.
        </p>
        <a className="btn btn-secondary" href="/entrar">
          Cancelar a exclusão
        </a>
      </div>
    )
  }

  return (
    <>
      {children}
      <div className="campo">
        <label htmlFor={idCampo}>Para confirmar, digite {CONFIRMACAO_DE_APAGAR}</label>
        <input
          id={idCampo}
          className="entrada"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
      </div>
      {erro ? (
        <p className="erro" role="alert">
          <Icone nome="alerta" />
          {erro}
        </p>
      ) : null}
      <div className="rodape-fixo rodape-duplo">
        <button
          type="button"
          className="btn btn-danger btn-block"
          disabled={!confere || enviando}
          onClick={apagar}
        >
          {enviando ? 'Pedindo a exclusão…' : 'Apagar minha conta'}
        </button>
        <a className="btn btn-ghost btn-block" href="/conta">
          Cancelar
        </a>
      </div>
    </>
  )
}
