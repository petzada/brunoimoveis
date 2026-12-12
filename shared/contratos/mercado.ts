// Mercado, geocodificação, mapa e processos citados (fatia 3; mercado.md, coleta.md §7,
// contratos.md §2). Fonte única: mudar aqui é tarefa serial.
//
// Quem usa:
// - frente A (A5): `ResultadoGeocodificacao`, `chaveDeLugar` (distrito do imóvel);
// - frente D: `PrecoM2`, `AluguelM2` (D.1, D.2), `ConsultaDatajud`, `respostaDatajudSchema`,
//   `numeroCnjCanonico` (D.3);
// - frente I2: `PinDoMapa`, `caixaDoMapaSchema` (`/api/mapa`) e `ProcessoCitadoConsultado` (ficha).
import { z } from 'zod'
import type { AmbienteComum } from './ambiente'
import { tipoImovelSchema, ufSchema, type TipoImovel, type Uf } from './dominio'
import { PRECISOES_GEO, type PrecisaoGeo } from './portas'
import { RESULTADOS_COMPATIBILIDADE, type ResultadoCompatibilidade } from './regras'

const centavos = z.number().int().nonnegative()
const dataIsoDia = z.iso.date()
const anoMes = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'AAAA-MM')

// Lugares --------------------------------------------------------------------------------------

/**
 * Chave de município e distrito nas tabelas de mercado e em `imovel.distrito`: caixa alta, sem
 * acento, espaços simples (`"São Paulo"` → `"SAO PAULO"`, `"Jardim Ângela"` → `"JARDIM ANGELA"`). É a
 * grafia do CSV da Caixa. Quem grava (A no distrito do imóvel, D em `preco_m2`/`aluguel_m2`) e quem
 * lê usa esta função, senão o cruzamento falha em silêncio.
 */
export function chaveDeLugar(nome: string): string {
  return nome
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/[’'`´]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

const chaveDeLugarSchema = z
  .string()
  .refine((valor) => valor === chaveDeLugar(valor), 'use chaveDeLugar() (caixa alta, sem acento)')

// Preço do m² (D41, D43; mercado.md §1) --------------------------------------------------------

/** `mercado` = compra e venda; `arrematacao` = arrematação e resolução da alienação fiduciária. */
export const NATUREZAS_PRECO_M2 = ['mercado', 'arrematacao'] as const
export type NaturezaPrecoM2 = (typeof NATUREZAS_PRECO_M2)[number]

/** Distrito "município inteiro" em `preco_m2.distrito` (a chave única não aceita nulo). */
export const MUNICIPIO_INTEIRO = ''

/**
 * Uma linha de `preco_m2`: mediana de R$/m² (já em área privativa, depois do fator de área) dos
 * últimos 12 meses por município, distrito, tipo e natureza. Chave única: (municipio, distrito, tipo,
 * natureza, periodoFim): gravar de novo o mesmo período substitui.
 */
export interface PrecoM2 {
  municipio: string // chaveDeLugar
  distrito: string // chaveDeLugar; MUNICIPIO_INTEIRO = município todo
  tipo: TipoImovel // M0: apartamento e casa
  natureza: NaturezaPrecoM2
  medianaCentavosM2: number
  n: number
  periodoInicio: string // AAAA-MM-DD
  periodoFim: string // AAAA-MM-DD
  fonte: string // ex.: 'itbi_sp'
}

export const precoM2Schema = z.object({
  municipio: chaveDeLugarSchema.pipe(z.string().min(1)),
  distrito: chaveDeLugarSchema,
  tipo: tipoImovelSchema,
  natureza: z.enum(NATUREZAS_PRECO_M2),
  medianaCentavosM2: centavos.positive(),
  n: z.number().int().positive(),
  periodoInicio: dataIsoDia,
  periodoFim: dataIsoDia,
  fonte: z.string().min(1),
}) satisfies z.ZodType<PrecoM2>

// Aluguel (D32; mercado.md §2) -----------------------------------------------------------------

/** Dormitórios "todos" em `aluguel_m2.dormitorios` (a chave primária não aceita nulo). */
export const TODOS_OS_DORMITORIOS = 0

/** Uma linha de `aluguel_m2`: R$/m² de locação residencial do FipeZAP por cidade (e dormitórios). */
export interface AluguelM2 {
  municipio: string // chaveDeLugar
  uf: Uf
  dormitorios: number // TODOS_OS_DORMITORIOS = todos
  centavosM2: number
  referencia: string // AAAA-MM (o crédito na ficha: "Fonte: Índice FipeZAP (mês/ano)")
}

export const aluguelM2Schema = z.object({
  municipio: chaveDeLugarSchema.pipe(z.string().min(1)),
  uf: ufSchema,
  dormitorios: z.number().int().min(0).max(4),
  centavosM2: centavos.positive(),
  referencia: anoMes,
}) satisfies z.ZodType<AluguelM2>

// Geocodificação (D40; coleta.md §7) -----------------------------------------------------------

/** De onde veio a coordenada: lote offline (R + geocodebr, CNEFE) ou fallback online (OpenCage). */
export const FONTES_GEO = ['geocodebr', 'opencage'] as const
export type FonteGeo = (typeof FONTES_GEO)[number]

/** Precisões que não vão para o fallback online (coleta.md §7). */
export const PRECISOES_GEO_BOAS = ['numero', 'logradouro'] as const satisfies readonly PrecisaoGeo[]

/** Limite diário do OpenCage no plano grátis (coleta.md §7). */
export const LIMITE_DIARIO_OPENCAGE = 2500

/** O que a geocodificação grava no imóvel (`gravarGeocodificacao`). */
export interface ResultadoGeocodificacao {
  lat: number
  lng: number
  precisao: PrecisaoGeo
  fonte: FonteGeo
  /** Distrito (ponto-em-polígono; `chaveDeLugar`). Nulo fora de SP ou sem polígono. */
  distrito?: string | null
  /** Geohash de 6 caracteres. Ausente: a camada de dados calcula a partir de lat/lng. */
  geohash6?: string
}

export const resultadoGeocodificacaoSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  precisao: z.enum(PRECISOES_GEO),
  fonte: z.enum(FONTES_GEO),
  distrito: chaveDeLugarSchema.pipe(z.string().min(1)).nullable().optional(),
  geohash6: z
    .string()
    .regex(/^[0-9b-hjkmnp-z]{6}$/)
    .optional(),
}) satisfies z.ZodType<ResultadoGeocodificacao>

// Mapa (F5, `/api/mapa`) -------------------------------------------------------------------------

/** Retângulo visível do mapa, em graus. */
export interface CaixaDoMapa {
  oeste: number
  sul: number
  leste: number
  norte: number
}

/**
 * `?bbox=oeste,sul,leste,norte` (a ordem do MapLibre `getBounds().toArray().flat()`). Recusa caixa
 * invertida ou fora dos limites.
 */
export const caixaDoMapaSchema = z
  .string()
  .transform((texto) => texto.split(',').map((parte) => Number(parte.trim())))
  .pipe(
    z
      .tuple([
        z.number().min(-180).max(180),
        z.number().min(-90).max(90),
        z.number().min(-180).max(180),
        z.number().min(-90).max(90),
      ])
      .refine(([oeste, sul, leste, norte]) => oeste <= leste && sul <= norte, 'caixa invertida'),
  )
  .transform(([oeste, sul, leste, norte]): CaixaDoMapa => ({ oeste, sul, leste, norte }))

/** Ponto leve do mapa (contratos.md §7): o resto vem da ficha ao tocar no pin. */
export interface PinDoMapa {
  id: string
  lat: number
  lng: number
  resultado: ResultadoCompatibilidade
  nota: number
  /** Lance mínimo atual (`imovel.preco_centavos`). */
  precoCentavos: number | null
  /** `financeiro.dinheiroNecessarioCentavos` da compatibilidade (o "precisa ter" do card). */
  precisaTerCentavos: number | null
}

export const pinDoMapaSchema = z.object({
  id: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  resultado: z.enum(RESULTADOS_COMPATIBILIDADE),
  nota: z.number(),
  precoCentavos: centavos.nullable(),
  precisaTerCentavos: centavos.nullable(),
}) satisfies z.ZodType<PinDoMapa>

// Processos citados e DataJud (D43; mercado.md §3) ---------------------------------------------

/** Número CNJ com máscara: `NNNNNNN-DD.AAAA.J.TR.OOOO`. */
export const NUMERO_CNJ = /^\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}$/

/**
 * O número no formato CNJ com máscara, a partir do texto do edital (com máscara, só com os 20
 * dígitos ou com espaços); `null` se não for um número CNJ. Não confere o dígito verificador (isso é
 * da frente D). É a forma gravada em `processo_citado.numero_cnj`.
 */
export function numeroCnjCanonico(texto: string): string | null {
  const digitos = texto.trim().replace(/[\s.-]/g, '')
  if (!/^\d{20}$/.test(digitos)) return null
  const d = digitos
  return `${d.slice(0, 7)}-${d.slice(7, 9)}.${d.slice(9, 13)}.${d.slice(13, 14)}.${d.slice(14, 16)}.${d.slice(16)}`
}

/** Os 20 dígitos do número CNJ (o `numeroProcesso` do DataJud). */
export function digitosDoNumeroCnj(numeroCnj: string): string {
  return numeroCnj.replace(/\D/g, '')
}

export const numeroCnjSchema = z.string().regex(NUMERO_CNJ, 'número CNJ com máscara')

/**
 * Estado de um processo citado:
 * - `pendente`: registrado a partir da análise, ainda não consultado;
 * - `encontrado` / `nao_encontrado`: o tribunal respondeu (processo inexistente ou sigiloso não é
 *   erro);
 * - `tribunal_indisponivel`: a consulta falhou (5xx, timeout, alias desconhecido). **Não** é
 *   processo inexistente (mercado.md §5): mantém os dados da última consulta boa e tenta de novo;
 * - `numero_invalido`: o texto citado não é um número CNJ (não consulta).
 */
export const SITUACOES_PROCESSO = [
  'pendente',
  'encontrado',
  'nao_encontrado',
  'tribunal_indisponivel',
  'numero_invalido',
] as const
export type SituacaoProcesso = (typeof SITUACOES_PROCESSO)[number]

/** Revalidar a consulta a cada 7 dias enquanto o imóvel estiver ativo (mercado.md §3). */
export const DIAS_PARA_REVALIDAR_PROCESSO = 7

/**
 * Resultado de uma consulta ao DataJud, como a frente D entrega para `gravarConsultaDatajud`.
 * `tribunal` é o alias do DataJud (`tjsp`, `trf3`, `trt2`…), o mesmo de `api_publica_{tribunal}`.
 */
export type ConsultaDatajud =
  | {
      situacao: 'encontrado'
      tribunal: string
      classe: string | null
      ultimoMovimento: string | null
      ultimoMovimentoEm: string | null // ISO 8601
    }
  | { situacao: 'nao_encontrado'; tribunal: string }
  | { situacao: 'tribunal_indisponivel'; tribunal: string | null; erro: string }

const aliasTribunal = z.string().regex(/^[a-z]+(-[a-z]{2})?\d*$/, 'alias do DataJud (ex.: tjsp)')

export const consultaDatajudSchema = z.discriminatedUnion('situacao', [
  z.object({
    situacao: z.literal('encontrado'),
    tribunal: aliasTribunal,
    classe: z.string().nullable(),
    ultimoMovimento: z.string().nullable(),
    ultimoMovimentoEm: z.iso.datetime({ offset: true }).nullable(),
  }),
  z.object({ situacao: z.literal('nao_encontrado'), tribunal: aliasTribunal }),
  z.object({
    situacao: z.literal('tribunal_indisponivel'),
    tribunal: aliasTribunal.nullable(),
    erro: z.string().min(1).max(500),
  }),
]) satisfies z.ZodType<ConsultaDatajud>

/** Processo citado como a ficha mostra (bloco "Processos", I2). */
export interface ProcessoCitadoConsultado {
  id: string
  /** Com máscara; em `numero_invalido`, o texto como veio do edital. */
  numeroCnj: string
  /** Descrição curta da análise (o que o edital/matrícula diz do processo). */
  descricao: string | null
  situacao: SituacaoProcesso
  tribunal: string | null
  classe: string | null
  ultimoMovimento: string | null
  ultimoMovimentoEm: string | null
  /** Última vez que o tribunal respondeu (encontrado ou não). */
  consultadoEm: string | null
  /** Última tentativa (inclusive com o tribunal fora do ar). */
  tentadoEm: string | null
}

/** Endereço oficial da API pública do DataJud (`POST {base}/api_publica_{tribunal}/_search`). */
export const ENDERECO_OFICIAL_DATAJUD = 'https://api-publica.datajud.cnj.jus.br'

/**
 * Resposta do `_search` do DataJud (Elasticsearch), só com o que usamos. Campos a mais passam. O
 * cabeçalho da chamada é `Authorization: APIKey {DATAJUD_API_KEY}`; o corpo,
 * `{ "query": { "match": { "numeroProcesso": "<20 dígitos>" } } }`.
 */
export const respostaDatajudSchema = z.looseObject({
  hits: z.looseObject({
    total: z.looseObject({ value: z.number().int().nonnegative() }).optional(),
    hits: z.array(
      z.looseObject({
        _source: z.looseObject({
          numeroProcesso: z.string(),
          tribunal: z.string().optional(),
          grau: z.string().optional(),
          dataAjuizamento: z.string().optional(),
          dataHoraUltimaAtualizacao: z.string().optional(),
          classe: z.looseObject({ codigo: z.number().optional(), nome: z.string() }).optional(),
          orgaoJulgador: z
            .looseObject({ codigo: z.number().optional(), nome: z.string().optional() })
            .optional(),
          movimentos: z
            .array(
              z.looseObject({
                codigo: z.number().optional(),
                nome: z.string(),
                dataHora: z.string(),
              }),
            )
            .optional(),
        }),
      }),
    ),
  }),
})
export type RespostaDatajud = z.infer<typeof respostaDatajudSchema>

// Endereços dos serviços externos da fatia 3 ------------------------------------------------------

/** Endereço oficial do geocoder de fallback (`GET {base}/json?q=&key=&countrycode=br&limit=1`). */
export const ENDERECO_OFICIAL_OPENCAGE = 'https://api.opencagedata.com/geocode/v1'

export type ServicoExterno = 'datajud' | 'opencage'

const OFICIAL: Record<ServicoExterno, string> = {
  datajud: ENDERECO_OFICIAL_DATAJUD,
  opencage: ENDERECO_OFICIAL_OPENCAGE,
}

/**
 * Base da API do DataJud ou do OpenCage (AGENTS.md regra 8, como `enderecoDaIa`):
 * - produção (`AMBIENTE` diferente de `local`): sempre o oficial, ignorando `*_BASE_URL`;
 * - local e testes: `DATAJUD_BASE_URL` / `OPENCAGE_BASE_URL` (o simulador:
 *   `http://localhost:8788/datajud`, `http://localhost:8788/opencage/geocode/v1`). Vazio lança. Para
 *   testar contra o serviço real na máquina, aponte a variável para o endereço oficial.
 */
export function enderecoDoServico(
  ambiente: Pick<AmbienteComum, 'AMBIENTE' | 'DATAJUD_BASE_URL' | 'OPENCAGE_BASE_URL'>,
  servico: ServicoExterno,
): string {
  if (ambiente.AMBIENTE !== 'local') return OFICIAL[servico]
  const local = servico === 'datajud' ? ambiente.DATAJUD_BASE_URL : ambiente.OPENCAGE_BASE_URL
  if (!local) {
    const variavel = servico === 'datajud' ? 'DATAJUD_BASE_URL' : 'OPENCAGE_BASE_URL'
    throw new Error(
      `${variavel} vazio no ambiente local: aponte para o simulador (veja .dev.vars.example).`,
    )
  }
  return local.replace(/\/+$/, '')
}
