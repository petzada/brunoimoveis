// Camada de dados da fatia 5 (alertas, preferências, descadastro, conta), com isolamento entre
// usuários e o limite de 100 variáveis do D1. Dados sintéticos.
import type { D1Database } from '@cloudflare/workers-types'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { apagarConta } from '../conta'
import { novoId } from '../contratos/ids'
import {
  chaveDaMensagemDeAlerta,
  TOKEN_DE_DESCADASTRO,
  type NovoItemDeAlerta,
} from '../contratos/notificacoes'
import type { ResultadoFinanceiro } from '../contratos/regras'
import { doUsuario, entreUsuarios, global } from './dono'
import {
  agruparItensDeAlerta,
  atualizarConta,
  dadosDaConta,
  descadastrarPorToken,
  destinatariosDeAlerta,
  emailParaAlerta,
  eventosDosFavoritos,
  favoritosComLeilaoEntre,
  gravarPreferencias,
  itensDaMensagem,
  itensPendentes,
  novidadesQueCabem,
  preferenciasDoUsuario,
  registrarItensDeAlerta,
  soltarItensDaMensagem,
  tokenDeDescadastro,
} from './notificacoes'
import {
  alertaItem,
  favorito,
  imovel,
  imovelEvento,
  perfilFinanceiro,
  preferenciaNotificacao,
} from './schema'
import { bancoDeTeste, criarUsuarioDeTeste, testarIsolamento } from './testes/isolamento'

async function novoImovel(
  d1: D1Database,
  dados: { status?: string; dataLeilao1?: string; dataLeilao2?: string } = {},
) {
  const id = novoId('imv')
  await global(d1).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: id,
    modalidade: 'leilao_sfi',
    status: dados.status ?? 'ativo',
    uf: 'SP',
    cidade: 'SAO PAULO',
    endereco: 'Rua Sintética, 100',
    tipo: 'apartamento',
    precoCentavos: 15_000_000,
    linkOficial: 'https://exemplo.invalid/imovel',
    dataLeilao1: dados.dataLeilao1,
    dataLeilao2: dados.dataLeilao2,
  })
  return id
}

async function novoPerfil(d1: D1Database, usuarioId: string) {
  const id = novoId('prf')
  await doUsuario(d1, usuarioId).inserir(perfilFinanceiro, {
    id,
    nome: 'Perfil sintético',
    dadosCifrados: 'cifrado-sintetico',
    objetivo: 'revender',
    cidades: [{ uf: 'SP', cidade: 'São Paulo' }],
    tipos: ['apartamento'],
    margemAlvo: 0.2,
  })
  return id
}

const financeiro = (custo: number): ResultadoFinanceiro => ({
  itens: [],
  custoAquisicaoCentavos: custo,
  custoTotalCentavos: custo,
  dinheiroNecessarioCentavos: custo,
  avisos: [],
})

describe('preferências e descadastro', () => {
  it('a primeira leitura cria os padrões com um token opaco e estável', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    expect(await preferenciasDoUsuario(d1, usuarioId)).toEqual({
      emailLigado: true,
      whatsappLigado: false,
      frequencia: 'diario',
      whatsappE164: null,
      optinWhatsappEm: null,
    })
    const token = await tokenDeDescadastro(d1, usuarioId)
    expect(token).toMatch(TOKEN_DE_DESCADASTRO)
    expect(await tokenDeDescadastro(d1, usuarioId)).toBe(token)
    const outro = await tokenDeDescadastro(d1, await criarUsuarioDeTeste(d1, 'outro'))
    expect(outro).not.toBe(token)
  })

  it('grava a frequência; WhatsApp marca e desmarca o opt-in e exige número', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const agora = new Date('2026-12-12T10:00:00.000Z')
    expect(
      (await gravarPreferencias(d1, usuarioId, { frequencia: 'imediato' }, agora)).frequencia,
    ).toBe('imediato')
    await expect(gravarPreferencias(d1, usuarioId, { whatsappLigado: true })).rejects.toThrow(
      /número/,
    )
    const ligado = await gravarPreferencias(
      d1,
      usuarioId,
      { whatsappLigado: true, whatsappE164: '+5511999990000' },
      agora,
    )
    expect(ligado).toMatchObject({ whatsappLigado: true, optinWhatsappEm: agora.toISOString() })
    const depois = new Date('2026-12-13T10:00:00.000Z')
    // Religar não muda a data do opt-in; desligar apaga.
    expect(
      (await gravarPreferencias(d1, usuarioId, { whatsappLigado: true }, depois)).optinWhatsappEm,
    ).toBe(agora.toISOString())
    expect(
      (await gravarPreferencias(d1, usuarioId, { whatsappLigado: false })).optinWhatsappEm,
    ).toBeNull()
  })

  it('o token desliga os e-mails só do dono, de forma idempotente; token falso dá null', async () => {
    const d1 = bancoDeTeste()
    const a = await criarUsuarioDeTeste(d1, 'a')
    const b = await criarUsuarioDeTeste(d1, 'b')
    const tokenA = await tokenDeDescadastro(d1, a)
    await preferenciasDoUsuario(d1, b)
    expect(await descadastrarPorToken(d1, tokenA)).toEqual({ usuarioId: a })
    expect(await descadastrarPorToken(d1, tokenA)).toEqual({ usuarioId: a })
    expect((await preferenciasDoUsuario(d1, a)).emailLigado).toBe(false)
    expect((await preferenciasDoUsuario(d1, b)).emailLigado).toBe(true)
    expect(await descadastrarPorToken(d1, 'x'.repeat(43))).toBeNull()
    // Recadastrar é pela conta.
    expect((await gravarPreferencias(d1, a, { emailLigado: true })).emailLigado).toBe(true)
  })

  it('dados da conta e PUT de nome e preferências; conta marcada mostra apagarEm', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1, 'conta')
    const dados = await atualizarConta(d1, usuarioId, {
      nome: 'Nome Novo',
      preferencias: { frequencia: 'semanal' },
    })
    expect(dados).toMatchObject({
      id: usuarioId,
      nome: 'Nome Novo',
      papel: 'usuario',
      apagarEm: null,
      preferencias: { frequencia: 'semanal', emailLigado: true },
    })
    expect(dados?.email).toMatch(/@teste\.invalid$/)
    const { apagarEm } = await apagarConta(d1, usuarioId)
    expect((await dadosDaConta(d1, usuarioId))?.apagarEm).toBe(apagarEm)
    expect(await emailParaAlerta(d1, usuarioId)).toBeNull()
    expect(await dadosDaConta(d1, 'usr_inexistente')).toBeNull()
  })
})

describe('itens de alerta', () => {
  it('a mesma chave usuario:imovel:motivo:referencia entra uma vez só', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const imovelId = await novoImovel(d1)
    const itens: NovoItemDeAlerta[] = [
      { imovelId, motivo: 'novo' },
      { imovelId, motivo: 'novo' },
      { imovelId, motivo: 'preco_caiu', referencia: 'evt_1' },
      { imovelId, motivo: 'preco_caiu', referencia: 'evt_2' },
    ]
    expect(await registrarItensDeAlerta(d1, usuarioId, itens)).toBe(3)
    expect(await registrarItensDeAlerta(d1, usuarioId, itens)).toBe(0)
    expect(await itensPendentes(d1, usuarioId)).toHaveLength(3)
    expect(await itensPendentes(d1, usuarioId, { motivos: ['novo'] })).toHaveLength(1)
  })

  it('registra 40 itens de uma vez sem passar de 100 variáveis por instrução', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfilId = await novoPerfil(d1, usuarioId)
    const imoveis = await Promise.all(Array.from({ length: 40 }, () => novoImovel(d1)))
    const total = await registrarItensDeAlerta(
      d1,
      usuarioId,
      imoveis.map((imovelId) => ({ imovelId, motivo: 'passou_a_caber', perfilId })),
    )
    expect(total).toBe(40)
    expect((await itensPendentes(d1, usuarioId))[0].perfilId).toBe(perfilId)
  })

  it('agrupa até 5 por mensagem; repetir a mesma chave devolve os mesmos; a próxima pega os outros', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const imoveis = await Promise.all(Array.from({ length: 7 }, () => novoImovel(d1)))
    for (const [i, imovelId] of imoveis.entries()) {
      await registrarItensDeAlerta(
        d1,
        usuarioId,
        [{ imovelId, motivo: 'novo' }],
        new Date(Date.UTC(2026, 11, 12, 10, i)),
      )
    }
    const agora = new Date('2026-12-12T11:00:00.000Z')
    const chave1 = chaveDaMensagemDeAlerta('alerta_imediato', usuarioId, agora)
    const primeira = await agruparItensDeAlerta(d1, usuarioId, chave1, {}, agora)
    expect(primeira.map((i) => i.imovelId)).toEqual(imoveis.slice(0, 5))
    expect(primeira.every((i) => i.chaveMensagem === chave1)).toBe(true)
    expect(await agruparItensDeAlerta(d1, usuarioId, chave1, {}, agora)).toEqual(primeira)
    expect(await itensPendentes(d1, usuarioId)).toHaveLength(2)

    const chave2 = chaveDaMensagemDeAlerta(
      'alerta_imediato',
      usuarioId,
      agora.getTime() + 15 * 60_000,
    )
    expect(chave2).not.toBe(chave1)
    const segunda = await agruparItensDeAlerta(d1, usuarioId, chave2)
    expect(segunda.map((i) => i.imovelId)).toEqual(imoveis.slice(5))
    expect(await agruparItensDeAlerta(d1, usuarioId, 'vazia')).toEqual([])

    // Soltar devolve a pendentes (ex.: envio suprimido).
    expect(await soltarItensDaMensagem(d1, usuarioId, chave2)).toBe(2)
    expect(await itensDaMensagem(d1, usuarioId, chave2)).toEqual([])
    expect(await itensPendentes(d1, usuarioId)).toHaveLength(2)
  })

  it('duas rotinas da mesma janela ao mesmo tempo prendem só 5 à chave (não 5 + 5)', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const imoveis = await Promise.all(Array.from({ length: 12 }, () => novoImovel(d1)))
    for (const [i, imovelId] of imoveis.entries()) {
      await registrarItensDeAlerta(
        d1,
        usuarioId,
        [{ imovelId, motivo: 'novo' }],
        new Date(Date.UTC(2026, 11, 12, 10, i)),
      )
    }
    const agora = new Date('2026-12-12T11:00:00.000Z')
    const chave = chaveDaMensagemDeAlerta('alerta_imediato', usuarioId, agora)
    // As duas leem "nenhum item na chave" antes de qualquer uma gravar.
    const [a, b] = await Promise.all([
      agruparItensDeAlerta(d1, usuarioId, chave, {}, agora),
      agruparItensDeAlerta(d1, usuarioId, chave, {}, agora),
    ])
    expect(await itensDaMensagem(d1, usuarioId, chave)).toHaveLength(5)
    expect(a.map((i) => i.imovelId)).toEqual(imoveis.slice(0, 5))
    expect(b).toEqual(a)
    expect(await itensPendentes(d1, usuarioId)).toHaveLength(7)
  })

  it('agrupar respeita motivos e "registrados até" (janela de 15 min)', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const velho = await novoImovel(d1)
    const novo = await novoImovel(d1)
    const favorito_ = await novoImovel(d1)
    await registrarItensDeAlerta(
      d1,
      usuarioId,
      [{ imovelId: velho, motivo: 'novo' }],
      new Date('2026-12-12T10:00:00Z'),
    )
    await registrarItensDeAlerta(
      d1,
      usuarioId,
      [{ imovelId: novo, motivo: 'novo' }],
      new Date('2026-12-12T10:20:00Z'),
    )
    await registrarItensDeAlerta(
      d1,
      usuarioId,
      [{ imovelId: favorito_, motivo: 'encerrado' }],
      new Date('2026-12-12T09:00:00Z'),
    )
    const itens = await agruparItensDeAlerta(d1, usuarioId, 'm1', {
      motivos: ['novo', 'passou_a_caber'],
      registradosAte: '2026-12-12T10:15:00.000Z',
    })
    expect(itens.map((i) => i.imovelId)).toEqual([velho])
  })

  it('destinatários: frequência, padrão, e-mail desligado, conta marcada e pendentes', async () => {
    const d1 = bancoDeTeste()
    const imediato = await criarUsuarioDeTeste(d1, 'imediato')
    const semPreferencia = await criarUsuarioDeTeste(d1, 'semprefs')
    const desligado = await criarUsuarioDeTeste(d1, 'desligado')
    const marcado = await criarUsuarioDeTeste(d1, 'marcado')
    await gravarPreferencias(d1, imediato, { frequencia: 'imediato' })
    await gravarPreferencias(d1, desligado, { frequencia: 'imediato', emailLigado: false })
    await gravarPreferencias(d1, marcado, { frequencia: 'imediato' })
    await apagarConta(d1, marcado)
    const imovelId = await novoImovel(d1)
    for (const u of [imediato, desligado, marcado]) {
      await registrarItensDeAlerta(
        d1,
        u,
        [{ imovelId, motivo: 'novo' }],
        new Date('2026-12-12T10:00:00Z'),
      )
    }

    const doImediato = await destinatariosDeAlerta(d1, { frequencia: 'imediato' })
    const ids = doImediato.map((d) => d.usuarioId)
    expect(ids).toContain(imediato)
    expect(ids).not.toContain(desligado)
    expect(ids).not.toContain(marcado)
    expect(doImediato.find((d) => d.usuarioId === imediato)).toMatchObject({ pendentes: 1 })

    const comPendentes = await destinatariosDeAlerta(d1, {
      frequencia: 'imediato',
      soComPendentes: true,
      pendentesAte: '2026-12-12T09:00:00.000Z',
    })
    expect(comPendentes.map((d) => d.usuarioId)).not.toContain(imediato)

    // Sem linha de preferências: vale o padrão.
    const diarios = await destinatariosDeAlerta(d1, { frequencia: 'diario' })
    expect(diarios.map((d) => d.usuarioId)).toContain(semPreferencia)
    const comPadraoImediato = await destinatariosDeAlerta(d1, {
      frequencia: 'imediato',
      frequenciaPadrao: 'imediato',
    })
    expect(comPadraoImediato.map((d) => d.usuarioId)).toContain(semPreferencia)

    // Paginação por id.
    const pagina1 = await destinatariosDeAlerta(d1, {
      frequencia: 'imediato',
      frequenciaPadrao: 'imediato',
      limite: 1,
    })
    const pagina2 = await destinatariosDeAlerta(d1, {
      frequencia: 'imediato',
      frequenciaPadrao: 'imediato',
      limite: 1,
      depoisDe: pagina1[0].usuarioId,
    })
    expect(pagina2[0].usuarioId > pagina1[0].usuarioId).toBe(true)
  })
})

describe('conteúdo dos resumos', () => {
  it('novidades que cabem: só do usuário, a partir de `desde`, imóveis ativos, maior nota primeiro', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const perfilId = await novoPerfil(d1, usuarioId)
    const [alto, baixo, antigo, encerrado, apertado] = await Promise.all([
      novoImovel(d1),
      novoImovel(d1),
      novoImovel(d1),
      novoImovel(d1, { status: 'encerrado' }),
      novoImovel(d1),
    ])
    const rotina = entreUsuarios(d1, 'teste: compatibilidades')
    const linha = (imovelId: string, resultado: string, nota: number, em: string) => ({
      perfilId,
      imovelId,
      resultado,
      nota,
      motivos: [],
      financeiro: financeiro(1),
      calculadaEm: em,
    })
    await rotina.gravarCompatibilidades([
      linha(alto, 'cabe', 90, '2026-12-12T09:00:00.000Z'),
      linha(baixo, 'cabe', 60, '2026-12-12T09:00:00.000Z'),
      linha(antigo, 'cabe', 99, '2026-12-01T09:00:00.000Z'),
      linha(encerrado, 'cabe', 99, '2026-12-12T09:00:00.000Z'),
      linha(apertado, 'apertado', 99, '2026-12-12T09:00:00.000Z'),
    ])
    const novidades = await novidadesQueCabem(d1, usuarioId, { desde: '2026-12-11T11:00:00.000Z' })
    expect(novidades.map((n) => n.imovelId)).toEqual([alto, baixo])
    expect(
      (
        await novidadesQueCabem(d1, usuarioId, {
          desde: '2026-12-11T11:00:00.000Z',
          resultados: ['cabe', 'apertado'],
          limite: 1,
        })
      ).map((n) => n.imovelId),
    ).toEqual([apertado])
  })

  it('eventos dos favoritos e leilões em 48 h', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const outro = await criarUsuarioDeTeste(d1, 'outro')
    const fav = await novoImovel(d1, { dataLeilao2: '2026-12-13T13:00:00.000Z' })
    const naoFav = await novoImovel(d1, { dataLeilao1: '2026-12-13T13:00:00.000Z' })
    await doUsuario(d1, usuarioId).inserir(favorito, { imovelId: fav })
    await global(d1).inserir(imovelEvento, [
      {
        id: novoId('evt'),
        imovelId: fav,
        tipo: 'preco',
        antes: { preco: 2 },
        depois: { preco: 1 },
        em: '2026-12-12T08:00:00.000Z',
      },
      { id: novoId('evt'), imovelId: fav, tipo: 'documento', em: '2026-12-12T08:01:00.000Z' },
      { id: novoId('evt'), imovelId: naoFav, tipo: 'preco', em: '2026-12-12T08:00:00.000Z' },
    ])
    const eventos = await eventosDosFavoritos(d1, usuarioId, {
      desde: '2026-12-12T00:00:00.000Z',
      tipos: ['preco', 'praca', 'status'],
    })
    expect(eventos).toHaveLength(1)
    expect(eventos[0]).toMatchObject({
      imovelId: fav,
      tipo: 'preco',
      antes: { preco: 2 },
      depois: { preco: 1 },
    })
    expect(await eventosDosFavoritos(d1, outro, { desde: '2026-12-12T00:00:00.000Z' })).toEqual([])

    const proximos = await favoritosComLeilaoEntre(d1, {
      de: '2026-12-12T12:00:00.000Z',
      ate: '2026-12-14T12:00:00.000Z',
    })
    expect(proximos.filter((p) => p.usuarioId === usuarioId)).toEqual([
      { usuarioId, imovelId: fav, dataLeilao: '2026-12-13T13:00:00.000Z' },
    ])
    expect(proximos.some((p) => p.imovelId === naoFav)).toBe(false)
  })
})

testarIsolamento('alertas e preferências (fatia 5)', {
  async semear(d1, usuarioA) {
    const imovelId = await novoImovel(d1)
    const perfilId = await novoPerfil(d1, usuarioA)
    await doUsuario(d1, usuarioA).inserir(favorito, { imovelId })
    await global(d1).inserir(imovelEvento, {
      id: novoId('evt'),
      imovelId,
      tipo: 'preco',
      em: '2026-12-12T08:00:00.000Z',
    })
    await entreUsuarios(d1, 'teste').gravarCompatibilidades([
      {
        perfilId,
        imovelId,
        resultado: 'cabe',
        nota: 80,
        motivos: [],
        financeiro: financeiro(1),
        calculadaEm: '2026-12-12T09:00:00.000Z',
      },
    ])
    await registrarItensDeAlerta(d1, usuarioA, [
      { imovelId, motivo: 'novo' },
      { imovelId, motivo: 'passou_a_caber' },
    ])
    await agruparItensDeAlerta(d1, usuarioA, 'mensagem-de-a', { limite: 1 })
    const token = await tokenDeDescadastro(d1, usuarioA)
    return { imovelId, token }
  },
  tentativas: {
    'ler os itens da mensagem de A': (d1, b) => itensDaMensagem(d1, b, 'mensagem-de-a'),
    'reagrupar a mensagem de A': (d1, b) => agruparItensDeAlerta(d1, b, 'mensagem-de-a'),
    'soltar os itens da mensagem de A': (d1, b) => soltarItensDaMensagem(d1, b, 'mensagem-de-a'),
    'ver os pendentes de A': (d1, b) => itensPendentes(d1, b),
    'ver as novidades de A': (d1, b) => novidadesQueCabem(d1, b, { desde: '2026-01-01T00:00:00Z' }),
    'ver os eventos dos favoritos de A': (d1, b) =>
      eventosDosFavoritos(d1, b, { desde: '2026-01-01T00:00:00Z' }),
    'mudar as preferências de A': async (d1, b) => {
      await gravarPreferencias(d1, b, { frequencia: 'semanal', emailLigado: false })
      return null
    },
    'registrar item na conta de A': async (d1, b, { imovelId }) => {
      await registrarItensDeAlerta(d1, b, [{ imovelId, motivo: 'encerrado' }])
      return null
    },
    'ler o token de A pelas próprias preferências': async (d1, b, { token }) =>
      (await tokenDeDescadastro(d1, b)) === token,
  },
})

describe('preferencia_notificacao pela camada', () => {
  it('a linha nasce uma vez por usuário (duas leituras simultâneas não duplicam)', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    await Promise.all([preferenciasDoUsuario(d1, usuarioId), tokenDeDescadastro(d1, usuarioId)])
    const linhas = await doUsuario(d1, usuarioId).selecionar(preferenciaNotificacao)
    expect(linhas).toHaveLength(1)
    expect(
      await doUsuario(d1, usuarioId).contar(alertaItem, eq(alertaItem.usuarioId, usuarioId)),
    ).toBe(0)
  })
})
