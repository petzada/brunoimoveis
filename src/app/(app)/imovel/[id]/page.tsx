// Ficha do imóvel (F6; mockup docs/telas/fatia1-feed-ficha.html › Ficha). Abas Resumo, Custos,
// Riscos e Documentos (Pergunte chega na fatia 4). Todo número mostra a origem: a citação do edital
// abre o trecho e a página dentro do app (com nomes e CPFs ocultos); os ajustes do usuário recalculam
// e ficam marcados, com "Desfazer" e "Voltar ao padrão".
import { cx } from '@/componentes/app/classes'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import type { Citacao as CitacaoDoContrato } from '@shared/contratos/dominio'
import type { ItemCusto, ResultadoFinanceiro } from '@shared/contratos/regras'
import { rastrear } from '@shared/rastreio'
import {
  AjustarReforma,
  AjustarValor,
  Desfazer,
  VoltarAoPadrao,
} from '@/componentes/app/ficha-cliente'
import {
  area,
  calendario,
  dataCompleta,
  moeda,
  moedaCurta,
  porcentagem,
  resumoDoPerfil,
  textoDaEtapa,
} from '@/componentes/app/formato'
import {
  AbaDocumentos,
  AbaRiscos,
  Citacao,
  LeituraPendente,
  PaginaDoDocumento,
  ResumoDaLeitura,
  SeloDoStatus,
  SemLeitura,
  type LinkDaPagina,
} from '@/componentes/app/ficha-leitura'
import { BlocoAluguel, BlocoMercado, BlocoProcessos } from '@/componentes/app/ficha-mercado'
import { BotaoFavorito } from '@/componentes/app/favoritar'
import { Pergunte } from '@/componentes/app/pergunte'
import { Icone } from '@/componentes/app/icone'
import { AVISO_LEGAL, Aviso, LugarDaFoto, SeloResultado, TopoDoApp } from '@/componentes/app/pecas'
import { carregarFicha, type Ficha } from '@/componentes/app/servidor/ficha'
import { ErroDoApp } from '@/componentes/app/servidor/http'
import { nomeDoPapel } from '@/componentes/app/leitura'
import { ocultarDadosPessoais } from '@/componentes/app/mascara'
import {
  carregarPagina,
  type CitacaoDaTela,
  type PaginaDaTela,
} from '@/componentes/app/servidor/leitura'
import { contextoDaPagina } from '@/componentes/app/servidor/pagina'

export const metadata = { title: 'Imóvel' }

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const ABAS = [
  { valor: 'resumo', rotulo: 'Resumo' },
  { valor: 'custos', rotulo: 'Custos' },
  { valor: 'riscos', rotulo: 'Riscos' },
  { valor: 'documentos', rotulo: 'Documentos' },
  { valor: 'pergunte', rotulo: 'Pergunte' },
] as const
type Aba = (typeof ABAS)[number]['valor']

const ehAba = (valor: unknown): valor is Aba => ABAS.some((aba) => aba.valor === valor)
const texto = (valor: string | string[] | undefined) => (typeof valor === 'string' ? valor : null)

export default async function PaginaDaFicha({ params, searchParams }: Props) {
  const { id } = await params
  const busca = await searchParams
  const pedido = typeof busca.perfil === 'string' ? busca.perfil : null
  const aba: Aba = ehAba(busca.aba) ? busca.aba : 'resumo'
  const docPedido = aba === 'documentos' ? texto(busca.doc) : null
  const paginaPedida = Number(texto(busca.p) ?? '1')
  const { sessao, perfis } = await contextoDaPagina(`/imovel/${id}`, pedido)
  if (!perfis) redirect('/comecar')
  const perfil = perfis.ativo

  let ficha: Ficha
  try {
    ficha = await carregarFicha(sessao, id, perfil)
  } catch (erro) {
    if (erro instanceof ErroDoApp && erro.status === 404) notFound()
    throw erro
  }
  await rastrear(
    sessao.ambiente.DB,
    'ficha_aberta',
    { imovelId: id, resultado: ficha.calculo?.resultado ?? null },
    sessao.usuarioId,
  ).catch(() => undefined)

  const { imovel, calculo, analise, leitura } = ficha
  const contexto = { imovelId: imovel.id, perfilId: perfil.id, ajustes: ficha.ajustes }
  const voltar = `/inicio?perfil=${perfil.id}`
  const linkDaAba = (valor: Aba) =>
    `/imovel/${imovel.id}?perfil=${perfil.id}${valor === 'resumo' ? '' : `&aba=${valor}`}`
  const linkDaPagina: LinkDaPagina = (documentoId, numero) =>
    `${linkDaAba('documentos')}&doc=${encodeURIComponent(documentoId)}&p=${numero}#pagina`

  // Página de um documento (aba Documentos): só documento do catálogo ligado a este imóvel.
  let pagina: PaginaDaTela | null = null
  let paginaNaoExiste = false
  if (docPedido) {
    try {
      pagina = await carregarPagina(sessao.ambiente, imovel.id, docPedido, paginaPedida)
    } catch (erro) {
      if (!(erro instanceof ErroDoApp && erro.status === 404)) throw erro
      paginaNaoExiste = true
    }
  }
  const semLeitura =
    analise.estado === 'pendente' ? (
      <LeituraPendente />
    ) : (
      <SemLeitura
        estado={analise.estado}
        temEdital={analise.temEdital}
        regraModalidade={analise.regraModalidade}
        nomeModalidade={imovel.nomeModalidade}
        linkOficial={imovel.linkOficial}
      />
    )
  const encerrado = imovel.status === 'encerrado'
  const pendente = analise.estado === 'pendente'
  const local = [imovel.bairro, `${imovel.cidade} · ${imovel.uf}`].filter(Boolean).join(', ')
  const linkExterno = imovel.editalUrl ?? imovel.linkOficial
  const rotuloExterno = imovel.editalUrl ? 'Ver no edital' : 'Ver no site oficial'
  const quantosAjustes = Object.keys(ficha.ajustes).length

  const selo = pendente ? (
    <SeloResultado resultado="pendente" />
  ) : calculo && !encerrado ? (
    <SeloResultado resultado={calculo.resultado} />
  ) : null

  const numeros = <Numeros ficha={ficha} />
  const dataDoLeilao = <DataDoLeilao ficha={ficha} />

  return (
    <>
      <div className="so-desktop">
        <TopoDoApp />
      </div>
      <main className="dficha" style={{ flex: 1 }}>
        <div className="grid gap-5 lg:gap-5">
          <Link
            href={voltar}
            className="small so-desktop"
            style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}
          >
            <Icone nome="esquerda" pequeno />
            Voltar para a lista
          </Link>
          <div className="h-foto">
            <LugarDaFoto
              bairro={imovel.bairro}
              semCoordenada={imovel.semCoordenada}
              encerrado={encerrado}
            />
            <div className="sobre-foto so-celular">
              <Link href={voltar} className="redondo" aria-label="Voltar para a lista">
                <Icone nome="esquerda" />
              </Link>
              <BotaoFavorito imovelId={imovel.id} inicial={ficha.favorito} />
            </div>
          </div>
          <div className="folha-ficha">
            {encerrado && (
              <Aviso
                tipo="neutro"
                icone="x"
                titulo={`Leilão encerrado${imovel.encerradoEm ? ` em ${dataCompleta(imovel.encerradoEm)}` : ''}`}
              >
                Os números ficam aqui como registro. Veja{' '}
                <Link href={voltar}>imóveis que cabem no seu bolso</Link>.
              </Aviso>
            )}
            <div className="titulo-ficha">
              <div>
                <h1>{imovel.titulo}</h1>
                <p className="imovel-local">
                  <Icone nome="pin" />
                  {imovel.endereco && !imovel.semCoordenada
                    ? `${imovel.endereco} · ${local}`
                    : local}
                </p>
              </div>
              <span className="so-celular">{selo}</span>
              <span className="so-desktop">
                <BotaoFavorito imovelId={imovel.id} inicial={ficha.favorito} cinza />
              </span>
            </div>
            <Caracteristicas ficha={ficha} />
            <div className="so-celular">{numeros}</div>
            <nav className="secoes" aria-label="Seções da ficha">
              {ABAS.map((item) => (
                <Link
                  key={item.valor}
                  href={linkDaAba(item.valor)}
                  className={cx('secao', aba === item.valor && 'is-sel')}
                  aria-current={aba === item.valor ? 'page' : undefined}
                  scroll={false}
                >
                  {item.rotulo}
                </Link>
              ))}
            </nav>
            {quantosAjustes > 0 && (
              <Aviso
                tipo="neutro"
                icone="lapis"
                titulo={`Conta com ${quantosAjustes === 1 ? '1 ajuste seu' : `${quantosAjustes} ajustes seus`}`}
              >
                O resultado e os números mudaram só para você.{' '}
                <VoltarAoPadrao contexto={contexto} />
              </Aviso>
            )}
            {aba === 'resumo' && (
              <Resumo
                ficha={ficha}
                contexto={contexto}
                dataDoLeilao={<div className="so-celular">{dataDoLeilao}</div>}
                linkDaPagina={linkDaPagina}
                linkDosRiscos={linkDaAba('riscos')}
                semLeitura={semLeitura}
              />
            )}
            {aba === 'custos' && (
              <Custos ficha={ficha} contexto={contexto} linkDaPagina={linkDaPagina} />
            )}
            {aba === 'riscos' && (
              <>
                <AbaRiscos
                  leitura={leitura}
                  linkDaPagina={linkDaPagina}
                  linkDePergunta={(q) => `${linkDaAba('pergunte')}&q=${encodeURIComponent(q)}`}
                  semLeitura={semLeitura}
                />
                <BlocoProcessos
                  processos={ficha.processos}
                  analisado={ficha.analise.estado === 'concluida'}
                />
              </>
            )}
            {aba === 'pergunte' &&
              (leitura.documentos.some((doc) => doc.textoStatus === 'pronto') ? (
                <Pergunte
                  endpoint={`/api/imoveis/${imovel.id}/chat`}
                  documentos={leitura.documentos.map((doc) => ({
                    id: doc.id,
                    rotulo: nomeDoPapel(doc.papel),
                    podeAbrir: doc.textoStatus === 'pronto',
                  }))}
                  baseDaPagina={linkDaAba('documentos')}
                  perguntaInicial={texto(busca.q) ?? undefined}
                />
              ) : (
                semLeitura
              ))}
            {aba === 'documentos' &&
              (pagina ? (
                <PaginaDoDocumento
                  pagina={pagina}
                  linkDaPagina={linkDaPagina}
                  linkDaLista={linkDaAba('documentos')}
                />
              ) : (
                <>
                  {paginaNaoExiste && (
                    <Aviso
                      tipo="atencao"
                      icone="alerta"
                      titulo="Não achamos essa página"
                      papel="alert"
                    >
                      O documento ou a página não existe mais neste imóvel. Escolha um documento
                      abaixo.
                    </Aviso>
                  )}
                  <AbaDocumentos
                    leitura={leitura}
                    linkDaPagina={linkDaPagina}
                    linkOficial={imovel.linkOficial}
                    semLeitura={semLeitura}
                  />
                </>
              ))}
          </div>
        </div>
        <aside className="card lateral so-desktop" aria-label="Seu bolso">
          <div className="flex items-center justify-between gap-2">
            {pendente ? (
              <SeloResultado resultado="pendente" />
            ) : calculo && !encerrado ? (
              <SeloResultado
                resultado={calculo.resultado}
                texto={
                  calculo.resultado === 'cabe'
                    ? 'Cabe no seu bolso'
                    : calculo.resultado === 'apertado'
                      ? 'Apertado'
                      : 'Não cabe'
                }
              />
            ) : (
              <span />
            )}
            <span className="caption muted">
              {resumoDoPerfil(perfil).split(' · ').slice(0, 2).join(' · ')}
            </span>
          </div>
          {numeros}
          {dataDoLeilao}
          {calculo && (
            <div className="custo-total" style={{ margin: 0 }}>
              <span>Custo total estimado</span>
              <strong>{moeda(calculo.financeiro.custoTotalCentavos)}</strong>
            </div>
          )}
          {encerrado ? (
            <Link href={voltar} className="btn btn-secondary btn-block">
              Ver os que cabem
            </Link>
          ) : (
            <a
              href={linkExterno}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary btn-block"
            >
              {rotuloExterno}
              <Icone nome="externo" pequeno />
            </a>
          )}
          <p className="caption muted">{AVISO_LEGAL}</p>
        </aside>
      </main>
      <div className="barra-acao so-celular">
        <div>
          <small>{encerrado ? 'Encerrado' : textoDaEtapa(imovel.etapa)}</small>
          <strong style={encerrado ? { color: 'var(--color-text-muted)' } : undefined}>
            {imovel.precoCentavos ? moeda(imovel.precoCentavos) : 'Preço no edital'}
          </strong>
        </div>
        {encerrado ? (
          <Link href={voltar} className="btn btn-secondary">
            Ver os que cabem
          </Link>
        ) : (
          <a
            href={linkExterno}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary"
          >
            {rotuloExterno}
          </a>
        )}
      </div>
    </>
  )
}

function retornoDoObjetivo(
  objetivo: Ficha['perfil']['objetivo'],
  financeiro: ResultadoFinanceiro,
): { rotulo: string; valor: string } | null {
  if (objetivo === 'revender' && financeiro.margemLiquida !== undefined) {
    return { rotulo: 'Margem estimada', valor: porcentagem(financeiro.margemLiquida) }
  }
  if (objetivo === 'alugar' && financeiro.yieldLiquidoAnual !== undefined) {
    return { rotulo: 'Retorno ao ano', valor: porcentagem(financeiro.yieldLiquidoAnual, 1) }
  }
  if (objetivo === 'morar' && financeiro.economiaCentavos !== undefined) {
    return { rotulo: 'Economia estimada', valor: moedaCurta(financeiro.economiaCentavos) }
  }
  return null
}

function Numeros({ ficha }: { ficha: Ficha }) {
  const { calculo, imovel, perfil } = ficha
  const pendente = ficha.analise.estado === 'pendente'
  const encerrado = imovel.status === 'encerrado'
  if (!calculo) {
    return (
      <dl className="nums">
        <div className="pend">
          <dt>Você precisa ter</dt>
          <dd>calculando</dd>
        </div>
        <div>
          <dt>{ficha.ajustes.lanceCentavos ? 'Seu lance' : 'Lance mínimo'}</dt>
          <dd>{imovel.precoCentavos ? moedaCurta(imovel.precoCentavos) : '—'}</dd>
        </div>
      </dl>
    )
  }
  const retorno = retornoDoObjetivo(perfil.objetivo, calculo.financeiro)
  const lance = ficha.ajustes.lanceCentavos ?? imovel.precoCentavos
  const maximo = calculo.lanceMaximo.lanceCentavos
  return (
    <dl className="nums">
      <div className={encerrado ? undefined : 'chave'}>
        <dt>
          {encerrado ? 'Precisava ter' : pendente ? 'Precisa ter, estimado' : 'Você precisa ter'}
        </dt>
        <dd>
          {pendente ? '~' : ''}
          {moedaCurta(calculo.financeiro.dinheiroNecessarioCentavos)}
        </dd>
      </div>
      {pendente ? (
        <div className="pend">
          <dt>{retorno?.rotulo ?? 'Retorno'}</dt>
          <dd>depois da leitura</dd>
        </div>
      ) : (
        <div className={retorno ? undefined : 'pend'}>
          <dt>{retorno?.rotulo ?? 'Retorno'}</dt>
          <dd>{retorno?.valor ?? 'sem dados'}</dd>
        </div>
      )}
      {!encerrado && (
        <>
          <div>
            <dt>{ficha.ajustes.lanceCentavos ? 'Seu lance' : 'Lance mínimo'}</dt>
            <dd>{lance ? moedaCurta(lance) : '—'}</dd>
          </div>
          {!pendente && (
            <div className={maximo ? undefined : 'pend'}>
              <dt>
                {perfil.objetivo === 'morar'
                  ? 'Lance máx. até o mercado'
                  : 'Lance máx. p/ sua margem'}
              </dt>
              <dd title={calculo.lanceMaximo.motivo ?? undefined}>
                {maximo ? moedaCurta(maximo) : 'não alcança'}
              </dd>
              {maximo && calculo.lanceMaximo.aviso ? (
                <dd className="nota" data-testid="aviso-lance-maximo">
                  Pela avaliação do banco, que costuma ser otimista
                </dd>
              ) : null}
            </div>
          )}
        </>
      )}
    </dl>
  )
}

function DataDoLeilao({ ficha }: { ficha: Ficha }) {
  const { etapa, nomeModalidade, status } = ficha.imovel
  if (status === 'encerrado') return null
  const cal = etapa.data ? calendario(etapa.data) : null
  return (
    <div className="data-leilao">
      <span className="cal" aria-hidden="true">
        {cal ? (
          <>
            <span>{cal.mes}</span>
            <b>{cal.dia}</b>
          </>
        ) : (
          <Icone nome="relogio" />
        )}
      </span>
      <p>
        <b>
          {etapa.rotulo === nomeModalidade ? nomeModalidade : `${nomeModalidade} · ${etapa.rotulo}`}
        </b>
        <br />
        {etapa.data
          ? `Data: ${dataCompleta(etapa.data)}`
          : 'Propostas enquanto o anúncio estiver aberto'}
      </p>
    </div>
  )
}

function Caracteristicas({ ficha }: { ficha: Ficha }) {
  const { quartos, vagas, areaM2 } = ficha.imovel
  const itens = [
    quartos
      ? { icone: 'cama' as const, texto: `${quartos} ${quartos === 1 ? 'quarto' : 'quartos'}` }
      : null,
    areaM2 ? { icone: 'regua' as const, texto: area(areaM2) } : null,
    vagas ? { icone: 'carro' as const, texto: `${vagas} ${vagas === 1 ? 'vaga' : 'vagas'}` } : null,
  ].filter((item) => item !== null)
  if (itens.length === 0) return null
  return (
    <div className="caract">
      {itens.map((item) => (
        <div key={item.texto}>
          <Icone nome={item.icone} />
          {item.texto}
        </div>
      ))}
    </div>
  )
}

type Contexto = { imovelId: string; perfilId: string; ajustes: Ficha['ajustes'] }

function Resumo({
  ficha,
  contexto,
  dataDoLeilao,
  linkDaPagina,
  linkDosRiscos,
  semLeitura,
}: {
  ficha: Ficha
  contexto: Contexto
  dataDoLeilao: React.ReactNode
  linkDaPagina: LinkDaPagina
  linkDosRiscos: string
  semLeitura: React.ReactNode
}) {
  const { analise, calculo } = ficha
  const riscos = analise.riscosAltos
  return (
    <>
      {analise.estado === 'pendente' && semLeitura}
      {analise.estado === 'concluida' &&
        (riscos.length > 0 ? (
          <Aviso
            tipo="risco"
            icone="triangulo"
            titulo={
              riscos.length === 1
                ? `1 risco alto: ${riscos[0]!.titulo.toLowerCase()}`
                : `${riscos.length} riscos altos`
            }
          >
            {riscos.length === 1 ? riscos[0]!.explicacao : riscos.map((r) => r.titulo).join(' · ')}{' '}
            <Link
              href={linkDosRiscos}
              scroll={false}
              style={{ color: 'inherit', textDecoration: 'underline' }}
            >
              Ver riscos
            </Link>
          </Aviso>
        ) : (
          <Aviso tipo="ok" icone="escudo" titulo="Nenhum risco alto encontrado">
            A leitura do edital não achou risco alto. Os médios e baixos aparecem na seção Riscos.
          </Aviso>
        ))}
      {(analise.estado === 'sem_analise' || analise.estado === 'falhou') && semLeitura}
      <ResumoDaLeitura leitura={ficha.leitura} linkDaPagina={linkDaPagina} />
      {!calculo && (
        <Aviso
          tipo="atencao"
          icone="alerta"
          titulo="Ainda não calculamos este imóvel"
          papel="status"
        >
          Os custos deste imóvel para o seu perfil ainda estão sendo calculados. Volte em alguns
          minutos.
        </Aviso>
      )}
      {calculo && ficha.perfil.objetivo === 'alugar' && (
        <BlocoAluguel
          mercado={ficha.mercado}
          financeiro={calculo.financeiro}
          yieldAlvo={ficha.aluguel.yieldAlvo}
          vacanciaMeses={ficha.aluguel.vacanciaMeses}
          administracao={ficha.aluguel.administracao}
        />
      )}
      {calculo && (
        <BlocoMercado
          mercado={ficha.mercado}
          financeiro={calculo.financeiro}
          objetivo={ficha.perfil.objetivo}
          tipo={ficha.imovel.tipo}
          ajustar={
            ficha.imovel.status !== 'encerrado' ? (
              <AjustarValor
                contexto={contexto}
                chave="valorMercadoCentavos"
                titulo="Quanto vale este imóvel?"
                explicacao="Se você conhece os preços da região, informe o valor de venda. Vale só para você e só para este imóvel."
                atualCentavos={calculo.financeiro.valorMercadoCentavos ?? null}
                rotuloDoBotao="Usar outro valor de venda"
              />
            ) : null
          }
          desfazer={
            contexto.ajustes.valorMercadoCentavos !== undefined ? (
              <Desfazer contexto={contexto} chave="valorMercadoCentavos" />
            ) : null
          }
        />
      )}
      {dataDoLeilao}
      <Aviso tipo="info" icone="info">
        {AVISO_LEGAL}
      </Aviso>
    </>
  )
}

const ORIGEM: Record<ItemCusto['origem'], string> = {
  edital: 'Edital',
  csv: 'Anúncio do leilão',
  regra: 'Regra',
  premissa: 'Premissa',
  usuario: 'Seu ajuste',
}

/** Chave do ajuste que mexe em cada item (para "Ajustar" e "Desfazer"). */
const AJUSTE_DO_ITEM: Record<string, 'nivelReforma' | 'lanceCentavos'> = {
  reforma: 'nivelReforma',
  lance: 'lanceCentavos',
}

/** Linhas de custo em que "o edital não fala" explica por que a conta usou uma premissa. */
const CUSTO_COM_SILENCIO_DO_EDITAL = new Set([
  'iptu_atrasado',
  'condominio_atrasado',
  'desocupacao',
])

function Custos({
  ficha,
  contexto,
  linkDaPagina,
}: {
  ficha: Ficha
  contexto: Contexto
  linkDaPagina: LinkDaPagina
}) {
  const { calculo } = ficha
  if (!calculo) {
    return (
      <Aviso tipo="atencao" icone="alerta" titulo="Ainda não calculamos este imóvel" papel="status">
        Os custos deste imóvel para o seu perfil ainda estão sendo calculados. Volte em alguns
        minutos.
      </Aviso>
    )
  }
  const { financeiro, padrao } = calculo
  const anteriores = new Map(padrao?.itens.map((item) => [item.chave, item.valorCentavos]))
  const retorno = retornoDoObjetivo(ficha.perfil.objetivo, financeiro)
  // A citação das regras vem crua (contrato `Citacao`): o selo, o trecho sem dado pessoal e o link
  // da página saem da leitura (documento ligado ao imóvel e com texto).
  const documentos = new Map(ficha.leitura.documentos.map((doc) => [doc.id, doc]))
  const citacaoDaTela = (citacao: CitacaoDoContrato): CitacaoDaTela => {
    const doc = documentos.get(citacao.documentoId)
    return {
      documentoId: citacao.documentoId,
      pagina: citacao.pagina,
      trecho: ocultarDadosPessoais(citacao.trecho),
      rotulo: `${nomeDoPapel(doc?.papel ?? 'edital')} p. ${citacao.pagina}`,
      podeAbrir: !!doc && doc.textoStatus === 'pronto',
    }
  }

  return (
    <>
      <ul className="extrato" aria-label="Custos">
        {financeiro.itens.map((item) => {
          const chaveDoAjuste = AJUSTE_DO_ITEM[item.chave]
          const ajustado = chaveDoAjuste ? contexto.ajustes[chaveDoAjuste] !== undefined : false
          const era = anteriores.get(item.chave)
          const statusDoItem = ficha.leitura.custos[item.chave]
          return (
            <li key={item.chave} className="custo">
              <span className="custo-rotulo">{item.rotulo}</span>
              <span className="custo-valor">{moeda(item.valorCentavos)}</span>
              <div className="custo-origem">
                {item.origem === 'edital' && item.citacoes?.length ? (
                  item.citacoes.map((citacao, i) => (
                    <Citacao key={i} citacao={citacaoDaTela(citacao)} linkDaPagina={linkDaPagina} />
                  ))
                ) : item.origem === 'usuario' || ajustado ? (
                  <span className="selo selo-sm s-ajuste">
                    <Icone nome="lapis" />
                    Seu ajuste
                  </span>
                ) : (
                  <span className="selo selo-sm s-neutro">
                    {item.origem === 'premissa' && <Icone nome="info" />}
                    {ORIGEM[item.origem]}
                  </span>
                )}
                {statusDoItem &&
                  (statusDoItem.status === 'nao_informado'
                    ? item.origem !== 'edital' &&
                      item.origem !== 'usuario' &&
                      CUSTO_COM_SILENCIO_DO_EDITAL.has(item.chave)
                    : item.origem === 'edital') && (
                    <SeloDoStatus
                      status={statusDoItem.status === 'verificado' ? null : statusDoItem.status}
                      conferidoEm={statusDoItem.conferidoEm}
                      oQueConferir={`o valor de "${item.rotulo.toLowerCase()}" no edital oficial.`}
                    />
                  )}
                {(item.origem === 'usuario' || ajustado) &&
                  era !== undefined &&
                  era !== item.valorCentavos && (
                    <span className="caption muted">era {moeda(era)}</span>
                  )}
                {chaveDoAjuste && ajustado ? (
                  <Desfazer contexto={contexto} chave={chaveDoAjuste} />
                ) : item.chave === 'reforma' ? (
                  <AjustarReforma
                    contexto={contexto}
                    porM2={ficha.reforma.porM2}
                    padrao={ficha.reforma.padrao}
                  />
                ) : item.chave === 'lance' && ficha.imovel.status !== 'encerrado' ? (
                  <AjustarValor
                    contexto={contexto}
                    chave="lanceCentavos"
                    titulo="Simular outro lance"
                    explicacao="Veja a conta com o lance que você pensa em dar. Vale só para você."
                    atualCentavos={item.valorCentavos}
                    rotuloDoBotao="Simular outro lance"
                  />
                ) : null}
              </div>
            </li>
          )
        })}
        {!financeiro.itens.some((item) => item.chave === 'reforma') && (
          <li className="custo">
            <span className="custo-rotulo">Reforma</span>
            <span className="custo-valor vazio">nenhuma</span>
            <div className="custo-origem">
              {contexto.ajustes.nivelReforma ? (
                <>
                  <span className="selo selo-sm s-ajuste">
                    <Icone nome="lapis" />
                    Seu ajuste
                  </span>
                  <Desfazer contexto={contexto} chave="nivelReforma" />
                </>
              ) : (
                <AjustarReforma
                  contexto={contexto}
                  porM2={ficha.reforma.porM2}
                  padrao={ficha.reforma.padrao}
                />
              )}
            </div>
          </li>
        )}
      </ul>
      <div className="custo-total">
        <span>Custo total estimado</span>
        <strong>{moeda(financeiro.custoTotalCentavos)}</strong>
      </div>
      {padrao && padrao.custoTotalCentavos !== financeiro.custoTotalCentavos && (
        <p className="caption muted">Sem os seus ajustes: {moeda(padrao.custoTotalCentavos)}.</p>
      )}
      <section aria-label="Resultado para o seu perfil">
        <div className="resultado-linha">
          <span>Dinheiro que você precisa ter</span>
          <strong>{moeda(financeiro.dinheiroNecessarioCentavos)}</strong>
        </div>
        {financeiro.valorMercadoCentavos !== undefined && (
          <div className="resultado-linha">
            <span>
              Valor de mercado
              {financeiro.valorMercadoOrigem === 'avaliacao'
                ? ' (avaliação do banco)'
                : financeiro.valorMercadoOrigem === 'usuario'
                  ? ' (seu ajuste)'
                  : ' (vendas no distrito)'}
            </span>
            <strong>{moeda(financeiro.valorMercadoCentavos)}</strong>
          </div>
        )}
        {financeiro.lucroLiquidoCentavos !== undefined && (
          <div className="resultado-linha">
            <span>Lucro líquido estimado</span>
            <strong>{moeda(financeiro.lucroLiquidoCentavos)}</strong>
          </div>
        )}
        {financeiro.aluguelMensalCentavos !== undefined && (
          <div className="resultado-linha">
            <span>Aluguel estimado por mês</span>
            <strong>{moeda(financeiro.aluguelMensalCentavos)}</strong>
          </div>
        )}
        {financeiro.aluguelMensalCentavos !== undefined &&
          contexto.ajustes.aluguelMensalCentavos === undefined &&
          ficha.mercado.aluguel && (
            // Crédito exigido pelo FipeZAP (mercado.md §2): só o número usado, com a fonte.
            <p className="caption muted">{ficha.mercado.aluguel.credito}.</p>
          )}
        {retorno && (
          <div className="resultado-linha">
            <span>{retorno.rotulo}</span>
            <strong>{retorno.valor}</strong>
          </div>
        )}
        <div className="resultado-linha">
          <span>
            {ficha.perfil.objetivo === 'morar'
              ? 'Lance máximo sem passar do valor de mercado'
              : 'Lance máximo para sua margem'}
          </span>
          <strong>
            {calculo.lanceMaximo.lanceCentavos
              ? moeda(calculo.lanceMaximo.lanceCentavos)
              : (calculo.lanceMaximo.motivo ?? 'não alcança')}
          </strong>
        </div>
        {calculo.lanceMaximo.lanceCentavos && calculo.lanceMaximo.aviso ? (
          <p className="caption">{calculo.lanceMaximo.aviso}</p>
        ) : null}
        {financeiro.valorMercadoOrigem === 'usuario' && contexto.ajustes.valorMercadoCentavos && (
          <p className="caption">
            Valor de mercado informado por você.{' '}
            <Desfazer contexto={contexto} chave="valorMercadoCentavos" />
          </p>
        )}
      </section>
      {financeiro.avisos.map((aviso) => (
        <Aviso key={aviso} tipo="atencao" icone="alerta">
          {aviso}
        </Aviso>
      ))}
      <p className="caption muted">{AVISO_LEGAL}</p>
    </>
  )
}
