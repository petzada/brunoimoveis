// Service worker do PWA (Serwist). Cache só do que é estático do Next: dado de usuário e de API
// nunca fica no cache do aparelho.
import { defaultCache } from '@serwist/next/worker'
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist'
import { Serwist } from 'serwist'

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined
  }
}

declare const self: WorkerGlobalScope & typeof globalThis

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: defaultCache.filter((regra) => {
    const nome = (regra as { options?: { cacheName?: string } }).options?.cacheName ?? ''
    return !/apis|others|cross-origin|pages|rsc/i.test(nome)
  }),
})

serwist.addEventListeners()
