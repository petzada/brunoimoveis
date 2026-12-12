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
import { simuladorEmMemoria } from '../../../simulador/src/memoria'
import type { EmailRecebido } from '../../../simulador/src/simulador'
import { MODULOS } from '../registro'
import { criarModulo, modulo } from './index'
import { rodarManutencao } from './manutencao'

const AGORA = new Date('2027-06-01T06:00:00.000Z')
const DIA = 86_400_000
let sequencia = 0
const shaUnico = () => (++sequencia).toString(16).padStart(64, 'e')

function montagem(ARQUIVOS = env.ARQUIVOS) {
  const sim = simuladorEmMemoria()
  const ambiente = {
    ...env,
    ARQUIVOS,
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
  return { sim, ambiente, emails, rodar }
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

    const { rodar, emails } = montagem()
    const resumo = await rodar()

    expect(resumo.contas).toBe(1)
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

    // Rodar de novo não acha mais nada.
    expect((await rodar()).contas).toBe(0)
  })

  it('sem e-mail configurado, a conta sai mesmo assim', async () => {
    const d1 = bancoDeTeste()
    const sai = await criarUsuarioDeTeste(d1)
    await apagarConta(d1, sai, new Date(AGORA.getTime() - 2 * DIA))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const resumo = await rodarManutencao({ ...env } as unknown as AmbienteDoMotor, AGORA)
    expect(resumo).toMatchObject({ contas: 1, emailsNaoEnviados: 1, falhas: [] })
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
    const { ambiente, sim, emails } = montagem(quebrado)

    const resumo = await rodarManutencao(ambiente, AGORA, { fetch: sim.fetch })
    expect(resumo.falhas).toContain('uploads')
    // A etapa das contas rodou (a conta saiu do D1 e o aviso saiu), mesmo com o R2 falhando.
    expect(await doUsuario(d1, sai).eu()).toBeNull()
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
