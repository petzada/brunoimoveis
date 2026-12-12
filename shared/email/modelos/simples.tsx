// Modelos de um assunto só (H3): `login` (link mágico, definitivo), `analise_pronta` (F8), conta
// apagada (LGPD), `lista_espera` e `convite`. Nenhum mostra o e-mail do destinatário nem dado de outra
// pessoa.
import { Link } from 'react-email'
import { Botao, ESTILO, Moldura, Paragrafo } from './moldura'
import { ANALISE_PRONTA, CONTA_APAGADA, CONVITE, LISTA_ESPERA, LOGIN } from './textos'

export function EmailDeLogin(props: { link: string; minutos: number }) {
  return (
    <Moldura previa={LOGIN.corpo(props.minutos)} titulo={LOGIN.titulo}>
      <Paragrafo>{LOGIN.corpo(props.minutos)}</Paragrafo>
      <Botao href={props.link}>{LOGIN.botao}</Botao>
      <Paragrafo fraco>{LOGIN.copiar}</Paragrafo>
      <Paragrafo fraco>
        <Link href={props.link} style={{ ...ESTILO.link, wordBreak: 'break-all' }}>
          {props.link}
        </Link>
      </Paragrafo>
      <Paragrafo fraco>{LOGIN.naoPediu}</Paragrafo>
    </Moldura>
  )
}

export function EmailDeAnalisePronta(props: { link: string; diasDeRetencao: number }) {
  return (
    <Moldura previa={ANALISE_PRONTA.corpo} titulo={ANALISE_PRONTA.titulo}>
      <Paragrafo>{ANALISE_PRONTA.corpo}</Paragrafo>
      <Botao href={props.link}>{ANALISE_PRONTA.botao}</Botao>
      <Paragrafo fraco>{ANALISE_PRONTA.retencao(props.diasDeRetencao)}</Paragrafo>
    </Moldura>
  )
}

export function EmailDeContaApagada() {
  return (
    <Moldura previa={CONTA_APAGADA.corpo} titulo={CONTA_APAGADA.titulo}>
      <Paragrafo>{CONTA_APAGADA.corpo}</Paragrafo>
      <Paragrafo>{CONTA_APAGADA.depois}</Paragrafo>
      <Paragrafo fraco>{CONTA_APAGADA.naoPediu}</Paragrafo>
    </Moldura>
  )
}

export function EmailDaListaDeEspera(props: { desde: string | null; glossario: string }) {
  return (
    <Moldura previa={LISTA_ESPERA.recebemos(props.desde)} titulo={LISTA_ESPERA.titulo}>
      <Paragrafo>{LISTA_ESPERA.recebemos(props.desde)}</Paragrafo>
      <Paragrafo>{LISTA_ESPERA.aosPoucos}</Paragrafo>
      <Paragrafo>{LISTA_ESPERA.glossario}</Paragrafo>
      <Botao href={props.glossario}>{LISTA_ESPERA.botao}</Botao>
      <Paragrafo fraco>{LISTA_ESPERA.naoPediu}</Paragrafo>
    </Moldura>
  )
}

export function EmailDeConvite(props: { link: string }) {
  return (
    <Moldura previa={CONVITE.corpo} titulo={CONVITE.titulo}>
      <Paragrafo>{CONVITE.corpo}</Paragrafo>
      <Botao href={props.link}>{CONVITE.botao}</Botao>
      <Paragrafo>{CONVITE.depois}</Paragrafo>
      <Paragrafo fraco>{CONVITE.naoEsperava}</Paragrafo>
    </Moldura>
  )
}
