// Revisões (mockup fatia2 › 4, 5a, 5b): fila dos campos `nao_verificado` à esquerda (mais antigos e
// de leilão mais próximo primeiro); à direita, o campo com as leituras, a conferência do Jev, os
// trechos citados e a página. Decidir corrige a ficha para todos e recalcula os perfis.
import 'server-only'
import Link from 'next/link'
import { CHAVES_CAMPO, type ChaveCampo } from '@shared/contratos/analise'
import { diaEHora, diaMes, tituloDoImovel } from '@/componentes/app/formato'
import { PaginaDoDocumento, TextoMascarado } from '@/componentes/app/ficha-leitura'
import { Icone } from '@/componentes/app/icone'
import { cx } from '@/componentes/app/classes'
import { nomeDoPapel, ROTULO_DO_CAMPO, textoDoValor } from '@/componentes/app/leitura'
import { ocultarDadosPessoais } from '@/componentes/app/mascara'
import { carregarPagina, type PaginaDaTela } from '@/componentes/app/servidor/leitura'
import type { Sessao } from '@/lib/sessao'
import { CorrecaoDoCampo } from './cliente/correcao'
import { haQuanto, numero } from './formato-painel'
import {
  listarRevisoes,
  verRevisao,
  type ImovelDaRevisao,
  type ItemDaFila,
} from './servidor/revisoes'
import { ErroDoPainel } from './servidor/http'
import { nomesDosUsuarios, numeroDaPremissa, perfisQueVeemOImovel } from './servidor/telas'

const MOTIVO: Record<string, string> = {
  valor_fora_do_trecho: 'O valor não aparece no trecho citado, nem depois da segunda leitura.',
  sem_citacao: 'A leitura deu um valor sem citar de onde tirou.',
  fora_do_enum: 'O valor lido não é uma das opções do campo.',
  divergencia_jev: 'A conferência (Jev) discordou da leitura ou ficou abaixo do limiar.',
  outro: 'A leitura não conseguiu confirmar o valor.',
}

function rotulo(campo: string): string {
  return (CHAVES_CAMPO as readonly string[]).includes(campo)
    ? ROTULO_DO_CAMPO[campo as ChaveCampo]
    : campo
}

function valorEmTexto(campo: string, valor: unknown): string {
  if (valor === null || valor === undefined) return 'Não informado'
  if ((CHAVES_CAMPO as readonly string[]).includes(campo)) {
    return textoDoValor(campo as ChaveCampo, valor as never) ?? 'Não informado'
  }
  return typeof valor === 'string' ? valor : JSON.stringify(valor)
}

/** "Apto 2q · Mooca · leilão em 16/12". */
function linhaDoImovel(imovel: ImovelDaRevisao | null): string {
  if (!imovel) return 'Imóvel removido do catálogo'
  const partes = [
    tituloDoImovel(imovel.tipo ?? 'outro', imovel.quartos),
    imovel.bairro ?? imovel.cidade,
  ]
  const data = imovel.dataLeilao1 ?? imovel.dataLeilao2
  if (data) partes.push(`leilão em ${diaMes(data)}`)
  return partes.join(' · ')
}

function ItemDaFilaRev({ item, sel, agora }: { item: ItemDaFila; sel: boolean; agora: Date }) {
  return (
    <Link
      href={`/interno/revisoes/${item.id}`}
      className={cx('item-rev', sel && 'is-sel')}
      aria-current={sel ? 'page' : undefined}
    >
      <b>{rotulo(item.campo)}</b>
      <span>
        {linhaDoImovel(item.imovel)} · {haQuanto(item.criadoEm, agora)}
      </span>
    </Link>
  )
}

function AvisoDeSalvo({ campo }: { campo: string | null }) {
  if (!campo) return null
  return (
    <div className="aviso a-ok" role="status">
      <Icone nome="check" />
      <div>
        <strong>Campo corrigido: {rotulo(campo)}</strong>A ficha mostra &quot;Conferido por
        especialista&quot; e os perfis que veem o imóvel entram no recálculo.
      </div>
    </div>
  )
}

function Vazio({ revisados, ultimo }: { revisados: number; ultimo: string | null }) {
  return (
    <div
      className="int-bloco centro"
      style={{ display: 'grid', gap: 12, justifyItems: 'center', padding: '40px 24px' }}
    >
      <div className="vazio-ilu" style={{ width: 80, height: 80 }}>
        <Icone nome="check" />
      </div>
      <h3 style={{ fontSize: 20 }}>Nenhum campo esperando revisão</h3>
      <p className="small muted" style={{ maxWidth: 420 }}>
        {ultimo ? `A última revisão foi em ${ultimo}. ` : ''}Novos campos não verificados chegam com
        os lotes de análise, a cada 30 min.{' '}
        {revisados > 0 ? `${numero(revisados)} já revisados.` : ''}
      </p>
    </div>
  )
}

export async function telaDeRevisoes({
  sessao,
  revisaoId,
  salvo,
  documento,
  pagina,
}: {
  sessao: Sessao
  revisaoId: string | null
  salvo: string | null
  documento: string | null
  pagina: number | null
}) {
  const d1 = sessao.ambiente.DB
  const agora = new Date()
  const fila = await listarRevisoes(d1, { limite: 200 })
  const revisados = fila.totais?.revisados ?? 0
  const escolhida = revisaoId ?? fila.revisoes[0]?.id ?? null
  const maisAntiga = fila.revisoes
    .map((item) => item.criadoEm)
    .filter((data): data is string => Boolean(data))
    .sort()[0]

  let detalhe: Awaited<ReturnType<typeof verRevisao>> | null = null
  if (escolhida) {
    try {
      detalhe = await verRevisao(d1, escolhida)
    } catch (erro) {
      if (!(erro instanceof ErroDoPainel) || erro.status !== 404) throw erro
    }
  }

  const cabecalho = (
    <div className="int-cab">
      <div>
        <h2>Revisões</h2>
        <p>
          {fila.revisoes.length === 0
            ? 'Nenhum campo esperando'
            : `${fila.revisoes.length === 1 ? '1 campo esperando' : `${numero(fila.revisoes.length)}${fila.proximoCursor ? '+' : ''} campos esperando`}${maisAntiga ? ` · o mais antigo ${haQuanto(maisAntiga, agora)}` : ''}`}
          {revisados > 0 ? ` · ${numero(revisados)} revisados` : ''}
        </p>
      </div>
    </div>
  )

  if (!detalhe) {
    return (
      <>
        <AvisoDeSalvo campo={salvo} />
        {cabecalho}
        {revisaoId ? (
          <div className="aviso a-atencao" role="alert">
            <Icone nome="alerta" />
            <div>
              <strong>Não encontramos essa revisão</strong>
              Ela pode ter saído da fila. <Link href="/interno/revisoes">Voltar para a fila</Link>
            </div>
          </div>
        ) : (
          <Vazio revisados={revisados} ultimo={null} />
        )}
      </>
    )
  }

  const { revisao, campoAtual, analise, imovel, documentos } = detalhe
  const indice = fila.revisoes.findIndex((item) => item.id === revisao.id)
  const proximaDaFila =
    fila.revisoes.slice(indice + 1).find((item) => item.id !== revisao.id) ??
    fila.revisoes.find((item) => item.id !== revisao.id)
  const proxima = proximaDaFila
    ? { id: proximaDaFila.id, rotulo: rotulo(proximaDaFila.campo) }
    : null
  const [limiarJev, perfisAfetados, nomes] = await Promise.all([
    numeroDaPremissa(d1, 'limiar_jev'),
    imovel ? perfisQueVeemOImovel(d1, imovel.id) : Promise.resolve(0),
    nomesDosUsuarios(d1, [revisao.revisadoPor]),
  ])

  // Página no visor: a pedida, ou a da primeira citação, ou a primeira do primeiro documento.
  const citacoes = campoAtual?.citacoes ?? []
  const papelDoDocumento = new Map(documentos.map((doc) => [doc.id, doc.papel]))
  const alvoDoc = documento ?? citacoes[0]?.documentoId ?? documentos[0]?.id ?? null
  const alvoPagina = pagina ?? citacoes.find((c) => c.documentoId === alvoDoc)?.pagina ?? 1
  let paginaDaTela: PaginaDaTela | null = null
  if (imovel && alvoDoc) {
    try {
      paginaDaTela = await carregarPagina(sessao.ambiente, imovel.id, alvoDoc, alvoPagina)
    } catch {
      paginaDaTela = null
    }
  }
  const base = `/interno/revisoes/${revisao.id}`
  const linkDaPagina = (doc: string, p: number) =>
    `${base}?doc=${encodeURIComponent(doc)}&p=${p}#pagina`
  const campoConhecido = (CHAVES_CAMPO as readonly string[]).includes(revisao.campo)

  return (
    <>
      <AvisoDeSalvo campo={salvo} />
      {cabecalho}
      <div className="rev">
        <nav className="int-bloco fila-rev" aria-label="Fila de revisões" style={{ padding: 8 }}>
          {fila.revisoes.length === 0 ? (
            <p className="small muted" style={{ padding: 12 }}>
              Nenhum outro campo esperando.
            </p>
          ) : (
            fila.revisoes.map((item) => (
              <ItemDaFilaRev key={item.id} item={item} sel={item.id === revisao.id} agora={agora} />
            ))
          )}
        </nav>

        <article
          className="int-bloco"
          style={{ display: 'grid', gap: 16 }}
          aria-labelledby="campo-titulo"
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              gap: 16,
              alignItems: 'flex-start',
            }}
          >
            <div>
              <p className="caption muted" style={{ fontWeight: 600 }}>
                Campo <code>{revisao.campo}</code> · análise <code>{analise.id.slice(-8)}</code> ·
                prompt {analise.versaoPrompt}
              </p>
              <h3 id="campo-titulo" style={{ fontSize: 22, lineHeight: '28px', marginTop: 4 }}>
                {rotulo(revisao.campo)}
              </h3>
              <p className="small muted">
                {linhaDoImovel(imovel)}
                {imovel ? (
                  <>
                    {' · '}
                    <Link href={`/imovel/${imovel.id}`}>Abrir a ficha</Link>
                  </>
                ) : null}
              </p>
            </div>
            {revisao.aberta ? (
              <span className="selo s-medio">
                <Icone nome="alerta" />
                Não verificado
              </span>
            ) : (
              <span className="selo s-cabe">
                <Icone nome="check" />
                Revisado
              </span>
            )}
          </div>

          <p className="small">{MOTIVO[revisao.motivo] ?? MOTIVO.outro}</p>

          <div className="versoes">
            <div className="versao">
              <small>Valor lido pela IA</small>
              <b>{valorEmTexto(revisao.campo, revisao.valorSugerido)}</b>
            </div>
            <div className="versao">
              <small>Na ficha agora</small>
              <b>{campoAtual ? valorEmTexto(revisao.campo, campoAtual.valor) : '—'}</b>
              {campoAtual ? (
                <>
                  <br />
                  <span className="caption muted">
                    {campoAtual.origem}
                    {campoAtual.citacoes[0]
                      ? ` · citou ${nomeDoPapel(papelDoDocumento.get(campoAtual.citacoes[0].documentoId) ?? 'edital')} p. ${campoAtual.citacoes[0].pagina}`
                      : ' · sem citação'}
                  </span>
                </>
              ) : null}
            </div>
            {campoAtual?.confiancaJev !== null && campoAtual?.confiancaJev !== undefined ? (
              <div className="versao">
                <small>Conferência · Jev</small>
                <b>Probabilidade {campoAtual.confiancaJev.toFixed(2).replace('.', ',')}</b>
                {limiarJev !== null ? (
                  <>
                    <br />
                    <span className="caption muted">
                      limiar {limiarJev.toFixed(2).replace('.', ',')}
                    </span>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="dois" style={{ gap: 16 }}>
            <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
              {citacoes.length === 0 ? (
                <p className="small muted">A leitura não citou nenhum trecho para este campo.</p>
              ) : (
                citacoes.map((citacao, i) => (
                  <div key={i}>
                    <p className="caption muted" style={{ fontWeight: 600, marginBottom: 6 }}>
                      Trecho citado ·{' '}
                      {nomeDoPapel(papelDoDocumento.get(citacao.documentoId) ?? 'edital')} · p.{' '}
                      {citacao.pagina}
                    </p>
                    <div className="trecho">
                      &ldquo;
                      <TextoMascarado texto={ocultarDadosPessoais(citacao.trecho)} />
                      &rdquo;
                      <div className="trecho-fonte">
                        <span>
                          {nomeDoPapel(papelDoDocumento.get(citacao.documentoId) ?? 'edital')} · p.{' '}
                          {citacao.pagina}
                        </span>
                        <Link
                          href={linkDaPagina(citacao.documentoId, citacao.pagina)}
                          scroll={false}
                        >
                          Abrir página
                        </Link>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div>
              {paginaDaTela ? (
                <PaginaDoDocumento
                  pagina={paginaDaTela}
                  linkDaPagina={linkDaPagina}
                  linkDaLista={base}
                />
              ) : (
                <p className="small muted">
                  {documentos.length === 0
                    ? 'Este imóvel não tem documento ligado.'
                    : 'Não deu para abrir a página deste documento.'}
                </p>
              )}
            </div>
          </div>

          {revisao.aberta && campoConhecido ? (
            <CorrecaoDoCampo
              revisaoId={revisao.id}
              campo={revisao.campo as ChaveCampo}
              valorAtual={campoAtual?.valor ?? null}
              valorSugerido={revisao.valorSugerido}
              proxima={proxima}
              perfisAfetados={perfisAfetados}
            />
          ) : revisao.aberta ? (
            <p className="small muted decisao">
              Este campo não é mais do contrato da análise; não dá para corrigir por aqui.
            </p>
          ) : (
            <div className="decisao">
              {!revisao.revisadoPor ? (
                <p className="small muted">
                  Fechada sem correção
                  {revisao.revisadoEm ? ` em ${diaEHora(revisao.revisadoEm)}` : ''}: o imóvel ganhou
                  uma análise mais nova.
                </p>
              ) : (
                <p className="small">
                  Revisado
                  {revisao.revisadoPor
                    ? ` por ${nomes.get(revisao.revisadoPor) ?? 'alguém da equipe'}`
                    : ''}
                  {revisao.revisadoEm ? ` em ${diaEHora(revisao.revisadoEm)}` : ''}:{' '}
                  <b>{valorEmTexto(revisao.campo, revisao.valorCorrigido)}</b>
                </p>
              )}
            </div>
          )}
        </article>
      </div>
    </>
  )
}
