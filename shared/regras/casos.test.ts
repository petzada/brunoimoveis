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
//
// 14/12/2026 (decisões em docs/perguntas-bruno.md): esperados refeitos depois das premissas novas
// (desocupação R$ 10 mil e 6 meses; reforma "nenhuma" sem meses; lance máximo para morar). Conferido
// caso a caso: o custo de aquisição caiu exatamente R$ 5.000 em todo caso com desocupação (e nada no
// 23, desocupado pelo usuário); o resto da diferença é a posse 2 meses mais curta.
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
      custoAquisicao: 15_081_150,
      custoTotal: 16_088_217,
      dinheiroNecessario: 16_088_217,
      lucroLiquido: 476_055,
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
      custoAquisicao: 15_048_425,
      custoTotal: 16_061_092,
      dinheiroNecessario: 16_061_092,
      lucroLiquido: 977_672,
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
      custoAquisicao: 16_744_539,
      custoTotal: 17_328_539,
      dinheiroNecessario: 17_328_539,
      economia: 2_171_461,
      resultado: 'nao_cabe',
      lanceMaximo: 13_760_000,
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
      custoAquisicao: 21_464_672,
      custoTotal: 22_542_672,
      dinheiroNecessario: 22_542_672,
      lucroLiquido: 1_051_529,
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
      custoAquisicao: 22_457_583,
      custoTotal: 23_081_583,
      dinheiroNecessario: 23_081_583,
      aluguel: 160_000,
      resultado: 'apertado',
      lanceMaximo: 19_340_000,
      yield: 0.056669,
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
      custoAquisicao: 24_976_665,
      custoTotal: 26_117_198,
      dinheiroNecessario: 26_117_198,
      lucroLiquido: 3_357_102,
      resultado: 'apertado',
      lanceMaximo: 21_230_000,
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
      custoAquisicao: 20_906_366,
      custoTotal: 21_923_326,
      dinheiroNecessario: 21_923_326,
      lucroLiquido: -4_100_926,
      resultado: 'apertado',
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
      custoAquisicao: 31_474_650,
      custoTotal: 32_547_517,
      dinheiroNecessario: 32_547_517,
      lucroLiquido: -9_094_517,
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
      custoAquisicao: 84_661_800,
      custoTotal: 85_518_333,
      dinheiroNecessario: 85_518_333,
      economia: -14_918_333,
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
      custoAquisicao: 35_941_800,
      custoTotal: 37_052_467,
      dinheiroNecessario: 37_052_467,
      lucroLiquido: 1_896_803,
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
      custoAquisicao: 34_575_650,
      custoTotal: 35_204_717,
      dinheiroNecessario: 35_204_717,
      aluguel: 200_000,
      resultado: 'cabe',
      lanceMaximo: null,
      yield: 0.048187,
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
      custoAquisicao: 32_393_069,
      custoTotal: 33_471_069,
      dinheiroNecessario: 33_471_069,
      lucroLiquido: -9_501_069,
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
      custoAquisicao: 20_924_425,
      custoTotal: 21_881_092,
      dinheiroNecessario: 21_881_092,
      lucroLiquido: -10_131_092,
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
      custoAquisicao: 19_048_357,
      custoTotal: 19_316_224,
      dinheiroNecessario: 19_316_224,
      lucroLiquido: 6_472_330,
      resultado: 'apertado',
      lanceMaximo: 14_370_000,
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
      custoAquisicao: 48_131_349,
      custoTotal: 48_778_149,
      dinheiroNecessario: 48_778_149,
      lucroLiquido: 13_812_253,
      resultado: 'apertado',
      lanceMaximo: 41_230_000,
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
      custoAquisicao: 106_904_143,
      custoTotal: 108_931_437,
      dinheiroNecessario: 108_931_437,
      lucroLiquido: 8_745_003,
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
      custoAquisicao: 155_426_491,
      custoTotal: 156_491_558,
      dinheiroNecessario: 156_491_558,
      economia: 43_208_442,
      resultado: 'apertado',
      lanceMaximo: 168_610_000,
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
      custoAquisicao: 36_278_737,
      custoTotal: 41_393_040,
      dinheiroNecessario: 17_277_068,
      lucroLiquido: 1_841_471,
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
      custoAquisicao: 48_071_932,
      custoTotal: 50_946_031,
      dinheiroNecessario: 22_713_352,
      economia: 4_428_294,
      resultado: 'nao_cabe',
      lanceMaximo: 39_250_000,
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
      custoAquisicao: 31_266_554,
      custoTotal: 33_698_110,
      dinheiroNecessario: 14_527_696,
      aluguel: 220_000,
      resultado: 'nao_cabe',
      lanceMaximo: null,
      yield: -0.014572,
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
      custoAquisicao: 98_413_087,
      custoTotal: 102_746_392,
      dinheiroNecessario: 81_864_881,
      lucroLiquido: -1_133_129,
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
      custoAquisicao: 35_174_400,
      custoTotal: 39_890_437,
      dinheiroNecessario: 17_170_437,
      lucroLiquido: -13_194_437,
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
      custoAquisicao: 51_990_000,
      custoTotal: 52_363_333,
      dinheiroNecessario: 52_363_333,
      lucroLiquido: -14_763_333,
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
      custoAquisicao: 22_794_018,
      custoTotal: 23_892_551,
      dinheiroNecessario: 23_892_551,
      lucroLiquido: 1_658_852,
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
      custoAquisicao: 15_475_191,
      custoTotal: 16_471_991,
      dinheiroNecessario: 16_471_991,
      lucroLiquido: -727_512,
      resultado: 'apertado',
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
      custoAquisicao: 26_715_200,
      custoTotal: 27_849_200,
      dinheiroNecessario: 27_849_200,
      lucroLiquido: 1_326_580,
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
      custoAquisicao: 31_200_670,
      custoTotal: 32_270_177,
      dinheiroNecessario: 32_270_177,
      lucroLiquido: 2_771_923,
      resultado: 'apertado',
      lanceMaximo: 25_790_000,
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
