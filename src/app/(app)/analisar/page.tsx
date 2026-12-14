// Analisar edital (F8; mockup aprovado docs/telas/fatia4-pergunte-upload-comparar.html, U1, U2 e
// U5): PDF de até 30 MB ou link, de qualquer leilão, inclusive judicial. Embaixo, as análises da
// pessoa (só ela vê) e a cota do mês.
import Link from 'next/link'
import { EnviarEdital } from '@/componentes/app/analisar-cliente'
import { diaMes, inteiro } from '@/componentes/app/formato'
import { Icone } from '@/componentes/app/icone'
import { Aviso, NavegacaoInferior, TopoDoApp } from '@/componentes/app/pecas'
import { analisesDoUsuario } from '@/componentes/app/servidor/upload-tela'
import { exigirUsuario } from '@/lib/sessao'
import type { ResumoDoUpload } from '@shared/contratos/upload'

export const metadata = { title: 'Analisar edital' }
export const dynamic = 'force-dynamic'

function nomeDaAnalise(item: ResumoDoUpload): string {
  if (item.numeroEdital) return `Edital nº ${item.numeroEdital}`
  if (item.urlOrigem) {
    try {
      const url = new URL(item.urlOrigem)
      const arquivo = url.pathname.split('/').filter(Boolean).at(-1)
      return arquivo ? decodeURIComponent(arquivo) : url.hostname
    } catch {
      return 'Edital enviado por link'
    }
  }
  return 'Edital enviado'
}

function situacaoDaAnalise(item: ResumoDoUpload): string {
  const quando = diaMes(item.criadaEm)
  if (item.status === 'concluida') return `Pronto · ${quando}`
  if (item.status === 'falhou') return `Não terminou · ${quando}`
  return `Lendo… · ${quando}`
}

const BENEFICIOS = [
  'Custo total com cada parcela explicada',
  'Riscos com a página do edital',
  'Perguntas sobre o edital',
]

export default async function Analisar() {
  const sessao = await exigirUsuario('/analisar')
  const { itens, cota } = await analisesDoUsuario(sessao)
  const esgotada = cota.restantes <= 0
  const titulo = 'Analise o edital de qualquer leilão'
  const subtitulo =
    'Inclusive judicial. A gente lê, calcula o que cabe no seu bolso e mostra os riscos com a página de cada um.'

  const lista = (
    <section aria-labelledby="suas-analises">
      <div className="sec" style={{ marginBottom: 4 }}>
        <h2 id="suas-analises" style={{ fontSize: 16, fontWeight: 500 }}>
          Suas análises
        </h2>
        <span className="caption muted">
          {inteiro(cota.usados)} de {inteiro(cota.limite)} este mês
        </span>
      </div>
      {itens.length === 0 ? (
        <p className="small muted">Os editais que você enviar aparecem aqui.</p>
      ) : (
        itens.map((item) => (
          <Link key={item.analiseId} className="doc-linha" href={`/analises/${item.analiseId}`}>
            <span className="capa">
              <Icone nome="doc" />
            </span>
            <div style={{ minWidth: 0 }}>
              <strong
                style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
              >
                {nomeDaAnalise(item)}
              </strong>
              <span>{situacaoDaAnalise(item)}</span>
            </div>
            <Icone nome="direita" />
          </Link>
        ))
      )}
    </section>
  )

  return (
    <>
      <TopoDoApp titulo="Analisar edital" atual="/analisar" />
      <main className="flex-1" id="conteudo">
        <div className="analisar">
          <div className="analisar-intro">
            <h1 className="titulo-passo">{titulo}</h1>
            <p className="small muted" style={{ marginTop: 6 }}>
              {subtitulo} <span className="so-desktop">O que você envia, só você vê.</span>
            </p>
            <div className="so-desktop" style={{ marginTop: 16 }}>
              {BENEFICIOS.map((b) => (
                <div key={b} className="etapa feita">
                  <span className="ponto">
                    <Icone nome="check" />
                  </span>
                  {b}
                </div>
              ))}
            </div>
          </div>
          <div className="analisar-envio">
            {esgotada ? <CotaEsgotada /> : null}
            <EnviarEdital esgotada={esgotada} />
          </div>
          <div className="analisar-lista">{lista}</div>
        </div>
      </main>
      <NavegacaoInferior atual="/analisar" />
    </>
  )
}

function CotaEsgotada() {
  return (
    <Aviso tipo="atencao" icone="alerta" titulo="Suas análises deste mês acabaram" papel="status">
      As análises prontas continuam abertas. Novas voltam no começo do próximo mês.
    </Aviso>
  )
}
