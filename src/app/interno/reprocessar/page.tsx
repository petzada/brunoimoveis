// Reprocessar análises (mockup fatia5 › Reprocessar): só o fundador (custa IA, pedido #82h).
import { VERSAO_PROMPT } from '@shared/analise/versao'
import { FormularioDeReprocessar } from '@/componentes/interno/cliente/reprocessar'
import { SoFundador } from '@/componentes/interno/so-fundador'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Reprocessar' }

export default async function Reprocessar() {
  const sessao = await exigirPapel('especialista', '/interno/reprocessar')
  return (
    <>
      <div className="int-cab">
        <div>
          <h2>Reprocessar análises</h2>
          <p>Quando o prompt ou o modelo muda, refaça as análises em lote.</p>
        </div>
      </div>
      {sessao.usuario.papel === 'fundador' ? (
        <FormularioDeReprocessar versaoAtual={VERSAO_PROMPT} />
      ) : (
        <SoFundador
          titulo="Só o fundador reprocessa análises"
          texto="Reprocessar gasta dinheiro de IA. Se uma análise precisa ser refeita, peça ao fundador."
        />
      )}
    </>
  )
}
