// Alertas para a equipe por Telegram (operacao.md §3). Módulo serial (T0); quem dispara cada tipo:
// coletor bloqueado ou queda de volume → frente A; DLQ → motor; custo de IA → frente B; erro de
// pagamento → M1; rastreio de e-mail ligado → manutenção (H); chave do DataJud recusada → enriquecimento (D). Nunca dado pessoal nos dados (nada de e-mail, nome, CPF, valores de perfil).
import type { AmbienteComum } from '../contratos/ambiente'
import type { TipoAlertaEquipe } from '../contratos/alertas-equipe'
import { mascarar } from '../sentry/opcoes'
import { TelegramNaoConfigurado, telegramDoAmbiente, type Telegram } from './telegram'

export { criarTelegram, TelegramNaoConfigurado, type Telegram } from './telegram'

const TITULOS: Record<TipoAlertaEquipe, string> = {
  coletor_bloqueado: 'Coletor bloqueado',
  queda_volume: 'Queda de volume na coleta',
  dlq: 'Mensagens na fila de mortas',
  custo_ia: 'Custo de IA do dia acima do limite',
  erro_pagamento: 'Erro de pagamento',
  rastreio_email: 'Rastreio de e-mail ligado na MillionSend (desligue no painel)',
  datajud_chave:
    'DataJud recusou a chave (troque a DATAJUD_API_KEY pela chave pública atual do CNJ)',
}

export type DadosDoAlerta = Record<string, string | number | boolean | null | undefined>

/** Texto do alerta: título e uma linha por dado, mascarado (e-mail, CPF e telefone não saem). */
export function textoDoAlerta(tipo: TipoAlertaEquipe, dados: DadosDoAlerta = {}): string {
  const linhas = Object.entries(dados)
    .filter(([, valor]) => valor !== undefined)
    .map(([chave, valor]) => `${chave}: ${mascarar(String(valor))}`)
  return [`[leiloes] ${TITULOS[tipo]}`, ...linhas].join('\n')
}

/**
 * Manda um alerta para a equipe. Nunca lança: sem Telegram configurado (local, testes) o alerta só
 * vai para o log; falha do Telegram também. Devolve `true` se saiu.
 */
export async function alertarEquipe(
  tipo: TipoAlertaEquipe,
  dados: DadosDoAlerta,
  ambiente: Pick<
    AmbienteComum,
    'TELEGRAM_BOT_TOKEN' | 'TELEGRAM_CHAT_ID' | 'TELEGRAM_BASE_URL' | 'AMBIENTE'
  >,
  telegram?: Telegram,
): Promise<boolean> {
  const texto = textoDoAlerta(tipo, dados)
  let canal: Telegram
  try {
    canal = telegram ?? telegramDoAmbiente(ambiente)
  } catch (erro) {
    if (erro instanceof TelegramNaoConfigurado) {
      console.warn('alerta da equipe (sem Telegram)', { tipo, texto })
      return false
    }
    throw erro
  }
  try {
    await canal.enviar(texto)
    return true
  } catch (erro) {
    console.error('alerta da equipe não saiu', {
      tipo,
      erro: erro instanceof Error ? erro.message : String(erro),
    })
    return false
  }
}
