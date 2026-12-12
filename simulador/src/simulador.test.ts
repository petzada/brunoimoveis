// O simulador conversa com os nossos próprios clientes (MillionSend, Telegram, WhatsMiau): o teste
// usa os clientes de verdade com o `fetch` apontado para ele.
import { describe, expect, it } from 'vitest'
import { criarTelegram } from '../../shared/alertas-equipe'
import { provedorDeEmailDoAmbiente } from '../../shared/email'
import { emailDoLinkMagico } from '../../shared/email/link-magico'
import { criarProvedorWhatsmiau } from '../../shared/whatsapp'
import { tratar, type AmbienteDoSimulador, type KvSimples } from './simulador'

function ambiente(): AmbienteDoSimulador {
  const dados = new Map<string, string>()
  const kv: KvSimples = {
    get: async (chave) => dados.get(chave) ?? null,
    put: async (chave, valor) => void dados.set(chave, valor),
  }
  return { ESTADO: kv, CHAVE_DO_SIMULADOR: 'simulador' }
}

const BASE = 'http://simulador.local'

function buscarNo(env: AmbienteDoSimulador): typeof fetch {
  return (async (entrada: RequestInfo | URL, init?: RequestInit) =>
    tratar(new Request(entrada as string, init), env)) as typeof fetch
}

describe('simulador local', () => {
  it('guarda o e-mail do link mágico e mostra o link no painel', async () => {
    const env = ambiente()
    const provedor = provedorDeEmailDoAmbiente(
      {
        MILLIONSEND_API_KEY: 'simulador',
        EMAIL_REMETENTE: 'Leilões <leiloes@exemplo.invalid>',
        MILLIONSEND_BASE_URL: `${BASE}/millionsend`,
      },
      { fetch: buscarNo(env) },
    )
    const link = 'http://localhost:3000/api/auth/magic-link/verify?token=abc'
    const { idNoProvedor } = await provedor.enviar(emailDoLinkMagico('Ana@exemplo.invalid', link))
    expect(idNoProvedor).toBeTruthy()

    const ultimo = await tratar(
      new Request(`${BASE}/millionsend/ultimo?para=ana@exemplo.invalid`),
      env,
    )
    expect(((await ultimo.json()) as { texto: string }).texto).toContain(link)
    const painel = await (await tratar(new Request(`${BASE}/`), env)).text()
    expect(painel).toContain(`<a href="${link}">`)
  })

  it('recusa chave errada', async () => {
    const provedor = provedorDeEmailDoAmbiente(
      {
        MILLIONSEND_API_KEY: 'outra',
        EMAIL_REMETENTE: 'L <l@exemplo.invalid>',
        MILLIONSEND_BASE_URL: `${BASE}/millionsend`,
      },
      { fetch: buscarNo(ambiente()) },
    )
    await expect(
      provedor.enviar(emailDoLinkMagico('a@exemplo.invalid', 'x')),
    ).rejects.toMatchObject({
      codigo: 'recusado',
    })
  })

  it('recebe Telegram e WhatsApp e escapa o painel', async () => {
    const env = ambiente()
    await criarTelegram({
      token: 'simulador',
      chatId: '1',
      baseUrl: `${BASE}/telegram`,
      fetch: buscarNo(env),
    }).enviar('<b>alerta</b>')
    const whatsapp = criarProvedorWhatsmiau({
      apiKey: 'simulador',
      baseUrl: `${BASE}/whatsmiau`,
      fetch: buscarNo(env),
    })
    const { idProvedor } = await whatsapp.enviarTexto('leiloes-teste', {
      para: { telefone: '5511999990000' },
      texto: 'oi',
    })
    expect(idProvedor).toBeTruthy()
    const painel = await (await tratar(new Request(`${BASE}/`), env)).text()
    expect(painel).toContain('&lt;b&gt;alerta&lt;/b&gt;')
    expect(painel).toContain('whatsapp para 5511999990000')
  })
})
