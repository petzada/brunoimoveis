import { describe, expect, it } from 'vitest'
import { CHAVES_CAMPO, CODIGOS_RISCO } from '@shared/contratos/analise'
import { CAMPOS_DO_RISCO, ROTULO_DO_CAMPO, statusDoGrupo, textoDoValor } from './leitura'

describe('textoDoValor', () => {
  it('formata dinheiro, data do edital, área, fração e enums em português', () => {
    expect(textoDoValor('iptu_atrasado_valor', 420_000)).toBe('R$ 4.200')
    expect(textoDoValor('data_leilao_1', '2026-12-22')).toBe('22/12/2026')
    expect(textoDoValor('area_privativa_m2', 68.4)).toBe('68 m²')
    expect(textoDoValor('comissao_leiloeiro', 0.05)).toBe('5%')
    expect(textoDoValor('comissao_leiloeiro', 0.025)).toBe('2,5%')
    expect(textoDoValor('ocupacao', 'ocupado')).toBe('Ocupado')
    expect(textoDoValor('iptu_atrasado_responsavel', 'sub_rogado_no_preco')).toBe(
      'Já descontado do preço',
    )
    expect(textoDoValor('venda_no_estado', true)).toBe('Sim')
  })

  it('nao_informado e nulo viram null; listas viram contagem', () => {
    expect(textoDoValor('aceita_fgts', 'nao_informado')).toBeNull()
    expect(textoDoValor('valor_divida', null)).toBeNull()
    expect(textoDoValor('processos_citados', [])).toBe('Nenhum')
    expect(
      textoDoValor('onus_matricula', [
        { tipo: 'penhora', descricao: 'x', baixado: false },
        { tipo: 'hipoteca', descricao: 'y', baixado: true },
      ]),
    ).toBe('1 ativo')
  })
})

describe('mapas do contrato', () => {
  it('todo campo tem rótulo e todo código de risco do catálogo aponta para campos', () => {
    for (const chave of CHAVES_CAMPO) expect(ROTULO_DO_CAMPO[chave]).toBeTruthy()
    for (const codigo of CODIGOS_RISCO) expect(CAMPOS_DO_RISCO[codigo]?.length).toBeGreaterThan(0)
  })

  it('a dúvida vence no grupo; só nao_informado fica nao_informado', () => {
    expect(statusDoGrupo(['verificado', 'nao_verificado', 'corrigido'])).toBe('nao_verificado')
    expect(statusDoGrupo(['verificado', 'corrigido'])).toBe('corrigido')
    expect(statusDoGrupo(['nao_informado', 'verificado'])).toBe('verificado')
    expect(statusDoGrupo(['nao_informado'])).toBe('nao_informado')
    expect(statusDoGrupo([])).toBeNull()
  })
})
