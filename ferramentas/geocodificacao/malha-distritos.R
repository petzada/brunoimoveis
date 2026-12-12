# Gera shared/coleta/distritos-sao-paulo.json (malha dos 96 distritos do município de São Paulo)
# a partir da malha de distritos do Censo 2022 do IBGE, simplificada a 5 m. Roda só na máquina
# (ferramenta local; o sf é GPL-2 | MIT e não vai para produção: só o JSON gerado vai).
#
# Dado bruto (fora do git, D38): baixe e descompacte em $DADOS_LOCAIS/distritos-sp/ibge-2022/
#   https://geoftp.ibge.gov.br/organizacao_do_territorio/malhas_territoriais/
#     malhas_de_setores_censitarios__divisoes_intramunicipais/censo_2022/distritos/shp/UF/SP_distritos_CD2022.zip
# Uso (da raiz do repositório):
#   Rscript ferramentas/geocodificacao/malha-distritos.R [pasta-dados-locais]
suppressPackageStartupMessages({
  library(sf)
  library(jsonlite)
})

args <- commandArgs(trailingOnly = TRUE)
dados_locais <- if (length(args) >= 1) args[[1]] else Sys.getenv("DADOS_LOCAIS", ".dados-locais")
origem <- file.path(dados_locais, "distritos-sp", "ibge-2022", "SP_distritos_CD2022.shp")
destino <- file.path("shared", "coleta", "distritos-sao-paulo.json")
if (!file.exists(origem)) stop("malha não encontrada: ", origem)

MUNICIPIO_SAO_PAULO <- "3550308"
TOLERANCIA_M <- 5
CASAS <- 5 # ~1 m

malha <- st_read(origem, quiet = TRUE)
sp <- malha[malha$CD_MUN == MUNICIPIO_SAO_PAULO, ]
if (nrow(sp) != 96) stop("esperava 96 distritos em São Paulo, veio ", nrow(sp))

# Simplifica em metros (SIRGAS 2000 / UTM 23S) e volta para graus (SIRGAS 2000 ≈ WGS 84).
sp <- st_transform(st_simplify(st_transform(sp, 31983), dTolerance = TOLERANCIA_M,
                               preserveTopology = TRUE), 4674)
sp <- st_cast(sp, "MULTIPOLYGON")

anel <- function(m) unname(lapply(seq_len(nrow(m)), function(i) round(m[i, 1:2], CASAS)))
distritos <- lapply(seq_len(nrow(sp)), function(i) {
  geometria <- st_geometry(sp)[[i]]
  caixa <- st_bbox(geometria)
  list(
    codigo = as.character(sp$CD_DIST[[i]]),
    nome = enc2utf8(as.character(sp$NM_DIST[[i]])),
    caixa = round(unname(as.numeric(caixa[c("xmin", "ymin", "xmax", "ymax")])), CASAS),
    poligonos = lapply(geometria, function(poligono) lapply(poligono, anel))
  )
})
distritos <- distritos[order(sapply(distritos, `[[`, "codigo"))]

saida <- list(
  fonte = "IBGE, malha de distritos do Censo 2022 (SP_distritos_CD2022), simplificada a 5 m",
  municipio = "SAO PAULO",
  distritos = distritos
)
writeLines(toJSON(saida, auto_unbox = TRUE, digits = NA), destino, useBytes = TRUE)
cat("gravado", destino, "com", length(distritos), "distritos\n")
