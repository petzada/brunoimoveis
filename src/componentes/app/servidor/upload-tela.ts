// Telas do edital enviado (F8; mockup aprovado fatia4-pergunte-upload-comparar, U1 a U5 e A1):
// /analisar lista as análises do usuário e a cota; /analises/[id] mostra as etapas enquanto lê e,
// pronta, a ficha do edital (números do perfil ativo, riscos, documentos e Pergunte). Tudo pela
// camada com dono: o que a pessoa envia, só ela vê.
//
// A ficha do upload não tem linha em `imovel`: os números saem das regras com um imóvel montado do
// próprio edital (lance mínimo da praça em curso como preço, avaliação do edital como valor de
// venda, sem dado de mercado). O tipo do imóvel não é um campo do contrato da análise: fica `outro`,
// e a tela avisa que a conta usa a avaliação do edital.
import 'server-only'
import { and, eq, isNull } from 'drizzle-orm'
import type { Analise } from '@shared/contratos/analise'
import type { CotaDoRecurso } from '@shared/contratos/respostas'
import type { Imovel, PerfilFinanceiro, ResultadoFinanceiro } from '@shared/contratos/regras'
import type { ResumoDoUpload, SituacaoDoUpload } from '@shared/contratos/upload'
import { situacaoDaCota } from '@shared/cotas'
import { sha256sEmUso, apagarUploads } from '@shared/db/manutencao'
import { doUsuario } from '@shared/db/dono'
import { carregarPremissas } from '@shared/db/premissas'
import { analise, documento } from '@shared/db/schema'
import { situacaoDoUpload, uploadsDoUsuario } from '@shared/db/uploads'
import { avaliarCompatibilidade, lanceMaximo } from '@shared/regras'
import { carregarLeituraDoUpload, type LeituraDaFicha } from './leitura'
import { naoEncontrado, type SessaoDoApp } from './http'

export interface AnalisesDoUsuario {
  itens: ResumoDoUpload[]
  cota: CotaDoRecurso
}

export async function analisesDoUsuario(
  sessao: SessaoDoApp,
  agora: Date = new Date(),
): Promise<AnalisesDoUsuario> {
  const { DB } = sessao.ambiente
  const [itens, cota] = await Promise.all([
    uploadsDoUsuario(DB, sessao.usuarioId),
    situacaoDaCota(DB, sessao.usuarioId, 'upload', agora),
  ])
  return { itens, cota: { limite: cota.limite, usados: cota.usados, restantes: cota.restantes } }
}

export interface CalculoDoUpload {
  resultado: 'cabe' | 'apertado' | 'nao_cabe'
  financeiro: ResultadoFinanceiro
  lanceMaximoCentavos: number | null
  /** O lance usado na conta e de qual praça. */
  lance: { centavos: number; praca: 1 | 2 }
}

export interface AnaliseEnviada {
  situacao: SituacaoDoUpload
  leitura: LeituraDaFicha | null
  calculo: CalculoDoUpload | null
}

function valor<T>(analise: Analise, chave: keyof Analise['campos']): T | null {
  const campo = analise.campos[chave]
  if (!campo || campo.valor === null || campo.status === 'nao_verificado') return null
  return campo.valor as T
}

/** O imóvel que as regras recebem, montado só com o que o edital diz. `null` sem lance mínimo. */
export function imovelDoEdital(
  analise: Analise,
  perfil: PerfilFinanceiro,
  agora: Date,
): { imovel: Imovel; praca: 1 | 2 } | null {
  const lance1 = valor<number>(analise, 'lance_minimo_1')
  const lance2 = valor<number>(analise, 'lance_minimo_2')
  const data1 = valor<string>(analise, 'data_leilao_1')
  const primeiraJaFoi = data1 !== null && new Date(data1).getTime() < agora.getTime()
  const praca: 1 | 2 = lance2 !== null && (primeiraJaFoi || lance1 === null) ? 2 : 1
  const preco = praca === 2 ? lance2 : lance1
  if (!preco) return null
  const cidade = perfil.cidades[0]
  const financiamento = valor<string>(analise, 'aceita_financiamento')
  const natureza = valor<string>(analise, 'natureza')
  const area = valor<number>(analise, 'area_privativa_m2')
  const areaTotal = valor<number>(analise, 'area_total_m2')
  const avaliacao = valor<number>(analise, 'valor_avaliacao')
  const data2 = valor<string>(analise, 'data_leilao_2')
  const imovel: Imovel = {
    id: `upload:${analise.id}`,
    fonte: 'upload',
    modalidade: valor<Imovel['modalidade']>(analise, 'modalidade') ?? 'outra',
    natureza: natureza === 'judicial' || natureza === 'extrajudicial' ? natureza : 'desconhecida',
    status: 'ativo',
    uf: cidade?.uf ?? 'SP',
    cidade: cidade?.cidade ?? 'São Paulo',
    tipo: 'outro',
    precoCentavos: preco,
    ...(area ? { areaPrivativaM2: area } : {}),
    ...(areaTotal ? { areaTotalM2: areaTotal } : {}),
    ...(avaliacao ? { avaliacaoCentavos: avaliacao } : {}),
    ...(financiamento === 'sim' || financiamento === 'nao'
      ? { aceitaFinanciamento: financiamento === 'sim' }
      : {}),
    ...(data1 ? { dataLeilao1: data1 } : {}),
    ...(data2 ? { dataLeilao2: data2 } : {}),
  }
  return { imovel, praca }
}

export async function carregarAnaliseEnviada(
  sessao: SessaoDoApp,
  analiseId: string,
  perfil: PerfilFinanceiro | null,
  agora: Date = new Date(),
): Promise<AnaliseEnviada> {
  const { DB } = sessao.ambiente
  const situacao = await situacaoDoUpload(DB, sessao.usuarioId, analiseId)
  if (!situacao) throw naoEncontrado('Não encontramos essa análise.')
  if (situacao.etapa !== 'concluida' || !situacao.analise) {
    return { situacao, leitura: null, calculo: null }
  }
  const analise = situacao.analise
  const leitura = await carregarLeituraDoUpload(
    DB,
    sessao.usuarioId,
    {
      concluida: analise,
      concluidaEm: situacao.concluidaEm,
      emAndamento: null,
      ultimaFalhou: false,
    },
    situacao.documentos.map((doc) => doc.id),
  )

  let calculo: CalculoDoUpload | null = null
  const montado = perfil ? imovelDoEdital(analise, perfil, agora) : null
  if (perfil && montado) {
    try {
      const entrada = {
        imovel: montado.imovel,
        analise,
        perfil,
        premissas: await carregarPremissas(DB),
        mercado: {},
        ajustes: {},
        agora,
      }
      const atual = avaliarCompatibilidade(entrada)
      calculo = {
        resultado: atual.resultado,
        financeiro: atual.financeiro,
        lanceMaximoCentavos: lanceMaximo(entrada).lanceCentavos,
        lance: { centavos: montado.imovel.precoCentavos!, praca: montado.praca },
      }
    } catch (erro) {
      console.error('analise enviada: as regras não calcularam', {
        analiseId,
        erro: erro instanceof Error ? erro.message : String(erro),
      })
    }
  }
  return { situacao, leitura, calculo }
}

/**
 * "Apagar agora" (A1; operacao.md §4: "90 dias ou até o usuário apagar"): vence os documentos do
 * upload neste instante e apaga a análise, o chat (cascata) e os documentos, como a manutenção faz.
 * Os arquivos do R2 saem só se nenhum outro documento usa o mesmo conteúdo; o que sobrar (um texto
 * gravado por uma leitura que terminou depois) fica para a varredura de órfãos.
 */
export async function apagarAnaliseEnviada(
  sessao: SessaoDoApp,
  analiseId: string,
  agora: Date = new Date(),
): Promise<void> {
  const { DB, ARQUIVOS } = sessao.ambiente
  const situacao = await situacaoDoUpload(DB, sessao.usuarioId, analiseId)
  if (!situacao) throw naoEncontrado('Não encontramos essa análise.')
  const escopo = doUsuario(DB, sessao.usuarioId)
  const vencer = new Date(agora.getTime() - 1000)
  for (const doc of situacao.documentos) {
    await escopo.atualizar(
      documento,
      { apagarEm: vencer.toISOString() },
      and(eq(documento.id, doc.id), eq(documento.origem, 'upload')),
    )
  }
  const { documentos } = await apagarUploads(
    DB,
    situacao.documentos.map((doc) => ({ usuarioId: sessao.usuarioId, documentoId: doc.id })),
    agora,
  )
  // A análise sai mesmo sem documento (o documento já sumiu, ou nunca houve): sem isso a rota
  // responderia `apagada: true` com a análise ainda lá. Se a leitura estiver em andamento, o motor
  // confere que a análise existe antes de chamar a IA e descarta a mensagem.
  await escopo.apagar(analise, and(eq(analise.id, analiseId), isNull(analise.imovelId)))
  if (documentos.length === 0) return
  const emUso = await sha256sEmUso(
    DB,
    documentos.map((doc) => doc.sha256),
  )
  for (const doc of documentos) {
    if (emUso.has(doc.sha256)) continue
    await ARQUIVOS.delete([doc.r2Key, ...(doc.textoR2Key ? [doc.textoR2Key] : [])])
  }
}
