'use client'
// /entrar (interface.md §2; mockup aprovado docs/telas/fatia1-acesso.html): link por e-mail ou
// Google, sem senha. Estados: vazio, link enviado, link expirado, fora do convite, erro do Google
// (e as falhas de rede, servidor e excesso de tentativas no pedido do link).
import { ChevronLeft, CircleAlert, Clock, Lock, Mail } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import {
  entrarComGoogle,
  lembrarUltimoEmail,
  levarEmailParaLista,
  pedirLinkMagico,
  ultimoEmail,
  type RespostaLink,
} from './chamadas'
import { caixaDeEntrada, validarEmail } from './email'
import type { EstadoInicialEntrar } from './entrar-estado'
import { Logo } from './logo'
import s from './site.module.css'

/** Espera antes de poder reenviar o link (o Better Auth aceita 5 pedidos por minuto). */
export const ESPERA_REENVIO_S = 60

type Aviso = { titulo: string; texto: string }

type Estado =
  | { tipo: 'formulario'; aviso?: Aviso; erroCampo?: string }
  | { tipo: 'enviado'; email: string }
  | { tipo: 'expirado'; email: string | null }
  | { tipo: 'sem_convite'; email: string | null }

const AVISO_GOOGLE: Aviso = {
  titulo: 'O Google não completou a entrada',
  texto: 'Pode ter sido cancelado ou a conexão caiu. Tente de novo ou receba um link por e-mail.',
}
const AVISO_LINK: Aviso = {
  titulo: 'Não conseguimos completar a entrada',
  texto: 'Algo falhou ao abrir o link. Peça um novo; ele chega em instantes.',
}

function avisoDaFalha(
  resposta: Exclude<RespostaLink, { tipo: 'enviado' | 'sem_convite' }>,
): Estado {
  switch (resposta.tipo) {
    case 'email_invalido':
      return { tipo: 'formulario', erroCampo: 'Confira o e-mail; ele parece incompleto' }
    case 'muitas_tentativas':
      return {
        tipo: 'formulario',
        aviso: {
          titulo: 'Muitas tentativas seguidas',
          texto: 'Por segurança, espere um minuto e peça o link de novo.',
        },
      }
    case 'sem_rede':
      return {
        tipo: 'formulario',
        aviso: {
          titulo: 'Não conseguimos enviar o link',
          texto: 'Parece que a conexão caiu. Confira a internet e tente de novo.',
        },
      }
    case 'falha_servidor':
      return {
        tipo: 'formulario',
        aviso: {
          titulo: 'Não conseguimos enviar o link',
          texto: 'Algo falhou do nosso lado. Tente de novo em instantes.',
        },
      }
  }
}

function estadoDoInicial(inicial: EstadoInicialEntrar): Estado {
  switch (inicial.tipo) {
    case 'formulario':
      return {
        tipo: 'formulario',
        aviso:
          inicial.aviso === 'google'
            ? AVISO_GOOGLE
            : inicial.aviso === 'link'
              ? AVISO_LINK
              : undefined,
      }
    case 'expirado':
      return { tipo: 'expirado', email: null }
    case 'sem_convite':
      return { tipo: 'sem_convite', email: null }
  }
}

const ICONE = { strokeWidth: 1.75, 'aria-hidden': true } as const

function minutosESegundos(segundos: number): string {
  return `${Math.floor(segundos / 60)}:${String(segundos % 60).padStart(2, '0')}`
}

export function TelaEntrar({
  volta,
  inicial,
  comGoogle = false,
}: {
  /** Caminho interno para onde ir depois de entrar (já conferido no servidor). */
  volta: string
  inicial: EstadoInicialEntrar
  /**
   * Mostra "Continuar com Google" só quando o Google está configurado (`GOOGLE_CLIENT_ID` e
   * `GOOGLE_CLIENT_SECRET`). O beta abre só com o link mágico (decisão do fundador, 14/12/2026).
   */
  comGoogle?: boolean
}) {
  const router = useRouter()
  const [estado, setEstado] = useState<Estado>(() => estadoDoInicial(inicial))
  const [email, setEmail] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [indoAoGoogle, setIndoAoGoogle] = useState(false)
  const [espera, setEspera] = useState(0)
  const [reenviado, setReenviado] = useState(false)
  const titulo = useRef<HTMLHeadingElement>(null)
  const campo = useRef<HTMLInputElement>(null)

  // Os estados que vêm da URL (link vencido, fora do convite pelo link) usam o último e-mail que
  // pediu link neste aparelho; e a URL perde o `?error=` para um recarregar não repetir o erro.
  useEffect(() => {
    const guardado = ultimoEmail()
    if (
      guardado &&
      inicial.tipo !== 'formulario' &&
      !(inicial.tipo === 'sem_convite' && inicial.via === 'google')
    ) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- o localStorage só existe no navegador
      setEstado((atual) =>
        'email' in atual && atual.email === null ? { ...atual, email: guardado } : atual,
      )
    }
    const url = new URL(window.location.href)
    if (url.searchParams.has('error') || url.searchParams.has('via')) {
      url.searchParams.delete('error')
      url.searchParams.delete('error_description')
      url.searchParams.delete('via')
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
    }
  }, [inicial])

  // Ao trocar de tela, o foco vai para o título (o leitor de tela anuncia a mudança). No formulário,
  // o foco fica no campo; avisos são anunciados pelo `role="alert"`.
  useEffect(() => {
    if (estado.tipo !== 'formulario') titulo.current?.focus()
  }, [estado.tipo])

  useEffect(() => {
    if (espera <= 0) return
    const relogio = setTimeout(() => setEspera((s) => s - 1), 1000)
    return () => clearTimeout(relogio)
  }, [espera])

  async function pedirLink(endereco: string): Promise<void> {
    setEnviando(true)
    const resposta = await pedirLinkMagico(endereco, volta)
    setEnviando(false)
    lembrarUltimoEmail(endereco)
    if (resposta.tipo === 'enviado') {
      setEspera(ESPERA_REENVIO_S)
      setReenviado(false)
      setEstado({ tipo: 'enviado', email: endereco })
    } else if (resposta.tipo === 'sem_convite') {
      setEstado({ tipo: 'sem_convite', email: endereco })
    } else {
      setEmail(endereco)
      setEstado(avisoDaFalha(resposta))
    }
  }

  async function enviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (enviando) return
    const validacao = validarEmail(email)
    if (!validacao.ok) {
      setEstado({ tipo: 'formulario', erroCampo: validacao.mensagem })
      campo.current?.focus()
      return
    }
    await pedirLink(validacao.email)
  }

  async function reenviar(endereco: string) {
    const resposta = await pedirLinkMagico(endereco, volta)
    if (resposta.tipo === 'enviado') {
      setEspera(ESPERA_REENVIO_S)
      setReenviado(true)
    } else if (resposta.tipo === 'sem_convite') {
      setEstado({ tipo: 'sem_convite', email: endereco })
    } else {
      setEmail(endereco)
      setEstado(avisoDaFalha(resposta))
    }
  }

  async function google() {
    setIndoAoGoogle(true)
    const resposta = await entrarComGoogle(volta)
    if (resposta.tipo === 'redirecionar') {
      window.location.assign(resposta.url)
      return
    }
    setIndoAoGoogle(false)
    setEstado({ tipo: 'formulario', aviso: AVISO_GOOGLE })
  }

  function outroEmail() {
    setEmail('')
    setEstado({ tipo: 'formulario' })
    requestAnimationFrame(() => campo.current?.focus())
  }

  function irParaLista(endereco: string | null) {
    levarEmailParaLista(endereco)
    router.push('/#lista-espera')
  }

  if (estado.tipo === 'enviado') {
    const caixa = caixaDeEntrada(estado.email)
    return (
      <Moldura>
        <div className={`${s.telaCentro} ${s.entrarCentro}`}>
          <div className={s.vazioIlu}>
            <Mail {...ICONE} strokeWidth={1.5} />
          </div>
          <h1 ref={titulo} tabIndex={-1} className={s.tituloCentro}>
            Confira seu e-mail
          </h1>
          <p role="status">
            Mandamos um link para <b className={s.forte}>{estado.email}</b>. Ele vale por 15
            minutos.
          </p>
          {caixa ? (
            <a
              className={`${s.btn} ${s.btnSecundario} ${s.btnBloco}`}
              href={caixa.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Abrir o {caixa.nome}
            </a>
          ) : null}
          <p className={`${s.small} ${s.muted}`}>
            Não chegou? Veja o spam ou{' '}
            {espera > 0 ? (
              <span>
                reenviar em <span className={s.forte}>{minutosESegundos(espera)}</span>
              </span>
            ) : (
              <button type="button" className={s.link} onClick={() => reenviar(estado.email)}>
                reenviar
              </button>
            )}
          </p>
          {reenviado ? (
            <p className={`${s.small} ${s.muted}`} role="status">
              Mandamos outro link. Use o mais recente.
            </p>
          ) : null}
          <button type="button" className={`${s.small} ${s.link}`} onClick={outroEmail}>
            Usar outro e-mail
          </button>
        </div>
      </Moldura>
    )
  }

  if (estado.tipo === 'expirado') {
    return (
      <Moldura>
        <div className={`${s.telaCentro} ${s.entrarCentro}`}>
          <div className={`${s.vazioIlu} ${s.iluAtencao}`}>
            <Clock {...ICONE} strokeWidth={1.5} />
          </div>
          <h1 ref={titulo} tabIndex={-1} className={s.tituloCentro}>
            Esse link expirou
          </h1>
          <p>
            Por segurança, cada link vale 15 minutos e só funciona uma vez. Mandamos outro na hora.
          </p>
          {estado.email ? (
            <button
              type="button"
              className={`${s.btn} ${s.btnPrimario} ${s.btnBloco} ${s.btnQuebra}`}
              aria-busy={enviando || undefined}
              disabled={enviando}
              onClick={() => estado.email && pedirLink(estado.email)}
            >
              Mandar novo link para {estado.email}
            </button>
          ) : (
            <button
              type="button"
              className={`${s.btn} ${s.btnPrimario} ${s.btnBloco}`}
              onClick={outroEmail}
            >
              Pedir novo link
            </button>
          )}
          {estado.email ? (
            <button type="button" className={`${s.small} ${s.link}`} onClick={outroEmail}>
              Usar outro e-mail
            </button>
          ) : null}
        </div>
      </Moldura>
    )
  }

  if (estado.tipo === 'sem_convite') {
    return (
      <Moldura>
        <div className={`${s.telaCentro} ${s.entrarCentro}`}>
          <div className={s.vazioIlu}>
            <Lock {...ICONE} strokeWidth={1.5} />
          </div>
          <h1 ref={titulo} tabIndex={-1} className={s.tituloCentro}>
            Ainda não abrimos para você
          </h1>
          <p>
            Estamos liberando aos poucos.{' '}
            {estado.email ? (
              <>
                O e-mail <b className={s.forte}>{estado.email}</b> não tem convite ainda, mas já
                pode entrar na lista.
              </>
            ) : (
              <>Essa conta não tem convite ainda, mas já pode entrar na lista.</>
            )}
          </p>
          <button
            type="button"
            className={`${s.btn} ${s.btnPrimario} ${s.btnBloco}`}
            onClick={() => irParaLista(estado.email)}
          >
            Entrar na lista de espera
          </button>
          <button type="button" className={`${s.small} ${s.link}`} onClick={outroEmail}>
            Tenho convite em outro e-mail
          </button>
        </div>
      </Moldura>
    )
  }

  const erroCampo = estado.erroCampo
  return (
    <Moldura voltar>
      <div className={s.entrarCorpo}>
        <Logo />
        <h1 className={s.tituloPasso}>Entrar</h1>
        {estado.aviso ? (
          <div className={`${s.aviso} ${s.avisoRisco}`} role="alert">
            <CircleAlert {...ICONE} />
            <div>
              <strong>{estado.aviso.titulo}</strong>
              {estado.aviso.texto}
            </div>
          </div>
        ) : (
          <p className={s.muted}>Mandamos um link para o seu e-mail. Sem senha para lembrar.</p>
        )}
        <form className={s.entrarForm} onSubmit={enviar} noValidate>
          <div className={s.campo}>
            <label htmlFor="entrar-email">E-mail</label>
            <input
              ref={campo}
              id="entrar-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="voce@email.com"
              className={s.entrada}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                if (erroCampo) setEstado({ tipo: 'formulario', aviso: estado.aviso })
              }}
              aria-invalid={erroCampo ? true : undefined}
              aria-describedby={erroCampo ? 'entrar-erro' : undefined}
            />
            {erroCampo ? (
              <span id="entrar-erro" className={s.erro} role="alert">
                <CircleAlert {...ICONE} width={16} height={16} />
                {erroCampo}
              </span>
            ) : null}
          </div>
          <button
            type="submit"
            className={`${s.btn} ${s.btnPrimario} ${s.btnBloco}`}
            aria-busy={enviando || undefined}
            disabled={enviando}
          >
            Receber link
          </button>
        </form>
        {comGoogle ? (
          <>
            <div className={s.ou}>ou</div>
            <button
              type="button"
              className={`${s.btn} ${s.btnGoogle} ${s.btnBloco}`}
              aria-busy={indoAoGoogle || undefined}
              disabled={indoAoGoogle}
              onClick={google}
            >
              <span className={s.g} aria-hidden />
              {estado.aviso === AVISO_GOOGLE ? 'Tentar Google de novo' : 'Continuar com Google'}
            </button>
          </>
        ) : null}
        {estado.aviso ? null : (
          <p className={`${s.caption} ${s.muted} ${s.centro}`}>
            Ao entrar você aceita os{' '}
            <Link className={s.link} href="/termos">
              termos
            </Link>{' '}
            e a{' '}
            <Link className={s.link} href="/privacidade">
              política de privacidade
            </Link>
            .
          </p>
        )}
      </div>
    </Moldura>
  )
}

function Moldura({ children, voltar = false }: { children: React.ReactNode; voltar?: boolean }) {
  return (
    <div className={s.raiz}>
      <main className={s.entrar}>
        {voltar ? (
          <div className={s.entrarTopo}>
            <Link href="/" className={s.redondo} aria-label="Voltar para o início">
              <ChevronLeft strokeWidth={1.75} aria-hidden />
            </Link>
          </div>
        ) : null}
        {children}
      </main>
    </div>
  )
}
