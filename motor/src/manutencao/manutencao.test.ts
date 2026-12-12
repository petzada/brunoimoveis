// Manutenção diária (H5) com o D1 e o R2 do Miniflare e a MillionSend do simulador em memória.
// O ponto mais delicado: o R2 é por conteúdo (sha256) e compartilhado entre donos e o catálogo; um
// arquivo só sai quando ninguém mais usa aquele conteúdo. Dados sintéticos.
import { createExecutionContext } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { eq, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apagarConta } from '../../../shared/conta'
import type { AmbienteDoMotor } from '../../../shared/contratos/ambiente'
import { chaveDoPdf, chaveDoTexto } from '../../../shared/contratos/arquivos'
import { novoId } from '../../../shared/contratos/ids'
import { gravarDocumento, gravarTextoDoDocumento } from '../../../shared/db/documentos'
import { doUsuario, entreUsuarios, global } from '../../../shared/db/dono'
import { documento, imovel, imovelFoto, usuario } from '../../../shared/db/schema'
import { bancoDeTeste, criarUsuarioDeTeste } from '../../../shared/db/testes/isolamento'
import { registrarUpload } from '../../../shared/db/uploads'
import type { MensagemSaida } from '../../../shared/contratos/portas'
import { destinoAtualDoAlerta } from '../../../shared/notificacoes/alertas'
import { mensagemDeContaApagada } from '../../../shared/notificacoes/conta'
import { enviarNotificacao } from '../../../shared/notificacoes/envio'
import { simuladorEmMemoria } from '../../../simulador/src/memoria'
import type { EmailRecebido } from '../../../simulador/src/simulador'
import { MODULOS } from '../registro'
import { criarModulo, modulo } from './index'
import { rodarManutencao, sha256DaChave } from './manutencao'

const AGORA = new Date('2027-06-01T06:00:00.000Z')
const DIA = 86_400_000
let sequencia = 0
const shaUnico = () => (++sequencia).toString(16).padStart(64, 'e')

/** Fila `notificar` falsa: guarda o que entrou (com o atraso) para o teste entregar. */
function filaFalsa(falhar = false) {
  const enviadas: { mensagem: MensagemSaida; delaySeconds?: number }[] = []
  return {
    enviadas,
    send: vi.fn(async (mensagem: MensagemSaida, opcoes?: { delaySeconds?: number }) => {
      if (falhar) throw new Error('fila fora do ar')
      enviadas.push({ mensagem, delaySeconds: opcoes?.delaySeconds })
    }),
    sendBatch: vi.fn(),
  }
}

function montagem(ARQUIVOS = env.ARQUIVOS) {
  const sim = simuladorEmMemoria()
  const fila = filaFalsa()
  const ambiente = {
    ...env,
    ARQUIVOS,
    FILA_NOTIFICAR: fila,
    URL_BASE: 'http://localhost:3000',
    MILLIONSEND_API_KEY: 'simulador',
    EMAIL_REMETENTE: 'Leilões <leiloes@exemplo.invalid>',
    MILLIONSEND_BASE_URL: 'https://simulador.teste/millionsend',
  } as unknown as AmbienteDoMotor
  const emails = async () =>
    (
      (await (await sim.fetch('https://simulador.teste/millionsend/emails')).json()) as {
        data: EmailRecebido[]
      }
    ).data
  const rodar = (agora = AGORA) => rodarManutencao(ambiente, agora, { fetch: sim.fetch })
  /** O consumidor da fila `notificar` do motor (mesma conferência do destino e mesmo envio). */
  const entregar = async () => {
    const resultados: string[] = []
    for (const { mensagem } of fila.enviadas.splice(0)) {
      const destino = await destinoAtualDoAlerta(ambiente.DB, mensagem)
      if (!destino) {
        resultados.push('descartado')
        continue
      }
      resultados.push(
        await enviarNotificacao(ambiente, { ...mensagem, destino }, { fetch: sim.fetch }),
      )
    }
    return resultados
  }
  return { sim, ambiente, emails, rodar, fila, entregar }
}

/** Grava o PDF (e o texto) do sha256 no R2, como a análise faria. */
async function guardarNoR2(sha256: string, comTexto = true) {
  await env.ARQUIVOS.put(chaveDoPdf(sha256), 'pdf sintético')
  if (comTexto) await env.ARQUIVOS.put(chaveDoTexto(sha256), '{"paginas":[]}')
}

const existe = async (chave: string) => (await env.ARQUIVOS.head(chave)) !== null

/** Upload do usuário registrado em `quando`, com PDF e texto no R2. */
async function upload(usuarioId: string, sha256: string, quando: Date) {
  const d1 = bancoDeTeste()
  const { documentoId, analiseId } = await registrarUpload(
    d1,
    usuarioId,
    { sha256, versaoPrompt: 'v1' },
    quando,
  )
  await gravarTextoDoDocumento(d1, usuarioId, documentoId, {
    paginas: 3,
    paginasEscaneadas: 0,
    textoR2Key: chaveDoTexto(sha256),
    textoStatus: 'pronto',
  })
  await guardarNoR2(sha256)
  return { documentoId, analiseId }
}

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => {})
  // Cada teste começa sem documentos nem imóveis (o banco é o mesmo no arquivo).
  await entreUsuarios(bancoDeTeste(), 'teste: limpar documentos').apagar(documento, sql`1 = 1`)
  await global(bancoDeTeste()).apagar(imovel, sql`1 = 1`)
})

describe('módulo manutenção', () => {
  it('está registrado no motor', () => {
    expect(MODULOS.manutencao).toBe(modulo)
  })
})

describe('uploads vencidos', () => {
  it('apaga D1 e R2; conteúdo ainda usado por outro dono fica no R2', async () => {
    const d1 = bancoDeTeste()
    const ana = await criarUsuarioDeTeste(d1, 'ana')
    const bia = await criarUsuarioDeTeste(d1, 'bia')
    const velho = new Date(AGORA.getTime() - 100 * DIA)
    const so = shaUnico()
    const dividido = shaUnico()
    const soDaAna = await upload(ana, so, velho)
    const divididoDaAna = await upload(ana, dividido, velho)
    // A Bia subiu o mesmo PDF há pouco: o upload dela não venceu.
    const daBia = await upload(bia, dividido, new Date(AGORA.getTime() - 10 * DIA))

    const { rodar } = montagem()
    const resumo = await rodar()

    expect(resumo.uploads).toEqual({ documentos: 2, analises: 2 })
    expect(resumo.falhas).toEqual([])
    const docsDaAna = await doUsuario(d1, ana).selecionar(documento)
    expect(docsDaAna.map((d) => d.id)).not.toContain(soDaAna.documentoId)
    expect(docsDaAna.map((d) => d.id)).not.toContain(divididoDaAna.documentoId)
    expect(await existe(chaveDoPdf(so))).toBe(false)
    expect(await existe(chaveDoTexto(so))).toBe(false)
    // O arquivo da Bia continua (mesmo conteúdo, outro dono).
    expect(await existe(chaveDoPdf(dividido))).toBe(true)
    expect(await existe(chaveDoTexto(dividido))).toBe(true)
    expect(
      await doUsuario(d1, bia).primeiro(documento, eq(documento.id, daBia.documentoId)),
    ).not.toBeNull()
    expect(resumo.objetosMantidos).toBe(2)
  })
})

describe('PDFs do catálogo', () => {
  it('apaga o vencido; o mesmo conteúdo num upload de usuário fica no R2', async () => {
    const d1 = bancoDeTeste()
    const ana = await criarUsuarioDeTeste(d1)
    const vencido = new Date(AGORA.getTime() - DIA).toISOString()
    const so = shaUnico()
    const repetido = shaUnico()
    for (const sha256 of [so, repetido]) {
      await gravarDocumento(d1, null, {
        tipo: 'edital',
        origem: 'coleta',
        sha256,
        apagarEm: vencido,
      })
      await guardarNoR2(sha256, false)
    }
    // A Ana subiu o mesmo edital que o catálogo tem (upload recente).
    await upload(ana, repetido, new Date(AGORA.getTime() - DIA))

    const { rodar } = montagem()
    const resumo = await rodar()

    expect(resumo.documentosDoCatalogo).toBe(2)
    expect(await existe(chaveDoPdf(so))).toBe(false)
    expect(await existe(chaveDoPdf(repetido))).toBe(true)
    expect(await global(d1).selecionar(documento)).toEqual([])
  })
})

describe('fotos', () => {
  it('90 dias depois do último leilão: sai do R2 e a linha fica com o link de origem', async () => {
    const d1 = bancoDeTeste()
    const velho = novoId('imv')
    const futuro = novoId('imv')
    for (const [id, data] of [
      [velho, new Date(AGORA.getTime() - 120 * DIA)],
      [futuro, new Date(AGORA.getTime() + 10 * DIA)],
    ] as const) {
      await global(d1).inserir(imovel, {
        id,
        fonteId: 'caixa',
        chaveFonte: id,
        modalidade: 'leilao_sfi',
        status: 'ativo',
        uf: 'SP',
        cidade: 'SAO PAULO',
        tipo: 'apartamento',
        linkOficial: 'https://exemplo.invalid/imovel',
        dataLeilao1: data.toISOString(),
      })
    }
    const fotoVelha = novoId('fto')
    const fotoNova = novoId('fto')
    await global(d1).inserir(imovelFoto, [
      {
        id: fotoVelha,
        imovelId: velho,
        r2Key: `fotos/${velho}/1.webp`,
        urlOrigem: 'https://exemplo.invalid/1.jpg',
      },
      {
        id: fotoNova,
        imovelId: futuro,
        r2Key: `fotos/${futuro}/1.webp`,
        urlOrigem: 'https://exemplo.invalid/2.jpg',
      },
    ])
    await env.ARQUIVOS.put(`fotos/${velho}/1.webp`, 'foto')
    await env.ARQUIVOS.put(`fotos/${futuro}/1.webp`, 'foto')

    const { rodar } = montagem()
    const resumo = await rodar()

    expect(resumo.fotos).toBe(1)
    expect(await existe(`fotos/${velho}/1.webp`)).toBe(false)
    expect(await existe(`fotos/${futuro}/1.webp`)).toBe(true)
    expect(await global(d1).primeiro(imovelFoto, eq(imovelFoto.id, fotoVelha))).toMatchObject({
      r2Key: null,
      urlOrigem: 'https://exemplo.invalid/1.jpg',
    })
  })
})

describe('contas marcadas para exclusão', () => {
  it('apaga a vencida com os uploads e manda a confirmação; a que ainda está no prazo fica', async () => {
    const d1 = bancoDeTeste()
    const sai = await criarUsuarioDeTeste(d1, 'sai')
    const fica = await criarUsuarioDeTeste(d1, 'fica')
    const emailDeQuemSai = (await doUsuario(d1, sai).eu())!.email
    const sha = shaUnico()
    await upload(sai, sha, new Date(AGORA.getTime() - 5 * DIA))
    await apagarConta(d1, sai, new Date(AGORA.getTime() - 2 * DIA))
    await apagarConta(d1, fica, new Date(AGORA.getTime() - 60 * 60_000))

    const { rodar, emails, fila, entregar } = montagem()
    const resumo = await rodar()

    expect(resumo.contas).toBe(1)
    // A confirmação entrou na fila antes de a linha sumir, com atraso; sem e-mail ainda.
    expect(fila.enviadas).toHaveLength(1)
    expect(fila.enviadas[0]).toMatchObject({
      mensagem: { modelo: 'conta_apagada', dados: { destinoTipo: 'conta_apagada' } },
      delaySeconds: 120,
    })
    expect(await emails()).toHaveLength(0)
    expect(await entregar()).toEqual(['enviado'])
    const restantes = await entreUsuarios(d1, 'teste: conferir contas').selecionar(usuario)
    expect(restantes.map((u) => u.id)).not.toContain(sai)
    expect(restantes.map((u) => u.id)).toContain(fica)
    expect(await existe(chaveDoPdf(sha))).toBe(false)
    const recebidos = await emails()
    expect(recebidos).toHaveLength(1)
    expect(recebidos[0]).toMatchObject({
      para: emailDeQuemSai,
      assunto: 'Sua conta foi apagada',
      chaveDeIdempotencia: `conta_apagada:${sai}`,
    })
    // O texto da G cita o contato (o endereço do remetente, até o fundador preencher o encarregado).
    expect(recebidos[0]!.texto).toContain('leiloes@exemplo.invalid')

    // Rodar de novo não acha mais nada.
    expect((await rodar()).contas).toBe(0)
  })

  it('fila fora e sem MillionSend configurada: a conta sai mesmo assim', async () => {
    const d1 = bancoDeTeste()
    const sai = await criarUsuarioDeTeste(d1)
    await apagarConta(d1, sai, new Date(AGORA.getTime() - 2 * DIA))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const resumo = await rodarManutencao(
      { ...env, FILA_NOTIFICAR: filaFalsa(true) } as unknown as AmbienteDoMotor,
      AGORA,
    )
    expect(resumo).toMatchObject({
      contas: 1,
      emailsNaoEnviados: 1,
      rastreio: 'sem_configuracao',
      falhas: [],
    })
  })

  it('entrou de novo depois de a confirmação entrar na fila: a exclusão cancela e nada sai', async () => {
    const d1 = bancoDeTeste()
    const volta = await criarUsuarioDeTeste(d1)
    await apagarConta(d1, volta, new Date(AGORA.getTime() - 2 * DIA))
    const { ambiente, fila, entregar, emails } = montagem()
    // A fila guarda o aviso, mas a conta continua (como se o login tivesse cancelado no meio).
    const email = (await doUsuario(d1, volta).eu())!.email
    await ambiente.FILA_NOTIFICAR.send(mensagemDeContaApagada({ usuarioId: volta, email }).mensagem)
    expect(fila.enviadas).toHaveLength(1)
    expect(await entregar()).toEqual(['descartado'])
    expect(await emails()).toHaveLength(0)
  })

  it('rastreio da MillionSend: só confere; ligado no painel → alerta a equipe, nada muda lá', async () => {
    const { ambiente, sim } = montagem()
    const telegram = { enviar: vi.fn(async () => {}) }
    const rodarComTelegram = () => rodarManutencao(ambiente, AGORA, { fetch: sim.fetch, telegram })
    const dominio = async () =>
      (
        (await (
          await sim.fetch('https://simulador.teste/millionsend/domains', {
            headers: { Authorization: 'Bearer simulador' },
          })
        ).json()) as { data: { name: string; open_tracking: boolean; click_tracking: boolean }[] }
      ).data.find((d) => d.name === 'exemplo.invalid')

    // Domínio ainda não está na conta: alerta (o envio falharia).
    expect((await rodarComTelegram()).rastreio).toBe('dominio_ausente')
    expect(telegram.enviar).toHaveBeenCalledTimes(1)

    await sim.fetch('https://simulador.teste/millionsend/domains', {
      method: 'POST',
      headers: { Authorization: 'Bearer simulador' },
      body: JSON.stringify({ name: 'exemplo.invalid', open_tracking: true, click_tracking: false }),
    })
    telegram.enviar.mockClear()
    expect((await rodarComTelegram()).rastreio).toBe('ligado')
    expect(telegram.enviar).toHaveBeenCalledTimes(1)
    const texto = (telegram.enviar.mock.calls[0] as unknown as [string])[0]
    expect(texto).toContain('Rastreio de e-mail ligado')
    expect(texto).toContain('exemplo.invalid')
    // Nenhum PATCH: a configuração do domínio continua como a equipe deixou.
    expect(await dominio()).toMatchObject({ open_tracking: true, click_tracking: false })
  })

  it('rastreio desligado no domínio: nada a alertar; chave sem acesso a domínios → erro, sem alerta', async () => {
    const { ambiente, sim } = montagem()
    await sim.fetch('https://simulador.teste/millionsend/domains', {
      method: 'POST',
      headers: { Authorization: 'Bearer simulador' },
      body: JSON.stringify({ name: 'exemplo.invalid' }),
    })
    const telegram = { enviar: vi.fn(async () => {}) }
    expect((await rodarManutencao(ambiente, AGORA, { fetch: sim.fetch, telegram })).rastreio).toBe(
      'desligado',
    )
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const semAcesso = { ...ambiente, MILLIONSEND_API_KEY: 'errada' } as AmbienteDoMotor
    const resumo = await rodarManutencao(semAcesso, AGORA, { fetch: sim.fetch, telegram })
    expect(resumo).toMatchObject({ rastreio: 'erro', falhas: [] })
    expect(telegram.enviar).not.toHaveBeenCalled()
  })
})

describe('falhas', () => {
  it('erro numa etapa não impede as outras; a rotina lança no fim', async () => {
    const d1 = bancoDeTeste()
    const sai = await criarUsuarioDeTeste(d1)
    await upload(sai, shaUnico(), new Date(AGORA.getTime() - 100 * DIA))
    await apagarConta(d1, sai, new Date(AGORA.getTime() - 2 * DIA))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const quebrado = {
      ...env.ARQUIVOS,
      head: env.ARQUIVOS.head.bind(env.ARQUIVOS),
      delete: vi.fn(async () => {
        throw new Error('R2 fora do ar')
      }),
    } as unknown as typeof env.ARQUIVOS
    const { ambiente, sim, emails, entregar } = montagem(quebrado)

    const resumo = await rodarManutencao(ambiente, AGORA, { fetch: sim.fetch })
    expect(resumo.falhas).toContain('uploads')
    // A etapa das contas rodou (a conta saiu do D1 e o aviso saiu), mesmo com o R2 falhando.
    expect(await doUsuario(d1, sai).eu()).toBeNull()
    expect(await entregar()).toEqual(['enviado'])
    expect(await emails()).toHaveLength(1)

    // A rotina do motor lança quando alguma etapa falhou (o registro leva ao Sentry).
    const outra = await criarUsuarioDeTeste(d1)
    await upload(outra, shaUnico(), new Date(AGORA.getTime() - 100 * DIA))
    await expect(
      criarModulo({ fetch: sim.fetch }).rotina!({
        ambiente,
        execucao: createExecutionContext(),
        agora: AGORA.getTime(),
      }),
    ).rejects.toThrow(/uploads/)
  })
})

describe('cadência', () => {
  it('fora das 03:00 só apaga as contas vencidas (exclusão em até 24 h); às 03:00, tudo', async () => {
    const d1 = bancoDeTeste()
    const dono = await criarUsuarioDeTeste(d1)
    const { documentoId } = await upload(dono, shaUnico(), new Date(AGORA.getTime() - 100 * DIA))
    const sai = await criarUsuarioDeTeste(d1)
    // Pedido há 23 h 50 min: o prazo de graça (23 h 45 min) já venceu.
    await apagarConta(d1, sai, new Date(AGORA.getTime() - (23 * 60 + 50) * 60_000))
    const { ambiente, sim } = montagem()
    const rotina = criarModulo({ fetch: sim.fetch }).rotina!
    vi.spyOn(console, 'log').mockImplementation(() => {})

    // 10:15 em São Paulo.
    const dezEQuinze = Date.parse('2027-06-01T13:15:00.000Z')
    await rotina({
      ambiente,
      execucao: createExecutionContext(),
      agora: dezEQuinze,
      agendadoPara: dezEQuinze,
    })
    expect(await doUsuario(d1, sai).eu()).toBeNull()
    const vivo = entreUsuarios(d1, 'teste: upload ainda existe')
    expect(await vivo.contar(documento, eq(documento.id, documentoId))).toBe(1)

    // 03:00 em São Paulo do dia seguinte: a retenção roda.
    const tresHoras = Date.parse('2027-06-02T06:00:00.000Z')
    await rotina({
      ambiente,
      execucao: createExecutionContext(),
      agora: tresHoras,
      agendadoPara: tresHoras,
    })
    expect(await vivo.contar(documento, eq(documento.id, documentoId))).toBe(0)
  })
})

describe('órfãos no R2 (pedido #89 b)', () => {
  it('só as chaves de conteúdo viram sha256', () => {
    const sha = 'a'.repeat(64)
    expect(sha256DaChave(chaveDoPdf(sha))).toBe(sha)
    expect(sha256DaChave(chaveDoTexto(sha))).toBe(sha)
    expect(sha256DaChave(`fotos/imv_1/1.webp`)).toBeNull()
    expect(sha256DaChave(`pdfs/${sha}.pdf.bak`)).toBeNull()
  })

  it('apaga pdfs/ e textos/ sem documento e com idade mínima; o que tem dono ou é novo fica', async () => {
    const d1 = bancoDeTeste()
    const ana = await criarUsuarioDeTeste(d1, 'orfaos')
    const orfao = shaUnico()
    const comDono = shaUnico()
    await guardarNoR2(orfao)
    await upload(ana, comDono, new Date(AGORA.getTime() - 5 * DIA))
    await env.ARQUIVOS.put('fotos/imv_orfao/1.webp', 'foto')
    const { ambiente, sim } = montagem()

    // Rodando "agora" (relógio real), os objetos acabaram de subir: menos de 7 dias, nada sai.
    const hoje = await rodarManutencao(ambiente, new Date(), { fetch: sim.fetch })
    expect(hoje.falhas).toEqual([])
    expect(await existe(chaveDoPdf(orfao))).toBe(true)

    // Em AGORA (meses depois do upload no R2): o órfão sai, o do upload vivo e a foto ficam.
    const resumo = await rodarManutencao(ambiente, AGORA, { fetch: sim.fetch })
    expect(resumo.falhas).toEqual([])
    expect(resumo.orfaosApagados).toBeGreaterThanOrEqual(2)
    expect(await existe(chaveDoPdf(orfao))).toBe(false)
    expect(await existe(chaveDoTexto(orfao))).toBe(false)
    expect(await existe(chaveDoPdf(comDono))).toBe(true)
    expect(await existe(chaveDoTexto(comDono))).toBe(true)
    expect(await existe('fotos/imv_orfao/1.webp')).toBe(true)
  })
})
