-- 0009_chat_da_analise (preparo da fatia 4; pedido #78).
--
-- `chat_mensagem.analise_id`: a conversa do F14 sobre um edital enviado (F8) é por análise de
-- upload do próprio usuário (`POST /api/analises/:id/chat`), não por documento: uma análise pode ter
-- mais de um documento, e o mesmo PDF reenviado reaproveita o documento. Apagar a análise (fim da
-- retenção de 90 dias ou exclusão da conta) apaga a conversa. A conversa sobre um imóvel do catálogo
-- continua por `imovel_id`. `documento_id` deixa de ser usado (contract numa migration futura).
--
-- Expand: coluna nulável e índice novo. Nada existente depende dela.

ALTER TABLE `chat_mensagem` ADD `analise_id` text REFERENCES `analise`(`id`) ON DELETE cascade;
CREATE INDEX `chat_mensagem_usuario_analise_idx` ON `chat_mensagem` (`usuario_id`,`analise_id`);
