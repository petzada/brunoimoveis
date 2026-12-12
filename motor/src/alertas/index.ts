// Frente H (notificacoes.md). Módulo `alertas` do motor:
// - fila `compatibilidade` (H1): recalcula perfil × imóveis com as regras da frente C e grava.
// - fila `notificar`: envia a mensagem pelo `Notifier` de e-mail, uma vez por chave de idempotência
//   (hoje com os modelos `lista_espera` e `convite`; os de alerta chegam com H2/H3).
// - rotina (08:00): resumo diário e, às segundas, semanal (H2, ainda vazia).
import { chaveDoPerfil } from '../../../shared/db/perfis'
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
    async rotina() {},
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
        await enviarNotificacao(
          contexto.ambiente,
          mensagem as Parameters<typeof enviarNotificacao>[1],
          { fetch: deps.fetch },
        )
      }
    },
  }
}

export const modulo: ModuloDoMotor = criarModulo({ avaliar: avaliarCompatibilidade })
