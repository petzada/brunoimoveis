'use client'
// Lista de espera da landing (interface.md §2): vazio; e-mail inválido; enviado ("você está na
// lista"); já inscrito ("na lista desde …"); erro de rede. Chama POST /api/lista-espera (frente H).
import { Check, CircleAlert, Info } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { entrarNaLista, retirarEmailParaLista } from './chamadas'
import { validarEmail } from './email'
import { dataCurta, reaisAbreviado } from './formatos'
import { fundo, FOTOS } from './fotos'
import { ID_EMAIL_LISTA, ID_LISTA, useSimulacao } from './simulacao'
import s from './site.module.css'

type Estado =
  | { tipo: 'vazio' }
  | { tipo: 'invalido'; mensagem: string }
  | { tipo: 'enviando' }
  | { tipo: 'enviado'; email: string }
  | { tipo: 'ja_inscrito'; desde: string | null }
  | { tipo: 'falha'; titulo: string; texto: string }

const ICONE = { strokeWidth: 1.75, 'aria-hidden': true } as const

export function ListaEspera() {
  const { valor } = useSimulacao()
  const [email, setEmail] = useState('')
  const [estado, setEstado] = useState<Estado>({ tipo: 'vazio' })
  const tituloResultado = useRef<HTMLHeadingElement>(null)
  const campo = useRef<HTMLInputElement>(null)

  // Quem veio de /entrar ("ainda não abrimos para você") chega com o e-mail já preenchido.
  useEffect(() => {
    const trazido = retirarEmailParaLista()
    if (!trazido) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lido uma vez do sessionStorage, que só existe no navegador
    setEmail(trazido)
    if (window.location.hash === `#${ID_LISTA}`) campo.current?.focus()
  }, [])

  useEffect(() => {
    if (estado.tipo === 'enviado') tituloResultado.current?.focus()
  }, [estado.tipo])

  async function enviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (estado.tipo === 'enviando') return
    const validacao = validarEmail(email)
    if (!validacao.ok) {
      setEstado({ tipo: 'invalido', mensagem: validacao.mensagem })
      campo.current?.focus()
      return
    }
    setEstado({ tipo: 'enviando' })
    const resposta = await entrarNaLista(validacao.email)
    switch (resposta.tipo) {
      case 'criado':
        return setEstado({ tipo: 'enviado', email: validacao.email })
      case 'ja_inscrito':
        return setEstado({ tipo: 'ja_inscrito', desde: resposta.desde })
      case 'email_invalido':
        return setEstado({ tipo: 'invalido', mensagem: 'Confira o e-mail; ele parece incompleto' })
      case 'muitas_tentativas':
        return setEstado({
          tipo: 'falha',
          titulo: 'Muitas tentativas seguidas',
          texto: 'Espere um minuto e tente de novo. Seu e-mail continua aqui.',
        })
      case 'falha_servidor':
        return setEstado({
          tipo: 'falha',
          titulo: 'Não conseguimos enviar',
          texto: 'Algo falhou do nosso lado. Seu e-mail continua aqui; tente de novo.',
        })
      case 'sem_rede':
        return setEstado({
          tipo: 'falha',
          titulo: 'Não conseguimos enviar',
          texto: 'Parece que a conexão caiu. Seu e-mail continua aqui; tente de novo.',
        })
    }
  }

  function outroEmail() {
    setEmail('')
    setEstado({ tipo: 'vazio' })
    requestAnimationFrame(() => campo.current?.focus())
  }

  const valorTexto = reaisAbreviado(valor)

  if (estado.tipo === 'enviado') {
    return (
      <section id={ID_LISTA} className={s.lista} aria-labelledby="lista-titulo" tabIndex={-1}>
        <div className={s.telaCentro} role="status">
          <div className={`${s.vazioIlu} ${s.iluOk}`}>
            <Check {...ICONE} strokeWidth={1.5} />
          </div>
          <h2 id="lista-titulo" ref={tituloResultado} tabIndex={-1}>
            Você está na lista
          </h2>
          <p>
            Mandamos uma confirmação para <b className={s.forte}>{estado.email}</b>. O convite chega
            por lá quando a sua vaga abrir.
          </p>
          <div className={`${s.card} ${s.cartaoEnquanto}`}>
            <p className={s.small}>
              <b>Enquanto isso</b>
            </p>
            <p className={`${s.small} ${s.muted}`} style={{ marginTop: 4 }}>
              Veja no glossário o que é imissão na posse, ITBI e direito de preferência.
            </p>
            <Link
              className={`${s.small} ${s.link}`}
              href="/glossario"
              style={{ display: 'inline-block', marginTop: 8 }}
            >
              Abrir glossário
            </Link>
          </div>
          <button type="button" className={`${s.small} ${s.link}`} onClick={outroEmail}>
            Usar outro e-mail
          </button>
        </div>
      </section>
    )
  }

  const invalido = estado.tipo === 'invalido'
  const enviando = estado.tipo === 'enviando'

  return (
    <section id={ID_LISTA} className={s.lista} aria-labelledby="lista-titulo" tabIndex={-1}>
      <div className={s.pilhaFotos} aria-hidden>
        <span style={fundo(FOTOS.sobradosPin)} />
        <span style={fundo(FOTOS.casaPin)} />
        <span style={fundo(FOTOS.predioTijoloPin)} />
      </div>
      <h2 id="lista-titulo">
        Veja quais imóveis cabem com <span className={s.semQuebra}>{valorTexto}</span>
      </h2>
      <p className={s.muted}>
        Estamos abrindo aos poucos. Deixe seu e-mail e mandamos o convite quando a sua vaga abrir.
      </p>

      <form className={s.listaForm} onSubmit={enviar} noValidate>
        {estado.tipo === 'ja_inscrito' ? (
          <div className={`${s.aviso} ${s.avisoInfo}`} role="status">
            <Info {...ICONE} />
            <div>
              <strong>Esse e-mail já está na lista</strong>
              {estado.desde && dataCurta(estado.desde)
                ? `Na lista desde ${dataCurta(estado.desde)}. `
                : ''}
              Você continua na sua posição. Se já recebeu o convite, é só{' '}
              <Link href="/entrar">entrar</Link>.
            </div>
          </div>
        ) : null}

        <div className={s.listaLinha}>
          <div className={s.campo}>
            <label htmlFor={ID_EMAIL_LISTA} className={s.rotuloLista}>
              Seu e-mail
            </label>
            <input
              ref={campo}
              id={ID_EMAIL_LISTA}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="voce@email.com"
              className={s.entrada}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                if (invalido || estado.tipo === 'ja_inscrito') setEstado({ tipo: 'vazio' })
              }}
              aria-invalid={invalido || undefined}
              aria-describedby={invalido ? 'lista-erro' : 'lista-nota'}
            />
            {invalido ? (
              <span id="lista-erro" className={s.erro} role="alert">
                <CircleAlert {...ICONE} width={16} height={16} />
                {estado.mensagem}
              </span>
            ) : null}
          </div>
          {estado.tipo === 'falha' ? null : (
            <button
              type="submit"
              className={`${s.btn} ${s.btnPrimario} ${s.btnBloco}`}
              aria-busy={enviando || undefined}
              disabled={enviando}
            >
              Entrar na lista
            </button>
          )}
        </div>

        {estado.tipo === 'falha' ? (
          <>
            <div className={`${s.aviso} ${s.avisoRisco}`} role="alert">
              <CircleAlert {...ICONE} />
              <div>
                <strong>{estado.titulo}</strong>
                {estado.texto}
              </div>
            </div>
            <button type="submit" className={`${s.btn} ${s.btnPrimario} ${s.btnBloco}`}>
              Tentar de novo
            </button>
          </>
        ) : null}

        <p id="lista-nota" className={`${s.caption} ${s.muted} ${s.centro}`}>
          Nada de spam. Você sai da lista quando quiser. Ao entrar, você aceita a{' '}
          <Link className={s.link} href="/privacidade">
            política de privacidade
          </Link>
          .
        </p>
      </form>
    </section>
  )
}
