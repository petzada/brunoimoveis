// HTML neutro gerado do texto do e-mail (a MillionSend só mede abertura e clique com corpo HTML).
// Provisório do T0: os modelos definitivos (react-email, com o DESIGN.md) são da frente H em
// `shared/email/modelos/`. Tudo em tabela e estilo inline, fonte do aparelho e todo texto escapado.
import { escaparHtml, linhaEmHtml } from './html'

const FONTE = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
const TINTA = '#1f2328'
const FUNDO = '#f4f4f2'
const LINK = `color:${TINTA};text-decoration:underline;`

export interface ModeloDoTexto {
  /** Título no topo do cartão. */
  titulo?: string
}

/** O assunto sem prefixos de marcação ("[leiloes]"), para servir de título. */
export function tituloDoAssunto(assunto: string): string {
  return assunto.replace(/^\s*\[[^\]]*\]\s*/, '').trim()
}

/** Parágrafo por linha em branco; quebra simples vira `<br>`; endereços viram link. */
export function htmlDoTexto(texto: string, modelo: ModeloDoTexto = {}): string {
  const paragrafos = texto
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((bloco) => bloco.trim())
    .filter(Boolean)
    .map(
      (bloco) =>
        `<p style="margin:0 0 16px;font-family:${FONTE};font-size:16px;line-height:24px;color:${TINTA};">` +
        bloco
          .split('\n')
          .map((linha) => linhaEmHtml(linha, LINK))
          .join('<br>\n') +
        '</p>',
    )
    .join('\n')
  const titulo = modelo.titulo
    ? `<h1 style="margin:0 0 20px;font-family:${FONTE};font-size:22px;line-height:28px;color:${TINTA};">${escaparHtml(modelo.titulo)}</h1>\n`
    : ''
  return (
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    `<body style="margin:0;padding:0;background:${FUNDO};">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${FUNDO}"><tr><td align="center" style="padding:24px 12px;">` +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border-radius:12px;">' +
    `<tr><td style="padding:32px 28px;">\n${titulo}${paragrafos}\n</td></tr></table>` +
    '</td></tr></table></body></html>'
  )
}
