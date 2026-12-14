// Saúde (mockup fatia2 › 1 e 2): "está tudo coletando e analisando?" numa olhada. Números do dia,
// coletores e serviços; estado sempre com ponto + palavra. Problema de todo o sistema vai num aviso
// no topo; problema de um coletor fica na linha dele.
import Link from 'next/link'
import { NOMES_DAS_FILAS } from '@shared/contratos/filas'
import { dataCompleta, diaEHora } from '@/componentes/app/formato'
import { Icone } from '@/componentes/app/icone'
import { cx } from '@/componentes/app/classes'
import { haQuanto, numero, porcento1, usd } from '@/componentes/interno/formato-painel'
import {
  carregarSaude,
  estadoDoColetor,
  type EstadoDoColetor,
} from '@/componentes/interno/servidor/telas'
import { exigirPapel } from '@/lib/sessao'

// O `template` do layout não vale para a página do próprio segmento.
export const metadata = { title: { absolute: 'Saúde · Painel' } }
export const dynamic = 'force-dynamic'

const ESTADO: Record<EstadoDoColetor, { classe: string; texto: string }> = {
  coletando: { classe: 'ok', texto: 'Coletando' },
  bloqueado: { classe: 'erro', texto: 'Bloqueado' },
  erro: { classe: 'erro', texto: 'Falhou' },
  desligado: { classe: 'parado', texto: 'Desligado' },
  sem_coleta: { classe: 'parado', texto: 'Sem coleta ainda' },
}

const NOME_DA_FONTE: Record<string, string> = {
  caixa: 'Caixa · SP (CSV)',
  mega: 'Mega Leilões',
  frazao: 'Frazão Leilões',
}

export default async function Saude() {
  const sessao = await exigirPapel('especialista', '/interno')
  const agora = new Date()
  const s = await carregarSaude(sessao.ambiente, agora)
  const filasConfiguradas = Object.values(s.estado.filas).filter(Boolean).length
  const estadoDe = (fonte: (typeof s.estado.fontes)[number]) =>
    estadoDoColetor({ ...fonte, ligada: s.coletorLigado[fonte.id] ?? false })
  const bloqueados = s.estado.fontes.filter(
    (fonte) => estadoDe(fonte) === 'bloqueado' || estadoDe(fonte) === 'erro',
  )
  const custoAcima = s.alertaUsd !== null && s.custoHojeUsd > s.alertaUsd
  const naoVerificadosAcima =
    s.naoVerificados.valor !== null &&
    s.naoVerificados.meta !== null &&
    s.naoVerificados.valor > s.naoVerificados.meta
  const mortas = s.estado.mensagensMortas ?? 0

  return (
    <>
      {!s.estado.d1.ok || !s.estado.r2.ok ? (
        <div className="aviso a-risco" role="alert">
          <Icone nome="triangulo" />
          <div>
            <strong>
              {!s.estado.d1.ok ? 'O banco (D1) não respondeu' : 'Os arquivos (R2) não responderam'}
            </strong>
            {s.estado.d1.erro ?? s.estado.r2.erro}
          </div>
        </div>
      ) : null}
      {bloqueados.map((fonte) => (
        <div className="aviso a-risco" role="alert" key={fonte.id}>
          <Icone nome="triangulo" />
          <div>
            <strong>
              O coletor da {NOME_DA_FONTE[fonte.id] ?? fonte.id} parou
              {fonte.ultimaColetaEm ? ` em ${diaEHora(fonte.ultimaColetaEm)}` : ''}
            </strong>
            {estadoDe(fonte) === 'bloqueado'
              ? 'Seguimos a regra: não tentamos contornar e a fonte fica parada. Confira o site manualmente; se estiver normal, religue a coleta amanhã.'
              : 'A última coleta terminou com erro. Os imóveis que não apareceram continuam ativos até a próxima coleta completa.'}{' '}
            <span className="muted">Registro: {fonte.ultimaColetaErro}</span>
          </div>
        </div>
      ))}

      <div className="int-cab">
        <div>
          <h2>Saúde</h2>
          <p>
            {dataCompleta(s.agora)} · atualizado {diaEHora(s.agora).replace(/^.* às /, 'às ')}
          </p>
        </div>
        <Link className="btn btn-secondary btn-sm" href="/interno" prefetch={false}>
          <Icone nome="atualizar" />
          Atualizar
        </Link>
      </div>

      <dl className="kpis" style={{ ['--cols' as string]: 4 }}>
        <div>
          <dt>Imóveis ativos</dt>
          <dd>{numero(s.imoveisAtivos)}</dd>
        </div>
        <div>
          <dt>Analisados hoje</dt>
          <dd>
            {numero(s.analisadasHoje)}
            {s.analisesPorStatus.pendente || s.analisesPorStatus.em_lote ? (
              <small>
                {numero((s.analisesPorStatus.pendente ?? 0) + (s.analisesPorStatus.em_lote ?? 0))}{' '}
                esperando
              </small>
            ) : null}
          </dd>
        </div>
        <div className={cx(naoVerificadosAcima && 'atencao-kpi')}>
          <dt>Campos não verificados · 7 dias</dt>
          <dd>
            {s.naoVerificados.valor === null ? '—' : porcento1(s.naoVerificados.valor)}
            {s.naoVerificados.meta !== null ? (
              <small>meta ≤ {porcento1(s.naoVerificados.meta)}</small>
            ) : null}
          </dd>
        </div>
        <div className={cx(custoAcima && 'alerta-kpi')}>
          <dt>Custo de IA hoje</dt>
          <dd>
            {usd(s.custoHojeUsd)}
            {s.alertaUsd !== null ? (
              <small>
                {custoAcima ? `passou de ${usd(s.alertaUsd)}` : `alerta em ${usd(s.alertaUsd)}`}
              </small>
            ) : null}
          </dd>
        </div>
      </dl>

      <div className="int-bloco">
        <h3>
          Coletores <span className="caption muted">coleta diária às 05h00</span>
        </h3>
        {s.estado.fontes.length === 0 ? (
          <p className="small muted">Nenhuma fonte cadastrada.</p>
        ) : (
          <>
            <div className="rolagem so-desktop">
              <table className="tabela densa">
                <thead>
                  <tr>
                    <th>Fonte</th>
                    <th>Estado</th>
                    <th>Última coleta</th>
                    <th className="num">Itens</th>
                    <th>Registro</th>
                  </tr>
                </thead>
                <tbody>
                  {s.estado.fontes.map((fonte) => {
                    const estado = estadoDe(fonte)
                    return (
                      <tr
                        key={fonte.id}
                        className={cx(
                          (estado === 'bloqueado' || estado === 'erro') && 'alerta-linha',
                        )}
                      >
                        <td>{NOME_DA_FONTE[fonte.id] ?? fonte.id}</td>
                        <td>
                          <span className={cx('estado', ESTADO[estado].classe)}>
                            {ESTADO[estado].texto}
                          </span>
                        </td>
                        <td>{fonte.ultimaColetaEm ? diaEHora(fonte.ultimaColetaEm) : '—'}</td>
                        <td className="num">
                          {fonte.ultimaColetaItens === null ? '—' : numero(fonte.ultimaColetaItens)}
                        </td>
                        <td className="muted">{fonte.ultimaColetaErro ?? '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="so-celular">
              {s.estado.fontes.map((fonte) => {
                const estado = estadoDe(fonte)
                return (
                  <div className="m-coletor" key={fonte.id}>
                    <b style={{ fontWeight: 600 }}>{NOME_DA_FONTE[fonte.id] ?? fonte.id}</b>
                    <span className={cx('estado', ESTADO[estado].classe)}>
                      {ESTADO[estado].texto}
                    </span>
                    <span className="detalhe">
                      {fonte.ultimaColetaEm ? haQuanto(fonte.ultimaColetaEm, agora) : 'sem coleta'}
                      {fonte.ultimaColetaItens !== null
                        ? ` · ${numero(fonte.ultimaColetaItens)} itens`
                        : ''}
                    </span>
                  </div>
                )
              })}
            </div>
          </>
        )}
        <p className="caption muted" style={{ marginTop: 10 }}>
          Imóveis que não apareceram numa coleta com bloqueio continuam ativos; só uma coleta
          completa encerra imóveis sumidos.
        </p>
      </div>

      <div className="dois">
        <div className="int-bloco">
          <h3>
            Filas
            {mortas > 0 ? (
              <span className="estado erro">
                {mortas} {mortas === 1 ? 'morta' : 'mortas'}
              </span>
            ) : null}
          </h3>
          <table className="tabela densa">
            <thead>
              <tr>
                <th>Fila</th>
                <th>Produtor</th>
              </tr>
            </thead>
            <tbody>
              {NOMES_DAS_FILAS.map((fila) => (
                <tr key={fila}>
                  <td>
                    <code>{fila}</code>
                  </td>
                  <td>
                    {s.estado.filas[fila] ? (
                      <span className="estado ok">Ligada</span>
                    ) : (
                      <span className="estado erro">Sem binding</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="caption muted" style={{ marginTop: 10 }}>
            {filasConfiguradas} de {NOMES_DAS_FILAS.length} filas ligadas. O tamanho de cada fila
            fica no painel da Cloudflare; aqui contamos as mensagens mortas ainda não resolvidas.
          </p>
        </div>
        <div className="int-bloco">
          <h3>Serviços</h3>
          <table className="tabela densa">
            <tbody>
              <tr>
                <td>Banco (D1)</td>
                <td>
                  <span className={cx('estado', s.estado.d1.ok ? 'ok' : 'erro')}>
                    {s.estado.d1.ok ? 'Ok' : 'Fora do ar'}
                  </span>
                </td>
                <td />
              </tr>
              <tr>
                <td>Arquivos (R2)</td>
                <td>
                  <span className={cx('estado', s.estado.r2.ok ? 'ok' : 'erro')}>
                    {s.estado.r2.ok ? 'Ok' : 'Fora do ar'}
                  </span>
                </td>
                <td />
              </tr>
              <tr>
                <td>Mensagens mortas</td>
                <td>
                  <span className={cx('estado', mortas > 0 ? 'erro' : 'ok')}>
                    {mortas > 0 ? `${mortas} sem resolver` : 'Nenhuma'}
                  </span>
                </td>
                <td />
              </tr>
              <tr>
                <td>Revisões esperando</td>
                <td>
                  <span className={cx('estado', s.revisoesAbertas > 0 ? 'atencao' : 'ok')}>
                    {s.revisoesAbertas === 1 ? '1 campo' : `${numero(s.revisoesAbertas)} campos`}
                  </span>
                </td>
                <td className="acao">
                  {s.revisoesAbertas > 0 ? (
                    <Link className="small" href="/interno/revisoes">
                      Revisar
                    </Link>
                  ) : null}
                </td>
              </tr>
              {s.estado.commit ? (
                <tr>
                  <td>Versão no ar</td>
                  <td colSpan={2}>
                    <code>{s.estado.commit.slice(0, 7)}</code>
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
