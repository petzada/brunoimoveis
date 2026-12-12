// Conteúdo editorial que vira tabela no D1 (frente G): glossário (F7) e textos das regras de cada
// modalidade. A G escreve os seeds (`shared/glossario/seed.json` e
// `docs/conteudo/regras-modalidade.json`) e os valida com estes schemas; a tarefa Z carrega no D1
// (tabelas `glossario` e `regra_modalidade`), e daí em diante o banco, editável no painel, é a fonte
// da verdade. A I2 liga `Risco.termoGlossario` à `chave`. Fonte única: mudar aqui é tarefa serial.
import { z } from 'zod'
import { modalidadeSchema, type Modalidade } from './dominio'

/** Chave de glossário: minúsculas, sem acento, palavras separadas por `_` (ex.: `consolidacao`). */
export const CHAVE_GLOSSARIO = /^[a-z0-9]+(_[a-z0-9]+)*$/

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
  chave: z.string().regex(CHAVE_GLOSSARIO),
  termo: z.string().trim().min(1),
  curto: z.string().trim().min(1).max(280),
  longoMd: z.string().trim().min(1),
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
  textoMd: z.string().trim().min(1),
  citacaoFonte: z.string().trim().min(1),
  revisadoPor: z.string().min(1).nullable(),
  revisadoEm: z.iso.datetime({ offset: true }).or(z.iso.date()).nullable(),
}) satisfies z.ZodType<RegraModalidade>

/** `docs/conteudo/regras-modalidade.json`: uma entrada por modalidade, sem repetir. */
export const seedRegrasModalidadeSchema = z
  .array(regraModalidadeSchema)
  .refine((regras) => new Set(regras.map((r) => r.modalidade)).size === regras.length, {
    message: 'modalidade repetida',
  })
