'use client'
// Mapa do feed (mockup aprovado docs/telas/fatia1-feed-ficha.html › Feed, "Mapa" e "Desktop 1280").
// MapLibre (BSD-3) + react-map-gl (MIT) + supercluster (ISC), estilo do OpenFreeMap
// (`MAPA_ESTILO_URL`, interface.md §4) com a atribuição que o provedor exige. Os pinos vêm de
// `/api/mapa` (mesmos filtros do feed); de longe viram círculos pretos com a quantidade (`pin-cont`),
// de perto mostram quanto precisa ter (`pin-preco`). No M0 os imóveis da Caixa não têm foto (D11): o
// pino é o de preço, como no mockup quando falta a foto. Tocar no pino abre o card do imóvel.
import 'maplibre-gl/dist/maplibre-gl.css'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MapaBase, { Marker, type MapRef, type ViewStateChangeEvent } from 'react-map-gl/maplibre'
import * as maplibregl from 'maplibre-gl'
import type { StyleSpecification } from 'maplibre-gl'
import Supercluster, { type AnyProps, type ClusterFeature, type PointFeature } from 'supercluster'
import type { PinDoMapa } from '@shared/contratos/mercado'
import { complementoDoCard } from './card-imovel'
import { cx } from './classes'
import { moedaCurta } from './formato'
import { Icone } from './icone'
import { LugarDaFoto, SeloResultado } from './pecas'
import type { CardDoFeed } from './servidor/feed'

/** Centro de São Paulo (o M0 só cobre SP). */
const VISTA_INICIAL = { longitude: -46.6333, latitude: -23.5505, zoom: 10.5 }
/** Teto de pinos carregados (o catálogo de SP inteiro cabe com folga). */
const MAXIMO_DE_PINOS = 6000

/** Sem estilo configurado (testes, e2e sem rede): fundo liso, os pinos continuam funcionando. */
const ESTILO_LISO: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'fundo', type: 'background', paint: { 'background-color': '#eeeeee' } }],
}

type Ponto = PointFeature<{ pin: PinDoMapa }>
type Grupo = ClusterFeature<AnyProps> | Ponto

interface Props {
  perfilId: string
  /** Filtros atuais do feed em query string (perfil, resultado, tipo, busca…). */
  consulta: string
  estiloUrl: string | null
  /** Folha de baixo no celular: "23 imóveis cabem" + "Ver lista". */
  rotuloDaFolha: string
  linkDaLista: string
  /** Quantos imóveis a aba tem na lista (para "N ficam fora do mapa" quando falta coordenada). */
  totalNaAba?: number
}

/** Depois disto sem os pinos, o mapa avisa que a conexão está lenta (mockup fatia3, estado 2). */
const ESPERA_LENTA_MS = 4000

function rotuloDoPino(pin: PinDoMapa): string {
  const valor = pin.precisaTerCentavos ?? pin.precoCentavos
  return valor === null ? 'Ver' : moedaCurta(valor)
}

function nomeDoResultado(resultado: PinDoMapa['resultado']): string {
  return resultado === 'cabe' ? 'cabe' : resultado === 'apertado' ? 'apertado' : 'não cabe'
}

export default function MapaInterativo({
  perfilId,
  consulta,
  estiloUrl,
  rotuloDaFolha,
  linkDaLista,
  totalNaAba,
}: Props) {
  const mapa = useRef<MapRef>(null)
  // Pinos e erro guardados com a consulta que os trouxe: trocar de aba ou filtro zera sem efeito.
  const [carga, setCarga] = useState<{ consulta: string; pins: PinDoMapa[] | 'erro' } | null>(null)
  const atual = carga?.consulta === consulta ? carga.pins : null
  const pins = atual === 'erro' ? null : atual
  const erro = atual === 'erro'
  const [visao, setVisao] = useState<{ caixa: [number, number, number, number]; zoom: number }>()
  const [escolhido, setSelecionado] = useState<string | null>(null)
  const selecionado = escolhido && pins?.some((p) => p.id === escolhido) ? escolhido : null
  const [cards, setCards] = useState<Record<string, CardDoFeed | 'erro'>>({})
  const enquadradoPara = useRef<string | null>(null)
  const [lentoPara, setLentoPara] = useState<string | null>(null)
  const lento = lentoPara === consulta && pins === null && !erro

  useEffect(() => {
    const espera = setTimeout(() => setLentoPara(consulta), ESPERA_LENTA_MS)
    return () => clearTimeout(espera)
  }, [consulta])

  // Pinos da aba e dos filtros atuais, página a página (cursor pelo id).
  useEffect(() => {
    const controle = new AbortController()
    async function carregar() {
      const todos: PinDoMapa[] = []
      let depoisDe: string | null = null
      do {
        const url: string = `/api/mapa?${consulta}${depoisDe ? `&depoisDe=${encodeURIComponent(depoisDe)}` : ''}`
        const resposta = await fetch(url, { signal: controle.signal })
        if (!resposta.ok) throw new Error(`mapa ${resposta.status}`)
        const pagina = (await resposta.json()) as { pins: PinDoMapa[]; proximo: string | null }
        todos.push(...pagina.pins)
        depoisDe = pagina.proximo
      } while (depoisDe && todos.length < MAXIMO_DE_PINOS)
      setCarga({ consulta, pins: todos })
    }
    carregar().catch((e: unknown) => {
      if (!controle.signal.aborted) {
        console.error('mapa: não carregou os pinos', e instanceof Error ? e.message : e)
        setCarga({ consulta, pins: 'erro' })
      }
    })
    return () => controle.abort()
  }, [consulta])

  const indice = useMemo(() => {
    const s = new Supercluster<{ pin: PinDoMapa }>({ radius: 56, maxZoom: 16 })
    s.load(
      (pins ?? []).map((pin): Ponto => ({
        type: 'Feature',
        properties: { pin },
        geometry: { type: 'Point', coordinates: [pin.lng, pin.lat] },
      })),
    )
    return s
  }, [pins])

  const atualizarVisao = useCallback(() => {
    const m = mapa.current
    if (!m) return
    const b = m.getBounds()
    setVisao({
      caixa: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()],
      zoom: m.getZoom(),
    })
  }, [])

  // Primeiro enquadramento: todos os pinos da aba na tela.
  useEffect(() => {
    const m = mapa.current
    if (!m || !pins || pins.length === 0 || enquadradoPara.current === consulta) return
    enquadradoPara.current = consulta
    if (pins.length === 1) {
      m.jumpTo({ center: [pins[0]!.lng, pins[0]!.lat], zoom: 14 })
    } else {
      let [oeste, sul, leste, norte] = [180, 90, -180, -90]
      for (const p of pins) {
        oeste = Math.min(oeste, p.lng)
        leste = Math.max(leste, p.lng)
        sul = Math.min(sul, p.lat)
        norte = Math.max(norte, p.lat)
      }
      m.fitBounds(
        [
          [oeste, sul],
          [leste, norte],
        ],
        { padding: 64, maxZoom: 14, duration: 0 },
      )
    }
    atualizarVisao()
  }, [pins, visao, consulta, atualizarVisao])

  const grupos: Grupo[] = useMemo(
    () => (visao && pins ? indice.getClusters(visao.caixa, Math.round(visao.zoom)) : []),
    [indice, visao, pins],
  )

  // Card do pino tocado (o mesmo card do feed).
  useEffect(() => {
    if (!selecionado || cards[selecionado]) return
    const controle = new AbortController()
    fetch(`/api/imoveis/${encodeURIComponent(selecionado)}?card=1&perfil=${perfilId}`, {
      signal: controle.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw new Error(`card ${r.status}`)
        const { card } = (await r.json()) as { card: CardDoFeed }
        setCards((atual) => ({ ...atual, [selecionado]: card }))
      })
      .catch(() => {
        if (!controle.signal.aborted) setCards((atual) => ({ ...atual, [selecionado]: 'erro' }))
      })
    return () => controle.abort()
  }, [selecionado, cards, perfilId])

  useEffect(() => {
    const fechar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelecionado(null)
    }
    window.addEventListener('keydown', fechar)
    return () => window.removeEventListener('keydown', fechar)
  }, [])

  /** "Afastar o mapa": volta a enquadrar todos os pinos da aba. */
  function afastar() {
    enquadradoPara.current = null
    atualizarVisao()
  }

  function aproximar(grupo: ClusterFeature<AnyProps>) {
    const [lng, lat] = grupo.geometry.coordinates as [number, number]
    const zoom = Math.min(indice.getClusterExpansionZoom(grupo.properties.cluster_id), 17)
    mapa.current?.easeTo({ center: [lng, lat], zoom, duration: 400 })
  }

  const card = selecionado ? cards[selecionado] : undefined

  return (
    <div className="mapa-feed" data-testid="mapa-do-feed" aria-busy={pins === null}>
      <MapaBase
        ref={mapa}
        // Biblioteca já carregada (este arquivo só chega por import dinâmico): o mapa nasce na
        // montagem e os pinos aparecem mesmo se o estilo demorar ou falhar.
        mapLib={maplibregl}
        initialViewState={VISTA_INICIAL}
        mapStyle={estiloUrl || ESTILO_LISO}
        attributionControl={{ compact: true }}
        dragRotate={false}
        touchPitch={false}
        style={{ position: 'absolute', inset: 0 }}
        onLoad={atualizarVisao}
        onMoveEnd={(_e: ViewStateChangeEvent) => atualizarVisao()}
        onClick={() => setSelecionado(null)}
      >
        {grupos.map((grupo) => {
          const [lng, lat] = grupo.geometry.coordinates as [number, number]
          if ('cluster' in grupo.properties && grupo.properties.cluster) {
            const n = grupo.properties.point_count as number
            return (
              <Marker key={`g${grupo.properties.cluster_id}`} longitude={lng} latitude={lat}>
                <button
                  type="button"
                  className="pin-cont"
                  aria-label={`${n} imóveis aqui. Toque para aproximar.`}
                  onClick={(e) => {
                    e.stopPropagation()
                    aproximar(grupo as ClusterFeature<AnyProps>)
                  }}
                >
                  {n}
                </button>
              </Marker>
            )
          }
          const { pin } = (grupo as Ponto).properties
          const sel = pin.id === selecionado
          return (
            <Marker
              key={pin.id}
              longitude={lng}
              latitude={lat}
              anchor="bottom"
              style={{ zIndex: sel ? 2 : 1 }}
            >
              <button
                type="button"
                className={cx('pin-preco', sel && 'sel')}
                aria-pressed={sel}
                aria-label={`Imóvel que ${nomeDoResultado(pin.resultado)}: ${
                  pin.precisaTerCentavos !== null
                    ? `precisa ter ${rotuloDoPino(pin)}`
                    : pin.precoCentavos !== null
                      ? `lance mínimo ${rotuloDoPino(pin)}`
                      : 'ver o imóvel'
                }`}
                data-testid="pino"
                onClick={(e) => {
                  e.stopPropagation()
                  setSelecionado(sel ? null : pin.id)
                }}
              >
                {rotuloDoPino(pin)}
              </button>
            </Marker>
          )
        })}
      </MapaBase>

      {lento && (
        <div className="mapa-erro card flutua small" role="status">
          <strong>Carregando o mapa…</strong> A conexão está lenta. A lista já está pronta.{' '}
          <Link href={linkDaLista}>Ver a lista</Link>
        </div>
      )}

      {pins && pins.length === 0 && (
        <div className="mapa-erro card flutua small" role="status" data-testid="mapa-vazio">
          <strong>Nenhum imóvel desta aba tem endereço no mapa</strong>
          {totalNaAba ? (
            <>
              {' '}
              {totalNaAba === 1 ? 'O único fica' : `Os ${totalNaAba} ficam`} só na lista: o edital
              não traz o número da rua. <Link href={linkDaLista}>Ver na lista</Link>
            </>
          ) : (
            <>
              {' '}
              Troque de aba ou de filtro. <Link href={linkDaLista}>Ver a lista</Link>
            </>
          )}
        </div>
      )}

      {pins && pins.length > 0 && visao && grupos.length === 0 && !selecionado && (
        <div className="mapa-erro card flutua small" role="status">
          <strong>Nenhum imóvel nesta área do mapa</strong>{' '}
          <button type="button" className="link-botao" onClick={afastar}>
            Afastar o mapa
          </button>
        </div>
      )}

      {pins && pins.length > 0 && totalNaAba !== undefined && totalNaAba > pins.length && (
        <p className="mapa-fora caption" data-testid="fora-do-mapa">
          {totalNaAba - pins.length === 1
            ? '1 imóvel sem endereço exato está só na lista.'
            : `${totalNaAba - pins.length} imóveis sem endereço exato estão só na lista.`}{' '}
          <Link href={linkDaLista}>Ver na lista</Link>
        </p>
      )}

      {erro && (
        <p className="mapa-erro card flutua small" role="alert">
          Não deu para carregar o mapa agora. <Link href={linkDaLista}>Ver a lista</Link>
        </p>
      )}

      {selecionado && (
        <div className="mapa-card" aria-live="polite">
          {card && card !== 'erro' ? (
            <CardDoPino card={card} perfilId={perfilId} />
          ) : card === 'erro' ? (
            <p className="card flutua small" style={{ padding: 16 }}>
              Não deu para abrir este imóvel agora.{' '}
              <Link href={`/imovel/${selecionado}?perfil=${perfilId}`}>Abrir a ficha</Link>
            </p>
          ) : (
            <div className="card flutua imovel" style={{ padding: 8 }} aria-label="Carregando">
              <div className="imovel-h">
                <div className="esq" style={{ height: 96, borderRadius: 12 }} />
                <div>
                  <div className="esq" style={{ height: 16, width: '80%' }} />
                  <div className="esq" style={{ height: 14, width: '50%', marginTop: 8 }} />
                  <div className="esq" style={{ height: 16, width: '70%', marginTop: 10 }} />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mapa-folha so-celular">
        <div className="mapa-folha-linha">
          <b>{rotuloDaFolha}</b>
          <Link className="small" href={linkDaLista}>
            <Icone nome="lista" pequeno />
            Ver lista
          </Link>
        </div>
      </div>
    </div>
  )
}

/** Card do pino tocado (mockup: foto à esquerda no celular, em cima no desktop). */
function CardDoPino({ card, perfilId }: { card: CardDoFeed; perfilId: string }) {
  const extra = complementoDoCard(card)
  return (
    <Link
      className="card flutua imovel"
      href={`/imovel/${card.id}?perfil=${perfilId}`}
      data-testid="card-do-pino"
    >
      <div className="imovel-h">
        <LugarDaFoto bairro={card.bairro} semCoordenada={false}>
          <div className="sobre-foto">
            <SeloResultado resultado={card.analisePendente ? 'pendente' : card.resultado} pequeno />
          </div>
        </LugarDaFoto>
        <div className="imovel-corpo">
          <p className="imovel-titulo">{card.titulo}</p>
          {card.bairro && (
            <p className="imovel-local">
              <Icone nome="pin" />
              {card.bairro}
            </p>
          )}
          <div className="imovel-preco">
            <strong className="num">
              {card.analisePendente ? 'Precisa ter cerca de ' : 'Precisa ter '}
              {moedaCurta(card.precisaTerCentavos)}
            </strong>
          </div>
          <p className="caption muted">{[extra, card.etapa].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
    </Link>
  )
}
