import 'server-only'
import { getCloudflareContext } from '@opennextjs/cloudflare'

export type Ambiente = CloudflareEnv

/** Recursos e variáveis do Worker da web (D1, R2, filas, segredos). Só no servidor. */
export function ambiente(): Ambiente {
  return getCloudflareContext().env
}
