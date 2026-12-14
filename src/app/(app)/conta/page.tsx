// Conta (mockup aprovado docs/telas/fatia5-conta-perfis-glossario-painel.html › Conta): e-mail e
// plano, meus perfis, alertas (e-mail ligado ou não, frequência; WhatsApp "em breve"), textos, sair e
// apagar a conta. Tudo pela camada com dono (conta-tela.ts).
import Link from 'next/link'
import { cookies } from 'next/headers'
import { EMAIL_DE_CONTATO } from '@shared/contratos/legal'
import { AlertasDaConta, BotaoSair } from '@/componentes/app/conta-cliente'
import { COOKIE_PERFIL } from '@/componentes/app/constantes'
import { Icone } from '@/componentes/app/icone'
import { NavegacaoInferior, TopoDoApp } from '@/componentes/app/pecas'
import { contaNaTela, NOME_DO_PLANO } from '@/componentes/app/servidor/conta-tela'
import { listarPerfis } from '@/componentes/app/servidor/perfis'
import { exigirUsuario } from '@/lib/sessao'

export const metadata = { title: 'Conta' }
export const dynamic = 'force-dynamic'

function comoEntrou(provedores: string[]): string {
  const google = provedores.includes('google')
  const link = provedores.some((p) => p !== 'google')
  if (google && link) return 'Entra com o Google ou pelo link do e-mail'
  if (google) return 'Entrou com o Google'
  return 'Entrou pelo link do e-mail'
}

export default async function Conta() {
  const sessao = await exigirUsuario('/conta')
  const [conta, perfis, cookie] = await Promise.all([
    contaNaTela(sessao),
    listarPerfis(sessao),
    cookies().then((c) => c.get(COOKIE_PERFIL)?.value),
  ])
  const ativo = perfis.find((p) => p.id === cookie) ?? perfis[0]
  const plano = NOME_DO_PLANO[conta.plano]
  const resumoPerfis =
    perfis.length === 0
      ? 'Nenhum perfil ainda'
      : `${perfis.length} ${perfis.length === 1 ? 'perfil' : 'perfis'}${ativo ? ` · ativo: ${ativo.nome}` : ''}`

  return (
    <>
      <TopoDoApp titulo="Conta" atual="/conta" />
      <main className="pad coluna-estreita flex-1" id="conteudo" style={{ paddingTop: 0 }}>
        <h1 className="titulo-tela-g">Conta</h1>
        <div className="card cartao-linhas">
          <div className="linha-ajuste">
            <div>
              <strong>{conta.dados.email}</strong>
              <span>
                {comoEntrou(conta.provedores)} · beta (plano {plano})
              </span>
            </div>
          </div>
          <Link className="linha-ajuste" href={perfis.length ? '/perfis' : '/comecar'}>
            <div>
              <strong>Meus perfis</strong>
              <span>{resumoPerfis}</span>
            </div>
            <Icone nome="direita" />
          </Link>
        </div>

        <AlertasDaConta inicial={conta.dados.preferencias} />

        <div className="card cartao-linhas">
          <Link className="linha-ajuste" href="/glossario">
            <div>
              <strong>Glossário</strong>
            </div>
            <Icone nome="direita" />
          </Link>
          <Link className="linha-ajuste" href="/termos">
            <div>
              <strong>Termos de uso</strong>
            </div>
            <Icone nome="direita" />
          </Link>
          <Link className="linha-ajuste" href="/privacidade">
            <div>
              <strong>Privacidade</strong>
              <span>Que dados guardamos e por quê</span>
            </div>
            <Icone nome="direita" />
          </Link>
          <a className="linha-ajuste" href={`mailto:${EMAIL_DE_CONTATO}`}>
            <div>
              <strong>Fale com a gente</strong>
              <span>{EMAIL_DE_CONTATO}</span>
            </div>
            <Icone nome="direita" />
          </a>
        </div>

        <BotaoSair />

        <section className="card" style={{ padding: 16, display: 'grid', gap: 8 }}>
          <h2 style={{ fontWeight: 600, fontSize: 16 }}>Apagar minha conta</h2>
          <p className="small muted">
            Apaga perfis, favoritos, perguntas e editais enviados em até 24 horas.
          </p>
          <Link className="btn btn-danger btn-block" href="/conta/apagar">
            <Icone nome="lixo" />
            Apagar minha conta
          </Link>
        </section>
      </main>
      <NavegacaoInferior atual="/conta" />
    </>
  )
}
