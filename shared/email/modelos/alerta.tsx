// E-mail de alerta imediato e dos resumos diário e semanal (H2/H3; notificacoes.md §2). Até 5 imóveis,
// em duas listas (os que cabem no perfil e as mudanças nos favoritos), cada um com o motivo, o
// resultado no perfil (cor + palavra, nunca só cor), custo e lance, data do leilão e o link para a
// ficha. Sem foto (a Caixa não tem; D11) e sem logo de leiloeiro (D37). Só dados do catálogo e do
// próprio destinatário. Os textos são os da G (`TEXTOS.itemDeAlerta`, `motivos`, `selos`, `listas`).
import { Link, Section, Text } from 'react-email'
import { preencherTexto } from '../../contratos/conteudo'
import type { MotivoDeAlerta } from '../../contratos/notificacoes'
import type { ResultadoCompatibilidade } from '../../contratos/regras'
import { reaisCurto } from '../../regras/formato'
import type { DadosDoAlerta, ImovelDoAlerta } from './dados'
import { COR, ESTILO, Paragrafo } from './moldura'
import { EmailDeTexto, temTodasAsVariaveis, Trecho, type Valores } from './texto'
import { COMPLEMENTOS, TEXTOS, TIPO } from './textos'
import { dataHoraEmSaoPaulo } from './util'

export type ModeloDoAlerta = 'alerta_imediato' | 'resumo_diario' | 'resumo_semanal'

/** Motivos que vêm dos favoritos (lista "Mudou nos seus favoritos"); os outros são do perfil. */
const MOTIVOS_DE_FAVORITO: readonly MotivoDeAlerta[] = [
  'preco_caiu',
  'segunda_praca',
  'leilao_48h',
  'encerrado',
]

function Selo({ resultado }: { resultado: ResultadoCompatibilidade }) {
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
      {TEXTOS.selos[resultado]}
    </span>
  )
}

const reais = (centavos: number | null | undefined) =>
  centavos === null || centavos === undefined ? undefined : reaisCurto(centavos)

/** Valores das variáveis do item (`itemDeAlerta.variaveis` e `variaveisDosMotivos`). Ausente = sem dado. */
function valoresDoItem(item: ImovelDoAlerta, urlBase: string): Valores {
  const valores: Record<string, string | undefined> = {
    tipoImovel: TIPO[item.tipo] ?? TIPO.outro,
    // Sem bairro nem distrito: a cidade ocupa o lugar ("Casa em Campinas, Campinas" não sai;
    // `dadosDosItens` manda o distrito quando falta o bairro).
    bairro: item.bairro ?? item.cidade,
    cidade: item.cidade,
    nomePerfil: item.perfil ?? undefined,
    custoTotal: reais(item.custoTotalCentavos),
    lanceMinimo: reais(item.precoCentavos),
    precoAtual: reais(item.precoCentavos),
    precoAnterior: reais(item.precoAnteriorCentavos),
    dataLeilao: item.dataLeilao ? dataHoraEmSaoPaulo(item.dataLeilao) : undefined,
    urlFicha: `${urlBase}/imovel/${encodeURIComponent(item.imovelId)}`,
  }
  return Object.fromEntries(
    Object.entries(valores).filter((par): par is [string, string] => par[1] !== undefined),
  )
}

/**
 * As linhas do item, na ordem da G. Linha com variável sem dado sai (sem data, sem custo…); a linha do
 * selo, num favorito sem resultado no perfil, vira "Está nos seus favoritos".
 */
function linhasDoItem(item: ImovelDoAlerta, valores: Valores) {
  const favorito = MOTIVOS_DE_FAVORITO.includes(item.motivo)
  const textoDoMotivo = TEXTOS.motivos[item.motivo]
  const comMotivo: Valores = temTodasAsVariaveis(textoDoMotivo, valores)
    ? { ...valores, motivo: preencherTexto(textoDoMotivo, valores) }
    : valores
  const elementos = item.resultado ? { selo: <Selo resultado={item.resultado} /> } : undefined
  const linhas: { texto: string; elementos?: typeof elementos }[] = []
  for (const linha of TEXTOS.itemDeAlerta.linhas) {
    if (temTodasAsVariaveis(linha, comMotivo, elementos ?? {})) {
      linhas.push({ texto: linha, elementos })
    } else if (linha.includes('{{selo}}') && favorito) {
      linhas.push({ texto: TEXTOS.itemDeAlerta.linhaDoFavorito })
    }
  }
  return { linhas, valores: comMotivo }
}

function Imovel({ item, urlBase }: { item: ImovelDoAlerta; urlBase: string }) {
  const { linhas, valores } = linhasDoItem(item, valoresDoItem(item, urlBase))
  const { titulo, botao } = TEXTOS.itemDeAlerta
  return (
    <Section
      style={{
        backgroundColor: COR.bloco,
        borderRadius: '16px',
        padding: '16px 20px',
        margin: '0 0 12px',
      }}
    >
      <Text style={{ ...ESTILO.texto, margin: '0 0 8px', fontWeight: 600 }}>
        {preencherTexto(titulo, valores)}
      </Text>
      {linhas.map((linha, i) => (
        <Text key={i} style={{ ...ESTILO.fraco, margin: '0 0 4px' }}>
          <Trecho texto={linha.texto} valores={valores} elementos={linha.elementos} />
        </Text>
      ))}
      <Text style={{ ...ESTILO.fraco, margin: '8px 0 0' }}>
        <Link href={preencherTexto(botao.url, valores)} style={ESTILO.link}>
          {preencherTexto(botao.rotulo, valores)}
        </Link>
      </Text>
    </Section>
  )
}

function quantidadeTexto(n: number): string {
  return n === 1 ? '1 imóvel' : `${n} imóveis`
}

/** Variáveis do modelo e do rodapé de alerta. */
export function valoresDoAlerta(
  dados: DadosDoAlerta,
  contexto: { urlBase: string; agora: Date; dia: (instante: string | Date) => string },
): Valores {
  return {
    quantidadeTexto: quantidadeTexto(dados.itens.length + dados.excedentes),
    urlFeed: `${contexto.urlBase}/inicio`,
    data: contexto.dia(dados.janela ?? contexto.agora),
    urlConta: `${contexto.urlBase}/conta`,
    urlDescadastro: dados.urlDescadastro,
    urlPrivacidade: `${contexto.urlBase}/privacidade`,
  }
}

export function EmailDeAlerta(props: {
  modelo: ModeloDoAlerta
  dados: DadosDoAlerta
  valores: Valores
  urlBase: string
}) {
  const { modelo, dados, valores, urlBase } = props
  const texto = TEXTOS.modelos.find((t) => t.modelo === modelo)!
  const novos = dados.itens.filter((item) => !MOTIVOS_DE_FAVORITO.includes(item.motivo))
  const favoritos = dados.itens.filter((item) => MOTIVOS_DE_FAVORITO.includes(item.motivo))
  const lista = (titulo: string | undefined, itens: ImovelDoAlerta[], chave: string) =>
    itens.length === 0 ? null : (
      <Section key={chave} style={{ margin: '8px 0 16px' }}>
        {titulo ? (
          <Text style={{ ...ESTILO.texto, margin: '0 0 12px', fontWeight: 600 }}>{titulo}</Text>
        ) : null}
        {itens.map((item) => (
          <Imovel key={`${item.imovelId}:${item.motivo}`} item={item} urlBase={urlBase} />
        ))}
      </Section>
    )
  return (
    <EmailDeTexto texto={texto} valores={valores}>
      {lista(texto.listas?.novos, novos, 'novos')}
      {lista(texto.listas?.favoritos, favoritos, 'favoritos')}
      {dados.excedentes > 0 ? (
        <Paragrafo>{COMPLEMENTOS.excedentes(dados.excedentes)}</Paragrafo>
      ) : null}
    </EmailDeTexto>
  )
}
