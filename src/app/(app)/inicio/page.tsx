// Feed "cabe no seu bolso" (F5; mockup docs/telas/fatia1-feed-ficha.html › Feed, "Mapa", "Lista" e
// "Desktop 1280"). Abas Cabe / Apertado / Não cabe com contagem, busca, filtros, ordem e paginação.
// No celular o feed abre no mapa (`?vista=lista` leva à lista, a um toque); no desktop a lista fica
// ao lado do mapa. O mapa usa os mesmos filtros da lista (`/api/mapa`).
import { cx } from '@/componentes/app/classes'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import type { ResultadoCompatibilidade } from '@shared/contratos/regras'
import { LIMITES } from '@shared/assinatura'
import { exclusaoCanceladaEm } from '@shared/conta'
import { planoEfetivo } from '@shared/cotas'
import { rastrear } from '@shared/rastreio'
import { CardImovel } from '@/componentes/app/card-imovel'
import { COOKIE_AVISO_EXCLUSAO } from '@/componentes/app/constantes'
import {
  AutoAtualizar,
  AvisoExclusaoCancelada,
  BuscaDoFeed,
  LembrarPerfil,
  MaisImoveis,
  TrocaDePerfil,
} from '@/componentes/app/feed-cliente'
import { imoveis, inteiro, moedaCurta, resumoDoPerfil } from '@/componentes/app/formato'
import { MapaDoFeed } from '@/componentes/app/mapa-do-feed'
import { Icone } from '@/componentes/app/icone'
import { Aviso, NavegacaoInferior, TopoDoApp } from '@/componentes/app/pecas'
import {
  carregarFeed,
  filtrosDaUrl,
  temFiltroDeImovel,
  type Feed,
  type FiltrosDoFeed,
} from '@/componentes/app/servidor/feed'
import { contextoDaPagina } from '@/componentes/app/servidor/pagina'

export const metadata = { title: 'Início' }

type Parametros = Promise<Record<string, string | string[] | undefined>>

/** Vista do celular: o feed abre no mapa (mockup aprovado); no desktop as duas aparecem juntas. */
type Vista = 'mapa' | 'lista'

function paraUrl(parametros: Record<string, string | string[] | undefined>): URLSearchParams {
  const url = new URLSearchParams()
  for (const [chave, valor] of Object.entries(parametros)) {
    for (const v of Array.isArray(valor) ? valor : valor === undefined ? [] : [valor]) {
      url.append(chave, v)
    }
  }
  return url
}

/** Link do feed com os filtros atuais trocados por `mudar` (sempre do começo da lista). */
function linkDoFeed(
  perfilId: string,
  filtros: FiltrosDoFeed,
  mudar: Partial<FiltrosDoFeed> = {},
  vista: Vista = 'mapa',
): string {
  const f = { ...filtros, ...mudar }
  const url = new URLSearchParams({ perfil: perfilId })
  if (vista === 'lista') url.set('vista', 'lista')
  if (f.resultado !== 'cabe') url.set('resultado', f.resultado)
  if (f.tipos.length) url.set('tipo', f.tipos.join(','))
  if (f.financiamento) url.set('financiamento', '1')
  if (f.desocupado) url.set('desocupado', '1')
  if (f.busca) url.set('busca', f.busca)
  if (f.ordem !== 'folga') url.set('ordem', f.ordem)
  return `/inicio?${url.toString()}`
}

const ABAS: { valor: ResultadoCompatibilidade; rotulo: string }[] = [
  { valor: 'cabe', rotulo: 'Cabe' },
  { valor: 'apertado', rotulo: 'Apertado' },
  { valor: 'nao_cabe', rotulo: 'Não cabe' },
]

function titulo(feed: Feed, dinheiro: number): string {
  const n = feed.contagens[feed.filtros.resultado]
  if (n === 0 && temFiltroDeImovel(feed.filtros)) return 'Nenhum imóvel com esses filtros'
  if (feed.filtros.resultado === 'cabe') {
    if (n === 0) return `Nenhum imóvel cabe com ${moedaCurta(dinheiro)} hoje`
    return `${imoveis(n)} ${n === 1 ? 'cabe' : 'cabem'} no seu bolso`
  }
  if (feed.filtros.resultado === 'apertado') {
    if (n === 0) return 'Nenhum imóvel apertado'
    return n === 1 ? '1 imóvel fica apertado' : `${imoveis(n)} ficam apertados`
  }
  if (n === 0) return 'Nenhum imóvel fora do seu bolso'
  return n === 1 ? '1 imóvel não cabe hoje' : `${imoveis(n)} não cabem hoje`
}

/** Folha de baixo do mapa no celular: "23 imóveis cabem" (mockup fatia1 › Mapa). */
function rotuloDaFolha(feed: Feed): string {
  const n = feed.contagens[feed.filtros.resultado]
  const quantos = n === 0 ? 'Nenhum imóvel' : imoveis(n)
  const um = n <= 1
  if (feed.filtros.resultado === 'cabe') return `${quantos} ${um ? 'cabe' : 'cabem'}`
  if (feed.filtros.resultado === 'apertado') {
    return `${quantos} ${um ? 'fica apertado' : 'ficam apertados'}`
  }
  return `${quantos} ${um ? 'não cabe' : 'não cabem'}`
}

export default async function Inicio({ searchParams }: { searchParams: Parametros }) {
  const parametros = await searchParams
  const pedido = typeof parametros.perfil === 'string' ? parametros.perfil : null
  const { sessao, perfis } = await contextoDaPagina('/inicio', pedido)
  if (!perfis) redirect('/comecar')
  const { ativo, todos } = perfis

  const filtros = filtrosDaUrl(paraUrl(parametros))
  filtros.cursor = 0
  const [feed, plano, canceladaEm] = await Promise.all([
    carregarFeed(sessao, ativo, filtros),
    planoEfetivo(sessao.ambiente.DB, sessao.usuarioId),
    exclusaoCanceladaEm(sessao.ambiente.DB, sessao.usuarioId),
  ])
  const avisoVisto = (await cookies()).get(COOKIE_AVISO_EXCLUSAO)?.value
  const mostrarAvisoExclusao = !!canceladaEm && decodeURIComponent(avisoVisto ?? '') !== canceladaEm
  await rastrear(
    sessao.ambiente.DB,
    'feed_visto',
    {
      perfilId: ativo.id,
      resultado: filtros.resultado,
      quantidade: feed.contagens[filtros.resultado],
    },
    sessao.usuarioId,
  ).catch(() => undefined)

  const recalculando = parametros.recalculando === '1'
  // Sem `?vista=`, o celular abre no mapa; com a aba vazia, na lista (o estado "nenhum cabe" com os
  // 3 mais próximos e as saídas é da lista, mockup fatia1).
  const vista: Vista =
    parametros.vista === 'lista' || parametros.vista === 'mapa'
      ? parametros.vista
      : feed.contagens[filtros.resultado] === 0
        ? 'lista'
        : 'mapa'
  const resumo = resumoDoPerfil(ativo)
  const listaDePerfis = todos.map((p) => ({ id: p.id, nome: p.nome, resumo: resumoDoPerfil(p) }))
  const consulta = new URL(
    linkDoFeed(ativo.id, filtros, {}, vista),
    'http://x',
  ).searchParams.toString()
  const comFiltro = temFiltroDeImovel(filtros)
  const n = feed.contagens[filtros.resultado]

  const cabecalho = (
    <div className="feed-cab">
      <h1>{titulo(feed, ativo.dinheiroDisponivelCentavos)}</h1>
      <p className="small muted" style={{ marginTop: 4 }}>
        {resumo} · <Link href={`/comecar?perfil=${ativo.id}`}>Editar</Link>
        {(todos.length > 1 || todos.length < LIMITES[plano].perfis) && (
          <>
            {' · '}
            <TrocaDePerfil
              perfis={listaDePerfis}
              ativoId={ativo.id}
              limite={LIMITES[plano].perfis}
            />
          </>
        )}
      </p>
    </div>
  )

  const comMapa = feed.estado === 'pronto'
  const mapaAberto = comMapa && vista === 'mapa'
  const linkDaLista = linkDoFeed(ativo.id, filtros, {}, 'lista')
  const linkDoMapa = `${linkDoFeed(ativo.id, filtros, {}, 'mapa')}&vista=mapa`
  const consultaDoMapa = new URLSearchParams(consulta)
  consultaDoMapa.delete('ordem')
  consultaDoMapa.delete('vista')

  return (
    <>
      <LembrarPerfil perfilId={ativo.id} />
      <TopoDoApp />
      <main
        className={cx('dfeed pad', comMapa && 'com-mapa', mapaAberto && 'vista-mapa')}
        style={{ flex: 1 }}
      >
        <div className="feed-coluna">
          {mostrarAvisoExclusao && <AvisoExclusaoCancelada canceladaEm={canceladaEm} />}
          {feed.estado === 'calculando' ? (
            <EstadoCalculando />
          ) : feed.estado === 'catalogo_vazio' ? (
            <>
              {cabecalho}
              <div className="tela-centro" style={{ marginTop: 24 }}>
                <div className="vazio-ilu">
                  <Icone nome="casa" />
                </div>
                <h2>Ainda não há imóveis em São Paulo</h2>
                <p>
                  A coleta dos leilões ainda não trouxe imóveis. Seu perfil está salvo e a lista
                  aparece aqui quando chegarem.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="feed-so-lista">{cabecalho}</div>
              {recalculando && (
                <div className="feed-so-lista">
                  <Aviso
                    tipo="info"
                    icone="relogio"
                    titulo="Recalculando com o perfil novo"
                    papel="status"
                  >
                    A lista se atualiza sozinha em alguns segundos.
                  </Aviso>
                  <AutoAtualizar intervaloMs={4_000} limiteMs={40_000} />
                </div>
              )}
              <div className="feed-controles flex flex-col gap-3 lg:flex-row lg:items-center">
                <div className="lg:flex-1">
                  <BuscaDoFeed valorInicial={filtros.busca} />
                </div>
                <nav className="abas" aria-label="Resultado">
                  {ABAS.map((aba) => {
                    const sel = filtros.resultado === aba.valor
                    return (
                      <Link
                        key={aba.valor}
                        href={linkDoFeed(ativo.id, filtros, { resultado: aba.valor }, vista)}
                        className={cx('aba', sel && 'is-sel')}
                        aria-current={sel ? 'page' : undefined}
                      >
                        {aba.rotulo}{' '}
                        <span className="cont">{inteiro(feed.contagens[aba.valor])}</span>
                      </Link>
                    )
                  })}
                </nav>
              </div>
              <div className="feed-so-lista">
                <Filtros perfilId={ativo.id} filtros={filtros} vista={vista} />
              </div>
              <div className="feed-so-lista feed-lista">
                <ConteudoDoFeed
                  feed={feed}
                  perfilId={ativo.id}
                  consulta={consulta}
                  comFiltro={comFiltro}
                  quantidade={n}
                  linkDoMapa={linkDoMapa}
                  linkLimpar={linkDoFeed(
                    ativo.id,
                    filtros,
                    { tipos: [], financiamento: false, desocupado: false, busca: '' },
                    vista,
                  )}
                  linkApertados={linkDoFeed(ativo.id, filtros, { resultado: 'apertado' }, vista)}
                  linkOrdem={linkDoFeed(
                    ativo.id,
                    filtros,
                    { ordem: filtros.ordem === 'folga' ? 'nota' : 'folga' },
                    vista,
                  )}
                />
              </div>
            </>
          )}
        </div>
        {comMapa && (
          <section className="feed-mapa" aria-label="Mapa dos imóveis">
            <MapaDoFeed
              perfilId={ativo.id}
              consulta={consultaDoMapa.toString()}
              estiloUrl={sessao.ambiente.MAPA_ESTILO_URL || null}
              rotuloDaFolha={rotuloDaFolha(feed)}
              linkDaLista={linkDaLista}
              totalNaAba={feed.contagens[feed.filtros.resultado]}
              vistaMapa={mapaAberto}
            />
          </section>
        )}
      </main>
      <NavegacaoInferior />
    </>
  )
}

function EstadoCalculando() {
  return (
    <>
      <AutoAtualizar />
      <div className="tela-centro" style={{ marginTop: 24 }} role="status">
        <div className="vazio-ilu">
          <Icone nome="relogio" />
        </div>
        <h1 style={{ fontSize: 24, lineHeight: '30px' }}>Calculando o que cabe no seu bolso</h1>
        <p>
          Somamos os custos de cada imóvel com o que você contou. Leva menos de um minuto; a lista
          aparece aqui sozinha.
        </p>
      </div>
      <div className="lista" aria-hidden="true">
        {[0, 1].map((i) => (
          <div key={i} className="card" style={{ padding: 12 }}>
            <div className="esq" style={{ height: 168, borderRadius: 12 }} />
            <div className="esq" style={{ height: 18, width: '60%', marginTop: 14 }} />
            <div className="esq" style={{ height: 14, width: '45%', marginTop: 8 }} />
          </div>
        ))}
      </div>
    </>
  )
}

const CHIPS_DE_TIPO = [
  { valor: 'apartamento', rotulo: 'Apartamento' },
  { valor: 'casa', rotulo: 'Casa' },
] as const

function Filtros({
  perfilId,
  filtros,
  vista,
}: {
  perfilId: string
  filtros: FiltrosDoFeed
  vista: Vista
}) {
  return (
    <div
      className="filtros flex items-center gap-2 overflow-x-auto lg:flex-wrap"
      role="group"
      aria-label="Filtros"
    >
      {CHIPS_DE_TIPO.map((chip) => {
        const sel = filtros.tipos.includes(chip.valor)
        const tipos = sel
          ? filtros.tipos.filter((t) => t !== chip.valor)
          : [...filtros.tipos, chip.valor]
        return (
          <Link
            key={chip.valor}
            href={linkDoFeed(perfilId, filtros, { tipos }, vista)}
            className={cx('chip', sel && 'is-sel')}
            aria-pressed={sel}
            role="button"
          >
            {sel && <Icone nome="check" pequeno />}
            {chip.rotulo}
          </Link>
        )
      })}
      <Link
        href={linkDoFeed(perfilId, filtros, { financiamento: !filtros.financiamento }, vista)}
        className={cx('chip', filtros.financiamento && 'is-sel')}
        aria-pressed={filtros.financiamento}
        role="button"
      >
        {filtros.financiamento && <Icone nome="check" pequeno />}
        Aceita financiamento
      </Link>
      <Link
        href={linkDoFeed(perfilId, filtros, { desocupado: !filtros.desocupado }, vista)}
        className={cx('chip', filtros.desocupado && 'is-sel')}
        aria-pressed={filtros.desocupado}
        role="button"
      >
        {filtros.desocupado && <Icone nome="check" pequeno />}
        Desocupado
      </Link>
    </div>
  )
}

function ConteudoDoFeed({
  feed,
  perfilId,
  consulta,
  comFiltro,
  quantidade,
  linkDoMapa,
  linkLimpar,
  linkApertados,
  linkOrdem,
}: {
  feed: Feed
  perfilId: string
  consulta: string
  comFiltro: boolean
  quantidade: number
  linkDoMapa: string
  linkLimpar: string
  linkApertados: string
  linkOrdem: string
}) {
  const { filtros, contagens } = feed
  const cabecalhoDaLista = (
    <div className="sec">
      <h2 className="small" style={{ fontSize: 16, fontWeight: 500 }}>
        {filtros.ordem === 'folga' ? 'Mais folga primeiro' : 'Melhor nota primeiro'}
      </h2>
      <span className="flex items-center gap-4">
        <Link href={linkOrdem} className="small">
          {filtros.ordem === 'folga' ? 'Por nota' : 'Por folga'}
        </Link>
        <Link
          href={linkDoMapa}
          className="small so-celular"
          style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}
        >
          <Icone nome="mapa" pequeno />
          Mapa
        </Link>
      </span>
    </div>
  )

  // Nenhum "cabe" sem filtro: os 3 mais perto de caber (interface.md §2).
  if (filtros.resultado === 'cabe' && contagens.cabe === 0 && !comFiltro) {
    const primeiro = feed.maisProximos[0]
    return (
      <>
        {feed.maisProximos.length > 0 ? (
          <>
            <Aviso
              tipo="info"
              icone="info"
              titulo={`Os ${feed.maisProximos.length === 1 ? '' : `${feed.maisProximos.length} `}mais perto do seu bolso`}
            >
              {primeiro?.faltaCentavos
                ? `Com mais ${moedaCurta(primeiro.faltaCentavos)}, o primeiro já caberia. `
                : ''}
              Novos leilões entram toda semana. Você também pode{' '}
              <Link href={`/comecar?perfil=${perfilId}`}>ajustar o seu perfil</Link>.
            </Aviso>
            <div className="lista">
              {feed.maisProximos.map((card) => (
                <CardImovel key={card.id} card={card} perfilId={perfilId} />
              ))}
            </div>
          </>
        ) : (
          <Aviso tipo="neutro" icone="info" titulo="Nenhum imóvel calculado ainda">
            Novos leilões entram toda semana. Você também pode{' '}
            <Link href={`/comecar?perfil=${perfilId}`}>ajustar o seu perfil</Link>.
          </Aviso>
        )}
      </>
    )
  }

  if (feed.itens.length === 0) {
    return (
      <div className="tela-centro" style={{ marginTop: 24 }}>
        <div className="vazio-ilu">
          <Icone nome="busca" />
        </div>
        <h2>
          {comFiltro
            ? 'Nenhum imóvel com esses filtros'
            : filtros.resultado === 'apertado'
              ? 'Nenhum imóvel apertado'
              : 'Nenhum imóvel aqui'}
        </h2>
        {comFiltro && (
          <Link href={linkLimpar} className="btn btn-secondary">
            Limpar filtros
          </Link>
        )}
      </div>
    )
  }

  const nomeDaAba =
    filtros.resultado === 'cabe'
      ? 'que cabem'
      : filtros.resultado === 'apertado'
        ? 'apertados'
        : 'que não cabem'
  const fim = (
    <>
      <p className="small muted centro">
        {quantidade === 1
          ? `Você viu o único ${nomeDaAba === 'que cabem' ? 'que cabe' : nomeDaAba === 'apertados' ? 'apertado' : 'que não cabe'}.`
          : `Você viu os ${inteiro(quantidade)} ${nomeDaAba}.`}
      </p>
      {filtros.resultado === 'cabe' && contagens.apertado > 0 && (
        <div className="mais" style={{ paddingTop: 0 }}>
          <Link href={linkApertados} className="btn btn-secondary">
            Ver{' '}
            {contagens.apertado === 1
              ? 'o apertado'
              : `os ${inteiro(contagens.apertado)} apertados`}
          </Link>
        </div>
      )}
    </>
  )
  return (
    <>
      {cabecalhoDaLista}
      <div className="lista">
        {feed.itens.map((card) => (
          <CardImovel key={card.id} card={card} perfilId={perfilId} />
        ))}
      </div>
      <MaisImoveis
        consulta={consulta}
        proximoCursor={feed.proximoCursor}
        perfilId={perfilId}
        fim={fim}
      />
    </>
  )
}
