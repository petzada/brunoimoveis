// Premissas (mockup fatia5 › Premissas): números usados quando o edital não informa. Mudar recalcula
// todos os perfis; parâmetros técnicos só o fundador muda (a rota também confere).
import { listarPremissas } from '@shared/db/painel'
import { diaMes } from '@/componentes/app/formato'
import { TabelaDePremissas } from '@/componentes/interno/cliente/premissas'
import { nomesDosUsuarios, totalDePerfis } from '@/componentes/interno/servidor/telas'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Premissas' }
export const dynamic = 'force-dynamic'

/** Nome de quem mudou; uma migration aparece como "Decisão (migration 0013)". */
function quem(atualizadoPor: string, nomes: Map<string, string>): string {
  const nome = nomes.get(atualizadoPor)
  if (nome) return nome
  return atualizadoPor.startsWith('migration') ? `Decisão (${atualizadoPor})` : 'Equipe'
}

export default async function Premissas() {
  const sessao = await exigirPapel('especialista', '/interno/premissas')
  const d1 = sessao.ambiente.DB
  const [premissas, perfis] = await Promise.all([listarPremissas(d1), totalDePerfis(d1)])
  const nomes = await nomesDosUsuarios(
    d1,
    premissas.map((premissa) => premissa.atualizadoPor),
  )
  return (
    <TabelaDePremissas
      fundador={sessao.usuario.papel === 'fundador'}
      totalDePerfis={perfis}
      premissas={premissas.map((premissa) => ({
        ...premissa,
        atualizadaPor: premissa.atualizadoPor
          ? `${quem(premissa.atualizadoPor, nomes)} · ${diaMes(premissa.atualizadoEm)}`
          : `Semente · ${diaMes(premissa.atualizadoEm)}`,
      }))}
    />
  )
}
