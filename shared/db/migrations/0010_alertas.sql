-- 0010_alertas (preparo da fatia 5; pedido #82).
--
-- `alerta_item`: um imóvel que um usuário deve receber (ou já recebeu) num alerta ou resumo por
-- e-mail (notificacoes.md §2). A PK (usuario_id, imovel_id, motivo, referencia) é a chave de
-- idempotência `usuario:imovel:motivo` da spec: o mesmo imóvel nunca vai duas vezes pelo mesmo
-- motivo (`referencia` distingue repetições legítimas, ex.: cada queda de preço de um favorito).
-- `chave_mensagem` nulo = pendente; preenchido = já agrupado na mensagem com essa
-- `notificacao.chave_idempotencia` (reprocessar a fila devolve os mesmos itens, sem duplicar).
--
-- Expand: tabela nova; nada existente depende dela.

CREATE TABLE `alerta_item` (
	`usuario_id` text NOT NULL,
	`imovel_id` text NOT NULL,
	`motivo` text NOT NULL,
	`referencia` text DEFAULT '' NOT NULL,
	`perfil_id` text,
	`registrado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`chave_mensagem` text,
	`agrupado_em` text,
	PRIMARY KEY(`usuario_id`, `imovel_id`, `motivo`, `referencia`),
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`perfil_id`) REFERENCES `perfil_financeiro`(`id`) ON UPDATE no action ON DELETE set null
);
CREATE INDEX `alerta_item_pendente_idx` ON `alerta_item` (`usuario_id`,`registrado_em`) WHERE chave_mensagem is null;
CREATE INDEX `alerta_item_mensagem_idx` ON `alerta_item` (`chave_mensagem`);
