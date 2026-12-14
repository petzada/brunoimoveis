// Apagar a conta (mockup aprovado fatia5 › Conta › "Apagar conta · confirmação"): o que some, em
// números da própria conta, e a confirmação digitando APAGAR. Depois, a tela "conta marcada" (com
// "Cancelar a exclusão": entrar de novo cancela, contratos.md §7).
import { ConfirmarApagarConta } from '@/componentes/app/conta-cliente'
import { inteiro } from '@/componentes/app/formato'
import { TopoDeTela } from '@/componentes/app/pecas'
import { oQueSomeComAConta } from '@/componentes/app/servidor/conta-tela'
import { exigirUsuario } from '@/lib/sessao'

export const metadata = { title: 'Apagar minha conta' }
export const dynamic = 'force-dynamic'

function contar(n: number, um: string, varios: string): string {
  return `${inteiro(n)} ${n === 1 ? um : varios}`
}

export default async function ApagarConta() {
  const sessao = await exigirUsuario('/conta/apagar')
  const o = await oQueSomeComAConta(sessao)
  const itens = [
    o.perfis > 0 ? `${contar(o.perfis, 'perfil', 'perfis')} e os valores do seu bolso` : null,
    o.favoritos + o.ajustes > 0
      ? `${contar(o.favoritos, 'favorito', 'favoritos')} e ${contar(o.ajustes, 'ajuste', 'ajustes')}`
      : null,
    o.perguntas + o.editais > 0
      ? `${contar(o.perguntas, 'pergunta', 'perguntas')} e ${contar(o.editais, 'edital enviado', 'editais enviados')}`
      : null,
    'Suas preferências de alerta',
  ].filter((item): item is string => !!item)

  return (
    <div className="bg-surface flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <TopoDeTela titulo="Apagar minha conta" voltar="/conta" />
      <main
        className="pad coluna-estreita"
        id="conteudo"
        style={{ paddingBottom: 0, flex: 1, display: 'flex', flexDirection: 'column' }}
      >
        <ConfirmarApagarConta>
          <h2 className="titulo-tela-g" style={{ fontSize: 24, lineHeight: '30px' }}>
            Tem certeza? Isto apaga tudo em 24 horas.
          </h2>
          <ul className="small lista-apagar">
            {itens.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <p className="small muted">
            Nas próximas 24 h você ainda pode cancelar entrando de novo. Depois disso, não há como
            recuperar.
          </p>
        </ConfirmarApagarConta>
      </main>
    </div>
  )
}
