'use client'
// Onboarding /comecar (F1; mockup docs/telas/fatia1-acesso.html › Onboarding): uma pergunta por
// tela, barra de progresso, voltar sem perder o que já respondeu. Quatro passos (objetivo, dinheiro,
// financiamento, onde) e o fim com quantos imóveis cabem. Também edita um perfil existente.
import { cx } from './classes'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Objetivo } from '@shared/contratos/regras'
import { gravarCookie, COOKIE_PERFIL } from './constantes'
import { imoveis as textoImoveis, lerReais, moeda, nomeDoObjetivo, reaisParaCampo } from './formato'
import { Icone, type NomeDoIcone } from './icone'
import { Aviso } from './pecas'
import {
  CIDADE_COBERTA,
  DINHEIRO_MAXIMO_CENTAVOS,
  MENSAGENS,
  ZONAS_SP,
  type EscolhaFinanciamento,
} from './perfil-entrada'
import type { PerfilNaTela } from './servidor/perfis'

const TOTAL_DE_PASSOS = 4
const CHAVE_RASCUNHO = 'onboarding-rascunho'

interface Respostas {
  objetivo: Objetivo | null
  dinheiro: string
  financiamento: EscolhaFinanciamento | null
  renda: string
  fgts: string
  bairros: string[]
}

const VAZIO: Respostas = {
  objetivo: null,
  dinheiro: '',
  financiamento: null,
  renda: '',
  fgts: '',
  bairros: [],
}

function respostasDoPerfil(perfil: PerfilNaTela): Respostas {
  return {
    objetivo: perfil.objetivo,
    dinheiro: reaisParaCampo(perfil.dinheiroDisponivelCentavos),
    financiamento: perfil.usaFinanciamento ? 'sim' : 'nao',
    renda: perfil.rendaMensalCentavos ? reaisParaCampo(perfil.rendaMensalCentavos) : '',
    fgts: perfil.fgtsCentavos ? reaisParaCampo(perfil.fgtsCentavos) : '',
    bairros: perfil.cidades[0]?.bairros ?? [],
  }
}

/** Erro do valor em reais, ou `null`. */
export function erroDoDinheiro(texto: string): string | null {
  const centavos = lerReais(texto)
  if (!centavos || centavos <= 0) return MENSAGENS.dinheiroZero
  if (centavos > DINHEIRO_MAXIMO_CENTAVOS) return MENSAGENS.dinheiroGrande
  return null
}

/** Mantém o campo com separador de milhar enquanto a pessoa digita (só reais inteiros). */
function formatarDigitado(texto: string): string {
  const digitos = texto
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, 9)
  return digitos ? reaisParaCampo(Number(digitos) * 100) : ''
}

const OBJETIVOS: { valor: Objetivo; icone: NomeDoIcone; titulo: string; texto: string }[] = [
  {
    valor: 'revender',
    icone: 'grafico',
    titulo: 'Revender',
    texto: 'Comprar, reformar e vender com lucro',
  },
  { valor: 'alugar', icone: 'predio', titulo: 'Alugar', texto: 'Ter renda todo mês' },
  { valor: 'morar', icone: 'casa', titulo: 'Morar', texto: 'Pagar menos pela casa própria' },
]

const FINANCIAMENTOS: {
  valor: EscolhaFinanciamento
  icone: NomeDoIcone
  titulo: string
  texto: string
}[] = [
  {
    valor: 'sim',
    icone: 'check',
    titulo: 'Sim, se o leilão aceitar',
    texto: 'Mostramos a entrada e a parcela',
  },
  {
    valor: 'nao',
    icone: 'menos',
    titulo: 'Não, vou pagar à vista',
    texto: 'Contamos só o seu dinheiro',
  },
  {
    valor: 'nao_sei',
    icone: 'info',
    titulo: 'Ainda não sei',
    texto: 'Contamos só o seu dinheiro; dá para mudar depois',
  },
]

const ATALHOS_DE_VALOR = [3_000_000, 5_000_000, 10_000_000, 20_000_000]

function Opcao({
  selecionada,
  icone,
  titulo,
  texto,
  onEscolher,
}: {
  selecionada: boolean
  icone: NomeDoIcone
  titulo: string
  texto: string
  onEscolher: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selecionada}
      className={cx('opcao', selecionada && 'is-sel')}
      onClick={onEscolher}
    >
      <span className="ic">
        <Icone nome={icone} />
      </span>
      <div className="opcao-texto">
        <strong>{titulo}</strong>
        <span>{texto}</span>
      </div>
      <i className="radio" aria-hidden="true" />
    </button>
  )
}

function CampoReais({
  rotulo,
  valor,
  onMudar,
  erro,
  ajuda,
  grande = false,
  rotuloVisivel = true,
}: {
  rotulo: string
  valor: string
  onMudar: (texto: string) => void
  erro?: string | null
  ajuda?: string
  grande?: boolean
  rotuloVisivel?: boolean
}) {
  const id = useId()
  return (
    <div className="campo">
      <label htmlFor={id} className={rotuloVisivel ? undefined : 'sr-only'}>
        {rotulo}
      </label>
      <div className={cx('entrada', grande && 'entrada-grande', erro && 'is-erro')}>
        <span className="pref">R$</span>
        <input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={valor}
          placeholder="0"
          aria-invalid={!!erro}
          aria-describedby={erro ? `${id}-erro` : ajuda ? `${id}-ajuda` : undefined}
          onChange={(evento) => onMudar(formatarDigitado(evento.target.value))}
        />
      </div>
      {erro ? (
        <span className="erro" id={`${id}-erro`} role="alert">
          <Icone nome="alerta" pequeno />
          {erro}
        </span>
      ) : ajuda ? (
        <span className="ajuda" id={`${id}-ajuda`}>
          {ajuda}
        </span>
      ) : null}
    </div>
  )
}

type Fase = { tipo: 'passo'; passo: number } | { tipo: 'pronto'; perfilId: string }

export function Onboarding({
  perfil,
  bairrosDoCatalogo,
  temOutroPerfil,
}: {
  /** Editando um perfil existente. */
  perfil?: PerfilNaTela
  bairrosDoCatalogo: string[]
  temOutroPerfil: boolean
}) {
  const router = useRouter()
  const editando = !!perfil
  const [respostas, setRespostas] = useState<Respostas>(() =>
    perfil ? respostasDoPerfil(perfil) : VAZIO,
  )
  const [fase, setFase] = useState<Fase>({ tipo: 'passo', passo: 1 })
  const [tocouDinheiro, setTocouDinheiro] = useState(editando)
  const [tocouRenda, setTocouRenda] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [erroDoEnvio, setErroDoEnvio] = useState<string | null>(null)
  const tituloRef = useRef<HTMLHeadingElement>(null)

  // Rascunho na sessão do navegador: recarregar a página não perde o que já foi respondido.
  useEffect(() => {
    if (editando) return
    const salvo = sessionStorage.getItem(CHAVE_RASCUNHO)
    if (!salvo) return
    try {
      const lido = JSON.parse(salvo) as { respostas: Respostas; passo: number }
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restaura o rascunho uma vez
      setRespostas({ ...VAZIO, ...lido.respostas })
      setFase({ tipo: 'passo', passo: Math.min(Math.max(lido.passo, 1), TOTAL_DE_PASSOS) })
    } catch {
      sessionStorage.removeItem(CHAVE_RASCUNHO)
    }
  }, [editando])
  useEffect(() => {
    if (editando || fase.tipo !== 'passo') return
    sessionStorage.setItem(CHAVE_RASCUNHO, JSON.stringify({ respostas, passo: fase.passo }))
  }, [respostas, fase, editando])

  const passo = fase.tipo === 'passo' ? fase.passo : TOTAL_DE_PASSOS
  useEffect(() => {
    tituloRef.current?.focus()
  }, [passo, fase.tipo])

  const mudar = (parcial: Partial<Respostas>) => setRespostas((atual) => ({ ...atual, ...parcial }))
  const erroDinheiro = erroDoDinheiro(respostas.dinheiro)
  const erroRenda =
    respostas.financiamento === 'sim' && !lerReais(respostas.renda) ? MENSAGENS.rendaFalta : null

  const podeSeguir =
    (passo === 1 && !!respostas.objetivo) ||
    (passo === 2 && !erroDinheiro) ||
    (passo === 3 && !!respostas.financiamento && !erroRenda) ||
    passo === 4

  function voltar() {
    if (fase.tipo === 'passo' && fase.passo > 1) setFase({ tipo: 'passo', passo: fase.passo - 1 })
  }

  async function enviar() {
    setEnviando(true)
    setErroDoEnvio(null)
    const financiaSim = respostas.financiamento === 'sim'
    const corpo = {
      objetivo: respostas.objetivo,
      dinheiroDisponivelCentavos: lerReais(respostas.dinheiro),
      financiamento: respostas.financiamento,
      rendaMensalCentavos: financiaSim ? (lerReais(respostas.renda) ?? undefined) : undefined,
      fgtsCentavos: financiaSim ? (lerReais(respostas.fgts) ?? undefined) : undefined,
      bairros: respostas.bairros,
    }
    try {
      const resposta = await fetch(editando ? `/api/perfis/${perfil.id}` : '/api/perfis', {
        method: editando ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
      })
      const dados = (await resposta.json().catch(() => ({}))) as {
        perfil?: { id: string }
        erro?: string
      }
      if (!resposta.ok || !dados.perfil) {
        setErroDoEnvio(dados.erro ?? 'Não conseguimos salvar. Tente de novo.')
        return
      }
      gravarCookie(COOKIE_PERFIL, dados.perfil.id)
      sessionStorage.removeItem(CHAVE_RASCUNHO)
      if (editando) {
        router.push(`/inicio?perfil=${dados.perfil.id}&recalculando=1`)
        router.refresh()
      } else {
        setFase({ tipo: 'pronto', perfilId: dados.perfil.id })
      }
    } catch {
      setErroDoEnvio('Parece que a conexão caiu. Suas respostas continuam aqui; tente de novo.')
    } finally {
      setEnviando(false)
    }
  }

  function seguir() {
    if (passo === 2) setTocouDinheiro(true)
    if (passo === 3) setTocouRenda(true)
    if (!podeSeguir) return
    if (passo < TOTAL_DE_PASSOS) setFase({ tipo: 'passo', passo: passo + 1 })
    else void enviar()
  }

  if (fase.tipo === 'pronto') {
    return (
      <Pronto
        perfilId={fase.perfilId}
        respostas={respostas}
        onMudar={() => setFase({ tipo: 'passo', passo: 1 })}
      />
    )
  }

  const sair = editando || temOutroPerfil ? '/inicio' : '/'
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="topo">
        {passo === 1 ? (
          <Link href={sair} className="redondo" aria-label="Sair sem salvar">
            <Icone nome="x" />
          </Link>
        ) : (
          <button type="button" className="redondo" onClick={voltar} aria-label="Voltar">
            <Icone nome="esquerda" />
          </button>
        )}
        <span className="small muted" aria-live="polite">
          {passo} de {TOTAL_DE_PASSOS}
        </span>
        <span style={{ width: 40 }} />
      </header>
      <main className="pad" style={{ maxWidth: 560, width: '100%', margin: '0 auto' }}>
        <div className="passos" aria-hidden="true">
          {Array.from({ length: TOTAL_DE_PASSOS }, (_, i) => (
            <i key={i} className={i < passo ? 'feito' : undefined} />
          ))}
        </div>

        {passo === 1 && (
          <>
            <h1 className="titulo-passo" style={{ marginTop: 8 }} tabIndex={-1} ref={tituloRef}>
              O que você quer fazer com o imóvel?
            </h1>
            <p className="muted">Muda a conta: revenda olha margem, aluguel olha renda.</p>
            <div role="radiogroup" aria-label="Objetivo">
              {OBJETIVOS.map((opcao) => (
                <Opcao
                  key={opcao.valor}
                  selecionada={respostas.objetivo === opcao.valor}
                  icone={opcao.icone}
                  titulo={opcao.titulo}
                  texto={opcao.texto}
                  onEscolher={() => mudar({ objetivo: opcao.valor })}
                />
              ))}
            </div>
          </>
        )}

        {passo === 2 && (
          <>
            <h1 className="titulo-passo" style={{ marginTop: 8 }} tabIndex={-1} ref={tituloRef}>
              Quanto você tem para investir?
            </h1>
            <p className="muted">
              Entrada, custos e reforma saem daqui. Use só o que não é sua reserva.
            </p>
            <CampoReais
              rotulo="Quanto você tem para investir"
              rotuloVisivel={false}
              grande
              valor={respostas.dinheiro}
              onMudar={(dinheiro) => {
                setTocouDinheiro(true)
                mudar({ dinheiro })
              }}
              erro={tocouDinheiro ? erroDinheiro : null}
              ajuda="Dá para mudar depois, a qualquer hora."
            />
            <div className="flex flex-wrap gap-2" role="group" aria-label="Valores comuns">
              {ATALHOS_DE_VALOR.map((centavos) => {
                const sel = lerReais(respostas.dinheiro) === centavos
                return (
                  <button
                    key={centavos}
                    type="button"
                    className={cx('chip', sel && 'is-sel')}
                    aria-pressed={sel}
                    onClick={() => {
                      setTocouDinheiro(true)
                      mudar({ dinheiro: reaisParaCampo(centavos) })
                    }}
                  >
                    R$ {centavos / 100_000} mil
                  </button>
                )
              })}
            </div>
          </>
        )}

        {passo === 3 && (
          <>
            <h1 className="titulo-passo" style={{ marginTop: 8 }} tabIndex={-1} ref={tituloRef}>
              Pretende financiar?
            </h1>
            <p className="muted">
              Só alguns leilões aceitam. Com financiamento, você precisa ter menos na mão.
            </p>
            <div role="radiogroup" aria-label="Financiamento">
              {FINANCIAMENTOS.map((opcao) => (
                <Opcao
                  key={opcao.valor}
                  selecionada={respostas.financiamento === opcao.valor}
                  icone={opcao.icone}
                  titulo={opcao.titulo}
                  texto={opcao.texto}
                  onEscolher={() => mudar({ financiamento: opcao.valor })}
                />
              ))}
            </div>
            {respostas.financiamento === 'sim' && (
              <div className="grid gap-4">
                <CampoReais
                  rotulo="Sua renda mensal"
                  valor={respostas.renda}
                  onMudar={(renda) => {
                    setTocouRenda(true)
                    mudar({ renda })
                  }}
                  erro={tocouRenda ? erroRenda : null}
                  ajuda="Para estimar a parcela: o banco aceita até 30% da renda."
                />
                <CampoReais
                  rotulo="FGTS que pode usar (opcional)"
                  valor={respostas.fgts}
                  onMudar={(fgts) => mudar({ fgts })}
                  ajuda="Só entra na conta se o leilão aceitar FGTS."
                />
              </div>
            )}
          </>
        )}

        {passo === 4 && (
          <PassoOnde
            tituloRef={tituloRef}
            bairros={respostas.bairros}
            onMudar={(bairros) => mudar({ bairros })}
            bairrosDoCatalogo={bairrosDoCatalogo}
          />
        )}

        {erroDoEnvio && (
          <Aviso tipo="risco" icone="alerta" titulo="Não conseguimos salvar" papel="alert">
            {erroDoEnvio}
          </Aviso>
        )}
      </main>
      <div className="rodape-fixo" style={{ maxWidth: 560, width: '100%', marginInline: 'auto' }}>
        <button
          type="button"
          className={cx('btn btn-primary btn-block', enviando && 'is-loading')}
          disabled={!podeSeguir || enviando}
          aria-busy={enviando}
          onClick={seguir}
        >
          {passo < TOTAL_DE_PASSOS ? 'Continuar' : editando ? 'Salvar perfil' : 'Ver o que cabe'}
        </button>
      </div>
    </div>
  )
}

function PassoOnde({
  bairros,
  onMudar,
  bairrosDoCatalogo,
  tituloRef,
}: {
  bairros: string[]
  onMudar: (bairros: string[]) => void
  bairrosDoCatalogo: string[]
  tituloRef: React.RefObject<HTMLHeadingElement | null>
}) {
  const [termo, setTermo] = useState('')
  const idBusca = useId()
  const escolhidos = useMemo(() => new Set(bairros), [bairros])
  const zonaToda = (zona: string) => ZONAS_SP[zona]!.every((b) => escolhidos.has(b))
  const sugestoes = useMemo(() => {
    const t = normalizar(termo)
    if (!t) return []
    const todos = [...new Set([...bairrosDoCatalogo, ...Object.values(ZONAS_SP).flat()])]
    return todos.filter((b) => normalizar(b).includes(t) && !escolhidos.has(b)).slice(0, 6)
  }, [termo, bairrosDoCatalogo, escolhidos])

  function alternarZona(zona: string) {
    const distritos = ZONAS_SP[zona]!
    if (zonaToda(zona)) onMudar(bairros.filter((b) => !distritos.includes(b)))
    else onMudar([...new Set([...bairros, ...distritos])])
  }
  const avulsos = bairros.filter(
    (b) => !Object.keys(ZONAS_SP).some((zona) => zonaToda(zona) && ZONAS_SP[zona]!.includes(b)),
  )

  return (
    <>
      <h1 className="titulo-passo" style={{ marginTop: 8 }} tabIndex={-1} ref={tituloRef}>
        Onde você procura?
      </h1>
      <Aviso tipo="info" icone="pin" titulo="Por enquanto, só a cidade de São Paulo">
        Outras cidades vêm depois. Avisamos quando chegar a sua.
      </Aviso>
      <div className="busca" style={{ position: 'relative' }}>
        <Icone nome="busca" />
        <label htmlFor={idBusca} className="sr-only">
          Filtrar por bairro (opcional)
        </label>
        <input
          id={idBusca}
          value={termo}
          placeholder="Filtrar por bairro (opcional)"
          autoComplete="off"
          onChange={(evento) => setTermo(evento.target.value)}
        />
      </div>
      {sugestoes.length > 0 && (
        <ul
          className="card"
          style={{ listStyle: 'none', margin: 0, padding: 4 }}
          aria-label="Bairros"
        >
          {sugestoes.map((bairro) => (
            <li key={bairro}>
              <button
                type="button"
                className="chip"
                style={{ background: 'transparent', width: '100%', justifyContent: 'flex-start' }}
                onClick={() => {
                  onMudar([...bairros, bairro])
                  setTermo('')
                }}
              >
                <Icone nome="pin" pequeno />
                {bairro}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Regiões">
        <button
          type="button"
          className={cx('chip', bairros.length === 0 && 'is-sel')}
          aria-pressed={bairros.length === 0}
          onClick={() => onMudar([])}
        >
          Toda a cidade
        </button>
        {Object.keys(ZONAS_SP).map((zona) => (
          <button
            key={zona}
            type="button"
            className={cx('chip', zonaToda(zona) && 'is-sel')}
            aria-pressed={zonaToda(zona)}
            onClick={() => alternarZona(zona)}
          >
            {zona}
          </button>
        ))}
      </div>
      {avulsos.length > 0 && (
        <div className="flex flex-wrap gap-2" aria-label="Bairros escolhidos">
          {avulsos.map((bairro) => (
            <button
              key={bairro}
              type="button"
              className="chip is-sel"
              onClick={() => onMudar(bairros.filter((b) => b !== bairro))}
              aria-label={`Tirar ${bairro}`}
            >
              {bairro}
              <Icone nome="x" pequeno />
            </button>
          ))}
        </div>
      )}
    </>
  )
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

type EstadoDoCalculo =
  | { tipo: 'calculando' }
  | { tipo: 'pronto'; cabe: number; apertado: number }
  | { tipo: 'demorou' }
  | { tipo: 'sem_imoveis' }

/** Fim do onboarding: espera o motor calcular (até ~1 min) e mostra quantos cabem. */
function Pronto({
  perfilId,
  respostas,
  onMudar,
}: {
  perfilId: string
  respostas: Respostas
  onMudar: () => void
}) {
  const router = useRouter()
  const [estado, setEstado] = useState<EstadoDoCalculo>({ tipo: 'calculando' })
  const tituloRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    let ativo = true
    const inicio = Date.now()
    async function consultar() {
      try {
        const resposta = await fetch(`/api/feed?perfil=${perfilId}`)
        const feed = (await resposta.json()) as {
          estado?: string
          contagens?: { cabe: number; apertado: number }
        }
        if (!ativo) return
        if (feed.estado === 'pronto' && feed.contagens) {
          setEstado({ tipo: 'pronto', ...feed.contagens })
          return
        }
        if (feed.estado === 'catalogo_vazio') {
          setEstado({ tipo: 'sem_imoveis' })
          return
        }
      } catch {
        // tenta de novo no próximo ciclo
      }
      if (!ativo) return
      if (Date.now() - inicio > 60_000) setEstado({ tipo: 'demorou' })
      else setTimeout(consultar, 2_000)
    }
    void consultar()
    return () => {
      ativo = false
    }
  }, [perfilId])

  useEffect(() => {
    tituloRef.current?.focus()
  }, [estado.tipo])

  const financiamento =
    respostas.financiamento === 'sim'
      ? 'Sim, se o leilão aceitar'
      : respostas.financiamento === 'nao_sei'
        ? 'Ainda não sei'
        : 'Não'
  const onde =
    respostas.bairros.length === 0
      ? `${CIDADE_COBERTA.cidade}, toda a cidade`
      : `${CIDADE_COBERTA.cidade}, ${respostas.bairros.length} ${respostas.bairros.length === 1 ? 'bairro' : 'bairros'}`

  return (
    <div className="flex min-h-dvh flex-col">
      <main style={{ maxWidth: 560, width: '100%', margin: '0 auto' }}>
        <div className="tela-centro" style={{ marginTop: 48 }} aria-live="polite">
          {estado.tipo === 'calculando' && (
            <>
              <div className="vazio-ilu">
                <Icone nome="relogio" />
              </div>
              <h1 tabIndex={-1} ref={tituloRef} style={{ fontSize: 24, lineHeight: '30px' }}>
                Calculando o que cabe no seu bolso
              </h1>
              <p>
                Somamos os custos de cada imóvel com o que você contou. Leva menos de um minuto.
              </p>
            </>
          )}
          {estado.tipo === 'pronto' && (
            <>
              <div className="vazio-ilu">
                <Icone nome="check" />
              </div>
              <h1 tabIndex={-1} ref={tituloRef} style={{ fontSize: 24, lineHeight: '30px' }}>
                {estado.cabe === 0
                  ? 'Nenhum imóvel cabe ainda'
                  : `${textoImoveis(estado.cabe)} ${estado.cabe === 1 ? 'cabe' : 'cabem'} no seu bolso`}
              </h1>
              <p>
                {estado.cabe === 0
                  ? `Mostramos os mais perto de caber. ${estado.apertado > 0 ? `${textoImoveis(estado.apertado)} ficam apertados. ` : ''}Calculamos com o que você contou:`
                  : `${estado.apertado > 0 ? `E outros ${estado.apertado} ficam apertados. ` : ''}Calculamos com o que você contou:`}
              </p>
            </>
          )}
          {estado.tipo === 'demorou' && (
            <>
              <div className="vazio-ilu">
                <Icone nome="relogio" />
              </div>
              <h1 tabIndex={-1} ref={tituloRef} style={{ fontSize: 24, lineHeight: '30px' }}>
                Ainda calculando
              </h1>
              <p>
                Está demorando mais que o normal. Seus imóveis aparecem no feed assim que a conta
                terminar.
              </p>
            </>
          )}
          {estado.tipo === 'sem_imoveis' && (
            <>
              <div className="vazio-ilu">
                <Icone nome="casa" />
              </div>
              <h1 tabIndex={-1} ref={tituloRef} style={{ fontSize: 24, lineHeight: '30px' }}>
                Ainda não há imóveis em São Paulo
              </h1>
              <p>
                A coleta ainda não trouxe imóveis. Seu perfil está salvo; avisamos quando chegarem.
              </p>
            </>
          )}
        </div>
        <div className="pad" style={{ marginTop: 20 }}>
          <div className="card resumo-perfil">
            <div>
              <span>Objetivo</span>
              <b>{respostas.objetivo ? nomeDoObjetivo(respostas.objetivo) : ''}</b>
            </div>
            <div>
              <span>Para investir</span>
              <b className="num">{moeda(lerReais(respostas.dinheiro) ?? 0)}</b>
            </div>
            <div>
              <span>Financiamento</span>
              <b>{financiamento}</b>
            </div>
            <div>
              <span>Onde</span>
              <b>{onde}</b>
            </div>
          </div>
          <button type="button" className="botao-link small centro" onClick={onMudar}>
            Mudar alguma resposta
          </button>
        </div>
      </main>
      <div className="rodape-fixo" style={{ maxWidth: 560, width: '100%', marginInline: 'auto' }}>
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={() => {
            router.push(`/inicio?perfil=${perfilId}`)
            router.refresh()
          }}
        >
          Ver os imóveis
        </button>
      </div>
    </div>
  )
}
