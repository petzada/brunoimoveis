// `pnpm test:local`: testes contra os dados reais de `.dados-locais/` (D38), só na máquina do
// fundador. Nas worktrees, `DADOS_LOCAIS` aponta para a pasta do repositório principal
// (AGENTS.md regra 9). Sem a pasta, os testes são pulados com aviso (nunca no CI).
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const raiz = (caminho: string) => fileURLToPath(new URL(caminho, import.meta.url))
const dadosLocais = process.env.DADOS_LOCAIS ?? raiz('./.dados-locais')

if (!existsSync(dadosLocais)) {
  console.warn(`[test:local] pasta de dados locais não encontrada: ${dadosLocais}`)
}

export default defineConfig({
  resolve: { alias: { '@shared': raiz('./shared'), '@': raiz('./src') } },
  test: {
    name: 'local',
    environment: 'node',
    include: ['**/*.local.test.ts'],
    exclude: ['node_modules/**', '.claude/**', '.next/**', '.open-next/**'],
    passWithNoTests: true,
    env: { DADOS_LOCAIS: dadosLocais },
    // Um job pesado por vez na máquina (AGENTS.md regra 8).
    fileParallelism: false,
  },
})
