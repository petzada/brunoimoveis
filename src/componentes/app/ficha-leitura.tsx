// Peças da ficha que mostram a leitura dos documentos (fatia 2): citação clicável, selos de status
// do campo, abas Riscos e Documentos, a página do documento com o trecho marcado e as tarjas, e os
// estados sem leitura. Componentes de servidor: o "abrir" de cada citação e de cada selo é um
// <details> (funciona sem JavaScript, no celular simples e no 4G fraco).
//
// Mockup aprovado: docs/telas/fatia1-feed-ficha.html › Ficha (Riscos, análise pendente, sem edital,
// selos "Não verificado" e "O edital não fala" em Custos). O detalhamento da aba Documentos e da
// página segue docs/telas/fatia2-ficha-riscos-documentos.html (rodada E2, ainda não aprovada).
import Link from 'next/link'
import type { StatusCampo } from '@shared/contratos/dominio'
import { cx } from './classes'
import { dataCompleta, diaMes } from './formato'
import { Icone } from './icone'
import { MarkdownCurto } from './markdown-curto'
import { pedacosDaTela } from './mascara'
import { AVISO_LEGAL, Aviso } from './pecas'
import type {
  CampoDaTela,
  CitacaoDaTela,
  DocumentoDaTela,
  LeituraDaFicha,
  PaginaDaTela,
  PaginasSemTextoDaTela,
  RiscoDaTela,
} from './servidor/leitura'

/** Monta o endereço da página de um documento dentro da ficha (aba Documentos). */
export type LinkDaPagina = (documentoId: string, pagina: number) => string

/** Texto com as tarjas de dado pessoal (bloco preto) e os trechos citados marcados. */
export function TextoMascarado({ texto, marcar = [] }: { texto: string; marcar?: string[] }) {
  return (
    <>
      {pedacosDaTela(texto, marcar).map((pedaco, i) => {
        const conteudo = pedaco.oculto ? (
          <span key={`o${i}`} className="pii" title="Dado pessoal oculto">
            {pedaco.texto.replace(/^\[|\]$/g, '')}
          </span>
        ) : (
          pedaco.texto
        )
        return pedaco.marcado ? <mark key={i}>{conteudo}</mark> : <span key={i}>{conteudo}</span>
      })}
    </>
  )
}

/** Selo da citação ("Edital p. 7"): toca e abre o trecho ali mesmo, com o link para a página. */
export function Citacao({
  citacao,
  linkDaPagina,
}: {
  citacao: CitacaoDaTela
  linkDaPagina: LinkDaPagina
}) {
  return (
    <details className="origem-citada">
      <summary
        className="selo selo-sm s-cit"
        aria-label={`${citacao.rotulo}, verificado no documento. Ver o trecho`}
      >
        <Icone nome="doc" />
        {citacao.rotulo}
      </summary>
      <div className="trecho">
        &ldquo;
        <TextoMascarado texto={citacao.trecho} />
        &rdquo;
        <div className="trecho-fonte">
          <span>{citacao.rotulo}</span>
          {citacao.podeAbrir && (
            <Link href={linkDaPagina(citacao.documentoId, citacao.pagina)} scroll={false}>
              Abrir página {citacao.pagina}
            </Link>
          )}
        </div>
      </div>
    </details>
  )
}

/**
 * Selo do status do campo. `verificado` não tem selo próprio: o selo da citação já diz de onde saiu.
 * "Não verificado" abre a explicação e o que conferir (DESIGN.md, decisão de 12/12).
 */
export function SeloDoStatus({
  status,
  conferidoEm,
  oQueConferir,
}: {
  status: StatusCampo | null
  conferidoEm?: string | null
  oQueConferir?: string
}) {
  if (status === 'nao_verificado') {
    return (
      <details className="origem-citada">
        <summary
          className="selo selo-sm s-medio"
          aria-label="Não verificado. O que isso quer dizer"
        >
          <Icone nome="alerta" />
          Não verificado
        </summary>
        <div className="trecho explica">
          <strong>Ainda não temos certeza desta informação</strong>
          <p>
            Duas leituras automáticas do documento chegaram a respostas diferentes. Contamos como
            risco até um especialista da equipe conferir, normalmente em até 1 dia útil; a ficha se
            atualiza sozinha.
          </p>
          {oQueConferir && (
            <p>
              <b>O que conferir:</b> {oQueConferir}
            </p>
          )}
        </div>
      </details>
    )
  }
  if (status === 'corrigido') {
    return (
      <span className="selo selo-sm s-cabe">
        <Icone nome="check" />
        Conferido por especialista{conferidoEm ? ` · ${diaMes(conferidoEm)}` : ''}
      </span>
    )
  }
  if (status === 'nao_informado') {
    return <span className="selo selo-sm s-neutro">O edital não fala</span>
  }
  return null
}

const MARCA_DO_NIVEL = {
  alto: { icone: 'triangulo', texto: 'Risco alto' },
  medio: { icone: 'alerta', texto: 'Risco médio' },
  baixo: { icone: 'info', texto: 'Risco baixo' },
} as const

/** Endereço da aba Pergunte com a pergunta já escrita ("Perguntar sobre isso"). */
export type LinkDePergunta = (pergunta: string) => string

function ItemDeRisco({
  risco,
  linkDaPagina,
  linkDePergunta,
}: {
  risco: RiscoDaTela
  linkDaPagina: LinkDaPagina
  linkDePergunta?: LinkDePergunta
}) {
  const marca = MARCA_DO_NIVEL[risco.nivel]
  return (
    <div className={cx('risco', risco.nivel)} data-testid="risco">
      <span className="marca-risco">
        <Icone nome={marca.icone} />
      </span>
      <h4>
        <span className="sr-only">{marca.texto}: </span>
        {risco.titulo}
      </h4>
      <p>{risco.explicacao}</p>
      <div className="cits">
        <SeloDoStatus
          status={risco.status === 'verificado' ? null : risco.status}
          conferidoEm={risco.conferidoEm}
          oQueConferir="o trecho citado no documento oficial, antes de dar lance."
        />
        {risco.citacoes.map((citacao, i) => (
          <Citacao key={i} citacao={citacao} linkDaPagina={linkDaPagina} />
        ))}
        {risco.termo && (
          <details className="origem-citada">
            <summary className="caption botao-link">
              O que é {risco.termo.termo.toLowerCase()}
            </summary>
            <div className="dica">
              <b>{risco.termo.termo}</b>
              <br />
              {risco.termo.curto}
            </div>
          </details>
        )}
      </div>
      {risco.status === 'nao_verificado' && (
        <p className="caption nota-atencao">
          A leitura e a conferência discordaram. Contamos como risco até um especialista revisar.
        </p>
      )}
      {linkDePergunta && risco.status !== 'verificado' && (
        <Link
          className="caption"
          href={linkDePergunta(`O que os documentos dizem sobre: ${risco.titulo.toLowerCase()}?`)}
          scroll={false}
        >
          Perguntar sobre isso
        </Link>
      )}
    </div>
  )
}

function contagem(riscos: RiscoDaTela[]) {
  const n = (nivel: RiscoDaTela['nivel']) => riscos.filter((r) => r.nivel === nivel).length
  return { alto: n('alto'), medio: n('medio'), baixo: n('baixo') }
}

/** Aba Riscos: em ordem de gravidade; cada um com cor, ícone e palavra (nunca só a cor). */
export function AbaRiscos({
  leitura,
  linkDaPagina,
  linkDePergunta,
  semLeitura,
}: {
  leitura: LeituraDaFicha
  linkDaPagina: LinkDaPagina
  linkDePergunta?: LinkDePergunta
  /** O que mostrar quando não há leitura concluída (pendente, falhou, sem edital). */
  semLeitura: React.ReactNode
}) {
  if (leitura.estado !== 'concluida') return <>{semLeitura}</>
  const { riscos, naoVerificados } = leitura
  const n = contagem(riscos)
  return (
    <>
      {leitura.atualizando && <AvisoAtualizando />}
      <AvisoPaginasSemTexto itens={leitura.paginasSemTexto} linkDaPagina={linkDaPagina} />
      {n.alto === 0 && (
        <Aviso tipo="ok" icone="escudo" titulo="Nenhum risco alto encontrado">
          {riscos.length + naoVerificados.length === 0
            ? 'A leitura dos documentos não achou pontos de atenção.'
            : `Lemos os documentos. ${
                riscos.length + naoVerificados.length === 1
                  ? 'Ficou 1 ponto de atenção.'
                  : `Ficaram ${riscos.length + naoVerificados.length} pontos de atenção.`
              }`}
        </Aviso>
      )}
      {riscos.length > 0 && (
        <div className="resumo-riscos" aria-label="Riscos por gravidade">
          {n.alto > 0 && (
            <span className="selo selo-sm s-alto">
              <Icone nome="triangulo" />
              {n.alto} {n.alto === 1 ? 'alto' : 'altos'}
            </span>
          )}
          {n.medio > 0 && (
            <span className="selo selo-sm s-medio">
              <Icone nome="alerta" />
              {n.medio} {n.medio === 1 ? 'médio' : 'médios'}
            </span>
          )}
          {n.baixo > 0 && (
            <span className="selo selo-sm s-baixo">
              <Icone nome="info" />
              {n.baixo} {n.baixo === 1 ? 'baixo' : 'baixos'}
            </span>
          )}
        </div>
      )}
      {riscos.length > 0 && (
        <div>
          {riscos.map((risco, i) => (
            <ItemDeRisco
              key={`${risco.codigo}-${i}`}
              risco={risco}
              linkDaPagina={linkDaPagina}
              linkDePergunta={linkDePergunta}
            />
          ))}
        </div>
      )}
      {naoVerificados.length > 0 && (
        <section aria-labelledby="pontos-nao-verificados">
          <h3 id="pontos-nao-verificados" className="titulo-bloco">
            Ainda não verificados
          </h3>
          <ListaDeCampos campos={naoVerificados} linkDaPagina={linkDaPagina} />
        </section>
      )}
      <p className="caption muted">{AVISO_LEGAL}</p>
    </>
  )
}

/** Lista "rótulo · valor · selos" dos campos lidos (Resumo e pontos não verificados). */
export function ListaDeCampos({
  campos,
  linkDaPagina,
}: {
  campos: CampoDaTela[]
  linkDaPagina: LinkDaPagina
}) {
  return (
    <ul className="extrato campos-lidos">
      {campos.map((campo) => (
        <li key={campo.chave} className="custo" data-testid={`campo-${campo.chave}`}>
          <span className="custo-rotulo">{campo.rotulo}</span>
          <span className={cx('custo-valor', campo.valor === null && 'vazio')}>
            {campo.valor ?? 'não informado'}
          </span>
          <div className="custo-origem">
            <SeloDoStatus
              status={campo.status === 'verificado' ? null : campo.status}
              conferidoEm={campo.conferidoEm}
              oQueConferir={`"${campo.rotulo.toLowerCase()}" no edital oficial.`}
            />
            {campo.citacoes.map((citacao, i) => (
              <Citacao key={i} citacao={citacao} linkDaPagina={linkDaPagina} />
            ))}
          </div>
        </li>
      ))}
    </ul>
  )
}

function AvisoAtualizando() {
  return (
    <Aviso tipo="neutro" icone="relogio" papel="status">
      Os documentos mudaram e estamos lendo de novo. Até terminar, vale a leitura anterior.
    </Aviso>
  )
}

const DO_PAPEL: Record<string, string> = {
  edital: 'do edital',
  matricula: 'da matrícula',
  regras_modalidade: 'das regras',
}

/**
 * Páginas que eram imagem e não foram lidas (pedido #55): a leitura pode ter deixado algo de fora.
 * Cada página abre no app (lá aparece "Esta página era uma imagem") e o original fica no site oficial.
 */
export function AvisoPaginasSemTexto({
  itens,
  linkDaPagina,
}: {
  itens: PaginasSemTextoDaTela[]
  linkDaPagina: LinkDaPagina
}) {
  if (itens.length === 0) return null
  const total = itens.reduce((soma, item) => soma + item.paginas.length, 0)
  return (
    <Aviso
      tipo="atencao"
      icone="alerta"
      titulo={total === 1 ? 'Uma página não foi lida' : `${total} páginas não foram lidas`}
    >
      {total === 1 ? 'Ela é uma imagem' : 'Elas são imagens'} e ficou de fora da leitura:{' '}
      {itens.map((item, i) => (
        <span key={item.documentoId}>
          {i > 0 && '; '}
          {item.paginas.length === 1 ? 'página ' : 'páginas '}
          {item.paginas.map((pagina, j) => (
            <span key={pagina}>
              {j > 0 && ', '}
              {item.podeAbrir ? (
                <Link href={linkDaPagina(item.documentoId, pagina)} scroll={false}>
                  {pagina}
                </Link>
              ) : (
                pagina
              )}
            </span>
          ))}{' '}
          {DO_PAPEL[item.papel] ?? 'do documento'}
        </span>
      ))}
      . Confira no documento original.
    </Aviso>
  )
}

/** Bloco do Resumo: o resumo em frases simples e "o que o edital diz", com selo e página. */
export function ResumoDaLeitura({
  leitura,
  linkDaPagina,
}: {
  leitura: LeituraDaFicha
  linkDaPagina: LinkDaPagina
}) {
  if (leitura.estado !== 'concluida') return null
  return (
    <>
      {leitura.atualizando && <AvisoAtualizando />}
      <AvisoPaginasSemTexto itens={leitura.paginasSemTexto} linkDaPagina={linkDaPagina} />
      {leitura.resumo && (
        <section aria-labelledby="resumo-da-leitura" className="resumo-leitura">
          <h3 id="resumo-da-leitura" className="titulo-bloco">
            O que lemos nos documentos
          </h3>
          <p>
            <TextoMascarado texto={leitura.resumo} />
          </p>
        </section>
      )}
      {leitura.campos.length > 0 && (
        <section aria-labelledby="o-que-o-edital-diz">
          <h3 id="o-que-o-edital-diz" className="titulo-bloco">
            O que o edital diz
          </h3>
          <ListaDeCampos campos={leitura.campos} linkDaPagina={linkDaPagina} />
        </section>
      )}
    </>
  )
}

/** Estado "analisando": as etapas da leitura (mockup aprovado, "Análise pendente"). */
export function LeituraPendente() {
  return (
    <>
      <div
        className="card"
        style={{ padding: 16, boxShadow: 'none', border: '1px solid var(--color-border)' }}
        role="status"
      >
        <div className="etapa feita">
          <span className="ponto">
            <Icone nome="check" pequeno />
          </span>
          Documentos baixados
        </div>
        <div className="etapa agora">
          <span className="ponto">2</span>Lendo o edital e conferindo cada número
        </div>
        <div className="etapa">
          <span className="ponto">3</span>Calculando custos e riscos
        </div>
        <p className="caption muted" style={{ marginTop: 8 }}>
          Leva alguns minutos. Pode sair da tela; os números se atualizam sozinhos.
        </p>
      </div>
      <Aviso tipo="neutro" icone="info">
        Até terminar, a estimativa usa custos médios de SP, sem dívidas nem riscos do edital.
      </Aviso>
    </>
  )
}

/**
 * Sem leitura: o leiloeiro não publicou o edital, ele ainda não foi lido ou a leitura falhou. Mostra
 * as regras da modalidade e a saída (mockup aprovado, "Sem edital").
 */
export function SemLeitura({
  estado,
  temEdital,
  regraModalidade,
  nomeModalidade,
  linkOficial,
}: {
  estado: LeituraDaFicha['estado']
  temEdital: boolean
  regraModalidade: { texto: string; revisadoEm: string | null } | null
  nomeModalidade: string
  linkOficial: string
}) {
  const titulo =
    estado === 'falhou'
      ? 'Não conseguimos ler o edital'
      : temEdital
        ? 'O edital ainda não foi lido'
        : 'O leiloeiro não publicou o edital'
  return (
    <>
      <div className="card sem-leitura" data-testid="sem-leitura">
        <div className="vazio-ilu" style={{ width: 64, height: 64 }}>
          <Icone nome="doc" />
        </div>
        <strong>{titulo}</strong>
        <p className="small muted">
          {estado === 'falhou'
            ? 'Tentamos de novo na próxima coleta. Sem a leitura, não dá para saber dívidas, ocupação nem regras deste imóvel.'
            : 'Sem ele, não dá para ler dívidas, ocupação nem regras. Os custos usam médias de SP.'}
        </p>
        <Link className="btn btn-primary btn-block" href="/analisar">
          <Icone nome="upload" />
          Subir o edital
        </Link>
        <a className="small" href={linkOficial} target="_blank" rel="noopener noreferrer">
          Ver o anúncio no site oficial
        </a>
      </div>
      {regraModalidade && (
        <div className="card regra-modalidade">
          <p className="caption muted" style={{ fontWeight: 600 }}>
            Regras gerais · {nomeModalidade}
          </p>
          <MarkdownCurto md={regraModalidade.texto} />
          <span className="selo selo-sm s-neutro">
            Regra da modalidade
            {regraModalidade.revisadoEm
              ? ` · revisada em ${diaMes(regraModalidade.revisadoEm)}`
              : ''}
          </span>
        </div>
      )}
    </>
  )
}

function descricaoDoDocumento(doc: DocumentoDaTela): string {
  const partes: string[] = []
  if (doc.paginas) {
    const paginas = doc.paginas === 1 ? '1 página' : `${doc.paginas} páginas`
    partes.push(
      doc.paginasEscaneadas
        ? `${paginas}, ${doc.paginasEscaneadas} ${doc.paginasEscaneadas === 1 ? 'era imagem' : 'eram imagem'}`
        : paginas,
    )
  }
  if (doc.textoStatus === 'pendente') partes.push('ainda lendo')
  else if (doc.textoStatus === 'falhou') partes.push('não conseguimos ler')
  else partes.push(`coletado em ${dataCompleta(doc.coletadoEm)}`)
  if (doc.citacoes > 0) partes.push(doc.citacoes === 1 ? '1 citação' : `${doc.citacoes} citações`)
  return partes.join(' · ')
}

/** Aba Documentos: o que a análise leu, com páginas e quantas eram imagem. */
export function AbaDocumentos({
  leitura,
  linkDaPagina,
  linkOficial,
  semLeitura,
}: {
  leitura: LeituraDaFicha
  linkDaPagina: LinkDaPagina
  /** Nulo no edital enviado pela pessoa (F8): o original é o arquivo que ela mesma mandou. */
  linkOficial: string | null
  semLeitura: React.ReactNode
}) {
  const { documentos } = leitura
  if (documentos.length === 0) return <>{semLeitura}</>
  const semMatricula = !documentos.some((doc) => doc.papel === 'matricula')
  return (
    <>
      <div>
        {documentos.map((doc) => (
          <div key={doc.id} className="doc-linha" data-testid="documento">
            <span
              className={cx('capa', doc.textoStatus === 'falhou' && 'capa-erro')}
              aria-hidden="true"
            >
              <Icone nome={doc.textoStatus === 'falhou' ? 'alerta' : 'doc'} />
            </span>
            <div>
              <strong>{doc.titulo}</strong>
              <span>{descricaoDoDocumento(doc)}</span>
            </div>
            {doc.textoStatus === 'pronto' ? (
              <Link
                className="btn btn-secondary btn-sm"
                href={linkDaPagina(doc.id, 1)}
                aria-label={`Abrir ${doc.titulo}`}
                scroll={false}
              >
                Abrir
              </Link>
            ) : doc.urlOrigem ? (
              <a
                className="btn btn-secondary btn-sm"
                href={doc.urlOrigem}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${doc.titulo} no site oficial`}
              >
                Site oficial
              </a>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
      {semMatricula && leitura.estado === 'concluida' && (
        <Aviso tipo="atencao" icone="alerta" titulo="A análise usou só o edital">
          {linkOficial
            ? 'Ônus e penhoras da matrícula ficaram de fora. Tentamos baixar a matrícula de novo na próxima coleta.'
            : 'Ônus e penhoras da matrícula ficaram de fora. Se tiver a matrícula, envie junto numa nova análise.'}
        </Aviso>
      )}
      <Aviso tipo="neutro" icone="info">
        {linkOficial
          ? 'Nomes e CPFs que aparecem nos documentos ficam ocultos aqui. O original está no site oficial.'
          : 'Nomes e CPFs que aparecem nos documentos ficam ocultos aqui. O original é o arquivo que você enviou.'}
      </Aviso>
      {linkOficial ? (
        <a
          className="btn btn-secondary btn-block"
          href={linkOficial}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Icone nome="externo" />
          Ver no site oficial
        </a>
      ) : null}
    </>
  )
}

/** A página do documento dentro do app, com o trecho marcado e os dados pessoais ocultos. */
export function PaginaDoDocumento({
  pagina,
  linkDaPagina,
  linkDaLista,
}: {
  pagina: PaginaDaTela
  linkDaPagina: LinkDaPagina
  linkDaLista: string
}) {
  const { documento, total } = pagina
  const anterior = pagina.pagina > 1 ? pagina.pagina - 1 : null
  const proxima = total && pagina.pagina < total ? pagina.pagina + 1 : null
  return (
    <section id="pagina" aria-labelledby="titulo-da-pagina" className="grid gap-3">
      <div className="pagina-cab">
        <Link
          href={linkDaLista}
          className="redondo cinza"
          aria-label="Voltar para os documentos"
          scroll={false}
        >
          <Icone nome="esquerda" />
        </Link>
        <h3 id="titulo-da-pagina">
          {documento.titulo} · página {pagina.pagina}
          {total ? ` de ${total}` : ''}
        </h3>
        {documento.urlOrigem ? (
          <a
            href={documento.urlOrigem}
            target="_blank"
            rel="noopener noreferrer"
            className="redondo cinza"
            aria-label="Abrir o original no site oficial"
          >
            <Icone nome="externo" />
          </a>
        ) : (
          <span style={{ width: 40 }} />
        )}
      </div>
      {pagina.estado === 'ok' && pagina.escaneada && (
        <Aviso tipo="neutro" icone="info" titulo="Esta página era uma imagem">
          O texto abaixo foi transcrito automaticamente e pode ter pequenas diferenças do original.
        </Aviso>
      )}
      {pagina.estado === 'sem_texto' && (
        <Aviso
          tipo="atencao"
          icone="alerta"
          titulo={
            pagina.escaneada
              ? 'Esta página era uma imagem sem texto legível'
              : 'Esta página está em branco'
          }
        >
          {pagina.escaneada
            ? 'Não conseguimos transcrever o que está nela. Confira a página no site oficial.'
            : 'Não há texto nesta página do documento.'}
        </Aviso>
      )}
      {pagina.estado === 'lendo' && (
        <Aviso tipo="neutro" icone="relogio" titulo="Ainda lendo este documento" papel="status">
          As páginas aparecem aqui quando a leitura terminar.
        </Aviso>
      )}
      {pagina.estado === 'falhou' && (
        <Aviso tipo="atencao" icone="alerta" titulo="Não conseguimos ler este documento">
          Tentamos de novo na próxima coleta. Enquanto isso, veja o original no site oficial.
        </Aviso>
      )}
      <div className="visor">
        {pagina.texto ? (
          <div className="pagina-doc" data-testid="pagina-doc">
            <TextoMascarado texto={pagina.texto} marcar={pagina.marcas} />
          </div>
        ) : (
          <div className="pagina-doc pagina-vazia" aria-hidden="true">
            <i className="lin" style={{ width: '92%' }} />
            <i className="lin" style={{ width: '84%' }} />
            <i className="lin" style={{ width: '88%' }} />
            <i className="lin" style={{ width: '60%' }} />
          </div>
        )}
        <nav className="visor-nav" aria-label="Páginas">
          {anterior ? (
            <Link
              className="btn btn-secondary btn-sm"
              href={linkDaPagina(documento.id, anterior)}
              scroll={false}
              aria-label={`Página ${anterior}`}
            >
              <Icone nome="esquerda" pequeno />
              p. {anterior}
            </Link>
          ) : (
            <span />
          )}
          {pagina.citadoEm.length > 0 && (
            <span className="caption muted">Citada em: {pagina.citadoEm.join(', ')}</span>
          )}
          {proxima ? (
            <Link
              className="btn btn-secondary btn-sm"
              href={linkDaPagina(documento.id, proxima)}
              scroll={false}
              aria-label={`Página ${proxima}`}
            >
              p. {proxima}
              <Icone nome="direita" pequeno />
            </Link>
          ) : (
            <span />
          )}
        </nav>
      </div>
      <p className="caption muted">Nomes e CPFs ficam ocultos. O original está no site oficial.</p>
    </section>
  )
}
