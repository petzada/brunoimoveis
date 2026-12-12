// Modelos de e-mail (H3) e página de descadastro: conteúdo, aviso legal, nada de recomendação de
// compra, nenhum rastreador (imagem, script) e os cabeçalhos de descadastro nos alertas.
import { describe, expect, it } from 'vitest'
import { cabecalhosDeDescadastro } from '../../contratos/notificacoes'
import type { DadosDoAlerta } from './dados'
import {
  AVISO_LEGAL,
  dataEmSaoPaulo,
  emailDeContaApagada,
  emailDeLogin,
  emailMascarado,
  modeloPronto,
  montarEmail,
  paginaDeDescadastro,
} from './index'
import * as TEXTOS from './textos'

const CONTEXTO = { urlBase: 'http://localhost:3000/' }
const DESCADASTRO = 'http://localhost:3000/api/descadastro?token=' + 'a'.repeat(43)

/** Palavras que a voz do produto nunca usa (DESIGN.md, AGENTS.md regra 6). */
const PROIBIDAS = /recomendamos|\bcompre\b|ótimo negócio|oportunidade/i

function conferirBasico(email: { texto: string; html?: string }) {
  expect(email.html).toBeDefined()
  expect(email.texto).toContain(AVISO_LEGAL)
  expect(email.html!).toContain(AVISO_LEGAL)
  expect(email.html).toMatch(/^<!DOCTYPE html/i)
  expect(email.html).toContain('lang="pt-BR"')
  // Nenhum rastreador nem conteúdo externo: sem imagem, sem script, sem folha de estilo remota.
  expect(email.html).not.toMatch(/<img|<script|<link\b/i)
  expect(`${email.texto}\n${email.html}`).not.toMatch(PROIBIDAS)
}

function alerta(extra: Partial<DadosDoAlerta> = {}): DadosDoAlerta & Record<string, unknown> {
  return {
    destinoTipo: 'usuario',
    destinoId: 'usr_1',
    itens: [
      {
        imovelId: 'imv_1',
        motivo: 'novo',
        tipo: 'apartamento',
        local: 'Vila Mariana, Sao Paulo',
        precoCentavos: 312_000_00,
        resultado: 'cabe',
        perfil: 'Revenda em SP',
        dataLeilao: '2026-12-20T13:00:00.000Z',
      },
      {
        imovelId: 'imv_2',
        motivo: 'preco_caiu',
        tipo: 'casa',
        local: 'Campinas',
        precoCentavos: null,
        resultado: null,
        perfil: null,
        dataLeilao: null,
      },
    ],
    excedentes: 0,
    urlDescadastro: DESCADASTRO,
    ...extra,
  }
}

describe('modelos de alerta e resumo', () => {
  it('alerta imediato: imóveis, motivos, resultado em palavra, links da ficha e descadastro', async () => {
    const email = await montarEmail('alerta_imediato', alerta(), CONTEXTO)
    conferirBasico(email)
    expect(email.assunto).toBe('2 imóveis novos para o seu perfil')
    expect(email.texto).toContain('Novo no leilão')
    expect(email.texto).toContain('Favorito: o preço caiu')
    expect(email.texto).toContain('Cabe')
    expect(email.texto).toContain('R$ 312 mil')
    expect(email.texto).toContain('Preço não informado')
    expect(email.texto).toContain('Perfil: Revenda em SP')
    expect(email.texto).toContain('Leilão em 20/12/2026')
    expect(email.html).toContain('href="http://localhost:3000/imovel/imv_1"')
    expect(email.html).toContain('href="http://localhost:3000/imovel/imv_2"')
    expect(email.html).toContain(`href="${DESCADASTRO}"`)
    expect(email.html).toContain('href="http://localhost:3000/conta"')
    expect(email.cabecalhos).toEqual(cabecalhosDeDescadastro(DESCADASTRO))
  })

  it('resumos diário e semanal; excedentes viram "mais N no feed"', async () => {
    const diario = await montarEmail('resumo_diario', alerta({ excedentes: 3 }), CONTEXTO)
    conferirBasico(diario)
    expect(diario.assunto).toBe('Seu resumo do dia: 5 imóveis')
    expect(diario.texto).toContain('Mais 3 imóveis ficaram de fora deste e-mail')
    expect(diario.html).toContain('href="http://localhost:3000/inicio"')

    const semanal = await montarEmail(
      'resumo_semanal',
      alerta({ itens: [alerta().itens[0]!] }),
      CONTEXTO,
    )
    conferirBasico(semanal)
    expect(semanal.assunto).toBe('Seu resumo da semana: 1 imóvel')
    expect(semanal.texto).not.toContain('ficaram de fora')
  })

  it('texto do catálogo é escapado no HTML', async () => {
    const email = await montarEmail(
      'alerta_imediato',
      alerta({ itens: [{ ...alerta().itens[1]!, local: '<script>alert(1)</script> & Cia' }] }),
      CONTEXTO,
    )
    expect(email.html).not.toContain('<script>alert(1)</script>')
    expect(email.html).toContain('&lt;script&gt;')
  })

  it('dados fora do formato lançam (vai para a DLQ, não sai e-mail quebrado)', async () => {
    await expect(montarEmail('alerta_imediato', {}, CONTEXTO)).rejects.toThrow()
    await expect(montarEmail('resumo_diario', alerta({ itens: [] }), CONTEXTO)).rejects.toThrow()
    await expect(
      montarEmail('alerta_imediato', alerta({ urlDescadastro: 'não é url' }), CONTEXTO),
    ).rejects.toThrow()
    const seis = Array.from({ length: 6 }, (_, i) => ({
      ...alerta().itens[0]!,
      imovelId: `imv_${i}`,
    }))
    await expect(
      montarEmail('alerta_imediato', alerta({ itens: seis }), CONTEXTO),
    ).rejects.toThrow()
  })
})

describe('outros modelos', () => {
  it('login: o link e a validade, sem descadastro', async () => {
    const link = 'http://localhost:3000/api/auth/magic-link/verify?token=abc&callbackURL=%2Finicio'
    const email = await montarEmail('login', { link }, CONTEXTO)
    conferirBasico(email)
    expect(email.assunto).toBe('Seu link de acesso')
    expect(email.texto).toContain('15 minutos')
    expect(email.html).toContain(link.replace(/&/g, '&amp;'))
    expect(email.cabecalhos).toBeUndefined()

    const pronto = await emailDeLogin('ana@exemplo.invalid', link)
    expect(pronto).toMatchObject({ para: 'ana@exemplo.invalid', assunto: 'Seu link de acesso' })
    expect(pronto.html).toContain('Entrar')
  })

  it('análise pronta: link para a ficha do upload e o prazo de retenção', async () => {
    const email = await montarEmail('analise_pronta', { analiseId: 'ana_1' }, CONTEXTO)
    conferirBasico(email)
    expect(email.html).toContain('href="http://localhost:3000/analises/ana_1"')
    expect(email.texto).toContain('90 dias')
  })

  it('lista de espera e convite (mesmo conteúdo do T0, agora com a moldura)', async () => {
    const lista = await montarEmail('lista_espera', { desde: '2026-12-13T01:30:00.000Z' }, CONTEXTO)
    conferirBasico(lista)
    expect(lista.assunto).toBe('Você está na lista de espera')
    expect(lista.texto).toContain('desde 12/12/2026')
    expect(lista.html).toContain('href="http://localhost:3000/glossario"')

    const convite = await montarEmail('convite', {}, CONTEXTO)
    conferirBasico(convite)
    expect(convite.assunto).toBe('Sua vaga abriu: crie sua conta')
    expect(convite.texto).toContain('http://localhost:3000/entrar')
  })

  it('conta apagada: confirmação com chave de idempotência', async () => {
    const email = await emailDeContaApagada('ana@exemplo.invalid', 'conta_apagada:usr_1')
    conferirBasico(email)
    expect(email).toMatchObject({
      para: 'ana@exemplo.invalid',
      assunto: 'Sua conta foi apagada',
      chaveDeIdempotencia: 'conta_apagada:usr_1',
    })
    // O corpo não repete o e-mail da pessoa.
    expect(email.texto).not.toContain('ana@exemplo.invalid')
  })

  it('iscas são do M1 e ainda lançam', async () => {
    expect(modeloPronto('alerta_imediato')).toBe(true)
    expect(modeloPronto('isca_a')).toBe(false)
    await expect(montarEmail('isca_b', {}, CONTEXTO)).rejects.toThrow(/M1/)
  })
})

describe('textos', () => {
  it('nenhum texto provisório usa palavras proibidas', () => {
    const tudo = JSON.stringify(TEXTOS, (_chave, valor) =>
      typeof valor === 'function' ? String(valor(2, 'x')) : valor,
    )
    expect(tudo).not.toMatch(PROIBIDAS)
  })

  it('data em São Paulo e e-mail mascarado', () => {
    expect(dataEmSaoPaulo('2026-01-01T02:59:00.000Z')).toBe('31/12/2025')
    expect(emailMascarado('maria@email.com')).toBe('m•••@email.com')
    expect(emailMascarado('semarroba')).toBe('•••')
  })
})

describe('página de descadastro', () => {
  const contexto = {
    urlBase: 'http://localhost:3000',
    acaoDoFormulario: '/api/descadastro?token=x',
  }

  it('confirmar tem os dois botões em POST, sem script', async () => {
    const html = await paginaDeDescadastro({ tipo: 'confirmar' }, contexto)
    expect(html).toContain('Parar os alertas por e-mail?')
    expect(
      html.match(/<form[^>]*action="\/api\/descadastro\?token=x" method="post">/g),
    ).toHaveLength(2)
    expect(html).toContain('value="parar"')
    expect(html).toContain('value="semanal"')
    expect(html).not.toMatch(/<script|<img/i)
    expect(html).toContain('noindex')
  })

  it('feito mostra o e-mail mascarado e o desfazer; inválido leva à entrada', async () => {
    const feito = await paginaDeDescadastro(
      { tipo: 'feito', emailMascarado: 'm•••@email.com' },
      contexto,
    )
    expect(feito).toContain('Pronto, você não recebe mais alertas')
    expect(feito).toContain('m•••@email.com')
    expect(feito).toContain('value="desfazer"')

    const invalido = await paginaDeDescadastro({ tipo: 'invalido' }, contexto)
    expect(invalido).toContain('Este link não vale mais')
    expect(invalido).toContain('href="http://localhost:3000/entrar"')
    expect(invalido).not.toContain('<form')
  })
})
