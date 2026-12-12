// Utilitário do teste de isolamento entre usuários (regra do Garimpo, AGENTS.md regra 8). Toda
// frente que cria uma consulta a dado de usuário acrescenta um cenário com ele.
//
// Como funciona: cria dois usuários, A e B. `semear` grava dados de A e devolve o que os testes
// precisam (identificadores). Cada item de `tentativas` roda COMO O USUÁRIO B, tentando ler ou mexer
// nos dados de A. O teste passa se:
//   1. a tentativa não devolveu nada (null, undefined, false, 0, lista ou objeto vazio) ou lançou; e
//   2. nenhuma linha de A mudou em nenhuma tabela com dono.
import type { D1Database } from '@cloudflare/workers-types'
import { env } from 'cloudflare:workers'
import { eq, getTableName, inArray } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { novoId } from '../../contratos/ids'
import { entreUsuarios } from '../dono'
import {
  compatibilidade,
  perfilFinanceiro,
  TABELAS_DO_USUARIO,
  TABELAS_MISTAS,
  usuario,
} from '../schema'

/** D1 do ambiente de testes, já com todas as migrations aplicadas. */
export function bancoDeTeste(): D1Database {
  return env.DB
}

/** Cria um usuário (linha do login) e devolve o id. Dados sintéticos. */
export async function criarUsuarioDeTeste(
  d1: D1Database = bancoDeTeste(),
  apelido = 'usuario',
  papel: 'usuario' | 'especialista' | 'fundador' = 'usuario',
): Promise<string> {
  const id = novoId('usr')
  const agora = new Date().toISOString()
  // A camada com dono não cria usuário (quem cria é o login): no teste, pela porta de rotina.
  await entreUsuarios(d1, 'teste: criar usuário sintético').inserirUsuario({
    id,
    nome: `Pessoa ${apelido}`,
    email: `${apelido}-${id.slice(-8).toLowerCase()}@teste.invalid`,
    emailVerificado: true,
    papel,
    criadoEm: agora,
    atualizadoEm: agora,
  })
  return id
}

/** Todas as linhas de um usuário em todas as tabelas com dono, para comparar antes e depois. */
export async function retratoDoUsuario(
  d1: D1Database,
  usuarioId: string,
): Promise<Record<string, unknown[]>> {
  const escopo = entreUsuarios(d1, 'teste de isolamento: retrato do usuário')
  const ordenar = (linhas: unknown[]) =>
    [...linhas].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  const retrato: Record<string, unknown[]> = {}
  for (const tabela of [...Object.values(TABELAS_DO_USUARIO), ...Object.values(TABELAS_MISTAS)]) {
    retrato[getTableName(tabela)] = ordenar(
      await escopo.selecionar(tabela, eq(tabela.usuarioId, usuarioId)),
    )
  }
  retrato.usuario = ordenar(await escopo.selecionar(usuario, eq(usuario.id, usuarioId)))
  const perfis = await escopo.selecionarCampos(
    { id: perfilFinanceiro.id },
    perfilFinanceiro,
    eq(perfilFinanceiro.usuarioId, usuarioId),
  )
  retrato.compatibilidade = perfis.length
    ? ordenar(
        await escopo.selecionar(
          compatibilidade,
          inArray(
            compatibilidade.perfilId,
            perfis.map((perfil) => perfil.id),
          ),
        ),
      )
    : []
  return retrato
}

function vazio(valor: unknown): boolean {
  if (valor === null || valor === undefined || valor === false || valor === 0) return true
  if (Array.isArray(valor)) return valor.length === 0
  if (typeof valor === 'object') {
    // Resultado de escrita do D1 (`{ success, meta: { changes } }`): vazio se nada mudou.
    const meta = (valor as { meta?: { changes?: number } }).meta
    if (meta && typeof meta.changes === 'number') return meta.changes === 0
    return Object.keys(valor as object).length === 0
  }
  return false
}

export interface CenarioDeIsolamento<Dados> {
  /** Grava dados do usuário A e devolve o que as tentativas precisam. */
  semear(d1: D1Database, usuarioA: string): Promise<Dados>
  /** Cada função roda como o usuário B e tenta alcançar os dados de A. */
  tentativas: Record<
    string,
    (d1: D1Database, usuarioB: string, dadosDeA: Dados) => PromiseLike<unknown>
  >
}

/** Registra os testes de isolamento de um domínio. Chame no nível do arquivo de teste. */
export function testarIsolamento<Dados>(dominio: string, cenario: CenarioDeIsolamento<Dados>) {
  describe(`isolamento entre usuários: ${dominio}`, () => {
    for (const [nome, tentar] of Object.entries(cenario.tentativas)) {
      it(`o usuário B não consegue ${nome}`, async () => {
        const d1 = bancoDeTeste()
        const usuarioA = await criarUsuarioDeTeste(d1, 'a')
        const usuarioB = await criarUsuarioDeTeste(d1, 'b')
        const dadosDeA = await cenario.semear(d1, usuarioA)
        const antes = await retratoDoUsuario(d1, usuarioA)

        let resultado: unknown
        try {
          resultado = await tentar(d1, usuarioB, dadosDeA)
        } catch {
          resultado = null
        }

        expect(vazio(resultado), `a tentativa devolveu dados: ${JSON.stringify(resultado)}`).toBe(
          true,
        )
        expect(await retratoDoUsuario(d1, usuarioA)).toEqual(antes)
      })
    }

    it('a semeadura gravou algo do usuário A (senão o teste não prova nada)', async () => {
      const d1 = bancoDeTeste()
      const usuarioA = await criarUsuarioDeTeste(d1, 'a')
      const antes = JSON.stringify(await retratoDoUsuario(d1, usuarioA))
      await cenario.semear(d1, usuarioA)
      expect(JSON.stringify(await retratoDoUsuario(d1, usuarioA))).not.toBe(antes)
    })
  })
}
