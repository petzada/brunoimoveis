// Rotas da conta (/api/conta) e do glossário público (/api/glossario) contra o D1 do Miniflare, com
// dados sintéticos (D38). A conta não recebe id na URL: o isolamento é provar que cada pedido só
// lê e muda a conta da sessão (AGENTS.md regra 8).
import { env } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import { INTERVALO_DA_EXCLUSAO_MS, PRAZO_EXCLUSAO_MS } from '@shared/contratos/conta'
import type { TermoGlossario } from '@shared/contratos/conteudo'
import { novoId } from '@shared/contratos/ids'
import type { DadosDaConta } from '@shared/contratos/notificacoes'
import type { ErroDaApi } from '@shared/contratos/respostas'
import { doUsuario } from '@shared/db/dono'
import { adicionarFavorito } from '@shared/db/favoritos'
import { gravarPreferencias, preferenciasDoUsuario } from '@shared/db/notificacoes'
import { apagarTermo, gravarTermo } from '@shared/db/painel'
import { sessao as tabelaSessao } from '@shared/db/schema'
import { criarUsuarioDeTeste, retratoDoUsuario } from '@shared/db/testes/isolamento'
import { gravarFlag } from '@shared/flags'
import { apagarContaRota, atualizarContaRota, cookiesVencidos, obterContaRota } from './conta'
import { CACHE_DO_GLOSSARIO, glossarioRota } from './glossario'
import { criarImovel, pedido, sessaoDe } from './testes/semear'

const d1 = env.DB

async function corpo<T = Record<string, unknown>>(resposta: Response): Promise<T> {
  return (await resposta.json()) as T
}

async function abrirSessao(usuarioId: string): Promise<void> {
  const agora = new Date().toISOString()
  await doUsuario(d1, usuarioId).inserir(tabelaSessao, {
    id: novoId('ses'),
    token: novoId('ses'),
    expiraEm: '2099-01-01T00:00:00.000Z',
    criadoEm: agora,
    atualizadoEm: agora,
  })
}

const obter = (usuarioId: string) =>
  obterContaRota(pedido('/api/conta'), sessaoDe(usuarioId).sessao, {})
const alterar = (usuarioId: string, corpoDoPedido: unknown) =>
  atualizarContaRota(pedido('/api/conta', 'PUT', corpoDoPedido), sessaoDe(usuarioId).sessao, {})
const apagar = (usuarioId: string, corpoDoPedido?: unknown) =>
  apagarContaRota(pedido('/api/conta', 'DELETE', corpoDoPedido), sessaoDe(usuarioId).sessao, {})

/** Roda com a flag do WhatsApp (M1) ligada e devolve como estava (desligada). */
async function comWhatsapp(acao: () => Promise<void>): Promise<void> {
  await gravarFlag(d1, 'whatsapp_alertas', { ligada: true }, 'usr_teste')
  try {
    await acao()
  } finally {
    await gravarFlag(d1, 'whatsapp_alertas', { ligada: false }, 'usr_teste')
  }
}

describe('GET /api/conta', () => {
  it('devolve os dados e as preferências padrão, sem o token de descadastro', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'conta')
    const resposta = await obter(usuario)
    expect(resposta.status).toBe(200)
    expect(resposta.headers.get('Cache-Control')).toBe('no-store')
    const dados = await corpo<DadosDaConta>(resposta)
    expect(dados).toMatchObject({
      id: usuario,
      nome: 'Pessoa conta',
      papel: 'usuario',
      apagarEm: null,
      preferencias: {
        emailLigado: true,
        whatsappLigado: false,
        frequencia: 'diario',
        whatsappE164: null,
        optinWhatsappEm: null,
      },
    })
    expect(dados.email).toMatch(/@teste\.invalid$/)
    expect(JSON.stringify(dados)).not.toMatch(/descadastro|token/i)
  })

  it('conta que sumiu → 404', async () => {
    const resposta = await obter('usr_inexistente')
    expect(resposta.status).toBe(404)
  })
})

describe('PUT /api/conta', () => {
  it('muda o nome e as preferências e devolve como ficou', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'muda')
    const resposta = await alterar(usuario, {
      nome: '  Nome Novo  ',
      preferencias: { frequencia: 'semanal', emailLigado: false },
    })
    expect(resposta.status).toBe(200)
    const dados = await corpo<DadosDaConta>(resposta)
    expect(dados.nome).toBe('Nome Novo')
    expect(dados.preferencias).toMatchObject({ frequencia: 'semanal', emailLigado: false })
    expect(await preferenciasDoUsuario(d1, usuario)).toMatchObject({
      frequencia: 'semanal',
      emailLigado: false,
    })

    // Pedido vazio não muda nada.
    const vazio = await corpo<DadosDaConta>(await alterar(usuario, {}))
    expect(vazio.preferencias.frequencia).toBe('semanal')
  })

  it.each([
    ['campo desconhecido', { apelido: 'x' }],
    ['frequência fora da lista', { preferencias: { frequencia: 'mensal' } }],
    ['número fora do E.164', { preferencias: { whatsappE164: '11 99999-0000' } }],
    ['nome vazio', { nome: '   ' }],
    ['tentar trocar o e-mail', { email: 'outro@teste.invalid' }],
  ])('%s → 400 pedido_invalido', async (_caso, corpoDoPedido) => {
    const usuario = await criarUsuarioDeTeste(d1, 'invalido')
    const resposta = await alterar(usuario, corpoDoPedido)
    expect(resposta.status).toBe(400)
    expect((await corpo<ErroDaApi>(resposta)).codigo).toBe('pedido_invalido')
  })

  it('corpo que não é JSON → 400', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'json')
    const requisicao = new Request('http://localhost:3000/api/conta', {
      method: 'PUT',
      body: 'nome=x',
    })
    const resposta = await atualizarContaRota(requisicao, sessaoDe(usuario).sessao, {})
    expect(resposta.status).toBe(400)
  })

  it('WhatsApp é M1: com a flag desligada, ligar → 400 e nada muda', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'zap-m1')
    const resposta = await alterar(usuario, {
      preferencias: { whatsappLigado: true, whatsappE164: '+5511999990000' },
    })
    expect(resposta.status).toBe(400)
    const erro = await corpo<ErroDaApi>(resposta)
    expect(erro.codigo).toBe('pedido_invalido')
    expect(erro.erro).toMatch(/em breve/)
    expect((await preferenciasDoUsuario(d1, usuario)).whatsappLigado).toBe(false)
  })

  it('com a flag ligada: sem número → 400; com número liga e marca o opt-in; tirar o número exige desligar', async () => {
    await comWhatsapp(async () => {
      const usuario = await criarUsuarioDeTeste(d1, 'zap')

      const semNumero = await alterar(usuario, { preferencias: { whatsappLigado: true } })
      expect(semNumero.status).toBe(400)
      expect((await corpo<ErroDaApi>(semNumero)).detalhes).toHaveProperty(
        'preferencias.whatsappE164',
      )

      const ligou = await corpo<DadosDaConta>(
        await alterar(usuario, {
          preferencias: { whatsappLigado: true, whatsappE164: '+5511999990000' },
        }),
      )
      expect(ligou.preferencias.whatsappLigado).toBe(true)
      expect(ligou.preferencias.optinWhatsappEm).toMatch(/^\d{4}-\d{2}-\d{2}T/)

      const tirarNumero = await alterar(usuario, { preferencias: { whatsappE164: null } })
      expect(tirarNumero.status).toBe(400)
      expect((await preferenciasDoUsuario(d1, usuario)).whatsappE164).toBe('+5511999990000')

      const desligou = await corpo<DadosDaConta>(
        await alterar(usuario, { preferencias: { whatsappLigado: false, whatsappE164: null } }),
      )
      expect(desligou.preferencias).toMatchObject({
        whatsappLigado: false,
        whatsappE164: null,
        optinWhatsappEm: null,
      })
    })
  })

  it('com o WhatsApp já ligado, mudar só a frequência não pede a flag de novo', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'zap-ja')
    await comWhatsapp(async () => {
      await gravarPreferencias(d1, usuario, {
        whatsappLigado: true,
        whatsappE164: '+5511988880000',
      })
    })
    const resposta = await alterar(usuario, {
      preferencias: { whatsappLigado: true, frequencia: 'imediato' },
    })
    expect(resposta.status).toBe(200)
    expect((await corpo<DadosDaConta>(resposta)).preferencias.frequencia).toBe('imediato')
  })
})

describe('DELETE /api/conta', () => {
  it('sem a confirmação digitada → 400 e a conta continua intacta', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'sem-confirmar')
    await abrirSessao(usuario)
    for (const corpoDoPedido of [undefined, {}, { confirmacao: 'APAGA' }, { confirmacao: 'sim' }]) {
      const resposta = await apagar(usuario, corpoDoPedido)
      expect(resposta.status).toBe(400)
      expect((await corpo<ErroDaApi>(resposta)).codigo).toBe('pedido_invalido')
    }
    expect((await doUsuario(d1, usuario).eu())?.apagarEm).toBeNull()
    expect(await doUsuario(d1, usuario).contar(tabelaSessao)).toBe(1)
  })

  it('marca para o prazo (exclusão em até 24 h), derruba as sessões, vence os cookies e não adia em pedido repetido', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'apagar')
    await abrirSessao(usuario)
    await abrirSessao(usuario)
    const antes = Date.now()

    const resposta = await apagar(usuario, { confirmacao: ' apagar ' })
    expect(resposta.status).toBe(200)
    const { apagarEm } = await corpo<{ apagarEm: string }>(resposta)
    const prazo = new Date(apagarEm).getTime() - antes
    expect(prazo).toBeGreaterThanOrEqual(PRAZO_EXCLUSAO_MS - 1000)
    expect(prazo).toBeLessThanOrEqual(PRAZO_EXCLUSAO_MS + 60_000)
    // A manutenção apaga as vencidas a cada 15 min: some em até 24 h do pedido.
    expect(PRAZO_EXCLUSAO_MS + INTERVALO_DA_EXCLUSAO_MS).toBeLessThanOrEqual(24 * 3600_000)

    const cookies = resposta.headers.getSetCookie()
    expect(cookies).toEqual(cookiesVencidos())
    expect(cookies.some((c) => c.startsWith('better-auth.session_token=;'))).toBe(true)
    expect(cookies.every((c) => c.includes('Max-Age=0'))).toBe(true)

    expect(await doUsuario(d1, usuario).contar(tabelaSessao)).toBe(0)
    expect((await doUsuario(d1, usuario).eu())?.apagarEm).toBe(apagarEm)
    // O GET mostra o pedido pendente (a tela "conta marcada").
    expect((await corpo<DadosDaConta>(await obter(usuario))).apagarEm).toBe(apagarEm)

    const de_novo = await corpo<{ apagarEm: string }>(
      await apagar(usuario, { confirmacao: 'APAGAR' }),
    )
    expect(de_novo.apagarEm).toBe(apagarEm)
  })

  it('põe na fila o e-mail "recebemos o pedido", um por pedido; fila fora não muda a resposta', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'aviso')
    const email = (await doUsuario(d1, usuario).eu())!.email
    const { sessao, notificacoes } = sessaoDe(usuario)
    const pedir = () =>
      apagarContaRota(pedido('/api/conta', 'DELETE', { confirmacao: 'APAGAR' }), sessao, {})
    const { apagarEm } = await corpo<{ apagarEm: string }>(await pedir())
    expect(notificacoes).toEqual([
      {
        destino: email,
        modelo: 'conta_exclusao_pedida',
        dados: { destinoTipo: 'usuario', destinoId: usuario, apagarEm },
        chaveIdempotencia: `conta_exclusao_pedida:${usuario}:${apagarEm}`,
      },
    ])
    // Repetir o pedido repete a mensagem com a mesma chave (a tabela `notificacao` não reenvia).
    await pedir()
    expect(
      new Set(notificacoes.map((n) => (n as { chaveIdempotencia: string }).chaveIdempotencia)).size,
    ).toBe(1)

    const outra = await criarUsuarioDeTeste(d1, 'fila-fora')
    const semFila = sessaoDe(outra).sessao
    semFila.ambiente.FILA_NOTIFICAR.send = (async () => {
      throw new Error('fila fora do ar')
    }) as never
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const resposta = await apagarContaRota(
      pedido('/api/conta', 'DELETE', { confirmacao: 'APAGAR' }),
      semFila,
      {},
    )
    expect(resposta.status).toBe(200)
    expect((await doUsuario(d1, outra).eu())?.apagarEm).not.toBeNull()
  })

  it('conta que sumiu → 404', async () => {
    const resposta = await apagar('usr_inexistente', { confirmacao: 'APAGAR' })
    expect(resposta.status).toBe(404)
  })
})

describe('isolamento entre usuários: /api/conta', () => {
  it('B lê só a própria conta, e o PUT e o DELETE de B não tocam em A', async () => {
    const a = await criarUsuarioDeTeste(d1, 'a')
    const b = await criarUsuarioDeTeste(d1, 'b')
    await gravarPreferencias(d1, a, { frequencia: 'imediato' })
    await abrirSessao(a)
    await adicionarFavorito(d1, a, await criarImovel(d1), { limite: null })
    const retratoDeA = await retratoDoUsuario(d1, a)
    const contaDeA = await corpo<DadosDaConta>(await obter(a))

    const lidaPorB = await corpo<DadosDaConta>(await obter(b))
    expect(lidaPorB.id).toBe(b)
    expect(JSON.stringify(lidaPorB)).not.toContain(a)
    expect(lidaPorB.email).not.toBe(contaDeA.email)

    // Tentar mirar em A pelo corpo não passa do schema estrito.
    expect((await alterar(b, { id: a, nome: 'Invasor' })).status).toBe(400)
    expect((await alterar(b, { nome: 'Só B', preferencias: { emailLigado: false } })).status).toBe(
      200,
    )
    expect((await apagar(b, { confirmacao: 'APAGAR', usuarioId: a })).status).toBe(400)
    expect((await apagar(b, { confirmacao: 'APAGAR' })).status).toBe(200)

    expect(await retratoDoUsuario(d1, a)).toEqual(retratoDeA)
    expect(await corpo<DadosDaConta>(await obter(a))).toEqual(contaDeA)
    expect((await doUsuario(d1, b).eu())?.apagarEm).not.toBeNull()
  })
})

describe('GET /api/glossario (público)', () => {
  it('lista só os publicados, em ordem alfabética, com cache curto', async () => {
    const sufixo = crypto.randomUUID().slice(0, 8)
    const termos: TermoGlossario[] = [
      {
        chave: `zz_teste_b_${sufixo}`,
        termo: 'Zz teste bê',
        curto: 'B.',
        longoMd: 'B',
        publicado: true,
      },
      {
        chave: `zz_teste_a_${sufixo}`,
        termo: 'zz teste a',
        curto: 'A.',
        longoMd: 'A',
        publicado: true,
      },
      {
        chave: `zz_teste_rascunho_${sufixo}`,
        termo: 'Zz teste rascunho',
        curto: 'R.',
        longoMd: 'R',
        publicado: false,
      },
    ]
    for (const termo of termos) await gravarTermo(d1, termo)
    try {
      const resposta = await glossarioRota(d1)
      expect(resposta.status).toBe(200)
      expect(resposta.headers.get('Cache-Control')).toBe(CACHE_DO_GLOSSARIO)
      const lista = await corpo<TermoGlossario[]>(resposta)
      const chaves = lista.map((t) => t.chave)
      expect(chaves).not.toContain(`zz_teste_rascunho_${sufixo}`)
      expect(lista.every((t) => t.publicado)).toBe(true)
      const a = chaves.indexOf(`zz_teste_a_${sufixo}`)
      const b = chaves.indexOf(`zz_teste_b_${sufixo}`)
      expect(a).toBeGreaterThanOrEqual(0)
      expect(b).toBe(a + 1)
    } finally {
      for (const termo of termos) await apagarTermo(d1, termo.chave)
    }
  })
})
