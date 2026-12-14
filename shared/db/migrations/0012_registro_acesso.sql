-- 0012_registro_acesso (fatia 7; decisão do fundador de 14/12/2026, pedido #86 b).
--
-- Registro de acesso do Marco Civil da Internet (art. 15): IP, data e hora de cada entrada (sessão
-- criada), guardados por 6 meses e apagados na manutenção das 03:00. Fica mesmo depois de a conta ser
-- apagada (obrigação legal, LGPD art. 16, I): `usuario_id` sem chave estrangeira.
--
-- Expand: tabela nova; nada existente depende dela.

CREATE TABLE `registro_acesso` (
	`id` text PRIMARY KEY NOT NULL,
	`usuario_id` text NOT NULL,
	`ip` text,
	`criado_em` text NOT NULL
);
CREATE INDEX `registro_acesso_criado_idx` ON `registro_acesso` (`criado_em`);
