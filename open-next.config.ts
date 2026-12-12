import { defineCloudflareConfig } from '@opennextjs/cloudflare'

const config = {
  ...defineCloudflareConfig(),
  // O script `build` do pacote já é o build completo do OpenNext; sem isto ele chamaria a si mesmo.
  // `--webpack`: o plugin do Serwist (PWA) só funciona no webpack (ver next.config.ts).
  buildCommand: 'pnpm exec next build --webpack',
}

export default config
