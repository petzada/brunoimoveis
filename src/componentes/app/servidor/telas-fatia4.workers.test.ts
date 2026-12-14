// Telas da fatia 4 no servidor (fatia 7): favoritos com "o que mudou", o edital enviado (imóvel
// montado do edital e "Apagar agora") e o isolamento entre usuários. Dados sintéticos (D38).
import { env } from 'cloudflare:workers'
import { describe, expect, it, vi } from 'vitest'
import { chaveDoPdf } from '@shared/contratos/arquivos'
import { novoId } from '@shared/contratos/ids'
import { adicionarFavorito } from '@shared/db/favoritos'
import { global, doUsuario } from '@shared/db/dono'
import { analise, documento, imovelEvento } from '@shared/db/schema'
import { criarUsuarioDeTeste } from '@shared/db/testes/isolamento'
import { registrarUpload, situacaoDoUpload } from '@shared/db/uploads'
import { avaliarCompatibilidade } from '@shared/regras'
import { campo, fazerAnalise, fazerPerfil, premissasPadrao } from '@shared/regras/testes/fabricas'
import { eq } from 'drizzle-orm'
import { ErroDoApp } from './http'
import { criarPerfil } from './perfis'
import { criarImovel, ENTRADA_BASICA, gravarCompat, sessaoDe } from './testes/semear'

vi.mock('server-only', () => ({}))

const { carregarFavoritos, mudancasDesdeQueSalvou } = await import('./favoritos-tela')
const { apagarAnaliseEnviada, carregarAnaliseEnviada, imovelDoEdital } =
  await import('./upload-tela')

const d1 = env.DB

describe('mudancasDesdeQueSalvou', () => {
  it('resume queda de preço, 2º leilão e volta à oferta', () => {
    const mudancas = mudancasDesdeQueSalvou(
      [
        {
          tipo: 'preco',
          antes: { precoCentavos: 20_000_000 },
          depois: { precoCentavos: 19_000_000 },
          em: '2026-12-02T00:00:00Z',
        },
        {
          tipo: 'preco',
          antes: { precoCentavos: 19_000_000 },
          depois: { precoCentavos: 17_900_000 },
          em: '2026-12-05T00:00:00Z',
        },
        {
          tipo: 'praca',
          antes: { modalidade: 'leilao_1_praca', dataLeilao1: '2026-12-10', dataLeilao2: null },
          depois: {
            modalidade: 'leilao_1_praca',
            dataLeilao1: '2026-12-10',
            dataLeilao2: '2026-12-18T13:00:00Z',
          },
          em: '2026-12-11T00:00:00Z',
        },
      ],
      'cabe',
    )
    expect(mudancas.map((m) => m.texto)).toEqual([
      'Preço caiu R$ 21 mil · agora cabe',
      'Foi para o 2º leilão · 18/12',
    ])
  })

  it('sem evento, nada mudou', () => {
    expect(mudancasDesdeQueSalvou([], 'cabe')).toEqual([])
  })
})

describe('carregarFavoritos', () => {
  it('mostra os favoritos com o card do perfil, a mudança desde que salvou e o encerrado no fim', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'fav-tela')
    const outro = await criarUsuarioDeTeste(d1, 'fav-tela-outro')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const ativo = await criarImovel(d1, { precoCentavos: 17_900_000 })
    const encerrado = await criarImovel(d1, { status: 'encerrado' })
    const doOutro = await criarImovel(d1)
    await gravarCompat(d1, perfil.id, ativo, 'cabe', 4_600_000)
    const salvo = new Date('2026-12-01T00:00:00Z')
    await adicionarFavorito(d1, usuario, encerrado, { limite: null }, salvo)
    await adicionarFavorito(d1, usuario, ativo, { limite: null }, salvo)
    await adicionarFavorito(d1, outro, doOutro, { limite: null }, salvo)
    await global(d1).inserir(imovelEvento, {
      id: novoId('evt'),
      imovelId: ativo,
      tipo: 'preco',
      antes: { precoCentavos: 20_000_000 },
      depois: { precoCentavos: 17_900_000 },
      em: '2026-12-05T00:00:00.000Z',
    })
    // Evento de antes de salvar não conta.
    await global(d1).inserir(imovelEvento, {
      id: novoId('evt'),
      imovelId: ativo,
      tipo: 'praca',
      antes: { modalidade: 'leilao_1_praca', dataLeilao2: null },
      depois: { modalidade: 'leilao_1_praca', dataLeilao2: '2026-11-30T13:00:00Z' },
      em: '2026-11-20T00:00:00.000Z',
    })

    const tela = await carregarFavoritos(sessao, perfil, new Date('2026-12-14T12:00:00Z'))
    expect(tela.total).toBe(2)
    expect(tela.itens.map((i) => i.imovelId)).toEqual([ativo, encerrado])
    expect(tela.itens[0]!.card?.resultado).toBe('cabe')
    expect(tela.itens[0]!.mudancas.map((m) => m.texto)).toEqual([
      'Preço caiu R$ 21 mil · agora cabe',
    ])
    expect(tela.itens[1]!.encerrado).toBe(true)
    expect(tela.itens[1]!.card).toBeNull()
    // Isolamento: o favorito do outro usuário não aparece.
    expect(tela.itens.some((i) => i.imovelId === doOutro)).toBe(false)
  })

  it('sem favoritos, diz quantos cabem no perfil', async () => {
    const usuario = await criarUsuarioDeTeste(d1, 'fav-vazio')
    const { sessao } = sessaoDe(usuario)
    const perfil = await criarPerfil(sessao, { ...ENTRADA_BASICA, bairros: [] })
    const imv = await criarImovel(d1)
    await gravarCompat(d1, perfil.id, imv, 'cabe', 4_000_000)
    const tela = await carregarFavoritos(sessao, perfil)
    expect(tela.itens).toEqual([])
    expect(tela.cabemNoPerfil).toBe(1)
  })
})

describe('edital enviado', () => {
  it('monta o imóvel do edital com a praça em curso e as regras calculam com tipo "outro"', () => {
    const analiseDoEdital = fazerAnalise({
      natureza: campo('judicial' as const),
      lance_minimo_1: campo(30_000_000),
      lance_minimo_2: campo(17_600_000),
      data_leilao_1: campo('2026-12-01T13:00:00Z'),
      valor_avaliacao: campo(30_000_000),
      area_privativa_m2: campo(60),
    })
    const perfil = fazerPerfil()
    const montado = imovelDoEdital(analiseDoEdital, perfil, new Date('2026-12-14T12:00:00Z'))
    expect(montado?.praca).toBe(2)
    expect(montado?.imovel.precoCentavos).toBe(17_600_000)
    expect(montado?.imovel.natureza).toBe('judicial')
    expect(montado?.imovel.tipo).toBe('outro')
    const resultado = avaliarCompatibilidade({
      imovel: montado!.imovel,
      analise: analiseDoEdital,
      perfil,
      premissas: premissasPadrao(),
      mercado: {},
      ajustes: {},
      agora: new Date('2026-12-14T12:00:00Z'),
    })
    expect(resultado.financeiro.dinheiroNecessarioCentavos).toBeGreaterThan(0)
  })

  it('sem lance mínimo legível, não há imóvel para calcular', () => {
    const semLance = fazerAnalise({ lance_minimo_1: campo(30_000_000, 'nao_verificado') })
    expect(imovelDoEdital(semLance, fazerPerfil(), new Date())).toBeNull()
  })

  it('só o dono abre e apaga; apagar leva a análise e o documento', async () => {
    const dono = await criarUsuarioDeTeste(d1, 'upload-dono')
    const intruso = await criarUsuarioDeTeste(d1, 'upload-intruso')
    const sha256 = 'a'.repeat(64)
    await env.ARQUIVOS.put(chaveDoPdf(sha256), new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]))
    const { analiseId } = await registrarUpload(d1, dono, { sha256, versaoPrompt: 'teste' })

    const { sessao: sessaoDoDono } = sessaoDe(dono)
    const { sessao: sessaoDoIntruso } = sessaoDe(intruso)
    const lendo = await carregarAnaliseEnviada(sessaoDoDono, analiseId, null)
    expect(lendo.situacao.etapa).toBe('lendo_documento')
    expect(lendo.leitura).toBeNull()

    await expect(carregarAnaliseEnviada(sessaoDoIntruso, analiseId, null)).rejects.toBeInstanceOf(
      ErroDoApp,
    )
    await expect(apagarAnaliseEnviada(sessaoDoIntruso, analiseId)).rejects.toBeInstanceOf(ErroDoApp)
    expect(await situacaoDoUpload(d1, dono, analiseId)).not.toBeNull()

    await apagarAnaliseEnviada(sessaoDoDono, analiseId)
    expect(await situacaoDoUpload(d1, dono, analiseId)).toBeNull()
    expect(await doUsuario(d1, dono).selecionar(analise, eq(analise.id, analiseId))).toEqual([])
  })

  it('apagar sem documento nenhum ainda leva a análise (a rota não diz "apagada" à toa)', async () => {
    const dono = await criarUsuarioDeTeste(d1, 'upload-sem-doc')
    const { analiseId, documentoId } = await registrarUpload(d1, dono, {
      sha256: 'b'.repeat(64),
      versaoPrompt: 'teste',
    })
    await doUsuario(d1, dono).apagar(documento, eq(documento.id, documentoId))
    expect((await situacaoDoUpload(d1, dono, analiseId))?.documentos).toEqual([])

    const { sessao } = sessaoDe(dono)
    await apagarAnaliseEnviada(sessao, analiseId)
    expect(await situacaoDoUpload(d1, dono, analiseId)).toBeNull()
    expect(await doUsuario(d1, dono).contar(analise, eq(analise.id, analiseId))).toBe(0)
  })
})
