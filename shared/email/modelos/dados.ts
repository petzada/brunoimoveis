// Formato de `MensagemSaida.dados` de cada modelo (frente H, H3). Quem põe a mensagem na fila
// `notificar` monta os dados; o modelo valida antes de desenhar o e-mail (dado fora do formato lança
// e a mensagem vai para a DLQ, em vez de sair um e-mail quebrado). `destinoTipo`/`destinoId`
// (contratos.md §5) passam junto e são ignorados aqui.
import { z } from 'zod'
import { MAXIMO_DE_IMOVEIS_POR_ALERTA, MOTIVOS_DE_ALERTA } from '../../contratos/notificacoes'
import { RESULTADOS_COMPATIBILIDADE } from '../../contratos/regras'

/** Um imóvel no alerta ou no resumo: só dados públicos do catálogo + o resultado no perfil do dono. */
export const imovelDoAlertaSchema = z.object({
  imovelId: z.string().min(1),
  motivo: z.enum(MOTIVOS_DE_ALERTA),
  /** `imovel.tipo` (apartamento, casa…). */
  tipo: z.string().min(1),
  /** Bairro (ou distrito), já com nome próprio; sem número nem complemento. */
  bairro: z.string().min(1).nullable(),
  cidade: z.string().min(1),
  /** Lance mínimo da praça atual. */
  precoCentavos: z.number().int().nonnegative().nullable(),
  /** Preço antes da queda (motivo `preco_caiu`, do evento do favorito). */
  precoAnteriorCentavos: z.number().int().nonnegative().nullable().default(null),
  /** Custo total estimado no perfil que casou (`compatibilidade.financeiro.custoTotalCentavos`). */
  custoTotalCentavos: z.number().int().nonnegative().nullable().default(null),
  /** Resultado no perfil do destinatário (nulo nos favoritos sem compatibilidade gravada). */
  resultado: z.enum(RESULTADOS_COMPATIBILIDADE).nullable(),
  /** Nome do perfil do destinatário que casou. */
  perfil: z.string().nullable(),
  /** Próxima data de leilão (ISO), se houver. */
  dataLeilao: z.string().nullable(),
})
export type ImovelDoAlerta = z.input<typeof imovelDoAlertaSchema>

/** `alerta_imediato`, `resumo_diario` e `resumo_semanal`. */
export const dadosDoAlertaSchema = z.object({
  itens: z.array(imovelDoAlertaSchema).min(1).max(MAXIMO_DE_IMOVEIS_POR_ALERTA),
  /** Itens que não couberam na mensagem (o e-mail diz "mais N no feed"). */
  excedentes: z.number().int().nonnegative(),
  /** `urlDeDescadastro(URL_BASE, token)`: rodapé e cabeçalhos `List-Unsubscribe`. */
  urlDescadastro: z.url(),
  /** Janela da mensagem (ISO): o dia do resumo diário. Sem ela, vale o dia do envio. */
  janela: z.iso.datetime({ offset: true }).optional(),
})
export type DadosDoAlerta = z.input<typeof dadosDoAlertaSchema>

/** `login`: o link mágico do Better Auth. */
export const dadosDoLoginSchema = z.object({ link: z.url() })

/** `analise_pronta` (F8): a análise do upload do destinatário e quando o edital foi enviado. */
export const dadosDaAnaliseProntaSchema = z.object({
  analiseId: z.string().min(1),
  /** `analise.criada_em` (ISO). Sem ela, vale o dia do envio do e-mail. */
  enviadoEm: z.string().optional(),
})

/** `conta_exclusao_pedida`: quando a manutenção apaga a conta (`apagarConta`, ISO UTC). */
export const dadosDaExclusaoPedidaSchema = z.object({ apagarEm: z.iso.datetime({ offset: true }) })

/** `lista_espera`: data da inscrição (ISO), opcional. */
export const dadosDaListaDeEsperaSchema = z.object({ desde: z.string().optional() })
