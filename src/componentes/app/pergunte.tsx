'use client'
// Aba Pergunte (F14; mockup aprovado docs/telas/fatia4-pergunte-upload-comparar.html, estados P1 a
// P5): a conversa sobre um imóvel do catálogo ou sobre um edital enviado. Fala com
// `GET/POST {endpoint}` (contrato em shared/contratos/chat.ts): o GET traz a conversa e a cota; o
// POST responde em NDJSON, com o texto chegando aos poucos e as citações no fim de cada pedaço.
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import {
  lerEventosDoChat,
  TAMANHO_MAXIMO_DA_PERGUNTA,
  type CitacaoDoChat,
  type ConversaDoChat,
  type MensagemDoChat,
} from '@shared/contratos/chat'
import type { CotaDoRecurso, ErroDaApi } from '@shared/contratos/respostas'
import { cx } from './classes'
import { Icone } from './icone'
import { ocultarDadosPessoais } from './mascara'

const SUGESTOES = [
  'Quem paga as dívidas de IPTU?',
  'Posso usar FGTS ou financiar?',
  'Tem alguém morando no imóvel?',
  'Qual é o prazo para pagar depois de ganhar?',
]

/** Nome curto de cada documento citado ("Edital", "Matrícula") e se a página abre no app. */
export interface DocumentoDoChat {
  id: string
  rotulo: string
  podeAbrir: boolean
}

interface Props {
  /** `/api/imoveis/:id/chat` ou `/api/analises/:id/chat`. */
  endpoint: string
  documentos: DocumentoDoChat[]
  /** Endereço da página de um documento (aba Documentos), sem o `doc` e o `p`. */
  baseDaPagina: string
  /** Pergunta vinda de "Perguntar sobre isso" (riscos): fica escrita no campo. */
  perguntaInicial?: string
}

type Estado =
  | { tipo: 'carregando' }
  | { tipo: 'pronto' }
  | { tipo: 'respondendo'; pergunta: string; texto: string; citacoes: CitacaoDoChat[] }
  | { tipo: 'falhou'; pergunta: string; mensagem: string }

function primeiroDoMesQueVem(): string {
  const agora = new Date()
  const mes = agora.getMonth() === 11 ? 1 : agora.getMonth() + 2
  return `01/${String(mes).padStart(2, '0')}`
}

function Citacoes({
  citacoes,
  documentos,
  baseDaPagina,
}: {
  citacoes: CitacaoDoChat[]
  documentos: Map<string, DocumentoDoChat>
  baseDaPagina: string
}) {
  const [aberta, setAberta] = useState<number | null>(null)
  // Uma citação por página: o mesmo trecho pode sustentar mais de um pedaço da resposta.
  const unicas = citacoes.filter(
    (c, i) =>
      citacoes.findIndex((o) => o.documentoId === c.documentoId && o.pagina === c.pagina) === i,
  )
  if (unicas.length === 0) return null
  const atual = aberta !== null ? unicas[aberta] : null
  const docAtual = atual ? documentos.get(atual.documentoId) : undefined
  return (
    <>
      <div className="cits">
        {unicas.map((c, i) => {
          const doc = documentos.get(c.documentoId)
          return (
            <button
              key={`${c.documentoId}-${c.pagina}`}
              type="button"
              className={cx('selo selo-sm s-cit', aberta === i && 'is-aberto')}
              aria-expanded={aberta === i}
              onClick={() => setAberta(aberta === i ? null : i)}
            >
              <Icone nome="doc" />
              {doc?.rotulo ?? 'Documento'} p. {c.pagina}
            </button>
          )
        })}
      </div>
      {atual ? (
        <div className="trecho">
          “…{ocultarDadosPessoais(atual.trecho)}…”
          <div className="trecho-fonte">
            <span>
              {docAtual?.rotulo ?? 'Documento'} · p. {atual.pagina}
            </span>
            {docAtual?.podeAbrir ? (
              <Link
                href={`${baseDaPagina}&doc=${encodeURIComponent(atual.documentoId)}&p=${atual.pagina}#pagina`}
                scroll={false}
              >
                Abrir página {atual.pagina}
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  )
}

function naoInforma(mensagem: { texto: string; citacoes: CitacaoDoChat[] }): boolean {
  return /^\s*(\*\*)?o (edital|documento|a matrícula) não (informa|diz|fala)/i.test(mensagem.texto)
}

function Resposta({
  mensagem,
  documentos,
  baseDaPagina,
}: {
  mensagem: Pick<MensagemDoChat, 'texto' | 'citacoes'>
  documentos: Map<string, DocumentoDoChat>
  baseDaPagina: string
}) {
  const paragrafos = mensagem.texto.split(/\n{2,}/).filter((p) => p.trim())
  return (
    <div className={cx('balao balao-ia', naoInforma(mensagem) && 'nao-informa')}>
      {paragrafos.map((p, i) => (
        <p key={i} style={{ whiteSpace: 'pre-line' }}>
          {p.replaceAll('**', '')}
        </p>
      ))}
      <Citacoes citacoes={mensagem.citacoes} documentos={documentos} baseDaPagina={baseDaPagina} />
    </div>
  )
}

export function Pergunte({ endpoint, documentos, baseDaPagina, perguntaInicial }: Props) {
  const [mensagens, setMensagens] = useState<MensagemDoChat[]>([])
  const [cota, setCota] = useState<CotaDoRecurso | null>(null)
  const [estado, setEstado] = useState<Estado>({ tipo: 'carregando' })
  const [pergunta, setPergunta] = useState(perguntaInicial ?? '')
  const [aviso, setAviso] = useState<string | null>(null)
  const controle = useRef<AbortController | null>(null)
  const fim = useRef<HTMLDivElement>(null)
  const porId = new Map(documentos.map((d) => [d.id, d]))

  useEffect(() => {
    const abortar = new AbortController()
    fetch(endpoint, { signal: abortar.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error(((await r.json().catch(() => ({}))) as ErroDaApi).erro)
        const conversa = (await r.json()) as ConversaDoChat
        setMensagens(conversa.mensagens)
        setCota(conversa.cota)
        setEstado({ tipo: 'pronto' })
      })
      .catch((e: unknown) => {
        if (abortar.signal.aborted) return
        setEstado({ tipo: 'pronto' })
        setAviso(
          e instanceof Error && e.message
            ? e.message
            : 'Não conseguimos abrir a conversa agora. Tente de novo.',
        )
      })
    return () => abortar.abort()
  }, [endpoint])

  useEffect(() => {
    fim.current?.scrollIntoView({ block: 'end' })
  }, [mensagens.length, estado])

  const esgotada = cota !== null && cota.restantes <= 0
  const respondendo = estado.tipo === 'respondendo'

  async function perguntar(texto: string) {
    const limpa = texto.trim()
    if (!limpa || respondendo || esgotada) return
    setAviso(null)
    setPergunta('')
    setEstado({ tipo: 'respondendo', pergunta: limpa, texto: '', citacoes: [] })
    const abortar = new AbortController()
    controle.current = abortar
    try {
      const resposta = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pergunta: limpa }),
        signal: abortar.signal,
      })
      if (!resposta.ok || !resposta.body) {
        const erro = (await resposta.json().catch(() => ({}))) as Partial<ErroDaApi>
        if (erro.cota) setCota(erro.cota)
        if (erro.codigo === 'cota_esgotada') {
          setEstado({ tipo: 'pronto' })
          setPergunta(limpa)
          return
        }
        throw new Error(erro.erro ?? 'Não consegui responder agora.')
      }
      let acumulado = ''
      const citacoes: CitacaoDoChat[] = []
      for await (const evento of lerEventosDoChat(resposta.body)) {
        if (evento.tipo === 'texto') {
          acumulado += evento.texto
          setEstado({
            tipo: 'respondendo',
            pergunta: limpa,
            texto: acumulado,
            citacoes: [...citacoes],
          })
        } else if (evento.tipo === 'citacao') {
          citacoes.push(evento.citacao)
        } else if (evento.tipo === 'fim') {
          setMensagens((atuais) => [...atuais, evento.pergunta, evento.resposta])
          setCota(evento.cota)
          setEstado({ tipo: 'pronto' })
          return
        } else {
          throw new Error(evento.erro)
        }
      }
      throw new Error('A conexão caiu no meio da resposta.')
    } catch (e) {
      if (abortar.signal.aborted) {
        setEstado({ tipo: 'pronto' })
        setPergunta(limpa)
        return
      }
      setEstado({
        tipo: 'falhou',
        pergunta: limpa,
        mensagem:
          e instanceof Error && e.message !== 'Failed to fetch'
            ? e.message
            : 'A conexão caiu no meio da resposta.',
      })
    } finally {
      controle.current = null
    }
  }

  const vazio = mensagens.length === 0 && estado.tipo !== 'respondendo' && estado.tipo !== 'falhou'
  const perto = cota !== null && !esgotada && cota.restantes <= Math.max(5, cota.limite * 0.1)

  return (
    <section className="pergunte" aria-label="Pergunte sobre este imóvel" data-testid="pergunte">
      <div className="conversa" aria-live="polite" aria-busy={respondendo}>
        {estado.tipo === 'carregando' ? (
          <p className="caption muted" role="status">
            Abrindo a conversa…
          </p>
        ) : null}
        {vazio && estado.tipo !== 'carregando' ? (
          <>
            <div style={{ display: 'grid', gap: 8 }}>
              <h3 style={{ fontSize: 22, lineHeight: '28px' }}>Pergunte sobre este imóvel</h3>
              <p className="small muted">
                Respondo só com o edital e a matrícula, e mostro a página de cada resposta.
              </p>
            </div>
            {!esgotada ? (
              <div className="sugs">
                {SUGESTOES.map((s) => (
                  <button key={s} type="button" className="chip" onClick={() => perguntar(s)}>
                    {s}
                  </button>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
        {mensagens.map((m) =>
          m.papel === 'usuario' ? (
            <div key={m.id} className="balao balao-eu">
              {m.texto}
            </div>
          ) : (
            <Resposta key={m.id} mensagem={m} documentos={porId} baseDaPagina={baseDaPagina} />
          ),
        )}
        {estado.tipo === 'respondendo' ? (
          <>
            <div className="balao balao-eu">{estado.pergunta}</div>
            {estado.texto ? (
              <div className="balao balao-ia">
                <p style={{ whiteSpace: 'pre-line' }}>
                  {estado.texto.replaceAll('**', '')}
                  <span className="cursor" aria-hidden="true" />
                </p>
              </div>
            ) : null}
            <p className="caption muted" role="status">
              Lendo o edital…
            </p>
          </>
        ) : null}
        {estado.tipo === 'falhou' ? (
          <>
            <div className="balao balao-eu">{estado.pergunta}</div>
            <div className="aviso a-risco" role="alert">
              <Icone nome="alerta" />
              <div>
                <strong>Não consegui responder agora</strong>
                {estado.mensagem} Esta pergunta não conta na sua cota.{' '}
                <button
                  type="button"
                  className="link-botao"
                  style={{ color: 'inherit' }}
                  onClick={() => perguntar(estado.pergunta)}
                >
                  Tentar de novo
                </button>
              </div>
            </div>
          </>
        ) : null}
        {esgotada && cota ? (
          <div className="card" style={{ padding: 16, display: 'grid', gap: 10 }}>
            <div>
              <p className="cota" style={{ marginBottom: 6 }}>
                <span style={{ color: 'var(--color-warn-text)', fontWeight: 600 }}>
                  {cota.usados} de {cota.limite} perguntas este mês
                </span>
                <span>renova em {primeiroDoMesQueVem()}</span>
              </p>
              <div className="medidor cheio" aria-hidden="true">
                <i style={{ width: '100%' }} />
              </div>
            </div>
            <p className="small">
              Você usou todas as perguntas deste mês. As respostas anteriores continuam aqui, e os
              riscos e custos da ficha seguem abertos.
            </p>
          </div>
        ) : null}
        {aviso ? (
          <p className="erro" role="alert">
            <Icone nome="alerta" />
            {aviso}
          </p>
        ) : null}
        <div ref={fim} />
      </div>
      <div className="pergunte-pe">
        {cota && !esgotada ? (
          <p className="cota">
            <span style={perto ? { color: 'var(--color-warn-text)', fontWeight: 600 } : undefined}>
              {cota.usados} de {cota.limite} perguntas este mês
            </span>
            <span>Não substitui advogado</span>
          </p>
        ) : null}
        <form
          className="compositor"
          style={{ boxShadow: 'none', padding: '8px 0 12px' }}
          onSubmit={(e) => {
            e.preventDefault()
            void perguntar(pergunta)
          }}
        >
          <textarea
            className="busca"
            aria-label="Sua pergunta"
            placeholder={
              esgotada ? `Perguntas voltam em ${primeiroDoMesQueVem()}` : 'Escreva sua pergunta'
            }
            value={pergunta}
            maxLength={TAMANHO_MAXIMO_DA_PERGUNTA}
            rows={1}
            disabled={esgotada || estado.tipo === 'carregando'}
            onChange={(e) => setPergunta(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void perguntar(pergunta)
              }
            }}
          />
          {respondendo ? (
            <button
              type="button"
              className="redondo"
              aria-label="Parar a resposta"
              onClick={() => controle.current?.abort()}
            >
              <Icone nome="x" />
            </button>
          ) : (
            <button
              type="submit"
              className={cx('redondo', (!pergunta.trim() || esgotada) && 'is-disabled')}
              aria-label="Enviar a pergunta"
              disabled={!pergunta.trim() || esgotada}
            >
              <Icone nome="enviar" />
            </button>
          )}
        </form>
      </div>
    </section>
  )
}
