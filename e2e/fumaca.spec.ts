// Fumaça: a web sobe com o D1 migrado, o /saude responde e o login por link mágico funciona de
// ponta a ponta com o simulador (pedido → e-mail no simulador → clique → sessão → área por papel).
import { expect, test } from '@playwright/test'
import { FUNDADOR_E2E } from '../playwright.config'

const SIMULADOR = 'http://localhost:8788'

// Pedido de link mágico: no máximo 5 por minuto por IP (o `magicLink` do Better Auth, pelo
// `x-forwarded-for`, e o `LIMITE_LOGIN`, pelo `cf-connecting-ip`). A suíte faz mais que isso em menos
// de um minuto e o último teste do site caía em "Muitas tentativas": cada arquivo que pede link
// além do site usa um IP de documentação (RFC 5737) próprio.
test.use({
  extraHTTPHeaders: { 'cf-connecting-ip': '192.0.2.10', 'x-forwarded-for': '192.0.2.10' },
})

test('o /saude responde com D1, R2 e filas', async ({ request }) => {
  const resposta = await request.get('/saude')
  expect(resposta.status()).toBe(200)
  const corpo = (await resposta.json()) as { ok: boolean; fontes: unknown[] }
  expect(corpo.ok).toBe(true)
  expect(corpo.fontes).toHaveLength(3)
})

test('área logada sem sessão manda para o login', async ({ page }) => {
  await page.goto('/inicio')
  await expect(page).toHaveURL(/\/entrar\?volta=%2Finicio/)
})

test('e-mail sem convite não recebe link (trava de convite)', async ({ page }) => {
  await page.goto('/entrar')
  await page.getByLabel('E-mail').fill('sem-convite@exemplo.invalid')
  await page.getByRole('button', { name: 'Receber link', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Ainda não abrimos para você' })).toBeVisible()
})

test('login por link mágico com o simulador', async ({ page, request }) => {
  await page.goto('/entrar?volta=/inicio')
  await page.getByLabel('E-mail').fill(FUNDADOR_E2E)
  await page.getByRole('button', { name: 'Receber link', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Confira seu e-mail' })).toBeVisible()

  const email = await request.get(`${SIMULADOR}/millionsend/ultimo?para=${FUNDADOR_E2E}`)
  expect(email.status()).toBe(200)
  const { texto } = (await email.json()) as { texto: string }
  const link = texto.match(/https?:\/\/\S+/)?.[0]
  expect(link).toContain('/api/auth/magic-link/verify')

  await page.goto(link!)
  // Sem perfil, o /inicio manda para o onboarding (/comecar); com perfil, mostra o feed.
  await expect(page).toHaveURL(/\/(inicio|comecar)/)
  await expect(
    page.getByRole('heading', {
      name: /O que você quer fazer com o imóvel|no seu bolso|Nenhum imóvel/,
    }),
  ).toBeVisible()

  await page.goto('/interno')
  await expect(page.getByRole('heading', { name: 'Saúde', exact: true })).toBeVisible()
})
