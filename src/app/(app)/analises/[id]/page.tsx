// Edital enviado (F8; mockup aprovado docs/telas/fatia4-pergunte-upload-comparar.html, U3, U4 e
// A1): enquanto lê, as etapas (e o aviso de PDF escaneado); se falhar, o motivo e a saída; pronto,
// a ficha do edital com os números do perfil ativo, riscos, documentos e Pergunte. Só o dono vê.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ehIdCom } from '@shared/contratos/ids'
import type { MotivoDaFalhaDoUpload, SituacaoDoUpload } from '@shared/contratos/upload'
import { cx } from '@/componentes/app/classes'
import {
  AbaDocumentos,
  AbaRiscos,
  PaginaDoDocumento,
  ResumoDaLeitura,
  type LinkDaPagina,
} from '@/componentes/app/ficha-leitura'
import { ApagarAnalise, AtualizarEnquantoLe } from '@/componentes/app/analise-enviada-cliente'
import { dataCompleta, inteiro, moedaCurta, porcentagem } from '@/componentes/app/formato'
import { Icone } from '@/componentes/app/icone'
import { nomeDoPapel } from '@/componentes/app/leitura'
import {
  AVISO_LEGAL,
  Aviso,
  NavegacaoInferior,
  SeloResultado,
  TopoDeTela,
  TopoDoApp,
} from '@/componentes/app/pecas'
import { Pergunte } from '@/componentes/app/pergunte'
import { ErroDoApp } from '@/componentes/app/servidor/http'
import { carregarPaginaDoUpload, type PaginaDaTela } from '@/componentes/app/servidor/leitura'
import { contextoDaPagina } from '@/componentes/app/servidor/pagina'
import { carregarAnaliseEnviada, type AnaliseEnviada } from '@/componentes/app/servidor/upload-tela'

export const metadata = { title: 'Edital enviado' }
export const dynamic = 'force-dynamic'

type Props = {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

const ABAS = [
  { valor: 'resumo', rotulo: 'Resumo' },
  { valor: 'riscos', rotulo: 'Riscos' },
  { valor: 'documentos', rotulo: 'Documentos' },
  { valor: 'pergunte', rotulo: 'Pergunte' },
] as const
type Aba = (typeof ABAS)[number]['valor']
const ehAba = (v: unknown): v is Aba => ABAS.some((a) => a.valor === v)

const TEXTO_DA_FALHA: Record<MotivoDaFalhaDoUpload, string> = {
  paginas_demais:
    'O PDF tem mais de 300 páginas. Envie só o edital, sem os anexos, ou o link da página do lote.',
  sem_texto:
    'Não conseguimos ler o texto deste PDF. Se ele for uma foto ou digitalização ruim, tente outra versão do edital ou o link.',
  documento_ausente: 'O arquivo não chegou inteiro até a leitura. Envie de novo.',
  analise:
    'O serviço de leitura parou no meio. Envie o mesmo arquivo de novo; se a leitura não chegou a começar, esta análise não conta na sua cota.',
}

function nomeDoArquivo(situacao: SituacaoDoUpload): string {
  const origem = situacao.documentos[0]?.urlOrigem
  if (origem) {
    try {
      const url = new URL(origem)
      return decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? url.hostname)
    } catch {
      return 'Edital enviado por link'
    }
  }
  return 'Edital enviado'
}

function Arquivo({ situacao }: { situacao: SituacaoDoUpload }) {
  const paginas = situacao.documentos.reduce((soma, d) => soma + (d.paginas ?? 0), 0)
  return (
    <div className="arquivo">
      <span className="ic">
        <Icone nome="doc" />
      </span>
      <div>
        <strong>{nomeDoArquivo(situacao)}</strong>
        <span className="caption muted">
          {paginas > 0 ? `${inteiro(paginas)} páginas` : 'Contando as páginas…'} · enviado em{' '}
          {dataCompleta(situacao.criadaEm)}
        </span>
      </div>
    </div>
  )
}

function Processando({ situacao }: { situacao: SituacaoDoUpload }) {
  const lendo = situacao.etapa === 'lendo_documento'
  const escaneadas = situacao.documentos.reduce((s, d) => s + (d.paginasEscaneadas ?? 0), 0)
  const passo = lendo ? 2 : 3
  const etapas = [
    'Arquivo recebido',
    'Lendo o edital',
    'Conferindo cada número',
    'Calculando custos e riscos',
  ]
  return (
    <>
      <AtualizarEnquantoLe />
      <Arquivo situacao={situacao} />
      <div className="card" style={{ padding: 16 }} role="status" aria-live="polite">
        <div className="passos" style={{ marginBottom: 12 }} aria-hidden="true">
          {etapas.map((_e, i) => (
            <i key={i} className={cx(i + 1 < passo && 'feito')} />
          ))}
        </div>
        {etapas.map((texto, i) => {
          const n = i + 1
          const estado = n < passo ? 'feita' : n === passo ? 'agora' : ''
          return (
            <div key={texto} className={cx('etapa', estado)}>
              <span className="ponto">{n < passo ? <Icone nome="check" pequeno /> : n}</span>
              {texto}
            </div>
          )
        })}
      </div>
      {situacao.escaneado ? (
        <Aviso
          tipo="neutro"
          icone="relogio"
          titulo={
            escaneadas > 0
              ? `${inteiro(escaneadas)} ${escaneadas === 1 ? 'página é imagem' : 'páginas são imagem'} (escaneadas)`
              : 'Há páginas escaneadas'
          }
        >
          Lemos página por página, então demora mais. Pode sair da tela; mandamos um e-mail quando
          terminar.
        </Aviso>
      ) : (
        <p className="caption muted">
          Leva alguns minutos. Pode sair da tela; mandamos um e-mail quando terminar.
        </p>
      )}
      <Link className="btn btn-secondary btn-block" href="/inicio">
        Voltar ao início
      </Link>
    </>
  )
}

function Falhou({ situacao }: { situacao: SituacaoDoUpload }) {
  return (
    <>
      <Arquivo situacao={situacao} />
      <div
        className="card centro"
        style={{ padding: '24px 16px', display: 'grid', gap: 10, justifyItems: 'center' }}
        role="alert"
      >
        <div
          className="vazio-ilu"
          style={{
            width: 64,
            height: 64,
            background: 'var(--color-danger-bg)',
            color: 'var(--color-danger)',
          }}
        >
          <Icone nome="alerta" />
        </div>
        <strong>Não conseguimos terminar a leitura</strong>
        <p className="small muted">{TEXTO_DA_FALHA[situacao.motivoDaFalha ?? 'analise']}</p>
        <Link className="btn btn-primary btn-block" href="/analisar">
          <Icone nome="atualizar" />
          Enviar de novo
        </Link>
      </div>
      <p className="caption muted centro">
        Se falhar de novo, escreva para a gente pelo Fale com a gente, na sua conta.
      </p>
    </>
  )
}

function Pronta({
  dados,
  aba,
  linkDaAba,
  linkDaPagina,
  pagina,
  paginaNaoExiste,
  perguntaInicial,
}: {
  dados: AnaliseEnviada
  aba: Aba
  linkDaAba: (a: Aba) => string
  linkDaPagina: LinkDaPagina
  pagina: PaginaDaTela | null
  paginaNaoExiste: boolean
  perguntaInicial?: string
}) {
  const { situacao, leitura, calculo } = dados
  const analise = situacao.analise!
  const natureza = analise.campos.natureza?.valor
  const judicial = natureza === 'judicial'
  const altos = leitura?.riscos.filter((r) => r.nivel === 'alto').length ?? 0
  const total = leitura?.riscos.length ?? 0
  const numero = leitura?.documentos.find((d) => d.papel === 'edital')?.titulo ?? 'Edital enviado'
  const semLeitura = (
    <Aviso tipo="neutro" icone="info">
      Este edital ainda não tem o que mostrar aqui.
    </Aviso>
  )
  if (!leitura) return semLeitura
  const f = calculo?.financeiro
  const retorno =
    f?.yieldLiquidoAnual !== undefined
      ? {
          rotulo: 'Retorno ao ano',
          valor: porcentagem(f.yieldLiquidoAnual, 1),
          lance: 'Lance máx. p/ seu retorno',
        }
      : f?.economiaCentavos !== undefined
        ? {
            rotulo: 'Economia',
            valor: moedaCurta(f.economiaCentavos),
            lance: 'Lance máx. até o valor',
          }
        : {
            rotulo: 'Margem estimada',
            valor: f?.margemLiquida !== undefined ? porcentagem(f.margemLiquida) : '—',
            lance: 'Lance máx. p/ sua margem',
          }

  return (
    <>
      <nav className="secoes" aria-label="Seções da análise">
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
      {aba === 'resumo' && (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span className="selo selo-sm s-neutro">
              <Icone nome="cadeado" />
              Só você vê
            </span>
            {natureza ? (
              <span className="selo selo-sm s-neutro">
                {judicial ? 'Leilão judicial' : 'Leilão extrajudicial'}
              </span>
            ) : null}
          </div>
          <div className="titulo-ficha">
            <div>
              <h2>{numero}</h2>
              <p className="imovel-local">
                <Icone nome="doc" />
                {nomeDoArquivo(situacao)}
              </p>
            </div>
            {calculo ? <SeloResultado resultado={calculo.resultado} /> : null}
          </div>
          {calculo ? (
            <>
              <dl className="nums">
                <div className="chave">
                  <dt>Você precisa ter</dt>
                  <dd>{moedaCurta(calculo.financeiro.dinheiroNecessarioCentavos)}</dd>
                </div>
                <div>
                  <dt>{retorno.rotulo}</dt>
                  <dd>{retorno.valor}</dd>
                </div>
                <div>
                  <dt>Lance mínimo ({calculo.lance.praca}ª praça)</dt>
                  <dd>{moedaCurta(calculo.lance.centavos)}</dd>
                </div>
                <div>
                  <dt>{retorno.lance}</dt>
                  <dd>
                    {calculo.lanceMaximoCentavos !== null
                      ? moedaCurta(calculo.lanceMaximoCentavos)
                      : '—'}
                  </dd>
                </div>
              </dl>
              <p className="caption muted">
                A conta usa a avaliação do edital como valor de venda (não temos vendas da região
                para um imóvel que não está no catálogo) e custos médios de SP onde o edital não
                diz.
              </p>
            </>
          ) : (
            <Aviso tipo="atencao" icone="alerta" titulo="Sem lance mínimo no edital">
              Não achamos o lance mínimo no edital, então não dá para calcular quanto você precisa
              ter. Os riscos e o que o edital diz estão abaixo.
            </Aviso>
          )}
          {judicial ? (
            <Aviso tipo="atencao" icone="alerta" titulo="Leilão judicial: regras do processo">
              Quem paga dívidas e como se paga o lance seguem o que o juiz definiu no edital.{' '}
              {total > 0 ? (
                <Link href={linkDaAba('riscos')} scroll={false}>
                  Veja {total === 1 ? 'o risco encontrado' : `os ${total} riscos encontrados`}.
                </Link>
              ) : null}
            </Aviso>
          ) : altos > 0 ? (
            <Aviso
              tipo="risco"
              icone="triangulo"
              titulo={`${altos} ${altos === 1 ? 'risco alto' : 'riscos altos'}`}
            >
              <Link href={linkDaAba('riscos')} scroll={false}>
                Ver os riscos
              </Link>
            </Aviso>
          ) : null}
          <ResumoDaLeitura leitura={leitura} linkDaPagina={linkDaPagina} />
          <p className="caption muted">
            Enviado em {dataCompleta(situacao.criadaEm)}
            {situacao.apagarEm ? ` · apagamos o arquivo em ${dataCompleta(situacao.apagarEm)}` : ''}
            . <ApagarAnalise analiseId={situacao.analiseId} comoLink />
          </p>
          <p className="caption muted">{AVISO_LEGAL}</p>
        </>
      )}
      {aba === 'riscos' && (
        <AbaRiscos
          leitura={leitura}
          linkDaPagina={linkDaPagina}
          linkDePergunta={(q) => `${linkDaAba('pergunte')}&q=${encodeURIComponent(q)}`}
          semLeitura={semLeitura}
        />
      )}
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
              <Aviso tipo="atencao" icone="alerta" titulo="Não encontramos essa página">
                Escolha um documento abaixo.
              </Aviso>
            )}
            <AbaDocumentos
              leitura={leitura}
              linkDaPagina={linkDaPagina}
              linkOficial={null}
              semLeitura={semLeitura}
            />
          </>
        ))}
      {aba === 'pergunte' && (
        <Pergunte
          endpoint={`/api/analises/${situacao.analiseId}/chat`}
          documentos={leitura.documentos.map((doc) => ({
            id: doc.id,
            rotulo: nomeDoPapel(doc.papel),
            podeAbrir: doc.textoStatus === 'pronto',
          }))}
          baseDaPagina={linkDaAba('documentos')}
          perguntaInicial={perguntaInicial}
        />
      )}
    </>
  )
}

export default async function AnaliseEnviadaPagina({ params, searchParams }: Props) {
  const { id } = await params
  const busca = await searchParams
  if (!ehIdCom('ana', id)) notFound()
  const { sessao, perfis } = await contextoDaPagina(`/analises/${id}`)
  let dados: AnaliseEnviada
  try {
    dados = await carregarAnaliseEnviada(sessao, id, perfis?.ativo ?? null)
  } catch (erro) {
    if (erro instanceof ErroDoApp && erro.status === 404) notFound()
    throw erro
  }
  const { situacao } = dados
  const aba: Aba = ehAba(busca.aba) ? busca.aba : 'resumo'
  const linkDaAba = (valor: Aba) => `/analises/${id}?aba=${valor}`
  const linkDaPagina: LinkDaPagina = (documentoId, numero) =>
    `${linkDaAba('documentos')}&doc=${encodeURIComponent(documentoId)}&p=${numero}#pagina`

  let pagina: PaginaDaTela | null = null
  let paginaNaoExiste = false
  const docPedido = typeof busca.doc === 'string' ? busca.doc : null
  if (aba === 'documentos' && docPedido && situacao.analise) {
    try {
      pagina = await carregarPaginaDoUpload(
        sessao.ambiente,
        sessao.usuarioId,
        situacao.analise,
        situacao.documentos.map((d) => d.id),
        docPedido,
        Number(typeof busca.p === 'string' ? busca.p : '1'),
      )
    } catch (erro) {
      if (!(erro instanceof ErroDoApp && erro.status === 404)) throw erro
      paginaNaoExiste = true
    }
  }

  const pronta = situacao.etapa === 'concluida'
  const titulo = pronta
    ? 'Edital enviado'
    : situacao.etapa === 'falhou'
      ? 'Análise do edital'
      : 'Analisando o edital'
  return (
    <>
      <div className="so-desktop" style={{ display: 'contents' }}>
        <TopoDoApp titulo={titulo} atual="/analisar" />
      </div>
      <div className="so-celular" style={{ display: 'contents' }}>
        <TopoDeTela
          titulo={titulo}
          voltar="/analisar"
          icone={pronta ? 'esquerda' : 'x'}
          rotuloVoltar="Voltar para Analisar"
          acao={pronta ? <ApagarAnalise analiseId={id} /> : undefined}
        />
      </div>
      <main
        className="pad coluna-estreita flex-1"
        id="conteudo"
        style={{ display: 'grid', gap: 16, alignContent: 'start' }}
        data-testid="analise-enviada"
      >
        <h1 className="sr-only">{titulo}</h1>
        {pronta ? (
          <Pronta
            dados={dados}
            aba={aba}
            linkDaAba={linkDaAba}
            linkDaPagina={linkDaPagina}
            pagina={pagina}
            paginaNaoExiste={paginaNaoExiste}
            perguntaInicial={typeof busca.q === 'string' ? busca.q : undefined}
          />
        ) : situacao.etapa === 'falhou' ? (
          <Falhou situacao={situacao} />
        ) : (
          <Processando situacao={situacao} />
        )}
      </main>
      <NavegacaoInferior atual="/analisar" />
    </>
  )
}
