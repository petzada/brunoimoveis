// Frente C (regras.md): funções puras e determinísticas com as assinaturas de contratos.md §3.
// Nada de banco, rede ou relógio (a hora vem em `agora`). Valores em centavos; frações como 0.05.
import type { Compatibilidade, EntradaRegras, ResultadoFinanceiro } from '../contratos/regras'
import { avaliar } from './compatibilidade'
import { calcular } from './financeiro'
import { buscarLanceMaximo } from './lance-maximo'

/** Custos de aquisição e posse, dinheiro necessário, retorno e lance máximo (regras.md §2–§7). */
export function calcularFinanceiro(e: EntradaRegras): ResultadoFinanceiro {
  const base = calcular(e)
  const lance = buscarLanceMaximo(e, base)
  if (lance.lanceCentavos !== null) {
    return { ...base.resultado, lanceMaximoCentavos: lance.lanceCentavos }
  }
  return lance.motivo ? { ...base.resultado, lanceMaximoMotivo: lance.motivo } : base.resultado
}

/** Cabe/Apertado/Não cabe, nota 0–100 e motivos (regras.md §8). */
export function avaliarCompatibilidade(e: EntradaRegras): Compatibilidade {
  return avaliar(e)
}

/** Maior lance (passo de R$ 100) que ainda atinge a margem ou o rendimento-alvo (regras.md §7). */
export function lanceMaximo(e: EntradaRegras): { lanceCentavos: number | null; motivo?: string } {
  return buscarLanceMaximo(e)
}

/** Hash FNV-1a de 32 bits: estável entre execuções, sem depender de crypto. */
function hash(texto: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/**
 * Compatibilidade FALSA e determinística, só para testes de outras frentes (H1, I2) enquanto a
 * frente C não entrega. Mesma entrada → mesmo resultado; a nota sai do par perfil × imóvel e o
 * custo é o preço do imóvel. Nunca use em produção.
 */
export function avaliarCompatibilidadeFalsa(e: EntradaRegras): Compatibilidade {
  const nota = hash(`${e.perfil.id}:${e.imovel.id}`) % 101
  const resultado = nota >= 70 ? 'cabe' : nota >= 40 ? 'apertado' : 'nao_cabe'
  const preco = e.imovel.precoCentavos ?? 0
  const financeiro: ResultadoFinanceiro = {
    itens: [
      {
        chave: 'lance',
        rotulo: 'Lance',
        valorCentavos: preco,
        origem: 'csv',
        momento: 'aquisicao',
      },
    ],
    custoAquisicaoCentavos: preco,
    custoTotalCentavos: preco,
    dinheiroNecessarioCentavos: preco,
    avisos: ['compatibilidade falsa (stub do T0)'],
  }
  return {
    perfilId: e.perfil.id,
    imovelId: e.imovel.id,
    resultado,
    nota,
    motivos: [{ codigo: 'stub', texto: 'Resultado de teste, sem regra de verdade', peso: 0 }],
    financeiro,
    calculadaEm: e.agora.toISOString(),
  }
}
