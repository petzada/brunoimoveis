// Rotas da fatia 5 do painel interno (frente I3, contratos.md §7) contra o D1 do Miniflare, com dados
// sintéticos (D38). A guarda de sessão, papel e origem dos `route.ts` está em
// src/app/api/interno/autorizacao.test.ts; aqui, o que cada tratador faz, o 403 do especialista nas
// ações só do fundador e o que fica gravado (quem e quando).
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Papel } from '@shared/contratos/conta'
import { novoId } from '@shared/contratos/ids'
import { registrarCustoIa } from '@shared/db/analises'
import { gravarDocumento, ligarDocumentoAoImovel } from '@shared/db/documentos'
import { doUsuario, global } from '@shared/db/dono'
import { convite, imovel, perfilFinanceiro, premissa } from '@shared/db/schema'
import { criarUsuarioDeTeste } from '@shared/db/testes/isolamento'
import { flagLigada } from '@shared/flags'
import { inscreverNaListaDeEspera } from '@shared/notificacoes/lista-espera'
import { hojeEmSaoPaulo } from './fila'
import { MENSAGEM_SO_FUNDADOR, soFundador, type SessaoDoPainel } from './http'
import {
  alterarFlagRota,
  alterarPremissaRota,
  alterarRegraRota,
  apagarTermoRota,
  convidarRota,
  custosRota,
  listaDeEsperaRota,
  listarConvitesRota,
  listarFlagsRota,
  listarGlossarioRota,
  listarPremissasRota,
  listarRegrasRota,
  metricasRota,
  periodoDosParametros,
  reprocessarRota,
  salvarTermoRota,
} from './rotas-painel'

const d1 = env.DB

async function corpo<T = Record<string, unknown>>(resposta: Response): Promise<T> {
  return (await resposta.json()) as T
}

function pedido(caminho: string, metodo = 'GET', dados?: unknown): Request {
  return new Request(`http://localhost:3000${caminho}`, {
    method: metodo,
    headers: dados === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: dados === undefined ? undefined : JSON.stringify(dados),
  })
}

const comParam = <K extends string>(nome: K, valor: string) =>
  ({ params: Promise.resolve({ [nome]: valor }) }) as { params: Promise<Record<K, string>> }

/** Fila falsa que guarda o que recebeu (ou falha, para testar o erro). */
function filaFalsa(falha = false) {
  const recebidas: unknown[] = []
  const fila = {
    send: vi.fn(async (mensagem: unknown) => {
      if (falha) throw new Error('fila fora do ar')
      recebidas.push(mensagem)
    }),
    sendBatch: vi.fn(async (mensagens: { body: unknown }[]) => {
      if (falha) throw new Error('fila fora do ar')
      recebidas.push(...mensagens.map((m) => m.body))
    }),
  }
  return { fila: fila as never, recebidas }
}

function sessaoDe(
  usuarioId: string,
  papel: Papel,
  falhas: { compatibilidade?: boolean; notificar?: boolean; analise?: boolean } = {},
) {
  const compatibilidade = filaFalsa(falhas.compatibilidade)
  const notificar = filaFalsa(falhas.notificar)
  const analise = filaFalsa(falhas.analise)
  const sessao: SessaoDoPainel = {
    usuarioId,
    usuario: { papel },
    ambiente: {
      DB: d1,
      FILA_COMPATIBILIDADE: compatibilidade.fila,
      FILA_NOTIFICAR: notificar.fila,
      FILA_ANALISE: analise.fila,
    },
  }
  return {
    sessao,
    compatibilidade: compatibilidade.recebidas,
    notificar: notificar.recebidas,
    analise: analise.recebidas,
  }
}

const especialista = async (falhas?: Parameters<typeof sessaoDe>[2]) =>
  sessaoDe(await criarUsuarioDeTeste(d1, 'esp', 'especialista'), 'especialista', falhas)
const fundador = async (falhas?: Parameters<typeof sessaoDe>[2]) =>
  sessaoDe(await criarUsuarioDeTeste(d1, 'fun', 'fundador'), 'fundador', falhas)

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => {})
})

describe('premissas', () => {
  it('lista as editáveis na ordem do contrato', async () => {
    const { sessao } = await especialista()
    const resposta = await listarPremissasRota(pedido('/api/interno/premissas'), sessao, {})
    expect(resposta.status).toBe(200)
    expect(resposta.headers.get('Cache-Control')).toBe('no-store')
    const lista = await corpo<{ chave: string }[]>(resposta)
    expect(lista.map((p) => p.chave)).toContain('itbi_aliquota_sp')
    expect(lista.map((p) => p.chave)).toContain('reforma_padrao')
  })

  it('grava valor e fonte com quem e quando, e enfileira o recálculo de todos os perfis', async () => {
    const perfis: string[] = []
    for (const apelido of ['pa', 'pb']) {
      const usuarioId = await criarUsuarioDeTeste(d1, apelido)
      const id = novoId('prf')
      await doUsuario(d1, usuarioId).inserir(perfilFinanceiro, {
        id,
        nome: 'Perfil sintético',
        dadosCifrados: 'x',
        objetivo: 'morar',
        cidades: [],
        tipos: [],
        margemAlvo: 0.2,
      })
      perfis.push(id)
    }
    const { sessao, compatibilidade } = await especialista()
    const resposta = await alterarPremissaRota(
      pedido('/api/interno/premissas/itbi_aliquota_sp', 'PUT', {
        valor: 0.031,
        fonte: 'Lei municipal sintética',
      }),
      sessao,
      comParam('chave', 'itbi_aliquota_sp'),
    )
    expect(resposta.status).toBe(200)
    expect(await corpo(resposta)).toMatchObject({
      chave: 'itbi_aliquota_sp',
      valor: '0.031',
      fonte: 'Lei municipal sintética',
      atualizadoPor: sessao.usuarioId,
      recalculoEnfileirado: true,
    })
    expect(compatibilidade).toEqual(
      expect.arrayContaining(perfis.map((perfilId) => ({ perfilId }))),
    )
    const linha = await global(d1).primeiro(premissa, eq(premissa.chave, 'itbi_aliquota_sp'))
    expect(linha).toMatchObject({ valor: '0.031', atualizadoPor: sessao.usuarioId })
  })

  it('reforma padrão aceita nível; recusa "nenhuma", texto em premissa numérica e campo a mais', async () => {
    const { sessao, compatibilidade } = await especialista()
    const url = (chave: string) => `/api/interno/premissas/${chave}`
    const ok = await alterarPremissaRota(
      pedido(url('reforma_padrao'), 'PUT', { valor: 'pesada' }),
      sessao,
      comParam('chave', 'reforma_padrao'),
    )
    expect(ok.status).toBe(200)
    expect((await corpo(ok)).valor).toBe('pesada')
    compatibilidade.length = 0
    for (const [chave, dados] of [
      ['reforma_padrao', { valor: 'nenhuma' }],
      ['itbi_aliquota_sp', { valor: 'muito' }],
      ['itbi_aliquota_sp', { valor: 1, quem: 'eu' }],
      ['itbi_aliquota_sp', {}],
    ] as const) {
      const resposta = await alterarPremissaRota(
        pedido(url(chave), 'PUT', dados),
        sessao,
        comParam('chave', chave),
      )
      expect(resposta.status).toBe(400)
    }
    expect(compatibilidade).toEqual([])
  })

  it('parâmetro técnico (limiar do Jev, pesos): especialista recebe 403, fundador grava', async () => {
    const esp = await especialista()
    const recusada = await alterarPremissaRota(
      pedido('/api/interno/premissas/limiar_jev', 'PUT', { valor: 0.9 }),
      esp.sessao,
      comParam('chave', 'limiar_jev'),
    )
    expect(recusada.status).toBe(403)
    expect(await corpo(recusada)).toMatchObject({ erro: MENSAGEM_SO_FUNDADOR })
    const linha = await global(d1).primeiro(premissa, eq(premissa.chave, 'limiar_jev'))
    expect(linha?.valor).toBe('0.85')

    const fun = await fundador()
    const aceita = await alterarPremissaRota(
      pedido('/api/interno/premissas/peso_risco', 'PUT', { valor: 22 }),
      fun.sessao,
      comParam('chave', 'peso_risco'),
    )
    expect(aceita.status).toBe(200)
    expect(await corpo(aceita)).toMatchObject({ valor: '22' })
  })

  it('404 para chave que não existe', async () => {
    const { sessao } = await especialista()
    const resposta = await alterarPremissaRota(
      pedido('/api/interno/premissas/inventada', 'PUT', { valor: 1 }),
      sessao,
      comParam('chave', 'inventada'),
    )
    expect(resposta.status).toBe(404)
  })

  it('a premissa vale mesmo se a fila de recálculo falhar (e avisa)', async () => {
    const usuarioId = await criarUsuarioDeTeste(d1, 'pf')
    await doUsuario(d1, usuarioId).inserir(perfilFinanceiro, {
      id: novoId('prf'),
      nome: 'P',
      dadosCifrados: 'x',
      objetivo: 'morar',
      cidades: [],
      tipos: [],
      margemAlvo: 0.2,
    })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { sessao } = await especialista({ compatibilidade: true })
    const resposta = await alterarPremissaRota(
      pedido('/api/interno/premissas/itbi_aliquota_sp', 'PUT', { valor: 0.032 }),
      sessao,
      comParam('chave', 'itbi_aliquota_sp'),
    )
    expect(resposta.status).toBe(200)
    expect(await corpo(resposta)).toMatchObject({ valor: '0.032', recalculoEnfileirado: false })
  })

  it('mesmo valor (só a fonte muda): grava sem recalcular os perfis (pedido #89 d)', async () => {
    const { sessao, compatibilidade } = await especialista()
    const url = '/api/interno/premissas/meses_reforma'
    const primeira = await alterarPremissaRota(
      pedido(url, 'PUT', { valor: 3 }),
      sessao,
      comParam('chave', 'meses_reforma'),
    )
    expect(await corpo(primeira)).toMatchObject({ valor: '3' })
    compatibilidade.length = 0
    const resposta = await alterarPremissaRota(
      pedido(url, 'PUT', { valor: 3, fonte: 'Fonte revisada (sintética)' }),
      sessao,
      comParam('chave', 'meses_reforma'),
    )
    expect(resposta.status).toBe(200)
    expect(await corpo(resposta)).toMatchObject({
      valor: '3',
      fonte: 'Fonte revisada (sintética)',
      perfisEnfileirados: 0,
      recalculoEnfileirado: true,
    })
    expect(compatibilidade).toEqual([])
  })
})

describe('regras de modalidade', () => {
  it('grava o texto com o revisor da sessão e lista', async () => {
    const { sessao } = await especialista()
    const resposta = await alterarRegraRota(
      pedido('/api/interno/regras-modalidade/licitacao_aberta', 'PUT', {
        textoMd: 'Regras **sintéticas**.',
        citacaoFonte: 'https://exemplo.invalid/regras (consulta sintética)',
      }),
      sessao,
      comParam('modalidade', 'licitacao_aberta'),
    )
    expect(resposta.status).toBe(200)
    const regra = await corpo(resposta)
    expect(regra).toMatchObject({
      modalidade: 'licitacao_aberta',
      textoMd: 'Regras **sintéticas**.',
      revisadoPor: sessao.usuarioId,
    })
    expect(regra.revisadoEm).toEqual(expect.any(String))
    const lista = await corpo<{ modalidade: string }[]>(
      await listarRegrasRota(pedido('/api/interno/regras-modalidade'), sessao, {}),
    )
    expect(lista.map((r) => r.modalidade)).toContain('licitacao_aberta')
  })

  it('404 para modalidade fora do contrato; 400 sem fonte ou com revisor no corpo', async () => {
    const { sessao } = await especialista()
    const inexistente = await alterarRegraRota(
      pedido('/api/interno/regras-modalidade/rifa', 'PUT', { textoMd: 'x', citacaoFonte: 'y' }),
      sessao,
      comParam('modalidade', 'rifa'),
    )
    expect(inexistente.status).toBe(404)
    for (const dados of [
      { textoMd: 'x' },
      { textoMd: 'x', citacaoFonte: 'y', revisadoPor: 'outra_pessoa' },
    ]) {
      const resposta = await alterarRegraRota(
        pedido('/api/interno/regras-modalidade/outra', 'PUT', dados),
        sessao,
        comParam('modalidade', 'outra'),
      )
      expect(resposta.status).toBe(400)
    }
  })
})

describe('glossário', () => {
  const termo = {
    chave: 'termo_sintetico',
    termo: 'Termo sintético',
    curto: 'Uma frase curta.',
    longoMd: 'Explicação **longa**.',
    publicado: false,
  }

  it('cria rascunho, lista com rascunhos, troca e apaga (idempotente)', async () => {
    const { sessao } = await especialista()
    const criado = await salvarTermoRota(
      pedido('/api/interno/glossario', 'POST', termo),
      sessao,
      {},
    )
    expect(criado.status).toBe(200)
    expect(await corpo(criado)).toEqual(termo)

    const lista = await corpo<{ chave: string; publicado: boolean }[]>(
      await listarGlossarioRota(pedido('/api/interno/glossario'), sessao, {}),
    )
    expect(lista).toContainEqual(expect.objectContaining({ chave: termo.chave, publicado: false }))

    const trocado = await salvarTermoRota(
      pedido('/api/interno/glossario', 'POST', { ...termo, publicado: true }),
      sessao,
      {},
    )
    expect((await corpo(trocado)).publicado).toBe(true)

    const url = `/api/interno/glossario/${termo.chave}`
    const apagado = await apagarTermoRota(
      pedido(url, 'DELETE'),
      sessao,
      comParam('chave', termo.chave),
    )
    expect(await corpo(apagado)).toEqual({ apagado: true })
    const outraVez = await apagarTermoRota(
      pedido(url, 'DELETE'),
      sessao,
      comParam('chave', termo.chave),
    )
    expect(outraVez.status).toBe(200)
    expect(await corpo(outraVez)).toEqual({ apagado: false })
  })

  it('400 para termo inválido; 404 para chave fora do formato', async () => {
    const { sessao } = await especialista()
    for (const dados of [
      { ...termo, chave: 'Com Espaço' },
      { ...termo, curto: '' },
      { ...termo, extra: true },
    ]) {
      expect((await salvarTermoRota(pedido('/x', 'POST', dados), sessao, {})).status).toBe(400)
    }
    const resposta = await apagarTermoRota(pedido('/x', 'DELETE'), sessao, comParam('chave', 'A B'))
    expect(resposta.status).toBe(404)
  })

  it('413 para corpo acima de 64 KiB, sem gravar nada (pedido #91, P5)', async () => {
    const { sessao } = await especialista()
    const grande = { ...termo, chave: 'termo_grande', longoMd: 'a'.repeat(70 * 1024) }
    const resposta = await salvarTermoRota(pedido('/x', 'POST', grande), sessao, {})
    expect(resposta.status).toBe(413)
    const lista = await corpo<{ chave: string }[]>(
      await listarGlossarioRota(pedido('/api/interno/glossario'), sessao, {}),
    )
    expect(lista.map((t) => t.chave)).not.toContain('termo_grande')
  })
})

describe('convites e lista de espera', () => {
  it('o especialista convida um e-mail (minúsculo); de novo não reenvia', async () => {
    const { sessao, notificar } = await especialista()
    const email = `Convite-${crypto.randomUUID().slice(0, 8)}@Teste.invalid`
    const primeira = await convidarRota(
      pedido('/api/interno/convites', 'POST', { emails: [email] }),
      sessao,
      {},
    )
    expect(primeira.status).toBe(200)
    const { resultados } = await corpo<{ resultados: Record<string, unknown>[] }>(primeira)
    expect(resultados).toEqual([
      { email: email.toLowerCase(), conviteId: expect.any(String), jaConvidado: false },
    ])
    expect(notificar).toHaveLength(1)
    const linha = await global(d1).primeiro(convite, eq(convite.email, email.toLowerCase()))
    expect(linha?.criadoPor).toBe(sessao.usuarioId)

    const segunda = await corpo<{ resultados: { jaConvidado: boolean }[] }>(
      await convidarRota(pedido('/x', 'POST', { emails: [email] }), sessao, {}),
    )
    expect(segunda.resultados[0].jaConvidado).toBe(true)
    expect(notificar).toHaveLength(1)
  })

  it('convite em massa: especialista → 403 sem enviar nada; fundador passa (sem repetir)', async () => {
    const a = `massa-a-${crypto.randomUUID().slice(0, 8)}@teste.invalid`
    const b = `massa-b-${crypto.randomUUID().slice(0, 8)}@teste.invalid`
    const esp = await especialista()
    const recusa = await convidarRota(pedido('/x', 'POST', { emails: [a, b] }), esp.sessao, {})
    expect(recusa.status).toBe(403)
    expect((await corpo(recusa)).erro).toBe(MENSAGEM_SO_FUNDADOR)
    expect(esp.notificar).toEqual([])
    expect(await global(d1).primeiro(convite, eq(convite.email, a))).toBeNull()

    // O mesmo e-mail duas vezes (com maiúscula) conta como um: o especialista pode.
    const repetido = await convidarRota(
      pedido('/x', 'POST', { emails: [a, a.toUpperCase()] }),
      esp.sessao,
      {},
    )
    expect(repetido.status).toBe(200)

    const fun = await fundador()
    const resposta = await convidarRota(pedido('/x', 'POST', { emails: [a, b] }), fun.sessao, {})
    expect(resposta.status).toBe(200)
    const { resultados } = await corpo<{ resultados: { email: string; jaConvidado: boolean }[] }>(
      resposta,
    )
    expect(resultados).toEqual([
      expect.objectContaining({ email: a, jaConvidado: true }),
      expect.objectContaining({ email: b, jaConvidado: false }),
    ])
    expect(fun.notificar).toHaveLength(1)
  })

  it('400 para e-mail inválido ou lista vazia; 503 se a fila de e-mail falhar', async () => {
    const { sessao } = await fundador()
    for (const dados of [{ emails: ['não é e-mail'] }, { emails: [] }, {}]) {
      expect((await convidarRota(pedido('/x', 'POST', dados), sessao, {})).status).toBe(400)
    }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const semFila = await fundador({ notificar: true })
    const email = `falha-${crypto.randomUUID().slice(0, 8)}@teste.invalid`
    const resposta = await convidarRota(
      pedido('/x', 'POST', { emails: [email] }),
      semFila.sessao,
      {},
    )
    expect(resposta.status).toBe(503)
    // O convite volta atrás (convidar() da H), para poder ser feito de novo.
    expect(await global(d1).primeiro(convite, eq(convite.email, email))).toBeNull()
  })

  it('lista convites com o resumo e a lista de espera por situação', async () => {
    const { sessao } = await fundador()
    const sufixo = crypto.randomUUID().slice(0, 8)
    const aguarda = `aguarda-${sufixo}@teste.invalid`
    const convidada = `convidada-${sufixo}@teste.invalid`
    const ambiente = { DB: d1, FILA_NOTIFICAR: filaFalsa().fila }
    await inscreverNaListaDeEspera(ambiente, { email: aguarda, aceiteVersao: '2026-12-12' })
    await inscreverNaListaDeEspera(ambiente, { email: convidada, aceiteVersao: '2026-12-12' })
    await convidarRota(pedido('/x', 'POST', { emails: [convidada] }), sessao, {})

    const convites = await corpo<{
      convites: { email: string | null; criadoPor: string | null }[]
      resumo: Record<string, number>
      proximo: string | null
    }>(await listarConvitesRota(pedido('/api/interno/convites?limite=200'), sessao, {}))
    expect(convites.convites).toContainEqual(
      expect.objectContaining({ email: convidada, criadoPor: sessao.usuarioId }),
    )
    expect(convites.resumo.inscritos).toBeGreaterThanOrEqual(2)
    expect(convites.resumo.aguardando).toBeGreaterThanOrEqual(1)

    const pagina1 = await corpo<{ convites: { id: string }[]; proximo: string | null }>(
      await listarConvitesRota(pedido('/api/interno/convites?limite=1'), sessao, {}),
    )
    expect(pagina1.convites).toHaveLength(1)
    expect(pagina1.proximo).toBe(pagina1.convites[0].id)

    const convidados = await corpo<{ email: string; situacao: string }[]>(
      await listaDeEsperaRota(
        pedido('/api/interno/lista-espera?situacao=convidado&limite=200'),
        sessao,
        {},
      ),
    )
    expect(convidados).toContainEqual(
      expect.objectContaining({ email: convidada, situacao: 'convidado' }),
    )
    expect(convidados.map((i) => i.email)).not.toContain(aguarda)

    for (const busca of ['situacao=sumido', 'limite=0', 'limite=201']) {
      const resposta = await listaDeEsperaRota(
        pedido(`/api/interno/lista-espera?${busca}`),
        sessao,
        {},
      )
      expect(resposta.status).toBe(400)
    }
  })
})

describe('flags (só fundador)', () => {
  it('lista todas e liga uma com escopo, gravando quem mudou', async () => {
    const { sessao } = await fundador()
    const lista = await corpo<{ chave: string }[]>(
      await listarFlagsRota(pedido('/api/interno/flags'), sessao, {}),
    )
    expect(lista.map((f) => f.chave)).toContain('whatsapp_alertas')

    const resposta = await alterarFlagRota(
      pedido('/api/interno/flags/whatsapp_alertas', 'PUT', {
        ligada: true,
        escopo: { usuarioIds: ['usr_alvo'] },
      }),
      sessao,
      comParam('chave', 'whatsapp_alertas'),
    )
    expect(resposta.status).toBe(200)
    expect(await corpo(resposta)).toMatchObject({
      chave: 'whatsapp_alertas',
      ligada: true,
      escopo: { usuarioIds: ['usr_alvo'] },
      atualizadoPor: sessao.usuarioId,
    })
    expect(await flagLigada(d1, 'whatsapp_alertas', 'usr_alvo')).toBe(true)
    expect(await flagLigada(d1, 'whatsapp_alertas', 'usr_outro')).toBe(false)
  })

  it('404 para flag fora do contrato; 400 para corpo inválido', async () => {
    const { sessao } = await fundador()
    const inexistente = await alterarFlagRota(
      pedido('/x', 'PUT', { ligada: true }),
      sessao,
      comParam('chave', 'inventada'),
    )
    expect(inexistente.status).toBe(404)
    for (const dados of [{}, { ligada: 'sim' }, { ligada: true, outro: 1 }]) {
      const resposta = await alterarFlagRota(
        pedido('/x', 'PUT', dados),
        sessao,
        comParam('chave', 'jev_verificador'),
      )
      expect(resposta.status).toBe(400)
    }
  })

  it('especialista → 403 e nada muda (na guarda e no tratador)', async () => {
    const { sessao } = await especialista()
    const antes = await flagLigada(d1, 'jev_verificador')
    const guarda = await soFundador(alterarFlagRota)(
      pedido('/x', 'PUT', { ligada: !antes }),
      sessao,
      comParam('chave', 'jev_verificador'),
    )
    expect(guarda.status).toBe(403)
    const direto = await alterarFlagRota(
      pedido('/x', 'PUT', { ligada: !antes }),
      sessao,
      comParam('chave', 'jev_verificador'),
    )
    expect(direto.status).toBe(403)
    expect(await flagLigada(d1, 'jev_verificador')).toBe(antes)
    expect((await soFundador(listarFlagsRota)(pedido('/x'), sessao, {})).status).toBe(403)
  })
})

describe('custos e métricas', () => {
  it('custos do período e padrão dos últimos 30 dias', async () => {
    await registrarCustoIa(d1, [
      { provedor: 'anthropic', modelo: 'claude-haiku-5-5', operacao: 'extracao', custoUsd: 2 },
      {
        provedor: 'anthropic',
        modelo: 'claude-haiku-5-5',
        operacao: 'extracao',
        custoUsd: 1,
        lote: true,
      },
    ])
    const { sessao } = await especialista()
    const hoje = hojeEmSaoPaulo()
    const resposta = await custosRota(
      pedido(`/api/interno/custos?de=${hoje}&ate=${hoje}`),
      sessao,
      {},
    )
    expect(resposta.status).toBe(200)
    const custos = await corpo<{
      periodo: { de: string; ate: string }
      totalUsd: number
      emLoteUsd: number
      porDia: { dia: string }[]
    }>(resposta)
    expect(custos.periodo).toEqual({ de: hoje, ate: hoje })
    expect(custos.totalUsd).toBeGreaterThanOrEqual(3)
    expect(custos.emLoteUsd).toBeGreaterThanOrEqual(1)
    expect(custos.porDia.map((d) => d.dia)).toEqual([hoje])

    const padrao = await corpo<{ periodo: { de: string; ate: string } }>(
      await custosRota(pedido('/api/interno/custos'), sessao, {}),
    )
    expect(padrao.periodo.ate).toBe(hoje)
  })

  it('400 para período inválido, invertido, incompleto ou longo demais', async () => {
    const { sessao } = await especialista()
    for (const busca of [
      'de=ontem&ate=2026-12-01',
      'de=2026-12-10&ate=2026-12-01',
      'de=2026-12-01',
      'de=2024-01-01&ate=2026-12-01',
    ]) {
      expect((await custosRota(pedido(`/api/interno/custos?${busca}`), sessao, {})).status).toBe(
        400,
      )
      expect(
        (await metricasRota(pedido(`/api/interno/metricas?${busca}`), sessao, {})).status,
      ).toBe(400)
    }
  })

  it('métricas: só agregados, com meta e sentido', async () => {
    const { sessao } = await especialista()
    const resposta = await metricasRota(
      pedido('/api/interno/metricas?de=2026-12-01&ate=2026-12-12'),
      sessao,
      {},
    )
    expect(resposta.status).toBe(200)
    const metricas = await corpo<Record<string, unknown>>(resposta)
    expect(metricas.periodo).toEqual({ de: '2026-12-01', ate: '2026-12-12' })
    expect(metricas.ativacao).toMatchObject({ meta: 0.5, sentido: 'minimo' })
    expect(metricas.conversaoPago).toMatchObject({ valor: null })
    expect(JSON.stringify(metricas)).not.toContain('@')
  })

  it('período padrão: 30 dias até hoje em São Paulo', () => {
    expect(periodoDosParametros({}, new Date('2026-12-13T02:00:00.000Z'))).toEqual({
      de: '2026-11-13',
      ate: '2026-12-12',
    })
  })
})

describe('reprocessar (só fundador)', () => {
  async function imovelComMatricula() {
    const id = novoId('imv')
    await global(d1).inserir(imovel, {
      id,
      fonteId: 'caixa',
      chaveFonte: `rep-${id}`,
      modalidade: 'leilao_sfi',
      uf: 'SP',
      cidade: 'São Paulo',
      endereco: 'Rua Sintética, 1',
      tipo: 'apartamento',
      linkOficial: 'https://exemplo.invalid/imovel',
    })
    const { documento } = await gravarDocumento(d1, null, {
      tipo: 'matricula',
      origem: 'coleta',
      sha256: (crypto.randomUUID() + crypto.randomUUID()).replaceAll('-', '').slice(0, 64),
    })
    await ligarDocumentoAoImovel(d1, {
      imovelId: id,
      documentoId: documento.id,
      papel: 'matricula',
    })
    return { imovelId: id, documentoId: documento.id }
  }

  it('enfileira a análise em lote dos imóveis escolhidos', async () => {
    const a = await imovelComMatricula()
    const b = await imovelComMatricula()
    const { sessao, analise } = await fundador()
    const resposta = await reprocessarRota(
      pedido('/api/interno/reprocessar', 'POST', {
        alvo: 'imoveis',
        imovelIds: [a.imovelId, b.imovelId, a.imovelId],
      }),
      sessao,
      {},
    )
    expect(resposta.status).toBe(200)
    expect(await corpo(resposta)).toEqual({ enfileirados: 2, proximo: null })
    expect(analise).toEqual(
      expect.arrayContaining([
        { imovelId: a.imovelId, documentoIds: [a.documentoId], modo: 'lote' },
        { imovelId: b.imovelId, documentoIds: [b.documentoId], modo: 'lote' },
      ]),
    )
    expect(analise).toHaveLength(2)
  })

  it('especialista → 403 sem enfileirar; corpo inválido → 400; fila fora → 503', async () => {
    const { imovelId } = await imovelComMatricula()
    const esp = await especialista()
    const recusa = await reprocessarRota(
      pedido('/x', 'POST', { alvo: 'imoveis', imovelIds: [imovelId] }),
      esp.sessao,
      {},
    )
    expect(recusa.status).toBe(403)
    expect(esp.analise).toEqual([])

    const fun = await fundador()
    for (const dados of [
      { alvo: 'tudo' },
      { alvo: 'imoveis', imovelIds: [] },
      { alvo: 'falhas', dias: 365 },
      { alvo: 'versao_antiga', extra: 1 },
    ]) {
      expect((await reprocessarRota(pedido('/x', 'POST', dados), fun.sessao, {})).status).toBe(400)
    }
    expect(fun.analise).toEqual([])

    vi.spyOn(console, 'error').mockImplementation(() => {})
    const semFila = await fundador({ analise: true })
    const resposta = await reprocessarRota(
      pedido('/x', 'POST', { alvo: 'imoveis', imovelIds: [imovelId] }),
      semFila.sessao,
      {},
    )
    expect(resposta.status).toBe(503)
  })

  it('versão antiga sem nada a fazer devolve zero', async () => {
    const { sessao, analise } = await fundador()
    const resposta = await reprocessarRota(
      pedido('/api/interno/reprocessar?depoisDe=imv_zzzzzzzz', 'POST', { alvo: 'versao_antiga' }),
      sessao,
      {},
    )
    expect(resposta.status).toBe(200)
    expect(await corpo(resposta)).toEqual({ enfileirados: 0, proximo: null })
    expect(analise).toEqual([])
  })
})
