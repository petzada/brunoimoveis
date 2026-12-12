# Lote offline da geocodificação (coleta.md §7, D40): geocodebr (IPEA, MIT) sobre o CNEFE 2022.
# Chamado por `geocodificar.ts`; não roda sozinho no dia a dia.
#
# Entrada (JSON): [{ id, uf, cidade, logradouro, numero, bairro, cep }]
# Saída (JSON):   [{ id, lat, lon, precisao, tipo_resultado, desvio_metros, cod_setor, empate }]
#
# Na primeira vez o geocodebr baixa o CNEFE padronizado (~1,2 GB, github.com/ipeaGIT/padronizacao_cnefe)
# para a pasta de cache dele (`geocodebr::listar_pasta_cache()`), fora do repositório.
#
# Uso: Rscript geocodebr.R entrada.json saida.json
suppressPackageStartupMessages({
  library(geocodebr)
  library(jsonlite)
})

args <- commandArgs(trailingOnly = TRUE)
if (length(args) != 2) stop("uso: Rscript geocodebr.R entrada.json saida.json")

entrada <- fromJSON(args[[1]], simplifyDataFrame = TRUE)
if (length(entrada) == 0 || nrow(entrada) == 0) {
  writeLines("[]", args[[2]])
  quit(save = "no")
}
for (coluna in c("logradouro", "bairro", "cep")) {
  if (!coluna %in% names(entrada)) entrada[[coluna]] <- NA_character_
  entrada[[coluna]] <- as.character(entrada[[coluna]])
}
if (!"numero" %in% names(entrada)) entrada$numero <- NA_integer_
entrada$numero <- suppressWarnings(as.integer(entrada$numero))

# Campo todo vazio sai da chamada (o padronizador do geocodebr recusa coluna só de NA; a Caixa não
# traz CEP).
tem <- function(coluna) any(!is.na(entrada[[coluna]]) & entrada[[coluna]] != "")
campos <- definir_campos(
  estado = "uf",
  municipio = "cidade",
  logradouro = if (tem("logradouro")) "logradouro" else NULL,
  numero = if (any(!is.na(entrada$numero))) "numero" else NULL,
  cep = if (tem("cep")) "cep" else NULL,
  localidade = if (tem("bairro")) "bairro" else NULL
)

# Um núcleo: a máquina é compartilhada (AGENTS.md regra 8, um job pesado por vez).
resultado <- geocode(
  entrada,
  campos_endereco = campos,
  resultado_completo = TRUE,
  resolver_empates = TRUE,
  verboso = FALSE,
  n_cores = 1
)
resultado <- as.data.frame(resultado)

colunas <- c("id", "lat", "lon", "precisao", "tipo_resultado", "desvio_metros", "cod_setor", "empate")
for (coluna in colunas) if (!coluna %in% names(resultado)) resultado[[coluna]] <- NA
saida <- resultado[, colunas]
saida$cod_setor <- as.character(saida$cod_setor)

writeLines(toJSON(saida, dataframe = "rows", na = "null", digits = NA), args[[2]], useBytes = TRUE)
cat(sprintf("geocodebr: %d endereços, %d com coordenada\n", nrow(entrada), sum(!is.na(saida$lat))))
