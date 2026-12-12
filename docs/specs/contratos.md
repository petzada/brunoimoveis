# Contratos compartilhados

Este documento é a **fonte única** dos tipos, das interfaces, do schema do banco, das filas e das rotas que mais de uma
frente usa. A tarefa serial **T0 (fundação)** do [plano](../plano-mvp.md) transcreve tudo para código em
`shared/contratos/**` e `shared/db/**`. Depois disso, mudar um contrato exige uma tarefa serial (ver
[AGENTS.md](../../AGENTS.md)).

Convenções:
- Nomes em português, `snake_case` no banco e `camelCase` no TypeScript.
- Dinheiro em **centavos** (`integer`), áreas em m² (`real`), percentuais como fração (`0.05` = 5%).
- Datas em ISO 8601 (UTC no banco; exibição em `America/Sao_Paulo`).
- IDs: `text` com prefixo + ULID (`imv_01J…`, `doc_…`, `ana_…`, `usr_…`, `prf_…`).

---

## 1. Estrutura do repositório

```
src/                     Interface Next.js (OpenNext)
  app/(site)/            landing, lista de espera, glossário público, login
  app/(app)/             área logada: onboarding, feed, ficha, upload, favoritos, comparação, conta
  app/interno/           painel interno (fundador, especialista)
  app/api/               rotas HTTP (seção 7)
  componentes/           componentes de UI
  lib/                   utilitários da web (serial)
motor/src/               Worker do motor (cron + consumidor de filas)
  index.ts, registro.ts  entrada e registro de jobs (serial)
  coleta/ analise/ alertas/ mercado/ enriquecimento/   jobs de cada frente
shared/
  contratos/             tipos, Zod schemas e interfaces (serial)
  db/                    schema Drizzle, migrations, camada de dados (serial)
  coleta/ analise/ regras/ mercado/ enriquecimento/ notificacoes/ glossario/
  email/ whatsapp/ pagamento/ assinatura/ cotas/ rastreio/ flags/ auth/ sentry/   (os últimos copiados do Garimpo)
ferramentas/             scripts offline (R/Python): geocodificacao/, itbi/, enriquecimento/
evals/                   gold set (manifesto versionado; PDFs em .dados-locais) e suites evalite
fixtures/                fixtures versionadas: só sintéticas ou anonimizadas (D38)
.dados-locais/           arquivos reais (fora do git)
docs/                    PRD, specs, plano
```

---

## 2. Tipos de domínio (`shared/contratos/dominio.ts`)

```ts
export type Uf = 'SP' | 'RJ' | 'MG' | /* … todas as UFs */ string;

export type FonteId = 'caixa' | 'mega' | 'frazao' | 'upload';

export type Modalidade =
  | 'leilao_sfi'            // Caixa: Leilão SFI - Edital Único
  | 'licitacao_aberta'      // Caixa
  | 'venda_direta_online'   // Caixa
  | 'venda_online'          // Caixa
  | 'leilao_1_praca'        // leiloeiros: 1º leilão (Lei 9.514)
  | 'leilao_2_praca'        // leiloeiros: 2º leilão
  | 'leilao_judicial'       // só via F8
  | 'outra';

export type TipoImovel = 'apartamento' | 'casa' | 'terreno' | 'comercial' | 'rural' | 'outro';

export type StatusImovel = 'ativo' | 'encerrado' | 'suspenso';

/** Saída de um coletor, antes de normalizar. */
export interface ImovelBruto {
  fonte: FonteId;
  chaveFonte: string;            // Caixa: ID de 13 dígitos; Mega: "x132103"; Frazão: "44724"
  uf: Uf; cidade: string; bairro?: string; endereco: string; cep?: string;
  descricao?: string;            // texto livre da fonte
  modalidade: Modalidade;
  precoCentavos?: number;        // lance mínimo atual
  avaliacaoCentavos?: number;
  descontoFracao?: number;
  aceitaFinanciamento?: boolean;
  dataLeilao1?: string; dataLeilao2?: string;
  comitente?: string;            // banco credor
  leiloeiro?: string;
  linkOficial: string;
  documentos: { tipo: TipoDocumento; url: string }[];
  fotos: string[];               // URLs de origem (D11)
  natureza: 'extrajudicial' | 'judicial' | 'desconhecida';
}

export type TipoDocumento = 'edital' | 'matricula' | 'regras_modalidade' | 'outro';
```

### Campo extraído com citação (D39)

```ts
export type StatusCampo =
  | 'verificado'       // citação válida + valor no trecho (+ Jev ≥ limiar, se categórico)
  | 'nao_verificado'   // divergência persistente → fila do especialista
  | 'nao_informado'    // o documento não fala disso
  | 'corrigido';       // corrigido pelo especialista

export interface Citacao {
  documentoId: string;
  pagina: number;            // 1-based (índice do bloco de custom content + 1)
  trecho: string;            // cited_text da Citations API (com placeholders de PII, nunca o dado real)
}

export interface CampoExtraido<T> {
  valor: T | null;
  status: StatusCampo;
  citacoes: Citacao[];
  origem: 'haiku' | 'sonnet' | 'regra' | 'especialista' | 'csv';
  confiancaJev?: number;     // só campos categóricos
}
```

### Contrato da análise (`shared/contratos/analise.ts`)

Todos os campos são `CampoExtraido<…>`. As chaves são as linhas `campo: valor` que o prompt pede (seção 11.1 do PRD).

| Grupo | Chave | Tipo do valor | Categórico (Jev)? |
|---|---|---|---|
| Identificação | `natureza` | `'extrajudicial' \| 'judicial'` | **sim** |
| | `leiloeiro` | string | |
| | `comitente` | string | |
| | `modalidade` | `Modalidade` | |
| | `numero_edital` | string | |
| | `data_leilao_1`, `data_leilao_2` | ISO date-time | |
| | `numero_matricula`, `cartorio` | string | |
| Valores | `valor_avaliacao` | centavos | |
| | `lance_minimo_1`, `lance_minimo_2` | centavos | |
| | `valor_divida` | centavos | |
| | `aceita_financiamento` | `'sim' \| 'nao' \| 'nao_informado'` | **sim** |
| | `aceita_fgts` | idem | **sim** |
| | `aceita_parcelamento` | idem | **sim** |
| Custos | `comissao_leiloeiro` | fração | |
| | `iptu_atrasado_responsavel` | `'comprador' \| 'vendedor' \| 'sub_rogado_no_preco' \| 'nao_informado'` | **sim** |
| | `iptu_atrasado_valor` | centavos | |
| | `condominio_atrasado_responsavel` | `'comprador' \| 'vendedor' \| 'nao_informado'` | **sim** |
| | `condominio_atrasado_valor` | centavos | |
| | `desocupacao_responsavel` | `'comprador' \| 'vendedor' \| 'nao_informado'` | **sim** |
| | `despesas_transferencia_responsavel` | `'comprador' \| 'vendedor' \| 'nao_informado'` | **sim** |
| Situação | `ocupacao` | `'ocupado' \| 'desocupado' \| 'nao_informado'` | **sim** |
| | `visitacao_permitida` | `'sim' \| 'nao' \| 'nao_informado'` | **sim** |
| | `venda_no_estado` | boolean | |
| Riscos | `direito_preferencia_devedor` | `'sim' \| 'nao' \| 'nao_informado'` | **sim** |
| | `processos_citados` | `{ numero: string; descricao: string }[]` | |
| | `onus_matricula` | `{ tipo: 'penhora' \| 'hipoteca' \| 'indisponibilidade' \| 'usufruto' \| 'arresto' \| 'outro'; descricao: string; baixado: boolean }[]` | |
| | `divergencia_descricao` | string | |
| | `regras_desistencia` | string | |
| Matrícula | `consolidacao_averbada` | `'sim' \| 'nao' \| 'nao_informado'` | **sim** |
| | `area_privativa_m2`, `area_total_m2` | number | |
| | `titular_atual` | `'credor_fiduciario' \| 'pessoa_fisica' \| 'pessoa_juridica' \| 'nao_informado'` (nunca o nome) | **sim** |

```ts
export interface Risco {
  codigo: string;                 // ex.: 'ocupado', 'preferencia_devedor', 'onus_ativo', 'divida_condominio_comprador'
  nivel: 'alto' | 'medio' | 'baixo';
  titulo: string;                 // português simples
  explicacao: string;
  citacoes: Citacao[];
  termoGlossario?: string;        // chave do glossário (F7)
}

export interface Analise {
  id: string;
  imovelId: string | null;        // null quando é upload (F8)
  documentoIds: string[];
  campos: CamposAnalise;          // objeto com as chaves da tabela acima
  riscos: Risco[];
  resumo: string;                 // 3–5 frases em português simples, sem recomendação de compra
  versaoPrompt: string; modelos: string[];
  custoUsd: number;
  status: 'pendente' | 'em_lote' | 'concluida' | 'falhou';
  criadaEm: string;
  paginasSemTexto?: { documentoId: string; tipo: TipoDocumento; paginas: number[] }[];
  // páginas escaneadas que ficaram sem texto (flag `transcricao_llm` desligada): a ficha avisa à
  // parte; o resumo não leva esse aviso (integração da fatia 2, pedido #55)
}
```

No mesmo arquivo (preparo da fatia 2): `MOTIVOS_REVISAO` (`valor_fora_do_trecho`, `sem_citacao`, `fora_do_enum`,
`divergencia_jev`, `outro`; o `campo_revisao.motivo`), `ETAPAS_DO_LOTE` (`extracao`, `riscos`), `STATUS_LOTE`
(`montando`, `enviado`, `concluido`, `falhou`) e `MAXIMO_DE_PEDIDOS_POR_LOTE` (500, analise.md §3).

### Perfil, premissas e resultados (`shared/contratos/regras.ts`)

```ts
export type Objetivo = 'morar' | 'revender' | 'alugar';

export interface PerfilFinanceiro {
  id: string; usuarioId: string; nome: string;
  dinheiroDisponivelCentavos: number;       // à vista; a regra aplica a reserva_seguranca por cima (regras.md §8)
  usaFinanciamento: boolean;
  rendaMensalCentavos?: number;             // para estimar teto da parcela (30%)
  usaFgts: boolean; fgtsCentavos?: number;
  objetivo: Objetivo;
  cidades: { uf: Uf; cidade: string; bairros?: string[] }[];   // bairros vazio = cidade inteira (F1)
  tipos: TipoImovel[];
  aceitaOcupado: boolean;
  aceitaReforma: 'nenhuma' | 'leve' | 'media' | 'pesada';
  margemAlvo: number;                       // fração do custo total (padrão 0.20)
  yieldAlvo?: number;                       // fração a.a. para quem quer alugar (padrão yield_alvo_padrao)
}

/** Chaves numéricas; valores padrão e fontes em docs/premissas.md (mesmos nomes). Valores em R$ ficam em centavos. */
export type ChavePremissa =
  | 'comissao_leiloeiro' | 'comissao_venda_direta_caixa' | 'itbi_aliquota_sp' | 'itbi_aliquota_outros'
  | 'registro_escritura' | 'despesas_fixas' | 'desocupacao_custo' | 'desocupacao_meses'
  | 'reforma_leve_m2' | 'reforma_media_m2' | 'reforma_pesada_m2' | 'meses_reforma'
  | 'condominio_mensal_apto' | 'iptu_anual_fracao' | 'meses_ate_vender' | 'fator_area_privativa'
  | 'corretagem_venda' | 'ir_ganho_capital'
  | 'entrada_minima_financiamento' | 'juros_financiamento_anual' | 'prazo_financiamento_meses' | 'comprometimento_renda_max'
  | 'vacancia_meses_ano' | 'administracao_aluguel'
  | 'reserva_seguranca' | 'faixa_apertado' | 'margem_alvo_padrao' | 'yield_alvo_padrao'
  | 'peso_dinheiro' | 'peso_retorno' | 'peso_risco' | 'peso_regiao'
  | 'penalidade_risco_alto' | 'penalidade_risco_medio' | 'penalidade_nao_verificado'
  | 'limiar_jev' | 'custo_ia_alerta_usd_dia';

export type NivelReforma = 'nenhuma' | 'leve' | 'media' | 'pesada';

export interface Premissas {
  numeros: Record<ChavePremissa, number>;
  reformaPadrao: Exclude<NivelReforma, 'nenhuma'>;   // chave 'reforma_padrao' na tabela (texto)
}
// Regras fixas (não são premissas): base do ITBI = maior entre lance e valor de referência informado;
// amortização SAC. O aluguel por m² vem da tabela aluguel_m2, não de premissa.

/** Imóvel como a frente C recebe (linha de `imovel` já normalizada). */
export interface Imovel {
  id: string; fonte: FonteId; modalidade: Modalidade; natureza: 'extrajudicial' | 'judicial' | 'desconhecida';
  status: StatusImovel; uf: Uf; cidade: string; bairro?: string; distrito?: string; tipo: TipoImovel;
  areaPrivativaM2?: number; areaTotalM2?: number; quartos?: number;
  precoCentavos?: number; avaliacaoCentavos?: number; aceitaFinanciamento?: boolean;
  dataLeilao1?: string; dataLeilao2?: string; lat?: number; lng?: number;
}

/** Dados de mercado do distrito/cidade do imóvel (frente D grava; C lê). R$/m² já em área privativa. */
export interface DadosMercado {
  medianaMercadoM2Centavos?: number; nMercado?: number;
  medianaArrematacaoM2Centavos?: number; nArrematacao?: number;
  aluguelM2Centavos?: number; referenciaAluguel?: string;   // AAAA-MM
}

/** Ajustes do usuário naquele imóvel (tabela ajuste_usuario). Prevalecem sobre tudo. */
export interface AjustesUsuario {
  lanceCentavos?: number; valorMercadoCentavos?: number; aluguelMensalCentavos?: number;
  nivelReforma?: NivelReforma; ocupado?: boolean; valorReferenciaItbiCentavos?: number;
  numeros?: Partial<Record<ChavePremissa, number>>;          // sobrescreve premissas só neste imóvel
}

export interface ItemCusto {
  chave: string;                 // 'lance', 'comissao', 'itbi', 'registro', 'iptu_atrasado', …
  rotulo: string;
  valorCentavos: number;
  origem: 'edital' | 'csv' | 'regra' | 'premissa' | 'usuario';
  citacoes?: Citacao[];
  momento: 'aquisicao' | 'posse' | 'venda';
}

export interface ResultadoFinanceiro {
  itens: ItemCusto[];
  custoAquisicaoCentavos: number;        // tudo pago até ter a posse
  custoTotalCentavos: number;            // aquisição + posse até vender/alugar
  dinheiroNecessarioCentavos: number;    // à vista, considerando financiamento/FGTS
  valorMercadoCentavos?: number; valorMercadoOrigem?: 'itbi_distrito' | 'avaliacao' | 'usuario';
  lucroBrutoCentavos?: number; lucroLiquidoCentavos?: number; margemLiquida?: number;  // revender
  aluguelMensalCentavos?: number; yieldLiquidoAnual?: number; paybackMeses?: number;   // alugar
  economiaCentavos?: number;                                                          // morar
  medianaArrematacaoComparadaCentavos?: number;   // mediana de arrematação × área (D43)
  lanceMaximoCentavos?: number;
  avisos: string[];
}

export interface Compatibilidade {
  perfilId: string; imovelId: string;
  resultado: 'cabe' | 'apertado' | 'nao_cabe';
  nota: number;                         // 0–100
  motivos: { codigo: string; texto: string; peso: number }[];
  financeiro: ResultadoFinanceiro;
  calculadaEm: string;
}
```

---

## 3. Interfaces entre frentes (`shared/contratos/portas.ts`)

```ts
export interface Coletor {
  fonte: FonteId;
  /** Lista tudo o que está ativo na fonte. Deve respeitar robots.txt e rate limit (coleta.md). */
  listar(ctx: ContextoColeta): AsyncIterable<ImovelBruto>;
}
export interface ContextoColeta {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;   // fetch com UA, rate limit e detecção de bloqueio
  agora: () => Date;
  log: (evento: string, dados?: Record<string, unknown>) => void;
}
export class BloqueioDetectado extends Error {}                     // 302 → perfdrive, 403, captcha: parar a fonte

export interface Extrator {                                         // frente B (análise)
  analisar(entrada: EntradaAnalise): Promise<Analise>;
}
export interface EntradaAnalise {
  imovelId: string | null;
  documentos: { id: string; tipo: TipoDocumento; paginas: string[] }[];  // texto por página, já mascarado
  contexto: Partial<ImovelBruto>;                                    // dados do CSV/lote
  modo: 'lote' | 'imediato';                                         // lote = Batch API; imediato = F8
}

export interface VerificadorCategorico {                            // Jev (D39)
  verificar(campo: string, valor: string, opcoes: string[], trechos: string[]): Promise<{ escolha: string; probabilidade: number }>;
}

export interface Transcritor {                                      // páginas escaneadas (B1; analise.md §2)
  transcrever(entrada: { pdf: Uint8Array; paginas: number[] }): Promise<{ paginas: { numero: number; texto: string }[]; custoUsd: number }>;
}

export interface Notifier {                                         // D9
  canal: 'email' | 'whatsapp';
  enviar(msg: MensagemSaida): Promise<{ id: string; status: 'enviado' | 'falhou' | 'suprimido' }>;
}
export interface MensagemSaida {
  destino: string;                // e-mail ou WhatsApp E.164
  modelo: ModeloMensagem;         // 'resumo_diario' | 'alerta_imediato' | 'resumo_semanal' | 'login' | 'convite' | 'lista_espera' | 'isca_a' | 'isca_b' | 'analise_pronta' | 'conta_exclusao_pedida' | 'conta_apagada' (#86)
  dados: Record<string, unknown>;
  chaveIdempotencia: string;
}

export interface Geocoder {                                         // fallback online (OpenCage)
  geocodificar(endereco: string, cidade: string, uf: Uf): Promise<{ lat: number; lng: number; precisao: PrecisaoGeo } | null>;
}
export type PrecisaoGeo = 'numero' | 'logradouro' | 'cep' | 'bairro' | 'municipio';
```

`extrairTexto(pdf, { transcritor })` (`shared/analise/texto.ts`, frente B) recebe o `Transcritor` como opção: o teste
passa um falso e o motor passa o que chama o Claude Haiku. Outros contratos da fatia 2:

- `shared/contratos/arquivos.ts`: chaves do R2 (`chaveDoPdf(sha256)`, `chaveDoTexto(sha256)`,
  `chaveDaFoto(imovelId, ordem)`), `sha256DoConteudo(bytes)` e o formato do objeto `textos/{sha256}.json`:
  `TextoDoDocumento { paginas: string[]; escaneadas: number[]; mapaCifrado: string | null }` (texto já mascarado; o mapa
  de placeholders vai cifrado com `CHAVE_CIFRA_PII`), validado por `textoDoDocumentoSchema`. Os placeholders são
  `[CPF_n]`, `[RG_n]` e `[NOME_n]` (nome de pessoa física em contexto claro; pedido #67).
- Uma extração por PDF (pedido #64): `guardarTexto`/`lerTextoGuardado` (`shared/analise/texto-guardado.ts`). Quem
  extrai primeiro (o indexador de editais SFI da A ou a fila `analise` da B) guarda o texto mascarado em
  `textos/{sha256}.json`; o outro reaproveita. O indexador chama `extrairTexto(pdf, {})`, sem transcritor (o edital SFI
  tem texto nativo e só os IDs interessam).
- `shared/contratos/ia.ts`: `enderecoDaIa(env, 'anthropic' | 'openrouter')` dá o `baseURL` do cliente (oficial com IA
  real, isto é, fora do local ou com `IA_REAL=1`; senão `ANTHROPIC_BASE_URL`/`OPENROUTER_BASE_URL`, o simulador, e lança
  se estiver vazio); `OPERACOES_DE_IA` (`transcricao`, `extracao`, `reextracao`, `jev`, `riscos`, `chat`) para o
  `custo_ia`. Os pedidos à Anthropic **não** levam `temperature` (Haiku 5.5 e Sonnet 5.5 recusam sampling fora do
  padrão; pedido #59); o Jev (OpenRouter) usa `temperature: 0`.
- `shared/contratos/conteudo.ts` (frente G): `TermoGlossario` e `RegraModalidade`, com os schemas dos seeds
  (`seedGlossarioSchema`, `seedRegrasModalidadeSchema`: chaves e modalidades únicas).

- `shared/contratos/mercado.ts` (fatia 3): `chaveDeLugar`, `PrecoM2`/`precoM2Schema` (`NATUREZAS_PRECO_M2`,
  `MUNICIPIO_INTEIRO = ''`), `AluguelM2`/`aluguelM2Schema` (`TODOS_OS_DORMITORIOS = 0`), `ResultadoGeocodificacao`
  (`FONTES_GEO`, `PRECISOES_GEO_BOAS`, `LIMITE_DIARIO_OPENCAGE`), `CaixaDoMapa`/`caixaDoMapaSchema` (`?bbox=oeste,sul,
  leste,norte`), `PinDoMapa`/`pinDoMapaSchema`, `numeroCnjCanonico`/`digitosDoNumeroCnj`/`NUMERO_CNJ`,
  `SituacaoProcesso`, `ConsultaDatajud`/`consultaDatajudSchema` (tribunal fora do ar ≠ processo inexistente),
  `ProcessoCitadoConsultado` (bloco da ficha), `respostaDatajudSchema` (o `_search` do DataJud) e
  `enderecoDoServico(env, 'datajud' | 'opencage')`: em produção sempre o oficial; no local e nos testes
  `DATAJUD_BASE_URL`/`OPENCAGE_BASE_URL` (o simulador: `/datajud`, `/opencage/geocode/v1`; vazio lança). O simulador
  em memória aceita roteiros `datajud` (`encontrado`, `nao_encontrado`, `fora_do_ar` 503, `tempo_esgotado` 504; alias
  desconhecido dá 404) e `opencage` (ponto, sem resultado, erro 402/403/429). `DadosMercado` ganhou `distritoMercado`
  e `periodoFimMercado` (opcionais, para a ficha; as regras não leem).

Contratos da fatia 4 (Pergunte, upload e comparação; pedido #78):

- `shared/contratos/respostas.ts`: corpo de erro das rotas `ErroDaApi { erro, codigo?, detalhes?, cota? }` (compatível
  com o `{ erro, detalhes }` da I2), `CODIGOS_DE_ERRO` com `STATUS_DO_ERRO` (`cota_esgotada` 403, `limite_de_taxa` 429,
  `nao_encontrado` 404, `pedido_invalido` 400, `arquivo_invalido` 415, `arquivo_grande`/`paginas_demais` 413,
  `link_invalido` 400, `link_inacessivel` 422, `sem_declaracao` 400, `limite_de_favoritos`/`comparacao_indisponivel`
  403, `sem_documentos` 409) e `CotaDoRecurso { limite, usados, restantes }` (o `situacaoDaCota` de `shared/cotas`).
- `shared/contratos/chat.ts` (F14): `AlvoDoChat` (`{ tipo: 'imovel', imovelId }` ou `{ tipo: 'analise', analiseId }`),
  `perguntaDoChatSchema` (`{ pergunta }`, aparada, até `TAMANHO_MAXIMO_DA_PERGUNTA` = 1000), `CitacaoDoChat` (a
  `Citacao` + `inicio`/`fim`: o pedaço do texto da resposta que ela sustenta, em `texto.slice(inicio, fim)`),
  `MensagemDoChat { id, papel, texto, citacoes, criadoEm }`, `ConversaDoChat { mensagens, cota }` (resposta do `GET`)
  e o **stream**: o `POST` responde `TIPO_DO_STREAM_DO_CHAT` (NDJSON, um `EventoDoChat` por linha): vários
  `{ tipo: 'texto', texto }`, `{ tipo: 'citacao', citacao }` depois do pedaço que ela sustenta, e por fim um
  `{ tipo: 'fim', pergunta, resposta, cota }` (troca gravada) ou `{ tipo: 'erro', codigo: 'falhou' | 'recusado', erro }`
  (nada gravado, cota devolvida). Erros antes do stream saem como `ErroDaApi`. `linhaDoEventoDoChat(evento)` escreve
  e `lerEventosDoChat(corpo)` lê (valida cada linha).
- `shared/contratos/upload.ts` (F8): `TAMANHO_MAXIMO_DO_UPLOAD` (30 MB), `PAGINAS_MAXIMAS_DO_UPLOAD` (300),
  `DIAS_DE_RETENCAO_DO_UPLOAD` (90) e `apagarUploadEm(agora)`, `ehPdf(bytes)` (magic number `%PDF-`),
  `linkDeEditalSeguro(texto)` (https, sem credenciais, porta padrão, domínio público, nada de IP literal, `localhost`
  ou nome interno; quem baixa segue redirecionamentos à mão e confere cada salto), o pedido (`multipart/form-data` com
  `CAMPO_DO_ARQUIVO` = `arquivo` e `CAMPO_DA_DECLARACAO` = `declaraDireitoDeUso`, ou JSON `pedidoDeUploadPorLinkSchema`
  `{ link, declaraDireitoDeUso: true }`), `UploadAceito { analiseId }` e `SituacaoDoUpload` (resposta do
  `GET /api/analises/:id`: `etapa` = `lendo_documento`/`analisando`/`concluida`/`falhou`, `motivoDaFalha` (só em
  `falhou`: `paginas_demais`/`sem_texto`/`documento_ausente`/`analise`, lido do prefixo de `analise.erro` por
  `motivoDaFalhaDoUpload`; o detalhe interno nunca sai; pedido #80), `escaneado`, documentos, `analise` quando
  concluída, `apagarEm`), `ResumoDoUpload` (lista do usuário).
- `shared/contratos/favoritos.ts` (F10): `pedidoDeFavoritoSchema` (`{ imovelId }`), `RESULTADOS_DO_FAVORITAR`
  (`adicionado`, `ja_era`, `limite`, `imovel_inexistente`), `FavoritoDoUsuario`/`ListaDeFavoritos`,
  `MAXIMO_NA_COMPARACAO` (4), `pedidoDeComparacaoSchema` (`?ids=a,b&perfil=`: 1 a 4 ids distintos na ordem pedida;
  perfil opcional, padrão o primeiro do usuário), `ItemDaComparacao` (imóvel, endereço, link oficial, compatibilidade
  gravada do perfil, análise concluída, favorito) e `DadosDaComparacao { perfilId, itens, naoEncontrados }`.
- `shared/contratos/ids.ts`: `ehIdCom(prefixo, valor)` confere o formato de `novoId(prefixo)`.

Contratos da fatia 5 (alertas, conta e painel; pedido #82):

- `shared/contratos/notificacoes.ts` (H, I2): `FREQUENCIAS_DE_ALERTA` (`imediato`/`diario`/`semanal`),
  `PreferenciasDeAlerta { emailLigado, whatsappLigado, frequencia, whatsappE164, optinWhatsappEm }` e
  `PREFERENCIAS_PADRAO` (e-mail ligado, WhatsApp desligado, `diario`), `alteracaoDePreferenciasSchema` (parcial,
  estrito; número em E.164), `pedidoDeContaSchema { nome?, preferencias? }` (corpo do `PUT /api/conta`) e
  `DadosDaConta { id, nome, email, papel, criadoEm, apagarEm, preferencias }` (resposta do `GET`/`PUT`).
  **Descadastro:** `novoTokenDeDescadastro()` (32 bytes aleatórios em base64url, opaco: identifica o dono pela
  coluna única `descadastro_token`, sem assinatura), `TOKEN_DE_DESCADASTRO`/`tokenDeDescadastroSchema`,
  `urlDeDescadastro(urlBase, token)` (`/api/descadastro?token=`), `cabecalhosDeDescadastro(url)` (`List-Unsubscribe`
  e `List-Unsubscribe-Post: List-Unsubscribe=One-Click`, RFC 8058) e `ResultadoDoDescadastro`. **Alertas:**
  `MOTIVOS_DE_ALERTA` (`novo`, `passou_a_caber`, `preco_caiu`, `segunda_praca`, `leilao_48h`, `encerrado`),
  `NovoItemDeAlerta { imovelId, motivo, referencia?, perfilId? }` (`referencia` distingue repetições legítimas do mesmo
  motivo, ex. o id do `imovel_evento`), `ItemDeAlerta`, `MAXIMO_DE_IMOVEIS_POR_ALERTA` (5),
  `JANELA_DO_ALERTA_IMEDIATO_MS` (15 min), `diaEmSaoPaulo(agora)` e `chaveDaMensagemDeAlerta(modelo, usuarioId,
  agora)` (`alerta_imediato:<usr>:<início da janela em ms>`; `resumo_diario`/`resumo_semanal:<usr>:AAAA-MM-DD`): vira
  a `chaveIdempotencia` da `MensagemSaida` e a `chave_mensagem` dos itens.
- `shared/contratos/painel.ts` (I3): `CHAVES_EDITAVEIS_DE_PREMISSA` (as de `CHAVES_PREMISSA` + `reforma_padrao`),
  `PremissaEditavel`, `pedidoDePremissaSchema { valor, fonte?, descricao? }` e `valorDePremissaValido(chave, valor)`
  (número finito, aceita vírgula; `reforma_padrao` só `leve`/`media`/`pesada`); `pedidoDeRegraModalidadeSchema
  { textoMd, citacaoFonte }`; `pedidoDeTermoSchema` (o `termoGlossarioSchema` estrito); `SITUACOES_NA_LISTA`
  (`aguardando`/`convidado`/`cadastrado`), `InscricaoNaLista`, `ConviteDoPainel`, `ResumoDosConvites { inscritos,
  aguardando, convites, convitesUsados }`, `pedidoDeConvitesSchema { emails }` (1 a `MAXIMO_DE_CONVITES_POR_PEDIDO` =
  50); `paginaDoPainelSchema { depoisDe?, limite }` (1 a 200, padrão 50); `pedidoDeFlagSchema { ligada, escopo? }` e
  `ehChaveFlag`; `periodoDoPainelSchema { de, ate }` (datas `AAAA-MM-DD` de São Paulo, `de ≤ ate`); `CustosDeIa
  { periodo, totalUsd, chamadas, emLoteUsd, porDia, porOperacao, porModelo }`; `Metrica { valor, numerador,
  denominador, meta, sentido }` e `MetricasDoPainel` (PRD 7.3: ativação, momento aha, north star, qualidade da IA,
  correções, custo de IA por usuário ativo; conversões e retenção do M1 com `valor` nulo);
  `pedidoDeReprocessarSchema` (`{ alvo: 'falhas', dias }` · `{ alvo: 'versao_antiga' }` · `{ alvo: 'imoveis',
  imovelIds }` até 90) e `ResultadoDoReprocessar { enfileirados, proximo }`.
- `shared/contratos/legal.ts` (G, I1): `DOCUMENTOS_LEGAIS` (`termos`, `privacidade`, `aviso`, `lia`),
  `PAGINA_DO_DOCUMENTO_LEGAL`, `DocumentoLegal { chave, titulo, versao (AAAA-MM-DD), textoMd }` e
  `documentosLegaisSchema` (os quatro, cada um uma vez). A frente G entrega `docs/legal/documentos.json` nesse formato
  (JSON importável pelas páginas sem configuração de bundler); a versão da privacidade é a `VERSAO_ACEITE_LISTA`.
- `shared/contratos/retencao.ts` (H): `DIAS_DE_RETENCAO_DO_PDF_COLETADO` (365), `DIAS_DE_RETENCAO_DA_FOTO` (90, depois
  do último leilão) e `MAXIMO_DE_ITENS_POR_MANUTENCAO` (200 por consulta).
- `shared/contratos/email.ts`: `EmailParaEnviar.cabecalhos?` (cabeçalhos extras, ex. `cabecalhosDeDescadastro`), que
  o `MillionSendNotifier` manda no campo `headers` da API.

A frente C expõe só funções puras (`shared/regras/index.ts`, ver `regras.md`). O T0 cria esse arquivo como **stub**
com estas assinaturas (lançando `Error('não implementado')`, mais um `avaliarCompatibilidadeFalsa` determinístico para
testes de outras frentes); a frente C substitui o corpo sem mudar a assinatura.

```ts
export interface EntradaRegras {
  imovel: Imovel; analise: Analise | null; perfil: PerfilFinanceiro; premissas: Premissas;
  mercado: DadosMercado; ajustes: AjustesUsuario; agora: Date;
}
export function calcularFinanceiro(e: EntradaRegras): ResultadoFinanceiro;
export function avaliarCompatibilidade(e: EntradaRegras): Compatibilidade;
export function lanceMaximo(e: EntradaRegras): { lanceCentavos: number | null; motivo?: string };
```

---

## 4. Banco de dados (D1, Drizzle — `shared/db/schema.ts`)

Toda consulta a dado de usuário passa pela camada de dados com dono, como no Garimpo. Tabelas marcadas 🌐 são
globais (catálogo); 👤 são por usuário.

| Tabela | Colunas principais | Índices |
|---|---|---|
| 🌐 `fonte` | id (FonteId), nome, ativa (a última coleta respondeu normalmente; falso em bloqueio ou erro), robots_ok (o robots.txt lido na última coleta permite a lista), tos_revisado_em, ultima_coleta_em, ultima_coleta_itens, ultima_coleta_erro. O liga/desliga do coletor é só a flag `coletor_<fonte>` (D44) | — |
| 🌐 `imovel` | id, fonte_id, chave_fonte, natureza, modalidade, status, uf, cidade, bairro, distrito, endereco, endereco_normalizado, cep, lat, lng, geo_precisao, geohash6, geo_fonte (`geocodebr`/`opencage`), geo_fallback_em (fallback online tentado, com ou sem resultado), geo_em (quando a coordenada atual foi gravada; 0008), tipo, area_privativa_m2, area_total_m2, quartos, vagas, preco_centavos, avaliacao_centavos, desconto, aceita_financiamento, data_leilao_1, data_leilao_2, comitente, leiloeiro, link_oficial, edital_id, analise_id, analise_pedida_em, analise_pedida_documentos (json: ids ordenados; a fila `documentos` enfileira `analise` uma vez por conjunto, com `marcarAnalisePedida`), visto_primeiro_em, visto_ultimo_em, hash_conteudo | único (fonte_id, chave_fonte); (uf, cidade, status); (geohash6); (status, modalidade); (geo_fallback_em); (geo_em) |
| 🌐 `imovel_fts` | FTS5: `imovel_id UNINDEXED`, endereco, bairro, cidade, descricao; tokenizer `unicode61 remove_diacritics 2`. Uma linha por imóvel; acesso só por `shared/db/busca.ts` (`indexarNaBusca`/`tirarDaBusca` pela frente A, `buscarPorTexto` pelo feed) | — |
| 🌐 `imovel_evento` | id, imovel_id, tipo (`novo`/`preco`/`praca`/`status`/`documento`), antes (json), depois (json), em | (imovel_id, em) |
| 🌐 `imovel_foto` | id, imovel_id, r2_key, url_origem, credito, ordem, apagar_em | (imovel_id) |
| 🌐 `edital_caixa` | numero (ex. `00610226`), url, documento_id, leiloeiro, site_leiloeiro, data_leilao_1, data_leilao_2, ids_imoveis (json), indexado_em | — |
| 🌐/👤 `documento` | id, usuario_id (só upload), tipo, origem (`coleta`/`upload`), url_origem, sha256, r2_key, paginas, paginas_escaneadas, texto_r2_key, texto_status (`pendente`/`pronto`/`falhou`), criado_em, apagar_em | `sha256` único **por dono**: único (usuario_id, sha256) onde usuario_id não é nulo; único (sha256) onde usuario_id é nulo (catálogo). Dois usuários podem subir o mesmo PDF, e um upload pode repetir um edital coletado. Upsert pelos alvos `ALVO_DOCUMENTO_DO_USUARIO`/`_DO_CATALOGO` de `shared/db/dono.ts` |
| 🌐 `imovel_documento` | imovel_id, documento_id, papel (`edital`/`matricula`/`regras_modalidade`/`outro`) | PK (imovel_id, documento_id); (documento_id) |
| 🌐 `lote_analise` | id, batch_id_anthropic, etapa (`extracao`/`riscos`), status (`montando`/`enviado`/`concluido`/`falhou`), itens (json: analiseIds), criado_em, enviado_em, concluido_em, custo_usd, erro | (status) |
| 🌐/👤 `analise` | id, imovel_id, usuario_id (upload), documento_ids (json), campos (json), riscos (json), resumo, versao_prompt, modelos (json), custo_usd, status, lote_id, erro (motivo da falha, sem dado pessoal), criada_em, concluida_em, paginas_sem_texto (json `Analise.paginasSemTexto`; nulo = todas lidas) | (imovel_id), (status) |
| 🌐 `campo_revisao` | id, analise_id (só análise do catálogo), campo, motivo (`MotivoRevisao`), valor_sugerido (json), valor_corrigido (json), revisado_por, revisado_em, criado_em | (revisado_em nulo); (analise_id); único (analise_id, campo) onde revisado_em é nulo |
| 🌐 `processo_citado` | id, analise_id (só análise do catálogo), numero_cnj (com máscara, `numeroCnjCanonico`; em `numero_invalido`, o texto da análise), descricao, situacao (`SituacaoProcesso`: `pendente`/`encontrado`/`nao_encontrado`/`tribunal_indisponivel`/`numero_invalido`), tribunal (alias do DataJud: `tjsp`, `trf3`…), classe, ultimo_movimento, ultimo_movimento_em, consultado_em (última resposta do tribunal), tentado_em (última tentativa) | (analise_id); único (analise_id, numero_cnj) |
| 🌐 `preco_m2` | id, municipio e distrito em `chaveDeLugar` (distrito `''` = município inteiro), tipo, natureza (`mercado`/`arrematacao`), mediana_centavos_m2, n, periodo_inicio, periodo_fim, fonte | único (municipio, distrito, tipo, natureza, periodo_fim) |
| 🌐 `aluguel_m2` | municipio (`chaveDeLugar`), uf, dormitorios (`0` = todos os dormitórios), centavos_m2, referencia (AAAA-MM) | PK (municipio, uf, dormitorios, referencia) |
| 🌐 `enriquecimento` | imovel_id, alagamento_dist_m, score_localizacao, detalhes (json), calculado_em | PK imovel_id |
| 🌐 `premissa` | chave, valor, descricao, fonte, atualizado_por, atualizado_em | PK chave |
| 🌐 `regra_modalidade` | modalidade, texto_md, citacao_fonte, revisado_por, revisado_em | PK modalidade |
| 🌐 `glossario` | chave, termo, curto, longo_md, publicado | PK chave |
| 🌐 `flag` | chave, ligada, escopo (json), atualizado_por, atualizado_em | PK chave |
| 👤 `usuario`, `sessao`, `conta`, `verificacao` | Better Auth (+ `papel`: `usuario`/`especialista`/`fundador`; + `usuario.apagar_em`: pedido de exclusão, a manutenção apaga a partir dessa data; entrar de novo antes disso cancela o pedido) | — |
| 👤 `perfil_financeiro` | id, usuario_id, nome, dados_cifrados (AES-GCM com `CHAVE_CIFRA_PERFIL`: valores em R$ e uso de financiamento e FGTS), objetivo, cidades (json), tipos (json), aceita_ocupado, aceita_reforma, margem_alvo, yield_alvo, criado_em. Conversão de e para `PerfilFinanceiro` só por `shared/db/perfis.ts` | (usuario_id) |
| 👤 `compatibilidade` | perfil_id, imovel_id, resultado, nota, motivos (json), financeiro (json), calculada_em, resultado_anterior (nulo = nunca mudou), resultado_mudou_em. Gravada pelo motor com `gravarCompatibilidades`, que mantém a transição | PK (perfil_id, imovel_id); (perfil_id, resultado, nota) |
| 👤 `ajuste_usuario` | usuario_id, imovel_id, chave (campo de `AjustesUsuario`, ou `numeros.<ChavePremissa>`), valor (json), em. Conversão em `shared/db/conversores.ts` | PK (usuario_id, imovel_id, chave) |
| 👤 `favorito` | usuario_id, imovel_id, criado_em | PK (usuario_id, imovel_id) |
| 👤 `chat_mensagem` | id, usuario_id, imovel_id (conversa sobre imóvel do catálogo), analise_id (conversa sobre a análise de um upload do usuário; 0009), documento_id (sem uso desde a 0009), papel (`usuario`/`assistente`), texto, citacoes (json `CitacaoDoChat[]`), tokens_entrada, tokens_saida, criado_em. Exatamente um de imovel_id/analise_id; apagar a análise apaga a conversa. Acesso só por `shared/db/chat.ts` | (usuario_id, imovel_id); (usuario_id, analise_id) |
| 👤 `cota_uso` | copiado do Garimpo (**M0**): usuario_id, recurso (`chat`/`upload`), periodo (`total` no plano Grátis, cujos limites valem no total; `AAAA-MM` do mês em São Paulo nos planos pagos), usados | PK (usuario_id, recurso, periodo) |
| 👤 `assinatura`, `pagamento` | copiados do Garimpo (M1). No M0, com a flag `beta_fechado` ligada, todo usuário tem o plano efetivo **Investidor** (função `planoEfetivo(usuario)` em `shared/cotas`) | — |
| 👤 `preferencia_notificacao` | usuario_id, email_ligado, whatsapp_ligado, frequencia (`imediato`/`diario`/`semanal`), whatsapp_e164, optin_whatsapp_em, descadastro_token | PK usuario_id; único (descadastro_token) |
| 👤 `alerta_item` | usuario_id, imovel_id, motivo (`MotivoDeAlerta`), referencia (`''` se não há), perfil_id (nulo ao apagar o perfil), registrado_em, chave_mensagem (nula = pendente), agrupado_em (0010). Um item por (usuário, imóvel, motivo, referência): registrar de novo não duplica; a mensagem leva até 5 itens e a mesma `chave_mensagem` devolve os mesmos itens no retry | PK (usuario_id, imovel_id, motivo, referencia); (usuario_id, registrado_em) onde chave_mensagem é nula; (chave_mensagem) |
| `convite` | id, email, whatsapp, criado_por, usado_por, usado_em, expira_em | único (email), único (whatsapp) |
| `lista_espera` | id, email (minúsculo, único), aceite_versao, aceite_em, criado_em, convidado_em | — |
| `lead` | id, origem (`isca_a`/`isca_b`), nome, whatsapp, email, optin_em, validado_em, usuario_id (M1) | único (whatsapp) |
| `notificacao` | id, destino_tipo (`usuario`/`lead`/`lista_espera`/`convite`), destino_id, canal, modelo, chave_idempotencia, status, enviado_em, erro | único (chave_idempotencia) |
| `rastreio_evento` | copiado do Garimpo: id, usuario_id, nome, props (json), em | (nome, em) |
| 🌐 `custo_ia` | id, em, provedor (`anthropic`/`openrouter`), modelo, operacao (`OperacaoDeIa`), analise_id, imovel_id, lote (Batch API), tokens_entrada, tokens_saida, tokens_em_cache, custo_usd. Uma linha por chamada; o alerta `custo_ia_alerta_usd_dia` soma o dia de São Paulo (`custoIaDoDia`) | (em); (imovel_id) |
| `mensagem_morta` | id, fila, corpo (json), tentativas, erro, recebida_em, resolvida_em. O motor grava o que chega às filas de mortas (§5) e alerta a equipe; o `/saude` conta as não resolvidas; o painel (I3) mostra e resolve | (resolvida_em, recebida_em) |

Migrations em expand/contract (regra do Garimpo). Texto completo dos PDFs **não** vai para o D1: fica no R2 em
`textos/{sha256}.json` (D1 tem limite de 10 GB).

Premissas para as regras: `carregarPremissas(d1)` em `shared/db/premissas.ts`; `imovelDaLinha` em
`shared/db/conversores.ts` monta o `Imovel` do contrato.

Camada de dados da fatia 2 (migrations `0005_documentos_e_ia` e `0006_avisos_e_transcricao`: `analise.paginas_sem_texto`
e a semente da flag `transcricao_llm`, desligada). O dono é `usuarioId | null` (`null` = catálogo):

- `shared/db/documentos.ts`: `gravarDocumento` (reaproveita pelo sha256 no escopo do dono; devolve `{ documento, novo }`),
  `ligarDocumentoAoImovel` (só documento do catálogo), `documentosDoImovel`, `gravarTextoDoDocumento` e
  `marcarAnalisePedida` (atômico: `true` só na primeira vez de cada conjunto de documentos).
- `shared/db/analises.ts`: `criarAnalise`, `analisePorId`, `gravarResultadoDaAnalise` (valida com `analiseSchema`; no
  catálogo, concluída, aponta `imovel.analise_id` no mesmo lote), `marcarAnaliseFalhou`, `analiseDoImovel` (para a
  ficha: concluída, em andamento, última falhou), `loteMontando(etapa)` (um lote `montando` com menos de 500 itens, ou
  um novo), `adicionarAoLote` (atômico; `false` se o lote já foi enviado), `lotesPendentes`, `lotePorId`,
  `marcarLoteEnviado` (`false` se outro já enviou), `concluirLote`, `analisesDoCatalogo(ids)`, `analiseExistente`
  (mesmo conjunto rodando ou concluído na mesma versão), `contextoDoImovel` (dados públicos do CSV), `resumoDaFila`,
  `lotesRecentes` e `analisesQueFalharam` (painel), `registrarCustoIa` (em blocos de 8 linhas: limite de 100 variáveis
  do D1), `custoIaDoDia('AAAA-MM-DD')` e `custoIaDoImovel`. Em `documentos.ts`, também `documentosPorIds(dono, ids)`.
- `shared/db/revisoes.ts`: `abrirRevisoes` (só catálogo; idempotente por campo aberto; em blocos), `revisoesAbertas`
  (com o campo atual e o imóvel; cursor pelo id), `revisaoPorId` e `totalDeRevisoesFechadas` (painel; só catálogo) e
  `corrigirCampo` (fecha a revisão e grava o campo como `corrigido`/`especialista`
  no mesmo lote; quem chama enfileira `compatibilidade` com o `imovelId` devolvido).

Camada de dados da fatia 3 (migration `0007_mercado_e_mapa`; contratos em `shared/contratos/mercado.ts`). Município e
distrito sempre em `chaveDeLugar` (caixa alta, sem acento: a grafia do CSV da Caixa), tanto em `imovel.distrito` (A)
quanto em `preco_m2`/`aluguel_m2` (D):

- `shared/db/mercado.ts` (frente D): `gravarPrecosM2(d1, PrecoM2[])` (upsert pela chave única, valida com
  `precoM2Schema`, em pedaços de 9 linhas num `batch`), `precosM2Vigentes(d1, { municipio, tipo, distritos,
  naturezas? })` (o `periodo_fim` mais recente por distrito e natureza; peça `[distrito, '']` para ter o município na
  mesma ida), `gravarAlugueisM2(d1, AluguelM2[])` e `aluguelM2Vigente(d1, { municipio, uf, dormitorios? })` (cai para
  `dormitorios = 0` = todos). Os scripts offline podem aplicar o SQL equivalente pelo wrangler, com as mesmas chaves.
- `shared/db/geocodificacao.ts` (frente A, A5): `imoveisSemCoordenada(d1, { ufs?, limite?, depoisDe? })` (ativos sem
  `lat`, por id), `imoveisParaFallback(d1, …)` (sem coordenada ou abaixo de `logradouro`, e `geo_fallback_em` nulo),
  `gravarGeocodificacao(d1, imovelId, ResultadoGeocodificacao)` / `gravarGeocodificacoes(d1, itens)` (calcula o
  `geohash6` se não vier; `distrito` ausente não mexe, `null` apaga; fonte `opencage` marca `geo_fallback_em`),
  `registrarFallbackSemResultado(d1, imovelId)` e `consultasDeFallbackDesde(d1, desde)` (cota de
  `LIMITE_DIARIO_OPENCAGE`). Quem grava coordenada nova enfileira `compatibilidade` do imóvel. Toda gravação marca
  `geo_em` (migration `0008_geo_em`); o lote offline grava pelo wrangler e não alcança a fila, então a rotina das
  05:00 do módulo `coleta` enfileira `compatibilidade` dos `geo_fonte = 'geocodebr'` com `geo_em` nas últimas 48 h
  (`geocodificadosPeloLoteDesde`; pedido #71 a).
- `shared/db/processos.ts` (frente D, D.3): `registrarProcessosCitados(d1, analiseId, ProcessoCitado[])` (só análise
  do catálogo; idempotente; fora do padrão CNJ ou com dígito verificador errado → `numero_invalido`, sem consulta), `processosAConsultar(d1, analiseId, agora)` (pendentes, tribunal fora do ar ou resposta
  com mais de `DIAS_PARA_REVALIDAR_PROCESSO`), `gravarConsultaDatajud(d1, processoId, ConsultaDatajud)` (fora do ar
  mantém classe, movimento e `consultado_em` da última resposta boa; `numero_invalido` não muda),
  `processosDaAnalise`, `processosDoImovel(d1, imovelId)` (ficha, I2) e `imoveisComProcessosParaRevalidar(d1, agora)`
  (rotina diária do módulo `enriquecimento`, 06:30).
- `shared/db/dono.ts` (frente I2, `/api/mapa`): `doUsuario(d1, id).pinsDoMapa(onde, { caixa?, limite?, depoisDe? })`
  → `PinDoMapa[]` (`onde` é o mesmo filtro do feed: perfil, resultado e subconsulta de imóveis; só imóveis com
  coordenada; paginado por id no SQL; usa 8 parâmetros além dos de `onde`, que deve ficar abaixo de 90) e
  `contarSemCoordenada(onde)`. Ambos filtrados pelos perfis do usuário (teste de isolamento).

Camada de dados da fatia 4 (migration `0009_chat_da_analise`; contratos em `chat.ts`, `upload.ts`, `favoritos.ts`).
Toda função recebe o `usuarioId` da sessão e passa pela camada com dono (testes de isolamento em
`shared/db/pergunte-upload-favoritos.test.ts`):

- `shared/db/chat.ts` (B6; a I2 lê pelo `GET`): `mensagensDoChat(d1, usuarioId, alvo, { limite?, antesDe? })` (as
  mais novas, devolvidas da mais antiga para a mais nova; `antesDe` = id da mais antiga para a página anterior; padrão
  50, máximo 200), `alvoDoChatExiste` (imóvel do catálogo, ou análise de upload do próprio usuário),
  `documentosDoChat(d1, usuarioId, alvo)` (os do catálogo ligados ao imóvel, ou os da análise do usuário; `null` se o
  alvo não é dele) e `gravarTrocaDoChat(d1, usuarioId, alvo, { pergunta, resposta: { texto, citacoes, tokensEntrada?,
  tokensSaida? } })` (pergunta e resposta num lote atômico, no fim do stream; valida as citações e que cabem no texto;
  `null` se o alvo não é do usuário). A cota é a de `shared/cotas` (`consumirCota(d1, usuarioId, 'chat')` antes do
  modelo; `devolverCota` se o stream falhar).
- `shared/db/uploads.ts` (B7): `registrarUpload(d1, usuarioId, { sha256, tipo?, urlOrigem?, paginas?, versaoPrompt })`
  → `{ analiseId, documentoId, documentoNovo }` (documento `origem = 'upload'` reaproveitado pelo `sha256` do mesmo
  usuário, `apagar_em` renovado para 90 dias, e análise `pendente` com `imovel_id` nulo; quem chama grava o PDF e
  enfileira `analise` em modo `imediato` com `usuarioId`), `analiseDeUploadDoDocumento` (a mais nova que não falhou),
  `situacaoDoUpload(d1, usuarioId, analiseId)` → `SituacaoDoUpload | null` e `uploadsDoUsuario(d1, usuarioId,
  { limite? })` → `ResumoDoUpload[]` (máximo 50).
- `shared/db/favoritos.ts` (I2): `adicionarFavorito(d1, usuarioId, imovelId, { limite })` → `{ resultado, total }`
  (idempotente; com `limite`, o teto do plano vale na mesma instrução), `removerFavorito` (idempotente),
  `contarFavoritos`, `quaisSaoFavoritos(d1, usuarioId, ids)` → `Set` (em blocos de 90) e `favoritosDoUsuario(d1,
  usuarioId, { limite?, deslocamento? })` → `FavoritoDoUsuario[]` (mais recente primeiro).
- `shared/db/comparacao.ts` (I2): `dadosDaComparacao(d1, usuarioId, { imovelIds, perfilId? })` → `DadosDaComparacao`
  (até 4; perfil de outro usuário fica `null` e sem compatibilidade) e `perfilDaComparacao`. Em `conversores.ts`,
  `compatibilidadeDaLinha`.

Camada de dados da fatia 5 (migration `0010_alertas`; contratos em `notificacoes.ts`, `painel.ts`, `retencao.ts`).
Funções 👤 recebem o `usuarioId` da sessão ou da rotina (isolamento em `shared/db/notificacoes.test.ts`); as do painel
usam a porta `global` e a **rota confere o papel** (especialista ou fundador; flags e convite em massa só fundador).
Toda consulta com lista fica abaixo de 100 variáveis (blocos de 16 linhas ou 90 ids):

- `shared/db/notificacoes.ts` (H, I2): `preferenciasDoUsuario(d1, usuarioId)` (cria a linha com os padrões e o token
  na primeira leitura), `tokenDeDescadastro(d1, usuarioId)`, `gravarPreferencias(d1, usuarioId, mudanca, agora?)`
  (ligar o WhatsApp marca `optin_whatsapp_em`, desligar apaga; ligar sem número lança), `descadastrarPorToken(d1,
  token)` → `{ usuarioId } | null` (idempotente), `dadosDaConta(d1, usuarioId)` e `atualizarConta(d1, usuarioId,
  PedidoDeConta, agora?)` → `DadosDaConta | null`; `registrarItensDeAlerta(d1, usuarioId, itens, agora?)` → quantos
  entraram (os repetidos são ignorados), `itensPendentes(d1, usuarioId, { motivos?, registradosAte? })`,
  `agruparItensDeAlerta(d1, usuarioId, chaveMensagem, { limite?, motivos?, registradosAte? }, agora?)` (marca até 5
  pendentes, mais antigos primeiro, com a chave; chamar de novo com a mesma chave devolve os mesmos),
  `itensDaMensagem`, `soltarItensDaMensagem` (devolve a pendentes, ex. envio que falhou de vez antes de sair);
  `destinatariosDeAlerta(d1, { frequencia, frequenciaPadrao?, pendentesAte?, soComPendentes?, depoisDe?, limite? })`
  → `{ usuarioId, email, frequencia, pendentes }[]` (e-mail ligado e conta não marcada; quem não tem linha de
  preferências vale `frequenciaPadrao`, padrão `diario`; paginado por id); `novidadesQueCabem(d1, usuarioId, { desde,
  resultados?, limite? })` (compatibilidades dos perfis do usuário calculadas desde `desde`, imóveis ativos, maior nota
  primeiro), `eventosDosFavoritos(d1, usuarioId, { desde, tipos?, limite? })`, `favoritosComLeilaoEntre(d1, { de,
  ate, depoisDe?, limite? })` (rotina; `leilao_48h`) e `emailParaAlerta(d1, usuarioId)` (nulo se a conta está marcada).
- `shared/db/manutencao.ts` (H5): `uploadsVencidos(d1, agora?, { limite? })` → `UploadVencido[]`,
  `apagarUploads(d1, [{ usuarioId, documentoId }], agora?)` → `{ documentos, analises }` (apaga as análises de upload
  que usam o documento, com a conversa, e o documento, **só se ainda vencido**: reenvio no meio renova);
  `sha256sEmUso(d1, sha256s)` → `Set` (qualquer dono ou o catálogo: apagar `pdfs/{sha256}.pdf` e `textos/` só para os
  que **não** voltarem); `documentosDoCatalogoVencidos(d1, agora?, { limite? })` (`apagar_em` vencido, ou criado há
  mais de 1 ano sem imóvel ativo/visto no último ano e sem edital com leilão no último ano) e
  `apagarDocumentosDoCatalogo(d1, ids)` (zera `edital_caixa.documento_id`); `fotosVencidas(d1, agora?, { limite? })`
  (com `r2_key`; `apagar_em` vencido ou 90 dias depois do último leilão) e `liberarFotos(d1, ids)` (zera `r2_key`,
  mantém o link de origem); `contasParaApagar(d1, agora?, { limite? })` e `apagarContaMarcada(d1, usuarioId, agora?)`
  → `{ apagada, documentos }` (num lote: as `notificacao` do usuário e a linha `usuario`, só se `apagar_em` ainda
  venceu; a cascata leva o resto; `convite` e `lista_espera` ficam). Ordem segura: listar, apagar no D1, então
  conferir `sha256sEmUso` e apagar no R2.
- `shared/db/painel.ts` (I3, I1, I2): `listarPremissas(d1)` → `PremissaEditavel[]`, `gravarPremissa(d1, chave,
  pedido, por, agora?)` → `{ ok, premissa } | { ok: false, motivo: 'chave_desconhecida' | 'valor_invalido' }` (depois
  de `ok`, a rota enfileira `compatibilidade` `{ perfilId }` de `perfisParaRecalcular(d1, { depoisDe?, limite? })`);
  `listarRegrasModalidade`, `regraDaModalidade`, `gravarRegraModalidade(d1, modalidade, pedido, por, agora?)`;
  `listarGlossario(d1, { soPublicados? })` (ordem alfabética do português, com `Intl.Collator('pt-BR')`: "Ágio" fica no A; #83; o `GET /api/glossario` público usa `soPublicados`),
  `termoDoGlossario(d1, chave, { soPublicado? })`, `gravarTermo`, `apagarTermo`; `listaDeEspera(d1, { situacao?,
  depoisDe?, limite? })` → `InscricaoNaLista[]`, `listarConvites(d1, { depoisDe?, limite? })`, `resumoDosConvites(d1)`
  (convidar continua em `shared/notificacoes/convites.ts`, frente H); `custosDeIa(d1, periodo)` → `CustosDeIa` (dia
  de São Paulo); `metricasDoPainel(d1, periodo)` → `MetricasDoPainel`; `imoveisParaReprocessar(d1, pedido,
  { versaoAtual, depoisDe?, limite?, agora? })` → `{ itens: { imovelId, documentoIds }[], proximo }` (imóveis não
  encerrados com documento; a rota enfileira `analise` em `lote`; `analiseExistente` pula o que já foi concluído na
  mesma versão).

### R2
| Prefixo | Visibilidade | Conteúdo |
|---|---|---|
| `pdfs/{sha256}.pdf` | privado | PDFs originais (edital, matrícula, uploads). Endereçado pelo conteúdo: o mesmo arquivo pode estar em várias linhas de `documento` (donos diferentes), então a manutenção só apaga o objeto (e o `textos/` dele) quando nenhuma linha restante usa aquele `sha256` |
| `textos/{sha256}.json` | privado | Texto por página, já mascarado, + mapa de placeholders cifrado |
| `fotos/{imovel_id}/{n}.webp` | público via CDN | Fotos redimensionadas (D11) |

---

## 5. Filas e cron (motor)

| Fila | Mensagem | Produtor → consumidor |
|---|---|---|
| `coleta` | `{ fonte: FonteId }` | cron 05:00 → coletor da fonte |
| `documentos` | `{ imovelId, tipo, url }` | coletor (A) → baixa o PDF no R2, cria `documento` + `imovel_documento`; quando **todos** os documentos esperados do imóvel existem, enfileira `analise` **uma vez** por imóvel (frente A) |
| `analise` | `{ imovelId \| null, documentoIds, modo, usuarioId? }` | documentos / upload F8 → frente B: extrai o texto de cada documento ainda `pendente` (grava `textos/`, `paginas`, `texto_status`; reaproveita `textos/{sha256}.json` se já existir) e analisa (lote ou imediato). `usuarioId` é o dono no upload: obrigatório quando `imovelId` é nulo (pedido #58) |
| `lote_analise` | `{ loteId }` | cron a cada 30 min → envia e coleta lotes da Batch API |
| `enriquecer` | `{ imovelId }` | análise concluída → frente D: DataJud e dados de mercado |
| `geocodificar` | `{ imovelId }` | coleta de imóvel sem coordenada (ou abaixo de `logradouro`) depois do lote offline → frente A: fallback OpenCage |
| `compatibilidade` | `{ imovelId } \| { perfilId }` | imóvel novo/alterado ou perfil alterado → recalcula |
| `notificar` | `MensagemSaida` | alertas, login, convites → `Notifier`. Convenção: `dados.destinoTipo` (`usuario`/`lead`/`lista_espera`/`convite`/`conta_apagada`) e `dados.destinoId` (id da linha correspondente: `usuario.id`, `lead.id`, `lista_espera.id`, `convite.id`; em `conta_apagada`, o id da conta que a manutenção apaga) dizem a quem a mensagem se refere e viram `notificacao.destino_tipo`/`destino_id`. `conta_apagada` entra com `delaySeconds: 120` antes de a linha do usuário sumir e o consumidor só envia se a conta já não existe (#86) |

| Cron | O quê |
|---|---|
| `*/1 * * * *` | Dispatcher de jobs (padrão do Garimpo) |
| 05:00 | Coleta de todas as fontes ativas |
| 06:30 | Enriquecimento (frente D): enfileira `enriquecer` dos imóveis ativos com processo pendente, tribunal fora do ar ou consulta ao DataJud com mais de 7 dias |
| a cada 30 min | Lotes da Batch API |
| a cada 15 min | Alertas (`motor/src/alertas`, frente H): alerta imediato agrupado na janela de 15 min (Investidor); no minuto 08:00 também o resumo diário (Iniciante) e, às segundas, o semanal (Grátis). O módulo lê o minuto agendado em `ContextoDoMotor.agendadoPara` (fatia 5) |
| a cada 15 min; 03:00 | Manutenção (`motor/src/manutencao`, frente H): a cada 15 min, contas marcadas com `apagar_em` vencido apagadas (exclusão em até 24 h, pedido #89); às 03:00 também fotos, uploads e PDFs vencidos, links mágicos vencidos, sessões vencidas há mais de 6 meses e objetos órfãos do R2 (pedido #90). O **encerramento** de imóveis sumidos acontece na coleta (frente A), não aqui |

Toda mensagem tem `tentativas` com backoff exponencial e uma fila de mensagens mortas (DLQ) **por fila**,
`leiloes-<fila>-mortas` (ex.: `leiloes-coleta-mortas`), para saber a origem sem ler o corpo (`filaDeMortas()` em
`shared/contratos/filas.ts`). O motor consome todas, grava em `mensagem_morta` e alerta a equipe; o painel mostra.

Os consumidores de `coleta`, `documentos` e `lote_analise` rodam com `max_concurrency: 1` (`motor/wrangler.jsonc`): uma
fonte não é coletada duas vezes ao mesmo tempo, o rate limit por domínio vale por execução e um lote não é enviado duas
vezes.

O motor roda com `limits.cpu_ms: 300000` (5 min por invocação; pedido #61): o indexador de editais SFI extrai até 20
editais de ~120 páginas por coleta e a fila `analise` extrai matrícula e edital.

---

## 6. Eventos de rastreio (D44)

`lista_espera_inscrito`, `convite_aceito`, `cadastro_concluido`, `exclusao_cancelada` (login no prazo de exclusão
da conta), `perfil_criado`, `perfil_editado`,
`feed_visto`, `ficha_aberta` (imovelId, resultado), `ajuste_feito` (chave), `chat_pergunta`, `upload_edital`,
`favorito_adicionado`, `comparacao_aberta`, `alerta_enviado`, `alerta_clicado`, `isca_a_enviada`, `isca_b_enviada`
(M1), `checkout_iniciado`, `assinatura_ativa` (M1).

---

## 7. Rotas HTTP da web (`src/app/api`)

| Rota | Método | Quem | O quê |
|---|---|---|---|
| `/api/lista-espera` | POST | público | `{ email, aceiteVersao }` → `{ criado, desde }` |
| `/api/auth/*` | * | público | Better Auth (Google + link mágico) |
| `/api/perfis` | GET/POST | usuário | Lista e cria perfis (cota por plano) |
| `/api/perfis/:id` | GET/PUT/DELETE | dono | |
| `/api/feed` | GET | usuário | `?perfil=&resultado=&cidade=&tipo=&ordem=&cursor=` → imóveis + compatibilidade |
| `/api/mapa` | GET | usuário | `?perfil=&bbox=oeste,sul,leste,norte` (`caixaDoMapaSchema`) + os filtros do feed (`resultado` = aba, padrão `cabe`; `tipo`, `financiamento=1`, `desocupado=1`, `busca`) + cursor `depoisDe` (id do último pino) e `limite` (≤ 1000) → `{ pins: PinDoMapa[], proximo: string \| null, semCoordenada: number \| null }` (`semCoordenada` só na 1ª página: quantos da aba ficam fora do mapa) — frente I2 (pedido #72) |
| `/api/imoveis/:id` | GET | usuário | Ficha: imóvel + análise + financeiro (com ajustes) + enriquecimento |
| `/api/imoveis/:id?card=1` | GET | usuário | Só `{ card: CardDoFeed }`: o card do pino tocado no mapa, com os números da compatibilidade gravada (os do feed); 404 se o imóvel não está no perfil — frente I2 (pedido #72) |
| `/api/imoveis/:id/ajustes` | PUT | usuário | Ajustes de premissas daquele imóvel → recalcula |
| `/api/imoveis/:id/documentos` | GET | usuário | Documentos do catálogo ligados ao imóvel (papel, páginas, estado do texto, quantas citações) — frente I2 |
| `/api/imoveis/:id/documentos/:documentoId/paginas/:pagina` | GET | usuário | Texto **mascarado** da página (R2), com os trechos citados e quem cita; 404 se o documento não for do catálogo ligado ao imóvel. O PDF original não é servido (tem os dados sem máscara): o original é o link do site oficial — frente I2 |
| `/api/imoveis/:id/chat` | GET | usuário | `ConversaDoChat` (`?antesDe=` para a página anterior) — frente B |
| `/api/imoveis/:id/chat` | POST (stream) | usuário | `perguntaDoChatSchema` → stream NDJSON de `EventoDoChat` (cota `chat`; erros antes do stream em `ErroDaApi`: `cota_esgotada`, `limite_de_taxa`, `nao_encontrado`, `pedido_invalido`, `sem_documentos`) — frente B |
| `/api/uploads` | POST | usuário | PDF (`multipart/form-data`) ou link (JSON), com `declaraDireitoDeUso` → `UploadAceito { analiseId }` (cota `upload`; erros: `arquivo_invalido`, `arquivo_grande`, `paginas_demais`, `link_invalido`, `link_inacessivel`, `sem_declaracao`, `cota_esgotada`, `limite_de_taxa`) — frente B |
| `/api/uploads` | GET | usuário | `ResumoDoUpload[]` (os uploads do usuário, mais novo primeiro) — frente B |
| `/api/analises/:id` | GET | dono | `SituacaoDoUpload` (etapa, documentos e, se concluída, a análise); 404 se não for upload do usuário — frente B |
| `/api/analises/:id/chat` | GET | dono | `ConversaDoChat` sobre o edital enviado — frente B |
| `/api/analises/:id/chat` | POST (stream) | dono | Pergunta F14 sobre o edital enviado, mesmo stream e erros do chat do imóvel (cota `chat`) — frente B |
| `/api/conta` | GET | usuário | `DadosDaConta` (`dadosDaConta`) — frente I2 |
| `/api/conta` | PUT | usuário | `pedidoDeContaSchema` (`{ nome?, preferencias? }`) → `DadosDaConta` (`atualizarConta`; ligar WhatsApp sem número → `pedido_invalido`) — frente I2 |
| `/api/conta` | DELETE | usuário | `pedidoDeApagarContaSchema` (`{ confirmacao: 'APAGAR' }`, sem diferenciar maiúsculas; sem corpo ou outra palavra → 400 `pedido_invalido`) → `ContaMarcadaParaExclusao { apagarEm }`. Marca a conta para exclusão em 24 h (`apagarConta()` de `shared/conta`; repetir não adia), derruba as sessões, vence os cookies do Better Auth e põe na fila o e-mail `conta_exclusao_pedida` (melhor esforço) — frente I2 (#84) |
| `/api/descadastro` | GET | público (token) | `?token=` → só a página de confirmação, sem mudar nada (antivírus abrem links; #82b); token fora do formato → 404 com "link inválido", sem revelar nada — frente H |
| `/api/descadastro` | POST | público (token) | One-click do RFC 8058 (`List-Unsubscribe=One-Click` no corpo, `?token=` na URL) → 200 sem corpo útil; formulário da página (`acao`: `parar` padrão, `desfazer`, `semanal`) → página do novo estado; token desconhecido → 404; banco fora → 503 — frente H |
| `/api/favoritos` | GET | usuário | `ListaDeFavoritos { itens, total, limite }` (`?deslocamento=`) — frente I2 |
| `/api/favoritos` | POST/DELETE | usuário | `pedidoDeFavoritoSchema` (`{ imovelId }`; no DELETE também `?imovelId=`) → `{ resultado, total }` (POST: `RESULTADOS_DO_FAVORITAR`; `limite` → `ErroDaApi` `limite_de_favoritos`; `imovel_inexistente` → 404) ou `{ removido }` (DELETE). Idempotentes — frente I2 |
| `/api/comparacao` | GET | usuário | `?ids=a,b,c,d&perfil=` (`pedidoDeComparacaoSchema`) → `DadosDaComparacao`; plano sem comparação → `comparacao_indisponivel` — frente I2 |
| `/api/glossario` | GET | público | `TermoGlossario[]` publicados, em ordem alfabética (`listarGlossario(d1, { soPublicados: true })`) — frente I2/I1 |
| `/api/interno/premissas` | GET | especialista/fundador | `PremissaEditavel[]` — frente I3 |
| `/api/interno/premissas/:chave` | PUT | especialista/fundador | `pedidoDePremissaSchema` → `PremissaEditavel & { perfisEnfileirados, recalculoEnfileirado }` (`chave_desconhecida` → 404, `valor_invalido` → 400); depois enfileira `compatibilidade` de todos os perfis (a premissa vale mesmo se a fila falhar: `recalculoEnfileirado: false`) — frente I3 (#85) |
| `/api/interno/regras-modalidade` | GET | especialista/fundador | `RegraModalidade[]` — frente I3 |
| `/api/interno/regras-modalidade/:modalidade` | PUT | especialista/fundador | `pedidoDeRegraModalidadeSchema` → `RegraModalidade` (revisor = quem pediu); modalidade fora de `MODALIDADES` → 404 — frente I3 |
| `/api/interno/glossario` | GET/POST | especialista/fundador | Todos os termos (com rascunhos) / `pedidoDeTermoSchema` cria ou troca — frente I3 |
| `/api/interno/glossario/:chave` | DELETE | especialista/fundador | `{ apagado }`, idempotente (`{ apagado: false }` com 200) — frente I3 |
| `/api/interno/convites` | GET | especialista/fundador | `{ convites: ConviteDoPainel[], resumo: ResumoDosConvites, proximo: string \| null }` (`paginaDoPainelSchema`; `proximo` = cursor da página seguinte, `null` = acabou) — frente I3 (#85) |
| `/api/interno/convites` | POST | especialista/fundador | `pedidoDeConvitesSchema` → `{ resultados: ({ email } & ResultadoDoConvite)[] }` (um `convidar()` de `shared/notificacoes/convites` por e-mail, idempotente; mais de um e-mail por pedido só fundador: especialista → 403 antes de qualquer envio; o mesmo e-mail em caixa diferente conta uma vez; fila de e-mail fora → 503 dizendo quantos saíram) — frente I3 (#85) |
| `/api/interno/lista-espera` | GET | especialista/fundador | `?situacao=&depoisDe=&limite=` → `InscricaoNaLista[]` — frente I3 |
| `/api/interno/flags` | GET | fundador | `listarFlags` — frente I3 |
| `/api/interno/flags/:chave` | PUT | fundador | `pedidoDeFlagSchema` → flag gravada (`gravarFlag`); chave fora de `ehChaveFlag` → 404 — frente I3 |
| `/api/interno/custos` | GET | especialista/fundador | `?de=&ate=` (`periodoDoPainelSchema`; sem os dois, últimos 30 dias de São Paulo; mais de 366 dias → 400) → `CustosDeIa` — frente I3 (#85) |
| `/api/interno/metricas` | GET | especialista/fundador | `?de=&ate=` (mesmas regras de custos) → `MetricasDoPainel` — frente I3 (#85) |
| `/api/interno/reprocessar` | POST | fundador | `pedidoDeReprocessarSchema` (estrito) + cursor em `?depoisDe=` → `ResultadoDoReprocessar` (uma página por pedido; o painel repete com `?depoisDe=<proximo>`) — frente I3 (#85) |
| `/api/interno/*` | * | especialista/fundador | Revisões e saúde (fatias anteriores). Papel `usuario` → 404 em todas (não revela a rota); especialista → 403 nas só do fundador (flags, reprocessar) |
| `/saude` | GET | público | Saúde dos Workers (serial) |
