-- 0008_geo_em (integração da fatia 3; pedido #71 a).
--
-- `imovel.geo_em`: quando a coordenada atual foi gravada (lote offline `geocodebr` ou fallback
-- `opencage`). O lote offline grava pelo `wrangler d1 execute` e não alcança a fila: a rotina das
-- 05:00 do módulo `coleta` enfileira `compatibilidade` dos imóveis com `geo_fonte = 'geocodebr'` e
-- `geo_em` na janela desde a rotina anterior (o distrito muda o valor de mercado).
--
-- Expand: coluna nulável e índice novo. Nada existente depende dela.

ALTER TABLE `imovel` ADD `geo_em` text;
CREATE INDEX `imovel_geo_em_idx` ON `imovel` (`geo_em`);
