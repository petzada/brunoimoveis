// Landing (/) — mockup aprovado docs/telas/fatia1-acesso.html (estilo Brickwise): título leve com
// foto dentro da frase, barra que faz a conta, mapa de SP com fotos nos pinos e o card do
// resultado, faixa de números ao vivo, "por que confiar" e a lista de espera.
// O mapa e os cards são ilustração (fotos livres, imóvel de exemplo): ficam fora da leitura de tela.
import {
  Bath,
  BedDouble,
  Check,
  ChevronRight,
  CircleAlert,
  MapPin,
  Ruler,
  ShieldCheck,
} from 'lucide-react'
import Link from 'next/link'
import { BarraConta } from './barra-conta'
import { contagem, tempoDesde } from './formatos'
import { fundo, FOTOS } from './fotos'
import { ListaEspera } from './lista-espera'
import { Logo } from './logo'
import type { NumerosDaLanding } from './numeros'
import { ProvedorSimulacao } from './simulacao'
import s from './site.module.css'

const ICONE = { strokeWidth: 1.75, 'aria-hidden': true } as const
const LINK_LISTA = '#lista-espera'

type Imagem = Parameters<typeof fundo>[0]

/** Pinos do mapa: posição em % da largura (o mockup é de 1280 px no computador e 375 px no celular). */
const PINOS_DESK: [Imagem, number, number][] = [
  [FOTOS.sobradosPin, 14.06, 150],
  [FOTOS.predioLaranjaPin, 25.78, 90],
  [FOTOS.predioVidroPin, 19.53, 300],
  [FOTOS.ruaCasasPin, 72.66, 130],
  [FOTOS.predioAltoPin, 81.25, 260],
  [FOTOS.predioTijoloPin, 10.94, 380],
]
const PINOS_CEL: [Imagem, number, number][] = [
  [FOTOS.sobradosPin, 8, 30],
  [FOTOS.predioVidroPin, 77.33, 60],
]

function Pinos({ pinos }: { pinos: [Imagem, number, number][] }) {
  return pinos.map(([foto, esquerda, topo], i) => (
    <span
      key={i}
      className={s.pinFoto}
      style={{ ...fundo(foto), left: `${esquerda}%`, top: topo }}
    />
  ))
}

function SeloCabe() {
  return (
    <span className={`${s.selo} ${s.seloCabe}`}>
      <Check {...ICONE} strokeWidth={2.2} />
      Cabe
    </span>
  )
}

function MapaDesk() {
  return (
    <div className={`${s.mapa} ${s.mapaDesk}`} style={fundo(FOTOS.mapaSp)} aria-hidden>
      <Pinos pinos={PINOS_DESK} />
      <span className={s.pinCont} style={{ left: '48.44%', top: 420 }}>
        23
      </span>
      <div className={`${s.card} ${s.flutua} ${s.cardMapaDesk}`}>
        <div className={s.foto} style={{ ...fundo(FOTOS.casaCard), height: 150 }}>
          <div className={s.sobreFoto}>
            <SeloCabe />
            <span className={s.selo}>Venda direta</span>
          </div>
        </div>
        <div className={s.imovelCorpo}>
          <p className={s.imovelTitulo}>Casa, 2 quartos</p>
          <p className={s.imovelLocal}>
            <MapPin {...ICONE} />
            Jaçanã, São Paulo
          </p>
          <div className={s.imovelMeta}>
            <span>
              <Ruler {...ICONE} />
              80 m²
            </span>
            <span>
              <BedDouble {...ICONE} />2
            </span>
            <span>
              <Bath {...ICONE} />1
            </span>
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: 12,
            }}
          >
            <div className={s.imovelPreco}>
              <strong>R$ 46 mil</strong>
              <span className={s.margemCabe}>margem 31%</span>
            </div>
            <span className={s.rotuloBotao}>Ver custos</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function MapaCel() {
  return (
    <div className={`${s.mapa} ${s.mapaCel}`} style={fundo(FOTOS.mapaSp)} aria-hidden>
      <Pinos pinos={PINOS_CEL} />
      <span className={s.pinCont} style={{ left: '66.67%', top: 140 }}>
        23
      </span>
      <div className={`${s.card} ${s.flutua} ${s.imovelH} ${s.cardMapaCel}`}>
        <div className={s.foto} style={{ ...fundo(FOTOS.casaCard), height: 80 }} />
        <div className={s.imovelCorpo}>
          <SeloCabe />
          <p className={s.imovelTitulo} style={{ fontSize: 15 }}>
            Casa, 2 quartos · Jaçanã
          </p>
          <div className={s.imovelPreco}>
            <strong style={{ fontSize: 15 }}>R$ 46 mil</strong>
            <span>margem 31%</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function Numeros({ numeros }: { numeros: NumerosDaLanding | null }) {
  const itens: [string, React.ReactNode][] = []
  if (numeros && numeros.imoveisSp > 0) {
    itens.push([
      contagem(numeros.imoveisSp),
      <>
        imóveis em leilão
        <br />
        em SP hoje
      </>,
    ])
  }
  if (numeros && numeros.fontes > 0) {
    itens.push([
      contagem(numeros.fontes),
      <>
        bancos e leiloeiros
        <br />
        acompanhados
      </>,
    ])
  }
  itens.push([
    'R$ 0',
    <>
      para entrar
      <br />
      na lista
    </>,
  ])
  const desde = numeros?.ultimaColetaEm ? tempoDesde(numeros.ultimaColetaEm) : null
  if (desde)
    itens.push([
      desde,
      <>
        desde a última
        <br />
        atualização
      </>,
    ])
  return (
    <dl className={s.numeros} style={{ '--colunas': itens.length } as React.CSSProperties}>
      {itens.map(([valor, rotulo], i) => (
        <div key={i}>
          <dt>{rotulo}</dt>
          <dd>{valor}</dd>
        </div>
      ))}
    </dl>
  )
}

function PorQueConfiar() {
  return (
    <section id="como-funciona" className={s.porque} aria-labelledby="porque-titulo">
      <div className={s.porqueTexto}>
        <div>
          <p className={s.sobretitulo}>Por que confiar na conta</p>
          <h2 id="porque-titulo">Leilão barato sai caro quando falta um custo na conta</h2>
        </div>
        <div>
          <p className={s.muted}>
            Comissão, ITBI, dívida de condomínio, desocupação, reforma. A gente soma tudo, mostra de
            onde veio cada valor e avisa o que o edital não diz.
          </p>
          <a href={LINK_LISTA} className={`${s.btn} ${s.btnPrimario}`}>
            Entrar na lista de espera
            <ChevronRight {...ICONE} width={16} height={16} />
          </a>
        </div>
      </div>
      <div className={s.bento}>
        <div className={s.bentoItem}>
          <figure className={s.trecho} style={{ margin: 0 }}>
            <blockquote style={{ margin: 0 }}>
              “…comissão de <mark>5% (cinco por cento)</mark> sobre o valor do arremate…”
            </blockquote>
            <figcaption className={s.trechoFonte}>Edital p. 4</figcaption>
          </figure>
          <h3>Cada custo com a página do edital</h3>
          <p>Toque no valor e leia o trecho de onde ele saiu.</p>
        </div>
        <div className={s.bentoItem}>
          <span className={s.icQuadrado} aria-hidden>
            <ShieldCheck strokeWidth={1.75} />
          </span>
          <h3>Riscos em português claro</h3>
          <p>Ocupado, dívida, direito de recompra: o que cada um significa para você.</p>
        </div>
        <div className={`${s.bentoItem} ${s.bentoLarga}`}>
          <div>
            <h3>Só o que cabe no seu bolso</h3>
            <p>Cabe, apertado ou não cabe, com quanto você precisa ter na mão, no total.</p>
          </div>
          <div className={s.mini} aria-hidden>
            <div className={`${s.card} ${s.imovelH} ${s.miniCard}`}>
              <div className={s.foto} style={fundo(FOTOS.predioTijoloMini)} />
              <div className={s.imovelCorpo}>
                <SeloCabe />
                <p className={s.imovelTitulo}>Apto 2 quartos</p>
                <p className={`${s.caption} ${s.muted}`}>Precisa ter R$ 41 mil</p>
              </div>
            </div>
            <div className={`${s.card} ${s.imovelH} ${s.miniCard}`}>
              <div className={s.foto} style={fundo(FOTOS.sobradosMini)} />
              <div className={s.imovelCorpo}>
                <span className={`${s.selo} ${s.seloApertado}`}>
                  <CircleAlert {...ICONE} strokeWidth={2.2} />
                  Apertado
                </span>
                <p className={s.imovelTitulo}>Casa 3 quartos</p>
                <p className={`${s.caption} ${s.muted}`}>Faltam R$ 6 mil</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

export function Landing({ numeros }: { numeros: NumerosDaLanding | null }) {
  const imoveis = numeros && numeros.imoveisSp > 0 ? contagem(numeros.imoveisSp) : null
  return (
    <ProvedorSimulacao>
      <div className={s.raiz}>
        <header className={s.topoCelular}>
          <Logo />
          <Link href="/entrar" className={`${s.btn} ${s.btnSecundario} ${s.btnSm}`}>
            Entrar
          </Link>
        </header>
        <header className={s.navDesk}>
          <Logo />
          <nav aria-label="Principal">
            <Link href="/" aria-current="page">
              Início
            </Link>
            <a href="#como-funciona">Como funciona</a>
            <Link href="/glossario">Glossário</Link>
          </nav>
          <div className={s.navAcoes}>
            <Link href="/entrar" className={`${s.btn} ${s.btnSecundario} ${s.btnSm}`}>
              Entrar
            </Link>
            <a href={LINK_LISTA} className={`${s.btn} ${s.btnPrimario} ${s.btnSm}`}>
              Lista de espera
              <ChevronRight {...ICONE} width={16} height={16} />
            </a>
          </div>
        </header>

        <main>
          <div className={s.heroi}>
            {imoveis ? (
              <p className={s.olho}>
                <span className={s.pontoVivo} aria-hidden />
                <span className={s.textoCel}>{imoveis} imóveis em SP hoje</span>
                <span className={s.textoDesk}>{imoveis} imóveis em leilão em São Paulo hoje</span>
              </p>
            ) : null}
            <h1>
              Imóveis de leilão que{' '}
              <span className={s.fotoPalavra} style={fundo(FOTOS.casaPalavra)} aria-hidden /> cabem
              no seu bolso
            </h1>
            <p className={s.heroiTexto}>
              <span className={s.textoCel}>
                Lemos o edital, somamos todos os custos e mostramos o que dá para comprar com o seu
                dinheiro.
              </span>
              <span className={s.textoDesk}>
                Lemos o edital de cada imóvel, somamos todos os custos e mostramos o que dá para
                comprar com o seu dinheiro. Cada número com a página de onde saiu.
              </span>
            </p>
            <BarraConta />
          </div>
          <MapaCel />
          <MapaDesk />

          <Numeros numeros={numeros} />
          <PorQueConfiar />

          <div className={s.listaCaixa}>
            <ListaEspera />
          </div>
        </main>

        <footer className={s.rodape}>
          <Logo />
          <span className={`${s.caption} ${s.muted}`}>
            Análise automática; não substitui advogado. Confira o edital oficial antes de dar lance.
          </span>
          <span className={`${s.caption} ${s.muted}`}>
            <Link href="/termos">Termos</Link> · <Link href="/privacidade">Privacidade</Link>
          </span>
        </footer>
      </div>
    </ProvedorSimulacao>
  )
}
