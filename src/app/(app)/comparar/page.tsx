// Comparar (F10; mockup aprovado docs/telas/fatia4-pergunte-upload-comparar.html, C1 a C3 e
// desktop): até 4 imóveis lado a lado com os números do perfil ativo (os gravados pelo motor). A
// primeira coluna fica presa; no celular as colunas rolam para o lado. O melhor de cada linha fica
// em verde com "✓"; encerrado fica cinza e fora do "melhor".
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { LIMITES } from '@shared/assinatura'
import { MAXIMO_NA_COMPARACAO, pedidoDeComparacaoSchema } from '@shared/contratos/favoritos'
import { planoEfetivo } from '@shared/cotas'
import { dadosDaComparacao } from '@shared/db/comparacao'
import { rastrear } from '@shared/rastreio'
import { cx } from '@/componentes/app/classes'
import { linhasDaComparacao, type LinhaDaComparacao } from '@/componentes/app/comparacao'
import { moedaCurta, nomeDoObjetivo, tituloDoImovel } from '@/componentes/app/formato'
import { Icone } from '@/componentes/app/icone'
import {
  Aviso,
  NavegacaoInferior,
  SeloResultado,
  TopoDeTela,
  TopoDoApp,
} from '@/componentes/app/pecas'
import { contextoDaPagina } from '@/componentes/app/servidor/pagina'
import type { ItemDaComparacao } from '@shared/contratos/favoritos'

export const metadata = { title: 'Comparar' }
export const dynamic = 'force-dynamic'

type Parametros = Promise<Record<string, string | string[] | undefined>>

function nomeCurto(item: ItemDaComparacao): string {
  const { tipo, quartos, bairro } = item.imovel
  const base = tituloDoImovel(tipo, quartos)
    .replace('Apartamento', 'Apto')
    .replace(/, (\d+) quartos?/, ' $1q')
  return bairro ? `${base} · ${bairro}` : base
}

function Cabecalho({ item }: { item: ItemDaComparacao }) {
  const encerrado = item.imovel.status !== 'ativo'
  return (
    <div className="cmp-cab">
      <b>
        <Link href={`/imovel/${item.imovel.id}`}>{nomeCurto(item)}</Link>
      </b>
      <span>
        {encerrado ? (
          <span className="selo selo-sm s-neutro">
            <Icone nome="x" />
            Encerrado
          </span>
        ) : item.compatibilidade ? (
          <SeloResultado resultado={item.compatibilidade.resultado} pequeno />
        ) : (
          <span className="selo selo-sm s-neutro">
            <Icone nome="relogio" />
            Calculando
          </span>
        )}
      </span>
    </div>
  )
}

function Tabela({
  curta,
  linhas,
  itens,
  perfilNome,
}: {
  curta: boolean
  linhas: LinhaDaComparacao[]
  itens: ItemDaComparacao[]
  perfilNome: string
}) {
  const n = itens.length
  return (
    <div className="cmp-wrap">
      <table className={cx('cmp', n === 2 && curta && 'cmp-2')}>
        <caption className="sr-only">
          Comparação de {n} imóveis no perfil {perfilNome}
        </caption>
        <thead>
          <tr>
            <th
              scope="col"
              style={{ position: 'sticky', left: 0, background: 'var(--color-surface)' }}
            >
              <span className="sr-only">O que se compara</span>
            </th>
            {itens.map((item) => (
              <td key={item.imovel.id} className={cx(item.imovel.status !== 'ativo' && 'enc')}>
                <Cabecalho item={item} />
              </td>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((linha) => (
            <tr key={linha.rotulo}>
              <th scope="row">{curta ? linha.rotulo : linha.rotuloLongo}</th>
              {linha.celulas.map((celula, i) => (
                <td
                  key={itens[i]!.imovel.id}
                  className={cx(
                    celula.melhor && 'melhor',
                    itens[i]!.imovel.status !== 'ativo' && 'enc',
                  )}
                >
                  {celula.melhor ? <span className="sr-only">Melhor: </span> : null}
                  {celula.texto}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default async function Comparar({ searchParams }: { searchParams: Parametros }) {
  const busca = await searchParams
  const idsTexto = typeof busca.ids === 'string' ? busca.ids : ''
  const pedidoPerfil = typeof busca.perfil === 'string' ? busca.perfil : null
  const { sessao, perfis } = await contextoDaPagina(
    `/comparar?ids=${encodeURIComponent(idsTexto)}`,
    pedidoPerfil,
  )
  if (!perfis) redirect('/comecar')
  const perfil = perfis.ativo
  const { DB } = sessao.ambiente

  const plano = await planoEfetivo(DB, sessao.usuarioId)
  const maximo = Math.min(LIMITES[plano].comparacao, MAXIMO_NA_COMPARACAO)
  const pedido = pedidoDeComparacaoSchema.safeParse({ ids: idsTexto })
  const ids = pedido.success ? pedido.data.ids.slice(0, Math.max(maximo, 0)) : []
  const dados =
    maximo > 0 && ids.length > 0
      ? await dadosDaComparacao(DB, sessao.usuarioId, { imovelIds: ids, perfilId: perfil.id })
      : { perfilId: perfil.id, itens: [], naoEncontrados: [] }
  if (dados.itens.length > 1) {
    await rastrear(
      DB,
      'comparacao_aberta',
      { quantos: dados.itens.length },
      sessao.usuarioId,
    ).catch(() => undefined)
  }
  const n = dados.itens.length
  const titulo = n > 1 ? `Comparar ${n}` : 'Comparar'
  const agora = new Date()
  const linhasLongas = linhasDaComparacao(dados.itens, perfil.objetivo, agora, false)
  const linhasCurtas = linhasDaComparacao(dados.itens, perfil.objetivo, agora, true)
  const maisUm = (
    <Link href="/favoritos" className="redondo cinza" aria-label="Escolher outro imóvel">
      <Icone nome="mais" />
    </Link>
  )

  return (
    <>
      <div className="so-desktop" style={{ display: 'contents' }}>
        <TopoDoApp titulo={titulo} atual="/favoritos" />
      </div>
      <div className="so-celular" style={{ display: 'contents' }}>
        <TopoDeTela
          titulo={titulo}
          voltar="/favoritos"
          acao={n > 1 && n < maximo ? maisUm : undefined}
        />
      </div>
      <main className="flex-1" id="conteudo" data-testid="comparar">
        {maximo <= 0 ? (
          <div className="pad coluna-estreita">
            <Aviso tipo="neutro" icone="colunas" titulo="Comparação fora do seu plano">
              A comparação lado a lado não faz parte do seu plano.
            </Aviso>
          </div>
        ) : n <= 1 ? (
          <div className="pad coluna-estreita">
            {n === 1 ? (
              <p className="small">
                <b>{nomeCurto(dados.itens[0]!)}</b>
                {dados.itens[0]!.compatibilidade
                  ? ` · precisa ter ${moedaCurta(dados.itens[0]!.compatibilidade.financeiro.dinheiroNecessarioCentavos)}`
                  : ''}
              </p>
            ) : null}
            <div
              className="card centro"
              style={{
                padding: '24px 16px',
                display: 'grid',
                gap: 10,
                justifyItems: 'center',
                border: '2px dashed var(--color-border-hover)',
                boxShadow: 'none',
              }}
            >
              <Icone nome="mais" />
              <strong>
                {n === 1 ? 'Escolha mais um para comparar' : 'Escolha de 2 a 4 para comparar'}
              </strong>
              <p className="small muted">Dos seus favoritos ou dos que cabem.</p>
              <Link className="btn btn-secondary btn-sm" href="/favoritos">
                Abrir favoritos
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div
              className="so-desktop"
              style={{ padding: '8px 32px 40px', display: 'grid', gap: 20 }}
            >
              <div>
                <h1 style={{ fontSize: 32, lineHeight: '38px' }}>Comparar {n} imóveis</h1>
                <p className="small muted">
                  Perfil: {perfil.nome} · {nomeDoObjetivo(perfil.objetivo)} ·{' '}
                  {moedaCurta(perfil.dinheiroDisponivelCentavos)}
                </p>
              </div>
              <Tabela
                curta={false}
                linhas={linhasLongas}
                itens={dados.itens}
                perfilNome={perfil.nome}
              />
            </div>
            <div className="so-celular">
              <Tabela curta linhas={linhasCurtas} itens={dados.itens} perfilNome={perfil.nome} />
              {n > 2 ? (
                <p className="caption muted centro" style={{ padding: 12 }}>
                  Arraste para o lado · {n} imóveis
                </p>
              ) : null}
            </div>
            {dados.naoEncontrados.length > 0 ? (
              <p className="caption muted pad">
                {dados.naoEncontrados.length === 1
                  ? '1 imóvel saiu do catálogo e não aparece aqui.'
                  : `${dados.naoEncontrados.length} imóveis saíram do catálogo e não aparecem aqui.`}
              </p>
            ) : null}
            <p className="caption muted pad">
              Números do perfil {perfil.nome}, sem os ajustes que você fez em cada ficha.
            </p>
          </>
        )}
      </main>
      <NavegacaoInferior atual="/favoritos" />
    </>
  )
}
