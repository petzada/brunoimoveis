// Aluguel por m² do Índice FipeZAP (D32; mercado.md §2). Função pura sobre as abas da série
// histórica (`fipezap-serieshistoricas.xlsx`, convertida em CSV por `ferramentas/itbi/xlsx_para_csv.py`):
// uma aba por cidade, com Venda e Locação residenciais lado a lado e, em cada uma, Número-índice,
// variações e "Preço médio (R$/m²)" em Total, 1D, 2D, 3D e 4D (dormitórios).
//
// Pega o R$/m² de locação do mês mais recente com valor (Total → `TODOS_OS_DORMITORIOS`; 1D a 4D →
// 1 a 4). A série não pode ser redistribuída: só o número usado vai para o banco, com o mês para o
// crédito "Fonte: Índice FipeZAP (mês/ano)".
import type { Uf } from '../contratos/dominio'
import { chaveDeLugar, TODOS_OS_DORMITORIOS, type AluguelM2 } from '../contratos/mercado'

/** UF de cada cidade do FipeZAP (pela grafia da aba, em `chaveDeLugar`). */
export const UF_DAS_CIDADES_FIPEZAP: Record<string, Uf> = {
  'SAO PAULO': 'SP',
  BARUERI: 'SP',
  CAMPINAS: 'SP',
  DIADEMA: 'SP',
  GUARUJA: 'SP',
  GUARULHOS: 'SP',
  OSASCO: 'SP',
  'PRAIA GRANDE': 'SP',
  'RIBEIRAO PRETO': 'SP',
  'SANTO ANDRE': 'SP',
  SANTOS: 'SP',
  'SAO BERNARDO DO CAMPO': 'SP',
  'SAO CAETANO DO SUL': 'SP',
  'SAO JOSE DO RIO PRETO': 'SP',
  'SAO JOSE DOS CAMPOS': 'SP',
  'SAO VICENTE': 'SP',
  'RIO DE JANEIRO': 'RJ',
  NITEROI: 'RJ',
  'BELO HORIZONTE': 'MG',
  BETIM: 'MG',
  CONTAGEM: 'MG',
  'PORTO ALEGRE': 'RS',
  CANOAS: 'RS',
  'CAXIAS DO SUL': 'RS',
  'NOVO HAMBURGO': 'RS',
  PELOTAS: 'RS',
  'SANTA MARIA': 'RS',
  'SAO LEOPOLDO': 'RS',
  CURITIBA: 'PR',
  LONDRINA: 'PR',
  'SAO JOSE DOS PINHAIS': 'PR',
  FLORIANOPOLIS: 'SC',
  'BALNEARIO CAMBORIU': 'SC',
  BLUMENAU: 'SC',
  ITAJAI: 'SC',
  ITAPEMA: 'SC',
  JOINVILLE: 'SC',
  'SAO JOSE': 'SC',
  VITORIA: 'ES',
  'VILA VELHA': 'ES',
  BRASILIA: 'DF',
  GOIANIA: 'GO',
  'CAMPO GRANDE': 'MS',
  CUIABA: 'MT',
  ARACAJU: 'SE',
  FORTALEZA: 'CE',
  'JOAO PESSOA': 'PB',
  MACEIO: 'AL',
  NATAL: 'RN',
  RECIFE: 'PE',
  SALVADOR: 'BA',
  'SAO LUIS': 'MA',
  TERESINA: 'PI',
  'JABOATAO DOS GUARARAPES': 'PE',
  BELEM: 'PA',
  MANAUS: 'AM',
}

const SUBCOLUNAS: Record<string, number> = {
  TOTAL: TODOS_OS_DORMITORIOS,
  '1D': 1,
  '2D': 2,
  '3D': 3,
  '4D': 4,
}

function numero(texto: string | undefined): number | null {
  if (!texto) return null
  const valor = Number(texto.trim())
  return Number.isFinite(valor) && valor > 0 ? valor : null
}

/** Repete o último rótulo não vazio para a direita (células mescladas viram vazias no CSV). */
function preencher(linha: string[] | undefined, largura: number): string[] {
  const saida: string[] = []
  let atual = ''
  for (let i = 0; i < largura; i++) {
    const valor = chaveDeLugar(linha?.[i] ?? '')
    if (valor) atual = valor
    saida.push(atual)
  }
  return saida
}

/**
 * Aluguel por m² de uma aba de cidade. `null` se a aba não tiver o bloco de Locação (ex.: "Resumo",
 * "Índice FipeZAP") ou a cidade não estiver na tabela de UFs.
 */
export function aluguelDaAba(nomeDaAba: string, linhas: string[][]): AluguelM2[] | null {
  const municipio = chaveDeLugar(nomeDaAba)
  const uf = UF_DAS_CIDADES_FIPEZAP[municipio]
  if (!uf) return null
  const cabecalho = linhas.findIndex((linha) => linha.some((celula) => chaveDeLugar(celula) === 'DATA'))
  if (cabecalho < 2) return null
  const largura = Math.max(...linhas.slice(0, cabecalho + 1).map((linha) => linha.length))
  const colunaData = linhas[cabecalho]!.findIndex((celula) => chaveDeLugar(celula) === 'DATA')
  const acima = linhas.slice(0, cabecalho)
  // Linhas de rótulos acima do cabeçalho: categoria (residencial/comercial), segmento (venda/locação,
  // às vezes "Preços de locação") e medida (número-índice, variações, preço médio).
  const categorias = preencher(
    acima.find((linha) => linha.some((c) => chaveDeLugar(c).includes('RESIDENCIA'))),
    largura,
  )
  const segmentos = preencher(
    acima.find((linha) => linha.some((c) => chaveDeLugar(c).includes('LOCACAO'))),
    largura,
  )
  const medidas = preencher(linhas[cabecalho - 1], largura)
  const colunas: { coluna: number; dormitorios: number }[] = []
  linhas[cabecalho]!.forEach((celula, coluna) => {
    const dormitorios = SUBCOLUNAS[chaveDeLugar(celula)]
    if (
      dormitorios !== undefined &&
      categorias[coluna]?.includes('RESIDENCIA') &&
      segmentos[coluna]?.includes('LOCACAO') &&
      medidas[coluna]?.startsWith('PRECO MEDIO') &&
      !colunas.some((outra) => outra.dormitorios === dormitorios)
    ) {
      colunas.push({ coluna, dormitorios })
    }
  })
  const total = colunas.find((c) => c.dormitorios === TODOS_OS_DORMITORIOS)
  if (!total) return null

  // Mês mais recente com o preço médio total de locação.
  let melhor: { referencia: string; linha: string[] } | null = null
  for (const linha of linhas.slice(cabecalho + 1)) {
    const data = (linha[colunaData] ?? '').trim().match(/^(\d{4}-\d{2})/)?.[1]
    if (!data || numero(linha[total.coluna]) === null) continue
    if (!melhor || data > melhor.referencia) melhor = { referencia: data, linha }
  }
  if (!melhor) return null
  const { referencia, linha } = melhor
  return colunas.flatMap(({ coluna, dormitorios }) => {
    const valor = numero(linha[coluna])
    return valor === null
      ? []
      : [{ municipio, uf, dormitorios, centavosM2: Math.round(valor * 100), referencia }]
  })
}
