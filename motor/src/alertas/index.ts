// Frente H (notificacoes.md). Módulo `alertas` do motor:
// - fila `compatibilidade` (H1): recalcula perfil × imóveis com as regras da frente C e grava; o
//   recálculo por imóvel registra os itens `novo`/`passou_a_caber`.
// - fila `notificar`: envia a mensagem pelo `Notifier` de e-mail, uma vez por chave de idempotência.
//   Alertas e resumos conferem de novo, na hora, se a pessoa ainda quer receber.
// - rotina (a cada 15 min; H2): alerta imediato agrupado na janela; às 08:00 o resumo diário e, às
//   segundas, o semanal (`shared/notificacoes/alertas.ts`).
import { chaveDoPerfil } from '../../../shared/db/perfis'
import { destinoAtualDoAlerta, rodarAlertas } from '../../../shared/notificacoes/alertas'
import { enviarNotificacao } from '../../../shared/notificacoes/envio'
import {
  recalcularCompatibilidade,
  type DependenciasDoRecalculo,
} from '../../../shared/notificacoes/compatibilidade'
import { avaliarCompatibilidade } from '../../../shared/regras'
import type { ModuloDoMotor } from '../modulo'

export interface DependenciasDosAlertas {
  /** As regras da frente C. Os testes passam `avaliarCompatibilidadeFalsa`. */
  avaliar: DependenciasDoRecalculo['avaliar']
  /** Padrão: `dadosMercado` da frente D sobre o D1 do ambiente (a mesma da ficha). */
  mercado?: DependenciasDoRecalculo['mercado']
  /** `fetch` do envio de e-mail (testes usam um simulado). */
  fetch?: typeof fetch
}

export function criarModulo(deps: DependenciasDosAlertas): ModuloDoMotor {
  return {
    nome: 'alertas',
    async rotina(contexto) {
      const resumo = await rodarAlertas(contexto.ambiente, contexto.agendadoPara ?? contexto.agora)
      console.log('alertas', resumo)
      if (resumo.falhas > 0) {
        // Os outros destinatários já foram; lançar leva o erro ao registro do motor (Sentry).
        throw new Error(`alertas: ${resumo.falhas} destinatário(s) com falha`)
      }
    },
    async consumir(fila, mensagem, contexto) {
      if (fila === 'compatibilidade') {
        const alvo = mensagem as Parameters<typeof recalcularCompatibilidade>[1]
        const resumo = await recalcularCompatibilidade(contexto.ambiente.DB, alvo, {
          avaliar: deps.avaliar,
          mercado: deps.mercado,
          chavePerfil: chaveDoPerfil(contexto.ambiente),
          agora: () => new Date(contexto.agora),
        })
        console.log('compatibilidade recalculada', { alvo, ...resumo })
        return
      }
      if (fila === 'notificar') {
        const msg = mensagem as Parameters<typeof enviarNotificacao>[1]
        const destino = await destinoAtualDoAlerta(contexto.ambiente.DB, msg)
        if (!destino) {
          // Descadastrou, desligou o e-mail ou pediu para apagar a conta depois de a mensagem
          // entrar na fila: não envia (o log não leva o endereço).
          console.log('alerta descartado: alertas desligados', { modelo: msg.modelo })
          return
        }
        await enviarNotificacao(contexto.ambiente, { ...msg, destino }, { fetch: deps.fetch })
      }
    },
  }
}

export const modulo: ModuloDoMotor = criarModulo({ avaliar: avaliarCompatibilidade })
