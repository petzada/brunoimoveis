// Textos legais (G3, fatia 5; D12; operacao.md §4): `docs/legal/documentos.json` no formato do contrato
// e coerente com o que o produto faz de fato (prazos, fornecedores, linguagem).
import { describe, expect, it } from 'vitest'
import {
  DIAS_DE_RETENCAO_DO_UPLOAD,
  DOCUMENTOS_LEGAIS,
  PRAZO_MAXIMO_DA_EXCLUSAO_MS,
  VERSAO_ACEITE_LISTA,
  documentosLegaisSchema,
  type ChaveDocumentoLegal,
  type DocumentoLegal,
} from '@shared/contratos'
import { DIAS_DE_RETENCAO_DA_FOTO } from '@shared/contratos/retencao'
import documentos from '../../docs/legal/documentos.json'
import { DADO_PESSOAL, LINGUAGEM_PROIBIDA, NOMES_DE_LEILOEIROS, achados } from './conteudo-teste'

const validos: DocumentoLegal[] = documentosLegaisSchema.parse(documentos)
const doc = (chave: ChaveDocumentoLegal) => validos.find((d) => d.chave === chave) as DocumentoLegal

/** Aviso fixo da ficha e dos e-mails (PRD 4.5). */
const AVISO_FIXO =
  'Análise automática; não substitui advogado. Confira o edital oficial antes de dar lance.'

/** Marcador de dado que falta: sempre `[PREENCHER: o que falta]`. */
const MARCADOR = /\[PREENCHER: [^\]]+\]/g

describe('documentos legais (G3)', () => {
  it('valida contra o schema do contrato: os quatro documentos, cada um uma vez', () => {
    const resultado = documentosLegaisSchema.safeParse(documentos)
    expect(resultado.success, JSON.stringify(resultado.error?.issues)).toBe(true)
    expect(validos.map((d) => d.chave).sort()).toEqual([...DOCUMENTOS_LEGAIS].sort())
  })

  it('a versão da política de privacidade é a versão do aceite da lista de espera', () => {
    expect(doc('privacidade').versao).toBe(VERSAO_ACEITE_LISTA)
  })

  it('não usa linguagem de indicação de compra, nome de leiloeiro nem dado pessoal', () => {
    for (const { chave, textoMd } of validos) {
      expect(achados(textoMd, LINGUAGEM_PROIBIDA), chave).toEqual([])
      expect(achados(textoMd, NOMES_DE_LEILOEIROS), chave).toEqual([])
      expect(achados(textoMd, DADO_PESSOAL), chave).toEqual([])
    }
  })

  it('é rascunho enquanto tiver marcador, e todo marcador diz o que falta', () => {
    for (const { chave, textoMd } of validos) {
      if (textoMd.includes('[PREENCHER')) {
        expect(textoMd.startsWith('> **Rascunho'), chave).toBe(true)
      }
      const soltos = (textoMd.match(/\[PREENCHER/g) ?? []).length
      expect((textoMd.match(MARCADOR) ?? []).length, chave).toBe(soltos)
    }
  })

  it('o aviso traz a frase fixa da ficha e diz que a IA pode errar', () => {
    const aviso = doc('aviso').textoMd
    expect(aviso).toContain(AVISO_FIXO)
    expect(aviso).toMatch(/inteligência artificial pode errar/i)
    expect(aviso).toMatch(/não é indicação de compra/i)
    expect(doc('termos').textoMd).toMatch(/não indica qual imóvel comprar/i)
  })

  it('a privacidade cita os prazos do contrato (upload, fotos e exclusão da conta)', () => {
    const texto = doc('privacidade').textoMd
    expect(texto).toContain(`${DIAS_DE_RETENCAO_DO_UPLOAD} dias depois do envio`)
    expect(texto).toContain(`${DIAS_DE_RETENCAO_DA_FOTO} dias depois do último leilão`)
    expect(texto).toContain(`até ${PRAZO_MAXIMO_DA_EXCLUSAO_MS / 3_600_000} horas`)
    expect(doc('termos').textoMd).toContain(
      `em até ${PRAZO_MAXIMO_DA_EXCLUSAO_MS / 3_600_000} horas`,
    )
  })

  it('a privacidade lista todos os fornecedores que recebem dados', () => {
    const texto = doc('privacidade').textoMd
    for (const fornecedor of [
      'Cloudflare',
      'Anthropic',
      'OpenRouter',
      'Google',
      'MillionSend',
      'Sentry',
      'OpenFreeMap',
      'WhatsMiau',
      'Woovi',
      'AbacatePay',
    ]) {
      expect(texto, fornecedor).toContain(fornecedor)
    }
  })

  it('a privacidade traz bases legais, direitos do titular, cookies e encarregado', () => {
    const texto = doc('privacidade').textoMd
    expect(texto).toMatch(/art\. 7º, V\b/)
    expect(texto).toMatch(/art\. 7º, IX/)
    expect(texto).toMatch(/art\. 18/)
    expect(texto).toMatch(/## \d+\. Cookies/)
    expect(texto).toMatch(/Encarregado/)
    expect(texto).toMatch(/ANPD/)
  })

  it('a LIA cobre finalidade, necessidade, balanceamento e salvaguardas', () => {
    const lia = doc('lia').textoMd
    for (const etapa of ['Finalidade', 'Necessidade', 'Balanceamento', 'Salvaguardas']) {
      expect(lia, etapa).toContain(etapa)
    }
  })

  it('links internos só para páginas e âncoras que existem', () => {
    const permitidos = new Set(['/termos', '/privacidade', '/termos#aviso', '#lia'])
    for (const { chave, textoMd } of validos) {
      for (const [, destino] of textoMd.matchAll(/\]\(([^)]+)\)/g)) {
        expect(permitidos.has(destino as string), `${chave}: ${destino}`).toBe(true)
      }
    }
  })
})
