// Formato dos textos de produto da frente G (G4, fatia 5): e-mails (`docs/conteudo/emails.json`, usado
// pela frente H nos modelos de `shared/email/modelos/`) e a página `/robo` (`docs/conteudo/robo.json`,
// usada pela I1).
//
// PROVISÓRIO: o lugar destes schemas é `shared/contratos/conteudo.ts` (fonte única dos contratos). Ficam
// aqui, na área da G, até a tarefa serial do pedido #83 movê-los; depois disso este arquivo só reexporta.
// `conta_exclusao_pedida` e `conta_apagada` ainda não existem em `MODELOS_MENSAGEM` (mesmo pedido).
import { z } from 'zod'
import { MODELOS_MENSAGEM, MOTIVOS_DE_ALERTA, RESULTADOS_COMPATIBILIDADE } from '@shared/contratos'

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

/** E-mails com texto da G: os do contrato menos as iscas (WhatsApp, M1), mais os dois da conta. */
export const MODELOS_DE_EMAIL_COM_TEXTO = [
  ...MODELOS_MENSAGEM.filter((m) => m !== 'isca_a' && m !== 'isca_b'),
  'conta_exclusao_pedida',
  'conta_apagada',
] as const
export type ModeloDeEmailComTexto = (typeof MODELOS_DE_EMAIL_COM_TEXTO)[number]

const textoCurto = (max: number) => z.string().trim().min(1).max(max)
const variaveisSchema = z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/), textoCurto(300))
const botaoSchema = z.object({ rotulo: textoCurto(40), url: textoCurto(200) }).strict()

export const textoDeEmailSchema = z
  .object({
    modelo: z.enum(MODELOS_DE_EMAIL_COM_TEXTO as unknown as [string, ...string[]]),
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
