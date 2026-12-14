// Painel interno (F13): especialista ou fundador (D35). Os demais recebem 404 (não revela a rota; a
// tela "Esta área é só da equipe" do mockup fatia2 ficou de fora por isso: decisão na linha da fatia 7
// em docs/pedidos-seriais.md). Barra lateral no computador, menu no topo no celular.
import type { Metadata } from 'next'
import { resumoDosConvites } from '@shared/db/painel'
import { estadoDeSaude } from '@shared/db/saude'
import { exigirPapel } from '@/lib/sessao'
import { LateralDoPainel, MenuDoPainel } from '@/componentes/interno/cliente/lateral'
import { revisoesEsperando } from '@/componentes/interno/servidor/telas'
import '@/componentes/app/app.css'
import '@/componentes/interno/interno.css'

export const metadata: Metadata = { title: { default: 'Painel', template: '%s · Painel' } }

export default async function LayoutInterno({ children }: { children: React.ReactNode }) {
  const sessao = await exigirPapel('especialista', '/interno')
  const d1 = sessao.ambiente.DB
  const [revisoes, convites, saude] = await Promise.all([
    revisoesEsperando(d1),
    resumoDosConvites(d1),
    estadoDeSaude(sessao.ambiente),
  ])
  const props = {
    papel: sessao.usuario.papel === 'fundador' ? ('fundador' as const) : ('especialista' as const),
    nome: sessao.usuario.nome,
    email: sessao.usuario.email,
    revisoes,
    alertaNaSaude: !saude.ok || saude.fontes.some((fonte) => Boolean(fonte.ultimaColetaErro)),
    aguardandoConvite: convites.aguardando,
  }
  return (
    <div className="app painel">
      <MenuDoPainel {...props} />
      <div className="int">
        <LateralDoPainel {...props} />
        <main className="int-corpo" id="conteudo">
          {children}
        </main>
      </div>
    </div>
  )
}
