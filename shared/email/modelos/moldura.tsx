// Moldura comum dos e-mails (H3) com react-email, seguindo o DESIGN.md: branco e preto, muito respiro,
// título grande e leve, botão preto em pílula, cor só no que tem significado (Cabe verde, Apertado
// âmbar, Não cabe cinza). Tudo com estilo inline (clientes de e-mail ignoram folhas externas), fonte
// do aparelho (Geist não carrega em e-mail), sem imagem, sem pixel e sem script: nenhum rastreador.
// Nunca logotipo de leiloeiro (D37).
import type { ReactNode } from 'react'
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from 'react-email'
import { AVISO_LEGAL, NOME_DO_PRODUTO, RODAPE } from './textos'

/** Papéis de `docs/telas/tokens.css` (só os que o e-mail usa). */
export const COR = {
  texto: '#111111',
  textoFraco: '#6b6b6b',
  fundo: '#ffffff',
  bloco: '#f4f4f4',
  borda: '#e8e8e8',
  primaria: '#111111',
  sobrePrimaria: '#ffffff',
  cabe: { fundo: '#e6f4ea', texto: '#1e6338' },
  apertado: { fundo: '#fdf0da', texto: '#8f5a06' },
  nao_cabe: { fundo: '#f0f0f0', texto: '#555555' },
} as const

export const FONTE =
  "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

export const ESTILO = {
  corpo: { margin: 0, padding: 0, backgroundColor: COR.fundo, fontFamily: FONTE, color: COR.texto },
  caixa: { maxWidth: '560px', margin: '0 auto', padding: '32px 20px' },
  marca: { margin: '0 0 32px', fontSize: '14px', lineHeight: '20px', fontWeight: 600 },
  titulo: { margin: '0 0 16px', fontSize: '24px', lineHeight: '30px', fontWeight: 500 },
  texto: { margin: '0 0 16px', fontSize: '16px', lineHeight: '24px', color: COR.texto },
  fraco: { margin: '0 0 12px', fontSize: '14px', lineHeight: '20px', color: COR.textoFraco },
  botao: {
    display: 'inline-block',
    backgroundColor: COR.primaria,
    color: COR.sobrePrimaria,
    borderRadius: '999px',
    padding: '14px 24px',
    fontSize: '16px',
    lineHeight: '20px',
    fontWeight: 600,
    textDecoration: 'none',
  },
  link: { color: COR.texto, textDecoration: 'underline' },
  linha: { borderColor: COR.borda, borderTopWidth: '1px', margin: '32px 0 20px' },
  rodape: { margin: '0 0 8px', fontSize: '12px', lineHeight: '16px', color: COR.textoFraco },
} as const

export interface LinksDoRodape {
  /** Link de descadastro de um clique (alertas e resumos). */
  descadastro?: string
  /** `/conta`, para mudar a frequência. */
  preferencias?: string
}

export function Moldura(props: {
  previa: string
  titulo: string
  children: ReactNode
  rodape?: LinksDoRodape
}) {
  const { previa, titulo, children, rodape } = props
  return (
    <Html lang="pt-BR">
      <Head>
        <meta name="color-scheme" content="light only" />
        <meta name="supported-color-schemes" content="light" />
      </Head>
      <Preview>{previa}</Preview>
      <Body style={ESTILO.corpo}>
        <Container style={ESTILO.caixa}>
          <Text style={ESTILO.marca}>{NOME_DO_PRODUTO}</Text>
          <Heading as="h1" style={ESTILO.titulo}>
            {titulo}
          </Heading>
          {children}
          <Hr style={ESTILO.linha} />
          {rodape?.descadastro || rodape?.preferencias ? (
            <Text style={ESTILO.rodape}>
              {RODAPE.porQueRecebe}{' '}
              {rodape.preferencias ? (
                <Link href={rodape.preferencias} style={ESTILO.link}>
                  {RODAPE.preferencias}
                </Link>
              ) : null}
              {rodape.preferencias && rodape.descadastro ? ' · ' : null}
              {rodape.descadastro ? (
                <Link href={rodape.descadastro} style={ESTILO.link}>
                  {RODAPE.descadastro}
                </Link>
              ) : null}
            </Text>
          ) : null}
          <Text style={ESTILO.rodape}>{AVISO_LEGAL}</Text>
        </Container>
      </Body>
    </Html>
  )
}

export function Paragrafo(props: { children: ReactNode; fraco?: boolean }) {
  return <Text style={props.fraco ? ESTILO.fraco : ESTILO.texto}>{props.children}</Text>
}

export function Botao(props: { href: string; children: ReactNode }) {
  return (
    <Section style={{ margin: '24px 0' }}>
      <Button href={props.href} style={ESTILO.botao}>
        {props.children}
      </Button>
    </Section>
  )
}
