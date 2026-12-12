import { createExecutionContext, createMessageBatch, getQueueResult } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import { NOMES_DAS_FILAS, filaDeMortas, FILA_NA_CLOUDFLARE } from '../../shared/contratos/filas'
import { global } from '../../shared/db/dono'
import { mensagemMorta } from '../../shared/db/schema'
import motor, { consumirLote } from './index'
import { CONSUMIDORES, MODULOS, ROTINAS, minutoDoDiaEmSaoPaulo, rotinasDoMinuto } from './registro'

/** Instante UTC de um horário em São Paulo (UTC−3) num dia qualquer. */
const emSaoPaulo = (hora: number, minuto = 0) => Date.UTC(2026, 11, 14, hora + 3, minuto)

describe('registro do motor', () => {
  it('toda fila tem consumidor e todo módulo existe', () => {
    for (const fila of NOMES_DAS_FILAS) expect(MODULOS[CONSUMIDORES[fila]]).toBeDefined()
    for (const rotina of ROTINAS) expect(MODULOS[rotina.modulo]).toBeDefined()
  })

  it('nenhum handler vazio: toda fila tem `consumir` e toda rotina tem `rotina` de verdade', () => {
    for (const fila of NOMES_DAS_FILAS) {
      const modulo = MODULOS[CONSUMIDORES[fila]]
      expect(typeof modulo.consumir, `fila ${fila} → ${modulo.nome}`).toBe('function')
    }
    for (const rotina of ROTINAS) {
      expect(typeof MODULOS[rotina.modulo].rotina, `rotina de ${rotina.modulo}`).toBe('function')
      expect(rotina.aCadaMinutos).toBeGreaterThan(0)
      expect(rotina.deslocamento).toBeGreaterThanOrEqual(0)
      expect(rotina.deslocamento).toBeLessThan(rotina.aCadaMinutos)
    }
    // Todo módulo com handler está ligado a uma fila ou rotina (handler solto não roda nunca).
    const ligados = new Set([...Object.values(CONSUMIDORES), ...ROTINAS.map((r) => r.modulo)])
    for (const [nome, modulo] of Object.entries(MODULOS)) {
      expect(modulo.nome).toBe(nome)
      if (modulo.consumir || modulo.rotina) expect(ligados.has(modulo.nome), nome).toBe(true)
    }
    // Só o `mercado` fica sem job no M0 (bases offline em ferramentas/; mercado.md).
    const semJob = Object.values(MODULOS)
      .filter((modulo) => !modulo.consumir && !modulo.rotina)
      .map((modulo) => modulo.nome)
    expect(semJob).toEqual(['mercado'])
  })

  it('cada horário de contratos.md §5 tem a sua rotina', () => {
    const porModulo = (modulo: string) => ROTINAS.filter((r) => r.modulo === modulo)
    expect(porModulo('coleta')).toMatchObject([{ aCadaMinutos: 24 * 60, deslocamento: 5 * 60 }])
    expect(porModulo('enriquecimento')).toMatchObject([
      { aCadaMinutos: 24 * 60, deslocamento: 6 * 60 + 30 },
    ])
    expect(porModulo('analise')).toMatchObject([{ aCadaMinutos: 30, deslocamento: 0 }])
    expect(porModulo('alertas')).toMatchObject([{ aCadaMinutos: 15, deslocamento: 0 }])
    // A cada 15 min (contas, pedido #89); às 03:00 a completa (o módulo decide pelo minuto).
    expect(porModulo('manutencao')).toMatchObject([{ aCadaMinutos: 15, deslocamento: 0 }])
    expect(rotinasDoMinuto(emSaoPaulo(3, 0)).map((r) => r.modulo)).toContain('manutencao')
  })

  it('os horários seguem São Paulo', () => {
    expect(minutoDoDiaEmSaoPaulo(emSaoPaulo(0, 0))).toBe(0)
    const nomes = (instante: number) => rotinasDoMinuto(instante).map((rotina) => rotina.modulo)
    expect(nomes(emSaoPaulo(5, 0))).toEqual(['coleta', 'analise', 'alertas', 'manutencao'])
    expect(nomes(emSaoPaulo(3, 0))).toEqual(['analise', 'alertas', 'manutencao'])
    expect(nomes(emSaoPaulo(8, 0))).toEqual(['analise', 'alertas', 'manutencao'])
    expect(nomes(emSaoPaulo(8, 15))).toEqual(['alertas', 'manutencao'])
    expect(nomes(emSaoPaulo(8, 30))).toEqual(['analise', 'alertas', 'manutencao'])
    expect(nomes(emSaoPaulo(8, 31))).toEqual([])
    expect(nomes(emSaoPaulo(6, 30))).toEqual(['analise', 'enriquecimento', 'alertas', 'manutencao'])
  })
})

describe('filas', () => {
  it('mensagem válida vai para o módulo e é confirmada', async () => {
    // Mock obrigatório: o consumidor real da coleta iria à Caixa (AGENTS.md regra 8). A coleta tem
    // testes próprios com rede simulada (motor/src/coleta/coleta.test.ts).
    const consumir = vi.spyOn(MODULOS.coleta, 'consumir').mockResolvedValue()
    const lote = createMessageBatch(FILA_NA_CLOUDFLARE.coleta, [
      { id: 'm1', timestamp: new Date(), body: { fonte: 'caixa' }, attempts: 1 },
    ])
    const execucao = createExecutionContext()
    await motor.queue(lote, env, execucao)
    const resultado = await getQueueResult(lote, execucao)
    expect(resultado.explicitAcks).toEqual(['m1'])
    expect(consumir).toHaveBeenCalledWith('coleta', { fonte: 'caixa' }, expect.anything(), {
      id: 'm1',
      tentativa: 1,
    })
  })

  it('falha volta para a fila com backoff', async () => {
    vi.spyOn(MODULOS.analise, 'consumir').mockRejectedValue(new Error('falhou'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const lote = createMessageBatch(FILA_NA_CLOUDFLARE.lote_analise, [
      { id: 'm2', timestamp: new Date(), body: { loteId: 'lot_1' }, attempts: 3 },
    ])
    const retry = vi.spyOn(lote.messages[0]!, 'retry')
    const execucao = createExecutionContext()
    await consumirLote(lote, env, execucao)
    expect(retry).toHaveBeenCalledWith({ delaySeconds: 120 })
    expect((await getQueueResult(lote, execucao)).retryMessages).toMatchObject([{ msgId: 'm2' }])
  })

  it('mensagem fora do contrato e mensagem morta são gravadas e alertadas', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const aviso = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const execucao = createExecutionContext()
    const invalida = createMessageBatch(FILA_NA_CLOUDFLARE.enriquecer, [
      { id: 'm3', timestamp: new Date(), body: { outra: 1 }, attempts: 1 },
    ])
    await consumirLote(invalida, env, execucao)
    const morta = createMessageBatch(filaDeMortas('notificar'), [
      { id: 'm4', timestamp: new Date(), body: { destino: 'x' }, attempts: 6 },
    ])
    await consumirLote(morta, env, execucao)
    expect((await getQueueResult(morta, execucao)).explicitAcks).toEqual(['m4'])

    const linhas = await global(env.DB).selecionar(mensagemMorta).orderBy(mensagemMorta.fila)
    expect(linhas.map((linha) => [linha.fila, linha.erro, linha.tentativas])).toEqual([
      ['enriquecer', 'fora do contrato', 1],
      ['notificar', 'esgotou as tentativas', 6],
    ])
    // Sem Telegram no teste: o alerta vai para o log.
    expect(aviso).toHaveBeenCalledWith('alerta da equipe (sem Telegram)', expect.anything())
  })
})

describe('/saude', () => {
  it('responde 200 com D1, R2, filas e fontes', async () => {
    const resposta = await motor.fetch(new Request('https://motor.teste/saude'), env)
    expect(resposta.status).toBe(200)
    const corpo = (await resposta.json()) as Record<string, unknown>
    expect(corpo).toMatchObject({ ok: true, d1: { ok: true }, r2: { ok: true } })
    expect(typeof corpo.mensagensMortas).toBe('number')
    expect((corpo.fontes as unknown[]).length).toBe(3)
  })

  it('outras rotas: 404', async () => {
    expect((await motor.fetch(new Request('https://motor.teste/x'), env)).status).toBe(404)
  })
})
