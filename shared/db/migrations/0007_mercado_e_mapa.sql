-- 0007_mercado_e_mapa (preparo da fatia 3; pedido #70).
--
-- - `processo_citado` (mercado.md §3 e §5): `situacao` (`SITUACOES_PROCESSO`: pendente, encontrado,
--   nao_encontrado, tribunal_indisponivel, numero_invalido) separa "tribunal fora do ar" de "processo
--   inexistente"; `tentado_em` = última tentativa (o `consultado_em` fica sendo a última vez que o
--   tribunal respondeu); `descricao` = o que a análise diz do processo (para a ficha não abrir o JSON da
--   análise). Índice único (analise_id, numero_cnj): registrar os processos da mesma análise de novo
--   não duplica (fila `enriquecer` idempotente).
-- - `imovel.geo_fonte` (`geocodebr` | `opencage`) e `imovel.geo_fallback_em` (quando o fallback online
--   foi tentado, com ou sem resultado; coleta.md §7: "guardar o resultado para sempre" e o limite de
--   2.500 consultas/dia do OpenCage se conta por aqui).
--
-- Expand: colunas nuláveis (ou com padrão) e índices novos. Nada existente depende delas.

ALTER TABLE `processo_citado` ADD `descricao` text;
ALTER TABLE `processo_citado` ADD `situacao` text DEFAULT 'pendente' NOT NULL;
ALTER TABLE `processo_citado` ADD `tentado_em` text;
CREATE UNIQUE INDEX `processo_citado_analise_numero_uq` ON `processo_citado` (`analise_id`,`numero_cnj`);

ALTER TABLE `imovel` ADD `geo_fonte` text;
ALTER TABLE `imovel` ADD `geo_fallback_em` text;
CREATE INDEX `imovel_geo_fallback_em_idx` ON `imovel` (`geo_fallback_em`);
