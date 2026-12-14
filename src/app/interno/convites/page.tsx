// Convites e lista de espera (mockup fatia5): abas "Lista de espera" e "Convidados", em páginas de 200
// por ordem de inscrição (D30).
import Link from 'next/link'
import { listaDeEspera, listarConvites, resumoDosConvites } from '@shared/db/painel'
import { cx } from '@/componentes/app/classes'
import { dataCompleta } from '@/componentes/app/formato'
import { ConvidarPorEmail, ListaDeEspera } from '@/componentes/interno/cliente/convites'
import { numero } from '@/componentes/interno/formato-painel'
import { nomesDosUsuarios } from '@/componentes/interno/servidor/telas'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Convites e lista de espera' }
export const dynamic = 'force-dynamic'

const POR_PAGINA = 200

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> }

const texto = (valor: string | string[] | undefined) =>
  typeof valor === 'string' && valor.length <= 64 ? valor : undefined

export default async function Convites({ searchParams }: Props) {
  const sessao = await exigirPapel('especialista', '/interno/convites')
  const d1 = sessao.ambiente.DB
  const busca = await searchParams
  const aba = busca.aba === 'convidados' ? 'convidados' : 'lista'
  const depoisDe = texto(busca.depoisDe)
  const fundador = sessao.usuario.papel === 'fundador'
  const resumo = await resumoDosConvites(d1)

  const abas = (
    <div className="abas" role="tablist" aria-label="Convites">
      <Link
        role="tab"
        aria-selected={aba === 'lista'}
        className={cx('aba', aba === 'lista' && 'is-sel')}
        href="/interno/convites"
      >
        Lista de espera <span className="cont">{numero(resumo.inscritos)}</span>
      </Link>
      <Link
        role="tab"
        aria-selected={aba === 'convidados'}
        className={cx('aba', aba === 'convidados' && 'is-sel')}
        href="/interno/convites?aba=convidados"
      >
        Convidados <span className="cont">{numero(resumo.convites)}</span>
      </Link>
    </div>
  )

  const cabecalho = (
    <div className="int-cab">
      <div>
        <h2>Convites e lista de espera</h2>
        <p>
          {numero(resumo.inscritos)} na lista · {numero(resumo.aguardando)} esperando ·{' '}
          {numero(resumo.convites)} convidados · {numero(resumo.convitesUsados)} entraram
        </p>
      </div>
      <div className="acoes">
        <ConvidarPorEmail fundador={fundador} />
      </div>
    </div>
  )

  if (aba === 'convidados') {
    const convites = await listarConvites(d1, { depoisDe, limite: POR_PAGINA })
    const nomes = await nomesDosUsuarios(
      d1,
      convites.map((c) => c.criadoPor),
    )
    const proximo = convites.length === POR_PAGINA ? convites.at(-1)?.id : undefined
    return (
      <>
        {cabecalho}
        {abas}
        <div className="int-bloco rolagem">
          {convites.length === 0 ? (
            <p className="small muted">Nenhum convite ainda.</p>
          ) : (
            <table className="tabela densa">
              <thead>
                <tr>
                  <th>E-mail</th>
                  <th>Convidado por</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {convites.map((convite) => (
                  <tr key={convite.id}>
                    <td>{convite.email ?? <span className="muted">Link sem e-mail</span>}</td>
                    <td>
                      {convite.criadoPor ? (nomes.get(convite.criadoPor) ?? 'Equipe') : 'Sistema'}
                    </td>
                    <td>
                      {convite.usadoEm ? (
                        <span className="estado ok">Entrou em {dataCompleta(convite.usadoEm)}</span>
                      ) : (
                        <span className="estado parado">Ainda não entrou</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {proximo ? (
          <Link
            className="btn btn-secondary btn-sm"
            style={{ justifySelf: 'start' }}
            href={`/interno/convites?aba=convidados&depoisDe=${encodeURIComponent(proximo)}`}
          >
            Próximos {POR_PAGINA}
          </Link>
        ) : null}
      </>
    )
  }

  const inscricoes = await listaDeEspera(d1, { depoisDe, limite: POR_PAGINA })
  const proximo = inscricoes.length === POR_PAGINA ? inscricoes.at(-1)?.id : undefined
  return (
    <>
      {cabecalho}
      {abas}
      <ListaDeEspera inscricoes={inscricoes} fundador={fundador} />
      {proximo ? (
        <Link
          className="btn btn-secondary btn-sm"
          style={{ justifySelf: 'start' }}
          href={`/interno/convites?depoisDe=${encodeURIComponent(proximo)}`}
        >
          Próximos {POR_PAGINA}
        </Link>
      ) : null}
    </>
  )
}
