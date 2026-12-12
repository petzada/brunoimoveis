// Testes (AGENTS.md regra 8): `pnpm test` = `vitest --run`, só com fixtures sintéticas e sem
// serviço externo real. Adaptado do Garimpo (D20).
//
// Projetos:
// - `workers`: runtime dos Workers (@cloudflare/vitest-plugin), com D1 e R2 do Miniflare e as
//   migrations de `shared/db/migrations` aplicadas antes de cada arquivo. Cobre `shared/`,
//   `motor/` e os testes de `src/` que precisam de banco (`*.workers.test.ts`).
// - `interface`: componentes e funções de `src/` em jsdom.
// - `node`: scripts, simulador, ferramentas e evals (lógica pura no Node).
// Os testes contra `.dados-locais/` ficam fora daqui: `pnpm test:local` (vitest.local.config.mts).
import { fileURLToPath } from 'node:url'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const raiz = (caminho: string) => fileURLToPath(new URL(caminho, import.meta.url))
const alias = { '@shared': raiz('./shared'), '@': raiz('./src') }

/** Testes que só rodam com `.dados-locais/` (máquina do fundador). */
export const TESTES_LOCAIS = ['**/*.local.test.ts']

export default defineConfig(async () => {
  const migrations = await readD1Migrations(raiz('./shared/db/migrations'))
  // Os mesmos produtores de `shared/contratos/filas.ts` (BINDING_DA_FILA → FILA_NA_CLOUDFLARE).
  // Escritos aqui porque a config não importa TypeScript; o teste do /saude falha se faltar um.
  const filas = Object.fromEntries(
    [
      'coleta',
      'documentos',
      'analise',
      'lote-analise',
      'enriquecer',
      'geocodificar',
      'compatibilidade',
      'notificar',
    ].map((fila) => [
      `FILA_${fila.replace('-', '_').toUpperCase()}`,
      { queueName: `leiloes-${fila}` },
    ]),
  )

  return {
    test: {
      projects: [
        {
          plugins: [
            cloudflareTest({
              main: raiz('./motor/src/index.ts'),
              remoteBindings: false,
              miniflare: {
                compatibilityDate: '2026-10-01',
                compatibilityFlags: ['nodejs_compat'],
                d1Databases: ['DB'],
                r2Buckets: ['ARQUIVOS'],
                queueProducers: filas,
                bindings: {
                  MIGRATIONS_DE_TESTE: migrations,
                  URL_BASE: 'http://localhost:3000',
                  UFS_ATIVAS: 'SP',
                  MAPA_ESTILO_URL: 'https://mapa.teste/estilo.json',
                  AMBIENTE: 'local',
                  BETTER_AUTH_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres',
                  // Chave sintética (32 bytes em base64), só para os testes (shared/db/perfis.ts).
                  CHAVE_CIFRA_PERFIL: 'dGVzdGUtdGVzdGUtdGVzdGUtdGVzdGUtdGVzdGUtMzI=',
                  // Nenhum serviço real: o que precisar de rede usa um `fetch` simulado no teste.
                  MILLIONSEND_BASE_URL: 'https://millionsend.teste',
                  TELEGRAM_BASE_URL: 'https://telegram.teste',
                  // IA (fatia 2): o teste dá ao cliente o `fetch` de `simuladorEmMemoria()`
                  // (simulador/src/memoria.ts); nada sai para a rede.
                  ANTHROPIC_BASE_URL: 'https://simulador.teste/anthropic',
                  ANTHROPIC_API_KEY: 'simulador',
                  OPENROUTER_BASE_URL: 'https://simulador.teste/openrouter/api/v1',
                  OPENROUTER_API_KEY: 'simulador',
                  // Fatia 3: DataJud e OpenCage, também pelo `fetch` de `simuladorEmMemoria()`.
                  DATAJUD_BASE_URL: 'https://simulador.teste/datajud',
                  DATAJUD_API_KEY: 'simulador',
                  OPENCAGE_BASE_URL: 'https://simulador.teste/opencage/geocode/v1',
                  OPENCAGE_API_KEY: 'simulador',
                  // Chave sintética (32 bytes em base64), só para os testes (mapa de PII cifrado, B1).
                  CHAVE_CIFRA_PII: 'cGlpLXRlc3RlLXBpaS10ZXN0ZS1waWktdGVzdGUtMzI=',
                },
              },
            }),
          ],
          resolve: { alias },
          test: {
            name: 'workers',
            include: ['shared/**/*.test.ts', 'motor/**/*.test.ts', 'src/**/*.workers.test.ts'],
            exclude: TESTES_LOCAIS,
            // Um runtime reaproveitado entre os arquivos. Com um por arquivo (padrão), o Windows derruba o
            // workerd depois de alguns arquivos ("Worker exited unexpectedly", integração da fatia 2,
            // 63 arquivos); o banco continua preparado por arquivo (setupFiles) e cada teste limpa o seu.
            isolate: false,
            restoreMocks: true,
            unstubGlobals: true,
            setupFiles: ['shared/db/testes/preparar.ts'],
          },
        },
        {
          plugins: [react()],
          resolve: { alias },
          test: {
            name: 'interface',
            environment: 'jsdom',
            include: ['src/**/*.test.{ts,tsx}'],
            exclude: ['src/**/*.workers.test.ts', ...TESTES_LOCAIS],
            setupFiles: ['src/testes/preparar.ts'],
          },
        },
        {
          resolve: { alias },
          test: {
            name: 'node',
            environment: 'node',
            include: [
              'scripts/**/*.test.mjs',
              'simulador/**/*.test.ts',
              'ferramentas/**/*.test.ts',
              'evals/**/*.test.ts',
            ],
            exclude: TESTES_LOCAIS,
          },
        },
      ],
    },
  }
})
