// Fábricas de entrada para os testes da frente C. Dados sintéticos; as premissas são as sementes
// do banco (docs/premissas.md, proposta aguardando o Bruno).
import {
  CHAVES_CAMPO,
  type Analise,
  type CamposAnalise,
  type ChaveCampo,
  type Risco,
  type ValoresAnalise,
} from '../../contratos/analise'
import type { CampoExtraido, StatusCampo } from '../../contratos/dominio'
import type {
  AjustesUsuario,
  DadosMercado,
  EntradaRegras,
  Imovel,
  PerfilFinanceiro,
  Premissas,
} from '../../contratos/regras'
import { PREMISSAS_INICIAIS, REFORMA_PADRAO_INICIAL } from '../../db/seeds/inicial'

export function premissasPadrao(): Premissas {
  return {
    numeros: Object.fromEntries(
      Object.entries(PREMISSAS_INICIAIS).map(([chave, p]) => [chave, p.valor]),
    ) as Premissas['numeros'],
    reformaPadrao: REFORMA_PADRAO_INICIAL.valor,
  }
}

export function fazerImovel(sobre: Partial<Imovel> = {}): Imovel {
  return {
    id: 'imv_teste',
    fonte: 'caixa',
    modalidade: 'venda_direta_online',
    natureza: 'extrajudicial',
    status: 'ativo',
    uf: 'SP',
    cidade: 'SAO PAULO',
    bairro: 'MOOCA',
    tipo: 'apartamento',
    areaPrivativaM2: 50,
    precoCentavos: 20_000_000,
    avaliacaoCentavos: 30_000_000,
    aceitaFinanciamento: false,
    ...sobre,
  }
}

export function fazerPerfil(sobre: Partial<PerfilFinanceiro> = {}): PerfilFinanceiro {
  return {
    id: 'prf_teste',
    usuarioId: 'usr_teste',
    nome: 'Teste',
    dinheiroDisponivelCentavos: 40_000_000,
    usaFinanciamento: false,
    usaFgts: false,
    objetivo: 'revender',
    cidades: [{ uf: 'SP', cidade: 'São Paulo' }],
    tipos: ['apartamento', 'casa'],
    aceitaOcupado: true,
    aceitaReforma: 'pesada',
    margemAlvo: 0.2,
    ...sobre,
  }
}

const CITACAO = { documentoId: 'doc_teste', pagina: 3, trecho: 'trecho do edital' }

export function campo<T>(valor: T, status: StatusCampo = 'verificado'): CampoExtraido<T> {
  return { valor, status, citacoes: status === 'nao_informado' ? [] : [CITACAO], origem: 'sonnet' }
}

/** Análise com todos os campos `nao_informado`, menos os dados. */
export function fazerAnalise(
  campos: { [K in ChaveCampo]?: CampoExtraido<ValoresAnalise[K]> } = {},
  riscos: Risco[] = [],
): Analise {
  const todos = Object.fromEntries(
    CHAVES_CAMPO.map((chave) => [chave, campos[chave] ?? campo(null, 'nao_informado')]),
  ) as unknown as CamposAnalise
  return {
    id: 'ana_teste',
    imovelId: 'imv_teste',
    documentoIds: ['doc_teste'],
    campos: todos,
    riscos,
    resumo: '',
    versaoPrompt: 'teste',
    modelos: [],
    custoUsd: 0,
    status: 'concluida',
    criadaEm: '2026-12-01T00:00:00Z',
  }
}

export function risco(codigo: string, nivel: Risco['nivel'], titulo = codigo): Risco {
  return { codigo, nivel, titulo, explicacao: '', citacoes: [] }
}

export interface Sobre {
  imovel?: Partial<Imovel>
  perfil?: Partial<PerfilFinanceiro>
  analise?: Analise | null
  mercado?: DadosMercado
  ajustes?: AjustesUsuario
  premissas?: Partial<Premissas['numeros']>
  reformaPadrao?: Premissas['reformaPadrao']
  agora?: Date
}

export function fazerEntrada(sobre: Sobre = {}): EntradaRegras {
  const padrao = premissasPadrao()
  return {
    imovel: fazerImovel(sobre.imovel),
    analise: sobre.analise ?? null,
    perfil: fazerPerfil(sobre.perfil),
    premissas: {
      numeros: { ...padrao.numeros, ...sobre.premissas },
      reformaPadrao: sobre.reformaPadrao ?? padrao.reformaPadrao,
    },
    mercado: sobre.mercado ?? {},
    ajustes: sobre.ajustes ?? {},
    agora: sobre.agora ?? new Date('2026-12-14T12:00:00Z'),
  }
}

/** Valor de um item pela chave (0 se não existe). */
export function item(itens: { chave: string; valorCentavos: number }[], chave: string): number {
  return itens.find((i) => i.chave === chave)?.valorCentavos ?? 0
}
