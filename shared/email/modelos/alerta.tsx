// E-mail de alerta imediato e dos resumos diário e semanal (H2/H3; notificacoes.md §2). Até 5 imóveis,
// cada um num bloco com o motivo, o resultado no perfil (cor + palavra, nunca só cor), tipo, lugar,
// preço e data do leilão, e o link para a ficha. Sem foto (a Caixa não tem; D11) e sem logo de
// leiloeiro (D37). Só dados do catálogo e do próprio destinatário.
import { Link, Section, Text } from 'react-email'
import { reaisCurto } from '../../regras/formato'
import type { DadosDoAlerta, ImovelDoAlerta } from './dados'
import { Botao, COR, ESTILO, Moldura, Paragrafo } from './moldura'
import { ALERTA, MOTIVO, RESULTADO, TIPO } from './textos'
import { dataEmSaoPaulo } from './util'

export type VarianteDoAlerta = 'imediato' | 'diario' | 'semanal'

function Selo({ resultado }: { resultado: NonNullable<ImovelDoAlerta['resultado']> }) {
  const cor = COR[resultado]
  return (
    <span
      style={{
        display: 'inline-block',
        backgroundColor: cor.fundo,
        color: cor.texto,
        borderRadius: '999px',
        padding: '2px 10px',
        fontSize: '12px',
        lineHeight: '16px',
        fontWeight: 600,
      }}
    >
      {RESULTADO[resultado]}
    </span>
  )
}

function Imovel({ item, urlBase }: { item: ImovelDoAlerta; urlBase: string }) {
  const tipo = TIPO[item.tipo] ?? TIPO.outro
  const linhaDeBaixo = [
    item.perfil ? ALERTA.perfil(item.perfil) : null,
    item.dataLeilao ? ALERTA.leilaoEm(dataEmSaoPaulo(item.dataLeilao)) : null,
  ].filter(Boolean)
  return (
    <Section
      style={{
        backgroundColor: COR.bloco,
        borderRadius: '16px',
        padding: '16px 20px',
        margin: '0 0 12px',
      }}
    >
      <Text style={{ ...ESTILO.fraco, margin: '0 0 8px' }}>
        {MOTIVO[item.motivo]}
        {item.resultado ? (
          <>
            {'  '}
            <Selo resultado={item.resultado} />
          </>
        ) : null}
      </Text>
      <Text style={{ ...ESTILO.texto, margin: '0 0 4px', fontWeight: 600 }}>
        {tipo} · {item.local}
      </Text>
      <Text style={{ ...ESTILO.texto, margin: '0 0 4px', fontWeight: 600 }}>
        {item.precoCentavos !== null ? reaisCurto(item.precoCentavos) : ALERTA.semPreco}
      </Text>
      {linhaDeBaixo.length > 0 ? (
        <Text style={{ ...ESTILO.fraco, margin: '0 0 8px' }}>{linhaDeBaixo.join(' · ')}</Text>
      ) : null}
      <Link href={`${urlBase}/imovel/${encodeURIComponent(item.imovelId)}`} style={ESTILO.link}>
        {ALERTA.verImovel}
      </Link>
    </Section>
  )
}

export function assuntoDoAlerta(variante: VarianteDoAlerta, dados: DadosDoAlerta): string {
  return ALERTA[variante].assunto(dados.itens.length + dados.excedentes)
}

export function EmailDeAlerta(props: {
  variante: VarianteDoAlerta
  dados: DadosDoAlerta
  urlBase: string
}) {
  const { variante, dados, urlBase } = props
  const textos = ALERTA[variante]
  return (
    <Moldura
      previa={assuntoDoAlerta(variante, dados)}
      titulo={textos.titulo}
      rodape={{ descadastro: dados.urlDescadastro, preferencias: `${urlBase}/conta` }}
    >
      <Paragrafo>{textos.abertura}</Paragrafo>
      {dados.itens.map((item) => (
        <Imovel key={`${item.imovelId}:${item.motivo}`} item={item} urlBase={urlBase} />
      ))}
      {dados.excedentes > 0 ? (
        <>
          <Paragrafo>{ALERTA.excedentes(dados.excedentes)}</Paragrafo>
          <Botao href={`${urlBase}/inicio`}>{ALERTA.abrirFeed}</Botao>
        </>
      ) : null}
    </Moldura>
  )
}
