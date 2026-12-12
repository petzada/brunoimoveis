// Isolamento entre usuários da camada de dados (AGENTS.md regra 8): o usuário B não alcança nada do
// usuário A por `doUsuario`, e `global` não enxerga linha com dono nas tabelas mistas.
import type { D1Database } from '@cloudflare/workers-types'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { novoId } from '../contratos/ids'
import { doUsuario, entreUsuarios, global } from './dono'
import {
  analise,
  chatMensagem,
  compatibilidade,
  documento,
  favorito,
  fonte,
  imovel,
  perfilFinanceiro,
  preferenciaNotificacao,
} from './schema'
import { bancoDeTeste, criarUsuarioDeTeste, testarIsolamento } from './testes/isolamento'

async function criarImovel(d1: D1Database): Promise<string> {
  const id = novoId('imv')
  await global(d1).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: id,
    modalidade: 'venda_online',
    uf: 'SP',
    cidade: 'São Paulo',
    tipo: 'apartamento',
    linkOficial: 'https://exemplo.invalid/imovel',
  })
  return id
}

interface DadosDeA {
  perfilId: string
  imovelId: string
  documentoId: string
  analiseId: string
}

async function semear(d1: D1Database, usuarioA: string): Promise<DadosDeA> {
  const imovelId = await criarImovel(d1)
  const eu = doUsuario(d1, usuarioA)
  const perfilId = novoId('prf')
  const documentoId = novoId('doc')
  const analiseId = novoId('ana')
  await eu.inserir(perfilFinanceiro, {
    id: perfilId,
    nome: 'Perfil sintético',
    dadosCifrados: 'cifrado-sintetico',
    objetivo: 'revender',
    cidades: [{ uf: 'SP', cidade: 'São Paulo' }],
    tipos: ['apartamento'],
    margemAlvo: 0.2,
  })
  await eu.inserir(favorito, { imovelId })
  await eu.inserir(chatMensagem, {
    id: novoId('msg'),
    imovelId,
    papel: 'usuario',
    texto: 'pergunta',
  })
  await eu.inserir(preferenciaNotificacao, { descadastroToken: novoId('ntf') })
  await eu.inserir(documento, {
    id: documentoId,
    tipo: 'edital',
    origem: 'upload',
    sha256: documentoId,
    r2Key: `pdfs/${documentoId}.pdf`,
  })
  await eu.inserir(analise, { id: analiseId, versaoPrompt: 'v0', documentoIds: [documentoId] })
  await entreUsuarios(d1, 'teste: compatibilidade calculada').gravarCompatibilidades([
    {
      perfilId,
      imovelId,
      resultado: 'cabe',
      nota: 80,
      motivos: [],
      financeiro: {
        itens: [],
        custoAquisicaoCentavos: 0,
        custoTotalCentavos: 0,
        dinheiroNecessarioCentavos: 0,
        avisos: [],
      },
    },
  ])
  return { perfilId, imovelId, documentoId, analiseId }
}

testarIsolamento<DadosDeA>('camada de dados', {
  semear,
  tentativas: {
    'ler o perfil financeiro de A': (d1, b, a) =>
      doUsuario(d1, b).primeiro(perfilFinanceiro, eq(perfilFinanceiro.id, a.perfilId)),
    'listar os favoritos de A': (d1, b) => doUsuario(d1, b).selecionar(favorito),
    'ler o chat de A': (d1, b, a) =>
      doUsuario(d1, b).selecionar(chatMensagem, eq(chatMensagem.imovelId, a.imovelId)),
    'ler o upload de A': (d1, b, a) =>
      doUsuario(d1, b).primeiro(documento, eq(documento.id, a.documentoId)),
    'ler a análise do upload de A': (d1, b, a) =>
      doUsuario(d1, b).primeiro(analise, eq(analise.id, a.analiseId)),
    'ler as compatibilidades de A': (d1, b, a) =>
      doUsuario(d1, b).compatibilidades(eq(compatibilidade.perfilId, a.perfilId)),
    'alterar o perfil de A': (d1, b, a) =>
      doUsuario(d1, b).atualizar(
        perfilFinanceiro,
        { nome: 'invadido' },
        eq(perfilFinanceiro.id, a.perfilId),
      ),
    'apagar os favoritos de A': (d1, b, a) =>
      doUsuario(d1, b).apagar(favorito, eq(favorito.imovelId, a.imovelId)),
    'apagar a análise de A': (d1, b, a) =>
      doUsuario(d1, b).apagar(analise, eq(analise.id, a.analiseId)),
    'trocar o dono numa alteração': (d1, b, a) =>
      doUsuario(d1, b).atualizar(
        perfilFinanceiro,
        { usuarioId: b } as never,
        eq(perfilFinanceiro.id, a.perfilId),
      ),
    'sobrescrever o upload de A por upsert no mesmo sha256': (d1, b, a) =>
      doUsuario(d1, b)
        .inserir(documento, {
          id: novoId('doc'),
          tipo: 'outro',
          origem: 'upload',
          sha256: a.documentoId,
          r2Key: 'pdfs/invasor.pdf',
        })
        .onConflictDoUpdate({
          target: documento.sha256,
          set: { r2Key: 'pdfs/invasor.pdf', usuarioId: b } as never,
        })
        .returning(),
    'tomar o upload de A por upsert do catálogo': (d1, _b, a) =>
      global(d1)
        .inserir(documento, {
          id: novoId('doc'),
          tipo: 'edital',
          origem: 'coleta',
          sha256: a.documentoId,
          r2Key: 'pdfs/catalogo.pdf',
        })
        .onConflictDoUpdate({
          target: documento.sha256,
          set: { r2Key: 'pdfs/catalogo.pdf', usuarioId: null } as never,
        })
        .returning(),
    'ver o upload de A pelo catálogo': (d1, _b, a) =>
      global(d1).primeiro(documento, eq(documento.id, a.documentoId)),
    'ver a análise de A pelo catálogo': (d1, _b, a) =>
      global(d1).selecionar(analise, eq(analise.id, a.analiseId)),
  },
})

describe('portas da camada de dados', () => {
  it('doUsuario exige usuário e recusa tabela de catálogo', async () => {
    const d1 = bancoDeTeste()
    expect(() => doUsuario(d1, '')).toThrow()
    const b = await criarUsuarioDeTeste(d1, 'b')
    expect(() => doUsuario(d1, b).selecionar(fonte as never)).toThrow()
  })

  it('global recusa tabela por usuário e grava sem dono nas mistas', async () => {
    const d1 = bancoDeTeste()
    expect(() => global(d1).selecionar(favorito as never)).toThrow()
    const id = novoId('doc')
    await global(d1).inserir(documento, {
      id,
      usuarioId: 'usr_forcado',
      tipo: 'edital',
      origem: 'coleta',
      sha256: id,
      r2Key: `pdfs/${id}.pdf`,
    })
    const linha = await global(d1).primeiro(documento, eq(documento.id, id))
    expect(linha?.usuarioId).toBeNull()
  })

  it('entreUsuarios exige motivo', () => {
    expect(() => entreUsuarios(bancoDeTeste(), '  ')).toThrow()
  })

  it('o usuário enxerga os próprios dados', async () => {
    const d1 = bancoDeTeste()
    const a = await criarUsuarioDeTeste(d1, 'a')
    const dados = await semear(d1, a)
    const eu = doUsuario(d1, a)
    expect(await eu.contar(favorito)).toBe(1)
    expect(await eu.compatibilidades()).toHaveLength(1)
    expect((await eu.primeiro(perfilFinanceiro))?.id).toBe(dados.perfilId)
    expect((await eu.eu())?.id).toBe(a)
  })
})
