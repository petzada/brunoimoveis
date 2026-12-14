import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'

// Teste de fumaça no navegador contra o build de produção (`next start`, o mesmo `.next` que o
// `pnpm build` gerou) e o simulador local (MillionSend). O D1 é o local do wrangler, migrado antes
// de o servidor subir; o `initOpenNextCloudflareForDev` do `next.config.ts` liga o D1 ao `next start`. Sem rede externa: o e-mail do link mágico vai para o simulador, e o teste
// lê o link de lá (`/millionsend/ultimo`). Localmente: `pnpm build && pnpm e2e`.
//
// As variáveis abaixo entram no ambiente do Worker pelo `CLOUDFLARE_INCLUDE_PROCESS_ENV`, que só
// vale sem `.dev.vars`. Valores de teste, nenhum segredo de verdade.
// Sem o Chromium do Playwright baixado, use o navegador da máquina: `PLAYWRIGHT_CANAL=msedge`.
// O primeiro `/saude` pode logar "getCloudflareContext ... initOpenNextCloudflareForDev": é o servidor
// ainda ligando o D1 (assíncrono); a espera do Playwright tenta de novo.
if (!existsSync('.next/BUILD_ID')) {
  throw new Error('Teste de fumaça: falta o build de produção. Rode `pnpm build` antes.')
}
if (existsSync('.dev.vars')) {
  throw new Error('Teste de fumaça: rode sem `.dev.vars` (ele troca as variáveis de teste).')
}

export const FUNDADOR_E2E = 'fundador-e2e@exemplo.invalid'

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure' },
  projects: [
    {
      name: 'navegador',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.PLAYWRIGHT_CANAL ? { channel: process.env.PLAYWRIGHT_CANAL } : {}),
      },
    },
  ],
  webServer: [
    {
      command: `pnpm exec wrangler dev --config simulador/wrangler.jsonc --port 8788`,
      url: 'http://localhost:8788/',
      timeout: 120_000,
      reuseExistingServer: false,
    },
    {
      command:
        'pnpm exec wrangler d1 migrations apply leiloes --local && pnpm exec next start --port 3000',
      url: 'http://localhost:3000/saude',
      timeout: 180_000,
      reuseExistingServer: false,
      env: {
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'true',
        AMBIENTE: 'local',
        URL_BASE: 'http://localhost:3000',
        BETTER_AUTH_SECRET: 'segredo-do-e2e-com-mais-de-32-caracteres',
        MILLIONSEND_BASE_URL: 'http://localhost:8788/millionsend',
        MILLIONSEND_API_KEY: 'simulador',
        EMAIL_REMETENTE: 'Leilões (e2e) <leiloes@exemplo.invalid>',
        EMAILS_FUNDADORES: FUNDADOR_E2E,
        TELEGRAM_BASE_URL: 'http://localhost:8788/telegram',
        // Pergunte (chat) no e2e da fatia 7: a IA (Anthropic e o Jev no OpenRouter) é o simulador.
        ANTHROPIC_BASE_URL: 'http://localhost:8788/anthropic',
        ANTHROPIC_API_KEY: 'simulador',
        OPENROUTER_BASE_URL: 'http://localhost:8788/openrouter/api/v1',
        OPENROUTER_API_KEY: 'simulador',
        // Chave FICTÍCIA de 32 bytes (a mesma do vitest.config.mts): sem ela, criar perfil dá 500.
        CHAVE_CIFRA_PERFIL: 'dGVzdGUtdGVzdGUtdGVzdGUtdGVzdGUtdGVzdGUtMzI=',
      },
    },
  ],
})
