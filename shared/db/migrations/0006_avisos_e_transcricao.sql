-- 0006_avisos_e_transcricao (integração da fatia 2; pedidos #54 e #55).
--
-- - `analise.paginas_sem_texto` (json `PaginasSemTexto[]`, contratos.md §2): páginas escaneadas que
--   ficaram sem texto porque a transcrição por LLM está desligada. A ficha avisa à parte, fora do
--   resumo. Nulo = todas as páginas foram lidas (análises antigas também ficam nulas).
-- - Semente da flag `transcricao_llm`, DESLIGADA: a transcrição manda a imagem da página sem máscara
--   (pedido #52, aguardando o fundador). `insert or ignore`: não muda o valor se o fundador já ligou.
--
-- Expand: coluna nulável nova e uma linha de semente. Nada existente depende delas.

ALTER TABLE `analise` ADD `paginas_sem_texto` text;

insert or ignore into flag (chave, ligada) values ('transcricao_llm', 0);
