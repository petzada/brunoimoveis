// /robo (público, D37, coleta.md §1): sobre o coletor. Texto da frente G em docs/conteudo/robo.json
// (cita o USER_AGENT real); mockup aprovado fatia5 › "Páginas de texto".
import type { Metadata } from 'next'
import { paginaDeTextoSchema } from '@shared/contratos/conteudo'
import roboJson from '../../../../docs/conteudo/robo.json'
import { dataDoDia } from '@/componentes/site/formatos'
import { Markdown } from '@/componentes/site/markdown'
import { MolduraDoSite } from '@/componentes/site/moldura'
import { SumarioDesk, SumarioRecolhido } from '@/componentes/site/sumario'
import t from '@/componentes/site/texto.module.css'
import { sumarioDoMarkdown } from '@/componentes/site/textos/documentos-legais'

const ROBO = paginaDeTextoSchema.parse(roboJson)

export const metadata: Metadata = { title: ROBO.titulo, description: ROBO.resumo }

export default function Robo() {
  const sumario = sumarioDoMarkdown(ROBO.textoMd)
  const indice = sumario.filter((item) => item.nivel === 2)
  return (
    <MolduraDoSite atual="/robo">
      <main className={t.corpo}>
        <SumarioDesk itens={indice} rotulo="Nesta página" />
        <article className={t.texto}>
          <h1>{ROBO.titulo}</h1>
          <p className={t.meta}>Atualizado em {dataDoDia(ROBO.versao)}</p>
          <SumarioRecolhido itens={indice} rotulo="Nesta página" />
          <Markdown md={ROBO.textoMd} sumario={sumario} />
        </article>
      </main>
    </MolduraDoSite>
  )
}
