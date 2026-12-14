// Recursos, variáveis e segredos dos Workers. Fonte: `wrangler.jsonc` (web), `motor/wrangler.jsonc`
// e a lista de segredos de docs/specs/operacao.md §2. Mudar aqui é tarefa serial.
import type { Ai, D1Database, Queue, R2Bucket } from '@cloudflare/workers-types'
import type { MensagensDasFilas } from './filas'

/** Binding de limite de taxa dos Workers (`ratelimits` no wrangler). */
export interface LimiteDeTaxa {
  limit(opcoes: { key: string }): Promise<{ success: boolean }>
}

/** Produtores das filas (contratos.md §5), nos dois Workers. */
export interface FilasDoAmbiente {
  FILA_COLETA: Queue<MensagensDasFilas['coleta']>
  FILA_DOCUMENTOS: Queue<MensagensDasFilas['documentos']>
  FILA_ANALISE: Queue<MensagensDasFilas['analise']>
  FILA_LOTE_ANALISE: Queue<MensagensDasFilas['lote_analise']>
  FILA_ENRIQUECER: Queue<MensagensDasFilas['enriquecer']>
  FILA_GEOCODIFICAR: Queue<MensagensDasFilas['geocodificar']>
  FILA_COMPATIBILIDADE: Queue<MensagensDasFilas['compatibilidade']>
  FILA_NOTIFICAR: Queue<MensagensDasFilas['notificar']>
}

/** O que os dois Workers têm. O código de `shared/` só pode depender disto. */
export interface AmbienteComum extends FilasDoAmbiente {
  /** D1 `leiloes`. Só pela camada de dados (`shared/db/dono.ts`). */
  DB: D1Database
  /** R2 `leiloes`: `pdfs/` e `textos/` (privados), `fotos/` (público via CDN). */
  ARQUIVOS: R2Bucket

  // Variáveis (vars do wrangler.jsonc; no local, .dev.vars pode sobrescrever)
  /** `https://leiloes.marct.co` em produção; `http://localhost:3000` no local. */
  URL_BASE: string
  /** UFs cobertas, separadas por vírgula (M0: `SP`). */
  UFS_ATIVAS: string
  /**
   * Fontes coletadas fora da Cloudflare, separadas por vírgula (`caixa`). A Caixa responde 403 aos
   * IPs da Cloudflare (14/12/2026): a coleta dela roda na máquina do fundador
   * (`scripts/coleta-pela-maquina.ts`) e o motor na nuvem não faz requisição a essas fontes.
   */
  COLETA_FORA_DA_NUVEM?: string
  /** Estilo do mapa (padrão: OpenFreeMap, D42). */
  MAPA_ESTILO_URL: string
  /** Remetente dos e-mails, `Nome <endereco@dominio>` (domínio verificado na MillionSend). */
  EMAIL_REMETENTE?: string
  /**
   * Endereço da API da MillionSend. Vazio: produção (`https://api.millionsend.com`). No local
   * aponta para o simulador (`http://localhost:8788/millionsend`), e nada sai de verdade.
   */
  MILLIONSEND_BASE_URL?: string
  /** WhatsMiau (M1). No local, o simulador. */
  WHATSMIAU_BASE_URL?: string
  /** Woovi (M1). No local, o simulador. */
  WOOVI_API_URL?: string
  /** Telegram. Vazio: `https://api.telegram.org`. Testes trocam pelo simulado. */
  TELEGRAM_BASE_URL?: string
  /** Commit publicado (`--var COMMIT:<sha>` no deploy), mostrado no `/saude`. */
  COMMIT?: string
  /** `local` no desenvolvimento; ausente em produção. Vai ao Sentry como `environment`. */
  AMBIENTE?: 'local' | 'producao'
  /** `1` liga as APIs reais de IA no local (operacao.md §1). Em produção, sempre reais. */
  IA_REAL?: string
  /**
   * Endereço da API da Anthropic fora da produção: o simulador local
   * (`http://localhost:8788/anthropic`) ou, nos testes, um endereço fictício com o `fetch` do
   * simulador em memória. Ignorado com a IA real (`enderecoDaIa` em `./ia`).
   */
  ANTHROPIC_BASE_URL?: string
  /** Idem para o OpenRouter (Jev, D39): `http://localhost:8788/openrouter/api/v1` no local. */
  OPENROUTER_BASE_URL?: string
  /**
   * API pública do DataJud fora da produção (fatia 3): `http://localhost:8788/datajud` no local; nos
   * testes, endereço fictício com o `fetch` do simulador em memória. Ignorado em produção
   * (`enderecoDoServico` em `./mercado`).
   */
  DATAJUD_BASE_URL?: string
  /** Idem para o OpenCage (fallback da geocodificação): `http://localhost:8788/opencage/geocode/v1`. */
  OPENCAGE_BASE_URL?: string
  /**
   * E-mails (separados por vírgula) que nascem com o papel `fundador` e passam pela trava de
   * convite. Segredo (dado pessoal: não vai para o git).
   */
  EMAILS_FUNDADORES?: string

  // Segredos (operacao.md §2). O código que depende deles falha com mensagem clara quando faltam.
  MILLIONSEND_API_KEY?: string
  ANTHROPIC_API_KEY?: string
  /** Jev (D39) pelo OpenRouter. */
  OPENROUTER_API_KEY?: string
  OPENCAGE_API_KEY?: string
  DATAJUD_API_KEY?: string
  /** AES-GCM dos valores em R$ dos perfis (base64 de 32 bytes). */
  CHAVE_CIFRA_PERFIL?: string
  /** AES-GCM do mapa de placeholders de PII (base64 de 32 bytes). */
  CHAVE_CIFRA_PII?: string
  SENTRY_DSN?: string
  TELEGRAM_BOT_TOKEN?: string
  TELEGRAM_CHAT_ID?: string
  // M1
  WHATSMIAU_API_KEY?: string
  WOOVI_APP_ID?: string
  ABACATEPAY_API_KEY?: string
}

/** Worker `leiloes-motor` (cron + consumidor das filas). */
export interface AmbienteDoMotor extends AmbienteComum {
  /** Workers AI: fallback `toMarkdown` da extração de texto (analise.md §2). */
  AI?: Ai
}

/** Worker `leiloes-web` (Next.js com OpenNext). */
export interface AmbienteDaWeb extends AmbienteComum {
  BETTER_AUTH_SECRET: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  /** Limites de taxa (operacao.md §5). Opcionais: sem o binding, vale o limite em memória. */
  LIMITE_LOGIN?: LimiteDeTaxa
  LIMITE_LISTA_ESPERA?: LimiteDeTaxa
  LIMITE_UPLOAD?: LimiteDeTaxa
  LIMITE_CHAT?: LimiteDeTaxa
}

/**
 * Endereço de simulador (`MILLIONSEND_BASE_URL`, `TELEGRAM_BASE_URL`, `WHATSMIAU_BASE_URL`): só vale com
 * `AMBIENTE=local`. Fora dele devolve `undefined` e o cliente usa o endereço oficial, como
 * `enderecoDoServico` (./mercado) faz com o DataJud e o OpenCage: um segredo `*_BASE_URL` esquecido num
 * Worker de produção não desvia a chave nem o conteúdo de e-mails e alertas (pedido #91, P9).
 */
export function enderecoSoNoLocal(
  ambiente: Pick<AmbienteComum, 'AMBIENTE'>,
  valor: string | undefined,
): string | undefined {
  if (ambiente.AMBIENTE !== 'local') return undefined
  return valor?.trim() || undefined
}
