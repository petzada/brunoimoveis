// Fila e lotes (mockup fatia2 › 3): as análises do catálogo vão em lotes pela Batch API (a cada 30
// min). Mostra cada lote, quanto custou e o que está esperando. Fila parada = nenhum lote concluído em
// 2 h com itens esperando.
import { diaEHora } from '@/componentes/app/formato'
import { Icone } from '@/componentes/app/icone'
import { cx } from '@/componentes/app/classes'
import { TentarDeNovo } from '@/componentes/interno/cliente/reprocessar'
import { haQuanto, numero, usd } from '@/componentes/interno/formato-painel'
import { carregarFila } from '@/componentes/interno/servidor/fila'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Fila e lotes' }
export const dynamic = 'force-dynamic'

const DUAS_HORAS_MS = 2 * 60 * 60 * 1000

const ESTADO_DO_LOTE: Record<string, { classe: string; texto: string }> = {
  montando: { classe: 'parado', texto: 'Montando' },
  enviado: { classe: 'atencao', texto: 'Enviado' },
  concluido: { classe: 'ok', texto: 'Concluído' },
  falhou: { classe: 'erro', texto: 'Falhou' },
}

const ETAPA: Record<string, string> = { extracao: 'Extração', riscos: 'Riscos e resumo' }

export default async function FilaELotes() {
  const sessao = await exigirPapel('especialista', '/interno/fila')
  const agora = new Date()
  const fila = await carregarFila(sessao.ambiente.DB, agora)
  const esperando = (fila.resumo.analises.pendente ?? 0) + (fila.resumo.analises.em_lote ?? 0)
  const ultimoConcluido = fila.lotes
    .map((lote) => lote.concluidoEm)
    .filter((data): data is string => Boolean(data))
    .sort()
    .at(-1)
  const parada =
    esperando > 0 &&
    (!ultimoConcluido || agora.getTime() - new Date(ultimoConcluido).getTime() > DUAS_HORAS_MS)
  const loteQueFalhou = fila.lotes.find((lote) => lote.status === 'falhou')
  const fundador = sessao.usuario.papel === 'fundador'

  return (
    <>
      {parada ? (
        <div className="aviso a-atencao" role="alert">
          <Icone nome="alerta" />
          <div>
            <strong>
              A fila de análise está parada
              {ultimoConcluido
                ? ` (último lote concluído ${haQuanto(ultimoConcluido, agora)})`
                : ''}
            </strong>
            {numero(esperando)} {esperando === 1 ? 'imóvel espera' : 'imóveis esperam'} análise e
            aparecem no feed como &quot;Analisando&quot;.
            {loteQueFalhou?.erro
              ? ` O lote ${loteQueFalhou.id} falhou: ${loteQueFalhou.erro}`
              : ''}{' '}
            Confira a chave da API nos segredos e o cron do motor.
          </div>
        </div>
      ) : null}

      <div className="int-cab">
        <div>
          <h2>Fila e lotes</h2>
          <p>Lotes de até 500 análises · cron a cada 30 min</p>
        </div>
      </div>

      <dl className="kpis" style={{ ['--cols' as string]: 4 }}>
        <div className={cx(parada && 'atencao-kpi')}>
          <dt>Esperando análise</dt>
          <dd>{numero(fila.resumo.analises.pendente ?? 0)}</dd>
        </div>
        <div>
          <dt>Em lote enviado</dt>
          <dd>{numero(fila.resumo.analises.em_lote ?? 0)}</dd>
        </div>
        <div>
          <dt>Concluídas (total)</dt>
          <dd>{numero(fila.resumo.analises.concluida ?? 0)}</dd>
        </div>
        <div>
          <dt>Custo de IA hoje</dt>
          <dd>{usd(fila.custoIa.custoUsd)}</dd>
        </div>
      </dl>

      <div className="int-bloco">
        <h3>Lotes</h3>
        {fila.lotes.length === 0 ? (
          <p className="small muted">
            Nenhum lote ainda. O primeiro sai na próxima rodada do cron.
          </p>
        ) : (
          <div className="rolagem">
            <table className="tabela densa">
              <thead>
                <tr>
                  <th>Lote</th>
                  <th>Etapa</th>
                  <th>Estado</th>
                  <th className="num">Análises</th>
                  <th>Enviado</th>
                  <th>Concluído</th>
                  <th className="num">Custo</th>
                </tr>
              </thead>
              <tbody>
                {fila.lotes.map((lote) => {
                  const estado = ESTADO_DO_LOTE[lote.status] ?? {
                    classe: 'parado',
                    texto: lote.status,
                  }
                  return (
                    <tr key={lote.id} className={cx(lote.status === 'falhou' && 'alerta-linha')}>
                      <td>
                        <code>{lote.id.slice(-8)}</code>
                        {lote.erro ? <span className="sub">{lote.erro}</span> : null}
                      </td>
                      <td>{ETAPA[lote.etapa] ?? lote.etapa}</td>
                      <td>
                        <span className={cx('estado', estado.classe)}>{estado.texto}</span>
                      </td>
                      <td className="num">{numero(lote.totalDeItens)}</td>
                      <td>{lote.enviadoEm ? diaEHora(lote.enviadoEm) : '—'}</td>
                      <td>{lote.concluidoEm ? diaEHora(lote.concluidoEm) : '—'}</td>
                      <td className="num">
                        {typeof lote.custoUsd === 'number' ? usd(lote.custoUsd) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="int-bloco">
        <h3>
          Análises que falharam <span className="caption muted">últimos 7 dias</span>
        </h3>
        {fila.falhas.length === 0 ? (
          <p className="small muted">Nenhuma análise falhou nos últimos 7 dias.</p>
        ) : (
          <div className="rolagem">
            <table className="tabela densa">
              <thead>
                <tr>
                  <th>Imóvel</th>
                  <th>Motivo</th>
                  <th>Quando</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {fila.falhas.map((falha) => (
                  <tr key={falha.id}>
                    <td>
                      {falha.imovelId ? (
                        <a href={`/imovel/${falha.imovelId}`}>
                          <code>{falha.imovelId}</code>
                        </a>
                      ) : (
                        '—'
                      )}
                      <span className="sub">prompt {falha.versaoPrompt}</span>
                    </td>
                    <td>{falha.erro ?? 'Sem motivo registrado'}</td>
                    <td className="sem-quebra">
                      {falha.criadaEm ? diaEHora(falha.criadaEm) : '—'}
                    </td>
                    <td className="acao">
                      {fundador && falha.imovelId ? (
                        <TentarDeNovo imovelId={falha.imovelId} />
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!fundador && fila.falhas.length > 0 ? (
          <p className="caption muted" style={{ marginTop: 8 }}>
            Só o fundador pede a análise de novo (custa IA).
          </p>
        ) : null}
      </div>
    </>
  )
}
