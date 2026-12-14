// Editar um perfil (mockup aprovado fatia5 › Perfis › "Editar · mais preferências"): o dinheiro, o
// objetivo e o lugar abrem as respostas do onboarding (/comecar?perfil=ID); aqui ficam os tipos, o
// imóvel ocupado, a reforma e a margem (ou o rendimento, para quem aluga). Só o dono vê.
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { carregarPremissas } from '@shared/db/premissas'
import { moeda, moedaCurta, nomeDoObjetivo } from '@/componentes/app/formato'
import { Icone } from '@/componentes/app/icone'
import { TopoDeTela } from '@/componentes/app/pecas'
import { ApagarPerfil, PreferenciasDoPerfil } from '@/componentes/app/perfis-cliente'
import { listarPerfis, perfilParaTela } from '@/componentes/app/servidor/perfis'
import { exigirUsuario } from '@/lib/sessao'

export const metadata = { title: 'Editar perfil' }
export const dynamic = 'force-dynamic'

export default async function EditarPerfil({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const sessao = await exigirUsuario(`/perfis/${id}`)
  const [perfis, premissas] = await Promise.all([
    listarPerfis(sessao),
    carregarPremissas(sessao.ambiente.DB),
  ])
  const perfil = perfis.find((p) => p.id === id)
  if (!perfil) notFound()

  const n = premissas.numeros
  const textoOcupado = `A desocupação entra no custo (${moedaCurta(n.desocupacao_custo)} e uns ${n.desocupacao_meses} meses)`
  const cidade = perfil.cidades[0]
  const bairros = cidade?.bairros?.length ?? 0
  const onde = cidade
    ? bairros === 0
      ? cidade.cidade
      : `${cidade.cidade} (${bairros} ${bairros === 1 ? 'bairro' : 'bairros'})`
    : ''
  const dinheiro = [
    `${moeda(perfil.dinheiroDisponivelCentavos)} à vista`,
    perfil.usaFinanciamento ? 'com financiamento' : 'sem financiamento',
    perfil.usaFgts && perfil.fgtsCentavos ? `FGTS ${moedaCurta(perfil.fgtsCentavos)}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="bg-surface flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <TopoDeTela
        titulo={perfil.nome}
        voltar="/perfis"
        icone="x"
        rotuloVoltar="Fechar sem salvar"
        acao={<ApagarPerfil perfilId={perfil.id} nome={perfil.nome} unico={perfis.length <= 1} />}
      />
      <main
        className="pad coluna-estreita"
        id="conteudo"
        style={{
          paddingTop: 4,
          paddingBottom: 0,
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Link
          className="card linha-ajuste"
          href={`/comecar?perfil=${perfil.id}`}
          style={{ padding: '14px 16px' }}
        >
          <div>
            <strong>Dinheiro, objetivo e onde</strong>
            <span>
              {dinheiro} · {nomeDoObjetivo(perfil.objetivo)} · {onde}
            </span>
          </div>
          <Icone nome="direita" />
        </Link>
        <PreferenciasDoPerfil
          perfil={perfilParaTela(perfil)}
          textoOcupado={textoOcupado}
          yieldPadrao={n.yield_alvo_padrao}
        />
      </main>
    </div>
  )
}
