// Login por link mágico de ponta a ponta no runtime de Workers, com o D1 de teste e a MillionSend
// simulada (nenhum serviço real): pedido do link, e-mail, clique, sessão, papel e trava de convite.
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { novoId } from '../contratos/ids'
import { entreUsuarios, global } from '../db/dono'
import { convite, rastreioEvento, usuario } from '../db/schema'
import { apagarConta } from '../conta'
import { gravarFlag } from '../flags'
import { criarAuth, ERRO_EMAIL_NAO_VERIFICADO, ERRO_SEM_CONVITE } from './index'

const BASE = 'http://localhost:3000'

function montar(extra: Partial<Parameters<typeof criarAuth>[0]> = {}) {
  const enviados: { para: string; texto: string }[] = []
  const buscar = (async (_url: RequestInfo | URL, init?: RequestInit) => {
    const corpo = JSON.parse(String(init?.body)) as { to: string; text: string }
    enviados.push({ para: corpo.to, texto: corpo.text })
    return Response.json({ id: `email-${enviados.length}` })
  }) as typeof fetch
  const auth = criarAuth(
    {
      DB: env.DB,
      URL_BASE: BASE,
      BETTER_AUTH_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres',
      MILLIONSEND_API_KEY: 'simulador',
      MILLIONSEND_BASE_URL: 'https://millionsend.teste',
      EMAIL_REMETENTE: 'Leilões <leiloes@exemplo.invalid>',
      EMAILS_FUNDADORES: 'fundadora@exemplo.invalid',
      ...extra,
    },
    { fetch: buscar },
  )
  return { auth, enviados }
}

/** `ip` separa o limite de taxa do link (5 por minuto por IP) entre os testes que pedem vários. */
function pedirLink(auth: ReturnType<typeof criarAuth>, email: string, ip = '203.0.113.1') {
  return auth.handler(
    new Request(`${BASE}/api/auth/sign-in/magic-link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE, 'cf-connecting-ip': ip },
      body: JSON.stringify({ email, callbackURL: '/inicio' }),
    }),
  )
}

async function clicar(auth: ReturnType<typeof criarAuth>, texto: string) {
  const link = texto.match(/https?:\/\/\S+/)?.[0]
  expect(link).toBeTruthy()
  const resposta = await auth.handler(new Request(link!, { redirect: 'manual' }))
  const cookie = resposta.headers.get('set-cookie') ?? ''
  return { resposta, cookie: cookie.split(';')[0] }
}

describe('login por link mágico', () => {
  it('sem convite (trava ligada) não envia e devolve SEM_CONVITE', async () => {
    const { auth, enviados } = montar()
    const resposta = await pedirLink(auth, 'curioso@exemplo.invalid')
    expect(resposta.status).toBe(403)
    expect(await resposta.json()).toMatchObject({ code: ERRO_SEM_CONVITE })
    expect(enviados).toHaveLength(0)
  })

  it('com convite: envia o link, o clique cria a conta, a sessão vale e o convite é usado', async () => {
    const { auth, enviados } = montar()
    const conviteId = novoId('cnv')
    await global(env.DB).inserir(convite, { id: conviteId, email: 'convidada@exemplo.invalid' })

    const pedido = await pedirLink(auth, 'Convidada@Exemplo.invalid')
    expect(pedido.status).toBe(200)
    expect(enviados).toHaveLength(1)
    expect(enviados[0]!.para).toBe('convidada@exemplo.invalid')

    const { resposta, cookie } = await clicar(auth, enviados[0]!.texto)
    expect(resposta.status).toBe(302)
    expect(resposta.headers.get('location')).toContain('/inicio')
    expect(cookie).toMatch(/session_token=/)

    const sessao = await auth.api.getSession({ headers: new Headers({ cookie }) })
    expect(sessao?.user).toMatchObject({ email: 'convidada@exemplo.invalid', papel: 'usuario' })
    expect(sessao?.user.id).toMatch(/^usr_/)

    const linha = await global(env.DB).primeiro(convite, eq(convite.id, conviteId))
    expect(linha?.usadoPor).toBe(sessao?.user.id)
    const eventos = await entreUsuarios(env.DB, 'teste').selecionar(
      rastreioEvento,
      eq(rastreioEvento.usuarioId, sessao!.user.id),
    )
    expect(eventos.map((e) => e.nome).sort()).toEqual(['cadastro_concluido', 'convite_aceito'])

    // Quem já tem conta entra de novo sem precisar de outro convite.
    expect((await pedirLink(auth, 'convidada@exemplo.invalid')).status).toBe(200)
  })

  it('fundador entra sem convite e nasce com o papel fundador', async () => {
    const { auth, enviados } = montar()
    expect((await pedirLink(auth, 'fundadora@exemplo.invalid')).status).toBe(200)
    const { cookie } = await clicar(auth, enviados[0]!.texto)
    const sessao = await auth.api.getSession({ headers: new Headers({ cookie }) })
    expect(sessao?.user).toMatchObject({ papel: 'fundador' })
  })

  it('com a trava desligada, qualquer e-mail cria conta', async () => {
    await gravarFlag(env.DB, 'trava_convite', { ligada: false }, 'usr_teste')
    const { auth, enviados } = montar()
    expect((await pedirLink(auth, 'livre@exemplo.invalid')).status).toBe(200)
    await clicar(auth, enviados[0]!.texto)
    const linhas = await entreUsuarios(env.DB, 'teste').selecionar(
      usuario,
      eq(usuario.email, 'livre@exemplo.invalid'),
    )
    expect(linhas[0]).toMatchObject({ papel: 'usuario', emailVerificado: true })
  })

  it('entrar no prazo de exclusão cancela a exclusão (pedido #17)', async () => {
    const email = 'arrependida@exemplo.invalid'
    const entrar = async () => {
      const { auth, enviados } = montar({ EMAILS_FUNDADORES: email })
      expect((await pedirLink(auth, email, '203.0.113.17')).status).toBe(200)
      const { resposta, cookie } = await clicar(auth, enviados[0]!.texto)
      expect(resposta.status).toBe(302)
      const sessao = await auth.api.getSession({ headers: new Headers({ cookie }) })
      return sessao!.user.id
    }
    const lerUsuario = async (id: string) =>
      (await entreUsuarios(env.DB, 'teste').selecionar(usuario, eq(usuario.id, id)))[0]

    const usuarioId = await entrar()
    await apagarConta(env.DB, usuarioId)
    expect((await lerUsuario(usuarioId))?.apagarEm).toBeTruthy()

    expect(await entrar()).toBe(usuarioId)
    expect((await lerUsuario(usuarioId))?.apagarEm).toBeNull()
    const eventos = await entreUsuarios(env.DB, 'teste').selecionar(
      rastreioEvento,
      eq(rastreioEvento.usuarioId, usuarioId),
    )
    expect(eventos.filter((e) => e.nome === 'exclusao_cancelada')).toHaveLength(1)
  })

  it('o papel não vem do formulário', async () => {
    const { auth } = montar()
    const resposta = await auth.handler(
      new Request(`${BASE}/api/auth/update-user`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: BASE },
        body: JSON.stringify({ papel: 'fundador' }),
      }),
    )
    expect(resposta.status).toBeGreaterThanOrEqual(400)
  })

  it('o limite por IP usa o cf-connecting-ip, e um x-forwarded-for forjado não o contorna (Z.4)', async () => {
    const { auth } = montar()
    const pedir = (forjado: string) =>
      auth.handler(
        new Request(`${BASE}/api/auth/sign-in/magic-link`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: BASE,
            'cf-connecting-ip': '203.0.113.99',
            'x-forwarded-for': forjado,
          },
          body: JSON.stringify({ email: 'fundadora@exemplo.invalid', callbackURL: '/inicio' }),
        }),
      )
    const status: number[] = []
    for (let i = 1; i <= 6; i++) status.push((await pedir(`198.51.100.${i}`)).status)
    expect(status.slice(0, 5)).toEqual([200, 200, 200, 200, 200])
    expect(status[5]).toBe(429)
  })
})

/** Criação como o retorno do Google faz (`handleOAuthUserInfo` → `createUser`). */
const COMO_O_GOOGLE = { method: 'oauth' } as Parameters<
  Awaited<ReturnType<typeof criarAuth>['$context']>['internalAdapter']['createUser']
>[1]

describe('conta só com e-mail confirmado pelo provedor (Z.4)', () => {
  it('Google sem e-mail confirmado não cria conta, nem de fundador nem com convite', async () => {
    const { auth } = montar({ EMAILS_FUNDADORES: 'fundador-google@exemplo.invalid' })
    const contexto = await auth.$context
    await global(env.DB).inserir(convite, { id: novoId('cnv'), email: 'alvo@exemplo.invalid' })
    for (const email of ['fundador-google@exemplo.invalid', 'alvo@exemplo.invalid']) {
      await expect(
        contexto.internalAdapter.createUser(
          { email, name: 'Intrusa', emailVerified: false },
          COMO_O_GOOGLE,
        ),
      ).rejects.toMatchObject({ body: { code: ERRO_EMAIL_NAO_VERIFICADO } })
      const linhas = await entreUsuarios(env.DB, 'teste').selecionar(
        usuario,
        eq(usuario.email, email),
      )
      expect(linhas).toHaveLength(0)
    }
    const [aindaValido] = await global(env.DB).selecionar(
      convite,
      eq(convite.email, 'alvo@exemplo.invalid'),
    )
    expect(aindaValido?.usadoPor).toBeNull()
  })

  it('com o e-mail confirmado, o fundador nasce fundador', async () => {
    const { auth } = montar({ EMAILS_FUNDADORES: 'fundador-confirmado@exemplo.invalid' })
    const contexto = await auth.$context
    const criado = await contexto.internalAdapter.createUser(
      {
        email: 'fundador-confirmado@exemplo.invalid',
        name: 'Fundadora',
        emailVerified: true,
      },
      COMO_O_GOOGLE,
    )
    expect(criado).toMatchObject({ papel: 'fundador' })
  })
})
