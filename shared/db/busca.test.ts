import { describe, expect, it } from 'vitest'
import { buscarPorTexto, consultaDeBusca, indexarNaBusca, tirarDaBusca } from './busca'
import { bancoDeTeste } from './testes/isolamento'

describe('busca textual (imovel_fts)', () => {
  it('monta a consulta FTS5 com prefixos e neutraliza operadores', () => {
    expect(consultaDeBusca('  Água   Branca ')).toBe('"Água"* "Branca"*')
    expect(consultaDeBusca('vila OR "mariana" -centro:1')).toBe(
      '"vila"* "OR"* "mariana"* "centro"* "1"*',
    )
    expect(consultaDeBusca(' -- ')).toBeNull()
  })

  it('indexa, troca, busca sem acento e remove', async () => {
    const d1 = bancoDeTeste()
    await indexarNaBusca(d1, [
      {
        imovelId: 'imv_a',
        endereco: 'Rua Exemplo, 10',
        bairro: 'Água Branca',
        cidade: 'São Paulo',
      },
      {
        imovelId: 'imv_b',
        endereco: 'Avenida Teste, 200',
        bairro: 'Mooca',
        cidade: 'São Paulo',
        descricao: 'Apartamento, 2 qto',
      },
    ])
    expect(await buscarPorTexto(d1, 'agua bran')).toEqual(['imv_a'])
    expect((await buscarPorTexto(d1, 'sao paulo')).sort()).toEqual(['imv_a', 'imv_b'])
    expect(await buscarPorTexto(d1, '')).toEqual([])

    // Reindexar troca a linha (não duplica).
    await indexarNaBusca(d1, [{ imovelId: 'imv_a', bairro: 'Lapa', cidade: 'São Paulo' }])
    expect(await buscarPorTexto(d1, 'agua')).toEqual([])
    expect(await buscarPorTexto(d1, 'lapa')).toEqual(['imv_a'])

    await tirarDaBusca(d1, ['imv_a'])
    expect(await buscarPorTexto(d1, 'sao paulo')).toEqual(['imv_b'])
  })
})
