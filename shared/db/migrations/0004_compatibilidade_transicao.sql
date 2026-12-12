-- 0004_compatibilidade_transicao: guarda a transição do resultado da compatibilidade
-- (notificacoes.md §1, "guarda a transição de resultado para decidir o alerta"), para a frente H.
--
-- - `resultado_anterior`: o resultado antes da última mudança (nulo = nunca mudou).
-- - `resultado_mudou_em`: quando o resultado atual começou (ISO UTC).
-- Mantidas por `entreUsuarios().gravarCompatibilidades` (shared/db/dono.ts).
--
-- Expand: colunas novas e nuláveis; nada lê delas ainda. As linhas que já existem ficam com
-- `resultado_mudou_em` = `calculada_em`.

ALTER TABLE `compatibilidade` ADD `resultado_anterior` text;
ALTER TABLE `compatibilidade` ADD `resultado_mudou_em` text;
UPDATE `compatibilidade` SET `resultado_mudou_em` = `calculada_em` WHERE `resultado_mudou_em` IS NULL;
