// Processos citados e consultas ao DataJud (preparo da fatia 3; mercado.md §3 e §5, D43). Catálogo
// global: só processos de análises do catálogo (`analise.usuario_id` nulo). Upload (F8) não passa por
// aqui.
//
// Fluxo (frente D, D.3), na fila `enriquecer { imovelId }`:
// 1. `registrarProcessosCitados(d1, analiseId, campos.processos_citados.valor)`: uma linha por número
//    (idempotente; texto fora do padrão CNJ ou com dígito verificador errado fica `numero_invalido`
//    e não é consultado);
// 2. `processosAConsultar(d1, analiseId, agora)`: pendentes, com o tribunal fora do ar na última vez
//    ou com a consulta vencida (7 dias);
// 3. para cada um, chamar o DataJud e gravar com `gravarConsultaDatajud`.
// A rotina diária do módulo `enriquecimento` (06:30) usa `imoveisComProcessosParaRevalidar` para
// enfileirar `enriquecer` dos imóveis ativos com consulta vencida.
// A ficha (I2) lê `processosDoImovel`.
import type { D1Database } from '@cloudflare/workers-types'
import { and, asc, eq, inArray, isNull, lt, ne, or } from 'drizzle-orm'
import type { ProcessoCitado } from '../contratos/analise'
import { novoId } from '../contratos/ids'
import {
  consultaDatajudSchema,
  DIAS_PARA_REVALIDAR_PROCESSO,
  numeroCnjCanonico,
  type ConsultaDatajud,
  type ProcessoCitadoConsultado,
  type SituacaoProcesso,
} from '../contratos/mercado'
import { numeroCnjValido } from '../enriquecimento/cnj'
import { abrirBanco } from './banco'
import { global, type Linha } from './dono'
import { analise, imovel, processoCitado } from './schema'

/** 5 colunas por linha: 19 linhas cabem no limite de 100 parâmetros do D1. */
const PROCESSOS_POR_INSTRUCAO = 19
const DIA_MS = 24 * 60 * 60 * 1000

function consultado(linha: Linha<typeof processoCitado>): ProcessoCitadoConsultado {
  return {
    id: linha.id,
    numeroCnj: linha.numeroCnj,
    descricao: linha.descricao,
    situacao: linha.situacao as SituacaoProcesso,
    tribunal: linha.tribunal,
    classe: linha.classe,
    ultimoMovimento: linha.ultimoMovimento,
    ultimoMovimentoEm: linha.ultimoMovimentoEm,
    consultadoEm: linha.consultadoEm,
    tentadoEm: linha.tentadoEm,
  }
}

async function analiseDoCatalogo(d1: D1Database, analiseId: string): Promise<boolean> {
  return !!(await global(d1).primeiro(analise, eq(analise.id, analiseId)))
}

/**
 * Registra os processos citados por uma análise do catálogo. Idempotente pela chave única (analise,
 * número): repetir não duplica nem apaga o resultado de consultas já feitas. O número vira a forma
 * com máscara (`numeroCnjCanonico`); o que não for CNJ fica com o texto original e `numero_invalido`;
 * CNJ com dígito verificador errado (erro de digitação no edital) fica com a máscara e
 * `numero_invalido` (pedido #75: a ficha diz "número inválido", não "não encontrado").
 * Lança se a análise não for do catálogo. Devolve todos os processos da análise.
 */
export async function registrarProcessosCitados(
  d1: D1Database,
  analiseId: string,
  processos: ProcessoCitado[],
): Promise<ProcessoCitadoConsultado[]> {
  if (!(await analiseDoCatalogo(d1, analiseId))) {
    throw new Error('registrarProcessosCitados: análise inexistente ou não é do catálogo')
  }
  const porNumero = new Map<string, typeof processoCitado.$inferInsert>()
  for (const processo of processos) {
    const texto = processo.numero.trim()
    if (!texto) continue
    const canonico = numeroCnjCanonico(texto)
    const numeroCnj = canonico ?? texto
    if (porNumero.has(numeroCnj)) continue
    porNumero.set(numeroCnj, {
      id: novoId('pcs'),
      analiseId,
      numeroCnj,
      descricao: processo.descricao.trim() || null,
      situacao: canonico && numeroCnjValido(canonico) ? 'pendente' : 'numero_invalido',
    })
  }
  const linhas = [...porNumero.values()]
  const catalogo = global(d1)
  for (let i = 0; i < linhas.length; i += PROCESSOS_POR_INSTRUCAO) {
    await catalogo
      .inserir(processoCitado, linhas.slice(i, i + PROCESSOS_POR_INSTRUCAO))
      .onConflictDoNothing()
  }
  return processosDaAnalise(d1, analiseId)
}

/** Processos de uma análise do catálogo, por número. Análise de upload → lista vazia. */
export async function processosDaAnalise(
  d1: D1Database,
  analiseId: string,
): Promise<ProcessoCitadoConsultado[]> {
  if (!(await analiseDoCatalogo(d1, analiseId))) return []
  const linhas = await global(d1)
    .selecionar(processoCitado, eq(processoCitado.analiseId, analiseId))
    .orderBy(asc(processoCitado.numeroCnj))
  return linhas.map(consultado)
}

/** Processos da análise vigente do imóvel (`imovel.analise_id`), para a ficha (I2). */
export async function processosDoImovel(
  d1: D1Database,
  imovelId: string,
): Promise<ProcessoCitadoConsultado[]> {
  const linha = await global(d1).primeiro(imovel, eq(imovel.id, imovelId))
  if (!linha?.analiseId) return []
  return processosDaAnalise(d1, linha.analiseId)
}

/**
 * Os processos da análise que precisam de consulta agora: `pendente`, `tribunal_indisponivel` (a
 * última tentativa falhou) ou respondidos há mais de `DIAS_PARA_REVALIDAR_PROCESSO` dias.
 */
export async function processosAConsultar(
  d1: D1Database,
  analiseId: string,
  agora: Date = new Date(),
): Promise<ProcessoCitadoConsultado[]> {
  const vencido = new Date(agora.getTime() - DIAS_PARA_REVALIDAR_PROCESSO * DIA_MS).toISOString()
  const linhas = await global(d1)
    .selecionar(
      processoCitado,
      and(
        eq(processoCitado.analiseId, analiseId),
        or(
          inArray(processoCitado.situacao, ['pendente', 'tribunal_indisponivel']),
          and(
            inArray(processoCitado.situacao, ['encontrado', 'nao_encontrado']),
            or(isNull(processoCitado.tentadoEm), lt(processoCitado.tentadoEm, vencido)),
          ),
        ),
      ),
    )
    .orderBy(asc(processoCitado.numeroCnj))
  return linhas.map(consultado)
}

/**
 * Grava o resultado de uma consulta ao DataJud (validado por `consultaDatajudSchema`):
 * - `encontrado`: classe, último movimento e data; `consultado_em` = `tentado_em` = agora;
 * - `nao_encontrado`: limpa classe e movimento; `consultado_em` = `tentado_em` = agora;
 * - `tribunal_indisponivel`: só `situacao`, `tentado_em` (e o tribunal, se veio). Classe, movimento
 *   e `consultado_em` da última consulta boa ficam (tribunal fora do ar ≠ processo inexistente).
 * Processo `numero_invalido` não muda. Devolve a linha gravada ou `null` se não existir.
 */
export async function gravarConsultaDatajud(
  d1: D1Database,
  processoId: string,
  consulta: ConsultaDatajud,
  agora: Date = new Date(),
): Promise<ProcessoCitadoConsultado | null> {
  const valida = consultaDatajudSchema.parse(consulta)
  const quando = agora.toISOString()
  const valores =
    valida.situacao === 'encontrado'
      ? {
          situacao: valida.situacao,
          tribunal: valida.tribunal,
          classe: valida.classe,
          ultimoMovimento: valida.ultimoMovimento,
          ultimoMovimentoEm: valida.ultimoMovimentoEm,
          consultadoEm: quando,
          tentadoEm: quando,
        }
      : valida.situacao === 'nao_encontrado'
        ? {
            situacao: valida.situacao,
            tribunal: valida.tribunal,
            classe: null,
            ultimoMovimento: null,
            ultimoMovimentoEm: null,
            consultadoEm: quando,
            tentadoEm: quando,
          }
        : {
            situacao: valida.situacao,
            ...(valida.tribunal ? { tribunal: valida.tribunal } : {}),
            tentadoEm: quando,
          }
  const catalogo = global(d1)
  await catalogo.atualizar(
    processoCitado,
    valores,
    and(eq(processoCitado.id, processoId), ne(processoCitado.situacao, 'numero_invalido'))!,
  )
  const linha = await catalogo.primeiro(processoCitado, eq(processoCitado.id, processoId))
  return linha ? consultado(linha) : null
}

/**
 * Imóveis ativos cuja análise vigente tem processo a consultar de novo (pendente, tribunal fora do
 * ar ou resposta com mais de 7 dias), para a rotina diária enfileirar `enriquecer`. Sem repetição,
 * por id do imóvel.
 */
export async function imoveisComProcessosParaRevalidar(
  d1: D1Database,
  agora: Date = new Date(),
  limite = 500,
): Promise<string[]> {
  const vencido = new Date(agora.getTime() - DIAS_PARA_REVALIDAR_PROCESSO * DIA_MS).toISOString()
  const linhas = await abrirBanco(d1)
    .selectDistinct({ id: imovel.id })
    .from(processoCitado)
    .innerJoin(imovel, eq(imovel.analiseId, processoCitado.analiseId))
    .innerJoin(analise, and(eq(analise.id, processoCitado.analiseId), isNull(analise.usuarioId)))
    .where(
      and(
        eq(imovel.status, 'ativo'),
        or(
          inArray(processoCitado.situacao, ['pendente', 'tribunal_indisponivel']),
          and(
            inArray(processoCitado.situacao, ['encontrado', 'nao_encontrado']),
            or(isNull(processoCitado.tentadoEm), lt(processoCitado.tentadoEm, vencido)),
          ),
        ),
      ),
    )
    .orderBy(asc(imovel.id))
    .limit(limite)
  return linhas.map((linha) => linha.id)
}
