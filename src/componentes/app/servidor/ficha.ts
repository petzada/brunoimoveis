// Ficha do imóvel (F6, contratos.md §7 `/api/imoveis/:id` e `/ajustes`). Monta a `EntradaRegras`
// com o mesmo formato do job de compatibilidade (shared/db/conversores e premissas) e chama as
// funções puras da frente C pela assinatura do contrato. Com ajustes do usuário, recalcula com e sem
// eles (o "era R$ …" de cada linha). Se as regras falharem e não houver ajuste, vale o que o motor
// gravou em `compatibilidade` (o mesmo número do feed).
import { and, eq } from 'drizzle-orm'
import {
  ajustesUsuarioSchema,
  type AjustesUsuario,
  type Compatibilidade,
  type EntradaRegras,
  type PerfilFinanceiro,
  type ResultadoCompatibilidade,
  type ResultadoFinanceiro,
} from '@shared/contratos/regras'
import { analiseDoImovel } from '@shared/db/analises'
import { quaisSaoFavoritos } from '@shared/db/favoritos'
import { processosDoImovel } from '@shared/db/processos'
import { ajustesDasLinhas, imovelDaLinha, linhasDosAjustes } from '@shared/db/conversores'
import { doUsuario, global } from '@shared/db/dono'
import { carregarPremissas } from '@shared/db/premissas'
import { ajusteUsuario, compatibilidade, imovel, regraModalidade } from '@shared/db/schema'
import { avaliarCompatibilidade, lanceMaximo } from '@shared/regras'
import { AVISO_LANCE_PELA_AVALIACAO } from '@shared/regras/lance-maximo'
import { pedirRecalculo } from '@shared/notificacoes/compatibilidade'
import { rastrear } from '@shared/rastreio'
import { etapaDoLeilao, nomeDaModalidade, tituloDoImovel } from '../formato'
import { naoEncontrado, type SessaoDoApp } from './http'
import { carregarLeitura, type EstadoDaAnalise, type LeituraDaFicha } from './leitura'
import { dadosMercado } from '@shared/mercado'
import {
  mercadoDaFicha,
  processosDaFicha,
  type MercadoDaFicha,
  type ProcessoDaFicha,
} from './mercado'

export type { EstadoDaAnalise } from './leitura'

/** Funções da frente C (injetáveis nos testes, enquanto C não entrega o corpo real). */
export interface Regras {
  avaliarCompatibilidade: (e: EntradaRegras) => Compatibilidade
  lanceMaximo: (e: EntradaRegras) => {
    lanceCentavos: number | null
    motivo?: string
    aviso?: string
  }
}
const REGRAS_REAIS: Regras = { avaliarCompatibilidade, lanceMaximo }

export interface Ficha {
  imovel: {
    id: string
    titulo: string
    tipo: string
    endereco: string | null
    bairro: string | null
    cidade: string
    uf: string
    quartos: number | null
    vagas: number | null
    areaM2: number | null
    precoCentavos: number | null
    avaliacaoCentavos: number | null
    modalidade: string
    nomeModalidade: string
    etapa: { rotulo: string; data: string | null }
    status: string
    encerradoEm: string | null
    linkOficial: string
    editalUrl: string | null
    semCoordenada: boolean
  }
  perfil: { id: string; objetivo: PerfilFinanceiro['objetivo']; dinheiroDisponivelCentavos: number }
  analise: {
    estado: EstadoDaAnalise
    temEdital: boolean
    riscosAltos: { titulo: string; explicacao: string }[]
    regraModalidade: { texto: string; revisadoEm: string | null } | null
  }
  /** Resumo, riscos, campos com selo e documentos (fatia 2). */
  leitura: LeituraDaFicha
  /** `null` quando não deu para calcular (regras indisponíveis e nada gravado). */
  calculo: {
    resultado: ResultadoCompatibilidade
    motivos: { codigo: string; texto: string; peso: number }[]
    financeiro: ResultadoFinanceiro
    /** Sem os ajustes do usuário (só quando há ajuste). */
    padrao: ResultadoFinanceiro | null
    /** `aviso`: ressalva do lance encontrado (mercado pela avaliação do banco, que é otimista). */
    lanceMaximo: { lanceCentavos: number | null; motivo: string | null; aviso: string | null }
    origem: 'calculado' | 'gravado'
  } | null
  ajustes: AjustesUsuario
  /** Bloco "Quanto vale na região" (fatia 3; a tela espera o mockup aprovado, D31). */
  mercado: MercadoDaFicha
  /** Processos citados no edital ou na matrícula, com a consulta ao DataJud (fatia 3). */
  processos: ProcessoDaFicha[]
  /** Para a folha "Ajustar reforma": custo por m² de cada nível (centavos) e o nível padrão. */
  reforma: {
    porM2: Record<'leve' | 'media' | 'pesada', number>
    padrao: 'leve' | 'media' | 'pesada'
  }
  /** Está nos favoritos do usuário (o coração da ficha). */
  favorito: boolean
  /** Para o bloco "Quanto rende de aluguel": a meta e as premissas da conta. */
  aluguel: { yieldAlvo: number; vacanciaMeses: number; administracao: number }
}

/** Ajustes do usuário naquele imóvel. */
export async function ajustesDoImovel(
  sessao: SessaoDoApp,
  imovelId: string,
): Promise<AjustesUsuario> {
  const linhas = await doUsuario(sessao.ambiente.DB, sessao.usuarioId).selecionar(
    ajusteUsuario,
    eq(ajusteUsuario.imovelId, imovelId),
  )
  return ajustesDasLinhas(linhas)
}

function temAjuste(ajustes: AjustesUsuario): boolean {
  return Object.keys(ajustes).length > 0
}

export async function carregarFicha(
  sessao: SessaoDoApp,
  imovelId: string,
  perfil: PerfilFinanceiro,
  agora: Date = new Date(),
  regras: Regras = REGRAS_REAIS,
): Promise<Ficha> {
  const { DB } = sessao.ambiente
  const catalogo = global(DB)
  const linha = await catalogo.primeiro(imovel, eq(imovel.id, imovelId))
  if (!linha) throw naoEncontrado('Não encontramos esse imóvel. Ele pode ter saído do catálogo.')

  const [situacao, regra, ajustes, premissas, gravadas, mercado, processos, favoritos] =
    await Promise.all([
      analiseDoImovel(DB, imovelId),
      catalogo.primeiro(regraModalidade, eq(regraModalidade.modalidade, linha.modalidade)),
      ajustesDoImovel(sessao, imovelId),
      carregarPremissas(DB),
      doUsuario(DB, sessao.usuarioId).compatibilidades(
        and(eq(compatibilidade.perfilId, perfil.id), eq(compatibilidade.imovelId, imovelId)),
      ),
      dadosMercado(DB, imovelDaLinha(linha)),
      processosDoImovel(DB, imovelId),
      quaisSaoFavoritos(DB, sessao.usuarioId, [imovelId]),
    ])
  const leitura = await carregarLeitura(DB, imovelId, situacao)
  const estado: EstadoDaAnalise = leitura.estado
  const analiseDoContrato = situacao.concluida
  const edital = leitura.documentos.find((doc) => doc.papel === 'edital') ?? null
  // Valor de mercado pelo ITBI do distrito (fatia 3); sem dado, as regras usam a avaliação, com aviso.
  const entrada: EntradaRegras = {
    imovel: imovelDaLinha(linha),
    analise: analiseDoContrato,
    perfil,
    premissas,
    mercado,
    ajustes,
    agora,
  }

  let calculo: Ficha['calculo'] = null
  try {
    const atual = regras.avaliarCompatibilidade(entrada)
    const padrao = temAjuste(ajustes)
      ? regras.avaliarCompatibilidade({ ...entrada, ajustes: {} }).financeiro
      : null
    const maximo = regras.lanceMaximo(entrada)
    calculo = {
      resultado: atual.resultado,
      motivos: atual.motivos,
      financeiro: atual.financeiro,
      padrao,
      lanceMaximo: {
        lanceCentavos: maximo.lanceCentavos,
        motivo: maximo.motivo ?? null,
        aviso: maximo.aviso ?? null,
      },
      origem: 'calculado',
    }
  } catch (erro) {
    console.error('ficha: as regras não calcularam', {
      imovelId,
      erro: erro instanceof Error ? erro.message : String(erro),
    })
    const gravada = gravadas[0]
    if (gravada && !temAjuste(ajustes)) {
      const financeiro = gravada.financeiro as ResultadoFinanceiro
      calculo = {
        resultado: gravada.resultado as ResultadoCompatibilidade,
        motivos: gravada.motivos,
        financeiro,
        padrao: null,
        lanceMaximo: {
          lanceCentavos: financeiro.lanceMaximoCentavos ?? null,
          motivo: null,
          aviso:
            financeiro.lanceMaximoCentavos !== undefined &&
            financeiro.valorMercadoOrigem === 'avaliacao' &&
            perfil.objetivo !== 'alugar'
              ? AVISO_LANCE_PELA_AVALIACAO
              : null,
        },
        origem: 'gravado',
      }
    }
  }

  return {
    imovel: {
      id: linha.id,
      titulo: tituloDoImovel(linha.tipo, linha.quartos),
      tipo: linha.tipo,
      endereco: linha.endereco,
      bairro: linha.bairro,
      cidade: linha.cidade,
      uf: linha.uf,
      quartos: linha.quartos,
      vagas: linha.vagas,
      areaM2: linha.areaPrivativaM2 ?? linha.areaTotalM2,
      precoCentavos: linha.precoCentavos,
      avaliacaoCentavos: linha.avaliacaoCentavos,
      modalidade: linha.modalidade,
      nomeModalidade: nomeDaModalidade(linha.modalidade),
      etapa: etapaDoLeilao(linha, agora),
      status: linha.status,
      encerradoEm: linha.status === 'encerrado' ? linha.vistoUltimoEm : null,
      linkOficial: linha.linkOficial,
      editalUrl: edital?.urlOrigem ?? null,
      semCoordenada: linha.lat === null || linha.lng === null,
    },
    perfil: {
      id: perfil.id,
      objetivo: perfil.objetivo,
      dinheiroDisponivelCentavos: perfil.dinheiroDisponivelCentavos,
    },
    analise: {
      estado,
      temEdital: !!edital || !!linha.editalId,
      riscosAltos: leitura.riscos
        .filter((risco) => risco.nivel === 'alto')
        .map((risco) => ({ titulo: risco.titulo, explicacao: risco.explicacao })),
      regraModalidade: regra ? { texto: regra.textoMd, revisadoEm: regra.revisadoEm } : null,
    },
    leitura,
    calculo,
    ajustes,
    mercado: mercadoDaFicha(entrada, calculo?.financeiro ?? null, calculo?.padrao ?? null),
    processos: processosDaFicha(processos),
    reforma: {
      porM2: {
        leve: premissas.numeros.reforma_leve_m2,
        media: premissas.numeros.reforma_media_m2,
        pesada: premissas.numeros.reforma_pesada_m2,
      },
      padrao: premissas.reformaPadrao,
    },
    aluguel: {
      yieldAlvo: perfil.yieldAlvo ?? premissas.numeros.yield_alvo_padrao,
      vacanciaMeses: premissas.numeros.vacancia_meses_ano,
      administracao: premissas.numeros.administracao_aluguel,
    },
    favorito: favoritos.has(imovelId),
  }
}

/**
 * Troca os ajustes do usuário naquele imóvel pelo conjunto pedido (vazio = voltar ao padrão) e
 * registra `ajuste_feito` para cada chave nova ou alterada.
 */
export async function salvarAjustes(
  sessao: SessaoDoApp,
  imovelId: string,
  novos: AjustesUsuario,
): Promise<void> {
  const { DB } = sessao.ambiente
  const existe = await global(DB).primeiro(imovel, eq(imovel.id, imovelId))
  if (!existe) throw naoEncontrado('Não encontramos esse imóvel.')
  const validos = ajustesUsuarioSchema.parse(novos)
  const anteriores = new Map(
    linhasDosAjustes(await ajustesDoImovel(sessao, imovelId)).map((l) => [l.chave, l.valor]),
  )
  const linhas = linhasDosAjustes(validos)
  const eu = doUsuario(DB, sessao.usuarioId)
  const apagar = eu.apagar(ajusteUsuario, eq(ajusteUsuario.imovelId, imovelId))
  if (linhas.length === 0) {
    await apagar
  } else {
    await eu.lote([
      apagar,
      eu.inserir(
        ajusteUsuario,
        linhas.map((l) => ({ imovelId, chave: l.chave, valor: l.valor })),
      ),
    ])
  }
  for (const { chave, valor } of linhas) {
    if (anteriores.get(chave) !== valor) {
      await rastrear(DB, 'ajuste_feito', { chave }, sessao.usuarioId)
    }
  }
  // O feed lê a compatibilidade gravada pelo motor: o ajuste muda o custo, então o imóvel volta para
  // o job (notificacoes.md §1: perfil, imóvel ou ajuste alterado → recalcula).
  await pedirRecalculo(sessao.ambiente, { imovelId })
}
