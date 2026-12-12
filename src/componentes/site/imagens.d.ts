// Tipos das imagens importadas (`import foto from './fotos/x.webp'`). O `next-env.d.ts` traz a mesma
// referência, mas não é versionado: sem esta linha o `pnpm typecheck` do CI não conhece `.webp`.
/// <reference types="next/image-types/global" />
