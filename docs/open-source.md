# Open source aproveitável (varredura de 11/12/2026)

Três pesquisas: imóveis e leilões, IA de documentos e jurídico, infraestrutura e mapas. As estrelas, a atividade e as
licenças foram conferidas na API do GitHub quando possível; o que não foi confirmado está marcado com ⚠️. As decisões
de adoção ficam no PRD (seção 11).

## Regras de licença (valem para todo o repo)
- **Pode copiar código** (mantendo o aviso de licença): MIT, ISC, BSD, Apache-2.0.
- **Só a ideia, nunca o código:** repositório **sem licença**, que é "todos os direitos reservados". A maioria dos
  scrapers brasileiros de leilão está nesse caso.
- **Proibido em produção:** AGPL e GPL. Exemplos encontrados:
  - MuPDF/mupdf-js (AGPL)
  - Scribe.js (AGPL)
  - código oficial do GeoSampa `geoinfo-smdu/*` (GPL-3.0); os **dados** podem ser usados
  - maia-andre/certidoes-do-fornecedor (AGPL)
  - Marker (GPL, e os pesos restringem uso comercial)
- **Dados ODbL** (ITBI de Recife, OSM): uso interno livre. Dado derivado publicado precisa manter a licença.

## Catálogo por área

### Coleta e leilões
| Projeto | Licença | Uso |
|---|---|---|
| [DouglasFantoni/scrapper-imoveis](https://github.com/DouglasFantoni/scrapper-imoveis) | Sem licença | Ideia: parsers de Lance Judicial e Zuk, alerta pelo Telegram |
| [LuizFelipe1989/leiloes-imoveis](https://github.com/LuizFelipe1989/leiloes-imoveis) | Sem licença | Ideia: premissas da calculadora (5% comissão, 3% ITBI, 1,5% cartório, 6% corretagem, 15% IR); confirma que a página da Caixa exige navegador com janela visível |
| [Junielton-lara/radar-leilao](https://github.com/Junielton-lara/radar-leilao) | Sem licença | Ideia: radar MapLibre com cluster, "verificação determinística" da saída da IA |
| Atores pagos no Apify (Caixa, Bradesco, leilaoimovel) | Comercial | Sinal de demanda para as próximas fontes |

### Valor de mercado e dados
| Projeto | Licença | Uso |
|---|---|---|
| [rafaelgfig/observatorio](https://github.com/rafaelgfig/observatorio) | **MIT** | **Alto.** ITBI-SP geocodificado pelo cadastro de lotes do GeoSampa, R$/m² mediano por distrito, marcação de valores declarados atípicos |
| [abenvenho/avm-didatico-ibape](https://github.com/abenvenho/avm-didatico-ibape) | Sem licença | Método (NBR 14653-2, intervalo conformal, comparáveis) para um AVM futuro |
| ITBI de Recife (dados.recife.pe.gov.br) | ODbL | Expansão do AVM fora de SP (M2) |
| [geobr](https://github.com/ipeaGIT/geobr), censobr, aopdata (IPEA) | MIT / ⚠️ "other" | Malhas de bairros e setores, renda e acesso a oportunidades |
| [geocodebr](https://github.com/ipeaGIT/geocodebr) + CNEFE 2022 (IBGE) | MIT / dado público | Geocodificação com coordenada coletada em campo, sem custo por chamada (lote offline) |
| WFS do GeoSampa | Dados públicos | Alagamento, zoneamento, distritos |

### Documentos, IA e jurídico
| Projeto | Licença | Uso |
|---|---|---|
| [Citations API da Anthropic](https://platform.claude.com/docs/en/build-with-claude/citations) | API | `cited_text` garantido no documento, de graça na saída, funciona com cache e batch. **Não funciona junto com structured outputs** |
| [unpdf](https://github.com/unjs/unpdf) | MIT | Texto por página dentro do Worker |
| Workers AI `toMarkdown` | Serviço da Cloudflare | Fallback de conversão de PDF, sem custo para PDF |
| [approx-string-match](https://www.npmjs.com/package/approx-string-match) | MIT | Busca aproximada de trecho (Myers) para verificar citações |
| [brazilian-utils/javascript](https://github.com/brazilian-utils/javascript) | MIT | Validar CPF/CNPJ (inclusive o alfanumérico) antes de mascarar |
| [tarja](https://pypi.org/project/tarja/) (+ plugin Presidio) | Apache-2.0 | Referência de regex (inclusive `BR_MATRICULA_IMOVEL`) e auditoria offline da máscara |
| [neimaciel/imobiliario-diligence](https://github.com/neimaciel/imobiliario-diligence) | MIT | Checklist de due diligence (cadeia dominial, ônus, go/no-go) para o prompt de matrícula |
| [Docling](https://github.com/docling-project/docling) | MIT | Converter PDFs offline para montar o gold set |
| [evalite](https://github.com/mattpocock/evalite) | MIT | Evals em TS sobre Vitest |
| API pública DataJud + [skills-datajud-djen](https://github.com/rvsanches/skills-datajud-djen) | Pública / MIT | Andamento dos processos citados no edital (não busca por CPF) |
| LangExtract (Google) e portas TS | Apache-2.0 ⚠️ | Só a técnica de alinhar cada extração ao texto |

Não existe dataset aberto de editais ou matrículas: o nosso gold set é um ativo próprio.

### Infraestrutura, mapas e interface
| Projeto | Licença | Uso |
|---|---|---|
| MapLibre GL JS + react-map-gl + supercluster | BSD-3 / MIT / ISC | Mapa com clusters |
| [Protomaps / PMTiles no R2](https://docs.protomaps.com/deploy/cloudflare) | BSD-3 | Tiles do Brasil servidos do R2, sem custo de egress nem dependência externa |
| OpenFreeMap | MIT, dados OSM | Tiles públicos sem chave (sem SLA) |
| FTS5 do D1 (`unicode61 remove_diacritics 2`) | Nativo | Busca textual; suporte confirmado |
| Geohash ([ngeohash](https://www.npmjs.com/package/ngeohash)) | MIT | Índice geográfico no D1 (R*Tree no D1 não confirmado) |
| [lmammino/financial](https://github.com/lmammino/financial) | MIT, TS | pmt, irr, npv; SAC é código próprio |
| febraban-bank-holidays / brazil-holiday-calendar | ⚠️ | Prazos em dias úteis |
| [Serwist](https://serwist.pages.dev) | MIT | PWA (testar com Next 16 + OpenNext ⚠️) |
| react-email | MIT | Templates de e-mail enviados pela MillionSend |
| shadcn-admin (satnaing) | MIT ⚠️ | Base do painel interno |
| PostHog Cloud / Umami / OpenPanel (AGPL) | MIT core / MIT / AGPL | Analytics de produto |
| Cloudflare Flagship | Serviço (beta) | Feature flags nativas do Workers |
| [zpg6/better-auth-cloudflare](https://github.com/zpg6/better-auth-cloudflare) | ⚠️ | Referência para conferir Better Auth + D1 + OpenNext |
