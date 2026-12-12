// Modelos de e-mail (H3) com os textos da G (`docs/conteudo/emails.json`) e a página de descadastro:
// todas as variáveis preenchidas (nenhum `{{x}}` sobra), aviso legal, nada de recomendação de compra,
// nenhum rastreador (imagem, script) e os cabeçalhos de descadastro nos alertas.
import { describe, expect, it } from 'vitest'
import { MODELOS_DE_EMAIL_COM_TEXTO } from '../../contratos/conteudo'
import { cabecalhosDeDescadastro } from '../../contratos/notificacoes'
import { DIAS_DE_RETENCAO_DO_UPLOAD } from '../../contratos/upload'
import type { DadosDoAlerta } from './dados'
import {
  AVISO_LEGAL,
  dataEmSaoPaulo,
  emailDeLogin,
  emailMascarado,
  enderecoDoRemetente,
  modeloPronto,
  montarEmail,
  paginaDeDescadastro,
  TEXTOS,
  type EstadoDaPaginaDeDescadastro,
} from './index'
import { COMPLEMENTOS } from './textos'
import { dataHoraEmSaoPaulo } from './util'

const AGORA = new Date('2026-12-12T11:00:00.000Z')
const CONTEXTO = {
  urlBase: 'http://localhost:3000/',
  emailContato: 'leiloes@exemplo.invalid',
  agora: AGORA,
}
const DESCADASTRO = 'http://localhost:3000/api/descadastro?token=' + 'a'.repeat(43)

/** Palavras que a voz do produto nunca usa (DESIGN.md, AGENTS.md regra 6). */
const PROIBIDAS = /recomendamos|\bcompre\b|ótimo negócio|oportunidade/i
const SOBROU_VARIAVEL = /\{\{|\}\}/

function conferirBasico(email: { assunto?: string; texto: string; html?: string }) {
  expect(email.html).toBeDefined()
  expect(email.texto).toContain(AVISO_LEGAL)
  expect(email.html!).toContain(AVISO_LEGAL)
  expect(email.html).toMatch(/^<!DOCTYPE html/i)
  expect(email.html).toContain('lang="pt-BR"')
  // Nenhum rastreador nem conteúdo externo: sem imagem, sem script, sem folha de estilo remota.
  expect(email.html).not.toMatch(/<img|<script|<link\b/i)
  expect(`${email.texto}\n${email.html}`).not.toMatch(PROIBIDAS)
  // Nenhuma variável do texto da G sobrando.
  expect(`${email.assunto ?? ''}\n${email.texto}\n${email.html}`).not.toMatch(SOBROU_VARIAVEL)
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
        bairro: 'Vila Mariana',
        cidade: 'São Paulo',
        precoCentavos: 312_000_00,
        custoTotalCentavos: 355_000_00,
        resultado: 'cabe',
        perfil: 'Revenda em SP',
        dataLeilao: '2026-12-20T13:00:00.000Z',
      },
      {
        imovelId: 'imv_2',
        motivo: 'preco_caiu',
        tipo: 'casa',
        bairro: null,
        cidade: 'Campinas',
        precoCentavos: 200_000_00,
        precoAnteriorCentavos: 250_000_00,
        resultado: null,
        perfil: null,
        dataLeilao: null,
      },
    ],
    excedentes: 0,
    urlDescadastro: DESCADASTRO,
    janela: '2026-12-12T11:00:00.000Z',
    ...extra,
  }
}

/** Dados de exemplo de cada modelo, como as filas montam. */
const DADOS: Record<(typeof MODELOS_DE_EMAIL_COM_TEXTO)[number], Record<string, unknown>> = {
  login: { link: 'http://localhost:3000/api/auth/magic-link/verify?token=abc' },
  lista_espera: { desde: '2026-12-13T01:30:00.000Z' },
  convite: {},
  alerta_imediato: alerta(),
  resumo_diario: alerta(),
  resumo_semanal: alerta(),
  analise_pronta: { analiseId: 'ana_1', enviadoEm: '2026-12-10T15:00:00.000Z' },
  conta_exclusao_pedida: { apagarEm: '2026-12-13T17:30:00.000Z' },
  conta_apagada: {},
}

describe('todos os modelos com texto da G', () => {
  it.each(MODELOS_DE_EMAIL_COM_TEXTO)(
    '%s: assunto e parágrafos da G, todas as variáveis preenchidas, rodapé certo',
    async (modelo) => {
      const texto = TEXTOS.modelos.find((t) => t.modelo === modelo)!
      expect(modeloPronto(modelo)).toBe(true)
      const email = await montarEmail(modelo, DADOS[modelo], CONTEXTO)
      conferirBasico(email)
      // O começo fixo do assunto (antes da 1ª variável) é o da G.
      expect(email.assunto.startsWith(texto.assunto.split('{{')[0]!)).toBe(true)
      for (const paragrafo of texto.paragrafos) {
        const fixo = paragrafo.split('{{')[0]!.trim()
        if (fixo) expect(email.texto).toContain(fixo)
      }
      if (texto.botao) expect(email.html).toContain(texto.botao.rotulo)
      if (texto.rodape === 'alerta') {
        expect(email.html).toContain(`href="${DESCADASTRO}"`)
        expect(email.html).toContain('href="http://localhost:3000/conta"')
        expect(email.cabecalhos).toEqual(cabecalhosDeDescadastro(DESCADASTRO))
      } else {
        expect(email.html).toContain('href="http://localhost:3000/privacidade"')
        expect(email.html).not.toContain('descadastro')
        expect(email.cabecalhos).toBeUndefined()
      }
    },
  )

  it('variável sem valor lança (não sai e-mail com {{x}})', async () => {
    await expect(montarEmail('conta_apagada', {}, { urlBase: 'http://x' })).rejects.toThrow(
      /emailContato/,
    )
  })
})

describe('modelos de alerta e resumo', () => {
  it('alerta imediato: listas, motivos com valores, selo, custo, lance, data e links', async () => {
    const email = await montarEmail('alerta_imediato', alerta(), CONTEXTO)
    expect(email.assunto).toBe('Novidades no seu perfil: 2 imóveis')
    expect(email.texto).toContain(TEXTOS.modelos[3]!.listas!.novos)
    expect(email.texto).toContain('Mudou nos seus favoritos')
    expect(email.texto).toContain('Apartamento em Vila Mariana, São Paulo')
    expect(email.texto).toContain('Novo no seu perfil')
    expect(email.texto).toContain('Cabe no perfil Revenda em SP')
    expect(email.texto).toContain('Custo total estimado: R$ 355 mil · lance mínimo: R$ 312 mil')
    expect(email.texto).toContain(`Leilão: ${dataHoraEmSaoPaulo('2026-12-20T13:00:00.000Z')}`)
    // Favorito sem bairro, sem perfil e sem data: a cidade no lugar, "está nos seus favoritos",
    // e as linhas sem dado saem.
    expect(email.texto).toContain('Casa em Campinas, Campinas')
    expect(email.texto).toContain('O preço caiu de R$ 250 mil para R$ 200 mil')
    expect(email.texto).toContain('Está nos seus favoritos')
    expect(email.html).toContain('href="http://localhost:3000/imovel/imv_1"')
    expect(email.html).toContain('href="http://localhost:3000/imovel/imv_2"')
    expect(email.html).toContain('href="http://localhost:3000/inicio"')
  })

  it('resumo diário com a data da janela; excedentes viram "mais N no feed"', async () => {
    const diario = await montarEmail('resumo_diario', alerta({ excedentes: 3 }), CONTEXTO)
    expect(diario.assunto).toBe('Seu resumo de 12/12: 5 imóveis')
    expect(diario.texto).toContain(COMPLEMENTOS.excedentes(3))

    const semanal = await montarEmail(
      'resumo_semanal',
      alerta({ itens: [alerta().itens[0]!] }),
      CONTEXTO,
    )
    expect(semanal.assunto).toBe('Sua semana no leilão: 1 imóvel')
    expect(semanal.texto).not.toContain('ficaram de fora')
    expect(semanal.texto).not.toContain('Mudou nos seus favoritos')
  })

  it('texto do catálogo é escapado no HTML', async () => {
    const email = await montarEmail(
      'alerta_imediato',
      alerta({ itens: [{ ...alerta().itens[1]!, cidade: '<script>alert(1)</script> & Cia' }] }),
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
  it('login: o link, a validade e o rodapé com a base do próprio link', async () => {
    const link = 'http://localhost:3000/api/auth/magic-link/verify?token=abc&callbackURL=%2Finicio'
    const pronto = await emailDeLogin('ana@exemplo.invalid', link)
    conferirBasico(pronto)
    expect(pronto).toMatchObject({ para: 'ana@exemplo.invalid', assunto: 'Seu link para entrar' })
    expect(pronto.texto).toContain('15 minutos')
    expect(pronto.html).toContain(link.replace(/&/g, '&amp;'))
    expect(pronto.html).toContain('href="http://localhost:3000/privacidade"')
  })

  it('análise pronta: data do envio, link da análise e retenção igual à do contrato', async () => {
    const email = await montarEmail('analise_pronta', DADOS.analise_pronta, CONTEXTO)
    expect(email.texto).toContain('enviou em 10/12/2026')
    expect(email.html).toContain('href="http://localhost:3000/analises/ana_1"')
    // O texto da G diz o prazo por extenso: tem de bater com o contrato.
    expect(email.texto).toContain(`${DIAS_DE_RETENCAO_DO_UPLOAD} dias`)
  })

  it('lista de espera e convite', async () => {
    const lista = await montarEmail('lista_espera', DADOS.lista_espera, CONTEXTO)
    expect(lista.texto).toContain('desde 12/12/2026')
    expect(lista.html).toContain('href="http://localhost:3000/glossario"')
    const convite = await montarEmail('convite', {}, CONTEXTO)
    expect(convite.html).toContain('href="http://localhost:3000/entrar"')
  })

  it('conta: exclusão pedida (data e hora em SP) e conta apagada, sem repetir o e-mail da pessoa', async () => {
    const pedida = await montarEmail('conta_exclusao_pedida', DADOS.conta_exclusao_pedida, CONTEXTO)
    expect(pedida.texto).toContain('Em 13/12/2026 às 14:30')
    expect(pedida.texto).toContain('leiloes@exemplo.invalid')
    const apagada = await montarEmail('conta_apagada', {}, CONTEXTO)
    expect(apagada.assunto).toBe('Sua conta foi apagada')
    expect(apagada.texto).toContain('leiloes@exemplo.invalid')
    await expect(montarEmail('conta_exclusao_pedida', {}, CONTEXTO)).rejects.toThrow()
  })

  it('iscas são do M1 e ainda lançam', async () => {
    expect(modeloPronto('isca_a')).toBe(false)
    await expect(montarEmail('isca_b', {}, CONTEXTO)).rejects.toThrow(/M1/)
  })
})

describe('textos e utilitários', () => {
  it('nenhum complemento provisório usa palavras proibidas', () => {
    const tudo = JSON.stringify(COMPLEMENTOS, (_chave, valor) =>
      typeof valor === 'function' ? String(valor(2)) : valor,
    )
    expect(tudo).not.toMatch(PROIBIDAS)
  })

  it('data em São Paulo, e-mail mascarado e endereço do remetente', () => {
    expect(dataEmSaoPaulo('2026-01-01T02:59:00.000Z')).toBe('31/12/2025')
    expect(dataHoraEmSaoPaulo('2026-12-13T17:30:00.000Z')).toBe('13/12/2026 às 14:30')
    expect(emailMascarado('maria@email.com')).toBe('m•••@email.com')
    expect(emailMascarado('semarroba')).toBe('•••')
    expect(enderecoDoRemetente('Leilões <leiloes@marct.co>')).toBe('leiloes@marct.co')
    expect(enderecoDoRemetente('leiloes@marct.co')).toBe('leiloes@marct.co')
  })
})

describe('página de descadastro', () => {
  const contexto = {
    urlBase: 'http://localhost:3000',
    acaoDoFormulario: '/api/descadastro?token=x',
  }
  const G = TEXTOS.paginaDeDescadastro

  it('confirmar tem os dois botões em POST, sem script', async () => {
    const html = await paginaDeDescadastro({ tipo: 'confirmar' }, contexto)
    expect(html).toContain(G.confirmar.titulo)
    expect(html).toContain(G.confirmar.botao!)
    expect(
      html.match(/<form[^>]*action="\/api\/descadastro\?token=x" method="post">/g),
    ).toHaveLength(2)
    expect(html).toContain('value="parar"')
    expect(html).toContain('value="semanal"')
    expect(html).not.toMatch(/<script|<img/i)
    expect(html).toContain('noindex')
  })

  it('feito, inválido e erro com os textos da G; feito não mostra o e-mail', async () => {
    const feito = await paginaDeDescadastro({ tipo: 'feito' }, contexto)
    expect(feito).toContain(G.feito.titulo)
    expect(feito).toContain('value="desfazer"')
    expect(feito).toContain('href="http://localhost:3000/conta"')
    expect(feito).not.toContain('@')

    const invalido = await paginaDeDescadastro({ tipo: 'invalido' }, contexto)
    expect(invalido).toContain(G.invalido.titulo)
    expect(invalido).toContain('href="http://localhost:3000/entrar"')
    expect(invalido).not.toContain('<form')

    const erro = await paginaDeDescadastro({ tipo: 'erro' }, contexto)
    expect(erro).toContain(G.erro.titulo)
    expect(erro).toContain('value="parar"')
  })

  it('nenhum estado deixa variável sobrando', async () => {
    const estados: EstadoDaPaginaDeDescadastro[] = [
      { tipo: 'confirmar' },
      { tipo: 'feito' },
      { tipo: 'religado' },
      { tipo: 'semanal' },
      { tipo: 'invalido' },
      { tipo: 'erro' },
    ]
    for (const estado of estados) {
      expect(await paginaDeDescadastro(estado, contexto)).not.toMatch(SOBROU_VARIAVEL)
    }
  })
})
