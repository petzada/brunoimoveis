import { defineConfig, globalIgnores } from 'eslint/config'
import nextVitals from 'eslint-config-next/core-web-vitals'
import nextTs from 'eslint-config-next/typescript'

// Banco só pela camada de dados com dono (`doUsuario`, `global`, `entreUsuarios` de
// shared/db/dono.ts), como no Garimpo (D20, AGENTS.md regra 8). A biblioteca de login recebe o D1
// direto (shared/auth), e só ela.
const SO_PELA_CAMADA_DE_DADOS = {
  'no-restricted-imports': [
    'error',
    {
      paths: [
        {
          name: 'drizzle-orm/d1',
          message: 'Abra o banco por doUsuario, global ou entreUsuarios (shared/db/dono.ts).',
        },
      ],
      patterns: [
        {
          regex: '(^|/)db/banco$',
          message: 'Abra o banco por doUsuario, global ou entreUsuarios (shared/db/dono.ts).',
        },
      ],
    },
  ],
  'no-restricted-syntax': [
    'error',
    {
      selector: "CallExpression[callee.property.name='prepare']",
      message:
        'SQL direto no D1 só dentro de shared/db. Use a camada de dados (shared/db/dono.ts).',
    },
  ],
}

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Parâmetro com `_` na frente é de propósito (stubs com a assinatura do contrato).
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}', 'motor/**/*.ts', 'shared/**/*.ts'],
    ignores: ['shared/db/*.ts', 'shared/db/testes/**', 'shared/db/**/*.test.ts'],
    rules: SO_PELA_CAMADA_DE_DADOS,
  },
  globalIgnores([
    '.next/**',
    '.open-next/**',
    '**/.wrangler/**',
    '.claude/**',
    '.evalite/**',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'next-env.d.ts',
    'public/sw.js',
    'cloudflare-env.d.ts',
    // Mockups de tela: scripts soltos que os HTML das pranchas carregam.
    'docs/**',
  ]),
])
