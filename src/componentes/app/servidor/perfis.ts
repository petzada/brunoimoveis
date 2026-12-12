// Perfis financeiros do usuário (F1, contratos.md §4 e §7 `/api/perfis`). Tudo pela porta
// `doUsuario` (dono embutido) e pela cifra de `shared/db/perfis.ts`. Criar ou editar um perfil põe
// `{ perfilId }` na fila `compatibilidade` (notificacoes.md §1): o motor recalcula e o feed mostra
// "calculando" até lá.
import { and, asc, eq } from 'drizzle-orm'
import type { PerfilFinanceiro } from '@shared/contratos/regras'
import { novoId } from '@shared/contratos/ids'
import { LIMITES } from '@shared/assinatura'
import { planoEfetivo } from '@shared/cotas'
import { doUsuario } from '@shared/db/dono'
import { chaveDoPerfil, linhaDoPerfil, perfilDaLinha } from '@shared/db/perfis'
import { carregarPremissas } from '@shared/db/premissas'
import { perfilFinanceiro } from '@shared/db/schema'
import { rastrear } from '@shared/rastreio'
import { nomeDoObjetivo } from '../formato'
import { CIDADE_COBERTA, PADROES_DO_PERFIL, type EntradaPerfilValida } from '../perfil-entrada'
import { ErroDoApp, naoEncontrado, type SessaoDoApp } from './http'

/** Perfis do usuário, do mais antigo para o mais novo. */
export async function listarPerfis(sessao: SessaoDoApp): Promise<PerfilFinanceiro[]> {
  const { DB } = sessao.ambiente
  const chave = chaveDoPerfil(sessao.ambiente)
  const linhas = await doUsuario(DB, sessao.usuarioId)
    .selecionar(perfilFinanceiro)
    .orderBy(asc(perfilFinanceiro.criadoEm), asc(perfilFinanceiro.id))
  return Promise.all(linhas.map((linha) => perfilDaLinha(linha, chave)))
}

/** Um perfil do usuário, ou `null` (inclusive quando o id é de outra pessoa). */
export async function obterPerfil(
  sessao: SessaoDoApp,
  perfilId: string,
): Promise<PerfilFinanceiro | null> {
  const linha = await doUsuario(sessao.ambiente.DB, sessao.usuarioId).primeiro(
    perfilFinanceiro,
    eq(perfilFinanceiro.id, perfilId),
  )
  return linha ? perfilDaLinha(linha, chaveDoPerfil(sessao.ambiente)) : null
}

/**
 * O perfil que vale para a tela: o pedido (cookie ou parâmetro), se for do usuário; senão o primeiro.
 * `null` quando o usuário ainda não tem perfil (vai para o onboarding).
 */
export async function perfilAtivo(
  sessao: SessaoDoApp,
  pedido?: string | null,
): Promise<{ ativo: PerfilFinanceiro; todos: PerfilFinanceiro[] } | null> {
  const todos = await listarPerfis(sessao)
  if (todos.length === 0) return null
  const ativo = todos.find((perfil) => perfil.id === pedido) ?? todos[0]!
  return { ativo, todos }
}

function montarPerfil(
  id: string,
  usuarioId: string,
  entrada: EntradaPerfilValida,
  base: Pick<
    PerfilFinanceiro,
    'nome' | 'tipos' | 'aceitaOcupado' | 'aceitaReforma' | 'margemAlvo' | 'yieldAlvo'
  >,
): PerfilFinanceiro {
  const usaFinanciamento = entrada.financiamento === 'sim'
  const fgts = entrada.fgtsCentavos ?? 0
  return {
    id,
    usuarioId,
    nome: entrada.nome ?? base.nome,
    dinheiroDisponivelCentavos: entrada.dinheiroDisponivelCentavos,
    usaFinanciamento,
    rendaMensalCentavos: usaFinanciamento ? entrada.rendaMensalCentavos : undefined,
    usaFgts: usaFinanciamento && fgts > 0,
    fgtsCentavos: usaFinanciamento && fgts > 0 ? fgts : undefined,
    objetivo: entrada.objetivo,
    cidades: [
      {
        uf: CIDADE_COBERTA.uf,
        cidade: CIDADE_COBERTA.cidade,
        ...(entrada.bairros.length > 0 ? { bairros: [...new Set(entrada.bairros)] } : {}),
      },
    ],
    tipos: entrada.tipos ?? base.tipos,
    aceitaOcupado: entrada.aceitaOcupado ?? base.aceitaOcupado,
    aceitaReforma: entrada.aceitaReforma ?? base.aceitaReforma,
    margemAlvo: entrada.margemAlvo ?? base.margemAlvo,
    yieldAlvo: entrada.yieldAlvo ?? base.yieldAlvo,
  }
}

async function recalcular(sessao: SessaoDoApp, perfilId: string): Promise<void> {
  await sessao.ambiente.FILA_COMPATIBILIDADE.send({ perfilId })
}

/** Cria um perfil, respeitando a cota de perfis do plano (PRD §5.2). */
export async function criarPerfil(
  sessao: SessaoDoApp,
  entrada: EntradaPerfilValida,
): Promise<PerfilFinanceiro> {
  const { DB } = sessao.ambiente
  const eu = doUsuario(DB, sessao.usuarioId)
  const [plano, quantos] = await Promise.all([
    planoEfetivo(DB, sessao.usuarioId),
    eu.contar(perfilFinanceiro),
  ])
  const limite = LIMITES[plano].perfis
  if (quantos >= limite) {
    throw new ErroDoApp(
      409,
      limite === 1
        ? 'Seu plano guarda 1 perfil. Edite o que você já tem.'
        : `Seu plano guarda até ${limite} perfis. Edite ou apague um deles.`,
    )
  }
  const premissas = await carregarPremissas(DB)
  const nomeBase = nomeDoObjetivo(entrada.objetivo)
  const nome = quantos === 0 ? nomeBase : `${nomeBase} ${quantos + 1}`
  const perfil = montarPerfil(novoId('prf'), sessao.usuarioId, entrada, {
    nome,
    tipos: [...PADROES_DO_PERFIL.tipos],
    aceitaOcupado: PADROES_DO_PERFIL.aceitaOcupado,
    aceitaReforma: PADROES_DO_PERFIL.aceitaReforma,
    margemAlvo: premissas.numeros.margem_alvo_padrao,
    yieldAlvo: undefined,
  })
  await eu.inserir(perfilFinanceiro, await linhaDoPerfil(perfil, chaveDoPerfil(sessao.ambiente)))
  await recalcular(sessao, perfil.id)
  await rastrear(DB, 'perfil_criado', { objetivo: perfil.objetivo }, sessao.usuarioId)
  return perfil
}

/** Edita um perfil do usuário (o que não vier na entrada fica como estava). */
export async function editarPerfil(
  sessao: SessaoDoApp,
  perfilId: string,
  entrada: EntradaPerfilValida,
): Promise<PerfilFinanceiro> {
  const atual = await obterPerfil(sessao, perfilId)
  if (!atual) throw naoEncontrado('Não encontramos esse perfil.')
  const perfil = montarPerfil(atual.id, sessao.usuarioId, entrada, atual)
  const linha = await linhaDoPerfil(perfil, chaveDoPerfil(sessao.ambiente))
  await doUsuario(sessao.ambiente.DB, sessao.usuarioId).atualizar(
    perfilFinanceiro,
    linha,
    eq(perfilFinanceiro.id, perfilId),
  )
  await recalcular(sessao, perfil.id)
  await rastrear(
    sessao.ambiente.DB,
    'perfil_editado',
    { objetivo: perfil.objetivo },
    sessao.usuarioId,
  )
  return perfil
}

/** Apaga um perfil do usuário. O último não pode ser apagado: o feed precisa de um perfil. */
export async function apagarPerfil(sessao: SessaoDoApp, perfilId: string): Promise<void> {
  const eu = doUsuario(sessao.ambiente.DB, sessao.usuarioId)
  const existe = await eu.primeiro(perfilFinanceiro, eq(perfilFinanceiro.id, perfilId))
  if (!existe) throw naoEncontrado('Não encontramos esse perfil.')
  if ((await eu.contar(perfilFinanceiro)) <= 1) {
    throw new ErroDoApp(409, 'Esse é o seu único perfil. Edite-o em vez de apagar.')
  }
  await eu.apagar(perfilFinanceiro, and(eq(perfilFinanceiro.id, perfilId)))
}

/** O que o navegador recebe de um perfil (o mesmo `PerfilFinanceiro`, sem o id do usuário). */
export function perfilParaTela(perfil: PerfilFinanceiro) {
  const { usuarioId: _usuarioId, ...resto } = perfil
  return resto
}
export type PerfilNaTela = ReturnType<typeof perfilParaTela>
