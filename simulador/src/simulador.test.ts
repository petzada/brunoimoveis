// O simulador conversa com os nossos próprios clientes (MillionSend, Telegram, WhatsMiau): o teste
// usa os clientes de verdade com o `fetch` apontado para ele.
import { describe, expect, it } from 'vitest'
import { criarTelegram } from '../../shared/alertas-equipe'
import { provedorDeEmailDoAmbiente } from '../../shared/email'
import { conferirRastreioDaMillionSend } from '../../shared/email/millionsend'
import type { EmailParaEnviar } from '../../shared/contratos/email'
import { criarProvedorWhatsmiau } from '../../shared/whatsapp'
import { cabecalhosDeDescadastro } from '../../shared/contratos/notificacoes'
import { gravarRoteiros, tratar, type AmbienteDoSimulador, type KvSimples } from './simulador'

function ambiente(): AmbienteDoSimulador {
  const dados = new Map<string, string>()
  const kv: KvSimples = {
    get: async (chave) => dados.get(chave) ?? null,
    put: async (chave, valor) => void dados.set(chave, valor),
  }
  return { ESTADO: kv, CHAVE_DO_SIMULADOR: 'simulador' }
}

const BASE = 'http://simulador.local'

/** E-mail só com texto, como o do link mágico (o conteúdo não importa ao simulador). */
function emailDeTeste(para: string, link: string): EmailParaEnviar {
  return { para, assunto: 'Seu link para entrar', texto: `Use o link: ${link}` }
}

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
        AMBIENTE: 'local',
        MILLIONSEND_BASE_URL: `${BASE}/millionsend`,
      },
      { fetch: buscarNo(env) },
    )
    const link = 'http://localhost:3000/api/auth/magic-link/verify?token=abc'
    const { idNoProvedor } = await provedor.enviar(emailDeTeste('Ana@exemplo.invalid', link))
    expect(idNoProvedor).toBeTruthy()

    const ultimo = await tratar(
      new Request(`${BASE}/millionsend/ultimo?para=ana@exemplo.invalid`),
      env,
    )
    expect(((await ultimo.json()) as { texto: string }).texto).toContain(link)
    const painel = await (await tratar(new Request(`${BASE}/`), env)).text()
    expect(painel).toContain(`<a href="${link}">`)
  })

  it('e-mail de alerta: guarda HTML e cabeçalhos; a mesma Idempotency-Key não duplica', async () => {
    const env = ambiente()
    const provedor = provedorDeEmailDoAmbiente(
      {
        MILLIONSEND_API_KEY: 'simulador',
        EMAIL_REMETENTE: 'Leilões <leiloes@exemplo.invalid>',
        AMBIENTE: 'local',
        MILLIONSEND_BASE_URL: `${BASE}/millionsend`,
      },
      { fetch: buscarNo(env) },
    )
    const email = {
      para: 'bia@exemplo.invalid',
      assunto: 'Resumo do dia',
      texto: 'Dois imóveis cabem.',
      html: '<p>Dois imóveis cabem.</p>',
      chaveDeIdempotencia: 'resumo_diario:usr_1:2026-12-12',
      cabecalhos: cabecalhosDeDescadastro('https://x.invalid/api/descadastro?token=t'),
    }
    const primeiro = await provedor.enviar(email)
    const segundo = await provedor.enviar(email)
    expect(segundo.idNoProvedor).toBe(primeiro.idNoProvedor)
    const lista = (await (await tratar(new Request(`${BASE}/millionsend/emails`), env)).json()) as {
      data: { html: string; cabecalhos: Record<string, string>; chaveDeIdempotencia: string }[]
    }
    expect(lista.data).toHaveLength(1)
    expect(lista.data[0]).toMatchObject({
      html: '<p>Dois imóveis cabem.</p>',
      chaveDeIdempotencia: 'resumo_diario:usr_1:2026-12-12',
      cabecalhos: { 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    })
  })

  it('roteiro da MillionSend: supressão, recusa e falha passageira por destinatário', async () => {
    const env = ambiente()
    await gravarRoteiros(env.ESTADO, {
      millionsend: [
        { para: 'Sai@exemplo.invalid', falha: 'suprimido' },
        { para: 'ruim@exemplo.invalid', falha: 'recusado' },
        { para: 'cai@exemplo.invalid', falha: 'temporario', vezes: 1 },
      ],
    })
    const provedor = provedorDeEmailDoAmbiente(
      {
        MILLIONSEND_API_KEY: 'simulador',
        EMAIL_REMETENTE: 'L <l@exemplo.invalid>',
        AMBIENTE: 'local',
        MILLIONSEND_BASE_URL: `${BASE}/millionsend`,
      },
      { fetch: buscarNo(env) },
    )
    const enviar = (para: string) => provedor.enviar({ para, assunto: 'A', texto: 'B' })
    await expect(enviar('sai@exemplo.invalid')).rejects.toMatchObject({ codigo: 'suprimido' })
    await expect(enviar('ruim@exemplo.invalid')).rejects.toMatchObject({ codigo: 'recusado' })
    await expect(enviar('cai@exemplo.invalid')).rejects.toMatchObject({ codigo: 'temporario' })
    expect((await enviar('cai@exemplo.invalid')).idNoProvedor).toBeTruthy()
  })

  it('recusa chave errada', async () => {
    const provedor = provedorDeEmailDoAmbiente(
      {
        MILLIONSEND_API_KEY: 'outra',
        EMAIL_REMETENTE: 'L <l@exemplo.invalid>',
        AMBIENTE: 'local',
        MILLIONSEND_BASE_URL: `${BASE}/millionsend`,
      },
      { fetch: buscarNo(ambiente()) },
    )
    await expect(provedor.enviar(emailDeTeste('a@exemplo.invalid', 'x'))).rejects.toMatchObject({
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

  it('rastreio de abertura e clique: a conferência lê o domínio e não muda nada', async () => {
    const env = ambiente()
    const fetchDoSimulador = buscarNo(env)
    const config = { apiKey: 'simulador', baseUrl: `${BASE}/millionsend`, fetch: fetchDoSimulador }
    const remetente = 'Leilões <leiloes@exemplo.invalid>'
    const situacao = async () => (await conferirRastreioDaMillionSend(config, remetente)).situacao

    // Domínio que ainda não está na conta.
    expect(await situacao()).toBe('dominio_ausente')

    // Alguém ligou o rastreio no painel da MillionSend.
    const criado = await fetchDoSimulador(`${BASE}/millionsend/domains`, {
      method: 'POST',
      headers: { Authorization: 'Bearer simulador' },
      body: JSON.stringify({ name: 'exemplo.invalid', open_tracking: true, click_tracking: true }),
    })
    expect(criado.status).toBe(201)
    const provedor = provedorDeEmailDoAmbiente(
      {
        MILLIONSEND_API_KEY: 'simulador',
        EMAIL_REMETENTE: remetente,
        AMBIENTE: 'local',
        MILLIONSEND_BASE_URL: `${BASE}/millionsend`,
      },
      { fetch: fetchDoSimulador },
    )
    await provedor.enviar(emailDeTeste('a@exemplo.invalid', 'x'))
    const lerUltimo = async () =>
      (await (
        await tratar(new Request(`${BASE}/millionsend/ultimo?para=a@exemplo.invalid`), env)
      ).json()) as { rastreio: { abertura: boolean; clique: boolean } }
    expect((await lerUltimo()).rastreio).toEqual({ abertura: true, clique: true })

    expect(await conferirRastreioDaMillionSend(config, remetente)).toEqual({
      situacao: 'ligado',
      dominio: 'exemplo.invalid',
      abertura: true,
      clique: true,
    })
    // Só leu: o próximo e-mail ainda sai com rastreio (quem desliga é a equipe, no painel).
    await provedor.enviar(emailDeTeste('a@exemplo.invalid', 'y'))
    expect((await lerUltimo()).rastreio).toEqual({ abertura: true, clique: true })

    // A equipe desligou no painel.
    const { data } = (await (
      await fetchDoSimulador(`${BASE}/millionsend/domains`, {
        headers: { Authorization: 'Bearer simulador' },
      })
    ).json()) as { data: { id: string }[] }
    await fetchDoSimulador(`${BASE}/millionsend/domains/${data[0]!.id}`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer simulador' },
      body: JSON.stringify({ open_tracking: false, click_tracking: false }),
    })
    expect(await situacao()).toBe('desligado')

    // Chave errada: a API recusa e a função lança (a manutenção registra e segue).
    await expect(
      conferirRastreioDaMillionSend({ ...config, apiKey: 'errada' }, remetente),
    ).rejects.toThrow(/403/)
  })
})
