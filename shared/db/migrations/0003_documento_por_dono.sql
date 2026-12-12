-- 0003_documento_por_dono: `documento.sha256` deixa de ser único entre todos e passa a ser único por
-- dono (pedido serial #16, decisão do fundador de 2026-12-12).
--
-- - Linhas com dono (upload, F8): único em (usuario_id, sha256). Dois usuários podem subir o mesmo PDF.
-- - Linhas do catálogo (coleta, usuario_id nulo): único em (sha256). No SQLite, `null` não colide em
--   índice único, por isso o índice parcial separado.
-- Um upload igual a um edital coletado também convive (cada um no seu índice).
--
-- Expand/contract: só relaxa a regra (nenhum dado existente viola os índices novos, que são mais
-- frouxos que o antigo). Cria os novos antes de largar o antigo.

CREATE UNIQUE INDEX `documento_usuario_sha256_uq` ON `documento` (`usuario_id`, `sha256`) WHERE usuario_id is not null;
CREATE UNIQUE INDEX `documento_catalogo_sha256_uq` ON `documento` (`sha256`) WHERE usuario_id is null;
DROP INDEX `documento_sha256_uq`;
