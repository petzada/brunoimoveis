// Revisões de campos (F13, analise.md §4–5, D39): a fila dos campos `nao_verificado` das análises do
// catálogo e a correção pelo especialista. A correção grava quem e quando (`campo_revisao`), troca o
// campo na análise para `corrigido` (origem `especialista`) e pede o recálculo da compatibilidade do
// imóvel (o custo pode mudar).
import type { D1Database } from '@cloudflare/workers-types'
import { inArray } from 'drizzle-orm'
import { CHAVES_CAMPO } from '@shared/contratos/analise'
import type { CampoExtraido, Citacao } from '@shared/contratos/dominio'
import { documentosDoImovel } from '@shared/db/documentos'
import { global, type Linha } from '@shared/db/dono'
import {
  corrigirCampo,
  revisaoPorId,
  revisoesAbertas,
  totalDeRevisoesFechadas,
  type RevisaoAberta,
} from '@shared/db/revisoes'
import { imovel } from '@shared/db/schema'
import { ErroDoPainel, type SessaoDoPainel } from './http'

export const LIMITE_PADRAO = 50
export const LIMITE_MAXIMO = 200

/** O imóvel como a fila e a revisão mostram ("Apto 2q · Mooca · leilão em 16/12"). */
export interface ImovelDaRevisao {
  id: string
  uf: string
  cidade: string
  bairro: string | null
  endereco: string | null
  tipo: string | null
  quartos: number | null
  modalidade: string | null
  dataLeilao1: string | null
  dataLeilao2: string | null
  linkOficial: string
}

function imovelParaTela(
  linha: Pick<Linha<typeof imovel>, keyof ImovelDaRevisao> | null,
): ImovelDaRevisao | null {
  if (!linha) return null
  return {
    id: linha.id,
    uf: linha.uf,
    cidade: linha.cidade,
    bairro: linha.bairro,
    endereco: linha.endereco,
    tipo: linha.tipo,
    quartos: linha.quartos,
    modalidade: linha.modalidade,
    dataLeilao1: linha.dataLeilao1,
    dataLeilao2: linha.dataLeilao2,
    linkOficial: linha.linkOficial,
  }
}

/** O campo como a análise tem hoje: valor, status, origem, confiança do Jev e citações. */
function campoParaTela(campo: CampoExtraido<unknown> | null) {
  if (!campo) return null
  return {
    valor: campo.valor,
    status: campo.status,
    origem: campo.origem,
    confiancaJev: campo.confiancaJev ?? null,
    citacoes: campo.citacoes,
  }
}

export interface ItemDaFila {
  id: string
  analiseId: string
  campo: string
  motivo: string
  valorSugerido: unknown
  criadoEm: string | null
  statusAtual: string | null
  imovel: ImovelDaRevisao | null
}

export interface PaginaDeRevisoes {
  revisoes: ItemDaFila[]
  /** Passe em `?depoisDe=` para a próxima página; `null` = acabou. */
  proximoCursor: string | null
  /** Contadores do topo ("Esperando 7 · Revisados 132"). Só na primeira página. */
  totais?: { revisados: number }
}

/** Ids por `IN (...)` (limite de 100 variáveis do D1). */
const IDS_POR_INSTRUCAO = 90

export async function listarRevisoes(
  d1: D1Database,
  pagina: { limite: number; depoisDe?: string },
): Promise<PaginaDeRevisoes> {
  const abertas: RevisaoAberta[] = await revisoesAbertas(d1, pagina)
  const ids = [...new Set(abertas.flatMap((item) => (item.imovel ? [item.imovel.id] : [])))]
  // Em blocos: a página vai até 200 revisões e o D1 aceita no máximo 100 variáveis por instrução.
  const imoveis: Linha<typeof imovel>[] = []
  for (let i = 0; i < ids.length; i += IDS_POR_INSTRUCAO) {
    imoveis.push(
      ...(await global(d1).selecionar(
        imovel,
        inArray(imovel.id, ids.slice(i, i + IDS_POR_INSTRUCAO)),
      )),
    )
  }
  const porId = new Map(imoveis.map((linha) => [linha.id, linha]))
  const revisoes = abertas.map(({ revisao, campoAtual, imovel: doImovel }): ItemDaFila => ({
    id: revisao.id,
    analiseId: revisao.analiseId,
    campo: revisao.campo,
    motivo: revisao.motivo,
    valorSugerido: revisao.valorSugerido,
    criadoEm: revisao.criadoEm,
    statusAtual: campoAtual?.status ?? null,
    imovel: imovelParaTela(doImovel ? (porId.get(doImovel.id) ?? null) : null),
  }))
  const ultima = abertas.at(-1)
  const resposta: PaginaDeRevisoes = {
    revisoes,
    proximoCursor: abertas.length === pagina.limite && ultima ? ultima.revisao.id : null,
  }
  if (!pagina.depoisDe) resposta.totais = { revisados: await totalDeRevisoesFechadas(d1) }
  return resposta
}

/** Uma revisão com tudo o que a tela de decisão mostra (campo atual, citações, documentos). */
export async function verRevisao(d1: D1Database, id: string) {
  const detalhe = await revisaoPorId(d1, id)
  if (!detalhe) throw new ErroDoPainel(404, 'Não encontramos essa revisão.')
  const { revisao, analise, campoAtual } = detalhe
  // Documentos citados, para a tela dizer "Matrícula · p. 4" e abrir a página certa.
  const documentos = analise.imovelId ? await documentosDoImovel(d1, analise.imovelId) : []
  const daAnalise = new Set(analise.documentoIds)
  const citacoes: Citacao[] = campoAtual?.citacoes ?? []
  return {
    revisao: {
      id: revisao.id,
      campo: revisao.campo,
      motivo: revisao.motivo,
      valorSugerido: revisao.valorSugerido,
      valorCorrigido: revisao.valorCorrigido,
      aberta: revisao.revisadoEm === null,
      revisadoEm: revisao.revisadoEm,
      revisadoPor: revisao.revisadoPor,
      criadoEm: revisao.criadoEm,
      /** Campo conhecido do contrato (a tela monta as opções do enum por ele). */
      campoConhecido: (CHAVES_CAMPO as readonly string[]).includes(revisao.campo),
    },
    campoAtual: campoParaTela(campoAtual),
    analise: {
      id: analise.id,
      status: analise.status,
      versaoPrompt: analise.versaoPrompt,
      modelos: analise.modelos,
    },
    imovel: imovelParaTela(detalhe.imovel),
    documentos: documentos
      .filter(
        ({ documento }) =>
          daAnalise.has(documento.id) || citacoes.some((c) => c.documentoId === documento.id),
      )
      .map(({ documento, papel }) => ({
        id: documento.id,
        papel,
        paginas: documento.paginas,
        paginasEscaneadas: documento.paginasEscaneadas,
      })),
  }
}

export type ResultadoDaRevisao = {
  corrigida: true
  analiseId: string
  imovelId: string | null
  /** `false` se a correção foi gravada mas o pedido de recálculo não entrou na fila. */
  recalculoEnfileirado: boolean
}

/** Fecha a revisão com o valor certo (`null` = o documento não informa) e pede o recálculo. */
export async function corrigirRevisao(
  sessao: SessaoDoPainel,
  revisaoId: string,
  valor: unknown,
  agora?: Date,
): Promise<ResultadoDaRevisao> {
  const resultado = await corrigirCampo(sessao.ambiente.DB, {
    revisaoId,
    valor,
    revisadoPor: sessao.usuarioId,
    agora,
  })
  if (!resultado.ok) {
    if (resultado.motivo === 'nao_encontrada') {
      throw new ErroDoPainel(404, 'Não encontramos essa revisão.')
    }
    if (resultado.motivo === 'ja_revisada') {
      throw new ErroDoPainel(409, 'Outra pessoa já revisou este campo. Recarregue a fila.')
    }
    if (resultado.motivo === 'substituida') {
      throw new ErroDoPainel(
        409,
        'Este imóvel ganhou uma análise mais nova, e esta revisão ficou para trás. Ela saiu da fila.',
      )
    }
    throw new ErroDoPainel(400, 'Esse valor não serve para este campo. Confira as opções.')
  }
  // Rastreio da correção: `campo_revisao.revisado_por` e `revisado_em` (gravados acima). O log não
  // leva o valor (pode ter dado do documento), só os identificadores.
  console.info('campo corrigido pelo especialista', {
    revisaoId,
    analiseId: resultado.analiseId,
    imovelId: resultado.imovelId,
    revisadoPor: sessao.usuarioId,
  })
  let recalculoEnfileirado = false
  if (resultado.imovelId) {
    try {
      await sessao.ambiente.FILA_COMPATIBILIDADE.send({ imovelId: resultado.imovelId })
      recalculoEnfileirado = true
    } catch (erro) {
      console.error('recálculo não entrou na fila depois da correção', {
        imovelId: resultado.imovelId,
        erro: erro instanceof Error ? erro.message : String(erro),
      })
    }
  }
  return {
    corrigida: true,
    analiseId: resultado.analiseId,
    imovelId: resultado.imovelId,
    recalculoEnfileirado,
  }
}
