-- Revisão das premissas decididas em 14/12/2026 (docs/perguntas-bruno.md; pedidos #28, #45, #76, #90).
-- Só troca o que ainda está no valor da 0002: edição feita pelo painel fica.
update premissa set valor = '1000000', descricao = 'Advogado e custas da desocupação', fonte = 'Decisão do fundador (14/12/2026, perguntas-bruno.md item 11)', atualizado_por = 'migration 0013' where chave = 'desocupacao_custo' and valor = '1500000';
update premissa set valor = '6', descricao = 'Meses até a desocupação', fonte = 'Decisão do fundador (14/12/2026); a Lei 9.514 dá 60 dias, com ação passa de meses', atualizado_por = 'migration 0013' where chave = 'desocupacao_meses' and valor = '8';
update premissa set valor = '0.66', descricao = 'Área privativa ÷ área total (a do IPTU é bruta, como a total)', fonte = '688 apartamentos da capital no CSV da Caixa de 11/12/2026 (p10 0,51; p90 0,78)', atualizado_por = 'migration 0013' where chave = 'fator_area_privativa' and valor = '1';
