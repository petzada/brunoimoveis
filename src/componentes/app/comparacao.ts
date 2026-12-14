// Linhas da tabela de /comparar (mockup aprovado fatia4, C1 a C3 e desktop): o que se compara, uma
// célula por imóvel e o melhor de cada linha marcado (verde + "✓", nunca só a cor). Encerrado não
// entra no "melhor". Função pura, testada em comparacao.test.ts.
import type { ItemDaComparacao } from '@shared/contratos/favoritos'
import type { PerfilFinanceiro } from '@shared/contratos/regras'
import { area, etapaDoLeilao, moeda, moedaCurta, porcentagem, textoDaEtapa } from './formato'

export interface CelulaDaComparacao {
  texto: string
  melhor: boolean
}

export interface LinhaDaComparacao {
  rotulo: string
  /** Rótulo mais longo do desktop (o mockup usa "Você precisa ter" lá e "Precisa ter" no celular). */
  rotuloLongo: string
  celulas: CelulaDaComparacao[]
}

type Sentido = 'menor' | 'maior' | null

function marcar(
  itens: ItemDaComparacao[],
  valores: (number | null)[],
  sentido: Sentido,
): boolean[] {
  if (!sentido) return valores.map(() => false)
  const validos = valores
    .map((v, i) => (v === null || itens[i]!.imovel.status !== 'ativo' ? null : v))
    .filter((v): v is number => v !== null)
  // Só há "melhor" quando há o que comparar (2 ou mais valores e algum diferente).
  if (validos.length < 2 || validos.every((v) => v === validos[0])) return valores.map(() => false)
  const alvo = sentido === 'menor' ? Math.min(...validos) : Math.max(...validos)
  return valores.map((v, i) => v === alvo && itens[i]!.imovel.status === 'ativo')
}

function linha(
  rotulo: string,
  rotuloLongo: string,
  itens: ItemDaComparacao[],
  valor: (item: ItemDaComparacao) => number | null,
  texto: (item: ItemDaComparacao, valor: number | null) => string,
  sentido: Sentido,
): LinhaDaComparacao {
  const valores = itens.map(valor)
  const melhores = marcar(itens, valores, sentido)
  return {
    rotulo,
    rotuloLongo,
    celulas: itens.map((item, i) => ({
      texto: (melhores[i] ? '✓ ' : '') + texto(item, valores[i]!),
      melhor: melhores[i]!,
    })),
  }
}

const riscosAltos = (item: ItemDaComparacao) =>
  item.analise ? item.analise.riscos.filter((r) => r.nivel === 'alto') : null

const naoVerificados = (item: ItemDaComparacao) =>
  item.analise
    ? Object.values(item.analise.campos).filter(
        (c) => (c as { status?: string } | null)?.status === 'nao_verificado',
      ).length
    : null

export function linhasDaComparacao(
  itens: ItemDaComparacao[],
  objetivo: PerfilFinanceiro['objetivo'],
  agora: Date,
  curto = false,
): LinhaDaComparacao[] {
  const dinheiro = (c: number) => (curto ? moedaCurta(c) : moeda(c))
  const sem = '—'
  const linhas: LinhaDaComparacao[] = [
    linha(
      'Precisa ter',
      'Você precisa ter',
      itens,
      (i) => i.compatibilidade?.financeiro.dinheiroNecessarioCentavos ?? null,
      (_i, v) => (v === null ? sem : dinheiro(v)),
      'menor',
    ),
    linha(
      'Custo total',
      'Custo total estimado',
      itens,
      (i) => i.compatibilidade?.financeiro.custoTotalCentavos ?? null,
      (_i, v) => (v === null ? sem : dinheiro(v)),
      'menor',
    ),
  ]
  if (objetivo === 'revender') {
    linhas.push(
      linha(
        'Margem',
        'Margem estimada',
        itens,
        (i) => i.compatibilidade?.financeiro.margemLiquida ?? null,
        (_i, v) => (v === null ? sem : porcentagem(v)),
        'maior',
      ),
    )
  } else if (objetivo === 'alugar') {
    linhas.push(
      linha(
        'Retorno',
        'Retorno ao ano',
        itens,
        (i) => i.compatibilidade?.financeiro.yieldLiquidoAnual ?? null,
        (_i, v) => (v === null ? sem : porcentagem(v, 1)),
        'maior',
      ),
    )
  } else {
    linhas.push(
      linha(
        'Economia',
        'Economia sobre o mercado',
        itens,
        (i) => i.compatibilidade?.financeiro.economiaCentavos ?? null,
        (_i, v) => (v === null ? sem : dinheiro(v)),
        'maior',
      ),
    )
  }
  linhas.push(
    linha(
      'Lance máximo',
      objetivo === 'revender' ? 'Lance máximo p/ sua margem' : 'Lance máximo até o mercado',
      itens,
      (i) =>
        i.imovel.status === 'ativo'
          ? (i.compatibilidade?.financeiro.lanceMaximoCentavos ?? null)
          : null,
      (_i, v) => (v === null ? sem : dinheiro(v)),
      null,
    ),
    linha(
      'Riscos altos',
      'Riscos altos',
      itens,
      (i) => riscosAltos(i)?.length ?? null,
      (i, v) => {
        if (v === null) return 'edital não lido'
        if (v === 0) return 'nenhum'
        const primeiro = riscosAltos(i)![0]!.titulo.toLowerCase()
        return `${v} · ${primeiro}`
      },
      'menor',
    ),
    linha(
      'Não verificados',
      'Campos não verificados',
      itens,
      naoVerificados,
      (_i, v) => (v === null ? sem : String(v)),
      'menor',
    ),
    linha(
      'Área',
      'Área · R$/m² do lance',
      itens,
      (i) => i.imovel.areaPrivativaM2 ?? i.imovel.areaTotalM2 ?? null,
      (i, v) => {
        if (v === null) return sem
        const preco = i.imovel.precoCentavos
        return curto || !preco ? area(v) : `${area(v)} · ${moeda(Math.round(preco / v))}`
      },
      null,
    ),
    linha(
      'Data',
      'Modalidade · data',
      itens,
      () => null,
      (i) => {
        if (i.imovel.status !== 'ativo') return 'encerrado'
        return textoDaEtapa(etapaDoLeilao(i.imovel, agora))
      },
      null,
    ),
    linha(
      'Financiamento',
      'Aceita financiamento',
      itens,
      () => null,
      (i) =>
        i.imovel.aceitaFinanciamento === undefined
          ? sem
          : i.imovel.aceitaFinanciamento
            ? 'sim'
            : 'não',
      null,
    ),
  )
  return linhas
}
