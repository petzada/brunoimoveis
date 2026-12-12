// `/api/descadastro` no runtime dos Workers com o D1 de teste (H2; contratos.md §7, pedido #82b).
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { doUsuario } from '@shared/db/dono'
import {
  gravarPreferencias,
  preferenciasDoUsuario,
  tokenDeDescadastro,
} from '@shared/db/notificacoes'
import { bancoDeTeste, criarUsuarioDeTeste } from '@shared/db/testes/isolamento'
import {
  tratarGetDoDescadastro,
  tratarPostDoDescadastro,
  type AmbienteDoDescadastro,
} from './tratar'

const AMBIENTE = { DB: env.DB, URL_BASE: 'http://localhost:3000' } as AmbienteDoDescadastro
const url = (token: string) => `http://localhost:3000/api/descadastro?token=${token}`

async function pessoa() {
  const d1 = bancoDeTeste()
  const usuarioId = await criarUsuarioDeTeste(d1, 'descadastro')
  await gravarPreferencias(d1, usuarioId, { frequencia: 'imediato' })
  return { usuarioId, token: await tokenDeDescadastro(d1, usuarioId) }
}

function post(token: string, campos: Record<string, string>): Request {
  return new Request(url(token), { method: 'POST', body: new URLSearchParams(campos) })
}

const prefs = (usuarioId: string) => preferenciasDoUsuario(bancoDeTeste(), usuarioId)

describe('GET', () => {
  it('só mostra a confirmação: nada muda (antivírus e pré-visualização abrem links)', async () => {
    const { usuarioId, token } = await pessoa()
    const resposta = await tratarGetDoDescadastro(new Request(url(token)), AMBIENTE)
    expect(resposta.status).toBe(200)
    expect(resposta.headers.get('Cache-Control')).toBe('no-store')
    expect(resposta.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(resposta.headers.get('X-Robots-Tag')).toBe('noindex')
    const html = await resposta.text()
    expect(html).toContain('Parar de receber alertas?')
    expect(html).toContain(`action="/api/descadastro?token=${token}"`)
    expect((await prefs(usuarioId)).emailLigado).toBe(true)
  })

  it('token fora do formato: 404 com a página de link inválido', async () => {
    const resposta = await tratarGetDoDescadastro(new Request(url('curto')), AMBIENTE)
    expect(resposta.status).toBe(404)
    expect(await resposta.text()).toContain('Link inválido ou antigo')
  })
})

describe('POST', () => {
  it('one-click (RFC 8058) desliga e responde 200 em texto', async () => {
    const { usuarioId, token } = await pessoa()
    const resposta = await tratarPostDoDescadastro(
      post(token, { 'List-Unsubscribe': 'One-Click' }),
      AMBIENTE,
    )
    expect(resposta.status).toBe(200)
    expect(await resposta.text()).toBe('ok')
    expect((await prefs(usuarioId)).emailLigado).toBe(false)
  })

  it('parar, desfazer e semanal pelo formulário', async () => {
    const { usuarioId, token } = await pessoa()
    const email = (await doUsuario(bancoDeTeste(), usuarioId).eu())!.email

    const parar = await tratarPostDoDescadastro(post(token, { acao: 'parar' }), AMBIENTE)
    expect(parar.status).toBe(200)
    const htmlParar = await parar.text()
    expect(htmlParar).toContain('Pronto, você não recebe mais alertas')
    // A página não mostra o e-mail da pessoa (nem mascarado: o texto da G não pede).
    expect(htmlParar).not.toContain(email)
    expect(htmlParar).not.toContain(email.split('@')[1]!)
    expect((await prefs(usuarioId)).emailLigado).toBe(false)

    const desfazer = await tratarPostDoDescadastro(post(token, { acao: 'desfazer' }), AMBIENTE)
    expect(desfazer.status).toBe(200)
    expect(await prefs(usuarioId)).toMatchObject({ emailLigado: true, frequencia: 'imediato' })

    const semanal = await tratarPostDoDescadastro(post(token, { acao: 'semanal' }), AMBIENTE)
    expect(semanal.status).toBe(200)
    expect(await prefs(usuarioId)).toMatchObject({ emailLigado: true, frequencia: 'semanal' })
  })

  it('ação desconhecida ou corpo vazio valem como parar', async () => {
    const { usuarioId, token } = await pessoa()
    await tratarPostDoDescadastro(post(token, { acao: 'apagar_conta' }), AMBIENTE)
    expect((await prefs(usuarioId)).emailLigado).toBe(false)

    const outra = await pessoa()
    await tratarPostDoDescadastro(new Request(url(outra.token), { method: 'POST' }), AMBIENTE)
    expect((await prefs(outra.usuarioId)).emailLigado).toBe(false)
  })

  it('banco fora: 503 com a página "não deu certo agora" e o botão de tentar de novo', async () => {
    const { token } = await pessoa()
    const quebrado = {
      ...AMBIENTE,
      DB: {
        prepare: () => {
          throw new Error('D1 fora')
        },
        batch: () => Promise.reject(new Error('D1 fora')),
      } as unknown as typeof AMBIENTE.DB,
    }
    const pagina = await tratarPostDoDescadastro(post(token, { acao: 'parar' }), quebrado)
    expect(pagina.status).toBe(503)
    const html = await pagina.text()
    expect(html).toContain('Não deu certo agora')
    expect(html).toContain('value="parar"')
    const umClique = await tratarPostDoDescadastro(
      post(token, { 'List-Unsubscribe': 'One-Click' }),
      quebrado,
    )
    expect(umClique.status).toBe(503)
  })

  it('token desconhecido: 404 e nenhuma conta muda', async () => {
    const { usuarioId } = await pessoa()
    const falso = 'A'.repeat(43)
    const pagina = await tratarPostDoDescadastro(post(falso, { acao: 'parar' }), AMBIENTE)
    expect(pagina.status).toBe(404)
    const umClique = await tratarPostDoDescadastro(
      post(falso, { 'List-Unsubscribe': 'One-Click' }),
      AMBIENTE,
    )
    expect(umClique.status).toBe(404)
    expect((await prefs(usuarioId)).emailLigado).toBe(true)
  })
})
