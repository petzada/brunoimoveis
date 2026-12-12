// Página pública do link de descadastro (`/api/descadastro`, frente H; mockup "Descadastro" em
// `docs/telas/fatia5-conta-perfis-glossario-painel.html`, AINDA NÃO APROVADO: exceção à D31 registrada
// no pedido #88, porque o descadastro é obrigatório). Mesma moldura visual dos e-mails, servida
// como página: HTML estático, sem script, sem imagem, sem fonte externa. Textos da G
// (`paginaDeDescadastro`); "desfazer" e "só o semanal" ainda com texto provisório (`COMPLEMENTOS`).
//
// O `GET` só mostra a confirmação (antivírus e pré-visualizações abrem links sozinhos; pedido #82b);
// quem desliga é o `POST` do botão ou o one-click do cliente de e-mail (RFC 8058).
import type { ReactNode } from 'react'
import { Body, Container, Head, Heading, Html, Link, Text } from 'react-email'
import { COR, ESTILO } from './moldura'
import { AVISO_LEGAL, COMPLEMENTOS, NOME_DO_PRODUTO, TEXTOS } from './textos'

const G = TEXTOS.paginaDeDescadastro
const EXTRA = COMPLEMENTOS.descadastro

export type EstadoDaPaginaDeDescadastro =
  | { tipo: 'confirmar' }
  | { tipo: 'feito' }
  | { tipo: 'religado' }
  | { tipo: 'semanal' }
  | { tipo: 'invalido' }
  | { tipo: 'erro' }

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
        <title>{`${EXTRA.tituloDaAba} · ${NOME_DO_PRODUTO}`}</title>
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
  const linkPara = (href: string, rotulo: string) => (
    <Text style={{ margin: '24px 0' }}>
      <Link href={href} style={ESTILO.link}>
        {rotulo}
      </Link>
    </Text>
  )
  switch (estado.tipo) {
    case 'confirmar':
      return (
        <Pagina titulo={G.confirmar.titulo}>
          <Text style={ESTILO.texto}>{G.confirmar.texto}</Text>
          <Formulario acaoDoFormulario={acaoDoFormulario} acao="parar">
            {G.confirmar.botao}
          </Formulario>
          <Formulario acaoDoFormulario={acaoDoFormulario} acao="semanal" secundario>
            {EXTRA.soSemanal}
          </Formulario>
        </Pagina>
      )
    case 'feito':
      return (
        <Pagina titulo={G.feito.titulo}>
          <Text style={ESTILO.texto}>{G.feito.texto}</Text>
          <Formulario acaoDoFormulario={acaoDoFormulario} acao="desfazer" secundario>
            {EXTRA.desfazer}
          </Formulario>
          <Formulario acaoDoFormulario={acaoDoFormulario} acao="semanal" secundario>
            {EXTRA.escolherSemanal}
          </Formulario>
          {G.feito.link ? linkPara(`${urlBase}/conta`, G.feito.link) : null}
        </Pagina>
      )
    case 'religado':
      return (
        <Pagina titulo={EXTRA.religado.titulo}>
          <Text style={ESTILO.texto}>{EXTRA.religado.texto}</Text>
          {G.feito.link ? linkPara(`${urlBase}/conta`, G.feito.link) : null}
        </Pagina>
      )
    case 'semanal':
      return (
        <Pagina titulo={EXTRA.semanal.titulo}>
          <Text style={ESTILO.texto}>{EXTRA.semanal.texto}</Text>
          {G.feito.link ? linkPara(`${urlBase}/conta`, G.feito.link) : null}
        </Pagina>
      )
    case 'invalido':
      return (
        <Pagina titulo={G.invalido.titulo}>
          <Text style={ESTILO.texto}>{G.invalido.texto}</Text>
          <Text style={{ margin: '24px 0' }}>
            <Link href={`${urlBase}/entrar`} style={ESTILO.botao}>
              {G.invalido.link ?? G.invalido.botao}
            </Link>
          </Text>
        </Pagina>
      )
    case 'erro':
      return (
        <Pagina titulo={G.erro.titulo}>
          <Text style={ESTILO.texto}>{G.erro.texto}</Text>
          <Formulario acaoDoFormulario={acaoDoFormulario} acao="parar">
            {G.erro.botao ?? G.confirmar.botao}
          </Formulario>
        </Pagina>
      )
  }
}
