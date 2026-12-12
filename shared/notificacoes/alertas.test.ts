// Alertas e resumos (H2; notificacoes.md §2 e §6): itens registrados pelo H1 e pela rotina, grupos por
// frequência e horário, até 5 por mensagem, idempotência da janela, descadastro e isolamento. A fila
// `notificar` é observada (o envio em si é testado em `envio.test.ts` e no motor). Dados sintéticos.
import { env } from 'cloudflare:workers'
import { eq, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apagarConta } from '../conta'
import type { AmbienteComum } from '../contratos/ambiente'
import { novoId } from '../contratos/ids'
import { chaveDaMensagemDeAlerta, type NovoItemDeAlerta } from '../contratos/notificacoes'
import type { MensagemSaida } from '../contratos/portas'
import type { Compatibilidade, EntradaRegras, ResultadoCompatibilidade } from '../contratos/regras'
import { doUsuario, entreUsuarios, global } from '../db/dono'
import {
  descadastrarPorToken,
  gravarPreferencias,
  itensPendentes,
  registrarItensDeAlerta,
  tokenDeDescadastro,
} from '../db/notificacoes'
import { alertaItem, favorito, imovel, imovelEvento, perfilFinanceiro } from '../db/schema'
import { bancoDeTeste, criarUsuarioDeTeste } from '../db/testes/isolamento'
import type { DadosDoAlerta } from '../email/modelos'
import { avaliarCompatibilidadeFalsa } from '../regras'
import {
  destinoAtualDoAlerta,
  frequenciaEfetiva,
  gruposDaJanela,
  itemDaTransicao,
  itemDoEventoDeFavorito,
  nomeProprio,
  rodarAlertas,
} from './alertas'
import { recalcularCompatibilidade } from './compatibilidade'
import { CHAVE_PERFIL, criarImoveis, criarPerfil } from './testes/dados'

// 2026-12-14 é segunda-feira. 13:15 UTC = 10:15 em São Paulo; 11:00 UTC = 08:00.
const SEGUNDA_10H15 = Date.parse('2026-12-14T13:15:00.000Z')
const SEGUNDA_08H = Date.parse('2026-12-14T11:00:00.000Z')
const TERCA_08H = Date.parse('2026-12-15T11:00:00.000Z')
const MINUTO = 60_000
const HORA = 60 * MINUTO

function filaObservada() {
  const enviadas: MensagemSaida[] = []
  const ambiente = {
    DB: env.DB,
    URL_BASE: 'http://localhost:3000',
    FILA_NOTIFICAR: { send: vi.fn(async (m: MensagemSaida) => void enviadas.push(m)) },
  } as unknown as Pick<AmbienteComum, 'DB' | 'URL_BASE' | 'FILA_NOTIFICAR'>
  const doUsuarioId = (usuarioId: string) => enviadas.filter((m) => m.dados.destinoId === usuarioId)
  return { ambiente, enviadas, doUsuarioId }
}

async function pessoa(frequencia: 'imediato' | 'diario' | 'semanal') {
  const d1 = bancoDeTeste()
  const usuarioId = await criarUsuarioDeTeste(d1, frequencia)
  await gravarPreferencias(d1, usuarioId, { frequencia })
  return usuarioId
}

const itensNovos = (ids: string[]): NovoItemDeAlerta[] =>
  ids.map((imovelId) => ({ imovelId, motivo: 'novo' }))

// O banco é o mesmo em todo o arquivo: cada teste começa sem imóveis nem perfis (os itens saem
// em cascata junto com os imóveis).
beforeEach(async () => {
  const d1 = bancoDeTeste()
  await entreUsuarios(d1, 'teste: limpar perfis').apagar(perfilFinanceiro, sql`1 = 1`)
  await global(d1).apagar(imovel, sql`1 = 1`)
})

describe('regras puras', () => {
  it('frequência efetiva rebaixa ao máximo do plano', () => {
    expect(frequenciaEfetiva('imediato', 'investidor')).toBe('imediato')
    expect(frequenciaEfetiva('imediato', 'iniciante')).toBe('diario')
    expect(frequenciaEfetiva('semanal', 'iniciante')).toBe('semanal')
    expect(frequenciaEfetiva('diario', 'gratis')).toBe('semanal')
  })

  it('grupos: imediato sempre; diário às 08:00; semanal só na segunda às 08:00', () => {
    expect(gruposDaJanela(new Date(SEGUNDA_10H15))).toEqual(['imediato'])
    expect(gruposDaJanela(new Date(TERCA_08H))).toEqual(['imediato', 'diario'])
    expect(gruposDaJanela(new Date(SEGUNDA_08H))).toEqual(['imediato', 'diario', 'semanal'])
    expect(gruposDaJanela(new Date(SEGUNDA_08H + 15 * MINUTO))).toEqual(['imediato'])
  })

  it('mudanças nos favoritos que viram item', () => {
    const evento = { eventoId: 'evt_1', imovelId: 'imv_1', em: '2026-12-14T10:00:00Z' }
    expect(
      itemDoEventoDeFavorito({
        ...evento,
        tipo: 'preco',
        antes: { precoCentavos: 200_000_00 },
        depois: { precoCentavos: 180_000_00 },
      }),
    ).toEqual({ imovelId: 'imv_1', motivo: 'preco_caiu', referencia: 'evt_1', perfilId: null })
    expect(
      itemDoEventoDeFavorito({
        ...evento,
        tipo: 'preco',
        antes: { precoCentavos: 180_000_00 },
        depois: { precoCentavos: 200_000_00 },
      }),
    ).toBeNull()
    expect(
      itemDoEventoDeFavorito({
        ...evento,
        tipo: 'praca',
        antes: { modalidade: 'leilao_1_praca' },
        depois: { modalidade: 'leilao_2_praca' },
      }),
    ).toMatchObject({ motivo: 'segunda_praca' })
    expect(
      itemDoEventoDeFavorito({
        ...evento,
        tipo: 'status',
        antes: { status: 'ativo' },
        depois: { status: 'encerrado' },
      }),
    ).toMatchObject({ motivo: 'encerrado' })
    expect(
      itemDoEventoDeFavorito({ ...evento, tipo: 'documento', antes: null, depois: {} }),
    ).toBeNull()
  })

  it('transição do H1: novo só para imóvel recente; passou a caber só de "não cabe"', () => {
    const agora = new Date('2026-12-14T12:00:00Z')
    const recente = { id: 'imv_1', status: 'ativo', vistoPrimeiroEm: '2026-12-13T05:00:00Z' }
    const antigo = { ...recente, vistoPrimeiroEm: '2026-10-01T05:00:00Z' }
    const caso = (
      anterior: ResultadoCompatibilidade | null,
      atual: ResultadoCompatibilidade,
      alvo = recente,
    ) =>
      itemDaTransicao({ anterior, atual, imovel: alvo, perfilId: 'prf_1', agora })?.motivo ?? null

    expect(caso(null, 'cabe')).toBe('novo')
    expect(caso(null, 'apertado')).toBe('novo')
    expect(caso(null, 'nao_cabe')).toBeNull()
    expect(caso(null, 'cabe', antigo)).toBeNull()
    expect(caso('nao_cabe', 'cabe', antigo)).toBe('passou_a_caber')
    expect(caso('nao_cabe', 'apertado')).toBe('passou_a_caber')
    expect(caso('apertado', 'cabe')).toBeNull()
    expect(caso('cabe', 'cabe')).toBeNull()
    expect(caso(null, 'cabe', { ...recente, status: 'encerrado' })).toBeNull()
  })

  it('nome próprio para o lugar', () => {
    expect(nomeProprio('SAO PAULO')).toBe('Sao Paulo')
    expect(nomeProprio('jardim das  flores')).toBe('Jardim das Flores')
  })
})

describe('alerta imediato', () => {
  it('fila fora: os itens voltam a pendentes e saem na janela seguinte (nada fica preso)', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await pessoa('imediato')
    const ids = await criarImoveis(
      d1,
      Array.from({ length: 6 }, () => ({})),
    )
    await registrarItensDeAlerta(d1, usuarioId, itensNovos(ids), new Date(SEGUNDA_10H15 - MINUTO))

    const fora = filaObservada()
    fora.ambiente.FILA_NOTIFICAR.send = vi.fn(async () => {
      throw new Error('fila fora')
    }) as never
    const resumo = await rodarAlertas(fora.ambiente, SEGUNDA_10H15)
    expect(resumo.falhas).toBeGreaterThanOrEqual(1)
    expect(await itensPendentes(d1, usuarioId)).toHaveLength(6)

    const seguinte = filaObservada()
    await rodarAlertas(seguinte.ambiente, SEGUNDA_10H15 + 15 * MINUTO)
    const [mensagem] = seguinte.doUsuarioId(usuarioId)
    const dados = mensagem!.dados as unknown as DadosDoAlerta
    expect(dados.itens).toHaveLength(5)
    expect(dados.excedentes).toBe(1)
  })

  it('até 5 por mensagem, o resto conta como "mais N"; repetir a janela não muda nada', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await pessoa('imediato')
    await criarPerfil(d1, usuarioId, { nome: 'Meu perfil' })
    const ids = await criarImoveis(
      d1,
      Array.from({ length: 7 }, () => ({ bairro: 'VILA MARIANA' })),
    )
    await registrarItensDeAlerta(
      d1,
      usuarioId,
      itensNovos(ids),
      new Date(SEGUNDA_10H15 - 5 * MINUTO),
    )

    const { ambiente, doUsuarioId } = filaObservada()
    await rodarAlertas(ambiente, SEGUNDA_10H15)
    const [mensagem, ...outras] = doUsuarioId(usuarioId)
    expect(outras).toHaveLength(0)
    expect(mensagem).toMatchObject({
      modelo: 'alerta_imediato',
      chaveIdempotencia: chaveDaMensagemDeAlerta('alerta_imediato', usuarioId, SEGUNDA_10H15),
    })
    const dados = mensagem!.dados as unknown as DadosDoAlerta
    expect(dados.itens).toHaveLength(5)
    expect(dados.excedentes).toBe(2)
    expect(dados.itens[0]).toMatchObject({
      motivo: 'novo',
      bairro: 'Vila Mariana',
      cidade: 'Sao Paulo',
    })
    expect(dados.urlDescadastro).toBe(
      `http://localhost:3000/api/descadastro?token=${await tokenDeDescadastro(d1, usuarioId)}`,
    )
    expect(mensagem!.destino).toMatch(/@teste\.invalid$/)

    // A rotina repetida na mesma janela monta a mesma mensagem (a fila descarta pela chave).
    const repetida = filaObservada()
    await rodarAlertas(repetida.ambiente, SEGUNDA_10H15)
    expect(repetida.doUsuarioId(usuarioId)).toEqual([mensagem])

    // A janela seguinte não reenvia nem os 5 nem os excedentes.
    const seguinte = filaObservada()
    await rodarAlertas(seguinte.ambiente, SEGUNDA_10H15 + 15 * MINUTO)
    expect(seguinte.doUsuarioId(usuarioId)).toEqual([])
    expect(await itensPendentes(d1, usuarioId)).toEqual([])
  })

  it('item registrado depois do início da janela fica para a próxima', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await pessoa('imediato')
    const [id] = await criarImoveis(d1, [{}])
    await registrarItensDeAlerta(d1, usuarioId, itensNovos([id!]), new Date(SEGUNDA_10H15 + MINUTO))

    const agora = filaObservada()
    await rodarAlertas(agora.ambiente, SEGUNDA_10H15)
    expect(agora.doUsuarioId(usuarioId)).toEqual([])
    const depois = filaObservada()
    await rodarAlertas(depois.ambiente, SEGUNDA_10H15 + 15 * MINUTO)
    expect(depois.doUsuarioId(usuarioId)).toHaveLength(1)
  })

  it('itens velhos (acumulados com o alerta desligado) não aparecem', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await pessoa('imediato')
    const [velho] = await criarImoveis(d1, [{}])
    await registrarItensDeAlerta(
      d1,
      usuarioId,
      itensNovos([velho!]),
      new Date(SEGUNDA_10H15 - 3 * 24 * HORA),
    )

    const { ambiente, doUsuarioId } = filaObservada()
    await rodarAlertas(ambiente, SEGUNDA_10H15)
    expect(doUsuarioId(usuarioId)).toEqual([])
    expect(await itensPendentes(d1, usuarioId)).toEqual([])
  })

  it('descadastrado, conta marcada para exclusão e outra frequência ficam de fora', async () => {
    const d1 = bancoDeTeste()
    const descadastrado = await pessoa('imediato')
    const marcada = await pessoa('imediato')
    const diario = await pessoa('diario')
    const [id] = await criarImoveis(d1, [{}])
    const antes = new Date(SEGUNDA_10H15 - MINUTO)
    for (const usuarioId of [descadastrado, marcada, diario]) {
      await registrarItensDeAlerta(d1, usuarioId, itensNovos([id!]), antes)
    }
    await descadastrarPorToken(d1, await tokenDeDescadastro(d1, descadastrado))
    await apagarConta(d1, marcada)

    const { ambiente, doUsuarioId } = filaObservada()
    await rodarAlertas(ambiente, SEGUNDA_10H15)
    expect(doUsuarioId(descadastrado)).toEqual([])
    expect(doUsuarioId(marcada)).toEqual([])
    expect(doUsuarioId(diario)).toEqual([])
  })

  it('isolamento: cada e-mail leva só o perfil e o endereço do próprio dono', async () => {
    const d1 = bancoDeTeste()
    const ana = await pessoa('imediato')
    const bia = await pessoa('imediato')
    await criarPerfil(d1, ana, { nome: 'Perfil da Ana' })
    await criarPerfil(d1, bia, { nome: 'Perfil da Bia' })
    const [id] = await criarImoveis(d1, [{}])
    await recalcularCompatibilidade(
      d1,
      { imovelId: id! },
      {
        avaliar: avaliarCompatibilidadeFalsa,
        chavePerfil: CHAVE_PERFIL,
        agora: () => new Date(SEGUNDA_10H15 - 10 * MINUTO),
      },
    )
    for (const usuarioId of [ana, bia]) {
      await registrarItensDeAlerta(
        d1,
        usuarioId,
        itensNovos([id!]),
        new Date(SEGUNDA_10H15 - MINUTO),
      )
    }

    const { ambiente, doUsuarioId } = filaObservada()
    await rodarAlertas(ambiente, SEGUNDA_10H15)
    const daAna = JSON.stringify(doUsuarioId(ana))
    const daBia = JSON.stringify(doUsuarioId(bia))
    const emailDa = async (u: string) => (await doUsuario(d1, u).eu())!.email
    expect(daAna).toContain('Perfil da Ana')
    expect(daAna).toContain(await emailDa(ana))
    expect(daAna).not.toContain('Perfil da Bia')
    expect(daAna).not.toContain(await emailDa(bia))
    expect(daAna).not.toContain(await tokenDeDescadastro(d1, bia))
    expect(daBia).toContain('Perfil da Bia')
    expect(daBia).not.toContain('Perfil da Ana')
  })
})

describe('favoritos', () => {
  it('queda de preço e leilão em 48 h entram uma vez só', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await pessoa('imediato')
    const [barato, perto] = await criarImoveis(d1, [
      {},
      { dataLeilao1: new Date(SEGUNDA_10H15 + 30 * HORA).toISOString() },
    ])
    const eu = doUsuario(d1, usuarioId)
    await eu.inserir(favorito, [{ imovelId: barato! }, { imovelId: perto! }])
    await global(d1).inserir(imovelEvento, {
      id: novoId('evt'),
      imovelId: barato!,
      tipo: 'preco',
      antes: { precoCentavos: 200_000_00 },
      depois: { precoCentavos: 150_000_00 },
      em: new Date(SEGUNDA_10H15 - 2 * HORA).toISOString(),
    })

    const { ambiente, doUsuarioId } = filaObservada()
    const resumo = await rodarAlertas(ambiente, SEGUNDA_10H15)
    expect(resumo.leiloesProximos).toBeGreaterThanOrEqual(1)
    const dados = doUsuarioId(usuarioId)[0]!.dados as unknown as DadosDoAlerta
    expect(dados.itens.map((i) => [i.imovelId, i.motivo]).sort()).toEqual(
      [
        [barato, 'preco_caiu'],
        [perto, 'leilao_48h'],
      ].sort(),
    )

    // Na janela seguinte o mesmo evento e o mesmo leilão não voltam.
    const seguinte = filaObservada()
    await rodarAlertas(seguinte.ambiente, SEGUNDA_10H15 + 15 * MINUTO)
    expect(seguinte.doUsuarioId(usuarioId)).toEqual([])
    const linhas = await eu.selecionar(alertaItem)
    expect(linhas).toHaveLength(2)
  })
})

describe('resumos', () => {
  it('diário às 08:00 (todo dia) e semanal só na segunda às 08:00', async () => {
    const d1 = bancoDeTeste()
    const diario = await pessoa('diario')
    const semanal = await pessoa('semanal')
    const [id] = await criarImoveis(d1, [{}])
    const segundaCedo = new Date(SEGUNDA_08H - 2 * HORA)
    await registrarItensDeAlerta(d1, diario, itensNovos([id!]), segundaCedo)
    await registrarItensDeAlerta(d1, semanal, itensNovos([id!]), segundaCedo)

    const fora = filaObservada()
    await rodarAlertas(fora.ambiente, SEGUNDA_08H - 15 * MINUTO)
    expect(fora.doUsuarioId(diario)).toEqual([])
    expect(fora.doUsuarioId(semanal)).toEqual([])

    const segunda = filaObservada()
    await rodarAlertas(segunda.ambiente, SEGUNDA_08H)
    expect(segunda.doUsuarioId(diario).map((m) => m.chaveIdempotencia)).toEqual([
      `resumo_diario:${diario}:2026-12-14`,
    ])
    expect(segunda.doUsuarioId(semanal).map((m) => m.chaveIdempotencia)).toEqual([
      `resumo_semanal:${semanal}:2026-12-14`,
    ])

    // Terça: um item novo do semanal espera a próxima segunda.
    const [outro] = await criarImoveis(d1, [{}])
    await registrarItensDeAlerta(d1, semanal, itensNovos([outro!]), new Date(TERCA_08H - HORA))
    const terca = filaObservada()
    await rodarAlertas(terca.ambiente, TERCA_08H)
    expect(terca.doUsuarioId(semanal)).toEqual([])
  })
})

describe('H1 registra novo e passou a caber', () => {
  function avaliarCom(resultados: Map<string, ResultadoCompatibilidade>) {
    return (entrada: EntradaRegras): Compatibilidade => ({
      ...avaliarCompatibilidadeFalsa(entrada),
      resultado: resultados.get(entrada.imovel.id) ?? 'cabe',
    })
  }

  it('recálculo pelo imóvel registra; pelo perfil (edição) não', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfil = await criarPerfil(d1, usuarioId)
    const agora = new Date('2026-12-14T12:00:00.000Z')
    const [novo, antigo] = await criarImoveis(d1, [
      { vistoPrimeiroEm: '2026-12-14T08:00:00.000Z' },
      { vistoPrimeiroEm: '2026-09-01T08:00:00.000Z' },
    ])
    const resultados = new Map<string, ResultadoCompatibilidade>([[antigo!, 'nao_cabe']])
    const deps = { avaliar: avaliarCom(resultados), chavePerfil: CHAVE_PERFIL, agora: () => agora }

    // Perfil criado: calcula tudo, mas não é novidade do catálogo.
    await recalcularCompatibilidade(d1, { perfilId: perfil.id }, deps)
    expect(await itensPendentes(d1, usuarioId)).toEqual([])

    // O antigo passou a caber (preço caiu na coleta): recálculo pelo imóvel.
    resultados.set(antigo!, 'apertado')
    const resumo = await recalcularCompatibilidade(d1, { imovelId: antigo! }, deps)
    expect(resumo.alertas).toBe(1)
    // Reprocessar a mesma mensagem não registra de novo (o "antes" já é apertado).
    expect((await recalcularCompatibilidade(d1, { imovelId: antigo! }, deps)).alertas).toBe(0)

    // Imóvel novo num perfil que ainda não o tinha (outro perfil criado depois).
    const outro = await criarPerfil(d1, usuarioId, { nome: 'Outro' })
    await entreUsuarios(d1, 'teste').apagar(perfilFinanceiro, eq(perfilFinanceiro.id, perfil.id))
    expect((await recalcularCompatibilidade(d1, { imovelId: novo! }, deps)).alertas).toBe(1)

    const itens = await itensPendentes(d1, usuarioId)
    expect(itens.map((i) => [i.imovelId, i.motivo]).sort()).toEqual(
      [
        [antigo, 'passou_a_caber'],
        [novo, 'novo'],
      ].sort(),
    )
    expect(itens.find((i) => i.imovelId === novo)?.perfilId).toBe(outro.id)
  })
})

describe('na hora do envio', () => {
  it('confere de novo se a pessoa ainda quer receber; outros modelos passam', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await pessoa('imediato')
    const email = (await doUsuario(d1, usuarioId).eu())!.email
    const msg: MensagemSaida = {
      destino: 'antigo@exemplo.invalid',
      modelo: 'alerta_imediato',
      dados: { destinoTipo: 'usuario', destinoId: usuarioId },
      chaveIdempotencia: 'x',
    }
    // Usa o e-mail atual da conta.
    expect(await destinoAtualDoAlerta(d1, msg)).toBe(email)
    await gravarPreferencias(d1, usuarioId, { emailLigado: false })
    expect(await destinoAtualDoAlerta(d1, msg)).toBeNull()
    expect(await destinoAtualDoAlerta(d1, { ...msg, dados: {} })).toBeNull()
    expect(await destinoAtualDoAlerta(d1, { ...msg, modelo: 'analise_pronta' })).toBe(
      'antigo@exemplo.invalid',
    )
  })
})
