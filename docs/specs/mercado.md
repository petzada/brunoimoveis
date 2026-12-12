# Mercado e enriquecimento (frente D — `ferramentas/itbi/**`, `ferramentas/enriquecimento/**`, `shared/mercado/**`, `shared/enriquecimento/**`, `motor/src/enriquecimento/**`)

Base: D8, D32, D41, D43; dados em [../spikes.md](../spikes.md) (S3, S4); referência MIT em
`rafaelgfig/observatorio` ([../open-source.md](../open-source.md)).

## 1. Preço do m² em SP (D41) — script offline mensal
1. Baixar o xlsx do ano corrente (e do anterior, para fechar 12 meses) na página do ITBI-SP.
2. Ler todas as abas mensais e padronizar as 28 colunas.
3. Filtrar:
   - `Natureza` = `1.Compra e venda` (mercado) ou `4.Arrematação` / `17.Resolução da alienação fiduciária`
     (arrematação, D43);
   - proporção transmitida = 100%;
   - uso `APARTAMENTO EM CONDOMÍNIO` → `apartamento`, `RESIDÊNCIA` → `casa`;
   - área construída > 15 m².
4. **Atípicos** (lógica do observatorio): `razão = valor declarado / valor venal de referência proporcional`.
   Descartar razão fora de [0,5; 3,0], depois aparar os percentis 5–95 de R$/m² por distrito e tipo.
5. **Geolocalizar no distrito:** pelo SQL (setor/quadra/lote), usando o cadastro de lotes do GeoSampa (dados públicos)
   → centroide do lote → distrito. Fallback: CEP → distrito pela base do CNEFE.
6. Agregar por (`distrito`, `tipo`, `natureza`), nos últimos 12 meses: mediana de R$/m² e `n`. Com `n < 10`, juntar
   com os distritos vizinhos da mesma subprefeitura; ainda abaixo de 10 → sem dado (a ficha usa a avaliação, com aviso).
7. **Correção de área:** a área do IPTU é bruta e a da Caixa é privativa ou total. Aplicar o fator
   `fator_area_privativa` (premissa, padrão 1,0 até a calibração com 50 imóveis em que as duas áreas são conhecidas).
8. Exportar SQL de upsert para `preco_m2` e aplicar no D1 (wrangler).
- Linguagem: Python (pandas, openpyxl) ou R. Roda localmente até o repositório remoto existir; depois, no GitHub
  Actions mensal (`mercado.yml`).

## 2. Aluguel (D32)
- Mensal: baixar `fipezap-serieshistoricas.xlsx`, ler a aba de locação residencial, pegar o R$/m² mais recente por
  cidade (e por dormitórios quando houver) → `aluguel_m2`.
- Não redistribuir a série: a ficha mostra só o número usado, com o crédito "Fonte: Índice FipeZAP (mês/ano)".

## 3. Processos citados (DataJud, D43, M0)
- Fila `enriquecer`: para cada `processos_citados` com número no padrão CNJ (`NNNNNNN-DD.AAAA.J.TR.OOOO`), descobrir
  o tribunal pelo segmento `J.TR` e chamar `POST https://api-publica.datajud.cnj.jus.br/api_publica_{tribunal}/_search`
  com a chave pública do CNJ (segredo `DATAJUD_API_KEY`).
- Guardar classe, último movimento e data em `processo_citado`. Revalidar a cada 7 dias enquanto o imóvel estiver ativo.
- Nunca buscar por nome ou CPF.

## 4. Alagamento e localização (D43, M1)
- **Alagamento:** script offline que consulta o WFS do GeoSampa (camada de áreas de alagamento ou pontos de
  alagamento; ⚠️ confirmar o nome da camada) e calcula a distância de cada imóvel geocodificado de SP →
  `enriquecimento.alagamento_dist_m`. A ficha mostra "área com histórico de alagamento a X m" quando a distância for
  menor que 300 m.
- **Score de localização:** script offline com aopdata/censobr (IPEA) por hexágono H3 ou setor censitário → renda
  média e acesso a emprego, saúde e educação → score de 0 a 100 normalizado por município.
  ⚠️ Termos de uso dos dados a confirmar antes de exibir.
- Os dois em `enriquecimento`, atualizados a cada coleta para os imóveis novos.

## 5. Critério de pronto
- `preco_m2` cobre ≥ 90% dos imóveis da Caixa SP em `apartamento` e `casa` com `n ≥ 10`.
- Validação manual: 20 imóveis de SP com o valor de mercado calculado vs a percepção do Bruno (corretor); diferença
  mediana ≤ 15% ou a premissa de área é recalibrada.
- DataJud: 100% dos números CNJ válidos consultados, com o erro tratado (tribunal fora do ar ≠ processo inexistente).
