// Grava no catálogo o resultado de uma coleta (coleta.md §5): imóveis novos e alterados,
// `imovel_evento`, busca textual, encerramento dos que sumiram e o estado da fonte. Tudo pela camada
// de dados (`global`), em lotes atômicos do D1.
import type { D1Database } from '@cloudflare/workers-types'
import { and, eq, inArray, ne } from 'drizzle-orm'
import type { FonteId } from '../contratos/dominio'
import { novoId } from '../contratos/ids'
import { indexarNaBusca } from '../db/busca'
import { global } from '../db/dono'
import { fonte as tabelaFonte, imovel, imovelEvento } from '../db/schema'
import { decidirDuplicidade, type ImovelComparavel } from './duplicidade'
import {
  planejarSincronizacao,
  type EventoPlanejado,
  type ImovelExistente,
  type ItemColetado,
  type PlanoDeSincronizacao,
} from './plano'
import type { DadosDoImovel } from './normalizacao'

/** Instruções por lote do D1 (cada uma grava uma linha; o limite de parâmetros é por instrução). */
const POR_LOTE = 50
/** Ids por `where id in (…)` (o D1 aceita até 100 parâmetros por instrução). */
const IDS_POR_INSTRUCAO = 90

function emPedacos<T>(itens: T[], tamanho: number): T[][] {
  const pedacos: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) pedacos.push(itens.slice(i, i + tamanho))
  return pedacos
}

/** Colunas de `imovel` que a coleta escreve. As datas só entram quando a fonte as traz. */
function colunasDaColeta(dados: DadosDoImovel) {
  const { descricao: _descricao, dataLeilao1, dataLeilao2, ...colunas } = dados
  return {
    ...colunas,
    ...(dataLeilao1 ? { dataLeilao1 } : {}),
    ...(dataLeilao2 ? { dataLeilao2 } : {}),
  }
}

/**
 * Colunas que outras etapas preenchem depois da coleta (indexador de editais A3, análise da matrícula):
 * na ATUALIZAÇÃO, um nulo da fonte não apaga o que já está lá (coleta.md §2.1: "falhou → fica nulo e a
 * análise preenche").
 */
const PREENCHIDAS_DEPOIS = [
  'leiloeiro',
  'areaPrivativaM2',
  'areaTotalM2',
  'quartos',
  'vagas',
] as const

function colunasDaAtualizacao(dados: DadosDoImovel) {
  const colunas: Record<string, unknown> = { ...colunasDaColeta(dados) }
  for (const chave of PREENCHIDAS_DEPOIS) {
    if (colunas[chave] === null || colunas[chave] === undefined) delete colunas[chave]
  }
  return colunas as ReturnType<typeof colunasDaColeta>
}

function linhasDeEvento(imovelId: string, eventos: EventoPlanejado[], em: string) {
  return eventos.map((evento) => ({
    id: novoId('evt'),
    imovelId,
    tipo: evento.tipo,
    antes: evento.antes,
    depois: evento.depois,
    em,
  }))
}

/** Imóveis da fonte já no banco, com o que a comparação precisa. */
export async function carregarExistentes(
  d1: D1Database,
  fonte: FonteId,
): Promise<ImovelExistente[]> {
  return global(d1).selecionarCampos(
    {
      id: imovel.id,
      chaveFonte: imovel.chaveFonte,
      status: imovel.status,
      hashConteudo: imovel.hashConteudo,
      precoCentavos: imovel.precoCentavos,
      avaliacaoCentavos: imovel.avaliacaoCentavos,
      desconto: imovel.desconto,
      modalidade: imovel.modalidade,
      dataLeilao1: imovel.dataLeilao1,
      dataLeilao2: imovel.dataLeilao2,
    },
    imovel,
    eq(imovel.fonteId, fonte),
  )
}

type Candidato = ImovelComparavel & { id: string }

/** Imóveis de OUTRAS fontes com o mesmo endereço normalizado de algum dos novos. */
async function candidatosDeOutrasFontes(
  d1: D1Database,
  fonte: FonteId,
  novos: PlanoDeSincronizacao['novos'],
): Promise<Map<string, Candidato[]>> {
  const porEndereco = new Map<string, Candidato[]>()
  const banco = global(d1)
  if (novos.length === 0 || (await banco.contar(imovel, ne(imovel.fonteId, fonte))) === 0) {
    return porEndereco
  }
  const enderecos = [...new Set(novos.map((n) => n.item.dados.enderecoNormalizado).filter(Boolean))]
  for (const pedaco of emPedacos(enderecos, IDS_POR_INSTRUCAO)) {
    const linhas = await banco.selecionarCampos(
      {
        id: imovel.id,
        fonteId: imovel.fonteId,
        enderecoNormalizado: imovel.enderecoNormalizado,
        uf: imovel.uf,
        cidade: imovel.cidade,
        areaPrivativaM2: imovel.areaPrivativaM2,
        areaTotalM2: imovel.areaTotalM2,
        editalId: imovel.editalId,
      },
      imovel,
      and(ne(imovel.fonteId, fonte), inArray(imovel.enderecoNormalizado, pedaco)),
    )
    for (const linha of linhas) {
      const candidato: Candidato = {
        ...linha,
        fonteId: linha.fonteId as FonteId,
        temEdital: linha.fonteId !== 'caixa' || linha.editalId !== null,
      }
      const lista = porEndereco.get(linha.enderecoNormalizado ?? '') ?? []
      lista.push(candidato)
      porEndereco.set(linha.enderecoNormalizado ?? '', lista)
    }
  }
  return porEndereco
}

export interface ResumoDaSincronizacao {
  coletados: number
  novos: number
  alterados: number
  inalterados: number
  encerrados: number
  repetidos: number
  /** Duplicatas de imóveis de outra fonte com prioridade igual ou maior: não viraram imóvel novo. */
  alternativos: number
  quedaDeVolume: PlanoDeSincronizacao['quedaDeVolume']
  /** Imóveis novos, alterados ou encerrados: vão para a fila `compatibilidade`. */
  idsParaCompatibilidade: string[]
}

/**
 * Sincroniza a fonte com os itens coletados. Só deve ser chamada quando a fonte respondeu
 * normalmente: se a coleta falhou, nada muda (coleta.md §5).
 */
export async function sincronizarFonte(
  d1: D1Database,
  fonte: FonteId,
  coletados: ItemColetado[],
  opcoes: {
    agora: Date
    volumeAnterior: number | null
    log?: (evento: string, dados?: Record<string, unknown>) => void
    /** Chaves vistas na fonte que não normalizaram (não são encerradas). */
    preservar?: ReadonlySet<string>
    /**
     * Chamado depois de cada lote confirmado no D1, com os imóveis gravados nele (novos, alterados ou
     * encerrados). O motor enfileira a compatibilidade aqui: se um lote seguinte falhar, os já
     * gravados não se perdem (na nova tentativa eles aparecem como inalterados).
     */
    aoGravar?: (imovelIds: string[]) => Promise<void>
  },
): Promise<ResumoDaSincronizacao> {
  const banco = global(d1)
  const em = opcoes.agora.toISOString()
  const existentes = await carregarExistentes(d1, fonte)
  const plano = planejarSincronizacao({
    existentes,
    coletados,
    volumeAnterior: opcoes.volumeAnterior,
    preservar: opcoes.preservar,
  })

  // Duplicidade entre fontes, só para quem ainda não existe nesta fonte.
  const candidatos = await candidatosDeOutrasFontes(d1, fonte, plano.novos)
  let alternativos = 0
  const novos = plano.novos.filter(({ item }) => {
    const lista = candidatos.get(item.dados.enderecoNormalizado) ?? []
    if (lista.length === 0) return true
    const decisao = decidirDuplicidade({ ...item.dados, temEdital: fonte !== 'caixa' }, lista)
    if (decisao.tipo === 'alternativo_de') {
      alternativos++
      opcoes.log?.('duplicata_entre_fontes', {
        chaveFonte: item.dados.chaveFonte,
        canonico: decisao.canonico.id,
      })
      return false
    }
    if (decisao.tipo === 'substitui') {
      opcoes.log?.('duplicata_substitui_canonico', {
        chaveFonte: item.dados.chaveFonte,
        anterior: decisao.anterior.id,
      })
    }
    return true
  })

  type Instrucao = Parameters<typeof banco.lote>[0][number]
  const idsParaCompatibilidade: string[] = []
  // Instruções agrupadas por imóvel: um grupo nunca é partido entre lotes, para o `aoGravar` saber
  // exatamente quais imóveis cada lote confirmou.
  const grupos: { ids: string[]; instrucoes: Instrucao[] }[] = []
  let instrucoes: Instrucao[] = []
  const fecharGrupo = (id?: string) => {
    grupos.push({ ids: id ? [id] : [], instrucoes })
    instrucoes = []
  }
  const busca: Parameters<typeof indexarNaBusca>[1] = []
  const paraBusca = (id: string, dados: DadosDoImovel) =>
    busca.push({
      imovelId: id,
      endereco: dados.endereco,
      bairro: dados.bairro,
      cidade: dados.cidade,
      descricao: dados.descricao,
    })

  for (const { item, eventos } of novos) {
    const id = novoId('imv', opcoes.agora.getTime())
    instrucoes.push(
      banco.inserir(imovel, {
        id,
        ...colunasDaColeta(item.dados),
        status: 'ativo',
        hashConteudo: item.hash,
        vistoPrimeiroEm: em,
        vistoUltimoEm: em,
      }),
    )
    for (const evento of linhasDeEvento(id, eventos, em)) {
      instrucoes.push(banco.inserir(imovelEvento, evento))
    }
    idsParaCompatibilidade.push(id)
    paraBusca(id, item.dados)
    fecharGrupo(id)
  }

  for (const { existente, item, eventos } of plano.alterados) {
    instrucoes.push(
      banco.atualizar(
        imovel,
        {
          ...colunasDaAtualizacao(item.dados),
          status: 'ativo',
          hashConteudo: item.hash,
          vistoUltimoEm: em,
        },
        eq(imovel.id, existente.id),
      ),
    )
    for (const evento of linhasDeEvento(existente.id, eventos, em)) {
      instrucoes.push(banco.inserir(imovelEvento, evento))
    }
    idsParaCompatibilidade.push(existente.id)
    paraBusca(existente.id, item.dados)
    fecharGrupo(existente.id)
  }

  for (const pedaco of emPedacos(plano.inalterados, IDS_POR_INSTRUCAO)) {
    instrucoes.push(
      banco.atualizar(
        imovel,
        { vistoUltimoEm: em },
        inArray(
          imovel.id,
          pedaco.map((e) => e.id),
        ),
      ),
    )
    fecharGrupo()
  }

  for (const { existente, eventos } of plano.encerrar) {
    instrucoes.push(banco.atualizar(imovel, { status: 'encerrado' }, eq(imovel.id, existente.id)))
    for (const evento of linhasDeEvento(existente.id, eventos, em)) {
      instrucoes.push(banco.inserir(imovelEvento, evento))
    }
    idsParaCompatibilidade.push(existente.id)
    fecharGrupo(existente.id)
  }

  let lote: Instrucao[] = []
  let idsDoLote: string[] = []
  const gravarLote = async () => {
    if (lote.length === 0) return
    await banco.lote(lote as Parameters<typeof banco.lote>[0])
    // Busca e compatibilidade logo depois do lote: numa nova tentativa, os imóveis deste lote já
    // aparecem como inalterados e não passariam por aqui de novo.
    const doLote = new Set(idsDoLote)
    await indexarNaBusca(
      d1,
      busca.filter((itemDaBusca) => doLote.has(itemDaBusca.imovelId)),
    )
    if (idsDoLote.length > 0) await opcoes.aoGravar?.(idsDoLote)
    lote = []
    idsDoLote = []
  }
  for (const grupo of grupos) {
    if (lote.length > 0 && lote.length + grupo.instrucoes.length > POR_LOTE) await gravarLote()
    lote.push(...grupo.instrucoes)
    idsDoLote.push(...grupo.ids)
  }
  await gravarLote()
  // Imóvel encerrado continua na busca: o feed filtra pelo status (shared/db/busca.ts).

  return {
    coletados: coletados.length,
    novos: novos.length,
    alterados: plano.alterados.length,
    inalterados: plano.inalterados.length,
    encerrados: plano.encerrar.length,
    repetidos: plano.repetidos,
    alternativos,
    quedaDeVolume: plano.quedaDeVolume,
    idsParaCompatibilidade,
  }
}

/** Estado da fonte (tabela `fonte`). */
export async function lerFonte(d1: D1Database, fonte: FonteId) {
  return global(d1).primeiro(tabelaFonte, eq(tabelaFonte.id, fonte))
}

/** Grava o resultado da coleta na linha da fonte. */
export async function registrarColetaDaFonte(
  d1: D1Database,
  fonte: FonteId,
  resultado: {
    em: Date
    robotsOk?: boolean
    /** Fonte respondeu normalmente (sem bloqueio nem erro). */
    ativa: boolean
    /** Itens desta coleta; omitido, mantém o volume de referência (falha ou queda de volume). */
    itens?: number
    erro: string | null
  },
): Promise<void> {
  await global(d1).atualizar(
    tabelaFonte,
    {
      ativa: resultado.ativa,
      ...(resultado.robotsOk !== undefined ? { robotsOk: resultado.robotsOk } : {}),
      ultimaColetaEm: resultado.em.toISOString(),
      ...(resultado.itens !== undefined ? { ultimaColetaItens: resultado.itens } : {}),
      ultimaColetaErro: resultado.erro?.slice(0, 500) ?? null,
    },
    eq(tabelaFonte.id, fonte),
  )
}
