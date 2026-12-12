import { describe, expect, it } from 'vitest'
import { caixaDeEntrada, validarEmail } from './email'
import { estadoInicialEntrar } from './entrar-estado'
import { dataCurta, lerReais, reais, reaisAbreviado, tempoDesde } from './formatos'

describe('formatos', () => {
  it('dinheiro por extenso e abreviado', () => {
    expect(reais(50000)).toBe('R$ 50.000')
    expect(reaisAbreviado(50000)).toBe('R$ 50 mil')
    expect(reaisAbreviado(52500)).toBe('R$ 52,5 mil')
    expect(reaisAbreviado(1_500_000)).toBe('R$ 1,5 milhão')
    expect(reaisAbreviado(2_000_000)).toBe('R$ 2 milhões')
    expect(reaisAbreviado(800)).toBe('R$ 800')
  })

  it('lê o que a pessoa digita no campo de dinheiro', () => {
    expect(lerReais('R$ 50.000')).toBe(50000)
    expect(lerReais('50000')).toBe(50000)
    expect(lerReais('50.000,90')).toBe(50000)
    expect(lerReais('R$ ')).toBeNull()
    expect(lerReais('')).toBeNull()
  })

  it('data no fuso de São Paulo e tempo desde a coleta', () => {
    expect(dataCurta('2026-12-12T02:00:00Z')).toBe('11/12/2026')
    expect(dataCurta('não é data')).toBeNull()
    const agora = new Date('2026-12-12T12:00:00Z')
    expect(tempoDesde('2026-12-12T10:00:00Z', agora)).toBe('2 h')
    expect(tempoDesde('2026-12-12T11:25:00Z', agora)).toBe('35 min')
    expect(tempoDesde('2026-12-12T11:59:50Z', agora)).toBe('1 min')
    expect(tempoDesde('2026-12-09T12:00:00Z', agora)).toBe('3 dias')
  })
})

describe('validarEmail', () => {
  it('aceita e normaliza', () => {
    expect(validarEmail('  Ana@Gmail.com ')).toEqual({ ok: true, email: 'ana@gmail.com' })
  })

  it.each([
    ['', 'Digite seu e-mail'],
    ['ana.gmail.com', 'Falta o @, como em ana@gmail.com'],
    ['ana@gmail', 'Parece que falta o final, como .com'],
    ['ana@gmail.c', 'Parece que falta o final, como .com'],
    ['@gmail.com', 'Falta o começo, antes do @'],
    ['ana@', 'Falta o final, como gmail.com'],
    ['ana maria@gmail.com', 'Tire os espaços do e-mail'],
    ['a@b@c.com', 'O e-mail tem mais de um @'],
    ['ana@-gmail.com', 'Confira o e-mail; ele parece incompleto'],
  ])('recusa %j com uma saída clara', (texto, mensagem) => {
    expect(validarEmail(texto)).toEqual({ ok: false, mensagem })
  })

  it('aponta a caixa de entrada dos provedores comuns', () => {
    expect(caixaDeEntrada('ana@gmail.com')?.nome).toBe('Gmail')
    expect(caixaDeEntrada('ana@hotmail.com.br')?.nome).toBe('Outlook')
    expect(caixaDeEntrada('ana@empresa.com.br')).toBeNull()
  })
})

describe('estadoInicialEntrar', () => {
  it('sem erro, formulário vazio', () => {
    expect(estadoInicialEntrar({})).toEqual({ tipo: 'formulario' })
  })
  it('link vencido ou já usado vira "link expirado"', () => {
    expect(estadoInicialEntrar({ error: 'INVALID_TOKEN', via: 'link' })).toEqual({
      tipo: 'expirado',
    })
    expect(estadoInicialEntrar({ error: 'INVALID_TOKEN' })).toEqual({ tipo: 'expirado' })
  })
  it('sem convite, pelo link ou pelo Google', () => {
    expect(estadoInicialEntrar({ error: 'SEM_CONVITE', via: 'link' })).toEqual({
      tipo: 'sem_convite',
      via: 'link',
    })
    expect(estadoInicialEntrar({ error: 'SEM_CONVITE', via: 'google' })).toEqual({
      tipo: 'sem_convite',
      via: 'google',
    })
  })
  it('qualquer outra falha do Google mostra o aviso do Google', () => {
    expect(estadoInicialEntrar({ error: 'access_denied', via: 'google' })).toEqual({
      tipo: 'formulario',
      aviso: 'google',
    })
  })
  it('outra falha do link mostra o aviso genérico', () => {
    expect(estadoInicialEntrar({ error: 'failed_to_create_session', via: 'link' })).toEqual({
      tipo: 'formulario',
      aviso: 'link',
    })
  })
})
