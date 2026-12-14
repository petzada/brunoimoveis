// Frente A (coleta.md). Módulo do motor:
// - rotina (05:00 em São Paulo): enfileira `coleta` para cada fonte com coletor e com a flag
//   `coletor_<fonte>` ligada (D44).
// - fila `coleta`: roda a coleta da fonte (`./coleta.ts`); na Caixa, também o indexador de editais
//   SFI (A3) e o envio das matrículas que faltam à fila `documentos`.
// - fila `documentos` (A2): baixa o PDF, grava no R2 e em `documento`, pede a `analise` (`./documentos.ts`).
// - fila `geocodificar` (A5): fallback online (OpenCage) para o que o lote offline (geocodebr,
//   `ferramentas/geocodificacao/`) não resolveu (`./geocodificacao.ts`). A rotina das 05:00 enfileira,
//   dentro da cota diária, antes de pedir a coleta do dia, e pede a `compatibilidade` dos imóveis que o
//   lote offline geocodificou (ele grava `geo_em` pelo wrangler e não alcança a fila; pedido #71 a).
//
// Popular o D1 local com os imóveis reais da Caixa (faz UMA coleta de verdade, dentro das regras):
//   pnpm db:migrate:local
//   pnpm dev:motor                     (outro terminal; porta 8787)
//   pnpm coleta:local                  (scripts/coleta-local.mjs; PORTA_MOTOR para outra porta)
// O script chama /cdn-cgi/local/scheduled num instante às 05:00 em São Paulo: dispara a rotina, que
// enfileira `coleta` (flag `coletor_caixa` ligada). O `pnpm dev` (web) lê o mesmo D1 em `.wrangler/state`.
import { FONTES_COLETADAS } from '../../../shared/contratos/dominio'
import { flagLigada } from '../../../shared/flags'
import type { MensagemDaFila } from '../../../shared/contratos/filas'
import type { ModuloDoMotor } from '../modulo'
import { COLETORES, coletaForaDaNuvem, executarColeta } from './coleta'
import { consumirDocumento } from './documentos'
import {
  consumirGeocodificacao,
  enfileirarCompatibilidadeDoLote,
  enfileirarFallbacks,
} from './geocodificacao'

export const modulo: ModuloDoMotor = {
  nome: 'coleta',

  async rotina({ ambiente, agora }) {
    // Antes da coleta: o fallback é para o que a coleta anterior trouxe e o lote offline não
    // resolveu. Falha aqui não pode segurar a coleta.
    try {
      await enfileirarFallbacks(ambiente, new Date(agora))
    } catch (erro) {
      console.error(
        JSON.stringify({
          modulo: 'coleta',
          evento: 'geocodificar_rotina_falhou',
          erro: String(erro),
        }),
      )
    }
    try {
      await enfileirarCompatibilidadeDoLote(ambiente, new Date(agora))
    } catch (erro) {
      console.error(
        JSON.stringify({
          modulo: 'coleta',
          evento: 'compatibilidade_do_lote_falhou',
          erro: String(erro),
        }),
      )
    }
    for (const fonte of FONTES_COLETADAS) {
      if (!COLETORES[fonte]) continue
      if (coletaForaDaNuvem(ambiente, fonte)) continue
      if (!(await flagLigada(ambiente.DB, `coletor_${fonte}`))) continue
      await ambiente.FILA_COLETA.send({ fonte })
    }
  },

  async consumir(fila, mensagem, { ambiente }) {
    if (fila === 'coleta') {
      const { fonte } = mensagem as { fonte: string }
      if (!(FONTES_COLETADAS as readonly string[]).includes(fonte)) {
        console.warn(JSON.stringify({ modulo: 'coleta', evento: 'fonte_sem_coletor', fonte }))
        return
      }
      await executarColeta(fonte as (typeof FONTES_COLETADAS)[number], { ambiente })
      return
    }
    if (fila === 'documentos') {
      await consumirDocumento(mensagem as MensagemDaFila<'documentos'>, { ambiente })
      return
    }
    if (fila === 'geocodificar') {
      await consumirGeocodificacao(mensagem as MensagemDaFila<'geocodificar'>, { ambiente })
      return
    }
    throw new Error(`fila ${fila}: a frente A não consome esta fila`)
  },
}
