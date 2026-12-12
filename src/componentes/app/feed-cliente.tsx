'use client'
// Partes do feed que rodam no navegador: lembrar o perfil escolhido, atualizar enquanto o motor
// calcula, carregar mais cards, a busca por bairro, a troca de perfil e o aviso de exclusão cancelada.
import { cx } from './classes'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useId, useState, useTransition } from 'react'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/componentes/ui/sheet'
import { CardImovel } from './card-imovel'
import { COOKIE_AVISO_EXCLUSAO, COOKIE_PERFIL, gravarCookie } from './constantes'
import { Icone } from './icone'
import { Aviso } from './pecas'
import type { CardDoFeed } from './servidor/feed'

/** Grava o perfil ativo no cookie (a página chegou com `?perfil=`). */
export function LembrarPerfil({ perfilId }: { perfilId: string }) {
  useEffect(() => {
    gravarCookie(COOKIE_PERFIL, perfilId)
  }, [perfilId])
  return null
}

/** Recarrega os dados do servidor a cada `intervaloMs` até `limiteMs` (motor calculando). */
export function AutoAtualizar({
  intervaloMs = 3_000,
  limiteMs = 60_000,
}: {
  intervaloMs?: number
  limiteMs?: number
}) {
  const router = useRouter()
  useEffect(() => {
    const inicio = Date.now()
    const id = setInterval(() => {
      if (Date.now() - inicio > limiteMs) clearInterval(id)
      else router.refresh()
    }, intervaloMs)
    return () => clearInterval(id)
  }, [router, intervaloMs, limiteMs])
  return null
}

/** "Carregar mais" e o fim da lista (mockup: "Você viu os 23 que cabem" + "Ver os 11 apertados"). */
export function MaisImoveis({
  consulta,
  proximoCursor,
  perfilId,
  fim,
}: {
  /** Query string do feed sem o cursor (`perfil=…&resultado=…`). */
  consulta: string
  proximoCursor: number | null
  perfilId: string
  fim: React.ReactNode
}) {
  const [extras, setExtras] = useState<CardDoFeed[]>([])
  const [cursor, setCursor] = useState(proximoCursor)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState(false)

  // Filtros novos (outra consulta): recomeça do que o servidor mandou.
  const [consultaAtual, setConsultaAtual] = useState(consulta)
  if (consultaAtual !== consulta) {
    setConsultaAtual(consulta)
    setExtras([])
    setCursor(proximoCursor)
  }

  async function carregar() {
    if (cursor === null) return
    setCarregando(true)
    setErro(false)
    try {
      const resposta = await fetch(`/api/feed?${consulta}&cursor=${cursor}`)
      if (!resposta.ok) throw new Error(String(resposta.status))
      const feed = (await resposta.json()) as { itens: CardDoFeed[]; proximoCursor: number | null }
      setExtras((atuais) => [...atuais, ...feed.itens])
      setCursor(feed.proximoCursor)
    } catch {
      setErro(true)
    } finally {
      setCarregando(false)
    }
  }

  return (
    <>
      {extras.length > 0 && (
        <div className="lista">
          {extras.map((card) => (
            <CardImovel key={card.id} card={card} perfilId={perfilId} />
          ))}
        </div>
      )}
      {erro && (
        <Aviso tipo="risco" icone="alerta" titulo="Não carregou" papel="alert">
          Parece que a conexão caiu. Tente de novo.
        </Aviso>
      )}
      {cursor !== null ? (
        <div className="mais">
          <button
            type="button"
            className={cx('btn btn-secondary', carregando && 'is-loading')}
            onClick={carregar}
            disabled={carregando}
            aria-busy={carregando}
          >
            Carregar mais
          </button>
        </div>
      ) : (
        fim
      )}
    </>
  )
}

/** Busca por bairro ou endereço (vai para a URL, o servidor filtra). */
export function BuscaDoFeed({ valorInicial }: { valorInicial: string }) {
  const router = useRouter()
  const caminho = usePathname()
  const parametros = useSearchParams()
  const [termo, setTermo] = useState(valorInicial)
  const [pendente, iniciar] = useTransition()
  const id = useId()

  function aplicar(valor: string) {
    const novos = new URLSearchParams(parametros.toString())
    novos.delete('cursor')
    if (valor.trim()) novos.set('busca', valor.trim())
    else novos.delete('busca')
    iniciar(() => router.push(`${caminho}?${novos.toString()}`))
  }

  return (
    <form
      role="search"
      className="busca"
      aria-busy={pendente}
      onSubmit={(evento) => {
        evento.preventDefault()
        aplicar(termo)
      }}
    >
      <Icone nome="busca" />
      <label htmlFor={id} className="sr-only">
        Buscar bairro
      </label>
      <input
        id={id}
        type="search"
        value={termo}
        placeholder="Buscar bairro"
        autoComplete="off"
        enterKeyHint="search"
        onChange={(evento) => setTermo(evento.target.value)}
      />
      {termo && (
        <button
          type="button"
          className="redondo"
          style={{ width: 32, height: 32, boxShadow: 'none' }}
          aria-label="Limpar a busca"
          onClick={() => {
            setTermo('')
            aplicar('')
          }}
        >
          <Icone nome="x" pequeno />
        </button>
      )}
    </form>
  )
}

export interface PerfilDaLista {
  id: string
  nome: string
  resumo: string
}

/** Folha de baixo com os perfis: trocar, editar e criar (até o limite do plano). */
export function TrocaDePerfil({
  perfis,
  ativoId,
  limite,
}: {
  perfis: PerfilDaLista[]
  ativoId: string
  limite: number
}) {
  const router = useRouter()
  const [aberta, setAberta] = useState(false)
  const podeCriar = perfis.length < limite

  function escolher(id: string) {
    gravarCookie(COOKIE_PERFIL, id)
    setAberta(false)
    router.push(`/inicio?perfil=${id}`)
  }

  return (
    <Sheet open={aberta} onOpenChange={setAberta}>
      <button type="button" className="botao-link" onClick={() => setAberta(true)}>
        {perfis.length > 1 ? 'Trocar perfil' : 'Perfis'}
      </button>
      <SheetContent
        side="bottom"
        className="app folha mx-auto w-full max-w-[560px] gap-0 border-0 bg-[var(--color-surface)]"
      >
        <SheetTitle className="mb-1 text-[17px] font-semibold">Seus perfis</SheetTitle>
        <SheetDescription className="caption muted mb-3">
          Cada perfil tem a sua conta do que cabe.{' '}
          {limite > 1 ? `Seu plano permite ${limite}.` : 'Seu plano permite 1.'}
        </SheetDescription>
        <div role="radiogroup" aria-label="Perfil ativo">
          {perfis.map((perfil) => (
            <button
              key={perfil.id}
              type="button"
              role="radio"
              aria-checked={perfil.id === ativoId}
              className={cx('opcao', perfil.id === ativoId && 'is-sel')}
              onClick={() => escolher(perfil.id)}
            >
              <div className="opcao-texto">
                <strong>{perfil.nome}</strong>
                <span>{perfil.resumo}</span>
              </div>
              <i className="radio" aria-hidden="true" />
            </button>
          ))}
        </div>
        <div className="mt-4 grid gap-2">
          <Link className="btn btn-secondary btn-block" href={`/comecar?perfil=${ativoId}`}>
            <Icone nome="lapis" />
            Editar o perfil ativo
          </Link>
          {podeCriar ? (
            <Link className="btn btn-ghost btn-block" href="/comecar?novo=1">
              Criar outro perfil
            </Link>
          ) : (
            <p className="caption muted centro">
              Você já usa {perfis.length} de {limite} {limite === 1 ? 'perfil' : 'perfis'} do seu
              plano.
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** "A exclusão da sua conta foi cancelada" (notificacoes.md §3.7), até a pessoa dizer "Entendi". */
export function AvisoExclusaoCancelada({ canceladaEm }: { canceladaEm: string }) {
  const [visivel, setVisivel] = useState(true)
  if (!visivel) return null
  return (
    <div className="aviso a-ok" role="status">
      <Icone nome="escudo" />
      <div>
        <strong>Sua conta não será mais apagada</strong>
        Você entrou de novo antes do prazo, então cancelamos a exclusão. Seus perfis e ajustes
        continuam aqui.{' '}
        <button
          type="button"
          className="botao-link"
          onClick={() => {
            gravarCookie(COOKIE_AVISO_EXCLUSAO, canceladaEm)
            setVisivel(false)
          }}
        >
          Entendi
        </button>
      </div>
    </div>
  )
}
