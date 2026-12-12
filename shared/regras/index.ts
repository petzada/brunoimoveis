// Frente C (regras.md). Stub do T0 com as assinaturas de contratos.md §3: a frente C troca os corpos
// sem mudar as assinaturas. Funções puras: nada de banco, rede ou relógio (a hora vem em `agora`).
import type { Compatibilidade, EntradaRegras, ResultadoFinanceiro } from '../contratos/regras'

export function calcularFinanceiro(_e: EntradaRegras): ResultadoFinanceiro {
  throw new Error('não implementado')
}

export function avaliarCompatibilidade(_e: EntradaRegras): Compatibilidade {
  throw new Error('não implementado')
}

export function lanceMaximo(_e: EntradaRegras): { lanceCentavos: number | null; motivo?: string } {
  throw new Error('não implementado')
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
