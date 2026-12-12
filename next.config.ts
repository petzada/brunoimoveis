import path from 'node:path'
import type { NextConfig } from 'next'
import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare'
import withSerwistInit from '@serwist/next'

const DESENVOLVIMENTO = process.env.NODE_ENV === 'development'

/**
 * Política de conteúdo. Inventário (mude aqui ao trazer origem nova para o navegador):
 * - o próprio site: pedaços do Next, fontes (next/font serve a Geist do próprio site), rotas de API;
 * - scripts e estilos em linha do App Router (`'unsafe-inline'`; nonce exigiria intermediário);
 * - mapa (D42): estilo, tiles e glifos do OpenFreeMap; MapLibre usa `blob:` em worker;
 * - foto do perfil do Google: `*.googleusercontent.com`;
 * - o `next dev` usa `eval` e WebSocket (só em desenvolvimento).
 */
const POLITICA_DE_CONTEUDO = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${DESENVOLVIMENTO ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://tiles.openfreemap.org",
  "font-src 'self' data:",
  `connect-src 'self' https://tiles.openfreemap.org${DESENVOLVIMENTO ? ' ws: wss:' : ''}`,
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ')

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // O AGENTS.md deste repositório é mantido à mão (o `next dev` do Next 16 o reescreveria).
  agentRules: false,
  // Nem os lembretes de atualização que o `next dev` acrescenta ao AGENTS.md.
  experimental: { agentUpgrade: false },
  // O `@react-email/render` (e-mails da conta, login e descadastro) importa o prettier sob demanda, só
  // para `pretty: true`, que não usamos; sem isto o bundle do Worker levava ~320 KiB à toa
  // (shared/email/sem-prettier.ts; o motor faz o mesmo com `alias` no `motor/wrangler.jsonc`). O
  // Next põe `prettier` na lista de pacotes externos do servidor, decidida antes do `resolve.alias`:
  // os dois módulos saem dessa decisão e o alias os troca pelo substituto.
  webpack(config) {
    const semPrettier = path.join(process.cwd(), 'shared/email/sem-prettier.ts')
    const doPrettier = /^prettier\/(standalone|plugins\/html)$/
    config.resolve ??= {}
    config.resolve.alias = {
      ...config.resolve.alias,
      'prettier/standalone': semPrettier,
      'prettier/plugins/html': semPrettier,
    }
    if (Array.isArray(config.externals)) {
      config.externals = config.externals.map((externo: unknown) =>
        typeof externo === 'function' && externo.length <= 1
          ? (dados: { request?: string }) =>
              doPrettier.test(dados.request ?? '')
                ? Promise.resolve(undefined)
                : (externo as (d: unknown) => unknown)(dados)
          : externo,
      )
    }
    return config
  },
  async headers() {
    return [
      {
        source: '/:caminho*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self)' },
          { key: 'Content-Security-Policy', value: POLITICA_DE_CONTEUDO },
        ],
      },
    ]
  },
}

// PWA (Serwist). O plugin é de webpack: o build usa `next build --webpack` (open-next.config.ts).
// No `next dev` (Turbopack) fica desligado.
const comSerwist = withSerwistInit({
  swSrc: 'src/app/sw.ts',
  swDest: 'public/sw.js',
  disable: DESENVOLVIMENTO,
})

export default DESENVOLVIMENTO ? nextConfig : comSerwist(nextConfig)

// Dá acesso aos recursos da Cloudflare (D1, R2, filas, .dev.vars) durante o `next dev`.
initOpenNextCloudflareForDev()
