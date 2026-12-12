// Tabelas do motor: quais módulos existem, quando cada rotina roda e qual módulo consome cada fila
// (contratos.md §5). Arquivo serial: as frentes preenchem os módulos nas próprias pastas.
import type { NomeDaFila } from '../../shared/contratos/filas'
import { DESLOCAMENTO_DE_SAO_PAULO_MS } from '../../shared/contratos/tempo'
import { modulo as alertas } from './alertas'
import { modulo as analise } from './analise'
import { modulo as coleta } from './coleta'
import { modulo as enriquecimento } from './enriquecimento'
import { modulo as manutencao } from './manutencao'
import { modulo as mercado } from './mercado'
import type { ModuloDoMotor, NomeDoModulo } from './modulo'

export const MODULOS: Record<NomeDoModulo, ModuloDoMotor> = {
  coleta, // A: coletores, documentos, geocodificação
  analise, // B: extração de texto, IA, lotes da Batch API
  mercado, // D: sem job no M0 (bases offline em ferramentas/)
  enriquecimento, // D: DataJud e dados de mercado por imóvel
  alertas, // H: compatibilidade, notificações, resumos
  manutencao, // H: retenção e exclusão de contas
}

/** Módulo que consome cada fila (contratos.md §5). */
export const CONSUMIDORES: Record<NomeDaFila, NomeDoModulo> = {
  coleta: 'coleta',
  documentos: 'coleta',
  geocodificar: 'coleta',
  analise: 'analise',
  lote_analise: 'analise',
  enriquecer: 'enriquecimento',
  compatibilidade: 'alertas',
  notificar: 'alertas',
}

export interface Rotina {
  modulo: NomeDoModulo
  /** Roda quando o minuto do dia em São Paulo menos `deslocamento` é múltiplo de `aCadaMinutos`. */
  aCadaMinutos: number
  deslocamento: number
  /** Para quem lê: o horário em São Paulo. */
  descricao: string
}

const HORA = 60
const DIA = 24 * HORA

/** Rotinas do cron único (`* * * * *`), na ordem de execução dentro do minuto. */
export const ROTINAS: readonly Rotina[] = [
  {
    modulo: 'coleta',
    aCadaMinutos: DIA,
    deslocamento: 5 * HORA,
    descricao: '05:00: coleta de todas as fontes ativas',
  },
  {
    modulo: 'analise',
    aCadaMinutos: 30,
    deslocamento: 0,
    descricao: 'a cada 30 min: lotes da Batch API',
  },
  {
    modulo: 'enriquecimento',
    aCadaMinutos: DIA,
    deslocamento: 6 * HORA + 30,
    descricao: '06:30: revalida processos no DataJud (7 dias) dos imóveis ativos',
  },
  {
    // Uma rotina só para o módulo (uma chamada por minuto agendado): o módulo decide pelo
    // `agendadoPara` do contexto o que roda (pedido #82). Às 08:00 também o resumo diário e, às
    // segundas, o semanal.
    modulo: 'alertas',
    aCadaMinutos: 15,
    deslocamento: 0,
    descricao:
      'a cada 15 min: alertas imediatos agrupados; 08:00: resumo diário e semanal (segundas)',
  },
  {
    // Como os alertas, uma rotina só: a cada 15 min apaga as contas com `apagar_em` vencido (a
    // exclusão sai em até 24 h do pedido, operacao.md §4); às 03:00 também a retenção e a conferência
    // do rastreio (`motor/src/manutencao`).
    modulo: 'manutencao',
    aCadaMinutos: 15,
    deslocamento: 0,
    descricao:
      'a cada 15 min: exclusão das contas vencidas; 03:00: retenção (uploads, PDFs, fotos, sessões, órfãos do R2)',
  },
]

/** Minuto do dia em São Paulo (UTC−3, sem horário de verão). */
export function minutoDoDiaEmSaoPaulo(instante: number): number {
  const minuto = Math.floor((instante + DESLOCAMENTO_DE_SAO_PAULO_MS) / 60_000) % DIA
  return (minuto + DIA) % DIA
}

/** As rotinas que rodam no minuto agendado `agendadoPara` (ms). */
export function rotinasDoMinuto(
  agendadoPara: number,
  rotinas: readonly Rotina[] = ROTINAS,
): Rotina[] {
  const minuto = minutoDoDiaEmSaoPaulo(agendadoPara)
  return rotinas.filter(
    (rotina) =>
      (((minuto - rotina.deslocamento) % rotina.aCadaMinutos) + rotina.aCadaMinutos) %
        rotina.aCadaMinutos ===
      0,
  )
}
