// E2E das telas da fatia 7 (mockups aprovados em 14/12): páginas de texto e glossário, conta e perfis,
// ficha de Licitação Aberta → /analisar → edital enviado (itens 7 e 9 do M0), Pergunte com citação e
// "o edital não informa" (item 8), favoritos e comparação (item 10) e o painel /interno com a correção
// de um campo que volta à ficha (item 12). Dados sintéticos (D38): o motor não roda no e2e, então o
// teste grava no D1 e no R2 locais o que ele gravaria. O chat usa o simulador da Anthropic.
// Roda com `pnpm build && pnpm e2e`.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Cookie, type Page } from '@playwright/test'
import { camposVazios } from '../shared/contratos/analise'

const SIMULADOR = 'http://localhost:8788'
const FUNDADOR_E2E = 'fundador-e2e@exemplo.invalid'
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

function wrangler(argumentos: string[]): void {
  execFileSync(pnpm, ['exec', 'wrangler', ...argumentos], {
    stdio: 'pipe',
    shell: process.platform === 'win32',
  })
}

function comArquivo(conteudo: string, usar: (arquivo: string) => void): void {
  const pasta = mkdtempSync(join(tmpdir(), 'e2e-fatia7-'))
  const arquivo = join(pasta, 'dados')
  writeFileSync(arquivo, conteudo)
  try {
    usar(arquivo)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

const sql = (comandos: string) =>
  comArquivo(comandos, (arquivo) =>
    wrangler(['d1', 'execute', 'leiloes', '--local', `--file=${arquivo}`]),
  )
const noR2 = (chave: string, conteudo: unknown) =>
  comArquivo(JSON.stringify(conteudo), (arquivo) =>
    wrangler(['r2', 'object', 'put', `leiloes/${chave}`, '--local', `--file=${arquivo}`]),
  )
const aspas = (texto: string) => `'${texto.replaceAll("'", "''")}'`

/** Id no formato de `novoId` (ULID, sem I, L, O, U): as rotas validam o formato. */
const id = (prefixo: string, sufixo: string) => `${prefixo}_E2E7${sufixo.padStart(22, '0')}`

const IMV_CHAT = id('imv', 'CHAT')
const IMV_ABERTA = id('imv', 'ABERTA')
const IMV_REV = id('imv', 'REV')
const FAVORITOS = [id('imv', 'FAV1'), id('imv', 'FAV2'), id('imv', 'FAV3')]
const DOC_EDITAL = id('doc', 'EDT')
const ANA_CHAT = id('ana', 'CHAT')
const ANA_REV = id('ana', 'REV')
const REVISAO = id('rev', 'REV1')
// Segunda revisão aberta da mesma análise: garante a "próxima" da fila mesmo com o banco vazio do CI.
const REVISAO_2 = id('rev', 'REV2')
const SHA_EDITAL = 'e2e7'.padEnd(64, '3')

const IMOVEIS = [
  { id: IMV_CHAT, bairro: 'Mooca', modalidade: 'venda_direta_online', quartos: 2 },
  { id: IMV_ABERTA, bairro: 'Tatuapé', modalidade: 'licitacao_aberta', quartos: 2 },
  { id: IMV_REV, bairro: 'Lapa', modalidade: 'venda_direta_online', quartos: 3 },
  ...FAVORITOS.map((imovel, n) => ({
    id: imovel,
    bairro: ['Santana', 'Butantã', 'Saúde'][n]!,
    modalidade: 'venda_direta_online',
    quartos: n + 1,
  })),
]

const EDITAL = {
  paginas: [
    '1. DO OBJETO\nVenda de apartamento sintético de teste, com 2 quartos e 1 vaga.',
    '2. DA SITUAÇÃO DO IMÓVEL\nO imóvel encontra-se ocupado, cabendo ao adquirente as providências de desocupação.',
    '3. DAS DESPESAS\nO arrematante pagará ao leiloeiro a comissão de 5% (cinco por cento).',
  ],
  escaneadas: [],
  mapaCifrado: null,
}

/** Resultado financeiro sintético da compatibilidade (o que o motor gravaria). */
function financeiro(necessario: number) {
  return JSON.stringify({
    itens: [
      {
        chave: 'lance',
        rotulo: 'Lance mínimo',
        valorCentavos: 18_000_000,
        origem: 'csv',
        momento: 'aquisicao',
      },
      {
        chave: 'comissao',
        rotulo: 'Comissão, 5%',
        valorCentavos: 900_000,
        origem: 'regra',
        momento: 'aquisicao',
      },
    ],
    custoAquisicaoCentavos: 18_900_000,
    custoTotalCentavos: 18_900_000,
    dinheiroNecessarioCentavos: necessario,
    valorMercadoCentavos: 30_000_000,
    valorMercadoOrigem: 'avaliacao',
    lucroLiquidoCentavos: 5_000_000,
    margemLiquida: 0.2,
    lanceMaximoCentavos: 21_000_000,
    avisos: [],
  })
}

function camposComOcupacao(status: 'verificado' | 'nao_verificado') {
  const campos = camposVazios('haiku') as unknown as Record<string, unknown>
  campos.ocupacao = {
    valor: 'ocupado',
    status,
    origem: 'haiku',
    citacoes: [{ documentoId: DOC_EDITAL, pagina: 2, trecho: 'o imóvel encontra-se ocupado' }],
  }
  return JSON.stringify(campos)
}

// Pedido de link mágico: no máximo 5 por minuto por IP. Esta suíte usa um IP de documentação
// (RFC 5737) próprio, como as outras.
test.use({
  extraHTTPHeaders: { 'cf-connecting-ip': '192.0.2.30', 'x-forwarded-for': '192.0.2.30' },
})

test.beforeAll(() => {
  sql(
    [
      `update imovel set analise_id = null where id like 'imv_E2E7%';`,
      `delete from campo_revisao where id like 'rev_E2E7%';`,
      `delete from analise where id like 'ana_E2E7%';`,
      `delete from favorito where imovel_id like 'imv_E2E7%';`,
      `delete from compatibilidade where imovel_id like 'imv_E2E7%';`,
      `delete from imovel_documento where imovel_id like 'imv_E2E7%';`,
      `delete from documento where id like 'doc_E2E7%';`,
      `delete from imovel_fts where imovel_id like 'imv_E2E7%';`,
      `delete from imovel where id like 'imv_E2E7%';`,
      ...IMOVEIS.map(
        (i, n) =>
          `insert into imovel_fts (imovel_id, endereco, bairro, cidade, descricao) values (${aspas(i.id)}, ${aspas(`Rua Sintética, ${n + 70}`)}, ${aspas(i.bairro)}, 'São Paulo', null);`,
      ),
      ...IMOVEIS.map(
        (i, n) =>
          `insert into imovel (id, fonte_id, chave_fonte, modalidade, status, uf, cidade, bairro, endereco, tipo, quartos, vagas, area_privativa_m2, preco_centavos, avaliacao_centavos, lat, lng, link_oficial) values (${aspas(i.id)}, 'caixa', ${aspas(i.id)}, ${aspas(i.modalidade)}, 'ativo', 'SP', 'São Paulo', ${aspas(i.bairro)}, ${aspas(`Rua Sintética, ${n + 70}`)}, 'apartamento', ${i.quartos}, 1, 60, ${18_000_000 + n * 1_000_000}, 30000000, -23.55, -46.6, 'https://exemplo.invalid/imovel');`,
      ),
      `insert into documento (id, tipo, origem, url_origem, sha256, r2_key, paginas, paginas_escaneadas, texto_r2_key, texto_status) values (${aspas(DOC_EDITAL)}, 'edital', 'coleta', 'https://exemplo.invalid/edital.pdf', ${aspas(SHA_EDITAL)}, ${aspas(`pdfs/${SHA_EDITAL}.pdf`)}, 3, 0, ${aspas(`textos/${SHA_EDITAL}.json`)}, 'pronto');`,
      `insert into imovel_documento (imovel_id, documento_id, papel) values (${aspas(IMV_CHAT)}, ${aspas(DOC_EDITAL)}, 'edital'), (${aspas(IMV_REV)}, ${aspas(DOC_EDITAL)}, 'edital');`,
      `insert into analise (id, imovel_id, documento_ids, campos, riscos, resumo, versao_prompt, modelos, custo_usd, status, concluida_em) values (${aspas(ANA_CHAT)}, ${aspas(IMV_CHAT)}, ${aspas(JSON.stringify([DOC_EDITAL]))}, ${aspas(camposComOcupacao('verificado'))}, '[]', 'Apartamento ocupado; a comissão do leiloeiro é de 5%.', 'extracao.v1', '["haiku"]', 0.01, 'concluida', '2026-12-13T08:00:00.000Z');`,
      `insert into analise (id, imovel_id, documento_ids, campos, riscos, resumo, versao_prompt, modelos, custo_usd, status, concluida_em) values (${aspas(ANA_REV)}, ${aspas(IMV_REV)}, ${aspas(JSON.stringify([DOC_EDITAL]))}, ${aspas(camposComOcupacao('nao_verificado'))}, '[]', 'Apartamento ocupado.', 'extracao.v1', '["haiku"]', 0.01, 'concluida', '2026-12-13T08:00:00.000Z');`,
      `update imovel set analise_id = ${aspas(ANA_CHAT)} where id = ${aspas(IMV_CHAT)};`,
      `update imovel set analise_id = ${aspas(ANA_REV)} where id = ${aspas(IMV_REV)};`,
      `insert into campo_revisao (id, analise_id, campo, motivo, valor_sugerido, criado_em) values (${aspas(REVISAO)}, ${aspas(ANA_REV)}, 'ocupacao', 'divergencia_jev', '"ocupado"', '2026-12-13T09:00:00.000Z');`,
      `insert into campo_revisao (id, analise_id, campo, motivo, valor_sugerido, criado_em) values (${aspas(REVISAO_2)}, ${aspas(ANA_REV)}, 'comissao_leiloeiro', 'valor_fora_do_trecho', '0.05', '2026-12-13T09:05:00.000Z');`,
    ].join('\n'),
  )
  noR2(`textos/${SHA_EDITAL}.json`, EDITAL)
})

// Sessão reaproveitada entre os testes do arquivo: o link mágico tem limite de 5 por minuto por
// e-mail, e as outras suítes também entram com o mesmo usuário.
let cookiesDaSessao: Cookie[] | null = null

async function entrar(page: Page): Promise<string> {
  if (cookiesDaSessao) {
    await page.context().addCookies(cookiesDaSessao)
    return perfilDoUsuario(page)
  }
  // As suítes anteriores podem ter gastado o limite do minuto: tenta de novo até ele passar.
  await expect(async () => {
    await page.goto('/entrar?volta=/inicio')
    await page.getByLabel('E-mail').fill(FUNDADOR_E2E)
    await page.getByRole('button', { name: 'Receber link', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Confira seu e-mail' })).toBeVisible({
      timeout: 5_000,
    })
  }).toPass({ intervals: [15_000], timeout: 150_000 })
  const email = await page.request.get(`${SIMULADOR}/millionsend/ultimo?para=${FUNDADOR_E2E}`)
  const { texto } = (await email.json()) as { texto: string }
  await page.goto(texto.match(/https?:\/\/\S+/)![0])
  await page.waitForURL(/\/(inicio|comecar)/)
  cookiesDaSessao = await page.context().cookies()
  return perfilDoUsuario(page)
}

async function perfilDoUsuario(page: Page): Promise<string> {
  const lerPerfis = async () =>
    ((await (await page.request.get('/api/perfis')).json()) as { perfis: { id: string }[] }).perfis
  if ((await lerPerfis()).length === 0) {
    const criado = await page.request.post('/api/perfis', {
      data: {
        objetivo: 'revender',
        dinheiroDisponivelCentavos: 5_000_000,
        financiamento: 'nao',
        bairros: [],
      },
    })
    expect(criado.status()).toBe(201)
  }
  return (await lerPerfis())[0]!.id
}

test.describe.configure({ timeout: 240_000 })

test('páginas de texto e glossário público', async ({ page }) => {
  await page.goto('/termos')
  await expect(page.getByRole('heading', { level: 1, name: 'Termos de uso' })).toBeVisible()
  await page.goto('/privacidade')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Política de privacidade' }),
  ).toBeVisible()
  await expect(page.getByText('Marct Tecnologia').first()).toBeVisible()
  await page.goto('/glossario')
  await expect(page.getByRole('heading', { level: 1, name: 'Glossário do leilão' })).toBeVisible()
  await page.locator('a[href="/glossario/arrematacao"]').first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Arrematação' })).toBeVisible()
})

test('conta e perfis', async ({ page }) => {
  test.setTimeout(240_000)
  await entrar(page)
  await page.goto('/conta')
  await expect(page.getByRole('heading', { level: 1, name: 'Conta' })).toBeVisible()
  await expect(page.getByText(FUNDADOR_E2E).first()).toBeVisible()
  await expect(page.getByRole('link', { name: 'Apagar minha conta' })).toBeVisible()
  await page.goto('/perfis')
  await expect(page.getByRole('heading', { level: 1, name: 'Meus perfis' })).toBeAttached()
  await expect(page.getByText('Novo perfil').first()).toBeVisible()
})

test('Licitação Aberta: regras da modalidade e CTA para subir o edital → edital enviado (itens 7 e 9)', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await entrar(page)
  await page.goto(`/imovel/${IMV_ABERTA}?aba=riscos`)
  await expect(page.getByText(/Regras gerais · Licitação aberta/i).first()).toBeVisible()
  await page.getByRole('link', { name: 'Subir o edital' }).click()
  await expect(page).toHaveURL(/\/analisar$/)

  // PDF sintético (só o cabeçalho e uma página com texto de teste).
  const pdf = Buffer.from(
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
  )
  // A declaração vem antes do arquivo; o clique antes da hidratação se perde (máquina lenta).
  const declaro = page.getByRole('checkbox', { name: /Declaro que posso usar este edital/ })
  await expect(async () => {
    await declaro.check()
    await expect(declaro).toBeChecked({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
  await page
    .getByLabel('Escolher o PDF do edital')
    .setInputFiles({ name: 'edital-sintetico.pdf', mimeType: 'application/pdf', buffer: pdf })
  await expect(page).toHaveURL(/\/analises\/ana_/, { timeout: 30_000 })
  await expect(page.getByRole('heading', { name: 'Analisando o edital' })).toBeVisible()

  // O "motor" conclui a análise do upload (como a fila `analise` gravaria).
  const analiseId = page.url().match(/ana_[0-9A-Z]+/)![0]
  sql(
    [
      `update documento set texto_status = 'pronto', paginas = 1 where id in (select value from analise, json_each(analise.documento_ids) where analise.id = ${aspas(analiseId)});`,
      `update analise set status = 'concluida', concluida_em = '2026-12-14T12:00:00.000Z', resumo = 'Edital sintético de teste.', campos = ${aspas(JSON.stringify(camposVazios('haiku')))}, riscos = '[]' where id = ${aspas(analiseId)};`,
    ].join('\n'),
  )
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Analisando o edital' })).toBeHidden()
  await expect(page.getByText('Só você vê').first()).toBeVisible()

  // "Apagar agora" apaga a análise e volta para /analisar.
  await page.getByRole('button', { name: 'Apagar agora' }).first().click()
  await page.getByRole('button', { name: 'Apagar análise' }).click()
  await expect(page).toHaveURL(/\/analisar$/)
  expect((await page.request.get(`/api/analises/${analiseId}`)).status()).toBe(404)
})

test('Pergunte: resposta com citação e "o edital não informa" (item 8)', async ({ page }) => {
  test.setTimeout(240_000)
  await page.request.post(`${SIMULADOR}/roteiros`, {
    data: {
      anthropic: [
        {
          quando: { contem: 'piscina', stream: true },
          resposta: { blocos: [{ texto: 'O edital não informa se o condomínio tem piscina.' }] },
        },
      ],
    },
  })
  try {
    await entrar(page)
    await page.goto(`/imovel/${IMV_CHAT}?aba=pergunte`)
    const pergunte = page.getByTestId('pergunte')
    await expect(pergunte).toBeVisible()
    const caixa = page.getByLabel('Sua pergunta')
    await expect(async () => {
      await caixa.fill('Quem paga a desocupação?')
      await expect(page.getByRole('button', { name: 'Enviar a pergunta' })).toBeEnabled({
        timeout: 2_000,
      })
    }).toPass({ timeout: 60_000 })
    await page.getByRole('button', { name: 'Enviar a pergunta' }).click()
    const citacao = pergunte.getByRole('button', { name: /p\. \d/ }).first()
    await expect(citacao).toBeVisible({ timeout: 30_000 })
    await citacao.click()
    await expect(pergunte.getByRole('link', { name: /Abrir página \d/ })).toBeVisible()

    await caixa.fill('O condomínio tem piscina?')
    await page.getByRole('button', { name: 'Enviar a pergunta' }).click()
    await expect(pergunte.locator('.nao-informa')).toContainText('O edital não informa', {
      timeout: 30_000,
    })
  } finally {
    await page.request.post(`${SIMULADOR}/roteiros`, { data: { anthropic: [] } })
  }
})

test('favoritos e comparação de 3 imóveis (item 10)', async ({ page }) => {
  test.setTimeout(240_000)
  const perfilId = await entrar(page)
  sql(
    FAVORITOS.map(
      (imovel, n) =>
        `insert or replace into compatibilidade (perfil_id, imovel_id, resultado, nota, motivos, financeiro) values (${aspas(perfilId)}, ${aspas(imovel)}, 'cabe', ${60 + n}, ${aspas(JSON.stringify([{ codigo: 'folga', texto: 'Sobra dinheiro', peso: 1 }]))}, ${aspas(financeiro(4_000_000 + n * 500_000))});`,
    ).join('\n'),
  )
  for (const imovel of FAVORITOS) {
    const resposta = await page.request.post('/api/favoritos', { data: { imovelId: imovel } })
    expect(resposta.ok()).toBe(true)
  }
  await page.goto('/favoritos')
  for (const bairro of ['Santana', 'Butantã', 'Saúde']) {
    await expect(page.getByText(bairro).first()).toBeVisible()
  }
  const marcar = page.getByRole('checkbox', { name: /^Comparar / })
  await expect(marcar).toHaveCount(3)
  await expect(async () => {
    for (const botao of await marcar.all()) {
      if ((await botao.getAttribute('aria-checked')) !== 'true') await botao.click()
    }
    await expect(page.getByRole('link', { name: 'Comparar 3 imóveis' })).toBeVisible({
      timeout: 2_000,
    })
  }).toPass({ timeout: 60_000 })
  await page.getByRole('link', { name: 'Comparar 3 imóveis' }).click()
  await expect(page).toHaveURL(/\/comparar\?ids=/)
  await expect(page.getByRole('heading', { name: 'Comparar 3 imóveis' })).toBeVisible()
  await expect(page.getByRole('table')).toBeVisible()
})

test('painel: corrigir um campo não verificado atualiza a ficha (item 12) e as telas abrem', async ({
  page,
}) => {
  test.setTimeout(240_000)
  await entrar(page)
  await page.goto(`/interno/revisoes/${REVISAO}`)
  await expect(page.getByRole('heading', { name: 'Revisões' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Ocupação' }).first()).toBeVisible()
  // O trecho citado aparece com a página e o visor do documento.
  await expect(page.getByText('o imóvel encontra-se ocupado').first()).toBeVisible()
  await expect(async () => {
    await page.getByRole('radio', { name: 'Desocupado', exact: true }).click()
    await expect(page.getByRole('radio', { name: 'Desocupado', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
      { timeout: 2_000 },
    )
  }).toPass({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Salvar e ir para a próxima' }).click()
  await expect(page.getByText('Campo corrigido: Ocupação')).toBeVisible({ timeout: 30_000 })
  await expect(page).toHaveURL(new RegExp(`/interno/revisoes/${REVISAO_2}`))

  // A ficha mostra o valor corrigido com o selo do especialista.
  await page.goto(`/imovel/${IMV_REV}`)
  await expect(page.getByTestId('campo-ocupacao')).toContainText('Desocupado')
  await expect(page.getByTestId('campo-ocupacao')).toContainText('Conferido por especialista')

  // As outras telas do painel abrem (fundador).
  for (const [caminho, titulo] of [
    ['/interno', 'Saúde'],
    ['/interno/fila', 'Fila e lotes'],
    ['/interno/reprocessar', 'Reprocessar análises'],
    ['/interno/premissas', 'Premissas'],
    ['/interno/regras', 'Regras de modalidade'],
    ['/interno/glossario', 'Glossário'],
    ['/interno/convites', 'Convites e lista de espera'],
    ['/interno/custos', 'Custos de IA'],
    ['/interno/metricas', 'Métricas do beta'],
    ['/interno/flags', 'Flags'],
  ] as const) {
    await page.goto(caminho)
    await expect(page.getByRole('heading', { level: 2, name: titulo, exact: true })).toBeVisible()
  }
  await expect(page.getByRole('switch', { name: 'transcricao_llm' })).toHaveAttribute(
    'aria-checked',
    'false',
  )
})
