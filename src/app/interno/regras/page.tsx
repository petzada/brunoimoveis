// Regras de modalidade (mockup fatia5): o texto mostrado na ficha quando não há edital.
import { listarRegrasModalidade } from '@shared/db/painel'
import { dataCompleta } from '@/componentes/app/formato'
import { EditorDeRegras } from '@/componentes/interno/cliente/regras'
import { nomesDosUsuarios } from '@/componentes/interno/servidor/telas'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Regras de modalidade' }
export const dynamic = 'force-dynamic'

export default async function Regras() {
  const sessao = await exigirPapel('especialista', '/interno/regras')
  const d1 = sessao.ambiente.DB
  const regras = await listarRegrasModalidade(d1)
  const nomes = await nomesDosUsuarios(
    d1,
    regras.map((regra) => regra.revisadoPor),
  )
  return (
    <>
      <div className="int-cab">
        <div>
          <h2>Regras de modalidade</h2>
          <p>Texto mostrado na ficha quando não há edital. Publicar troca o texto na hora.</p>
        </div>
      </div>
      <EditorDeRegras
        regras={regras.map((regra) => ({
          ...regra,
          revisao: regra.revisadoPor
            ? `Revisada por ${nomes.get(regra.revisadoPor) ?? regra.revisadoPor}${regra.revisadoEm ? ` em ${dataCompleta(regra.revisadoEm)}` : ''}`
            : 'Ainda não revisada pela equipe',
        }))}
      />
    </>
  )
}
