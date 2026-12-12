// PROPOSTA (pedido serial da frente I1): mover para e2e/site.spec.ts. Fica aqui porque e2e/ não é
// caminho da frente I1. Não roda daqui (o Playwright só lê e2e/; o Vitest só *.test.*). Validado
// localmente em e2e/ com PLAYWRIGHT_CANAL=msedge: 8 de 8 passando.
// Site público (frente I1): landing com lista de espera e /entrar, em 375 px e 1280 px.
// A rota da lista de espera (frente H) é simulada aqui com `page.route`, para o teste não depender
// dela; o login usa o Better Auth de verdade com o simulador (fumaca.spec.ts cobre o link mágico).
import { expect, test } from '@playwright/test'

for (const largura of [375, 1280]) {
  test.describe(`${largura} px`, () => {
    test.use({ viewport: { width: largura, height: 900 } })

    test('landing: barra que faz a conta leva à lista e a inscrição confirma', async ({ page }) => {
      let corpo: unknown = null
      await page.route('**/api/lista-espera', async (rota) => {
        corpo = rota.request().postDataJSON()
        await rota.fulfill({ json: { criado: true, desde: '2026-12-12T12:00:00Z' } })
      })
      await page.goto('/')
      await expect(page.getByRole('heading', { level: 1 })).toContainText('cabem no seu bolso')
      const valor = page.getByLabel('Quanto você tem')
      await valor.fill('120000')
      await page.getByRole('button', { name: 'Ver o que cabe' }).click()
      await expect(
        page.getByRole('heading', { name: 'Veja quais imóveis cabem com R$ 120 mil' }),
      ).toBeVisible()
      await expect(page.getByLabel('Seu e-mail')).toBeFocused()

      await page.getByLabel('Seu e-mail').fill('ana@gmail')
      await page.getByRole('button', { name: 'Entrar na lista' }).click()
      await expect(page.getByText('Parece que falta o final, como .com')).toBeVisible()

      await page.getByLabel('Seu e-mail').fill('Ana@Exemplo.invalid')
      await page.getByRole('button', { name: 'Entrar na lista' }).click()
      await expect(page.getByRole('heading', { name: 'Você está na lista' })).toBeVisible()
      expect(corpo).toMatchObject({ email: 'ana@exemplo.invalid' })
    })

    test('landing: já inscrito e erro de rede', async ({ page }) => {
      await page.route('**/api/lista-espera', (rota) =>
        rota.fulfill({ json: { criado: false, desde: '2026-11-03T12:00:00Z' } }),
      )
      await page.goto('/#lista-espera')
      await page.getByLabel('Seu e-mail').fill('ana@exemplo.invalid')
      await page.getByRole('button', { name: 'Entrar na lista' }).click()
      await expect(page.getByText('Esse e-mail já está na lista')).toBeVisible()

      await page.unroute('**/api/lista-espera')
      await page.route('**/api/lista-espera', (rota) => rota.abort())
      await page.getByRole('button', { name: 'Entrar na lista' }).click()
      await expect(page.getByText('Parece que a conexão caiu')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible()
    })

    test('/entrar: sem convite leva à lista com o e-mail preenchido', async ({ page }) => {
      await page.goto('/entrar')
      await page.getByLabel('E-mail').fill('sem-convite-site@exemplo.invalid')
      await page.getByRole('button', { name: 'Receber link', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Ainda não abrimos para você' })).toBeVisible()
      await page.getByRole('button', { name: 'Entrar na lista de espera' }).click()
      await expect(page).toHaveURL(/\/#lista-espera$/)
      await expect(page.getByLabel('Seu e-mail')).toHaveValue('sem-convite-site@exemplo.invalid')
    })

    test('/entrar: link vencido e erro do Google vêm da URL', async ({ page }) => {
      await page.goto('/entrar?via=link&error=INVALID_TOKEN')
      await expect(page.getByRole('heading', { name: 'Esse link expirou' })).toBeVisible()
      await expect(page).toHaveURL(/\/entrar$/)
      await page.goto('/entrar?via=google&error=access_denied')
      await expect(page.getByText('O Google não completou a entrada')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Tentar Google de novo' })).toBeVisible()
    })
  })
}
