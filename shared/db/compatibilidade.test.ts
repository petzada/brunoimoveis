// Gravação de compatibilidades pelo motor: transição do resultado e escrita só quando muda
// (notificacoes.md §1).
import { describe, expect, it } from 'vitest'
import { novoId } from '../contratos/ids'
import type { ResultadoFinanceiro } from '../contratos/regras'
import { doUsuario, entreUsuarios, global } from './dono'
import { imovel, perfilFinanceiro } from './schema'
import { bancoDeTeste, criarUsuarioDeTeste } from './testes/isolamento'

const financeiro = (custo: number): ResultadoFinanceiro => ({
  itens: [],
  custoAquisicaoCentavos: custo,
  custoTotalCentavos: custo,
  dinheiroNecessarioCentavos: custo,
  avisos: [],
})

async function preparar() {
  const d1 = bancoDeTeste()
  const usuarioId = await criarUsuarioDeTeste(d1)
  const imovelId = novoId('imv')
  await global(d1).inserir(imovel, {
    id: imovelId,
    fonteId: 'caixa',
    chaveFonte: imovelId,
    modalidade: 'venda_online',
    uf: 'SP',
    cidade: 'São Paulo',
    tipo: 'apartamento',
    linkOficial: 'https://exemplo.invalid/imovel',
  })
  const perfilId = novoId('prf')
  await doUsuario(d1, usuarioId).inserir(perfilFinanceiro, {
    id: perfilId,
    nome: 'Perfil sintético',
    dadosCifrados: 'cifrado-sintetico',
    objetivo: 'revender',
    cidades: [{ uf: 'SP', cidade: 'São Paulo' }],
    tipos: ['apartamento'],
    margemAlvo: 0.2,
  })
  const motor = entreUsuarios(d1, 'teste: job de compatibilidade')
  const gravar = (
    resultado: 'cabe' | 'apertado' | 'nao_cabe',
    nota: number,
    calculadaEm: string,
    custo = 1,
    soSeMudou = false,
  ) =>
    motor.gravarCompatibilidades(
      [
        {
          perfilId,
          imovelId,
          resultado,
          nota,
          motivos: [],
          financeiro: financeiro(custo),
          calculadaEm,
        },
      ],
      { soSeMudou },
    )
  const ler = async () => (await doUsuario(d1, usuarioId).compatibilidades())[0]!
  return { gravar, ler }
}

describe('gravarCompatibilidades', () => {
  it('guarda o resultado anterior e quando mudou', async () => {
    const { gravar, ler } = await preparar()
    await gravar('nao_cabe', 20, '2026-12-12T10:00:00.000Z')
    expect(await ler()).toMatchObject({
      resultado: 'nao_cabe',
      resultadoAnterior: null,
      resultadoMudouEm: '2026-12-12T10:00:00.000Z',
    })

    // Mesmo resultado, nota nova: não é transição.
    await gravar('nao_cabe', 25, '2026-12-12T11:00:00.000Z')
    expect(await ler()).toMatchObject({
      nota: 25,
      resultadoAnterior: null,
      resultadoMudouEm: '2026-12-12T10:00:00.000Z',
    })

    await gravar('cabe', 80, '2026-12-12T12:00:00.000Z')
    expect(await ler()).toMatchObject({
      resultado: 'cabe',
      resultadoAnterior: 'nao_cabe',
      resultadoMudouEm: '2026-12-12T12:00:00.000Z',
      calculadaEm: '2026-12-12T12:00:00.000Z',
    })
  })

  it('com soSeMudou, não reescreve quando resultado e nota são os mesmos', async () => {
    const { gravar, ler } = await preparar()
    await gravar('cabe', 80, '2026-12-12T10:00:00.000Z', 100)
    await gravar('cabe', 80, '2026-12-12T11:00:00.000Z', 200, true)
    expect(await ler()).toMatchObject({
      calculadaEm: '2026-12-12T10:00:00.000Z',
      financeiro: { custoTotalCentavos: 100 },
    })

    await gravar('apertado', 60, '2026-12-12T12:00:00.000Z', 300, true)
    expect(await ler()).toMatchObject({
      resultado: 'apertado',
      resultadoAnterior: 'cabe',
      calculadaEm: '2026-12-12T12:00:00.000Z',
      financeiro: { custoTotalCentavos: 300 },
    })
  })
})
