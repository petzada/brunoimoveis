import { describe, expect, it } from 'vitest'
import { escaparHtml } from './html'
import { htmlDoTexto, tituloDoAssunto } from './modelo-html'

describe('HTML do e-mail', () => {
  it('escapa tudo: <, >, &, aspas', () => {
    expect(escaparHtml(`<b>"Zé" & 'Cia'</b>`)).toBe(
      '&lt;b&gt;&quot;Zé&quot; &amp; &#39;Cia&#39;&lt;/b&gt;',
    )
    const html = htmlDoTexto('Oi <script>alert(1)</script> & tchau', { titulo: '<i>x</i>' })
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<i>x</i>')
    expect(html).toContain('Oi &lt;script&gt;alert(1)&lt;/script&gt; &amp; tchau')
  })

  it('parágrafo por linha em branco e <br> na quebra simples', () => {
    const html = htmlDoTexto('Linha 1\nLinha 2\n\n\nOutro parágrafo\r\nfim')
    expect(html.match(/<p /g)).toHaveLength(2)
    expect(html).toContain('Linha 1<br>\nLinha 2</p>')
    expect(html).toContain('Outro parágrafo<br>\nfim</p>')
  })

  it('http e https viram link; pontuação de fim de frase fica fora; outros esquemas não', () => {
    const html = htmlDoTexto(
      'Entre em https://leiloes.exemplo.invalid/app?a=1&b=2. Ou (http://exemplo.invalid/x), javascript:alert(1) e exemplo.invalid',
    )
    expect(html).toContain('<a href="https://leiloes.exemplo.invalid/app?a=1&amp;b=2" style="')
    expect(html).toContain('>https://leiloes.exemplo.invalid/app?a=1&amp;b=2</a>.')
    expect(html).toContain('(<a href="http://exemplo.invalid/x"')
    expect(html).toContain('</a>), javascript:alert(1) e exemplo.invalid')
    expect(html.match(/<a /g)).toHaveLength(2)
  })

  it('link não fecha o atributo com aspas', () => {
    const html = htmlDoTexto('https://x.invalid/"onmouseover="alert(1)')
    expect(html).not.toContain('"onmouseover')
    expect(html).toContain('<a href="https://x.invalid/"')
  })

  it('o título sai do assunto sem a marcação', () => {
    expect(tituloDoAssunto('[leiloes] Seu link de acesso')).toBe('Seu link de acesso')
  })
})
