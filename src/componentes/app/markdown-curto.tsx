// Markdown curto dentro do app (regras da modalidade na ficha): GFM sem HTML cru (react-markdown
// escapa tudo). O `#` do texto repete o título do cartão e some; `##` vira um subtítulo pequeno.
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

const COMPONENTES: Components = {
  h1: () => null,
  h2: ({ children }) => (
    <p className="small" style={{ fontWeight: 600, marginTop: 8 }}>
      {children}
    </p>
  ),
  h3: ({ children }) => (
    <p className="small" style={{ fontWeight: 600 }}>
      {children}
    </p>
  ),
  p: ({ children }) => <p className="small">{children}</p>,
  ul: ({ children }) => (
    <ul className="small" style={{ listStyle: 'disc', paddingLeft: 18, display: 'grid', gap: 4 }}>
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol
      className="small"
      style={{ listStyle: 'decimal', paddingLeft: 18, display: 'grid', gap: 4 }}
    >
      {children}
    </ol>
  ),
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),
}

export function MarkdownCurto({ md }: { md: string }) {
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTES}>
        {md}
      </ReactMarkdown>
    </div>
  )
}
