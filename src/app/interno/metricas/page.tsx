// Métricas do beta (mockup fatia5 › Métricas; PRD 7.3): cada métrica com como medimos, o valor, a meta
// e a situação. Conversão para pago e retenção começam no M1, com a cobrança ligada.
import Link from 'next/link'
import type { Metrica } from '@shared/contratos/painel'
import { DIA_MS } from '@shared/contratos/tempo'
import { metricasDoPainel } from '@shared/db/painel'
import { cx } from '@/componentes/app/classes'
import { dataCompleta, diaMes } from '@/componentes/app/formato'
import { porcento1, usd } from '@/componentes/interno/formato-painel'
import { hojeEmSaoPaulo } from '@/componentes/interno/servidor/fila'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Métricas' }
export const dynamic = 'force-dynamic'

const PERIODOS = [7, 30] as const

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

type Formato = 'fracao' | 'numero' | 'usd'

interface Linha {
  nome: string
  como: string
  metrica: Metrica
  formato: Formato
  semMeta?: string
}

const decimal1 = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

function valor(metrica: Metrica, formato: Formato): string {
  if (metrica.valor === null) return '—'
  if (formato === 'fracao') return porcento1(metrica.valor)
  if (formato === 'usd') return usd(metrica.valor)
  return decimal1.format(metrica.valor)
}

function meta(metrica: Metrica, formato: Formato): string {
  if (metrica.meta === null) return '—'
  return `${metrica.sentido === 'minimo' ? '≥' : '≤'} ${valor({ ...metrica, valor: metrica.meta }, formato)}`
}

function Situacao({ linha }: { linha: Linha }) {
  const { metrica, formato } = linha
  if (metrica.meta === null) return <span className="muted">{linha.semMeta ?? 'sem meta'}</span>
  if (metrica.valor === null) return <span className="muted">sem dados no período</span>
  const naMeta =
    metrica.sentido === 'minimo' ? metrica.valor >= metrica.meta : metrica.valor <= metrica.meta
  if (naMeta) return <span className="meta-ok">✓ na meta</span>
  const diferenca = Math.abs(metrica.valor - metrica.meta)
  return (
    <span className="meta-nao">
      {metrica.sentido === 'minimo' ? 'abaixo' : 'acima'} ·{' '}
      {formato === 'fracao'
        ? `${decimal1.format(diferenca * 100)} pontos`
        : valor({ ...metrica, valor: diferenca }, formato)}
    </span>
  )
}

export default async function Metricas({ searchParams }: Props) {
  const sessao = await exigirPapel('especialista', '/interno/metricas')
  const busca = await searchParams
  const pedido = Number(busca.dias)
  const dias = (PERIODOS as readonly number[]).includes(pedido) ? pedido : 30
  const ate = hojeEmSaoPaulo()
  const de = new Date(Date.parse(`${ate}T00:00:00Z`) - (dias - 1) * DIA_MS)
    .toISOString()
    .slice(0, 10)
  const m = await metricasDoPainel(sessao.ambiente.DB, { de, ate })

  const ativos = m.custoIaPorUsuarioUsd.denominador

  const linhas: Linha[] = [
    {
      nome: 'Ativação',
      como: 'Criou o perfil e abriu 3 fichas em 24 h',
      metrica: m.ativacao,
      formato: 'fracao',
    },
    {
      nome: 'Momento "aha"',
      como: 'Viu 1 imóvel "cabe" no primeiro dia',
      metrica: m.momentoAha,
      formato: 'fracao',
    },
    {
      nome: 'North star',
      como: 'Fichas abertas por usuário por semana',
      metrica: m.northStar,
      formato: 'numero',
    },
    {
      nome: 'Qualidade da IA',
      como: 'Campos não verificados por análise',
      metrica: m.qualidadeIa,
      formato: 'fracao',
    },
    {
      nome: 'Correções',
      como: 'Correções no painel / campos extraídos',
      metrica: m.correcoes,
      formato: 'fracao',
    },
    {
      nome: 'Custo de IA por usuário',
      como: 'US$ no período / usuários ativos',
      metrica: m.custoIaPorUsuarioUsd,
      formato: 'usd',
      semMeta: 'sem preço no beta',
    },
  ]

  return (
    <>
      <div className="int-cab">
        <div>
          <h2>Métricas do beta</h2>
          <p>
            De {diaMes(`${de}T12:00:00Z`)} a {dataCompleta(`${ate}T12:00:00Z`)}
            {ativos > 0 ? ` · ${ativos} ${ativos === 1 ? 'conta ativa' : 'contas ativas'}` : ''}
          </p>
        </div>
        <div className="abas" role="tablist" aria-label="Período">
          {PERIODOS.map((n) => (
            <Link
              key={n}
              role="tab"
              aria-selected={n === dias}
              className={cx('aba', n === dias && 'is-sel')}
              href={`/interno/metricas?dias=${n}`}
            >
              {n} dias
            </Link>
          ))}
        </div>
      </div>
      <div className="int-bloco rolagem">
        <table className="tabela">
          <thead>
            <tr>
              <th>Métrica</th>
              <th>Como medimos</th>
              <th className="num">Agora</th>
              <th className="num">Meta</th>
              <th>Situação</th>
            </tr>
          </thead>
          <tbody>
            {linhas.map((linha) => (
              <tr key={linha.nome}>
                <td>
                  <b>{linha.nome}</b>
                </td>
                <td className="muted">
                  {linha.como}
                  <span className="sub">
                    {linha.formato === 'usd'
                      ? `${usd(linha.metrica.numerador)} ÷ ${linha.metrica.denominador} ${linha.metrica.denominador === 1 ? 'usuário' : 'usuários'}`
                      : linha.formato === 'numero'
                        ? `${decimal1.format(linha.metrica.numerador)} fichas abertas no período`
                        : `${decimal1.format(linha.metrica.numerador)} de ${decimal1.format(linha.metrica.denominador)}`}
                  </span>
                </td>
                <td className="num">{valor(linha.metrica, linha.formato)}</td>
                <td className="num sem-quebra">{meta(linha.metrica, linha.formato)}</td>
                <td>
                  <Situacao linha={linha} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="caption muted" style={{ marginTop: 10 }}>
          Conversão para pago e retenção começam no M1, com a cobrança ligada.
        </p>
      </div>
    </>
  )
}
