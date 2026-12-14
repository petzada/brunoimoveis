// Blocos da ficha da fatia 3 (mockup aprovado docs/telas/fatia3-mapa.html, estados 5 a 8):
// "Quanto vale na região" e "Quanto rende de aluguel" no Resumo, e "Processos citados" na aba Riscos.
// Componentes de servidor; o "Usar outro valor de venda" e o "Desfazer" chegam prontos da página
// (são as peças de ajuste da ficha, de cliente).
import Link from 'next/link'
import type { Objetivo, ResultadoFinanceiro } from '@shared/contratos/regras'
import { dataCompleta, moeda, moedaCurta, porcentagem } from './formato'
import { Icone } from './icone'
import { Aviso } from './pecas'
import { mesAno, type MercadoDaFicha, type ProcessoDaFicha } from './servidor/mercado'

const reaisM2 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })

function porM2(centavos: number): string {
  return `R$ ${reaisM2.format(Math.round(centavos / 100))}/m²`
}

function metros(m2: number): string {
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(m2)} m²`
}

/** `2026-11-30` → período "dez/2025 a nov/2026" (12 meses até o fim). */
function periodo(fim: string): string {
  const [ano, mes] = fim.split('-').map(Number)
  if (!ano || !mes) return ''
  const inicioMes = mes === 12 ? 1 : mes + 1
  const inicioAno = mes === 12 ? ano : ano - 1
  return `${mesAno(`${inicioAno}-${String(inicioMes).padStart(2, '0')}`)} a ${mesAno(`${ano}-${String(mes).padStart(2, '0')}`)}`
}

const TIPO_NO_PLURAL: Record<string, string> = {
  apartamento: 'Apartamentos',
  casa: 'Casas',
  terreno: 'Terrenos',
  comercial: 'Imóveis comerciais',
}

function Barra({
  rotulo,
  valor,
  maximo,
  voce = false,
}: {
  rotulo: string
  valor: number | null
  maximo: number
  voce?: boolean
}) {
  const largura = valor && maximo ? Math.max(2, Math.round((valor / maximo) * 100)) : 0
  return (
    <div className={voce ? 'barra-cmp voce' : 'barra-cmp'}>
      <span>{voce ? <b>{rotulo}</b> : rotulo}</span>
      <span className="trilho" aria-hidden="true">
        <i style={{ width: `${largura}%` }} />
      </span>
      {valor ? (
        <b>{porM2(valor)}</b>
      ) : (
        <b className="muted" style={{ fontWeight: 500 }}>
          sem dado
        </b>
      )}
    </div>
  )
}

/** "Quanto vale na região" (estados 5, 6 e 7 do mockup). */
export function BlocoMercado({
  mercado,
  financeiro,
  objetivo,
  tipo,
  ajustar,
  desfazer,
}: {
  mercado: MercadoDaFicha
  financeiro: ResultadoFinanceiro | null
  objetivo: Objetivo
  tipo: string
  /** Botão "Usar outro valor de venda" (ajuste do usuário). */
  ajustar: React.ReactNode
  /** "Desfazer" do ajuste do valor de venda, quando há. */
  desfazer: React.ReactNode
}) {
  const origem = mercado.origem
  const usado = mercado.valorDeVendaCentavos

  if (origem === 'usuario' && usado) {
    return (
      <section className="mercado bloco" aria-labelledby="titulo-mercado">
        <h3 id="titulo-mercado">Quanto vale na região</h3>
        <div
          className="custo-origem"
          style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}
        >
          <span className="selo selo-sm s-ajuste">
            <Icone nome="lapis" />
            Seu ajuste
          </span>
          {mercado.valorDeVendaSemAjusteCentavos ? (
            <span className="caption muted">
              era {moedaCurta(mercado.valorDeVendaSemAjusteCentavos)}
              {mercado.vendas ? ' pelo ITBI' : ' pela avaliação'}
            </span>
          ) : null}
          {desfazer}
        </div>
        <dl className="kpis">
          <div>
            <dt>Valor de venda usado</dt>
            <dd>{moedaCurta(usado)}</dd>
          </div>
          {objetivo === 'revender' && financeiro?.margemLiquida !== undefined ? (
            <div>
              <dt>Margem com o seu valor</dt>
              <dd>{porcentagem(financeiro.margemLiquida)}</dd>
            </div>
          ) : null}
        </dl>
        <p className="fonte">O resultado (Cabe, Apertado) mudou só para você.</p>
      </section>
    )
  }

  if (!mercado.vendas || origem === 'avaliacao') {
    return (
      <section className="mercado bloco" aria-labelledby="titulo-mercado">
        <h3 id="titulo-mercado">Quanto vale na região</h3>
        <Aviso tipo="atencao" icone="alerta" titulo="Valor de venda pela avaliação do banco">
          Não há vendas suficientes por perto para comparar. A avaliação costuma ser otimista, então
          a margem pode estar alta.
        </Aviso>
        {mercado.avaliacaoCentavos ? (
          <dl className="kpis">
            <div>
              <dt>Avaliação do banco</dt>
              <dd>{moedaCurta(mercado.avaliacaoCentavos)}</dd>
            </div>
          </dl>
        ) : null}
        <div style={{ justifySelf: 'start' }}>{ajustar}</div>
      </section>
    )
  }

  const maximo = Math.max(
    mercado.vendas.medianaM2Centavos,
    mercado.arrematacoes?.medianaM2Centavos ?? 0,
    mercado.lanceM2Centavos ?? 0,
  )
  const lugar = mercado.nomeDoDistrito
  const quantas = [
    `${mercado.vendas.n} ${mercado.vendas.n === 1 ? 'venda' : 'vendas'}`,
    mercado.arrematacoes
      ? `${mercado.arrematacoes.n} ${mercado.arrematacoes.n === 1 ? 'arrematação' : 'arrematações'}`
      : null,
  ]
    .filter(Boolean)
    .join(' e ')
  return (
    <section className="mercado bloco" aria-labelledby="titulo-mercado">
      <h3 id="titulo-mercado">Quanto vale na região</h3>
      <p className="small muted">
        {TIPO_NO_PLURAL[tipo] ?? 'Imóveis'}{' '}
        {lugar ? (
          <>
            no distrito <b style={{ color: 'var(--color-text)', fontWeight: 600 }}>{lugar}</b>
          </>
        ) : (
          'na cidade de São Paulo'
        )}
        , últimos 12 meses
      </p>
      <div>
        <Barra rotulo="Vendas" valor={mercado.vendas.medianaM2Centavos} maximo={maximo} />
        <Barra
          rotulo="Arrematações"
          valor={mercado.arrematacoes?.medianaM2Centavos ?? null}
          maximo={maximo}
        />
        {mercado.lanceM2Centavos ? (
          <Barra rotulo="Seu lance" valor={mercado.lanceM2Centavos} maximo={maximo} voce />
        ) : null}
      </div>
      {usado ? (
        <dl className="kpis">
          <div>
            <dt>Valor de venda usado</dt>
            <dd>{moedaCurta(usado)}</dd>
          </div>
          {mercado.areaPrivativaM2 ? (
            <div>
              <dt>Base</dt>
              <dd style={{ fontSize: 15, lineHeight: '20px' }}>
                {metros(mercado.areaPrivativaM2)} ×{' '}
                {porM2(mercado.vendas.medianaM2Centavos).replace('/m²', '')}
              </dd>
            </div>
          ) : null}
        </dl>
      ) : null}
      {mercado.areaEstimada && mercado.areaM2 ? (
        <p className="caption muted">
          O anúncio só traz a área total ({metros(mercado.areaM2)}); a área privativa foi estimada
          em 66% dela, a proporção que medimos nos apartamentos da Caixa em SP.
        </p>
      ) : null}
      <p className="fonte">
        {quantas} registradas. Fonte: transações de ITBI da Prefeitura de São Paulo
        {mercado.periodoFim ? `, ${periodo(mercado.periodoFim)}` : ''}.{' '}
        <Link href="/glossario/valor_de_avaliacao">Como calculamos</Link>
      </p>
      <div style={{ justifySelf: 'start' }}>{ajustar}</div>
    </section>
  )
}

/** "Quanto rende de aluguel" (estado 7, objetivo alugar). */
export function BlocoAluguel({
  mercado,
  financeiro,
  yieldAlvo,
  vacanciaMeses,
  administracao,
}: {
  mercado: MercadoDaFicha
  financeiro: ResultadoFinanceiro
  yieldAlvo: number
  vacanciaMeses: number
  administracao: number
}) {
  if (financeiro.aluguelMensalCentavos === undefined) return null
  const informado = financeiro.valorMercadoOrigem !== undefined && !mercado.aluguel
  return (
    <section className="mercado bloco" aria-labelledby="titulo-aluguel">
      <h3 id="titulo-aluguel">Quanto rende de aluguel</h3>
      <dl className="kpis">
        <div>
          <dt>Aluguel estimado por mês</dt>
          <dd>{moeda(financeiro.aluguelMensalCentavos)}</dd>
        </div>
        {financeiro.yieldLiquidoAnual !== undefined ? (
          <div>
            <dt>Rendimento líquido ao ano</dt>
            <dd>{porcentagem(financeiro.yieldLiquidoAnual, 1)}</dd>
          </div>
        ) : null}
      </dl>
      <p className="small muted">
        {mercado.aluguel && mercado.areaPrivativaM2 && !informado
          ? `${metros(mercado.areaPrivativaM2)} × ${porM2(mercado.aluguel.m2Centavos)}, `
          : ''}
        menos {vacanciaMeses} {vacanciaMeses === 1 ? 'mês vago' : 'meses vagos'} por ano e{' '}
        {porcentagem(administracao)} de administração. Sua meta é {porcentagem(yieldAlvo, 1)} ao
        ano.
      </p>
      {mercado.aluguel ? (
        <p className="fonte">
          Fonte: Índice FipeZAP, locação residencial ({mesAno(mercado.aluguel.referencia)}).
        </p>
      ) : null}
    </section>
  )
}

function Processo({ processo }: { processo: ProcessoDaFicha }) {
  if (processo.estado === 'sem_numero') {
    return (
      <div className="proc">
        <span className="small" style={{ fontWeight: 600 }}>
          {processo.descricao ? `"${processo.descricao}"` : processo.numeroCnj}
        </span>
        <p className="caption muted">
          O edital não traz o número completo do processo, então não dá para consultar. Pergunte ao
          leiloeiro antes do lance.
        </p>
      </div>
    )
  }
  return (
    <div className="proc">
      <span className="cnj">{processo.numeroCnj}</span>
      {processo.estado === 'encontrado' ? (
        <dl>
          {processo.tribunal ? (
            <>
              <dt>Tribunal</dt>
              <dd>{processo.tribunal}</dd>
            </>
          ) : null}
          {processo.classe ? (
            <>
              <dt>Tipo</dt>
              <dd>{processo.classe}</dd>
            </>
          ) : null}
          {processo.ultimoMovimento ? (
            <>
              <dt>Último andamento</dt>
              <dd>
                {processo.ultimoMovimento}
                {processo.ultimoMovimentoEm ? ` · ${dataCompleta(processo.ultimoMovimentoEm)}` : ''}
              </dd>
            </>
          ) : null}
        </dl>
      ) : processo.estado === 'consultando' ? (
        <>
          <div
            className="esq"
            style={{ height: 14, width: '70%', marginTop: 6 }}
            aria-hidden="true"
          />
          <p className="caption muted" style={{ marginTop: 4 }} role="status">
            Consultando o tribunal… costuma levar alguns minutos depois da análise.
          </p>
        </>
      ) : processo.estado === 'tribunal_indisponivel' ? (
        <p
          className="caption"
          style={{
            color: 'var(--color-warn-text)',
            display: 'flex',
            gap: 6,
            alignItems: 'flex-start',
          }}
        >
          <Icone nome="alerta" pequeno />O sistema do tribunal não respondeu agora. Tentamos de novo
          em 1 hora.
        </p>
      ) : (
        <p className="caption muted">
          O tribunal não tem dados públicos deste número. Pode estar em segredo de justiça ou ter o
          número digitado errado no edital.
        </p>
      )}
      {processo.descricao && processo.estado !== 'encontrado' ? (
        <p className="caption muted">{processo.descricao}</p>
      ) : null}
    </div>
  )
}

/** "Processos citados" (estados 8a e 8b do mockup), depois da lista de riscos. */
export function BlocoProcessos({
  processos,
  analisado,
}: {
  processos: ProcessoDaFicha[]
  /** Só diz "não citam processos" quando a leitura terminou. */
  analisado: boolean
}) {
  if (processos.length === 0) {
    if (!analisado) return null
    return (
      <section className="processos bloco" aria-labelledby="titulo-processos">
        <h3 id="titulo-processos">Processos citados</h3>
        <p className="small muted">O edital e a matrícula não citam processos.</p>
      </section>
    )
  }
  const consultas = processos
    .map((p) => p.consultadoEm)
    .filter((d): d is string => !!d)
    .sort()
  const ultima = consultas.at(-1)
  return (
    <section className="processos bloco" aria-labelledby="titulo-processos">
      <h3 id="titulo-processos">
        Processos citados{' '}
        <span className="caption muted" style={{ fontWeight: 500 }}>
          {processos.length}
        </span>
      </h3>
      <div style={{ display: 'grid' }}>
        {processos.map((p) => (
          <Processo key={p.id} processo={p} />
        ))}
      </div>
      <p className="fonte">
        Dados públicos do DataJud (CNJ)
        {ultima ? `, consultados em ${dataCompleta(ultima)}` : ''}. Andamento não diz quem tem
        razão; leve a um advogado.
      </p>
    </section>
  )
}
