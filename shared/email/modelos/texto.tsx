// Desenho dos textos da G (`docs/conteudo/emails.json`) nos e-mails (H3, pedido #88). Um texto é uma
// lista de frases com variáveis `{{nome}}`: aqui cada variável vira o valor dado; as que começam com
// `url` viram link (o mesmo endereço aparece escrito, como o texto da G pede), e quem chama pode
// trocar uma variável por um elemento (o selo colorido do resultado). Variável sem valor lança: o
// e-mail nunca sai com `{{x}}` sobrando (a mensagem vai para a DLQ).
import type { ReactNode } from 'react'
import { Link } from 'react-email'
import { preencherTexto, variaveisDoTexto, type TextoDeEmail } from '../../contratos/conteudo'
import { Botao, ESTILO, Moldura, Paragrafo } from './moldura'
import { AVISO_LEGAL, TEXTOS } from './textos'

export type Valores = Record<string, string>

const VARIAVEL = /\{\{([a-zA-Z][a-zA-Z0-9]*)\}\}/g

/** Se todas as variáveis do texto têm valor (ou elemento). */
export function temTodasAsVariaveis(
  texto: string,
  valores: Valores,
  elementos: Record<string, ReactNode> = {},
): boolean {
  return variaveisDoTexto(texto).every((nome) => nome in elementos || valores[nome] !== undefined)
}

/** Texto preenchido em elementos: links para as `url*` e os `elementos` dados no lugar da variável. */
export function Trecho(props: {
  texto: string
  valores: Valores
  elementos?: Record<string, ReactNode>
}): ReactNode {
  const { texto, valores, elementos = {} } = props
  const partes: ReactNode[] = []
  let desde = 0
  for (const achado of texto.matchAll(VARIAVEL)) {
    const nome = achado[1] as string
    const inicio = achado.index ?? 0
    if (inicio > desde) partes.push(texto.slice(desde, inicio))
    if (nome in elementos) {
      partes.push(<span key={`${nome}:${inicio}`}>{elementos[nome]}</span>)
    } else {
      const valor = valores[nome]
      if (valor === undefined) throw new Error(`falta a variável '${nome}' no texto`)
      partes.push(
        nome.startsWith('url') ? (
          <Link
            key={`${nome}:${inicio}`}
            href={valor}
            style={{ ...ESTILO.link, wordBreak: 'break-all' }}
          >
            {valor}
          </Link>
        ) : (
          valor
        ),
      )
    }
    desde = inicio + achado[0].length
  }
  if (desde < texto.length) partes.push(texto.slice(desde))
  return <>{partes}</>
}

/** Linhas do rodapé (alerta ou transacional) + o aviso legal. */
function linhasDoRodape(tipo: TextoDeEmail['rodape'], valores: Valores): ReactNode[] {
  return [
    ...TEXTOS.rodapes[tipo].map((linha, i) => (
      <Trecho key={`rodape:${i}`} texto={linha} valores={valores} />
    )),
    AVISO_LEGAL,
  ]
}

/**
 * Um e-mail inteiro a partir do texto do modelo: assunto como título, prévia, parágrafos, o conteúdo
 * do meio (`children`: as listas de imóveis dos alertas), botão, frases depois do botão e rodapé.
 * `valores` leva as variáveis do modelo e as do rodapé (`urlConta`, `urlDescadastro`, `urlPrivacidade`).
 */
export function EmailDeTexto(props: {
  texto: TextoDeEmail
  valores: Valores
  children?: ReactNode
}) {
  const { texto, valores, children } = props
  return (
    <Moldura
      previa={preencherTexto(texto.previa, valores)}
      titulo={preencherTexto(texto.assunto, valores)}
      rodape={linhasDoRodape(texto.rodape, valores)}
    >
      {texto.paragrafos.map((paragrafo, i) => (
        <Paragrafo key={`p:${i}`}>
          <Trecho texto={paragrafo} valores={valores} />
        </Paragrafo>
      ))}
      {children}
      {texto.botao ? (
        <Botao href={preencherTexto(texto.botao.url, valores)}>
          {preencherTexto(texto.botao.rotulo, valores)}
        </Botao>
      ) : null}
      {texto.depoisDoBotao.map((frase, i) => (
        <Paragrafo key={`d:${i}`} fraco>
          <Trecho texto={frase} valores={valores} />
        </Paragrafo>
      ))}
    </Moldura>
  )
}
