// Textos de e-mail e da página /robo (G4, fatia 5): formato, variáveis e coerência com o código.
import { describe, expect, it } from 'vitest'
import { VALIDADE_DO_LINK_MIN } from '@shared/email/link-magico'
import { INTERVALO_PADRAO_MS, INTERVALO_POR_DOMINIO_MS, USER_AGENT } from '@shared/coleta/rede'
import { NOME_DO_ROBO } from '@shared/coleta/robots'
import { EMAIL_DE_CONTATO } from '@shared/contratos/legal'
import emails from '../../docs/conteudo/emails.json'
import robo from '../../docs/conteudo/robo.json'
import { DADO_PESSOAL, LINGUAGEM_PROIBIDA, NOMES_DE_LEILOEIROS, achados } from './conteudo-teste'
import {
  MODELOS_DE_EMAIL_COM_TEXTO,
  paginaDeTextoSchema,
  preencherTexto,
  textosDosEmailsSchema,
  variaveisDoTexto,
  type TextoDeEmail,
} from './textos'

const textos = textosDosEmailsSchema.parse(emails)
const pagina = paginaDeTextoSchema.parse(robo)

/** Todo texto que chega à pessoa (sem as descrições das variáveis, que são para a H). */
function textosVisiveis(): string[] {
  const doModelo = (t: TextoDeEmail) => [
    t.assunto,
    t.previa,
    ...t.paragrafos,
    ...(t.botao ? [t.botao.rotulo] : []),
    ...t.depoisDoBotao,
    ...(t.listas ? Object.values(t.listas) : []),
  ]
  const pag = Object.values(textos.paginaDeDescadastro).flatMap((e) => Object.values(e))
  return [
    textos.avisoLegal,
    ...textos.rodapes.alerta,
    ...textos.rodapes.transacional,
    ...textos.modelos.flatMap(doModelo),
    textos.itemDeAlerta.titulo,
    ...textos.itemDeAlerta.linhas,
    textos.itemDeAlerta.linhaDoFavorito,
    textos.itemDeAlerta.botao.rotulo,
    ...Object.values(textos.motivos),
    ...Object.values(textos.selos),
    ...pag,
    pagina.titulo,
    pagina.resumo,
    pagina.textoMd,
  ]
}

describe('textos dos e-mails (G4)', () => {
  it('validam contra o schema, com um texto para cada modelo', () => {
    const resultado = textosDosEmailsSchema.safeParse(emails)
    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true)
    expect(textos.modelos.map((m) => m.modelo).sort()).toEqual(
      [...MODELOS_DE_EMAIL_COM_TEXTO].sort(),
    )
  })

  it('cada modelo declara exatamente as variáveis que usa (rodapé à parte)', () => {
    const doRodape = (t: TextoDeEmail) =>
      textos.rodapes[t.rodape].flatMap((linha) => variaveisDoTexto(linha))
    for (const t of textos.modelos) {
      const usadas = new Set(
        [t.assunto, t.previa, ...t.paragrafos, ...t.depoisDoBotao, t.botao?.url ?? '']
          .flatMap(variaveisDoTexto)
          .filter((v) => !doRodape(t).includes(v)),
      )
      expect([...usadas].sort(), t.modelo).toEqual(Object.keys(t.variaveis).sort())
    }
  })

  it('os rodapés, o item de alerta e os motivos declaram as variáveis que usam', () => {
    const doRodape = [...textos.rodapes.alerta, ...textos.rodapes.transacional].flatMap(
      variaveisDoTexto,
    )
    expect([...new Set(doRodape)].sort()).toEqual(Object.keys(textos.variaveisDosRodapes).sort())

    const item = textos.itemDeAlerta
    const doItem = [item.titulo, ...item.linhas, item.botao.url].flatMap(variaveisDoTexto)
    expect([...new Set(doItem)].sort()).toEqual(Object.keys(item.variaveis).sort())

    const dosMotivos = Object.values(textos.motivos).flatMap(variaveisDoTexto)
    expect([...new Set(dosMotivos)].sort()).toEqual(Object.keys(textos.variaveisDosMotivos).sort())
  })

  it('todo alerta e resumo tem o descadastro de um clique e a página da conta', () => {
    expect(textos.rodapes.alerta.join('\n')).toContain('{{urlDescadastro}}')
    expect(textos.rodapes.alerta.join('\n')).toContain('{{urlConta}}')
    for (const modelo of ['alerta_imediato', 'resumo_diario', 'resumo_semanal']) {
      const t = textos.modelos.find((m) => m.modelo === modelo)
      expect(t?.rodape, modelo).toBe('alerta')
      expect(t?.listas, modelo).not.toBeNull()
    }
  })

  it('o aviso legal é a frase fixa da ficha (PRD 4.5)', () => {
    expect(textos.avisoLegal).toBe(
      'Análise automática; não substitui advogado. Confira o edital oficial antes de dar lance.',
    )
  })

  it('o login fala da validade real do link', () => {
    const login = textos.modelos.find((m) => m.modelo === 'login') as TextoDeEmail
    expect(login.variaveis.validadeMin).toContain(String(VALIDADE_DO_LINK_MIN))
  })

  it('não usa linguagem de indicação de compra, nome de leiloeiro nem dado pessoal', () => {
    const tudo = textosVisiveis().join('\n')
    expect(achados(tudo, LINGUAGEM_PROIBIDA)).toEqual([])
    expect(achados(tudo, NOMES_DE_LEILOEIROS)).toEqual([])
    expect(achados(tudo, DADO_PESSOAL)).toEqual([])
  })

  it('preencherTexto troca as variáveis e recusa texto com variável faltando', () => {
    const motivo = textos.motivos.preco_caiu
    expect(preencherTexto(motivo, { precoAnterior: 'R$ 300 mil', precoAtual: 'R$ 250 mil' })).toBe(
      'O preço caiu de R$ 300 mil para R$ 250 mil',
    )
    expect(() => preencherTexto(motivo, { precoAnterior: 'R$ 300 mil' })).toThrow(/precoAtual/)
  })
})

describe('página /robo (G4)', () => {
  it('valida contra o schema', () => {
    const resultado = paginaDeTextoSchema.safeParse(robo)
    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true)
  })

  it('mostra o User-Agent e o nome que o coletor usa de verdade', () => {
    expect(pagina.textoMd).toContain(USER_AGENT)
    expect(pagina.textoMd).toMatch(new RegExp(`User-agent: ${NOME_DO_ROBO}\\b`, 'i'))
  })

  it('o ritmo descrito é o do coletor', () => {
    expect(INTERVALO_POR_DOMINIO_MS['venda-imoveis.caixa.gov.br']).toBe(1000)
    expect(pagina.textoMd).toContain('1 pedido por segundo no site da Caixa')
    expect(pagina.textoMd).toContain(`1 pedido a cada ${INTERVALO_PADRAO_MS / 1000} segundos`)
  })

  it('o horário é o da coleta pela máquina (uma vez por dia, pela manhã) e o robô para no bloqueio', () => {
    expect(pagina.textoMd).toContain('uma coleta por dia, pela manhã')
    expect(pagina.textoMd).not.toMatch(/madrugada|a partir das 5h/)
    expect(pagina.textoMd).toMatch(/captcha[^.]*o robô para naquele site/)
    expect(pagina.textoMd).toContain('ninguém tenta contornar')
  })

  it('explica como pedir para parar e quem contatar', () => {
    expect(pagina.textoMd).toMatch(/Disallow: \//)
    expect(pagina.textoMd).toContain(EMAIL_DE_CONTATO)
    expect(pagina.textoMd).not.toMatch(/PREENCHER|Rascunho/)
  })
})
