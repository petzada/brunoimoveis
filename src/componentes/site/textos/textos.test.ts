// Camada de dados das páginas de texto (fatia 5, I1). Documentos e termos sintéticos.
import { describe, expect, it } from 'vitest'
import { VERSAO_ACEITE_LISTA } from '@shared/contratos/aceite'
import type { TermoGlossario } from '@shared/contratos/conteudo'
import type { DocumentoLegal } from '@shared/contratos/legal'
import {
  ancoraDoTitulo,
  conteudoDaPaginaLegal,
  documentosDaPagina,
  lerDocumentosLegais,
  sumarioDoMarkdown,
} from './documentos-legais'
import {
  buscarNoGlossario,
  indiceAlfabetico,
  letraDoTermo,
  termosParecidos,
  termosRelacionados,
} from './glossario'

function documentos(): DocumentoLegal[] {
  return [
    {
      chave: 'termos',
      titulo: 'Termos de uso',
      versao: '2026-12-10',
      textoMd: '## O que o serviço faz\nTexto.\n\n## Seus deveres\nTexto.',
    },
    {
      chave: 'privacidade',
      titulo: 'Privacidade',
      versao: VERSAO_ACEITE_LISTA,
      textoMd: '## Que dados guardamos\nTexto.\n\n## Seus direitos\nTexto.',
    },
    {
      chave: 'aviso',
      titulo: 'Aviso',
      versao: '2026-12-10',
      textoMd: 'A análise é automática e não substitui advogado.',
    },
    {
      chave: 'lia',
      titulo: 'Avaliação de legítimo interesse',
      versao: VERSAO_ACEITE_LISTA,
      textoMd: '## Seus direitos\nNa LIA também.',
    },
  ]
}

describe('documentos legais', () => {
  it('lê o JSON da frente G e separa por página na ordem do contrato', () => {
    const docs = lerDocumentosLegais(documentos())
    expect(documentosDaPagina(docs, '/termos').map((d) => d.chave)).toEqual(['termos', 'aviso'])
    expect(documentosDaPagina(docs, '/privacidade').map((d) => d.chave)).toEqual([
      'privacidade',
      'lia',
    ])
  })

  it('recusa documento faltando, repetido ou com campo inválido', () => {
    expect(() => lerDocumentosLegais(documentos().slice(0, 3))).toThrow(/documentos\.json inválido/)
    const repetido = documentos()
    repetido[3] = { ...repetido[0] }
    expect(() => lerDocumentosLegais(repetido)).toThrow(/sem repetir/)
    const semTexto = documentos()
    semTexto[0] = { ...semTexto[0], textoMd: '  ' }
    expect(() => lerDocumentosLegais(semTexto)).toThrow(/0\.textoMd/)
    expect(() => lerDocumentosLegais({ termos: 'x' })).toThrow(/inválido/)
  })

  it('a versão da privacidade tem de ser a do aceite da lista de espera', () => {
    const outra = documentos()
    outra[1] = { ...outra[1], versao: '2027-01-01' }
    expect(() => lerDocumentosLegais(outra)).toThrow(/as duas mudam juntas/)
  })

  it('âncora sem acento e sem símbolos', () => {
    expect(ancoraDoTitulo('Seus direitos (LGPD)')).toBe('seus-direitos-lgpd')
    expect(ancoraDoTitulo('Avaliação de **legítimo** interesse')).toBe(
      'avaliacao-de-legitimo-interesse',
    )
    expect(ancoraDoTitulo('???')).toBe('secao')
  })

  it('sumário pega ## e ###, ignora # e blocos de código, e não repete âncora', () => {
    const md = [
      '# Título do documento',
      '## Que dados *guardamos*',
      'texto',
      '```',
      '## não é título',
      '```',
      '### Por quanto tempo ##',
      '## Que dados guardamos',
      '#### fundo demais',
    ].join('\n')
    expect(sumarioDoMarkdown(md)).toEqual([
      { nivel: 2, titulo: 'Que dados guardamos', ancora: 'que-dados-guardamos' },
      { nivel: 3, titulo: 'Por quanto tempo', ancora: 'por-quanto-tempo' },
      { nivel: 2, titulo: 'Que dados guardamos', ancora: 'que-dados-guardamos-2' },
    ])
  })

  it('conteúdo da página: versão do documento principal e âncoras únicas na página toda', () => {
    const docs = lerDocumentosLegais(documentos())
    const privacidade = conteudoDaPaginaLegal(docs, '/privacidade')
    expect(privacidade.versao).toBe(VERSAO_ACEITE_LISTA)
    expect(privacidade.secoes.map((s) => s.ancora)).toEqual(['privacidade', 'lia'])
    // "Seus direitos" aparece na política e na LIA: a segunda ganha sufixo.
    expect(privacidade.secoes.flatMap((s) => s.sumario.map((i) => i.ancora))).toEqual([
      'que-dados-guardamos',
      'seus-direitos',
      'seus-direitos-2',
    ])
    const termos = conteudoDaPaginaLegal(docs, '/termos')
    expect(termos.versao).toBe('2026-12-10')
    expect(termos.secoes[1].sumario).toEqual([])
    expect(termos.secoes[1].ancora).toBe('aviso')
  })
})

function termo(chave: string, nome: string, curto = 'Explicação curta.'): TermoGlossario {
  return { chave, termo: nome, curto, longoMd: 'Explicação longa.', publicado: true }
}

describe('glossário público', () => {
  const termos = [
    termo('arrematacao', 'Arrematação', 'Compra do imóvel no leilão.'),
    termo('itbi', 'ITBI', 'Imposto pago à prefeitura na transferência.'),
    termo('imissao_na_posse', 'Imissão na posse', 'Quando o comprador recebe o imóvel.'),
    termo('art_27', '27, artigo', 'Regra da lei 9.514.'),
  ]

  it('letra sem acento; número vai para #', () => {
    expect(letraDoTermo('Ágio')).toBe('A')
    expect(letraDoTermo(' ônus')).toBe('O')
    expect(letraDoTermo('27, artigo')).toBe('#')
  })

  it('índice com as 26 letras, vazias incluídas, e # só quando precisa', () => {
    const indice = indiceAlfabetico(termos)
    expect(indice).toHaveLength(27)
    expect(indice[0]).toEqual({ letra: 'A', termos: [termos[0]] })
    expect(indice.find((l) => l.letra === 'I')?.termos.map((t) => t.chave)).toEqual([
      'itbi',
      'imissao_na_posse',
    ])
    expect(indice.find((l) => l.letra === 'B')?.termos).toEqual([])
    expect(indice.at(-1)?.letra).toBe('#')
    expect(indiceAlfabetico(termos.slice(0, 3))).toHaveLength(26)
  })

  it('busca sem acento, nome antes da explicação', () => {
    expect(buscarNoGlossario(termos, 'IMISSAO').map((t) => t.chave)).toEqual(['imissao_na_posse'])
    expect(buscarNoGlossario(termos, 'imóvel').map((t) => t.chave)).toEqual([
      'arrematacao',
      'imissao_na_posse',
    ])
    expect(buscarNoGlossario(termos, 'leilao').map((t) => t.chave)).toEqual(['arrematacao'])
    expect(buscarNoGlossario(termos, 'condomínio')).toEqual([])
    expect(buscarNoGlossario(termos, '   ')).toHaveLength(4)
  })
})

describe('glossário: relacionados e parecidos', () => {
  const t = (chave: string, nome: string, longoMd = 'Texto.'): TermoGlossario => ({
    chave,
    termo: nome,
    curto: 'Curto.',
    longoMd,
    publicado: true,
  })
  const todos = [
    t(
      'imissao_na_posse',
      'Imissão na posse',
      'Depois da **consolidação**, a **Desocupação** e a **consolidação** de novo; **lance** não existe.',
    ),
    t('consolidacao', 'Consolidação'),
    t('desocupacao', 'Desocupação'),
    t('usucapiao', 'Usucapião'),
    t('posse', 'Posse'),
  ]

  it('relacionados: termos em negrito que existem, na ordem do texto, sem repetir nem o próprio', () => {
    expect(termosRelacionados(todos[0]!, todos).map((x) => x.chave)).toEqual([
      'consolidacao',
      'desocupacao',
    ])
  })

  it('parecidos: alguma palavra da busca com 4 letras ou mais', () => {
    expect(termosParecidos(todos, 'usucapião extraordinária').map((x) => x.chave)).toEqual([
      'usucapiao',
    ])
    expect(termosParecidos(todos, 'de a')).toEqual([])
  })
})
