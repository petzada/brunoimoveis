// Respostas do onboarding (/comecar, mockup docs/telas/fatia1-acesso.html) que viram um
// `PerfilFinanceiro` do contrato. O mesmo schema valida no navegador (cada passo) e nas rotas
// `/api/perfis` (servidor). O mockup aprovado tem quatro passos (objetivo, dinheiro, financiamento,
// onde); o que ele não pergunta (tipos, ocupado, reforma, margem) nasce com o padrão abaixo e pode
// vir no corpo da API para quem quiser mudar.
import { z } from 'zod'
import { TIPOS_IMOVEL } from '@shared/contratos/dominio'
import { NIVEIS_REFORMA, OBJETIVOS } from '@shared/contratos/regras'

/** "Por enquanto calculamos até R$ 2 milhões" (interface.md §2: valores grandes). */
export const DINHEIRO_MAXIMO_CENTAVOS = 2_000_000 * 100

/** A única cidade coberta no M0 ("ainda só SP"). */
export const CIDADE_COBERTA = { uf: 'SP', cidade: 'São Paulo' } as const

export const ESCOLHAS_FINANCIAMENTO = ['sim', 'nao', 'nao_sei'] as const
export type EscolhaFinanciamento = (typeof ESCOLHAS_FINANCIAMENTO)[number]

const centavosPositivos = z.number().int().positive()

export const MENSAGENS = {
  dinheiroZero: 'Digite um valor acima de zero',
  dinheiroGrande: 'Por enquanto calculamos até R$ 2 milhões',
  rendaFalta: 'Digite sua renda mensal para estimarmos a parcela',
} as const

export const dinheiroSchema = z
  .number({ error: MENSAGENS.dinheiroZero })
  .int()
  .min(1, MENSAGENS.dinheiroZero)
  .max(DINHEIRO_MAXIMO_CENTAVOS, MENSAGENS.dinheiroGrande)

export const entradaPerfilSchema = z
  .object({
    nome: z.string().trim().min(1).max(60).optional(),
    objetivo: z.enum(OBJETIVOS),
    dinheiroDisponivelCentavos: dinheiroSchema,
    financiamento: z.enum(ESCOLHAS_FINANCIAMENTO),
    rendaMensalCentavos: centavosPositivos.max(DINHEIRO_MAXIMO_CENTAVOS).optional(),
    fgtsCentavos: z.number().int().nonnegative().max(DINHEIRO_MAXIMO_CENTAVOS).optional(),
    /** Bairros escolhidos na cidade coberta; vazio = cidade inteira. */
    bairros: z.array(z.string().trim().min(1).max(80)).max(60).default([]),
    tipos: z.array(z.enum(TIPOS_IMOVEL)).min(1).optional(),
    aceitaOcupado: z.boolean().optional(),
    aceitaReforma: z.enum(NIVEIS_REFORMA).optional(),
    margemAlvo: z.number().min(0.01).max(1).optional(),
    yieldAlvo: z.number().min(0.01).max(1).optional(),
  })
  .superRefine((entrada, ctx) => {
    if (entrada.financiamento === 'sim' && !entrada.rendaMensalCentavos) {
      ctx.addIssue({
        code: 'custom',
        path: ['rendaMensalCentavos'],
        message: MENSAGENS.rendaFalta,
      })
    }
  })

export type EntradaPerfil = z.input<typeof entradaPerfilSchema>
export type EntradaPerfilValida = z.output<typeof entradaPerfilSchema>

/** Padrões do que o onboarding não pergunta (DESIGN: o card "Ocupado" aparece em "Cabe"). */
export const PADROES_DO_PERFIL = {
  tipos: [...TIPOS_IMOVEL],
  aceitaOcupado: true,
  aceitaReforma: 'media',
} as const

/** Zonas de SP e os distritos de cada uma (prefeitura), para os atalhos do passo "Onde". */
export const ZONAS_SP: Record<string, string[]> = {
  'Zona Sul': [
    'Campo Belo', 'Campo Grande', 'Campo Limpo', 'Capão Redondo', 'Cidade Ademar',
    'Cidade Dutra', 'Cursino', 'Grajaú', 'Ipiranga', 'Jabaquara', 'Jardim Ângela',
    'Jardim São Luís', 'Marsilac', 'Moema', 'Parelheiros', 'Pedreira', 'Sacomã',
    'Santo Amaro', 'Saúde', 'Socorro', 'Vila Andrade', 'Vila Mariana',
  ],
  'Zona Leste': [
    'Água Rasa', 'Aricanduva', 'Artur Alvim', 'Belém', 'Cangaíba', 'Carrão',
    'Cidade Líder', 'Cidade Tiradentes', 'Ermelino Matarazzo', 'Guaianases', 'Iguatemi',
    'Itaim Paulista', 'Itaquera', 'Jardim Helena', 'José Bonifácio', 'Lajeado', 'Mooca',
    'Parque do Carmo', 'Penha', 'Ponte Rasa', 'São Lucas', 'São Mateus', 'São Miguel',
    'São Rafael', 'Sapopemba', 'Tatuapé', 'Vila Curuçá', 'Vila Formosa', 'Vila Jacuí',
    'Vila Matilde', 'Vila Prudente',
  ],
  'Zona Norte': [
    'Anhanguera', 'Brasilândia', 'Cachoeirinha', 'Casa Verde', 'Freguesia do Ó',
    'Jaçanã', 'Jaraguá', 'Limão', 'Mandaqui', 'Perus', 'Pirituba', 'Santana',
    'São Domingos', 'Tremembé', 'Tucuruvi', 'Vila Guilherme', 'Vila Maria', 'Vila Medeiros',
  ],
  'Zona Oeste': [
    'Alto de Pinheiros', 'Barra Funda', 'Butantã', 'Itaim Bibi', 'Jaguara', 'Jaguaré',
    'Jardim Paulista', 'Lapa', 'Morumbi', 'Perdizes', 'Pinheiros', 'Raposo Tavares',
    'Rio Pequeno', 'Vila Leopoldina', 'Vila Sônia',
  ],
  Centro: [
    'Bela Vista', 'Bom Retiro', 'Cambuci', 'Consolação', 'Liberdade', 'República',
    'Santa Cecília', 'Sé',
  ],
} // prettier-ignore
