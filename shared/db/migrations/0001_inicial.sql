-- 0001_inicial: todas as tabelas de contratos.md §4 (T0).
-- Gerada a partir de `shared/db/schema.ts` (`pnpm db:sql`) e revisada à mão. `schema.test.ts` confere
-- que o esquema do Drizzle e o banco migrado batem. Próximas mudanças: expand/contract.
-- Datas em texto ISO 8601 UTC; dinheiro em centavos; frações em real.

CREATE TABLE `ajuste_usuario` (
	`usuario_id` text NOT NULL,
	`imovel_id` text NOT NULL,
	`chave` text NOT NULL,
	`valor` text NOT NULL,
	`em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`usuario_id`, `imovel_id`, `chave`),
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE `aluguel_m2` (
	`municipio` text NOT NULL,
	`uf` text NOT NULL,
	`dormitorios` integer DEFAULT 0 NOT NULL,
	`centavos_m2` integer NOT NULL,
	`referencia` text NOT NULL,
	PRIMARY KEY(`municipio`, `uf`, `dormitorios`, `referencia`)
);

CREATE TABLE `analise` (
	`id` text PRIMARY KEY NOT NULL,
	`imovel_id` text,
	`usuario_id` text,
	`documento_ids` text DEFAULT '[]' NOT NULL,
	`campos` text,
	`riscos` text,
	`resumo` text,
	`versao_prompt` text NOT NULL,
	`modelos` text DEFAULT '[]' NOT NULL,
	`custo_usd` real DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'pendente' NOT NULL,
	`lote_id` text,
	`criada_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `analise_imovel_idx` ON `analise` (`imovel_id`);
CREATE INDEX `analise_status_idx` ON `analise` (`status`);
CREATE TABLE `assinatura` (
	`id` text PRIMARY KEY NOT NULL,
	`usuario_id` text NOT NULL,
	`plano` text NOT NULL,
	`estado` text NOT NULL,
	`meio` text NOT NULL,
	`provedor` text,
	`ciclo` text DEFAULT 'mensal' NOT NULL,
	`preco_centavos` integer NOT NULL,
	`id_do_cliente_no_provedor` text,
	`id_no_provedor` text,
	`iniciada_em` text,
	`periodo_ate` text,
	`proxima_cobranca_em` text,
	`cancelada_em` text,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`atualizado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE UNIQUE INDEX `assinatura_usuario_uq` ON `assinatura` (`usuario_id`);
CREATE INDEX `assinatura_estado_idx` ON `assinatura` (`estado`,`periodo_ate`);
CREATE TABLE `campo_revisao` (
	`id` text PRIMARY KEY NOT NULL,
	`analise_id` text NOT NULL,
	`campo` text NOT NULL,
	`motivo` text NOT NULL,
	`valor_sugerido` text,
	`valor_corrigido` text,
	`revisado_por` text,
	`revisado_em` text,
	FOREIGN KEY (`analise_id`) REFERENCES `analise`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `campo_revisao_pendente_idx` ON `campo_revisao` (`revisado_em`) WHERE revisado_em is null;
CREATE TABLE `chat_mensagem` (
	`id` text PRIMARY KEY NOT NULL,
	`usuario_id` text NOT NULL,
	`imovel_id` text,
	`documento_id` text,
	`papel` text NOT NULL,
	`texto` text NOT NULL,
	`citacoes` text DEFAULT '[]' NOT NULL,
	`tokens_entrada` integer,
	`tokens_saida` integer,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`documento_id`) REFERENCES `documento`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `chat_mensagem_usuario_imovel_idx` ON `chat_mensagem` (`usuario_id`,`imovel_id`);
CREATE TABLE `compatibilidade` (
	`perfil_id` text NOT NULL,
	`imovel_id` text NOT NULL,
	`resultado` text NOT NULL,
	`nota` real NOT NULL,
	`motivos` text NOT NULL,
	`financeiro` text NOT NULL,
	`calculada_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`perfil_id`, `imovel_id`),
	FOREIGN KEY (`perfil_id`) REFERENCES `perfil_financeiro`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `compatibilidade_perfil_resultado_nota_idx` ON `compatibilidade` (`perfil_id`,`resultado`,`nota`);
CREATE TABLE `conta` (
	`id` text PRIMARY KEY NOT NULL,
	`usuario_id` text NOT NULL,
	`id_no_provedor` text NOT NULL,
	`provedor` text NOT NULL,
	`token_acesso` text,
	`token_renovacao` text,
	`token_id` text,
	`token_acesso_expira_em` text,
	`token_renovacao_expira_em` text,
	`escopo` text,
	`senha` text,
	`criado_em` text NOT NULL,
	`atualizado_em` text NOT NULL,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `conta_usuario_idx` ON `conta` (`usuario_id`);
CREATE TABLE `convite` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text,
	`whatsapp` text,
	`criado_por` text,
	`usado_por` text,
	`usado_em` text,
	`expira_em` text,
	FOREIGN KEY (`usado_por`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE set null
);

CREATE UNIQUE INDEX `convite_email_uq` ON `convite` (`email`);
CREATE UNIQUE INDEX `convite_whatsapp_uq` ON `convite` (`whatsapp`);
CREATE TABLE `cota_uso` (
	`usuario_id` text NOT NULL,
	`recurso` text NOT NULL,
	`periodo` text NOT NULL,
	`usados` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`usuario_id`, `recurso`, `periodo`),
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE `documento` (
	`id` text PRIMARY KEY NOT NULL,
	`usuario_id` text,
	`tipo` text NOT NULL,
	`origem` text NOT NULL,
	`url_origem` text,
	`sha256` text NOT NULL,
	`r2_key` text NOT NULL,
	`paginas` integer,
	`paginas_escaneadas` integer,
	`texto_r2_key` text,
	`texto_status` text DEFAULT 'pendente' NOT NULL,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`apagar_em` text,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE UNIQUE INDEX `documento_sha256_uq` ON `documento` (`sha256`);
CREATE TABLE `edital_caixa` (
	`numero` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`documento_id` text,
	`leiloeiro` text,
	`site_leiloeiro` text,
	`data_leilao_1` text,
	`data_leilao_2` text,
	`ids_imoveis` text DEFAULT '[]' NOT NULL,
	`indexado_em` text
);

CREATE TABLE `enriquecimento` (
	`imovel_id` text PRIMARY KEY NOT NULL,
	`alagamento_dist_m` real,
	`score_localizacao` real,
	`detalhes` text DEFAULT '{}' NOT NULL,
	`calculado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE `favorito` (
	`usuario_id` text NOT NULL,
	`imovel_id` text NOT NULL,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	PRIMARY KEY(`usuario_id`, `imovel_id`),
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE TABLE `flag` (
	`chave` text PRIMARY KEY NOT NULL,
	`ligada` integer DEFAULT false NOT NULL,
	`escopo` text,
	`atualizado_por` text,
	`atualizado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);

CREATE TABLE `fonte` (
	`id` text PRIMARY KEY NOT NULL,
	`nome` text NOT NULL,
	`ativa` integer DEFAULT false NOT NULL,
	`robots_ok` integer DEFAULT false NOT NULL,
	`tos_revisado_em` text,
	`ultima_coleta_em` text,
	`ultima_coleta_itens` integer,
	`ultima_coleta_erro` text
);

CREATE TABLE `glossario` (
	`chave` text PRIMARY KEY NOT NULL,
	`termo` text NOT NULL,
	`curto` text NOT NULL,
	`longo_md` text,
	`publicado` integer DEFAULT false NOT NULL
);

CREATE TABLE `imovel` (
	`id` text PRIMARY KEY NOT NULL,
	`fonte_id` text NOT NULL,
	`chave_fonte` text NOT NULL,
	`natureza` text DEFAULT 'desconhecida' NOT NULL,
	`modalidade` text NOT NULL,
	`status` text DEFAULT 'ativo' NOT NULL,
	`uf` text NOT NULL,
	`cidade` text NOT NULL,
	`bairro` text,
	`distrito` text,
	`endereco` text,
	`endereco_normalizado` text,
	`cep` text,
	`lat` real,
	`lng` real,
	`geo_precisao` text,
	`geohash6` text,
	`tipo` text NOT NULL,
	`area_privativa_m2` real,
	`area_total_m2` real,
	`quartos` integer,
	`vagas` integer,
	`preco_centavos` integer,
	`avaliacao_centavos` integer,
	`desconto` real,
	`aceita_financiamento` integer,
	`data_leilao_1` text,
	`data_leilao_2` text,
	`comitente` text,
	`leiloeiro` text,
	`link_oficial` text NOT NULL,
	`edital_id` text,
	`analise_id` text,
	`visto_primeiro_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`visto_ultimo_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`hash_conteudo` text,
	FOREIGN KEY (`fonte_id`) REFERENCES `fonte`(`id`) ON UPDATE no action ON DELETE no action
);

CREATE UNIQUE INDEX `imovel_fonte_chave_uq` ON `imovel` (`fonte_id`,`chave_fonte`);
CREATE INDEX `imovel_uf_cidade_status_idx` ON `imovel` (`uf`,`cidade`,`status`);
CREATE INDEX `imovel_geohash6_idx` ON `imovel` (`geohash6`);
CREATE INDEX `imovel_status_modalidade_idx` ON `imovel` (`status`,`modalidade`);
CREATE TABLE `imovel_documento` (
	`imovel_id` text NOT NULL,
	`documento_id` text NOT NULL,
	`papel` text NOT NULL,
	PRIMARY KEY(`imovel_id`, `documento_id`),
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`documento_id`) REFERENCES `documento`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `imovel_documento_documento_idx` ON `imovel_documento` (`documento_id`);
CREATE TABLE `imovel_evento` (
	`id` text PRIMARY KEY NOT NULL,
	`imovel_id` text NOT NULL,
	`tipo` text NOT NULL,
	`antes` text,
	`depois` text,
	`em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `imovel_evento_imovel_em_idx` ON `imovel_evento` (`imovel_id`,`em`);
CREATE TABLE `imovel_foto` (
	`id` text PRIMARY KEY NOT NULL,
	`imovel_id` text NOT NULL,
	`r2_key` text,
	`url_origem` text NOT NULL,
	`credito` text,
	`ordem` integer DEFAULT 0 NOT NULL,
	`apagar_em` text,
	FOREIGN KEY (`imovel_id`) REFERENCES `imovel`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `imovel_foto_imovel_idx` ON `imovel_foto` (`imovel_id`);
CREATE TABLE `lead` (
	`id` text PRIMARY KEY NOT NULL,
	`origem` text NOT NULL,
	`nome` text,
	`whatsapp` text,
	`email` text,
	`optin_em` text,
	`validado_em` text,
	`usuario_id` text,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE set null
);

CREATE UNIQUE INDEX `lead_whatsapp_uq` ON `lead` (`whatsapp`);
CREATE TABLE `lista_espera` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`aceite_versao` text NOT NULL,
	`aceite_em` text NOT NULL,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`convidado_em` text
);

CREATE UNIQUE INDEX `lista_espera_email_uq` ON `lista_espera` (`email`);
CREATE TABLE `lote_analise` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_id_anthropic` text,
	`status` text DEFAULT 'montando' NOT NULL,
	`itens` text DEFAULT '[]' NOT NULL,
	`enviado_em` text,
	`concluido_em` text,
	`custo_usd` real
);

CREATE INDEX `lote_analise_status_idx` ON `lote_analise` (`status`);
CREATE TABLE `mensagem_morta` (
	`id` text PRIMARY KEY NOT NULL,
	`fila` text NOT NULL,
	`corpo` text,
	`tentativas` integer NOT NULL,
	`erro` text,
	`recebida_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`resolvida_em` text
);

CREATE INDEX `mensagem_morta_pendente_idx` ON `mensagem_morta` (`resolvida_em`,`recebida_em`);
CREATE TABLE `notificacao` (
	`id` text PRIMARY KEY NOT NULL,
	`destino_tipo` text NOT NULL,
	`destino_id` text NOT NULL,
	`canal` text NOT NULL,
	`modelo` text NOT NULL,
	`chave_idempotencia` text NOT NULL,
	`status` text DEFAULT 'pendente' NOT NULL,
	`enviado_em` text,
	`erro` text
);

CREATE UNIQUE INDEX `notificacao_chave_uq` ON `notificacao` (`chave_idempotencia`);
CREATE TABLE `pagamento` (
	`id` text PRIMARY KEY NOT NULL,
	`usuario_id` text NOT NULL,
	`assinatura_id` text,
	`estado` text NOT NULL,
	`meio` text NOT NULL,
	`provedor` text NOT NULL,
	`valor_centavos` integer NOT NULL,
	`id_no_provedor` text,
	`pago_em` text,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`assinatura_id`) REFERENCES `assinatura`(`id`) ON UPDATE no action ON DELETE set null
);

CREATE INDEX `pagamento_usuario_idx` ON `pagamento` (`usuario_id`);
CREATE UNIQUE INDEX `pagamento_provedor_uq` ON `pagamento` (`provedor`,`id_no_provedor`);
CREATE TABLE `perfil_financeiro` (
	`id` text PRIMARY KEY NOT NULL,
	`usuario_id` text NOT NULL,
	`nome` text NOT NULL,
	`dados_cifrados` text NOT NULL,
	`objetivo` text NOT NULL,
	`cidades` text NOT NULL,
	`tipos` text NOT NULL,
	`aceita_ocupado` integer DEFAULT false NOT NULL,
	`aceita_reforma` text DEFAULT 'leve' NOT NULL,
	`margem_alvo` real NOT NULL,
	`yield_alvo` real,
	`criado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `perfil_financeiro_usuario_idx` ON `perfil_financeiro` (`usuario_id`);
CREATE TABLE `preco_m2` (
	`id` text PRIMARY KEY NOT NULL,
	`municipio` text NOT NULL,
	`distrito` text DEFAULT '' NOT NULL,
	`tipo` text NOT NULL,
	`natureza` text NOT NULL,
	`mediana_centavos_m2` integer NOT NULL,
	`n` integer NOT NULL,
	`periodo_inicio` text NOT NULL,
	`periodo_fim` text NOT NULL,
	`fonte` text NOT NULL
);

CREATE UNIQUE INDEX `preco_m2_uq` ON `preco_m2` (`municipio`,`distrito`,`tipo`,`natureza`,`periodo_fim`);
CREATE TABLE `preferencia_notificacao` (
	`usuario_id` text PRIMARY KEY NOT NULL,
	`email_ligado` integer DEFAULT true NOT NULL,
	`whatsapp_ligado` integer DEFAULT false NOT NULL,
	`frequencia` text DEFAULT 'diario' NOT NULL,
	`whatsapp_e164` text,
	`optin_whatsapp_em` text,
	`descadastro_token` text NOT NULL,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE UNIQUE INDEX `preferencia_notificacao_token_uq` ON `preferencia_notificacao` (`descadastro_token`);
CREATE TABLE `premissa` (
	`chave` text PRIMARY KEY NOT NULL,
	`valor` text NOT NULL,
	`descricao` text NOT NULL,
	`fonte` text NOT NULL,
	`atualizado_por` text,
	`atualizado_em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);

CREATE TABLE `processo_citado` (
	`id` text PRIMARY KEY NOT NULL,
	`analise_id` text NOT NULL,
	`numero_cnj` text NOT NULL,
	`tribunal` text,
	`classe` text,
	`ultimo_movimento` text,
	`ultimo_movimento_em` text,
	`consultado_em` text,
	FOREIGN KEY (`analise_id`) REFERENCES `analise`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `processo_citado_analise_idx` ON `processo_citado` (`analise_id`);
CREATE TABLE `rastreio_evento` (
	`id` text PRIMARY KEY NOT NULL,
	`usuario_id` text,
	`nome` text NOT NULL,
	`props` text DEFAULT '{}' NOT NULL,
	`em` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE INDEX `rastreio_evento_nome_em_idx` ON `rastreio_evento` (`nome`,`em`);
CREATE TABLE `regra_modalidade` (
	`modalidade` text PRIMARY KEY NOT NULL,
	`texto_md` text NOT NULL,
	`citacao_fonte` text,
	`revisado_por` text,
	`revisado_em` text
);

CREATE TABLE `sessao` (
	`id` text PRIMARY KEY NOT NULL,
	`usuario_id` text NOT NULL,
	`token` text NOT NULL,
	`expira_em` text NOT NULL,
	`ip` text,
	`agente_usuario` text,
	`criado_em` text NOT NULL,
	`atualizado_em` text NOT NULL,
	FOREIGN KEY (`usuario_id`) REFERENCES `usuario`(`id`) ON UPDATE no action ON DELETE cascade
);

CREATE UNIQUE INDEX `sessao_token_uq` ON `sessao` (`token`);
CREATE INDEX `sessao_usuario_idx` ON `sessao` (`usuario_id`);
CREATE TABLE `usuario` (
	`id` text PRIMARY KEY NOT NULL,
	`nome` text NOT NULL,
	`email` text NOT NULL,
	`email_verificado` integer DEFAULT false NOT NULL,
	`imagem` text,
	`papel` text DEFAULT 'usuario' NOT NULL,
	`apagar_em` text,
	`criado_em` text NOT NULL,
	`atualizado_em` text NOT NULL
);

CREATE UNIQUE INDEX `usuario_email_uq` ON `usuario` (`email`);
CREATE TABLE `verificacao` (
	`id` text PRIMARY KEY NOT NULL,
	`identificador` text NOT NULL,
	`valor` text NOT NULL,
	`expira_em` text NOT NULL,
	`criado_em` text NOT NULL,
	`atualizado_em` text NOT NULL
);

CREATE INDEX `verificacao_identificador_idx` ON `verificacao` (`identificador`);
-- Busca textual (contratos.md §4): FTS5 fora do Drizzle. A frente A mantém as linhas (uma por
-- imóvel, `imovel_id` sem índice) ao gravar `imovel`.
CREATE VIRTUAL TABLE `imovel_fts` USING fts5(
	`imovel_id` UNINDEXED,
	`endereco`,
	`bairro`,
	`cidade`,
	`descricao`,
	tokenize = 'unicode61 remove_diacritics 2'
);
