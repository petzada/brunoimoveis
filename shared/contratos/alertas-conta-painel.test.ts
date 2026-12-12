// Contratos da fatia 5: alertas, conta, descadastro, painel e textos legais.
import { describe, expect, it } from 'vitest'
import { documentosLegaisSchema } from './legal'
import {
  alteracaoDePreferenciasSchema,
  cabecalhosDeDescadastro,
  chaveDaMensagemDeAlerta,
  diaEmSaoPaulo,
  novoTokenDeDescadastro,
  pedidoDeContaSchema,
  TOKEN_DE_DESCADASTRO,
  tokenDeDescadastroSchema,
  urlDeDescadastro,
} from './notificacoes'
import {
  ehChaveFlag,
  pedidoDeConvitesSchema,
  pedidoDeFlagSchema,
  pedidoDePremissaSchema,
  pedidoDeReprocessarSchema,
  pedidoDeTermoSchema,
  periodoDoPainelSchema,
  valorDePremissaValido,
} from './painel'

describe('descadastro', () => {
  it('token opaco de 256 bits em base64url, sempre diferente', () => {
    const tokens = new Set(Array.from({ length: 50 }, () => novoTokenDeDescadastro()))
    expect(tokens.size).toBe(50)
    for (const token of tokens) expect(token).toMatch(TOKEN_DE_DESCADASTRO)
    expect(tokenDeDescadastroSchema.safeParse('curto').success).toBe(false)
  })

  it('link e cabeçalhos de um clique (RFC 8058)', () => {
    const url = urlDeDescadastro('https://leiloes.exemplo.invalid/', 'a-b_c')
    expect(url).toBe('https://leiloes.exemplo.invalid/api/descadastro?token=a-b_c')
    expect(cabecalhosDeDescadastro(url)).toEqual({
      'List-Unsubscribe': `<${url}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    })
  })
})

describe('alertas', () => {
  it('chave da mensagem: resumo por dia de São Paulo, imediato por janela de 15 min', () => {
    // 02:00 UTC do dia 12 é dia 11 em São Paulo.
    expect(diaEmSaoPaulo(new Date('2026-12-12T02:00:00Z'))).toBe('2026-12-11')
    expect(
      chaveDaMensagemDeAlerta('resumo_diario', 'usr_1', new Date('2026-12-12T11:00:00Z')),
    ).toBe('resumo_diario:usr_1:2026-12-12')
    const a = chaveDaMensagemDeAlerta(
      'alerta_imediato',
      'usr_1',
      Date.parse('2026-12-12T11:01:00Z'),
    )
    const b = chaveDaMensagemDeAlerta(
      'alerta_imediato',
      'usr_1',
      Date.parse('2026-12-12T11:14:59Z'),
    )
    const c = chaveDaMensagemDeAlerta(
      'alerta_imediato',
      'usr_1',
      Date.parse('2026-12-12T11:15:00Z'),
    )
    expect(a).toBe(b)
    expect(c).not.toBe(a)
  })

  it('PUT /api/conta: só campos conhecidos; E.164; frequência fechada', () => {
    expect(
      pedidoDeContaSchema.safeParse({ nome: ' Ana ', preferencias: { frequencia: 'semanal' } })
        .success,
    ).toBe(true)
    expect(pedidoDeContaSchema.safeParse({ papel: 'fundador' }).success).toBe(false)
    expect(alteracaoDePreferenciasSchema.safeParse({ frequencia: 'mensal' }).success).toBe(false)
    expect(alteracaoDePreferenciasSchema.safeParse({ whatsappE164: '11999990000' }).success).toBe(
      false,
    )
    expect(
      alteracaoDePreferenciasSchema.safeParse({ whatsappE164: '+5511999990000' }).success,
    ).toBe(true)
  })
})

describe('painel', () => {
  it('premissas: número finito (aceita vírgula) ou nível de reforma', () => {
    expect(valorDePremissaValido('comissao_leiloeiro', '0,05')).toBe('0.05')
    expect(valorDePremissaValido('comissao_leiloeiro', 0.05)).toBe('0.05')
    expect(valorDePremissaValido('comissao_leiloeiro', 'x')).toBeNull()
    expect(valorDePremissaValido('meses_reforma', 0)).toBe('0')
    expect(valorDePremissaValido('meses_reforma', -3)).toBeNull()
    expect(valorDePremissaValido('meses_reforma', '-3')).toBeNull()
    expect(valorDePremissaValido('juros_financiamento_anual', 1e300)).toBeNull()
    expect(valorDePremissaValido('itbi_aliquota_sp', '0x10')).toBeNull()
    expect(valorDePremissaValido('itbi_aliquota_sp', '1e3')).toBeNull()
    expect(valorDePremissaValido('itbi_aliquota_sp', ' ')).toBeNull()
    expect(valorDePremissaValido('reforma_padrao', 'media')).toBe('media')
    expect(valorDePremissaValido('reforma_padrao', 'nenhuma')).toBeNull()
    expect(pedidoDePremissaSchema.safeParse({ valor: Number.POSITIVE_INFINITY }).success).toBe(
      false,
    )
  })

  it('pedidos: termo, convites, flag, período e reprocessar', () => {
    expect(
      pedidoDeTermoSchema.safeParse({
        chave: 'Com Acento',
        termo: 't',
        curto: 'c',
        longoMd: 'l',
        publicado: true,
      }).success,
    ).toBe(false)
    expect(pedidoDeConvitesSchema.safeParse({ emails: [] }).success).toBe(false)
    expect(pedidoDeConvitesSchema.safeParse({ emails: Array(51).fill('a@b.c') }).success).toBe(
      false,
    )
    expect(pedidoDeFlagSchema.safeParse({ ligada: true, escopo: null }).success).toBe(true)
    expect(ehChaveFlag('trava_convite')).toBe(true)
    expect(ehChaveFlag('inventada')).toBe(false)
    expect(periodoDoPainelSchema.safeParse({ de: '2026-12-12', ate: '2026-12-01' }).success).toBe(
      false,
    )
    expect(pedidoDeReprocessarSchema.parse({ alvo: 'falhas' })).toEqual({ alvo: 'falhas', dias: 7 })
  })
})

describe('textos legais', () => {
  it('os quatro documentos, cada um uma vez', () => {
    const doc = (chave: string) => ({ chave, titulo: 'T', versao: '2026-12-12', textoMd: '# T' })
    expect(
      documentosLegaisSchema.safeParse(['termos', 'privacidade', 'aviso', 'lia'].map(doc)).success,
    ).toBe(true)
    expect(
      documentosLegaisSchema.safeParse(['termos', 'termos', 'aviso', 'lia'].map(doc)).success,
    ).toBe(false)
    expect(
      documentosLegaisSchema.safeParse(['termos', 'privacidade', 'aviso'].map(doc)).success,
    ).toBe(false)
  })
})
