// `pnpm test:local` (pedido #45, refeito em 14/12/2026): o catálogo real da Caixa (CSV em
// `.dados-locais/caixa/`, D38: fora do git) contra o perfil de R$ 50 mil (revender, São Paulo,
// apartamento), com as premissas decididas em 14/12/2026. Sem edital nem dado de mercado: o valor de
// mercado é a avaliação, como no #45. Só conta e imprime; sem o arquivo, é pulado.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ImovelBruto } from '../contratos/dominio'
import type { Imovel, PerfilFinanceiro } from '../contratos/regras'
import { decodificarCsv, lerCsvCaixa, normalizarLinhaCaixa } from '../coleta/caixa'
import { normalizarImovel } from '../coleta/normalizacao'
import { avaliarCompatibilidade } from './index'
import { fazerEntrada } from './testes/fabricas'

const pasta = join(process.env.DADOS_LOCAIS ?? '.dados-locais', 'caixa')
const arquivo = join(pasta, 'Lista_imoveis_SP.2026-12-12.csv')
const temArquivo = existsSync(arquivo)

function apartamentosDaCapital(): Imovel[] {
  const csv = lerCsvCaixa(decodificarCsv(readFileSync(arquivo)))
  const brutos = csv.linhas
    .map((linha) => normalizarLinhaCaixa(linha, 'SP'))
    .flatMap((r) => (r.ok ? [r.imovel as ImovelBruto] : []))
  return brutos
    .map((bruto, i) => ({ bruto, dados: normalizarImovel(bruto), i }))
    .filter(
      ({ dados }) => dados.tipo === 'apartamento' && /^S[AÃ]O PAULO$/i.test(dados.cidade.trim()),
    )
    .map(({ dados, i }) => ({
      id: `imv_${i}`,
      fonte: 'caixa',
      modalidade: dados.modalidade,
      natureza: dados.natureza,
      status: 'ativo',
      uf: 'SP',
      cidade: dados.cidade,
      bairro: dados.bairro ?? undefined,
      tipo: 'apartamento',
      areaPrivativaM2: dados.areaPrivativaM2 ?? undefined,
      areaTotalM2: dados.areaTotalM2 ?? undefined,
      quartos: dados.quartos ?? undefined,
      precoCentavos: dados.precoCentavos ?? undefined,
      avaliacaoCentavos: dados.avaliacaoCentavos ?? undefined,
      aceitaFinanciamento: dados.aceitaFinanciamento ?? undefined,
    }))
}

describe.skipIf(!temArquivo)('perfil de R$ 50 mil contra o CSV real (#45)', () => {
  it('conta Cabe, Apertado e Não cabe', () => {
    const imoveis = apartamentosDaCapital()
    expect(imoveis.length).toBeGreaterThan(500)
    for (const dinheiro of [5_000_000, 10_000_000, 15_000_000]) {
      const perfil: Partial<PerfilFinanceiro> = {
        objetivo: 'revender',
        dinheiroDisponivelCentavos: dinheiro,
        tipos: ['apartamento'],
        cidades: [{ uf: 'SP', cidade: 'São Paulo' }],
      }
      const contagem = { cabe: 0, apertado: 0, nao_cabe: 0 }
      let comLanceMaximo = 0
      let menor = Number.POSITIVE_INFINITY
      for (const imovel of imoveis) {
        const c = avaliarCompatibilidade(fazerEntrada({ imovel, perfil }))
        contagem[c.resultado]++
        if (c.financeiro.lanceMaximoCentavos !== undefined) comLanceMaximo++
        menor = Math.min(menor, c.financeiro.dinheiroNecessarioCentavos)
      }
      console.info(
        `[test:local] R$ ${dinheiro / 100}: ${imoveis.length} apartamentos; cabe ${contagem.cabe}, apertado ${contagem.apertado}, não cabe ${contagem.nao_cabe}; lance máximo em ${comLanceMaximo}; o mais barato pede R$ ${Math.round(menor / 100)}`,
      )
    }
  })
})
