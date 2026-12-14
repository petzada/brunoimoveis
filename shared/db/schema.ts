// Esquema do D1 (SQLite) descrito com Drizzle (contratos.md §4). É a fonte dos tipos; o SQL que
// roda fica em `shared/db/migrations/`, e `schema.test.ts` garante que os dois batem.
//
// Convenções (contratos.md, "Convenções"):
// - Colunas em snake_case no banco, camelCase no TypeScript.
// - Dinheiro em centavos (inteiro); percentuais como fração (0.05 = 5%).
// - Datas em texto ISO 8601 UTC (`2026-12-12T13:00:00.000Z`), inclusive nas tabelas do login
//   (o Better Auth grava ISO no SQLite).
// - IDs em texto com prefixo + ULID (`shared/contratos/ids.ts`).
// - Valores fechados (estados, tipos) são texto validado pelos tipos de `shared/contratos`. Sem
//   `check` no banco: no SQLite, acrescentar um valor exigiria recriar a tabela.
// - Tabela por usuário tem `usuario_id` com `on delete cascade` e fica em `TABELAS_DO_USUARIO`;
//   catálogo fica em `TABELAS_GLOBAIS`; `documento`, `analise` e `rastreio_evento` são mistas
//   (`usuario_id` nulo = catálogo) e ficam em `TABELAS_MISTAS`. O acesso passa por `./dono.ts`.
// - Mudança de esquema segue expand/contract.
import { sql } from 'drizzle-orm'
import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import type { CitacaoDoChat } from '../contratos/chat'
import type { CamposAnalise, PaginasSemTexto, Risco } from '../contratos/analise'
import type { ResultadoFinanceiro } from '../contratos/regras'

const booleano = (nome: string) => integer(nome, { mode: 'boolean' })
const json = <T>(nome: string) => text(nome, { mode: 'json' }).$type<T>()
/** Data ISO 8601 UTC. */
const data = (nome: string) => text(nome)
const agoraIso = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
const criadoEm = (nome = 'criado_em') => data(nome).notNull().default(agoraIso)

// Login (Better Auth) ------------------------------------------------------------------------------

export const usuario = sqliteTable(
  'usuario',
  {
    id: text('id').primaryKey(),
    nome: text('nome').notNull(),
    email: text('email').notNull(),
    emailVerificado: booleano('email_verificado').notNull().default(false),
    imagem: text('imagem'),
    /** D35: `usuario`, `especialista` ou `fundador`. */
    papel: text('papel').notNull().default('usuario'),
    /** Pedido de exclusão (operacao.md §4): a manutenção apaga a partir desta data. */
    apagarEm: data('apagar_em'),
    criadoEm: data('criado_em').notNull(),
    atualizadoEm: data('atualizado_em').notNull(),
  },
  (t) => [uniqueIndex('usuario_email_uq').on(t.email)],
)

export const sessao = sqliteTable(
  'sessao',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    expiraEm: data('expira_em').notNull(),
    ip: text('ip'),
    agenteUsuario: text('agente_usuario'),
    criadoEm: data('criado_em').notNull(),
    atualizadoEm: data('atualizado_em').notNull(),
  },
  (t) => [uniqueIndex('sessao_token_uq').on(t.token), index('sessao_usuario_idx').on(t.usuarioId)],
)

export const conta = sqliteTable(
  'conta',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    idNoProvedor: text('id_no_provedor').notNull(),
    provedor: text('provedor').notNull(),
    tokenAcesso: text('token_acesso'),
    tokenRenovacao: text('token_renovacao'),
    tokenId: text('token_id'),
    tokenAcessoExpiraEm: data('token_acesso_expira_em'),
    tokenRenovacaoExpiraEm: data('token_renovacao_expira_em'),
    escopo: text('escopo'),
    senha: text('senha'),
    criadoEm: data('criado_em').notNull(),
    atualizadoEm: data('atualizado_em').notNull(),
  },
  (t) => [index('conta_usuario_idx').on(t.usuarioId)],
)

export const verificacao = sqliteTable(
  'verificacao',
  {
    id: text('id').primaryKey(),
    identificador: text('identificador').notNull(),
    valor: text('valor').notNull(),
    expiraEm: data('expira_em').notNull(),
    criadoEm: data('criado_em').notNull(),
    atualizadoEm: data('atualizado_em').notNull(),
  },
  (t) => [index('verificacao_identificador_idx').on(t.identificador)],
)

// Catálogo ---------------------------------------------------------------------------------------

export const fonte = sqliteTable('fonte', {
  id: text('id').primaryKey(),
  nome: text('nome').notNull(),
  ativa: booleano('ativa').notNull().default(false),
  robotsOk: booleano('robots_ok').notNull().default(false),
  tosRevisadoEm: data('tos_revisado_em'),
  ultimaColetaEm: data('ultima_coleta_em'),
  ultimaColetaItens: integer('ultima_coleta_itens'),
  ultimaColetaErro: text('ultima_coleta_erro'),
})

export const imovel = sqliteTable(
  'imovel',
  {
    id: text('id').primaryKey(),
    fonteId: text('fonte_id')
      .notNull()
      .references(() => fonte.id),
    chaveFonte: text('chave_fonte').notNull(),
    natureza: text('natureza').notNull().default('desconhecida'),
    modalidade: text('modalidade').notNull(),
    status: text('status').notNull().default('ativo'),
    uf: text('uf').notNull(),
    cidade: text('cidade').notNull(),
    bairro: text('bairro'),
    distrito: text('distrito'),
    endereco: text('endereco'),
    enderecoNormalizado: text('endereco_normalizado'),
    cep: text('cep'),
    lat: real('lat'),
    lng: real('lng'),
    geoPrecisao: text('geo_precisao'),
    geohash6: text('geohash6'),
    /** `geocodebr` (lote offline) ou `opencage` (fallback). Migration 0007. */
    geoFonte: text('geo_fonte'),
    /** Quando o fallback online foi tentado (com ou sem resultado); nulo = nunca. Migration 0007. */
    geoFallbackEm: data('geo_fallback_em'),
    /** Quando a coordenada atual foi gravada (lote offline ou fallback). Migration 0008. */
    geoEm: data('geo_em'),
    tipo: text('tipo').notNull(),
    areaPrivativaM2: real('area_privativa_m2'),
    areaTotalM2: real('area_total_m2'),
    quartos: integer('quartos'),
    vagas: integer('vagas'),
    precoCentavos: integer('preco_centavos'),
    avaliacaoCentavos: integer('avaliacao_centavos'),
    desconto: real('desconto'),
    aceitaFinanciamento: booleano('aceita_financiamento'),
    dataLeilao1: data('data_leilao_1'),
    dataLeilao2: data('data_leilao_2'),
    comitente: text('comitente'),
    leiloeiro: text('leiloeiro'),
    linkOficial: text('link_oficial').notNull(),
    editalId: text('edital_id'),
    analiseId: text('analise_id'),
    /** Quando a fila `documentos` pediu a última análise (0005; `marcarAnalisePedida`). */
    analisePedidaEm: data('analise_pedida_em'),
    /** Ids (ordenados) dos documentos daquele pedido: o mesmo conjunto não pede de novo. */
    analisePedidaDocumentos: json<string[]>('analise_pedida_documentos'),
    vistoPrimeiroEm: criadoEm('visto_primeiro_em'),
    vistoUltimoEm: criadoEm('visto_ultimo_em'),
    hashConteudo: text('hash_conteudo'),
  },
  (t) => [
    uniqueIndex('imovel_fonte_chave_uq').on(t.fonteId, t.chaveFonte),
    index('imovel_uf_cidade_status_idx').on(t.uf, t.cidade, t.status),
    index('imovel_geohash6_idx').on(t.geohash6),
    index('imovel_status_modalidade_idx').on(t.status, t.modalidade),
    index('imovel_geo_fallback_em_idx').on(t.geoFallbackEm),
    index('imovel_geo_em_idx').on(t.geoEm),
  ],
)

export const imovelEvento = sqliteTable(
  'imovel_evento',
  {
    id: text('id').primaryKey(),
    imovelId: text('imovel_id')
      .notNull()
      .references(() => imovel.id, { onDelete: 'cascade' }),
    /** `novo` / `preco` / `praca` / `status` / `documento` */
    tipo: text('tipo').notNull(),
    antes: json<unknown>('antes'),
    depois: json<unknown>('depois'),
    em: criadoEm('em'),
  },
  (t) => [index('imovel_evento_imovel_em_idx').on(t.imovelId, t.em)],
)

export const imovelFoto = sqliteTable(
  'imovel_foto',
  {
    id: text('id').primaryKey(),
    imovelId: text('imovel_id')
      .notNull()
      .references(() => imovel.id, { onDelete: 'cascade' }),
    r2Key: text('r2_key'),
    urlOrigem: text('url_origem').notNull(),
    credito: text('credito'),
    ordem: integer('ordem').notNull().default(0),
    apagarEm: data('apagar_em'),
  },
  (t) => [index('imovel_foto_imovel_idx').on(t.imovelId)],
)

export const editalCaixa = sqliteTable('edital_caixa', {
  numero: text('numero').primaryKey(),
  url: text('url').notNull(),
  documentoId: text('documento_id'),
  leiloeiro: text('leiloeiro'),
  siteLeiloeiro: text('site_leiloeiro'),
  dataLeilao1: data('data_leilao_1'),
  dataLeilao2: data('data_leilao_2'),
  idsImoveis: json<string[]>('ids_imoveis')
    .notNull()
    .default(sql`'[]'`),
  indexadoEm: data('indexado_em'),
})

/**
 * Mista: `usuario_id` nulo = documento coletado (catálogo); preenchido = upload (F8).
 *
 * `sha256` é único POR DONO (pedido serial #16): dois usuários podem subir o mesmo PDF, e um upload
 * pode repetir um edital do catálogo. No SQLite, `null` não colide em índice único, então são dois
 * índices parciais: (usuario_id, sha256) nas linhas com dono e (sha256) nas do catálogo. O upsert
 * precisa citar o índice com o mesmo `where` (`ALVO_DOCUMENTO_*` em `./dono.ts`).
 */
export const documento = sqliteTable(
  'documento',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id').references(() => usuario.id, { onDelete: 'cascade' }),
    tipo: text('tipo').notNull(),
    /** `coleta` / `upload` */
    origem: text('origem').notNull(),
    urlOrigem: text('url_origem'),
    sha256: text('sha256').notNull(),
    r2Key: text('r2_key').notNull(),
    paginas: integer('paginas'),
    paginasEscaneadas: integer('paginas_escaneadas'),
    textoR2Key: text('texto_r2_key'),
    /** `pendente` / `pronto` / `falhou` */
    textoStatus: text('texto_status').notNull().default('pendente'),
    criadoEm: criadoEm(),
    apagarEm: data('apagar_em'),
  },
  (t) => [
    uniqueIndex('documento_usuario_sha256_uq')
      .on(t.usuarioId, t.sha256)
      .where(sql`usuario_id is not null`),
    uniqueIndex('documento_catalogo_sha256_uq')
      .on(t.sha256)
      .where(sql`usuario_id is null`),
  ],
)

export const imovelDocumento = sqliteTable(
  'imovel_documento',
  {
    imovelId: text('imovel_id')
      .notNull()
      .references(() => imovel.id, { onDelete: 'cascade' }),
    documentoId: text('documento_id')
      .notNull()
      .references(() => documento.id, { onDelete: 'cascade' }),
    /** `edital` / `matricula` / `regras_modalidade` / `outro` */
    papel: text('papel').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.imovelId, t.documentoId] }),
    index('imovel_documento_documento_idx').on(t.documentoId),
  ],
)

export const loteAnalise = sqliteTable(
  'lote_analise',
  {
    id: text('id').primaryKey(),
    batchIdAnthropic: text('batch_id_anthropic'),
    /** `montando` / `enviado` / `concluido` / `falhou` (`StatusLote`) */
    status: text('status').notNull().default('montando'),
    /** `extracao` / `riscos` (`EtapaDoLote`, 0005) */
    etapa: text('etapa').notNull().default('extracao'),
    itens: json<string[]>('itens')
      .notNull()
      .default(sql`'[]'`),
    /** Sem default no SQL (o ALTER TABLE do SQLite não aceita); o Drizzle preenche. */
    criadoEm: data('criado_em').$defaultFn(() => new Date().toISOString()),
    enviadoEm: data('enviado_em'),
    concluidoEm: data('concluido_em'),
    custoUsd: real('custo_usd'),
    erro: text('erro'),
  },
  (t) => [index('lote_analise_status_idx').on(t.status)],
)

/** Mista: `usuario_id` nulo = análise do catálogo; preenchido = upload (F8). */
export const analise = sqliteTable(
  'analise',
  {
    id: text('id').primaryKey(),
    imovelId: text('imovel_id').references(() => imovel.id, { onDelete: 'set null' }),
    usuarioId: text('usuario_id').references(() => usuario.id, { onDelete: 'cascade' }),
    documentoIds: json<string[]>('documento_ids')
      .notNull()
      .default(sql`'[]'`),
    campos: json<CamposAnalise>('campos'),
    riscos: json<Risco[]>('riscos'),
    resumo: text('resumo'),
    versaoPrompt: text('versao_prompt').notNull(),
    /** `Analise.modelos` (contratos.md §2): lista dos modelos usados. */
    modelos: json<string[]>('modelos')
      .notNull()
      .default(sql`'[]'`),
    custoUsd: real('custo_usd').notNull().default(0),
    status: text('status').notNull().default('pendente'),
    loteId: text('lote_id'),
    criadaEm: criadoEm('criada_em'),
    /** Por que falhou (status `falhou`), para o painel. Sem dado pessoal. */
    erro: text('erro'),
    concluidaEm: data('concluida_em'),
    /** `Analise.paginasSemTexto` (pedido #55): páginas escaneadas que ficaram sem texto. */
    paginasSemTexto: json<PaginasSemTexto[]>('paginas_sem_texto'),
  },
  (t) => [index('analise_imovel_idx').on(t.imovelId), index('analise_status_idx').on(t.status)],
)

export const campoRevisao = sqliteTable(
  'campo_revisao',
  {
    id: text('id').primaryKey(),
    analiseId: text('analise_id')
      .notNull()
      .references(() => analise.id, { onDelete: 'cascade' }),
    /** Chave do contrato (`ChaveCampo`). */
    campo: text('campo').notNull(),
    /** `MotivoRevisao` */
    motivo: text('motivo').notNull(),
    valorSugerido: json<unknown>('valor_sugerido'),
    valorCorrigido: json<unknown>('valor_corrigido'),
    revisadoPor: text('revisado_por'),
    revisadoEm: data('revisado_em'),
    /** Sem default no SQL (ALTER TABLE, 0005); o Drizzle preenche. */
    criadoEm: data('criado_em').$defaultFn(() => new Date().toISOString()),
  },
  (t) => [
    index('campo_revisao_pendente_idx')
      .on(t.revisadoEm)
      .where(sql`revisado_em is null`),
    index('campo_revisao_analise_idx').on(t.analiseId),
    /** Uma revisão aberta por campo de cada análise (a fila `analise` repete mensagens). */
    uniqueIndex('campo_revisao_aberta_uq')
      .on(t.analiseId, t.campo)
      .where(sql`revisado_em is null`),
  ],
)

/**
 * Uma linha por chamada de IA (analise.md §8; 0005): custo do dia (alerta `custo_ia_alerta_usd_dia`)
 * e por imóvel (painel). Global e sem dado pessoal: a análise de upload some com a conta e a linha
 * fica com `analise_id` nulo.
 */
export const custoIa = sqliteTable(
  'custo_ia',
  {
    id: text('id').primaryKey(),
    em: criadoEm('em'),
    /** `anthropic` / `openrouter` (`ProvedorDeIa`) */
    provedor: text('provedor').notNull(),
    modelo: text('modelo').notNull(),
    /** `OperacaoDeIa`: `transcricao`, `extracao`, `reextracao`, `jev`, `riscos`, `chat` */
    operacao: text('operacao').notNull(),
    analiseId: text('analise_id').references(() => analise.id, { onDelete: 'set null' }),
    imovelId: text('imovel_id').references(() => imovel.id, { onDelete: 'set null' }),
    /** Veio da Batch API (50% de desconto). */
    lote: booleano('lote').notNull().default(false),
    tokensEntrada: integer('tokens_entrada').notNull().default(0),
    tokensSaida: integer('tokens_saida').notNull().default(0),
    tokensEmCache: integer('tokens_em_cache').notNull().default(0),
    custoUsd: real('custo_usd').notNull(),
  },
  (t) => [index('custo_ia_em_idx').on(t.em), index('custo_ia_imovel_idx').on(t.imovelId)],
)

export const processoCitado = sqliteTable(
  'processo_citado',
  {
    id: text('id').primaryKey(),
    analiseId: text('analise_id')
      .notNull()
      .references(() => analise.id, { onDelete: 'cascade' }),
    /** Com máscara (`numeroCnjCanonico`); em `numero_invalido`, o texto como veio da análise. */
    numeroCnj: text('numero_cnj').notNull(),
    /** Alias do DataJud (`tjsp`, `trf3`…). */
    tribunal: text('tribunal'),
    classe: text('classe'),
    ultimoMovimento: text('ultimo_movimento'),
    ultimoMovimentoEm: data('ultimo_movimento_em'),
    /** Última vez que o tribunal respondeu (encontrado ou não). */
    consultadoEm: data('consultado_em'),
    /** Descrição curta da análise. Migration 0007. */
    descricao: text('descricao'),
    /** `SituacaoProcesso` (shared/contratos/mercado.ts). Migration 0007. */
    situacao: text('situacao').notNull().default('pendente'),
    /** Última tentativa de consulta, inclusive com o tribunal fora do ar. Migration 0007. */
    tentadoEm: data('tentado_em'),
  },
  (t) => [
    index('processo_citado_analise_idx').on(t.analiseId),
    uniqueIndex('processo_citado_analise_numero_uq').on(t.analiseId, t.numeroCnj),
  ],
)

export const precoM2 = sqliteTable(
  'preco_m2',
  {
    id: text('id').primaryKey(),
    municipio: text('municipio').notNull(),
    distrito: text('distrito').notNull().default(''),
    tipo: text('tipo').notNull(),
    /** `mercado` / `arrematacao` */
    natureza: text('natureza').notNull(),
    medianaCentavosM2: integer('mediana_centavos_m2').notNull(),
    n: integer('n').notNull(),
    periodoInicio: text('periodo_inicio').notNull(),
    periodoFim: text('periodo_fim').notNull(),
    fonte: text('fonte').notNull(),
  },
  (t) => [uniqueIndex('preco_m2_uq').on(t.municipio, t.distrito, t.tipo, t.natureza, t.periodoFim)],
)

export const aluguelM2 = sqliteTable(
  'aluguel_m2',
  {
    municipio: text('municipio').notNull(),
    uf: text('uf').notNull(),
    /** 0 = todos os dormitórios (contrato: "nulo = todos"; 0 porque a chave primária não aceita nulo). */
    dormitorios: integer('dormitorios').notNull().default(0),
    centavosM2: integer('centavos_m2').notNull(),
    referencia: text('referencia').notNull(),
  },
  (t) => [primaryKey({ columns: [t.municipio, t.uf, t.dormitorios, t.referencia] })],
)

export const enriquecimento = sqliteTable('enriquecimento', {
  imovelId: text('imovel_id')
    .primaryKey()
    .references(() => imovel.id, { onDelete: 'cascade' }),
  alagamentoDistM: real('alagamento_dist_m'),
  scoreLocalizacao: real('score_localizacao'),
  detalhes: json<Record<string, unknown>>('detalhes')
    .notNull()
    .default(sql`'{}'`),
  calculadoEm: criadoEm('calculado_em'),
})

export const premissa = sqliteTable('premissa', {
  chave: text('chave').primaryKey(),
  /** Número em texto (ou nível de reforma em `reforma_padrao`). */
  valor: text('valor').notNull(),
  descricao: text('descricao').notNull(),
  fonte: text('fonte').notNull(),
  atualizadoPor: text('atualizado_por'),
  atualizadoEm: criadoEm('atualizado_em'),
})

export const regraModalidade = sqliteTable('regra_modalidade', {
  modalidade: text('modalidade').primaryKey(),
  textoMd: text('texto_md').notNull(),
  citacaoFonte: text('citacao_fonte'),
  revisadoPor: text('revisado_por'),
  revisadoEm: data('revisado_em'),
})

export const glossario = sqliteTable('glossario', {
  chave: text('chave').primaryKey(),
  termo: text('termo').notNull(),
  curto: text('curto').notNull(),
  longoMd: text('longo_md'),
  publicado: booleano('publicado').notNull().default(false),
})

export const flag = sqliteTable('flag', {
  chave: text('chave').primaryKey(),
  ligada: booleano('ligada').notNull().default(false),
  escopo: json<{ usuarioIds?: string[] }>('escopo'),
  atualizadoPor: text('atualizado_por'),
  atualizadoEm: criadoEm('atualizado_em'),
})

// Por usuário ------------------------------------------------------------------------------------

export const perfilFinanceiro = sqliteTable(
  'perfil_financeiro',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    nome: text('nome').notNull(),
    /** AES-GCM (CHAVE_CIFRA_PERFIL) dos valores em R$: dinheiro, renda, FGTS. */
    dadosCifrados: text('dados_cifrados').notNull(),
    objetivo: text('objetivo').notNull(),
    cidades: json<{ uf: string; cidade: string; bairros?: string[] }[]>('cidades').notNull(),
    tipos: json<string[]>('tipos').notNull(),
    aceitaOcupado: booleano('aceita_ocupado').notNull().default(false),
    aceitaReforma: text('aceita_reforma').notNull().default('leve'),
    margemAlvo: real('margem_alvo').notNull(),
    yieldAlvo: real('yield_alvo'),
    criadoEm: criadoEm(),
  },
  (t) => [index('perfil_financeiro_usuario_idx').on(t.usuarioId)],
)

/** Por usuário pelo perfil (`perfil_id` → `perfil_financeiro.usuario_id`). */
export const compatibilidade = sqliteTable(
  'compatibilidade',
  {
    perfilId: text('perfil_id')
      .notNull()
      .references(() => perfilFinanceiro.id, { onDelete: 'cascade' }),
    imovelId: text('imovel_id')
      .notNull()
      .references(() => imovel.id, { onDelete: 'cascade' }),
    resultado: text('resultado').notNull(),
    nota: real('nota').notNull(),
    motivos: json<{ codigo: string; texto: string; peso: number }[]>('motivos').notNull(),
    financeiro: json<ResultadoFinanceiro>('financeiro').notNull(),
    calculadaEm: criadoEm('calculada_em'),
    /**
     * Transição do resultado (notificacoes.md §1, para os alertas): o resultado antes da última
     * mudança (nulo = nunca mudou desde o primeiro cálculo) e quando o resultado atual começou.
     * Mantidos por `entreUsuarios().gravarCompatibilidades`. Migration 0004.
     */
    resultadoAnterior: text('resultado_anterior'),
    resultadoMudouEm: data('resultado_mudou_em'),
  },
  (t) => [
    primaryKey({ columns: [t.perfilId, t.imovelId] }),
    index('compatibilidade_perfil_resultado_nota_idx').on(t.perfilId, t.resultado, t.nota),
  ],
)

export const ajusteUsuario = sqliteTable(
  'ajuste_usuario',
  {
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    imovelId: text('imovel_id')
      .notNull()
      .references(() => imovel.id, { onDelete: 'cascade' }),
    chave: text('chave').notNull(),
    /** JSON do valor (número, texto ou booleano). */
    valor: text('valor').notNull(),
    em: criadoEm('em'),
  },
  (t) => [primaryKey({ columns: [t.usuarioId, t.imovelId, t.chave] })],
)

export const favorito = sqliteTable(
  'favorito',
  {
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    imovelId: text('imovel_id')
      .notNull()
      .references(() => imovel.id, { onDelete: 'cascade' }),
    criadoEm: criadoEm(),
  },
  (t) => [primaryKey({ columns: [t.usuarioId, t.imovelId] })],
)

export const chatMensagem = sqliteTable(
  'chat_mensagem',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    /** Conversa sobre um imóvel do catálogo (F14). Exatamente um de `imovel_id`/`analise_id`. */
    imovelId: text('imovel_id').references(() => imovel.id, { onDelete: 'cascade' }),
    /** Não usado desde a 0009 (a conversa do upload é pela `analise_id`); fica por expand/contract. */
    documentoId: text('documento_id').references(() => documento.id, { onDelete: 'cascade' }),
    /** `usuario` / `assistente` (`PapelDoChat`) */
    papel: text('papel').notNull(),
    texto: text('texto').notNull(),
    /** `CitacaoDoChat[]` (a `Citacao` + as posições no `texto`); vazio na pergunta. */
    citacoes: json<CitacaoDoChat[]>('citacoes')
      .notNull()
      .default(sql`'[]'`),
    tokensEntrada: integer('tokens_entrada'),
    tokensSaida: integer('tokens_saida'),
    criadoEm: criadoEm(),
    /** Conversa sobre a análise de um upload do próprio usuário (F8 + F14). Migration 0009. */
    analiseId: text('analise_id').references(() => analise.id, { onDelete: 'cascade' }),
  },
  (t) => [
    index('chat_mensagem_usuario_imovel_idx').on(t.usuarioId, t.imovelId),
    index('chat_mensagem_usuario_analise_idx').on(t.usuarioId, t.analiseId),
  ],
)

export const cotaUso = sqliteTable(
  'cota_uso',
  {
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    /** `chat` / `upload` */
    recurso: text('recurso').notNull(),
    /** AAAA-MM */
    periodo: text('periodo').notNull(),
    usados: integer('usados').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.usuarioId, t.recurso, t.periodo] })],
)

/** M1. Versão enxuta da do Garimpo (D20): só o que o checkout e o plano efetivo precisam. */
export const assinatura = sqliteTable(
  'assinatura',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    plano: text('plano').notNull(),
    estado: text('estado').notNull(),
    meio: text('meio').notNull(),
    provedor: text('provedor'),
    ciclo: text('ciclo').notNull().default('mensal'),
    precoCentavos: integer('preco_centavos').notNull(),
    idDoClienteNoProvedor: text('id_do_cliente_no_provedor'),
    idNoProvedor: text('id_no_provedor'),
    iniciadaEm: data('iniciada_em'),
    periodoAte: data('periodo_ate'),
    proximaCobrancaEm: data('proxima_cobranca_em'),
    canceladaEm: data('cancelada_em'),
    criadoEm: criadoEm(),
    atualizadoEm: criadoEm('atualizado_em'),
  },
  (t) => [
    uniqueIndex('assinatura_usuario_uq').on(t.usuarioId),
    index('assinatura_estado_idx').on(t.estado, t.periodoAte),
  ],
)

/** M1. Versão enxuta da do Garimpo (D20). */
export const pagamento = sqliteTable(
  'pagamento',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    assinaturaId: text('assinatura_id').references(() => assinatura.id, { onDelete: 'set null' }),
    estado: text('estado').notNull(),
    meio: text('meio').notNull(),
    provedor: text('provedor').notNull(),
    valorCentavos: integer('valor_centavos').notNull(),
    idNoProvedor: text('id_no_provedor'),
    pagoEm: data('pago_em'),
    criadoEm: criadoEm(),
  },
  (t) => [
    index('pagamento_usuario_idx').on(t.usuarioId),
    uniqueIndex('pagamento_provedor_uq').on(t.provedor, t.idNoProvedor),
  ],
)

export const preferenciaNotificacao = sqliteTable(
  'preferencia_notificacao',
  {
    usuarioId: text('usuario_id')
      .primaryKey()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    emailLigado: booleano('email_ligado').notNull().default(true),
    whatsappLigado: booleano('whatsapp_ligado').notNull().default(false),
    /** `imediato` / `diario` / `semanal` */
    frequencia: text('frequencia').notNull().default('diario'),
    whatsappE164: text('whatsapp_e164'),
    optinWhatsappEm: data('optin_whatsapp_em'),
    descadastroToken: text('descadastro_token').notNull(),
  },
  (t) => [uniqueIndex('preferencia_notificacao_token_uq').on(t.descadastroToken)],
)

/**
 * Imóvel a avisar num alerta ou resumo (notificacoes.md §2; 0010, pedido #82). PK = chave de
 * idempotência `usuario:imovel:motivo` (+ `referencia`). `chave_mensagem` nulo = pendente; preenchido
 * = agrupado na mensagem com essa `notificacao.chave_idempotencia`. Acesso por `./notificacoes.ts`.
 */
export const alertaItem = sqliteTable(
  'alerta_item',
  {
    usuarioId: text('usuario_id')
      .notNull()
      .references(() => usuario.id, { onDelete: 'cascade' }),
    imovelId: text('imovel_id')
      .notNull()
      .references(() => imovel.id, { onDelete: 'cascade' }),
    /** `MotivoDeAlerta` */
    motivo: text('motivo').notNull(),
    /** Distingue repetições do mesmo motivo (ex.: id do `imovel_evento`); `''` = uma vez só. */
    referencia: text('referencia').notNull().default(''),
    perfilId: text('perfil_id').references(() => perfilFinanceiro.id, { onDelete: 'set null' }),
    registradoEm: criadoEm('registrado_em'),
    chaveMensagem: text('chave_mensagem'),
    agrupadoEm: data('agrupado_em'),
  },
  (t) => [
    primaryKey({ columns: [t.usuarioId, t.imovelId, t.motivo, t.referencia] }),
    index('alerta_item_pendente_idx')
      .on(t.usuarioId, t.registradoEm)
      .where(sql`chave_mensagem is null`),
    index('alerta_item_mensagem_idx').on(t.chaveMensagem),
  ],
)

// Operação (sem dono de usuário) ----------------------------------------------------------------

export const convite = sqliteTable(
  'convite',
  {
    id: text('id').primaryKey(),
    email: text('email'),
    whatsapp: text('whatsapp'),
    criadoPor: text('criado_por'),
    usadoPor: text('usado_por').references(() => usuario.id, { onDelete: 'set null' }),
    usadoEm: data('usado_em'),
    expiraEm: data('expira_em'),
  },
  (t) => [
    uniqueIndex('convite_email_uq').on(t.email),
    uniqueIndex('convite_whatsapp_uq').on(t.whatsapp),
  ],
)

export const listaEspera = sqliteTable(
  'lista_espera',
  {
    id: text('id').primaryKey(),
    /** Sempre em minúsculas. */
    email: text('email').notNull(),
    aceiteVersao: text('aceite_versao').notNull(),
    aceiteEm: data('aceite_em').notNull(),
    criadoEm: criadoEm(),
    convidadoEm: data('convidado_em'),
  },
  (t) => [uniqueIndex('lista_espera_email_uq').on(t.email)],
)

export const lead = sqliteTable(
  'lead',
  {
    id: text('id').primaryKey(),
    /** `isca_a` / `isca_b` */
    origem: text('origem').notNull(),
    nome: text('nome'),
    whatsapp: text('whatsapp'),
    email: text('email'),
    optinEm: data('optin_em'),
    validadoEm: data('validado_em'),
    usuarioId: text('usuario_id').references(() => usuario.id, { onDelete: 'set null' }),
  },
  (t) => [uniqueIndex('lead_whatsapp_uq').on(t.whatsapp)],
)

export const notificacao = sqliteTable(
  'notificacao',
  {
    id: text('id').primaryKey(),
    /**
     * `usuario` / `lead` / `lista_espera` / `convite`. Vem de `MensagemSaida.dados.destinoTipo` e
     * `dados.destinoId` (contratos.md §5, fila `notificar`). Texto livre: sem migration.
     */
    destinoTipo: text('destino_tipo').notNull(),
    destinoId: text('destino_id').notNull(),
    /** `email` / `whatsapp` */
    canal: text('canal').notNull(),
    modelo: text('modelo').notNull(),
    chaveIdempotencia: text('chave_idempotencia').notNull(),
    /** `pendente` / `enviado` / `falhou` / `suprimido` */
    status: text('status').notNull().default('pendente'),
    enviadoEm: data('enviado_em'),
    erro: text('erro'),
  },
  (t) => [uniqueIndex('notificacao_chave_uq').on(t.chaveIdempotencia)],
)

/** Mista: `usuario_id` nulo = evento anônimo (ex.: lista de espera). Nunca dado pessoal nas props. */
export const rastreioEvento = sqliteTable(
  'rastreio_evento',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id').references(() => usuario.id, { onDelete: 'cascade' }),
    nome: text('nome').notNull(),
    props: json<Record<string, unknown>>('props')
      .notNull()
      .default(sql`'{}'`),
    em: criadoEm('em'),
  },
  (t) => [index('rastreio_evento_nome_em_idx').on(t.nome, t.em)],
)

/**
 * Mensagens que esgotaram as tentativas numa fila (DLQ `leiloes-<fila>-mortas`). O motor grava e alerta a
 * equipe; o painel mostra e marca como resolvida. Fora do contrato §4: pedido serial #3.
 */
export const mensagemMorta = sqliteTable(
  'mensagem_morta',
  {
    id: text('id').primaryKey(),
    fila: text('fila').notNull(),
    corpo: json<unknown>('corpo'),
    tentativas: integer('tentativas').notNull(),
    erro: text('erro'),
    recebidaEm: criadoEm('recebida_em'),
    resolvidaEm: data('resolvida_em'),
  },
  (t) => [index('mensagem_morta_pendente_idx').on(t.resolvidaEm, t.recebidaEm)],
)

/**
 * Registro de acesso (Marco Civil da Internet, art. 15; decisão do fundador, 14/12/2026): IP, data e
 * hora de cada entrada (sessão criada). Fica 6 meses e sai na manutenção das 03:00, mesmo depois de a
 * conta ser apagada (obrigação legal, LGPD art. 16, I). Por isso `usuario_id` não tem chave
 * estrangeira e a tabela é global (rotina da plataforma; nenhuma tela lê).
 */
export const registroAcesso = sqliteTable(
  'registro_acesso',
  {
    id: text('id').primaryKey(),
    usuarioId: text('usuario_id').notNull(),
    ip: text('ip'),
    criadoEm: data('criado_em').notNull(),
  },
  (t) => [index('registro_acesso_criado_idx').on(t.criadoEm)],
)

// Classificação para a camada de dados -----------------------------------------------------------

/** Tabelas com `usuario_id` obrigatório: só por `doUsuario` (ou `entreUsuarios` em rotinas). */
export const TABELAS_DO_USUARIO = {
  sessao,
  conta,
  perfilFinanceiro,
  ajusteUsuario,
  favorito,
  chatMensagem,
  cotaUso,
  assinatura,
  pagamento,
  preferenciaNotificacao,
  alertaItem,
} as const

/** Tabelas com `usuario_id` nulo (catálogo) ou preenchido (do usuário). */
export const TABELAS_MISTAS = { documento, analise, rastreioEvento } as const

/** Catálogo e operação: sem dono de usuário. */
export const TABELAS_GLOBAIS = {
  fonte,
  imovel,
  imovelEvento,
  imovelFoto,
  editalCaixa,
  imovelDocumento,
  loteAnalise,
  campoRevisao,
  custoIa,
  processoCitado,
  precoM2,
  aluguelM2,
  enriquecimento,
  premissa,
  regraModalidade,
  glossario,
  flag,
  convite,
  listaEspera,
  lead,
  notificacao,
  mensagemMorta,
  registroAcesso,
} as const
