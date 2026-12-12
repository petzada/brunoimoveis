// Conteúdo editorial que vira tabela no D1 (frente G): glossário (F7) e textos das regras de cada
// modalidade. A G escreve os seeds (`shared/glossario/seed.json` e
// `docs/conteudo/regras-modalidade.json`) e os valida com estes schemas; a tarefa Z carrega no D1
// (tabelas `glossario` e `regra_modalidade`), e daí em diante o banco, editável no painel, é a fonte
// da verdade. A I2 liga `Risco.termoGlossario` à `chave`. Fonte única: mudar aqui é tarefa serial.
import { z } from 'zod'
import { modalidadeSchema, type Modalidade } from './dominio'
import { MOTIVOS_DE_ALERTA } from './notificacoes'
import { MODELOS_MENSAGEM, type ModeloMensagem } from './portas'
import { RESULTADOS_COMPATIBILIDADE } from './regras'

/** Chave de glossário: minúsculas, sem acento, palavras separadas por `_` (ex.: `consolidacao`). */
export const CHAVE_GLOSSARIO = /^[a-z0-9]+(_[a-z0-9]+)*$/

/**
 * Tetos dos textos editados no painel (pedido #89 e): sem eles um corpo enorme passava pelo schema e
 * o D1 devolvia erro 500. Folgados: o maior texto dos seeds da G tem ~3 mil caracteres.
 */
export const TAMANHO_MAXIMO_DO_TERMO = 120
export const TAMANHO_MAXIMO_DO_TEXTO_MD = 20_000
export const TAMANHO_MAXIMO_DA_CITACAO = 2_000

/** Uma linha da tabela `glossario`. */
export interface TermoGlossario {
  chave: string
  /** Como aparece para a pessoa (ex.: "Consolidação da propriedade"). */
  termo: string
  /** Uma frase, para o balão da ficha. Sem markdown. */
  curto: string
  /** Explicação completa em markdown (página `/glossario`). */
  longoMd: string
  publicado: boolean
}

export const termoGlossarioSchema = z.object({
  chave: z.string().max(80).regex(CHAVE_GLOSSARIO),
  termo: z.string().trim().min(1).max(TAMANHO_MAXIMO_DO_TERMO),
  curto: z.string().trim().min(1).max(280),
  longoMd: z.string().trim().min(1).max(TAMANHO_MAXIMO_DO_TEXTO_MD),
  publicado: z.boolean(),
}) satisfies z.ZodType<TermoGlossario>

/** `shared/glossario/seed.json`: lista de termos, chaves únicas. */
export const seedGlossarioSchema = z
  .array(termoGlossarioSchema)
  .refine((termos) => new Set(termos.map((t) => t.chave)).size === termos.length, {
    message: 'chave repetida no glossário',
  })

/** Uma linha da tabela `regra_modalidade` (o documento sintético `regras_modalidade`, coleta.md §2.2). */
export interface RegraModalidade {
  modalidade: Modalidade
  /** Regras em markdown, em português simples. */
  textoMd: string
  /** De onde veio (ex.: URL da página de regras da Caixa e data de consulta). */
  citacaoFonte: string
  /** Quem revisou (o Bruno) e quando; nulos até a revisão. */
  revisadoPor: string | null
  revisadoEm: string | null
}

export const regraModalidadeSchema = z.object({
  modalidade: modalidadeSchema,
  textoMd: z.string().trim().min(1).max(TAMANHO_MAXIMO_DO_TEXTO_MD),
  citacaoFonte: z.string().trim().min(1).max(TAMANHO_MAXIMO_DA_CITACAO),
  revisadoPor: z.string().min(1).max(TAMANHO_MAXIMO_DO_TERMO).nullable(),
  revisadoEm: z.iso.datetime({ offset: true }).or(z.iso.date()).nullable(),
}) satisfies z.ZodType<RegraModalidade>

/** `docs/conteudo/regras-modalidade.json`: uma entrada por modalidade, sem repetir. */
export const seedRegrasModalidadeSchema = z
  .array(regraModalidadeSchema)
  .refine((regras) => new Set(regras.map((r) => r.modalidade)).size === regras.length, {
    message: 'modalidade repetida',
  })

// Textos de produto da frente G (G4, fatia 5) ----------------------------------------------------
// E-mails (`docs/conteudo/emails.json`, usados pelos modelos de `shared/email/modelos/`) e a página
// `/robo` (`docs/conteudo/robo.json`, usada pela I1). Vieram de `shared/glossario/textos.ts` (pedido
// #86), que agora só reexporta.

/** Variável de um texto: `{{nomeDaVariavel}}`, preenchida por quem monta a mensagem. */
export const VARIAVEL_DE_TEXTO = /\{\{([a-zA-Z][a-zA-Z0-9]*)\}\}/g

/** Nomes das variáveis usadas em `texto`, sem repetir. */
export function variaveisDoTexto(texto: string): string[] {
  return [...new Set([...texto.matchAll(VARIAVEL_DE_TEXTO)].map((m) => m[1] as string))]
}

/** Troca cada `{{variavel}}` pelo valor dado. Variável sem valor lança (texto quebrado não sai). */
export function preencherTexto(texto: string, valores: Record<string, string>): string {
  return texto.replace(VARIAVEL_DE_TEXTO, (_, nome: string) => {
    const valor = valores[nome]
    if (valor === undefined) throw new Error(`falta a variável '${nome}' no texto`)
    return valor
  })
}

/** E-mails com texto da G: todos os modelos do contrato menos as iscas (WhatsApp, M1). */
export const MODELOS_DE_EMAIL_COM_TEXTO = MODELOS_MENSAGEM.filter(
  (m): m is Exclude<ModeloMensagem, 'isca_a' | 'isca_b'> => m !== 'isca_a' && m !== 'isca_b',
)
export type ModeloDeEmailComTexto = Exclude<ModeloMensagem, 'isca_a' | 'isca_b'>

const textoCurto = (max: number) => z.string().trim().min(1).max(max)
const variaveisSchema = z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/), textoCurto(300))
const botaoSchema = z.object({ rotulo: textoCurto(40), url: textoCurto(200) }).strict()

export const textoDeEmailSchema = z
  .object({
    modelo: z.enum(
      MODELOS_DE_EMAIL_COM_TEXTO as [ModeloDeEmailComTexto, ...ModeloDeEmailComTexto[]],
    ),
    /** Quando a mensagem sai (documentação para a H). */
    quando: textoCurto(400),
    /** Assunto: curto para caber no celular. */
    assunto: textoCurto(78),
    /** Texto de pré-visualização da caixa de entrada. */
    previa: textoCurto(140),
    paragrafos: z.array(textoCurto(600)).min(1),
    botao: botaoSchema.nullable(),
    depoisDoBotao: z.array(textoCurto(400)),
    /** Títulos das listas de imóveis (alertas e resumos); `null` nos demais. */
    listas: z
      .object({ novos: textoCurto(80), favoritos: textoCurto(80) })
      .strict()
      .nullable(),
    rodape: z.enum(['alerta', 'transacional']),
    variaveis: variaveisSchema,
  })
  .strict()
export type TextoDeEmail = z.infer<typeof textoDeEmailSchema>

const estadoDaPaginaSchema = z
  .object({
    titulo: textoCurto(80),
    texto: textoCurto(300),
    botao: textoCurto(40).optional(),
    link: textoCurto(40).optional(),
  })
  .strict()

/** `docs/conteudo/emails.json`. */
export const textosDosEmailsSchema = z
  .object({
    _leia: z.string().min(1),
    versao: z.iso.date(),
    avisoLegal: textoCurto(200),
    variaveisDosRodapes: variaveisSchema,
    rodapes: z
      .object({ alerta: z.array(textoCurto(300)), transacional: z.array(textoCurto(300)) })
      .strict(),
    modelos: z
      .array(textoDeEmailSchema)
      .refine(
        (modelos) =>
          modelos.length === MODELOS_DE_EMAIL_COM_TEXTO.length &&
          MODELOS_DE_EMAIL_COM_TEXTO.every((m) => modelos.some((t) => t.modelo === m)),
        { message: 'um texto para cada modelo de e-mail, sem repetir' },
      ),
    itemDeAlerta: z
      .object({
        titulo: textoCurto(120),
        linhas: z.array(textoCurto(200)).min(1),
        linhaDoFavorito: textoCurto(120),
        botao: botaoSchema,
        variaveis: variaveisSchema,
      })
      .strict(),
    motivos: z
      .object(
        Object.fromEntries(MOTIVOS_DE_ALERTA.map((m) => [m, textoCurto(160)])) as Record<
          (typeof MOTIVOS_DE_ALERTA)[number],
          z.ZodString
        >,
      )
      .strict(),
    variaveisDosMotivos: variaveisSchema,
    selos: z
      .object(
        Object.fromEntries(RESULTADOS_COMPATIBILIDADE.map((r) => [r, textoCurto(40)])) as Record<
          (typeof RESULTADOS_COMPATIBILIDADE)[number],
          z.ZodString
        >,
      )
      .strict(),
    paginaDeDescadastro: z
      .object({
        confirmar: estadoDaPaginaSchema,
        feito: estadoDaPaginaSchema,
        invalido: estadoDaPaginaSchema,
        erro: estadoDaPaginaSchema,
      })
      .strict(),
  })
  .strict()
export type TextosDosEmails = z.infer<typeof textosDosEmailsSchema>

/** Página pública de texto (hoje, `/robo`): mesmo layout de `/termos` e `/privacidade`. */
export const paginaDeTextoSchema = z
  .object({
    _leia: z.string().min(1),
    titulo: textoCurto(120),
    versao: z.iso.date(),
    /** Uma frase para o topo da página e para a descrição (SEO). */
    resumo: textoCurto(200),
    /** Markdown (GFM); cada `##` vira uma entrada do sumário. */
    textoMd: z.string().trim().min(1),
  })
  .strict()
export type PaginaDeTexto = z.infer<typeof paginaDeTextoSchema>
