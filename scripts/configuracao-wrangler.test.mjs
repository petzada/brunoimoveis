// Fatia 6 (Z.1): os dois wrangler.jsonc batem com o contrato das filas (shared/contratos/filas.ts) e com
// o cron único do motor (contratos.md §5). Um consumidor, produtor ou DLQ faltando quebraria o deploy
// ou deixaria mensagens sem dono em produção.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  BINDING_DA_FILA,
  FILA_NA_CLOUDFLARE,
  NOMES_DAS_FILAS,
  TENTATIVAS_DA_FILA,
  filaDeMortas,
} from '../shared/contratos/filas'

/** Lê JSONC: tira comentários (fora de strings) e vírgulas antes de `}`/`]`. */
function lerJsonc(texto) {
  let saida = ''
  let emString = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (emString) {
      saida += c
      if (c === '\\') saida += texto[++i]
      else if (c === '"') emString = false
      continue
    }
    if (c === '"') {
      emString = true
      saida += c
    } else if (c === '/' && texto[i + 1] === '/') {
      while (i < texto.length && texto[i] !== '\n') i++
      saida += '\n'
    } else if (c === '/' && texto[i + 1] === '*') {
      i = texto.indexOf('*/', i + 2) + 1
    } else saida += c
  }
  return JSON.parse(saida.replace(/,(\s*[}\]])/g, '$1'))
}

const web = lerJsonc(readFileSync('wrangler.jsonc', 'utf8'))
const motor = lerJsonc(readFileSync('motor/wrangler.jsonc', 'utf8'))

describe('wrangler.jsonc (web e motor)', () => {
  it('o motor tem um cron só, o dispatcher por minuto (motor/src/registro.ts)', () => {
    expect(motor.triggers.crons).toEqual(['* * * * *'])
    expect(web.triggers).toBeUndefined()
  })

  it('os dois Workers produzem em todas as filas, com o binding do contrato', () => {
    const esperado = NOMES_DAS_FILAS.map((fila) => ({
      binding: BINDING_DA_FILA[fila],
      queue: FILA_NA_CLOUDFLARE[fila],
    }))
    expect(motor.queues.producers).toEqual(esperado)
    expect(web.queues.producers).toEqual(esperado)
    expect(web.queues.consumers).toBeUndefined()
  })

  it('o motor consome toda fila e toda fila de mortas, e nenhuma outra', () => {
    const consumidores = new Map(motor.queues.consumers.map((c) => [c.queue, c]))
    const esperadas = NOMES_DAS_FILAS.flatMap((fila) => [
      FILA_NA_CLOUDFLARE[fila],
      filaDeMortas(fila),
    ])
    expect([...consumidores.keys()].sort()).toEqual([...esperadas].sort())
    for (const fila of NOMES_DAS_FILAS) {
      const consumidor = consumidores.get(FILA_NA_CLOUDFLARE[fila])
      expect(consumidor.dead_letter_queue, fila).toBe(filaDeMortas(fila))
      expect(consumidor.max_retries, fila).toBe(TENTATIVAS_DA_FILA)
      expect(consumidores.get(filaDeMortas(fila)).dead_letter_queue, fila).toBeUndefined()
    }
    // Uma execução por vez onde duas dariam problema (contratos.md §5; pedidos #47 e #71 b).
    for (const fila of ['coleta', 'documentos', 'lote_analise', 'geocodificar']) {
      expect(consumidores.get(FILA_NA_CLOUDFLARE[fila]).max_concurrency, fila).toBe(1)
    }
  })

  it('D1, R2 e variáveis iguais nos dois Workers', () => {
    expect(web.d1_databases).toHaveLength(1)
    expect(motor.d1_databases).toHaveLength(1)
    const [d1Web] = web.d1_databases
    const [d1Motor] = motor.d1_databases
    expect(d1Web.binding).toBe('DB')
    expect(d1Web.database_name).toBe('leiloes')
    expect(d1Motor.binding).toBe('DB')
    expect(d1Motor.database_name).toBe('leiloes')
    expect(d1Motor.database_id).toBe(d1Web.database_id)
    expect(web.r2_buckets).toEqual([{ binding: 'ARQUIVOS', bucket_name: 'leiloes' }])
    expect(motor.r2_buckets).toEqual(web.r2_buckets)
    // Só do motor: a coleta da Caixa roda na máquina do fundador (a Caixa barra os IPs da Cloudflare).
    const { COLETA_FORA_DA_NUVEM, ...varsComuns } = motor.vars
    expect(COLETA_FORA_DA_NUVEM).toBe('caixa')
    expect(varsComuns).toEqual(web.vars)
    expect(web.vars.URL_BASE).toBe('https://leiloes.marct.co')
  })

  it('a web responde no domínio leiloes.marct.co; o motor não tem rota pública', () => {
    expect(web.routes).toEqual([{ pattern: 'leiloes.marct.co', custom_domain: true }])
    expect(web.workers_dev).toBe(false)
    expect(motor.routes).toBeUndefined()
    expect(motor.workers_dev).toBe(false)
  })
})
