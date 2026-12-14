// Custos de IA (mockup fatia5 › Custos · um dia acima do alerta): em dólar, como a API cobra. Barras
// por dia com a linha do alerta (`custo_ia_alerta_usd_dia`), por etapa e por modelo.
import Link from 'next/link'
import type { OperacaoDeIa } from '@shared/contratos/ia'
import { DIA_MS } from '@shared/contratos/tempo'
import { custosDeIa } from '@shared/db/painel'
import { cx } from '@/componentes/app/classes'
import { numero, porcento1, usd } from '@/componentes/interno/formato-painel'
import { hojeEmSaoPaulo } from '@/componentes/interno/servidor/fila'
import { numeroDaPremissa } from '@/componentes/interno/servidor/telas'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Custos de IA' }
export const dynamic = 'force-dynamic'

const PERIODOS = [7, 14, 30] as const

const ETAPA: Record<OperacaoDeIa, string> = {
  extracao: 'Extração (Haiku)',
  reextracao: 'Segunda leitura (Sonnet)',
  riscos: 'Riscos e resumo (Sonnet)',
  jev: 'Conferência (Jev)',
  transcricao: 'Transcrição de páginas escaneadas',
  chat: 'Pergunte',
}

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

/** Os dias do período, do mais antigo ao de hoje (`AAAA-MM-DD`). */
function diasDoPeriodo(hoje: string, dias: number): string[] {
  const fim = Date.parse(`${hoje}T00:00:00Z`)
  return Array.from({ length: dias }, (_, i) =>
    new Date(fim - (dias - 1 - i) * DIA_MS).toISOString().slice(0, 10),
  )
}

export default async function Custos({ searchParams }: Props) {
  const sessao = await exigirPapel('especialista', '/interno/custos')
  const d1 = sessao.ambiente.DB
  const busca = await searchParams
  const pedido = Number(busca.dias)
  const dias = (PERIODOS as readonly number[]).includes(pedido) ? pedido : 14
  const hoje = hojeEmSaoPaulo()
  const lista = diasDoPeriodo(hoje, dias)
  const [custos, alerta] = await Promise.all([
    custosDeIa(d1, { de: lista[0]!, ate: hoje }),
    numeroDaPremissa(d1, 'custo_ia_alerta_usd_dia'),
  ])
  const porDia = new Map(custos.porDia.map((dia) => [dia.dia, dia.usd]))
  const valores = lista.map((dia) => porDia.get(dia) ?? 0)
  const topo = Math.max(...valores, alerta ?? 0, 0.01) * 1.15
  const acima = alerta === null ? [] : lista.filter((_, i) => valores[i]! > alerta)
  const passo = dias <= 14 ? 1 : 3

  return (
    <>
      <div className="int-cab">
        <div>
          <h2>Custos de IA</h2>
          <p>Últimos {dias} dias · em dólar, como a API cobra</p>
        </div>
        <div className="abas" role="tablist" aria-label="Período">
          {PERIODOS.map((n) => (
            <Link
              key={n}
              role="tab"
              aria-selected={n === dias}
              className={cx('aba', n === dias && 'is-sel')}
              href={`/interno/custos?dias=${n}`}
            >
              {n} dias
            </Link>
          ))}
        </div>
      </div>

      <dl className="kpis" style={{ ['--cols' as string]: 4 }}>
        <div>
          <dt>{dias} dias</dt>
          <dd>{usd(custos.totalUsd)}</dd>
        </div>
        <div>
          <dt>Chamadas</dt>
          <dd>
            {numero(custos.chamadas)}
            {custos.chamadas > 0 ? (
              <small>{usd(custos.totalUsd / custos.chamadas)} cada</small>
            ) : null}
          </dd>
        </div>
        <div>
          <dt>Pela Batch API</dt>
          <dd>
            {usd(custos.emLoteUsd)}
            {custos.totalUsd > 0 ? (
              <small>{porcento1(custos.emLoteUsd / custos.totalUsd)}</small>
            ) : null}
          </dd>
        </div>
        <div className={cx(acima.length > 0 && 'alerta-kpi')}>
          <dt>Dias acima de {alerta === null ? 'alerta' : usd(alerta)}</dt>
          <dd>{acima.length}</dd>
        </div>
      </dl>

      <div className="int-bloco">
        <h3>Por dia</h3>
        <div
          className="barras"
          style={{ gridTemplateColumns: `repeat(${dias}, 1fr)` }}
          role="img"
          aria-label={`Custo por dia nos últimos ${dias} dias; maior: ${usd(Math.max(...valores))}`}
        >
          {alerta !== null ? (
            <span className="limite" style={{ bottom: `${(alerta / topo) * 100}%` }}>
              alerta {usd(alerta)}
            </span>
          ) : null}
          {valores.map((valor, i) => (
            <i
              key={lista[i]}
              className={cx(alerta !== null && valor > alerta && 'alto')}
              style={{ height: `${Math.max((valor / topo) * 100, valor > 0 ? 2 : 0)}%` }}
              title={`${lista[i]!.slice(8, 10)}/${lista[i]!.slice(5, 7)}: ${usd(valor)}`}
            />
          ))}
        </div>
        <div
          className="eixo"
          style={{ gridTemplateColumns: `repeat(${dias}, 1fr)` }}
          aria-hidden="true"
        >
          {lista.map((dia, i) => (
            <span key={dia}>
              {i % passo === 0 || i === lista.length - 1
                ? i === 0 || dia.endsWith('-01')
                  ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}`
                  : dia.slice(8, 10)
                : ''}
            </span>
          ))}
        </div>
        <p className="caption muted" style={{ marginTop: 8 }}>
          {acima.length === 0
            ? 'Nenhum dia acima do alerta no período.'
            : `Acima do alerta: ${acima
                .map(
                  (dia) => `${dia.slice(8, 10)}/${dia.slice(5, 7)} (${usd(porDia.get(dia) ?? 0)})`,
                )
                .join(', ')}.`}
        </p>
      </div>

      <div className="dois">
        <div className="int-bloco">
          <h3>Por etapa</h3>
          {custos.porOperacao.length === 0 ? (
            <p className="small muted">Nenhuma chamada de IA no período.</p>
          ) : (
            <table className="tabela densa">
              <tbody>
                {[...custos.porOperacao]
                  .sort((a, b) => b.usd - a.usd)
                  .map((linha) => (
                    <tr key={linha.operacao}>
                      <td>{ETAPA[linha.operacao] ?? linha.operacao}</td>
                      <td className="num">{usd(linha.usd)}</td>
                      <td className="num muted">
                        {custos.totalUsd > 0 ? porcento1(linha.usd / custos.totalUsd) : '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="int-bloco">
          <h3>Por modelo</h3>
          {custos.porModelo.length === 0 ? (
            <p className="small muted">Nenhuma chamada de IA no período.</p>
          ) : (
            <table className="tabela densa">
              <tbody>
                {[...custos.porModelo]
                  .sort((a, b) => b.usd - a.usd)
                  .map((linha) => (
                    <tr key={`${linha.provedor}-${linha.modelo}`}>
                      <td>
                        <code>{linha.modelo}</code>
                        <span className="sub">
                          {linha.provedor} · {numero(linha.chamadas)} chamadas
                        </span>
                      </td>
                      <td className="num">{usd(linha.usd)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  )
}
