// E2E da ficha com a leitura dos documentos (fatia 2, frente I2): Resumo com o resumo e "o que o
// edital diz", Riscos com selos e citação clicável, Documentos com a página marcada e as tarjas,
// e os estados análise pendente e sem edital. Dados sintéticos (D38): o motor não roda no e2e, então
// o teste grava a análise no D1 local e o texto mascarado no R2 local, como a frente B gravaria.
// Roda com `pnpm build && pnpm e2e`.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'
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
  const pasta = mkdtempSync(join(tmpdir(), 'e2e-leitura-'))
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

const SHA_EDITAL = 'e2e0'.padEnd(64, '1')
const SHA_MATRICULA = 'e2e0'.padEnd(64, '2')

function camposDaAnalise() {
  const campos = camposVazios('haiku') as unknown as Record<string, unknown>
  campos.ocupacao = {
    valor: 'ocupado',
    status: 'verificado',
    origem: 'haiku',
    citacoes: [
      {
        documentoId: 'doc_e2e_edital',
        pagina: 7,
        trecho: '…o imóvel encontra-se ocupado, cabendo ao adquirente…',
      },
    ],
  }
  campos.comissao_leiloeiro = {
    valor: 0.05,
    status: 'verificado',
    origem: 'haiku',
    citacoes: [
      { documentoId: 'doc_e2e_edital', pagina: 5, trecho: 'comissão de 5% (cinco por cento)' },
    ],
  }
  campos.condominio_atrasado_responsavel = {
    valor: 'comprador',
    status: 'nao_verificado',
    origem: 'sonnet',
    citacoes: [
      {
        documentoId: 'doc_e2e_edital',
        pagina: 5,
        trecho: 'débitos condominiais por conta do arrematante',
      },
    ],
  }
  campos.numero_edital = { valor: '0061/2026', status: 'verificado', origem: 'haiku', citacoes: [] }
  campos.numero_matricula = {
    valor: '112.448',
    status: 'verificado',
    origem: 'haiku',
    citacoes: [],
  }
  return campos
}

const RISCOS = [
  {
    codigo: 'ocupado',
    nivel: 'alto',
    titulo: 'Imóvel ocupado',
    explicacao:
      'Quem mora lá precisa sair, e a desocupação é por sua conta. Costuma levar de 4 a 12 meses.',
    citacoes: [
      {
        documentoId: 'doc_e2e_edital',
        pagina: 7,
        trecho: '…encontra-se ocupado, cabendo ao adquirente…',
      },
    ],
  },
  {
    codigo: 'divida_condominio_comprador',
    nivel: 'medio',
    titulo: 'Dívida de condomínio fica com você',
    explicacao: 'O edital diz que o comprador paga os atrasados.',
    citacoes: [
      {
        documentoId: 'doc_e2e_edital',
        pagina: 5,
        trecho: 'débitos condominiais por conta do arrematante',
      },
    ],
  },
  {
    codigo: 'sem_visitacao',
    nivel: 'baixo',
    titulo: 'Sem visita antes do leilão',
    explicacao: 'Não dá para ver o estado por dentro.',
    citacoes: [],
  },
]

const EDITAL = {
  paginas: Array.from({ length: 8 }, (_, i) =>
    i === 6
      ? '7. DA SITUAÇÃO DO IMÓVEL\n7.1 Conforme vistoria, o imóvel encontra-se ocupado, cabendo ao adquirente as providências e despesas relativas à desocupação, inclusive eventual ação judicial.\n7.2 Ocupante: Fulano de Tal Souza, CPF [CPF_1].'
      : i === 4
        ? '5. DAS DESPESAS\nO arrematante pagará ao leiloeiro a comissão de 5% (cinco por cento) sobre o valor. Os débitos condominiais por conta do arrematante.'
        : `${i + 1}. Condições gerais da venda (texto sintético do edital de teste).`,
  ),
  escaneadas: [],
  mapaCifrado: null,
}
const MATRICULA = {
  paginas: ['MATRÍCULA 112.448 — apartamento sintético.', ''],
  escaneadas: [2],
  mapaCifrado: null,
}

const IMOVEIS = [
  {
    id: 'imv_e2e_leitura',
    bairro: 'Mooca',
    modalidade: 'venda_direta_online',
    analise: 'ana_e2e_leitura',
  },
  { id: 'imv_e2e_pendente', bairro: 'Penha', modalidade: 'venda_direta_online', analise: null },
  { id: 'imv_e2e_semedital', bairro: 'Tatuapé', modalidade: 'licitacao_aberta', analise: null },
]

// Pedido de link mágico: no máximo 5 por minuto por IP (o `magicLink` do Better Auth, pelo
// `x-forwarded-for`, e o `LIMITE_LOGIN`, pelo `cf-connecting-ip`). A suíte faz mais que isso em menos
// de um minuto e o último teste do site caía em "Muitas tentativas": cada arquivo que pede link
// além do site usa um IP de documentação (RFC 5737) próprio.
test.use({
  extraHTTPHeaders: { 'cf-connecting-ip': '192.0.2.20', 'x-forwarded-for': '192.0.2.20' },
})

test.beforeAll(() => {
  sql(
    [
      `delete from analise where id like 'ana_e2e_%';`,
      `delete from imovel_documento where imovel_id like 'imv_e2e_%';`,
      `delete from documento where id like 'doc_e2e_%';`,
      ...IMOVEIS.map((i) => `delete from imovel_fts where imovel_id = ${aspas(i.id)};`),
      ...IMOVEIS.map((i) => `delete from imovel where id = ${aspas(i.id)};`),
      ...IMOVEIS.map(
        (i, n) =>
          `insert into imovel (id, fonte_id, chave_fonte, modalidade, status, uf, cidade, bairro, endereco, tipo, quartos, vagas, area_privativa_m2, preco_centavos, avaliacao_centavos, lat, lng, link_oficial) values (${aspas(i.id)}, 'caixa', ${aspas(i.id)}, ${aspas(i.modalidade)}, 'ativo', 'SP', 'São Paulo', ${aspas(i.bairro)}, ${aspas(`Rua Sintética, ${n + 10}`)}, 'apartamento', 2, 1, 60, 19800000, 30000000, -23.55, -46.6, 'https://exemplo.invalid/imovel');`,
      ),
      `insert into documento (id, tipo, origem, url_origem, sha256, r2_key, paginas, paginas_escaneadas, texto_r2_key, texto_status) values ('doc_e2e_edital', 'edital', 'coleta', 'https://exemplo.invalid/edital.pdf', ${aspas(SHA_EDITAL)}, ${aspas(`pdfs/${SHA_EDITAL}.pdf`)}, 8, 0, ${aspas(`textos/${SHA_EDITAL}.json`)}, 'pronto');`,
      `insert into documento (id, tipo, origem, url_origem, sha256, r2_key, paginas, paginas_escaneadas, texto_r2_key, texto_status) values ('doc_e2e_matricula', 'matricula', 'coleta', 'https://exemplo.invalid/matricula.pdf', ${aspas(SHA_MATRICULA)}, ${aspas(`pdfs/${SHA_MATRICULA}.pdf`)}, 2, 1, ${aspas(`textos/${SHA_MATRICULA}.json`)}, 'pronto');`,
      `insert into imovel_documento (imovel_id, documento_id, papel) values ('imv_e2e_leitura', 'doc_e2e_edital', 'edital'), ('imv_e2e_leitura', 'doc_e2e_matricula', 'matricula');`,
      `insert into analise (id, imovel_id, documento_ids, campos, riscos, resumo, versao_prompt, modelos, custo_usd, status, concluida_em) values ('ana_e2e_leitura', 'imv_e2e_leitura', '["doc_e2e_edital","doc_e2e_matricula"]', ${aspas(JSON.stringify(camposDaAnalise()))}, ${aspas(JSON.stringify(RISCOS))}, ${aspas('Apartamento ocupado, com desocupação por conta de quem compra. A comissão do leiloeiro é de 5%. O condomínio atrasado fica com você.')}, 'extracao.v1', '["haiku","sonnet"]', 0.01, 'concluida', '2026-12-11T08:00:00.000Z');`,
      `update imovel set analise_id = 'ana_e2e_leitura' where id = 'imv_e2e_leitura';`,
      `insert into analise (id, imovel_id, documento_ids, versao_prompt, status) values ('ana_e2e_pendente', 'imv_e2e_pendente', '[]', 'extracao.v1', 'em_lote');`,
    ].join('\n'),
  )
  noR2(`textos/${SHA_EDITAL}.json`, EDITAL)
  noR2(`textos/${SHA_MATRICULA}.json`, MATRICULA)
})

async function entrarComPerfil(page: Page) {
  await page.goto('/entrar?volta=/inicio')
  await page.getByLabel('E-mail').fill(FUNDADOR_E2E)
  await page.getByRole('button', { name: 'Receber link', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Confira seu e-mail' })).toBeVisible()
  const email = await page.request.get(`${SIMULADOR}/millionsend/ultimo?para=${FUNDADOR_E2E}`)
  const { texto } = (await email.json()) as { texto: string }
  await page.goto(texto.match(/https?:\/\/\S+/)![0])
  await page.waitForURL(/\/(inicio|comecar)/)
  const { perfis } = (await (await page.request.get('/api/perfis')).json()) as {
    perfis: { id: string }[]
  }
  if (perfis.length === 0) {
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
}

test('ficha com a leitura: resumo, riscos, citação, página do documento e estados', async ({
  page,
}) => {
  test.setTimeout(180_000)
  await entrarComPerfil(page)

  // Resumo: risco alto no topo, resumo da leitura e "o que o edital diz" com selos.
  await page.goto('/imovel/imv_e2e_leitura')
  await expect(page.getByText('1 risco alto: imóvel ocupado')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'O que lemos nos documentos' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'O que o edital diz' })).toBeVisible()
  await expect(page.getByTestId('campo-ocupacao')).toContainText('Ocupado')
  await expect(page.getByTestId('campo-aceita_fgts')).toContainText('O edital não fala')
  await expect(page.getByTestId('campo-condominio_atrasado_responsavel')).toContainText(
    'Não verificado',
  )
  await page.screenshot({ path: 'test-results/ficha-leitura-resumo-1280.png', fullPage: true })

  // Riscos: ordem de gravidade, selo não verificado e citação que abre o trecho.
  await page.getByRole('link', { name: 'Riscos', exact: true }).click()
  const riscos = page.getByTestId('risco')
  await expect(riscos).toHaveCount(3)
  await expect(riscos.nth(0)).toContainText('Imóvel ocupado')
  await expect(riscos.nth(1)).toContainText('Não verificado')
  await page.getByText('Edital p. 7').first().click()
  await expect(page.getByText('encontra-se ocupado, cabendo ao adquirente').first()).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  await page.screenshot({ path: 'test-results/ficha-leitura-riscos-375.png', fullPage: true })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('link', { name: 'Abrir página 7' }).first().click()

  // Página do documento: trecho marcado, nome e CPF ocultos.
  await expect(
    page.getByRole('heading', { name: 'Edital nº 0061/2026 · página 7 de 8' }),
  ).toBeVisible()
  const pagina = page.getByTestId('pagina-doc')
  await expect(pagina.locator('mark')).toContainText('encontra-se ocupado')
  await expect(pagina.locator('.pii')).toHaveCount(2)
  await expect(page.getByText('Citada em: Ocupação, Imóvel ocupado')).toBeVisible()
  expect(await page.content()).not.toContain('Fulano')
  await page.screenshot({ path: 'test-results/ficha-leitura-pagina-1280.png', fullPage: true })
  await page.getByRole('link', { name: 'Página 8' }).click()
  await expect(page.getByRole('heading', { name: /página 8 de 8/ })).toBeVisible()

  // Documentos: lista com páginas escaneadas; página escaneada sem texto.
  await page.getByRole('link', { name: 'Voltar para os documentos' }).click()
  await expect(page.getByTestId('documento')).toHaveCount(2)
  await expect(page.getByTestId('documento').nth(1)).toContainText('2 páginas, 1 era imagem')
  await page.setViewportSize({ width: 375, height: 812 })
  await page.screenshot({ path: 'test-results/ficha-leitura-documentos-375.png', fullPage: true })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.getByRole('link', { name: 'Abrir Matrícula nº 112.448' }).click()
  await page.getByRole('link', { name: 'Página 2' }).click()
  await expect(page.getByText('Esta página era uma imagem sem texto legível')).toBeVisible()

  // Custos: a citação do edital também abre a página.
  await page.getByRole('link', { name: 'Custos', exact: true }).click()
  await expect(page.getByText('Custo total estimado').first()).toBeVisible()

  // Análise pendente e sem edital.
  await page.goto('/imovel/imv_e2e_pendente?aba=riscos')
  await expect(page.getByText('Lendo o edital e conferindo cada número')).toBeVisible()
  await page.goto('/imovel/imv_e2e_semedital?aba=riscos')
  await expect(page.getByText('O leiloeiro não publicou o edital')).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  await page.screenshot({ path: 'test-results/ficha-leitura-semedital-375.png', fullPage: true })
})
