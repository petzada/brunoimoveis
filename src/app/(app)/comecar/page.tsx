// Onboarding /comecar (F1; mockup docs/telas/fatia1-acesso.html › Onboarding). Sem perfil: cria o
// primeiro. `?perfil=ID`: edita aquele perfil (só o dono). `?novo=1`: mais um perfil (cota do plano).
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { redirect } from 'next/navigation'
import { global } from '@shared/db/dono'
import { imovel } from '@shared/db/schema'
import { cidadeComparavel } from '@shared/notificacoes/compatibilidade'
import { Onboarding } from '@/componentes/app/onboarding'
import { CIDADE_COBERTA } from '@/componentes/app/perfil-entrada'
import { contextoDaPagina } from '@/componentes/app/servidor/pagina'
import { obterPerfil, perfilParaTela } from '@/componentes/app/servidor/perfis'

export const metadata = { title: 'Seu perfil' }

type Parametros = Promise<Record<string, string | string[] | undefined>>

export default async function Comecar({ searchParams }: { searchParams: Parametros }) {
  const parametros = await searchParams
  const { sessao, perfis } = await contextoDaPagina('/comecar')
  const idEditado = typeof parametros.perfil === 'string' ? parametros.perfil : null
  const novo = parametros.novo === '1'

  const editado = idEditado ? await obterPerfil(sessao, idEditado) : null
  if (idEditado && !editado) redirect('/inicio')
  if (perfis && !editado && !novo) redirect('/inicio')

  // Bairros que o catálogo já tem, para a busca do passo "Onde" (além das zonas). O CSV da Caixa grava
  // a cidade sem acento e em maiúsculas ("SAO PAULO"): aceita as duas grafias.
  const linhas = await global(sessao.ambiente.DB)
    .selecionarCampos(
      { bairro: imovel.bairro },
      imovel,
      and(
        eq(imovel.uf, CIDADE_COBERTA.uf),
        inArray(imovel.cidade, [CIDADE_COBERTA.cidade, cidadeComparavel(CIDADE_COBERTA.cidade)]),
        isNotNull(imovel.bairro),
      ),
    )
    .groupBy(imovel.bairro)
    .limit(400)
  const bairros = linhas.map((l) => l.bairro).filter((b): b is string => !!b)

  return (
    <Onboarding
      perfil={editado ? perfilParaTela(editado) : undefined}
      bairrosDoCatalogo={bairros}
      temOutroPerfil={!!perfis}
    />
  )
}
