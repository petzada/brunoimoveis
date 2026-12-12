import { defineConfig } from 'evalite/config'

// Evals de IA (analise.md §9). As suites (`evals/**/*.eval.ts`) são da frente B; o gold set fica em
// `.dados-locais/` (DADOS_LOCAIS). Sem `IA_REAL=1`, nenhuma suite chama API de verdade: usam o
// simulador ou pulam. Resultados registrados à mão em `evals/resultados/AAAA-MM-DD.md`.
export default defineConfig({
  testTimeout: 120_000,
  maxConcurrency: 4,
  // As suites reais só rodam de novo quando o código da análise ou os prompts mudam.
  forceRerunTriggers: ['shared/analise/**/*.ts', 'evals/**/*'],
  // Fora: dependências e as worktrees dos subagentes (`.claude/worktrees/`), que têm cópias das suites.
  viteConfig: { test: { exclude: ['**/node_modules/**', '.claude/**'] } },
})
