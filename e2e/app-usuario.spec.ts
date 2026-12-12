// E2E das telas da frente I2 (login → onboarding → feed → ficha → ajuste), com dados sintéticos.
// Roda com `pnpm build && pnpm e2e`; a `CHAVE_CIFRA_PERFIL` fictícia vem do `playwright.config.ts`.
//
// O motor não roda no e2e: o teste grava as linhas de `compatibilidade` direto no D1 local (como o
// job da frente H faria) depois que o onboarding cria o perfil.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const SIMULADOR = 'http://localhost:8788'
const FUNDADOR_E2E = 'fundador-e2e@exemplo.invalid'

function sql(comandos: string): void {
  const pasta = mkdtempSync(join(tmpdir(), 'e2e-i2-'))
  const arquivo = join(pasta, 'dados.sql')
  writeFileSync(arquivo, comandos)
  try {
    execFileSync(
      process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
      ['exec', 'wrangler', 'd1', 'execute', 'leiloes', '--local', `--file=${arquivo}`],
      { stdio: 'pipe', shell: process.platform === 'win32' },
    )
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

const aspas = (texto: string) => `'${texto.replaceAll("'", "''")}'`

function financeiro(necessario: number, margem: number) {
  return JSON.stringify({
    itens: [
      {
        chave: 'lance',
        rotulo: 'Lance mínimo',
        valorCentavos: 19_800_000,
        origem: 'csv',
        momento: 'aquisicao',
      },
      {
        chave: 'comissao',
        rotulo: 'Comissão, 5%',
        valorCentavos: 990_000,
        origem: 'regra',
        momento: 'aquisicao',
      },
      {
        chave: 'itbi',
        rotulo: 'ITBI, 3%',
        valorCentavos: 594_000,
        origem: 'regra',
        momento: 'aquisicao',
      },
      {
        chave: 'reforma',
        rotulo: 'Reforma média, 80 m²',
        valorCentavos: 6_400_000,
        origem: 'premissa',
        momento: 'posse',
      },
    ],
    custoAquisicaoCentavos: 21_384_000,
    custoTotalCentavos: 27_784_000,
    dinheiroNecessarioCentavos: necessario,
    valorMercadoCentavos: 34_000_000,
    valorMercadoOrigem: 'avaliacao',
    lucroLiquidoCentavos: 5_000_000,
    margemLiquida: margem,
    lanceMaximoCentavos: 23_100_000,
    avisos: [],
  })
}

// Ids no formato de `novoId('imv')` (ULID): a API de favoritos valida o formato (`ehIdCom`).
const IMOVEIS = [
  { id: 'imv_E2E00000000000000000JACANA', tipo: 'casa', bairro: 'Jaçanã', quartos: 2 },
  { id: 'imv_E2E00000000000000000VMARNA', tipo: 'apartamento', bairro: 'Vila Mariana', quartos: 2 },
  { id: 'imv_E2E000000000000000000PENHA', tipo: 'casa', bairro: 'Penha', quartos: 3 },
]

async function entrar(page: Page) {
  await page.goto('/entrar?volta=/inicio')
  await page.getByLabel('E-mail').fill(FUNDADOR_E2E)
  await page.getByRole('button', { name: 'Receber link', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Confira seu e-mail' })).toBeVisible()
  const email = await page.request.get(`${SIMULADOR}/millionsend/ultimo?para=${FUNDADOR_E2E}`)
  const { texto } = (await email.json()) as { texto: string }
  await page.goto(texto.match(/https?:\/\/\S+/)![0])
}

test.beforeAll(() => {
  sql(
    [
      `delete from perfil_financeiro where usuario_id in (select id from usuario where email = ${aspas(FUNDADOR_E2E)});`,
      `delete from favorito where usuario_id in (select id from usuario where email = ${aspas(FUNDADOR_E2E)});`,
      `delete from imovel_fts where imovel_id like 'imv_E2E%';`,
      `delete from imovel where id like 'imv_E2E%';`,
      ...IMOVEIS.map(
        (i, n) =>
          `insert into imovel_fts (imovel_id, endereco, bairro, cidade, descricao) values (${aspas(i.id)}, ${aspas(`Rua Sintética, ${n + 1}`)}, ${aspas(i.bairro)}, 'São Paulo', null);`,
      ),
      ...IMOVEIS.map(
        (i, n) =>
          `insert into imovel (id, fonte_id, chave_fonte, modalidade, status, uf, cidade, bairro, endereco, tipo, quartos, vagas, area_privativa_m2, preco_centavos, avaliacao_centavos, lat, lng, link_oficial) values (${aspas(i.id)}, 'caixa', ${aspas(i.id)}, 'venda_direta_online', 'ativo', 'SP', 'São Paulo', ${aspas(i.bairro)}, ${aspas(`Rua Sintética, ${n + 1}`)}, ${aspas(i.tipo)}, ${i.quartos}, 1, 80, 19800000, 30000000, -23.5, -46.6, 'https://exemplo.invalid/imovel');`,
      ),
    ].join('\n'),
  )
})

test('onboarding → feed → ficha → ajuste de reforma', async ({ page }) => {
  // Fluxo longo (login, 4 passos, feed, busca, ficha, ajuste): o triplo do tempo padrão.
  test.setTimeout(180_000)
  await entrar(page)
  await expect(page).toHaveURL(/\/comecar$/)

  // Onboarding em 4 passos. O primeiro clique repete até a página hidratar (máquina lenta: o clique
  // antes da hidratação se perde e o Continuar fica desabilitado).
  await expect(async () => {
    await page.getByRole('radio', { name: /Revender/ }).click()
    await expect(page.getByRole('button', { name: 'Continuar' })).toBeEnabled({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.getByRole('button', { name: 'R$ 50 mil' }).click()
  await page.getByRole('button', { name: 'Continuar' }).click()
  await page.getByRole('radio', { name: /Não, vou pagar à vista/ }).click()
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page.getByText('Por enquanto, só a cidade de São Paulo')).toBeVisible()
  await page.getByRole('button', { name: 'Ver o que cabe' }).click()
  await expect(page.getByText('Calculando o que cabe no seu bolso')).toBeVisible()

  // O "motor" grava a compatibilidade do perfil novo.
  const { perfis } = (await (await page.request.get('/api/perfis')).json()) as {
    perfis: { id: string }[]
  }
  expect(perfis).toHaveLength(1)
  const perfilId = perfis[0]!.id
  const motivo = (texto: string) => aspas(JSON.stringify([{ codigo: 'folga', texto, peso: 1 }]))
  sql(
    [
      ['imv_E2E00000000000000000JACANA', 'cabe', 4_600_000, 0.31, 'Sobra R$ 4 mil do seu dinheiro'],
      ['imv_E2E00000000000000000VMARNA', 'cabe', 4_100_000, 0.27, 'Sobra R$ 9 mil do seu dinheiro'],
      [
        'imv_E2E000000000000000000PENHA',
        'apertado',
        5_200_000,
        0.18,
        'Faltam R$ 7 mil para o custo total',
      ],
    ]
      .map(
        ([id, resultado, necessario, margem, texto]) =>
          `insert into compatibilidade (perfil_id, imovel_id, resultado, nota, motivos, financeiro) values (${aspas(perfilId)}, ${aspas(String(id))}, ${aspas(String(resultado))}, 70, ${motivo(String(texto))}, ${aspas(financeiro(Number(necessario), Number(margem)))});`,
      )
      .join('\n'),
  )
  await expect(page.getByRole('heading', { name: '2 imóveis cabem no seu bolso' })).toBeVisible()
  await page.getByRole('button', { name: 'Ver os imóveis' }).click()

  // Feed: mais folga primeiro, abas com contagem, fim da lista.
  await expect(page).toHaveURL(/\/inicio\?perfil=/)
  await expect(page.getByRole('heading', { name: '2 imóveis cabem no seu bolso' })).toBeVisible()
  const cards = page.getByTestId('card-imovel')
  await expect(cards).toHaveCount(2)
  await expect(cards.first()).toContainText('Precisa ter R$ 41 mil')
  await expect(cards.first()).toContainText('margem 27%')
  await expect(page.getByText('Você viu os 2 que cabem.')).toBeVisible()
  await page.getByRole('link', { name: 'Ver o apertado' }).click()
  await expect(page.getByRole('heading', { name: '1 imóvel fica apertado' })).toBeVisible()
  await expect(cards.first()).toContainText('faltam')
  await page.getByRole('link', { name: /^Cabe/ }).click()
  await expect(page.getByRole('heading', { name: '2 imóveis cabem no seu bolso' })).toBeVisible()

  // Busca por bairro.
  await page.getByLabel('Buscar bairro').fill('Jaçanã')
  await page.getByLabel('Buscar bairro').press('Enter')
  await expect(page.getByRole('heading', { name: '1 imóvel cabe no seu bolso' })).toBeVisible()
  await expect(cards).toHaveCount(1)
  await expect(cards.first()).toContainText('Casa, 2 quartos')

  // Ficha: Resumo com o aviso da avaliação e o aviso legal; Custos com origem.
  await cards.first().click()
  await expect(page.getByRole('heading', { name: 'Casa, 2 quartos' })).toBeVisible()
  await expect(page.getByText('Valor de mercado pela avaliação do banco').first()).toBeVisible()
  await expect(
    page.getByText('Análise automática; não substitui advogado.', { exact: false }).first(),
  ).toBeVisible()
  await page.getByRole('link', { name: 'Custos' }).click()
  await expect(page.getByText('Custo total estimado').first()).toBeVisible()
  await expect(page.getByText('Premissa').first()).toBeVisible()

  // Ajuste de reforma: fica marcado e dá para voltar ao padrão.
  await page.getByRole('button', { name: 'Ajustar' }).first().click()
  await page.getByRole('radio', { name: /Leve/ }).click()
  await page.getByRole('button', { name: 'Recalcular' }).click()
  await expect(page.getByText('Conta com 1 ajuste seu')).toBeVisible()
  await page.getByRole('button', { name: 'Voltar ao padrão' }).click()
  await expect(page.getByText('Conta com 1 ajuste seu')).toBeHidden()
})

// Mapa do feed (fatia 3; mockup aprovado fatia1-feed-ficha › Feed, "Mapa" e "Desktop 1280"). Usa o
// perfil e as compatibilidades gravadas no teste anterior. Sem `MAPA_ESTILO_URL` alcançável o mapa
// fica com o fundo liso, mas os pinos e o card funcionam do mesmo jeito.
test('mapa do feed: pinos da aba, card do pino e a vista do celular', async ({ page }) => {
  test.setTimeout(120_000)
  sql(
    [
      `update imovel set lat = -23.46, lng = -46.58 where id = 'imv_E2E00000000000000000JACANA';`,
      `update imovel set lat = -23.59, lng = -46.63 where id = 'imv_E2E00000000000000000VMARNA';`,
      `update imovel set lat = -23.52, lng = -46.54 where id = 'imv_E2E000000000000000000PENHA';`,
    ].join('\n'),
  )
  await entrar(page)
  await expect(page).toHaveURL(/\/inicio/)

  // Desktop: lista ao lado do mapa; os pinos da aba Cabe mostram quanto precisa ter.
  const mapa = page.getByTestId('mapa-do-feed')
  await expect(mapa).toBeVisible()
  await expect(page.getByTestId('card-imovel')).toHaveCount(2)
  const pinos = mapa.getByTestId('pino')
  await expect(pinos).toHaveCount(2)
  await mapa.getByRole('button', { name: /precisa ter R\$ 41 mil/ }).click()
  const card = page.getByTestId('card-do-pino')
  await expect(card).toContainText('Apartamento, 2 quartos')
  await expect(card).toContainText('Vila Mariana')
  await expect(card).toContainText('Precisa ter R$ 41 mil')
  await expect(card).toContainText('margem 27%')

  // A aba Apertado troca os pinos.
  await page.getByRole('link', { name: /^Apertado/ }).click()
  await expect(pinos).toHaveCount(1)
  await expect(pinos.first()).toContainText('R$ 52 mil')

  // Celular: o feed abre no mapa, com a folha "Ver lista"; a lista fica a um toque.
  await page.setViewportSize({ width: 375, height: 812 })
  await page.getByRole('link', { name: /^Cabe/ }).click()
  await expect(page.getByText('2 imóveis cabem', { exact: true })).toBeVisible()
  await expect(pinos).toHaveCount(2)
  await expect(page.getByTestId('card-imovel').first()).toBeHidden()
  await page.getByRole('link', { name: 'Ver lista' }).click()
  await expect(page).toHaveURL(/vista=lista/)
  await expect(page.getByTestId('card-imovel')).toHaveCount(2)
  await expect(mapa).toBeHidden()
  await page.getByRole('link', { name: 'Mapa', exact: true }).click()
  await expect(pinos).toHaveCount(2)
})

// Favoritar (fatia 4; o coração está no mockup aprovado fatia1-feed-ficha: sobre a foto do card e
// no topo da ficha). Usa o perfil e as compatibilidades gravadas no primeiro teste.
test('coração do card e da ficha guarda e tira dos favoritos', async ({ page }) => {
  test.setTimeout(120_000)
  const totalDeFavoritos = async () =>
    ((await (await page.request.get('/api/favoritos')).json()) as { total: number }).total
  await entrar(page)
  await expect(page).toHaveURL(/\/inicio/)
  await expect(page.getByTestId('card-imovel')).toHaveCount(2)

  // No card: o clique no coração não abre a ficha.
  const coracao = page.getByTestId('favoritar').first()
  await expect(coracao).toHaveAttribute('aria-pressed', 'false')
  await expect(async () => {
    await coracao.click()
    await expect(coracao).toHaveAttribute('aria-pressed', 'true', { timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
  await expect(page).toHaveURL(/\/inicio/)
  await expect.poll(totalDeFavoritos).toBe(1)

  // Depois de recarregar, o coração continua marcado; na ficha também.
  await page.reload()
  await expect(page.getByTestId('favoritar').first()).toHaveAttribute('aria-pressed', 'true')
  await page.getByTestId('card-imovel').first().click()
  const daFicha = page.getByRole('button', { name: 'Tirar dos favoritos' })
  await expect(daFicha).toBeVisible()
  // O clique antes da hidratação se perde (máquina lenta): repete até o coração trocar.
  await expect(async () => {
    if (await daFicha.isVisible()) await daFicha.click()
    await expect(page.getByRole('button', { name: 'Guardar nos favoritos' })).toBeVisible({
      timeout: 2_000,
    })
  }).toPass({ timeout: 60_000 })
  await expect.poll(totalDeFavoritos).toBe(0)
})
