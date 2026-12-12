// O drizzle-kit serve só para gerar o SQL de referência a partir do esquema (`pnpm db:sql`).
// As migrations que rodam em produção são escritas à mão em `shared/db/migrations/` e aplicadas
// pelo deploy com `wrangler d1 migrations apply` (regra do Garimpo: expand/contract).
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'sqlite',
  schema: './shared/db/schema.ts',
})
