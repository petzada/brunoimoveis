// Markdown das páginas de texto (GFM, sem HTML cru: react-markdown escapa tudo). Os títulos `##` e
// `###` recebem as âncoras do sumário (`sumarioDoMarkdown`), pelo texto do título e na ordem em que
// aparecem; tabelas rolam para o lado no celular.
import Link from 'next/link'
import type { ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { ItemDoSumario } from './textos/documentos-legais'
import t from './texto.module.css'

function textoDe(no: ReactNode): string {
  if (typeof no === 'string' || typeof no === 'number') return String(no)
  if (Array.isArray(no)) return no.map(textoDe).join('')
  if (no && typeof no === 'object' && 'props' in no) {
    return textoDe((no as { props: { children?: ReactNode } }).props.children)
  }
  return ''
}

export function Markdown({
  md,
  sumario = [],
  rebaixar = false,
}: {
  md: string
  /** Âncoras dos títulos, na ordem do texto (as mesmas do sumário). */
  sumario?: ItemDoSumario[]
  /** Documento secundário da página (aviso, LIA): `##` vira `h3` para a hierarquia não pular. */
  rebaixar?: boolean
}) {
  const fila = new Map<string, string[]>()
  for (const item of sumario) {
    const lista = fila.get(item.titulo) ?? []
    lista.push(item.ancora)
    fila.set(item.titulo, lista)
  }
  const ancora = (filhos: ReactNode) => {
    const chave = textoDe(filhos).replace(/[*_`]/g, '').trim()
    return fila.get(chave)?.shift()
  }
  const componentes: Components = {
    h1: ({ children }) => <h2>{children}</h2>,
    h2: ({ children }) =>
      rebaixar ? (
        <h3 id={ancora(children)}>{children}</h3>
      ) : (
        <h2 id={ancora(children)}>{children}</h2>
      ),
    h3: ({ children }) =>
      rebaixar ? (
        <h4 id={ancora(children)}>{children}</h4>
      ) : (
        <h3 id={ancora(children)}>{children}</h3>
      ),
    table: ({ children }) => (
      <div className={t.tabela} tabIndex={0} role="region" aria-label="Tabela">
        <table>{children}</table>
      </div>
    ),
    a: ({ href, children }) =>
      href && (href.startsWith('/') || href.startsWith('#')) ? (
        <Link href={href}>{children}</Link>
      ) : (
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      ),
  }
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={componentes}>
      {md}
    </ReactMarkdown>
  )
}
