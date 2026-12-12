-- 0005_documentos_e_ia: o que as frentes da fatia 2 (Documentos e IA) precisam e o esquema não tinha
-- (preparo serial da fatia 2; contratos.md §4).
--
-- - `imovel.analise_pedida_em` / `analise_pedida_documentos`: a fila `documentos` (A2) enfileira a
--   `analise` uma vez por conjunto de documentos do imóvel (coleta.md §6). A marca é atômica
--   (`marcarAnalisePedida` em shared/db/analises.ts): mensagem repetida não enfileira de novo, e um
--   documento novo (ex.: edital associado depois) pede outra análise.
-- - `analise.erro` / `concluida_em`: por que a análise falhou (fila do painel, I3) e quando terminou
--   (selo "analisado em" da ficha, I2).
-- - `lote_analise.etapa` / `criado_em` / `erro`: a Batch API roda em duas etapas (extração com Haiku;
--   riscos e resumo com Sonnet), cada lote é de uma etapa (B5).
-- - `campo_revisao.criado_em` (ordem da fila do especialista), índice por análise e um índice único
--   parcial que impede duas revisões abertas do mesmo campo (a fila `analise` repete mensagens).
-- - `custo_ia`: uma linha por chamada de IA (analise.md §8: custo por dia e por imóvel, alerta de
--   `custo_ia_alerta_usd_dia`). Sem dado pessoal.
--
-- Expand: só colunas nuláveis (ou com default constante) e tabela nova. Nada existente lê delas.

ALTER TABLE `imovel` ADD `analise_pedida_em` text;
ALTER TABLE `imovel` ADD `analise_pedida_documentos` text;

ALTER TABLE `analise` ADD `erro` text;
ALTER TABLE `analise` ADD `concluida_em` text;
UPDATE `analise` SET `concluida_em` = `criada_em` WHERE `status` = 'concluida' AND `concluida_em` IS NULL;

ALTER TABLE `lote_analise` ADD `etapa` text DEFAULT 'extracao' NOT NULL;
ALTER TABLE `lote_analise` ADD `criado_em` text;
ALTER TABLE `lote_analise` ADD `erro` text;

ALTER TABLE `campo_revisao` ADD `criado_em` text;
CREATE INDEX `campo_revisao_analise_idx` ON `campo_revisao` (`analise_id`);
CREATE UNIQUE INDEX `campo_revisao_aberta_uq` ON `campo_revisao` (`analise_id`, `campo`) WHERE revisado_em is null;

CREATE TABLE `custo_ia` (
	`id` text PRIMARY KEY NOT NULL,
	`em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`provedor` text NOT NULL,
	`modelo` text NOT NULL,
	`operacao` text NOT NULL,
	`analise_id` text,
	`imovel_id` text,
	`lote` integer DEFAULT false NOT NULL,
	`tokens_entrada` integer DEFAULT 0 NOT NULL,
	`tokens_saida` integer DEFAULT 0 NOT NULL,
	`tokens_em_cache` integer DEFAULT 0 NOT NULL,
	`custo_usd` real NOT NULL,
	FOREIGN KEY (`analise_id`) REFERENCES `analise`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE set null
);

CREATE INDEX `custo_ia_em_idx` ON `custo_ia` (`em`);
CREATE INDEX `custo_ia_imovel_idx` ON `custo_ia` (`imovel_id`);
