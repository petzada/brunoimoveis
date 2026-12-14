// /termos e /privacidade (mockup aprovado fatia5 › "Páginas de texto"; textos finais da frente G em
// docs/legal/documentos.json). O documento principal da página vem primeiro; o aviso (em /termos) e a
// LIA (em /privacidade) entram como seções com âncora fixa (`#aviso`, `#lia`).
import documentosJson from '../../../docs/legal/documentos.json'
import { dataDoDia } from './formatos'
import { Markdown } from './markdown'
import { MolduraDoSite } from './moldura'
import { SumarioDesk, SumarioRecolhido, type ItemDoIndice } from './sumario'
import t from './texto.module.css'
import {
  conteudoDaPaginaLegal,
  lerDocumentosLegais,
  type PaginaLegal,
} from './textos/documentos-legais'

const DOCUMENTOS = lerDocumentosLegais(documentosJson)

export function conteudoLegal(pagina: PaginaLegal) {
  return conteudoDaPaginaLegal(DOCUMENTOS, pagina)
}

/** Índice da página: os `##` do documento principal e, de cada seção extra, o título e os `##`. */
export function indiceDaPagina(pagina: PaginaLegal): ItemDoIndice[] {
  const { secoes } = conteudoLegal(pagina)
  return secoes.flatMap((secao, i) =>
    i === 0
      ? secao.sumario.filter((item) => item.nivel === 2)
      : [
          { ancora: secao.ancora, titulo: secao.documento.titulo, nivel: 2 as const },
          ...secao.sumario
            .filter((item) => item.nivel === 2)
            .map((item) => ({ ...item, nivel: 3 as const })),
        ],
  )
}

export function PaginaDoTextoLegal({ pagina }: { pagina: PaginaLegal }) {
  const { versao, secoes } = conteudoLegal(pagina)
  const indice = indiceDaPagina(pagina)
  const [principal, ...extras] = secoes
  return (
    <MolduraDoSite atual={pagina}>
      <main className={t.corpo}>
        <SumarioDesk itens={indice} rotulo="Nesta página" />
        <article className={t.texto}>
          <h1>{principal!.documento.titulo}</h1>
          <p className={t.meta}>Vale desde {dataDoDia(versao)}</p>
          <SumarioRecolhido itens={indice} rotulo="Nesta página" />
          <div className={t.documento}>
            <Markdown md={principal!.documento.textoMd} sumario={principal!.sumario} />
          </div>
          {extras.map((secao) => (
            <section key={secao.ancora} className={t.documento} aria-labelledby={secao.ancora}>
              <h2 id={secao.ancora}>{secao.documento.titulo}</h2>
              <p className={t.meta}>Vale desde {dataDoDia(secao.documento.versao)}</p>
              <Markdown md={secao.documento.textoMd} sumario={secao.sumario} rebaixar />
            </section>
          ))}
        </article>
      </main>
    </MolduraDoSite>
  )
}
