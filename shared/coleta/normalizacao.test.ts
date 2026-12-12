import { describe, expect, it } from 'vitest'
import type { ImovelBruto } from '../contratos/dominio'
import {
  dadosDaDescricao,
  hashConteudo,
  normalizarEndereco,
  normalizarImovel,
  tipoDaDescricao,
} from './normalizacao'

describe('descrição', () => {
  it('extrai tipo, áreas, quartos e vagas', () => {
    expect(
      dadosDaDescricao(
        'Apartamento, 55.18 de área total, 48.79 de área privativa, 0.00 de área do terreno,  2 qto(s), a.serv, WC, 1 sala(s), cozinha, 1 vaga(s) de garagem.',
      ),
    ).toEqual({
      tipo: 'apartamento',
      areaTotalM2: 55.18,
      areaPrivativaM2: 48.79,
      quartos: 2,
      vagas: 1,
    })
  })

  it('área zero vira nula; terreno usa a área do terreno como total', () => {
    expect(
      dadosDaDescricao(
        'Terreno, 0.00 de área total, 0.00 de área privativa, 126.00 de área do terreno.',
      ),
    ).toEqual({
      tipo: 'terreno',
      areaTotalM2: 126,
      areaPrivativaM2: null,
      quartos: null,
      vagas: null,
    })
    expect(
      dadosDaDescricao(
        'Casa, 0.00 de área total, 171.43 de área privativa, 384.00 de área do terreno.',
      ),
    ).toMatchObject({ tipo: 'casa', areaTotalM2: null, areaPrivativaM2: 171.43 })
  })

  it('sem padrão conhecido, tudo nulo e tipo outro', () => {
    expect(dadosDaDescricao(undefined)).toEqual({
      tipo: 'outro',
      areaTotalM2: null,
      areaPrivativaM2: null,
      quartos: null,
      vagas: null,
    })
  })

  it.each([
    ['Apartamento, …', 'apartamento'],
    ['Casa, …', 'casa'],
    ['Sobrado, …', 'casa'],
    ['Terreno, …', 'terreno'],
    ['Gleba Urbana, …', 'terreno'],
    ['Gleba, …', 'rural'],
    ['Imóvel rural, …', 'rural'],
    ['Prédio, …', 'comercial'],
    ['Galpão, …', 'comercial'],
    ['Sala, …', 'comercial'],
    ['Loja, …', 'comercial'],
    ['Comercial, …', 'comercial'],
    ['Outros, …', 'outro'],
  ] as const)('%s → %s', (descricao, tipo) => {
    expect(tipoDaDescricao(descricao)).toBe(tipo)
  })
})

describe('endereço normalizado', () => {
  it('caixa alta, sem acento, abreviações e número separado', () => {
    expect(normalizarEndereco('Rua Geraldo P. de Brito, N. 454, Apto 03, BL 4')).toBe(
      'R. GERALDO P. DE BRITO 454 AP. 3 BL. 4',
    )
    expect(normalizarEndereco('AVENIDA SÃO JOÃO, Nº 1.000')).toBe('AV. SAO JOAO 1000')
    expect(normalizarEndereco('ALAMEDA PADRE ANCHIETA, N. 1159, LT 05 QD 16')).toBe(
      'AL. PADRE ANCHIETA 1159 LT 5 QD 16',
    )
  })

  it('a mesma casa escrita de jeitos diferentes dá o mesmo texto', () => {
    expect(normalizarEndereco('R. das Flores, 10, apartamento 3, bloco B')).toBe(
      normalizarEndereco('RUA DAS FLORES, N. 10, APTO 03, BL B'),
    )
  })
})

const bruto: ImovelBruto = {
  fonte: 'caixa',
  chaveFonte: '0000099900013',
  uf: 'SP',
  cidade: 'CAMPINAS',
  bairro: 'CAMBUI',
  endereco: 'RUA SINTÉTICA, N. 853, CS 28',
  descricao:
    'Casa, 129.50 de área total, 116.55 de área privativa,  4 qto(s), 1 vaga(s) de garagem.',
  modalidade: 'venda_online',
  precoCentavos: 41370554,
  avaliacaoCentavos: 54164119,
  descontoFracao: 0.2362,
  aceitaFinanciamento: false,
  comitente: 'Caixa Econômica Federal',
  linkOficial: 'https://venda-imoveis.caixa.gov.br/sistema/detalhe-imovel.asp?hdnimovel=99900013',
  documentos: [],
  fotos: [],
  natureza: 'extrajudicial',
}

describe('normalizarImovel', () => {
  it('monta as colunas de imovel', () => {
    expect(normalizarImovel(bruto)).toEqual({
      fonteId: 'caixa',
      chaveFonte: '0000099900013',
      natureza: 'extrajudicial',
      modalidade: 'venda_online',
      uf: 'SP',
      cidade: 'CAMPINAS',
      bairro: 'CAMBUI',
      endereco: 'RUA SINTÉTICA, N. 853, CS 28',
      enderecoNormalizado: 'R. SINTETICA 853 CS 28',
      cep: null,
      tipo: 'casa',
      areaPrivativaM2: 116.55,
      areaTotalM2: 129.5,
      quartos: 4,
      vagas: 1,
      precoCentavos: 41370554,
      avaliacaoCentavos: 54164119,
      desconto: 0.2362,
      aceitaFinanciamento: false,
      comitente: 'Caixa Econômica Federal',
      leiloeiro: null,
      linkOficial: bruto.linkOficial,
      descricao: bruto.descricao,
    })
  })

  it('o hash muda quando um campo relevante muda e não depende da ordem das chaves', async () => {
    const dados = normalizarImovel(bruto)
    const igual = await hashConteudo({ ...dados })
    expect(await hashConteudo(dados)).toBe(igual)
    expect(await hashConteudo({ ...dados, precoCentavos: 1 })).not.toBe(igual)
    const invertido = Object.fromEntries(Object.entries(dados).reverse()) as typeof dados
    expect(await hashConteudo(invertido)).toBe(igual)
  })
})
