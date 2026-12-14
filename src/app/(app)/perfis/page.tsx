// Meus perfis (mockup aprovado docs/telas/fatia5-conta-perfis-glossario-painel.html › Perfis): cada
// perfil é um "bolso"; o ativo (cookie do feed) aparece marcado. Contagens Cabe/Apertado do motor;
// sem nenhuma ainda, "Recalculando". A cota do plano limita o "Novo perfil".
import Link from 'next/link'
import { cookies } from 'next/headers'
import { COOKIE_PERFIL } from '@/componentes/app/constantes'
import { inteiro, moedaCurta } from '@/componentes/app/formato'
import { Icone } from '@/componentes/app/icone'
import { NavegacaoInferior, TopoDoApp, TopoDeTela } from '@/componentes/app/pecas'
import { UsarNoFeed } from '@/componentes/app/perfis-cliente'
import { perfisDaLista } from '@/componentes/app/servidor/conta-tela'
import { exigirUsuario } from '@/lib/sessao'
import type { TipoImovel } from '@shared/contratos/dominio'
import type { PerfilFinanceiro } from '@shared/contratos/regras'

export const metadata = { title: 'Meus perfis' }
export const dynamic = 'force-dynamic'

type Parametros = Promise<Record<string, string | string[] | undefined>>

const NOME_CURTO: Record<TipoImovel, string> = {
  apartamento: 'Apto',
  casa: 'Casa',
  terreno: 'Terreno',
  comercial: 'Comercial',
  rural: 'Rural',
  outro: 'Outro',
}

/** Selos de resumo do perfil (lugar, tipos, ocupado, margem), como no mockup. */
function selosDoPerfil(perfil: PerfilFinanceiro): string[] {
  const selos: string[] = []
  const cidade = perfil.cidades[0]
  const bairros = cidade?.bairros?.length ?? 0
  if (cidade) {
    selos.push(
      bairros === 0 ? cidade.cidade : bairros === 1 ? cidade.bairros![0]! : `${bairros} bairros`,
    )
  }
  const tipos = perfil.tipos.filter((t) => t !== 'outro')
  if (tipos.length >= 5) selos.push('Todos os tipos')
  else if (tipos.length === 1) selos.push(`Só ${NOME_CURTO[tipos[0]!].toLowerCase()}`)
  else if (tipos.length === 2)
    selos.push(`${NOME_CURTO[tipos[0]!]} e ${NOME_CURTO[tipos[1]!].toLowerCase()}`)
  else selos.push(`${tipos.length} tipos`)
  selos.push(perfil.aceitaOcupado ? 'Aceita ocupado' : 'Só desocupado')
  if (perfil.objetivo === 'revender') selos.push(`Margem ${Math.round(perfil.margemAlvo * 100)}%`)
  if (perfil.objetivo === 'alugar' && perfil.yieldAlvo)
    selos.push(`Rendimento ${Math.round(perfil.yieldAlvo * 100)}%`)
  return selos
}

function plural(n: number, um: string, varios: string): string {
  return `${inteiro(n)} ${n === 1 ? um : varios}`
}

export default async function Perfis({ searchParams }: { searchParams: Parametros }) {
  const parametros = await searchParams
  const sessao = await exigirUsuario('/perfis')
  const [{ perfis, limite }, cookie] = await Promise.all([
    perfisDaLista(sessao),
    cookies().then((c) => c.get(COOKIE_PERFIL)?.value),
  ])
  const ativoId = perfis.find((p) => p.perfil.id === cookie)?.perfil.id ?? perfis[0]?.perfil.id
  const cheio = perfis.length >= limite
  const salvo = parametros.salvo === '1'

  return (
    <>
      <div className="so-desktop" style={{ display: 'contents' }}>
        <TopoDoApp titulo="Meus perfis" atual="/conta" />
      </div>
      <div className="so-celular" style={{ display: 'contents' }}>
        <TopoDeTela titulo="Meus perfis" voltar="/conta" />
      </div>
      <main className="pad coluna-estreita flex-1" id="conteudo">
        <h1 className="sr-only">Meus perfis</h1>
        {salvo ? (
          <div className="aviso a-ok" role="status">
            <Icone nome="check" />
            <div>
              <strong>Perfil salvo</strong>
              Recalculando os imóveis para você. O feed atualiza em menos de 1 minuto.
            </div>
          </div>
        ) : null}
        {perfis.map(({ perfil, contagens, calculando }) => {
          const ativo = perfil.id === ativoId
          return (
            <section
              key={perfil.id}
              className={`card perfil-card${ativo ? 'is-ativo' : ''}`}
              aria-label={perfil.nome}
            >
              <div className="linha">
                <b>{perfil.nome}</b>
                {calculando ? (
                  <span className="selo selo-sm s-pendente">
                    <Icone nome="relogio" />
                    Recalculando
                  </span>
                ) : ativo ? (
                  <span className="selo selo-sm s-cit">
                    <Icone nome="check" />
                    Ativo no feed
                  </span>
                ) : null}
              </div>
              <p className="num valor-perfil">
                {moedaCurta(perfil.dinheiroDisponivelCentavos)}
                {perfil.usaFgts && perfil.fgtsCentavos ? (
                  <small> + FGTS {moedaCurta(perfil.fgtsCentavos)}</small>
                ) : null}
              </p>
              <div className="resumo">
                {selosDoPerfil(perfil).map((selo) => (
                  <span key={selo} className="selo selo-sm s-neutro">
                    {selo}
                  </span>
                ))}
              </div>
              <div className="linha">
                {ativo ? (
                  <span className="small muted">
                    {calculando
                      ? 'Calculando o que cabe…'
                      : `${plural(contagens.cabe, 'cabe', 'cabem')} · ${plural(contagens.apertado, 'apertado', 'apertados')}`}
                  </span>
                ) : (
                  <UsarNoFeed perfilId={perfil.id} />
                )}
                <Link className="small" href={`/perfis/${perfil.id}`}>
                  Editar
                </Link>
              </div>
            </section>
          )
        })}
        {cheio ? (
          <button type="button" className="btn btn-secondary btn-block" disabled>
            <Icone nome="mais" />
            Novo perfil
          </button>
        ) : (
          <Link className="btn btn-secondary btn-block" href="/comecar?novo=1">
            <Icone nome="mais" />
            Novo perfil
          </Link>
        )}
        <p className="caption muted centro">
          {cheio
            ? limite === 1
              ? 'Seu plano guarda 1 perfil. Edite o que você já tem.'
              : `Você usa os ${limite} perfis do seu plano. Apague um para criar outro.`
            : `Seu plano permite até ${limite} ${limite === 1 ? 'perfil' : 'perfis'}.`}
        </p>
      </main>
      <NavegacaoInferior atual="/conta" />
    </>
  )
}
