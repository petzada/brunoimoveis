// C6 — Tabela de casos (regras.md §10). ⚠️ PROVISÓRIO: aguarda a revisão do Bruno (D27).
//
// Entradas: linhas reais do CSV da Caixa de SP (gerado em 11/12/2026), só com bairro, tipo, área
// privativa, preço, avaliação, modalidade e financiamento — sem endereço nem número do imóvel. O
// perfil e os ajustes de cada caso são exemplos montados para cobrir as regras (objetivos,
// financiamento, ajustes, exclusões). Sem análise de edital (fatia 1): o valor de mercado é a
// avaliação, salvo ajuste do usuário.
//
// Esperados: calculados à parte, por uma implementação de referência escrita direto das fórmulas de
// regras.md com as premissas propostas em docs/premissas.md (não pelo código desta pasta). Quando o
// Bruno validar ou mudar uma premissa ou um caso, os números daqui mudam junto.
import { describe, expect, it } from 'vitest'
import type { AjustesUsuario, Imovel, PerfilFinanceiro } from '../contratos/regras'
import { avaliarCompatibilidade } from './index'
import { fazerEntrada } from './testes/fabricas'

interface Caso {
  nome: string
  imovel: Partial<Imovel>
  perfil: Partial<PerfilFinanceiro>
  ajustes?: AjustesUsuario
  esperado: {
    custoAquisicao: number
    custoTotal: number
    dinheiroNecessario: number
    resultado: 'cabe' | 'apertado' | 'nao_cabe'
    lanceMaximo: number | null
    lucroLiquido?: number // revender
    aluguel?: number // alugar
    yield?: number // alugar (6 casas)
    economia?: number // morar
  }
}

const CASOS: Caso[] = [
  {
    nome: '01 Guaianazes, apto 1q, licitação aberta, revender',
    imovel: {
      bairro: 'GUAIANAZES',
      tipo: 'apartamento',
      modalidade: 'licitacao_aberta',
      precoCentavos: 10_607_443,
      avaliacaoCentavos: 17_900_000,
      areaPrivativaM2: 27.16,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 6_000_000 },
    esperado: {
      custoAquisicao: 15_581_150,
      custoTotal: 16_732_083,
      dinheiroNecessario: 16_732_083,
      lucroLiquido: -92_811,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '02 C. A. Estevão de Carvalho, apto, venda direta, revender',
    imovel: {
      bairro: 'CIDADE ANTONIO ESTEVAO DE CARVALHO',
      tipo: 'apartamento',
      modalidade: 'venda_direta_online',
      precoCentavos: 11_181_650,
      avaliacaoCentavos: 18_500_000,
      areaPrivativaM2: 25.82,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 20_000_000 },
    esperado: {
      custoAquisicao: 15_548_425,
      custoTotal: 16_705_758,
      dinheiroNecessario: 16_705_758,
      lucroLiquido: 408_006,
      resultado: 'cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '03 Jardim Gilda Maria, apto, licitação aberta, morar',
    imovel: {
      bairro: 'JARDIM GILDA MARIA',
      tipo: 'apartamento',
      modalidade: 'licitacao_aberta',
      precoCentavos: 11_786_063,
      avaliacaoCentavos: 19_500_000,
      areaPrivativaM2: 31.66,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'morar', dinheiroDisponivelCentavos: 15_000_000 },
    esperado: {
      custoAquisicao: 17_244_539,
      custoTotal: 17_974_539,
      dinheiroNecessario: 17_974_539,
      economia: 1_525_461,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '04 Butantã (subdistrito), apto 2q, licitação aberta, revender',
    imovel: {
      bairro: '13 SUBDISTRITO BUTAN',
      tipo: 'apartamento',
      modalidade: 'licitacao_aberta',
      precoCentavos: 15_613_765,
      avaliacaoCentavos: 25_500_000,
      areaPrivativaM2: 37.67,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 30_000_000 },
    esperado: {
      custoAquisicao: 21_964_672,
      custoTotal: 23_196_672,
      dinheiroNecessario: 23_196_672,
      lucroLiquido: 472_529,
      resultado: 'cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '05 Jardim São Luís, apto 2q, alugar com aluguel informado',
    imovel: {
      bairro: 'JARDIM SAO LUIS',
      tipo: 'apartamento',
      modalidade: 'licitacao_aberta',
      precoCentavos: 16_532_222,
      avaliacaoCentavos: 27_000_000,
      areaPrivativaM2: 37.36,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'alugar', dinheiroDisponivelCentavos: 25_000_000, yieldAlvo: 0.05 },
    ajustes: { aluguelMensalCentavos: 160_000 },
    esperado: {
      custoAquisicao: 22_957_583,
      custoTotal: 23_737_583,
      dinheiroNecessario: 23_737_583,
      aluguel: 160_000,
      resultado: 'apertado',
      lanceMaximo: 18_740_000,
      yield: 0.055102,
    },
  },
  {
    nome: '06 Lapa de Baixo, apto, reforma leve informada, revender',
    imovel: {
      bairro: 'LAPA DE BAIXO',
      tipo: 'apartamento',
      modalidade: 'licitacao_aberta',
      precoCentavos: 20_521_520,
      avaliacaoCentavos: 32_200_000,
      areaPrivativaM2: 36.6,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 25_000_000, margemAlvo: 0.1 },
    ajustes: { nivelReforma: 'leve' },
    esperado: {
      custoAquisicao: 25_476_665,
      custoTotal: 26_780_132,
      dinheiroNecessario: 26_780_132,
      lucroLiquido: 2_769_168,
      resultado: 'apertado',
      lanceMaximo: 20_600_000,
    },
  },
  {
    nome: '07 Fazenda da Juta, apto, leilão SFI, revender',
    imovel: {
      bairro: 'FAZENDA DA JUTA',
      tipo: 'apartamento',
      modalidade: 'leilao_sfi',
      precoCentavos: 15_344_553,
      avaliacaoCentavos: 18_960_000,
      areaPrivativaM2: 35.03,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 20_000_000 },
    esperado: {
      custoAquisicao: 21_406_366,
      custoTotal: 22_568_606,
      dinheiroNecessario: 22_568_606,
      lucroLiquido: -4_746_206,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '08 Santo Amaro (subdistrito), SFI pelo valor de avaliação, revender',
    imovel: {
      bairro: '29 SUBDIST STO AMARO',
      tipo: 'apartamento',
      modalidade: 'leilao_sfi',
      precoCentavos: 24_950_000,
      avaliacaoCentavos: 24_950_000,
      areaPrivativaM2: 35.06,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 40_000_000 },
    esperado: {
      custoAquisicao: 31_974_650,
      custoTotal: 33_200_783,
      dinheiroNecessario: 33_200_783,
      lucroLiquido: -9_747_783,
      resultado: 'cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '09 Jardim Fonte do Morumbi, apto 2q, SFI, morar',
    imovel: {
      bairro: 'JARDIM FONTE DO MORUMBI',
      tipo: 'apartamento',
      modalidade: 'leilao_sfi',
      precoCentavos: 70_600_000,
      avaliacaoCentavos: 70_600_000,
      areaPrivativaM2: 70.5,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'morar', dinheiroDisponivelCentavos: 90_000_000 },
    esperado: {
      custoAquisicao: 85_161_800,
      custoTotal: 86_232_467,
      dinheiroNecessario: 86_232_467,
      economia: -15_632_467,
      resultado: 'apertado',
      lanceMaximo: null,
    },
  },
  {
    nome: '10 Mooca, SFI, valor de mercado informado pelo usuário, revender',
    imovel: {
      bairro: 'MOOCA',
      tipo: 'apartamento',
      modalidade: 'leilao_sfi',
      precoCentavos: 29_000_000,
      avaliacaoCentavos: 29_000_000,
      areaPrivativaM2: 35.06,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 40_000_000 },
    ajustes: { valorMercadoCentavos: 42_000_000 },
    esperado: {
      custoAquisicao: 36_441_800,
      custoTotal: 37_711_133,
      dinheiroNecessario: 37_711_133,
      lucroLiquido: 1_313_137,
      resultado: 'apertado',
      lanceMaximo: null,
    },
  },
  {
    nome: '11 Socorro, SFI, alugar com aluguel informado',
    imovel: {
      bairro: 'SOCORRO',
      tipo: 'apartamento',
      modalidade: 'leilao_sfi',
      precoCentavos: 27_950_000,
      avaliacaoCentavos: 27_950_000,
      areaPrivativaM2: 32.46,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'alugar', dinheiroDisponivelCentavos: 40_000_000 },
    ajustes: { aluguelMensalCentavos: 200_000 },
    esperado: {
      custoAquisicao: 35_075_650,
      custoTotal: 35_861_983,
      dinheiroNecessario: 35_861_983,
      aluguel: 200_000,
      resultado: 'cabe',
      lanceMaximo: null,
      yield: 0.047304,
    },
  },
  {
    nome: '12 Brás, SFI acima da avaliação, revender',
    imovel: {
      bairro: 'BRAS',
      tipo: 'apartamento',
      modalidade: 'leilao_sfi',
      precoCentavos: 25_979_058,
      avaliacaoCentavos: 25_500_000,
      areaPrivativaM2: 32.4,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 35_000_000 },
    esperado: {
      custoAquisicao: 32_893_069,
      custoTotal: 34_125_069,
      dinheiroNecessario: 34_125_069,
      lucroLiquido: -10_155_069,
      resultado: 'apertado',
      lanceMaximo: null,
    },
  },
  {
    nome: '13 Santa Etelvina, SFI, dinheiro curto, revender',
    imovel: {
      bairro: 'SANTA ETELVINA',
      tipo: 'apartamento',
      modalidade: 'leilao_sfi',
      precoCentavos: 14_861_758,
      avaliacaoCentavos: 12_500_000,
      areaPrivativaM2: 42.51,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 10_000_000 },
    esperado: {
      custoAquisicao: 21_424_425,
      custoTotal: 22_517_758,
      dinheiroNecessario: 22_517_758,
      lucroLiquido: -10_767_758,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '14 Vila Carmosina, casa, venda direta, revender',
    imovel: {
      bairro: 'VILA CARMOSINA',
      tipo: 'casa',
      modalidade: 'venda_direta_online',
      precoCentavos: 11_993_069,
      avaliacaoCentavos: 28_700_000,
      areaPrivativaM2: 64.2,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 20_000_000 },
    esperado: {
      custoAquisicao: 19_548_357,
      custoTotal: 19_854_490,
      dinheiroNecessario: 19_854_490,
      lucroLiquido: 6_009_064,
      resultado: 'apertado',
      lanceMaximo: 13_850_000,
    },
  },
  {
    nome: '15 Jardim Tango, casa, venda online, revender',
    imovel: {
      bairro: 'JARDIM TANGO',
      tipo: 'casa',
      modalidade: 'venda_online',
      precoCentavos: 37_537_750,
      avaliacaoCentavos: 69_300_000,
      areaPrivativaM2: 90.0,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 50_000_000 },
    esperado: {
      custoAquisicao: 48_631_349,
      custoTotal: 49_370_549,
      dinheiroNecessario: 49_370_549,
      lucroLiquido: 13_294_853,
      resultado: 'apertado',
      lanceMaximo: 40_650_000,
    },
  },
  {
    nome: '16 Consolação, apto grande, reforma pesada informada, revender',
    imovel: {
      bairro: 'CONSOLACAO',
      tipo: 'apartamento',
      modalidade: 'venda_online',
      precoCentavos: 75_732_500,
      avaliacaoCentavos: 127_210_036,
      areaPrivativaM2: 170.64,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 100_000_000 },
    ajustes: { nivelReforma: 'pesada' },
    esperado: {
      custoAquisicao: 107_404_143,
      custoTotal: 109_721_050,
      dinheiroNecessario: 109_721_050,
      lucroLiquido: 8_030_390,
      resultado: 'apertado',
      lanceMaximo: null,
    },
  },
  {
    nome: '17 Cidade Vargas, casa grande, venda direta, morar',
    imovel: {
      bairro: 'CIDADE VARGAS',
      tipo: 'casa',
      modalidade: 'venda_direta_online',
      precoCentavos: 127_271_666,
      avaliacaoCentavos: 199_700_000,
      areaPrivativaM2: 246.0,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'morar', dinheiroDisponivelCentavos: 150_000_000 },
    esperado: {
      custoAquisicao: 155_926_491,
      custoTotal: 157_257_824,
      dinheiroNecessario: 157_257_824,
      economia: 42_442_176,
      resultado: 'apertado',
      lanceMaximo: null,
    },
  },
  {
    nome: '18 Jardim das Acácias, apto, financiado, revender',
    imovel: {
      bairro: 'JARDIM DAS ACACIAS',
      tipo: 'apartamento',
      modalidade: 'licitacao_aberta',
      precoCentavos: 30_144_966,
      avaliacaoCentavos: 47_300_000,
      areaPrivativaM2: 21.77,
      aceitaFinanciamento: true,
    },
    perfil: {
      objetivo: 'revender',
      dinheiroDisponivelCentavos: 15_000_000,
      usaFinanciamento: true,
      rendaMensalCentavos: 1_500_000,
    },
    esperado: {
      custoAquisicao: 36_778_737,
      custoTotal: 42_615_283,
      dinheiroNecessario: 18_499_311,
      lucroLiquido: 694_228,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '19 Jardim Leonidas Moreira, casa, financiada, morar',
    imovel: {
      bairro: 'JARDIM LEONIDAS MOREIRA',
      tipo: 'casa',
      modalidade: 'venda_direta_online',
      precoCentavos: 35_290_849,
      avaliacaoCentavos: 55_374_325,
      areaPrivativaM2: 120.0,
      aceitaFinanciamento: true,
    },
    perfil: {
      objetivo: 'morar',
      dinheiroDisponivelCentavos: 15_000_000,
      usaFinanciamento: true,
      rendaMensalCentavos: 1_200_000,
    },
    esperado: {
      custoAquisicao: 48_571_932,
      custoTotal: 52_158_430,
      dinheiroNecessario: 23_925_751,
      economia: 3_215_895,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '20 Pirituba, apto, financiado, alugar',
    imovel: {
      bairro: 'PIRITUBA',
      tipo: 'apartamento',
      modalidade: 'venda_direta_online',
      precoCentavos: 23_963_018,
      avaliacaoCentavos: 37_600_000,
      areaPrivativaM2: 59.68,
      aceitaFinanciamento: true,
    },
    perfil: {
      objetivo: 'alugar',
      dinheiroDisponivelCentavos: 12_000_000,
      usaFinanciamento: true,
      rendaMensalCentavos: 1_000_000,
    },
    ajustes: { aluguelMensalCentavos: 220_000 },
    esperado: {
      custoAquisicao: 31_766_554,
      custoTotal: 34_801_841,
      dinheiroNecessario: 15_631_427,
      aluguel: 220_000,
      resultado: 'nao_cabe',
      lanceMaximo: null,
      yield: -0.012904,
    },
  },
  {
    nome: '21 Vila Continental, casa grande, renda limita o financiamento, revender',
    imovel: {
      bairro: 'VILA CONTINENTAL',
      tipo: 'casa',
      modalidade: 'venda_direta_online',
      precoCentavos: 69_276_064,
      avaliacaoCentavos: 108_700_000,
      areaPrivativaM2: 300.0,
      aceitaFinanciamento: true,
    },
    perfil: {
      objetivo: 'revender',
      dinheiroDisponivelCentavos: 60_000_000,
      usaFinanciamento: true,
      rendaMensalCentavos: 800_000,
    },
    esperado: {
      custoAquisicao: 98_913_087,
      custoTotal: 103_858_188,
      dinheiroNecessario: 82_976_677,
      lucroLiquido: -2_169_925,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '22 Usina Piratininga, SFI, financiado, revender',
    imovel: {
      bairro: 'USINA PIRATININGA',
      tipo: 'apartamento',
      modalidade: 'leilao_sfi',
      precoCentavos: 28_400_000,
      avaliacaoCentavos: 28_400_000,
      areaPrivativaM2: 33.74,
      aceitaFinanciamento: true,
    },
    perfil: {
      objetivo: 'revender',
      dinheiroDisponivelCentavos: 12_000_000,
      usaFinanciamento: true,
      rendaMensalCentavos: 1_500_000,
    },
    esperado: {
      custoAquisicao: 35_674_400,
      custoTotal: 41_056_268,
      dinheiroNecessario: 18_336_268,
      lucroLiquido: -14_360_268,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '23 Jardim Odete, casa, usuário viu que está desocupada, revender',
    imovel: {
      bairro: 'JARDIM ODETE',
      tipo: 'casa',
      modalidade: 'leilao_sfi',
      precoCentavos: 36_271_473,
      avaliacaoCentavos: 52_700_000,
      areaPrivativaM2: 87.09,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 50_000_000 },
    ajustes: { ocupado: false },
    esperado: {
      custoAquisicao: 47_256_063,
      custoTotal: 47_537_130,
      dinheiroNecessario: 47_537_130,
      lucroLiquido: 1_658_579,
      resultado: 'apertado',
      lanceMaximo: null,
    },
  },
  {
    nome: '24 Jardim Rosa Maria, casa, perfil só de apartamento',
    imovel: {
      bairro: 'JARDIM ROSA MARIA',
      tipo: 'casa',
      modalidade: 'leilao_sfi',
      precoCentavos: 40_000_000,
      avaliacaoCentavos: 40_000_000,
      areaPrivativaM2: 84.0,
      aceitaFinanciamento: false,
    },
    perfil: {
      objetivo: 'revender',
      dinheiroDisponivelCentavos: 60_000_000,
      tipos: ['apartamento'],
    },
    esperado: {
      custoAquisicao: 52_490_000,
      custoTotal: 52_916_667,
      dinheiroNecessario: 52_916_667,
      lucroLiquido: -15_316_667,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '25 Paraisópolis, apto, fora dos bairros do perfil',
    imovel: {
      bairro: 'PARAISOPOLIS',
      // Distrito explícito: sem ele o bairro não exclui (pedido serial #43).
      distrito: 'VILA ANDRADE',
      tipo: 'apartamento',
      modalidade: 'venda_online',
      precoCentavos: 17_653_606,
      avaliacaoCentavos: 27_700_000,
      areaPrivativaM2: 37.18,
      aceitaFinanciamento: false,
    },
    perfil: {
      objetivo: 'revender',
      dinheiroDisponivelCentavos: 30_000_000,
      cidades: [{ uf: 'SP', cidade: 'São Paulo', bairros: ['MORUMBI'] }],
    },
    esperado: {
      custoAquisicao: 23_294_018,
      custoTotal: 24_549_485,
      dinheiroNecessario: 24_549_485,
      lucroLiquido: 1_076_918,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '26 Guaianazes, apto, reforma acima do aceito, revender',
    imovel: {
      bairro: 'GUAIANAZES',
      tipo: 'apartamento',
      modalidade: 'venda_online',
      precoCentavos: 9_955_589,
      avaliacaoCentavos: 16_800_000,
      areaPrivativaM2: 47.34,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 15_000_000, aceitaReforma: 'leve' },
    esperado: {
      custoAquisicao: 15_975_191,
      custoTotal: 17_114_391,
      dinheiroNecessario: 17_114_391,
      lucroLiquido: -1_322_391,
      resultado: 'nao_cabe',
      lanceMaximo: null,
    },
  },
  {
    nome: '27 Belenzinho, apto, lance simulado pelo usuário, revender',
    imovel: {
      bairro: 'BELENZINHO',
      tipo: 'apartamento',
      modalidade: 'venda_online',
      precoCentavos: 19_287_592,
      avaliacaoCentavos: 31_500_000,
      areaPrivativaM2: 29.04,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 30_000_000 },
    ajustes: { lanceCentavos: 22_000_000 },
    esperado: {
      custoAquisicao: 27_215_200,
      custoTotal: 28_511_200,
      dinheiroNecessario: 28_511_200,
      lucroLiquido: 739_580,
      resultado: 'apertado',
      lanceMaximo: null,
    },
  },
  {
    nome: '28 Parque Colonial, SFI, ITBI pelo valor de referência, revender',
    imovel: {
      bairro: 'PARQUE COLONIAL',
      tipo: 'apartamento',
      modalidade: 'leilao_sfi',
      precoCentavos: 24_590_000,
      avaliacaoCentavos: 24_590_000,
      areaPrivativaM2: 34.57,
      aceitaFinanciamento: false,
    },
    perfil: { objetivo: 'revender', dinheiroDisponivelCentavos: 35_000_000, margemAlvo: 0.05 },
    ajustes: { valorMercadoCentavos: 38_000_000, valorReferenciaItbiCentavos: 30_000_000 },
    esperado: {
      custoAquisicao: 31_700_670,
      custoTotal: 32_922_963,
      dinheiroNecessario: 32_922_963,
      lucroLiquido: 2_194_137,
      resultado: 'apertado',
      lanceMaximo: 25_160_000,
    },
  },
]

describe('casos C6 (provisórios, aguardam o Bruno)', () => {
  it('tem pelo menos 25 casos', () => {
    expect(CASOS.length).toBeGreaterThanOrEqual(25)
  })

  it.each(CASOS)('$nome', (caso) => {
    const c = avaliarCompatibilidade(
      fazerEntrada({
        imovel: { bairro: undefined, ...caso.imovel },
        perfil: caso.perfil,
        ajustes: caso.ajustes,
      }),
    )
    const f = c.financeiro
    const { esperado } = caso
    expect(f.custoAquisicaoCentavos).toBe(esperado.custoAquisicao)
    expect(f.custoTotalCentavos).toBe(esperado.custoTotal)
    expect(f.dinheiroNecessarioCentavos).toBe(esperado.dinheiroNecessario)
    expect(c.resultado).toBe(esperado.resultado)
    expect(f.lanceMaximoCentavos ?? null).toBe(esperado.lanceMaximo)
    if (esperado.lucroLiquido !== undefined)
      expect(f.lucroLiquidoCentavos).toBe(esperado.lucroLiquido)
    if (esperado.aluguel !== undefined) expect(f.aluguelMensalCentavos).toBe(esperado.aluguel)
    if (esperado.yield !== undefined) expect(f.yieldLiquidoAnual).toBeCloseTo(esperado.yield, 6)
    if (esperado.economia !== undefined) expect(f.economiaCentavos).toBe(esperado.economia)
    // Fatia 1: sem dado de mercado, o valor de mercado é a avaliação e a ficha avisa.
    if (!caso.ajustes?.valorMercadoCentavos) expect(f.valorMercadoOrigem).toBe('avaliacao')
  })
})
