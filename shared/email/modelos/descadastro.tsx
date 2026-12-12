// Página pública do link de descadastro (`/api/descadastro`, frente H; mockup "Descadastro" em
// `docs/telas/fatia5-conta-perfis-glossario-painel.html`). Mesma moldura visual dos e-mails, servida
// como página: HTML estático, sem script, sem imagem, sem fonte externa.
//
// O `GET` só mostra a confirmação (antivírus e pré-visualizações abrem links sozinhos; pedido #82b);
// quem desliga é o `POST` do botão ou o one-click do cliente de e-mail (RFC 8058).
import type { ReactNode } from 'react'
import { Body, Container, Head, Heading, Html, Link, Text } from 'react-email'
import { COR, ESTILO } from './moldura'
import { AVISO_LEGAL, DESCADASTRO, NOME_DO_PRODUTO } from './textos'

export type EstadoDaPaginaDeDescadastro =
  | { tipo: 'confirmar' }
  | { tipo: 'feito'; emailMascarado: string | null }
  | { tipo: 'religado' }
  | { tipo: 'semanal' }
  | { tipo: 'invalido' }

/** O que o botão da página pede ao `POST` (campo `acao`). */
export const ACOES_DO_DESCADASTRO = ['parar', 'desfazer', 'semanal'] as const
export type AcaoDoDescadastro = (typeof ACOES_DO_DESCADASTRO)[number]

const BOTAO_PRINCIPAL = {
  ...ESTILO.botao,
  border: 'none',
  cursor: 'pointer',
  fontFamily: 'inherit',
}
const BOTAO_SECUNDARIO = {
  ...BOTAO_PRINCIPAL,
  backgroundColor: COR.bloco,
  color: COR.texto,
}

function Formulario(props: {
  acaoDoFormulario: string
  acao: AcaoDoDescadastro
  secundario?: boolean
  children: ReactNode
}) {
  return (
    <form method="post" action={props.acaoDoFormulario} style={{ margin: '0 0 12px' }}>
      <input type="hidden" name="acao" value={props.acao} />
      <button type="submit" style={props.secundario ? BOTAO_SECUNDARIO : BOTAO_PRINCIPAL}>
        {props.children}
      </button>
    </form>
  )
}

function Pagina(props: { titulo: string; children: ReactNode }) {
  return (
    <Html lang="pt-BR">
      <Head>
        <title>{`${DESCADASTRO.tituloDaAba} · ${NOME_DO_PRODUTO}`}</title>
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        <meta name="robots" content="noindex" />
        <meta name="referrer" content="no-referrer" />
      </Head>
      <Body style={ESTILO.corpo}>
        <Container style={{ ...ESTILO.caixa, paddingTop: '48px' }}>
          <Text style={ESTILO.marca}>{NOME_DO_PRODUTO}</Text>
          <Heading as="h1" style={ESTILO.titulo}>
            {props.titulo}
          </Heading>
          {props.children}
          <Text style={{ ...ESTILO.rodape, marginTop: '40px' }}>{AVISO_LEGAL}</Text>
        </Container>
      </Body>
    </Html>
  )
}

/**
 * A página em cada estado. `acaoDoFormulario` é o endereço do `POST` (a própria rota com o token);
 * `urlBase` leva à conta e à entrada.
 */
export function PaginaDeDescadastro(props: {
  estado: EstadoDaPaginaDeDescadastro
  acaoDoFormulario: string
  urlBase: string
}) {
  const { estado, acaoDoFormulario, urlBase } = props
  const conta = (
    <Text style={ESTILO.fraco}>
      <Link href={`${urlBase}/conta`} style={ESTILO.link}>
        {DESCADASTRO.conta}
      </Link>
    </Text>
  )
  switch (estado.tipo) {
    case 'confirmar':
      return (
        <Pagina titulo={DESCADASTRO.confirmar.titulo}>
          <Text style={ESTILO.texto}>{DESCADASTRO.confirmar.corpo}</Text>
          <Formulario acaoDoFormulario={acaoDoFormulario} acao="parar">
            {DESCADASTRO.confirmar.botao}
          </Formulario>
          <Formulario acaoDoFormulario={acaoDoFormulario} acao="semanal" secundario>
            {DESCADASTRO.confirmar.semanal}
          </Formulario>
          {conta}
        </Pagina>
      )
    case 'feito':
      return (
        <Pagina titulo={DESCADASTRO.feito.titulo}>
          <Text style={ESTILO.texto}>{DESCADASTRO.feito.corpo(estado.emailMascarado)}</Text>
          <Formulario acaoDoFormulario={acaoDoFormulario} acao="desfazer" secundario>
            {DESCADASTRO.feito.desfazer}
          </Formulario>
          <Formulario acaoDoFormulario={acaoDoFormulario} acao="semanal" secundario>
            {DESCADASTRO.feito.semanal}
          </Formulario>
        </Pagina>
      )
    case 'religado':
      return (
        <Pagina titulo={DESCADASTRO.religado.titulo}>
          <Text style={ESTILO.texto}>{DESCADASTRO.religado.corpo}</Text>
          {conta}
        </Pagina>
      )
    case 'semanal':
      return (
        <Pagina titulo={DESCADASTRO.semanal.titulo}>
          <Text style={ESTILO.texto}>{DESCADASTRO.semanal.corpo}</Text>
          {conta}
        </Pagina>
      )
    case 'invalido':
      return (
        <Pagina titulo={DESCADASTRO.invalido.titulo}>
          <Text style={ESTILO.texto}>{DESCADASTRO.invalido.corpo}</Text>
          <Text style={{ margin: '24px 0' }}>
            <Link href={`${urlBase}/entrar`} style={ESTILO.botao}>
              {DESCADASTRO.invalido.botao}
            </Link>
          </Text>
        </Pagina>
      )
  }
}
