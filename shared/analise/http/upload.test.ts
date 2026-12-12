// Rotas do upload F8 (B7) contra o D1 e o R2 de teste: arquivo e link (download simulado, com
// robots, anti-bot e anti-SSRF), validações, PDF repetido (#78 c), cota (#78 d), fila `analise` e
// isolamento entre usuários. Nada sai para a rede. Dados sintéticos.
import { env } from 'cloudflare:workers'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { EDITAL_SFI } from '../../../fixtures/analise/documentos'
import { pdfSintetico } from '../../../fixtures/analise/pdf-sintetico'
import { chaveDoPdf, sha256DoConteudo } from '../../contratos/arquivos'
import type { MensagensDasFilas } from '../../contratos/filas'
import { novoId } from '../../contratos/ids'
import { erroDaApiSchema } from '../../contratos/respostas'
import { situacaoDoUploadSchema, TAMANHO_MAXIMO_DO_UPLOAD } from '../../contratos/upload'
import { periodoDaCota, situacaoDaCota } from '../../cotas'
import { marcarAnaliseFalhou } from '../../db/analises'
import { doUsuario } from '../../db/dono'
import { analise, cotaUso, documento } from '../../db/schema'
import { criarUsuarioDeTeste, testarIsolamento } from '../../db/testes/isolamento'
import type { AmbienteDasRotas, SessaoDasRotas } from './comum'
import { tratarSituacao, tratarUpload, tratarUploads } from './upload'

let sequencia = 0
/** PDF sintético único por teste (o sha256 é por conteúdo). */
const pdfUnico = () => pdfSintetico([...EDITAL_SFI, `Controle ${++sequencia} ${Math.random()}`])

function ambienteDeTeste() {
  const enviadas: MensagensDasFilas['analise'][] = []
  const ambiente = {
    ...env,
    FILA_ANALISE: { send: vi.fn(async (m: MensagensDasFilas['analise']) => void enviadas.push(m)) },
  } as unknown as AmbienteDasRotas
  return { ambiente, enviadas }
}

const sessao = (usuarioId: string, ambiente: AmbienteDasRotas): SessaoDasRotas => ({
  usuarioId,
  ambiente,
})

function pedidoDeArquivo(pdf: Uint8Array, declaracao: string | null = 'true') {
  const formulario = new FormData()
  formulario.append(
    'arquivo',
    new File([pdf as BlobPart], 'edital.pdf', { type: 'application/pdf' }),
  )
  if (declaracao !== null) formulario.append('declaraDireitoDeUso', declaracao)
  return new Request('https://leiloes.teste/api/uploads', { method: 'POST', body: formulario })
}

const pedidoDeLink = (corpo: unknown) =>
  new Request('https://leiloes.teste/api/uploads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(corpo),
  })

/** Site simulado: `rotas[url]` → resposta (o resto: 404). Guarda as URLs pedidas. */
function siteSimulado(rotas: Record<string, () => Response>) {
  const pedidas: string[] = []
  const buscar = vi.fn(async (url: string, init?: RequestInit) => {
    pedidas.push(url)
    expect(init?.redirect).toBe('manual')
    expect(new Headers(init?.headers).get('user-agent')).toMatch(/LeiloesBot/)
    return rotas[url]?.() ?? new Response('não achei', { status: 404 })
  })
  return { buscar, pedidas }
}

async function erro(resposta: Response) {
  return { status: resposta.status, corpo: erroDaApiSchema.parse(await resposta.json()) }
}

const usadosNoUpload = async (usuarioId: string) =>
  (await situacaoDaCota(env.DB, usuarioId, 'upload')).usados

describe('POST /api/uploads (arquivo)', () => {
  it('aceita o PDF: grava no R2, cria documento e análise pendente, enfileira e gasta a cota', async () => {
    const { ambiente, enviadas } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'upload')
    const pdf = pdfUnico()
    const resposta = await tratarUpload(pedidoDeArquivo(pdf), sessao(usuarioId, ambiente))
    expect(resposta.status).toBe(202)
    const { analiseId } = (await resposta.json()) as { analiseId: string }
    const sha256 = await sha256DoConteudo(pdf)
    expect(await env.ARQUIVOS.head(chaveDoPdf(sha256))).not.toBeNull()
    const linha = await doUsuario(env.DB, usuarioId).primeiro(analise, eq(analise.id, analiseId))
    expect(linha).toMatchObject({ status: 'pendente', imovelId: null })
    expect(enviadas).toEqual([
      { imovelId: null, documentoIds: linha!.documentoIds, modo: 'imediato', usuarioId },
    ])
    expect(await usadosNoUpload(usuarioId)).toBe(1)

    const situacao = situacaoDoUploadSchema.parse(
      await (
        await tratarSituacao(
          new Request('https://leiloes.teste/x'),
          sessao(usuarioId, ambiente),
          analiseId,
        )
      ).json(),
    )
    expect(situacao.etapa).toBe('lendo_documento')
    expect(situacao.motivoDaFalha).toBeNull()
    expect(situacao.apagarEm).not.toBeNull()
    const lista = (await (
      await tratarUploads(new Request('https://leiloes.teste/x'), sessao(usuarioId, ambiente))
    ).json()) as { analiseId: string }[]
    expect(lista.map((u) => u.analiseId)).toEqual([analiseId])
  })

  it('PDF repetido devolve a análise que já existe (200), sem gastar cota nem enfileirar (#78 c)', async () => {
    const { ambiente, enviadas } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'repetido')
    const pdf = pdfUnico()
    const primeira = (await (
      await tratarUpload(pedidoDeArquivo(pdf), sessao(usuarioId, ambiente))
    ).json()) as { analiseId: string }
    const repetida = await tratarUpload(pedidoDeArquivo(pdf), sessao(usuarioId, ambiente))
    expect(repetida.status).toBe(200)
    expect(await repetida.json()).toEqual(primeira)
    expect(enviadas).toHaveLength(1)
    expect(await usadosNoUpload(usuarioId)).toBe(1)

    // A anterior falhou: vale como upload novo.
    await marcarAnaliseFalhou(env.DB, usuarioId, primeira.analiseId, 'teste')
    const nova = await tratarUpload(pedidoDeArquivo(pdf), sessao(usuarioId, ambiente))
    expect(nova.status).toBe(202)
    expect(((await nova.json()) as { analiseId: string }).analiseId).not.toBe(primeira.analiseId)
    expect(await usadosNoUpload(usuarioId)).toBe(2)
  })

  it('recusa sem declaração, não-PDF e arquivo grande, sem gastar cota', async () => {
    const { ambiente, enviadas } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'recusas')
    const casos: [Request, number, string][] = [
      [pedidoDeArquivo(pdfUnico(), null), 400, 'sem_declaracao'],
      [pedidoDeArquivo(pdfUnico(), 'false'), 400, 'sem_declaracao'],
      [
        pedidoDeArquivo(new TextEncoder().encode('<html>não sou PDF</html>')),
        415,
        'arquivo_invalido',
      ],
      [
        new Request('https://leiloes.teste/api/uploads', {
          method: 'POST',
          headers: {
            'content-type': 'multipart/form-data; boundary=x',
            'content-length': String(TAMANHO_MAXIMO_DO_UPLOAD * 2),
          },
          body: '--x--',
        }),
        413,
        'arquivo_grande',
      ],
      [
        new Request('https://leiloes.teste/api/uploads', { method: 'POST', body: 'texto' }),
        400,
        'pedido_invalido',
      ],
    ]
    for (const [pedido, status, codigo] of casos) {
      const lido = await erro(await tratarUpload(pedido, sessao(usuarioId, ambiente)))
      expect(lido.status, codigo).toBe(status)
      expect(lido.corpo.codigo).toBe(codigo)
    }
    expect(enviadas).toEqual([])
    expect(await usadosNoUpload(usuarioId)).toBe(0)
  })

  it('corpo sem content-length acima do teto → 413 sem ler tudo na memória', async () => {
    const { ambiente, enviadas } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'sem-tamanho')
    const pedaco = new Uint8Array(1024 * 1024)
    let enviados = 0
    const corpo = new ReadableStream<Uint8Array>({
      pull(controle) {
        if (enviados * pedaco.byteLength > TAMANHO_MAXIMO_DO_UPLOAD * 2) return controle.close()
        enviados++
        controle.enqueue(pedaco)
      },
    })
    const pedido = new Request('https://leiloes.teste/api/uploads', {
      method: 'POST',
      headers: { 'content-type': 'multipart/form-data; boundary=x' },
      body: corpo,
      duplex: 'half',
    } as RequestInit)
    expect(pedido.headers.get('content-length')).toBeNull()
    const lido = await erro(await tratarUpload(pedido, sessao(usuarioId, ambiente)))
    expect(lido.status).toBe(413)
    expect(lido.corpo.codigo).toBe('arquivo_grande')
    // Parou logo depois do teto (30 MB + folga), sem consumir o resto do envio.
    expect(enviados * pedaco.byteLength).toBeLessThan(
      TAMANHO_MAXIMO_DO_UPLOAD + 4 * pedaco.byteLength,
    )
    expect(enviadas).toEqual([])
    expect(await usadosNoUpload(usuarioId)).toBe(0)
  })

  it('cota esgotada → 403 com a cota; limite de taxa → 429', async () => {
    const { ambiente } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'cota-upload')
    const situacao = await situacaoDaCota(env.DB, usuarioId, 'upload')
    await doUsuario(env.DB, usuarioId).inserir(cotaUso, {
      recurso: 'upload',
      periodo: periodoDaCota(situacao.plano, new Date()),
      usados: situacao.limite,
    })
    const esgotada = await erro(
      await tratarUpload(pedidoDeArquivo(pdfUnico()), sessao(usuarioId, ambiente)),
    )
    expect(esgotada.status).toBe(403)
    expect(esgotada.corpo).toMatchObject({ codigo: 'cota_esgotada', cota: { restantes: 0 } })

    const taxa = await erro(
      await tratarUpload(pedidoDeArquivo(pdfUnico()), sessao(usuarioId, ambiente), {
        limite: { permitir: () => false },
      }),
    )
    expect(taxa.status).toBe(429)
  })

  it('falha ao enfileirar: a cota volta e a análise fica `falhou`', async () => {
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'fila-caiu')
    const ambiente = {
      ...env,
      FILA_ANALISE: { send: vi.fn(async () => Promise.reject(new Error('fila fora do ar'))) },
    } as unknown as AmbienteDasRotas
    const resposta = await tratarUpload(pedidoDeArquivo(pdfUnico()), sessao(usuarioId, ambiente), {
      log: () => {},
    })
    expect(resposta.status).toBe(500)
    expect(await usadosNoUpload(usuarioId)).toBe(0)
    const linhas = await doUsuario(env.DB, usuarioId).selecionar(analise)
    expect(linhas.map((l) => l.status)).toEqual(['falhou'])
  })
})

describe('POST /api/uploads (link)', () => {
  const LINK = 'https://editais.example.com/edital-0001.pdf'

  it('baixa o PDF respeitando o robots e grava a origem', async () => {
    const { ambiente } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'link')
    const pdf = pdfUnico()
    const site = siteSimulado({
      'https://editais.example.com/robots.txt': () =>
        new Response('User-agent: *\nDisallow: /privado/'),
      [LINK]: () =>
        new Response(pdf as BodyInit, { headers: { 'content-type': 'application/pdf' } }),
    })
    const resposta = await tratarUpload(
      pedidoDeLink({ link: LINK, declaraDireitoDeUso: true }),
      sessao(usuarioId, ambiente),
      { fetchDoLink: site.buscar },
    )
    expect(resposta.status).toBe(202)
    expect(site.pedidas).toEqual(['https://editais.example.com/robots.txt', LINK])
    const [doc] = await doUsuario(env.DB, usuarioId).selecionar(documento)
    expect(doc).toMatchObject({
      urlOrigem: LINK,
      origem: 'upload',
      sha256: await sha256DoConteudo(pdf),
    })
  })

  it('robots que proíbe, 403, desafio anti-bot e página HTML → 422 link_inacessivel, sem contornar', async () => {
    const { ambiente } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'link-recusado')
    const cenarios: Record<string, Record<string, () => Response>> = {
      robots: {
        'https://editais.example.com/robots.txt': () => new Response('User-agent: *\nDisallow: /'),
      },
      robotsRedirecionado: {
        'https://editais.example.com/robots.txt': () =>
          new Response(null, {
            status: 301,
            headers: { location: 'https://www.editais.example.com/robots.txt' },
          }),
        'https://www.editais.example.com/robots.txt': () =>
          new Response('User-agent: *\nDisallow: /'),
      },
      robotsParaRedeInterna: {
        'https://editais.example.com/robots.txt': () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://127.0.0.1/robots.txt' },
          }),
      },
      proibido: { [LINK]: () => new Response('proibido', { status: 403 }) },
      desafio: {
        [LINK]: () =>
          new Response(null, {
            status: 302,
            headers: { location: 'https://validate.perfdrive.com/x' },
          }),
      },
      captcha: {
        [LINK]: () =>
          new Response('<html>captcha</html>', { headers: { 'content-type': 'text/html' } }),
      },
      naoPdf: {
        [LINK]: () =>
          new Response('não sou pdf', { headers: { 'content-type': 'application/pdf' } }),
      },
    }
    for (const [nome, rotas] of Object.entries(cenarios)) {
      const site = siteSimulado(rotas)
      const lido = await erro(
        await tratarUpload(
          pedidoDeLink({ link: LINK, declaraDireitoDeUso: true }),
          sessao(usuarioId, ambiente),
          {
            fetchDoLink: site.buscar,
            log: () => {},
          },
        ),
      )
      expect(lido.status, nome).toBe(422)
      expect(lido.corpo.codigo, nome).toBe('link_inacessivel')
      // Uma tentativa só, sem insistir nem trocar de User-Agent.
      expect(site.pedidas.filter((url) => url === LINK).length, nome).toBeLessThanOrEqual(1)
      // Robots proibido (direto ou depois do salto) não chega a pedir o PDF; nada vai a IP.
      if (nome.startsWith('robots')) expect(site.pedidas, nome).not.toContain(LINK)
      expect(
        site.pedidas.some((url) => url.includes('127.0.0.1')),
        nome,
      ).toBe(false)
    }
    expect(await usadosNoUpload(usuarioId)).toBe(0)
  })

  it('anti-SSRF: link inseguro e redirecionamento para IP ou http → link_invalido', async () => {
    const { ambiente } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'ssrf')
    for (const link of [
      'http://editais.example.com/a.pdf',
      'https://127.0.0.1/a.pdf',
      'https://localhost/a.pdf',
      'https://usuario:senha@editais.example.com/a.pdf',
    ]) {
      const lido = await erro(
        await tratarUpload(
          pedidoDeLink({ link, declaraDireitoDeUso: true }),
          sessao(usuarioId, ambiente),
        ),
      )
      expect(lido.corpo.codigo, link).toBe('link_invalido')
    }
    for (const destino of ['https://169.254.169.254/latest', 'http://editais.example.com/b.pdf']) {
      const site = siteSimulado({
        [LINK]: () => new Response(null, { status: 302, headers: { location: destino } }),
      })
      const lido = await erro(
        await tratarUpload(
          pedidoDeLink({ link: LINK, declaraDireitoDeUso: true }),
          sessao(usuarioId, ambiente),
          {
            fetchDoLink: site.buscar,
            log: () => {},
          },
        ),
      )
      expect(lido.corpo.codigo, destino).toBe('link_invalido')
      expect(site.pedidas.some((url) => url.includes('169.254') || url.startsWith('http:'))).toBe(
        false,
      )
    }
  })

  it('link sem declaração → 400 sem_declaracao, sem baixar', async () => {
    const { ambiente } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'link-sem-decl')
    const site = siteSimulado({})
    const lido = await erro(
      await tratarUpload(pedidoDeLink({ link: LINK }), sessao(usuarioId, ambiente), {
        fetchDoLink: site.buscar,
      }),
    )
    expect(lido.corpo.codigo).toBe('sem_declaracao')
    expect(site.pedidas).toEqual([])
  })

  it('arquivo grande pelo link → 413 arquivo_grande', async () => {
    const { ambiente } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'link-grande')
    const site = siteSimulado({
      [LINK]: () =>
        new Response('%PDF-1.4', {
          headers: {
            'content-type': 'application/pdf',
            'content-length': String(TAMANHO_MAXIMO_DO_UPLOAD + 1),
          },
        }),
    })
    const lido = await erro(
      await tratarUpload(
        pedidoDeLink({ link: LINK, declaraDireitoDeUso: true }),
        sessao(usuarioId, ambiente),
        {
          fetchDoLink: site.buscar,
          log: () => {},
        },
      ),
    )
    expect(lido.status).toBe(413)
    expect(lido.corpo.codigo).toBe('arquivo_grande')
  })
})

describe('GET /api/analises/:id', () => {
  it('upload que falhou devolve o código do motivo, nunca o detalhe interno (#80)', async () => {
    const { ambiente } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'motivo')
    const { analiseId } = (await (
      await tratarUpload(pedidoDeArquivo(pdfUnico()), sessao(usuarioId, ambiente))
    ).json()) as { analiseId: string }
    await marcarAnaliseFalhou(
      env.DB,
      usuarioId,
      analiseId,
      'paginas_demais: 412 páginas (máximo 300)',
    )
    const resposta = await tratarSituacao(
      new Request('https://leiloes.teste/x'),
      sessao(usuarioId, ambiente),
      analiseId,
    )
    const texto = await resposta.text()
    const situacao = situacaoDoUploadSchema.parse(JSON.parse(texto))
    expect(situacao).toMatchObject({ etapa: 'falhou', motivoDaFalha: 'paginas_demais' })
    expect(texto).not.toContain('412')
  })

  it('id malformado ou inexistente → 404', async () => {
    const { ambiente } = ambienteDeTeste()
    const usuarioId = await criarUsuarioDeTeste(env.DB, 'situacao')
    for (const id of ['nada', novoId('ana')]) {
      const resposta = await tratarSituacao(
        new Request('https://leiloes.teste/x'),
        sessao(usuarioId, ambiente),
        id,
      )
      expect(resposta.status).toBe(404)
    }
  })
})

// Isolamento (AGENTS.md regra 8): B não vê a situação nem a lista dos uploads de A, e mandar o
// mesmo PDF de A não devolve a análise de A (cria a de B).
testarIsolamento('upload F8 (rotas)', {
  async semear(_d1, usuarioA) {
    const { ambiente } = ambienteDeTeste()
    const pdf = pdfUnico()
    const resposta = await tratarUpload(pedidoDeArquivo(pdf), sessao(usuarioA, ambiente))
    const { analiseId } = (await resposta.json()) as { analiseId: string }
    return { analiseId, pdf }
  },
  tentativas: {
    'ver a situação do upload de A': async (_d1, b, { analiseId }) => {
      const resposta = await tratarSituacao(
        new Request('https://leiloes.teste/x'),
        sessao(b, ambienteDeTeste().ambiente),
        analiseId,
      )
      return resposta.ok ? resposta.json() : null
    },
    'listar os uploads de A': async (_d1, b) =>
      (
        await tratarUploads(
          new Request('https://leiloes.teste/x'),
          sessao(b, ambienteDeTeste().ambiente),
        )
      ).json(),
    'receber a análise de A mandando o mesmo PDF': async (_d1, b, { pdf, analiseId }) => {
      const resposta = await tratarUpload(
        pedidoDeArquivo(pdf),
        sessao(b, ambienteDeTeste().ambiente),
      )
      const corpo = (await resposta.json()) as { analiseId: string }
      return corpo.analiseId === analiseId ? corpo : null
    },
  },
})
