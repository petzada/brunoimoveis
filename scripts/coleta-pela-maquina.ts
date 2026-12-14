// `pnpm coleta:maquina`: coleta da Caixa feita NA MÁQUINA DO FUNDADOR, gravando na produção.
//
// Por quê: a Caixa responde 403 aos IPs da Cloudflare (14/12/2026). Contornar isso (proxy, disfarce)
// é proibido (AGENTS.md regra 5). Decisão do fundador: o mesmo download diário do CSV público, com
// as mesmas regras (robots.txt, 1 req/s por domínio, 302/403/captcha = parar), sai da máquina dele.
// O motor na nuvem não bate na Caixa (`COLETA_FORA_DA_NUVEM=caixa` no motor/wrangler.jsonc); a
// análise, o enriquecimento e os alertas seguem lá.
//
// O que faz, em ordem:
//   1. `executarColeta('caixa')` com o D1, o R2 e as filas de PRODUÇÃO (bindings remotos de
//      `scripts/coleta-pela-maquina/wrangler.jsonc`, pelo `getPlatformProxy` do wrangler). Respeita
//      a flag `coletor_caixa`: bloqueio desliga a flag e para tudo, aqui e na nuvem.
//   2. Baixa aqui os documentos que a coleta pediu (matrículas), até `--documentos N` por execução
//      (padrão 400, para espalhar o custo da análise por IA). O que sobrar volta na próxima coleta,
//      que enfileira de novo o que falta. Cada documento gravado pede a análise na fila da nuvem.
//
// Segredos: `.dados-locais/coleta-producao.vars` (fora do git), linhas `NOME=valor`:
//   CHAVE_CIFRA_PII=...      (a MESMA da produção: cifra os dados pessoais dos editais)
//   TELEGRAM_BOT_TOKEN=...   (alertas de bloqueio e queda de volume)
//   TELEGRAM_CHAT_ID=...
//   CLOUDFLARE_FILAS_TOKEN=...  (token só com Queues Read/Write: as filas vão pela API REST)
//   CLOUDFLARE_ACCOUNT_ID=...
// O wrangler precisa estar logado na conta da Cloudflare (`pnpm exec wrangler login`).
//
// Agendamento: `scripts/coleta-pela-maquina/agendar.ps1` cria a tarefa diária no Windows. Log de cada
// execução em `.dados-locais/coleta-pela-maquina/AAAA-MM-DD.log`.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getPlatformProxy } from 'wrangler'
import { executarColeta, type AmbienteDaColeta } from '../motor/src/coleta/coleta'
import { consumirDocumento } from '../motor/src/coleta/documentos'
import { pedirAnaliseSeCompleta } from '../shared/coleta/documentos'
import type { MensagensDasFilas } from '../shared/contratos/filas'

const RAIZ = join(import.meta.dirname, '..')
const PASTA = join(RAIZ, '.dados-locais', 'coleta-pela-maquina')
const ARQUIVO_DE_SEGREDOS = join(RAIZ, '.dados-locais', 'coleta-producao.vars')
const TRAVA = join(PASTA, 'em-execucao.trava')
/** Trava mais velha que isso é de uma execução que morreu (PC desligado no meio). */
const TRAVA_VENCIDA_MS = 6 * 60 * 60 * 1000
const DOCUMENTOS_PADRAO = 400

type Documento = MensagensDasFilas['documentos']

/** Mensagens por chamada de `messages/batch` (limite das Queues). */
const MENSAGENS_POR_LOTE = 100

/**
 * Produtores das filas de PRODUÇÃO pela API REST da Cloudflare. O `getPlatformProxy` não liga filas
 * remotas: o `send` devolvia ok e a mensagem ficava numa fila simulada local (descoberto na 1ª coleta,
 * 14/12). D1 e R2 remotos funcionam pelo proxy. Token só com Queues (`CLOUDFLARE_FILAS_TOKEN`).
 */
async function filasPelaApi(segredos: Record<string, string>) {
  const { CLOUDFLARE_FILAS_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: conta } = segredos
  if (!token || !conta) {
    throw new Error(
      'CLOUDFLARE_FILAS_TOKEN e CLOUDFLARE_ACCOUNT_ID faltando no arquivo de segredos',
    )
  }
  const base = `https://api.cloudflare.com/client/v4/accounts/${conta}/queues`
  async function chamar(metodo: 'GET' | 'POST', url: string, corpo?: unknown) {
    const resposta = await fetch(url, {
      method: metodo,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    })
    const json = (await resposta.json()) as { success: boolean; errors: unknown; result: unknown }
    if (!resposta.ok || !json.success) {
      throw new Error(`API das filas: ${resposta.status} ${JSON.stringify(json.errors)}`)
    }
    return json.result
  }
  const filas = (await chamar('GET', `${base}?per_page=100`)) as {
    queue_id: string
    queue_name: string
  }[]
  return function fila<T>(nome: string): Queue<T> {
    const id = filas.find((f) => f.queue_name === nome)?.queue_id
    if (!id) throw new Error(`fila ${nome} não existe na conta`)
    return {
      async send(body: T) {
        await chamar('POST', `${base}/${id}/messages`, { body, content_type: 'json' })
      },
      async sendBatch(mensagens: Iterable<{ body: T }>) {
        const todas = [...mensagens].map(({ body }) => ({ body, content_type: 'json' }))
        for (let i = 0; i < todas.length; i += MENSAGENS_POR_LOTE) {
          await chamar('POST', `${base}/${id}/messages/batch`, {
            messages: todas.slice(i, i + MENSAGENS_POR_LOTE),
          })
        }
      },
    } as unknown as Queue<T>
  }
}

function argumentoNumerico(nome: string, padrao: number): number {
  const i = process.argv.indexOf(nome)
  if (i < 0) return padrao
  const valor = Number(process.argv[i + 1])
  if (!Number.isInteger(valor) || valor < 0) throw new Error(`${nome} precisa de um inteiro >= 0`)
  return valor
}

function lerSegredos(): Record<string, string> {
  if (!existsSync(ARQUIVO_DE_SEGREDOS)) {
    throw new Error(
      `faltou ${ARQUIVO_DE_SEGREDOS} (veja o cabeçalho de scripts/coleta-pela-maquina.ts)`,
    )
  }
  const segredos: Record<string, string> = {}
  for (const linha of readFileSync(ARQUIVO_DE_SEGREDOS, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*"?([^"]*)"?\s*$/.exec(linha)
    if (m) segredos[m[1]] = m[2]
  }
  if (!segredos.CHAVE_CIFRA_PII) throw new Error('CHAVE_CIFRA_PII faltando no arquivo de segredos')
  return segredos
}

function agoraEmSaoPaulo(): string {
  return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().replace('Z', '-03:00')
}

mkdirSync(PASTA, { recursive: true })
const arquivoDeLog = join(PASTA, `${agoraEmSaoPaulo().slice(0, 10)}.log`)
function registrar(evento: string, dados: Record<string, unknown> = {}) {
  const linha = JSON.stringify({ em: agoraEmSaoPaulo(), evento, ...dados })
  console.log(linha)
  appendFileSync(arquivoDeLog, linha + '\n')
}

function pegarTrava(): boolean {
  if (existsSync(TRAVA)) {
    const desde = Number(readFileSync(TRAVA, 'utf8'))
    if (Date.now() - desde < TRAVA_VENCIDA_MS) return false
  }
  writeFileSync(TRAVA, String(Date.now()))
  return true
}

async function principal(): Promise<number> {
  const limiteDeDocumentos = argumentoNumerico('--documentos', DOCUMENTOS_PADRAO)
  if (!pegarTrava()) {
    registrar('ja_em_execucao', { trava: TRAVA })
    return 0
  }
  const plataforma = await getPlatformProxy<{
    DB: AmbienteDaColeta['DB']
    ARQUIVOS: AmbienteDaColeta['ARQUIVOS']
  }>({ configPath: join(RAIZ, 'scripts', 'coleta-pela-maquina', 'wrangler.jsonc') })
  try {
    const segredos = lerSegredos()
    if (!segredos.TELEGRAM_BOT_TOKEN || !segredos.TELEGRAM_CHAT_ID) {
      registrar('aviso_sem_telegram', {
        efeito: 'bloqueio e queda de volume só aparecem neste log',
      })
    }
    const fila = await filasPelaApi(segredos)
    // A fila `documentos` fica AQUI: o download da matrícula também é na Caixa.
    const documentos: Documento[] = []
    const filaDeDocumentosLocal = {
      async send(corpo: Documento) {
        documentos.push(corpo)
      },
      async sendBatch(mensagens: Iterable<{ body: Documento }>) {
        for (const { body } of mensagens) documentos.push(body)
      },
    } as unknown as AmbienteDaColeta['FILA_DOCUMENTOS']

    const ambiente: AmbienteDaColeta = {
      DB: plataforma.env.DB,
      ARQUIVOS: plataforma.env.ARQUIVOS,
      FILA_ANALISE: fila<MensagensDasFilas['analise']>('leiloes-analise'),
      FILA_COMPATIBILIDADE: fila<MensagensDasFilas['compatibilidade']>('leiloes-compatibilidade'),
      FILA_DOCUMENTOS: filaDeDocumentosLocal,
      CHAVE_CIFRA_PII: segredos.CHAVE_CIFRA_PII,
      UFS_ATIVAS: 'SP',
      TELEGRAM_BOT_TOKEN: segredos.TELEGRAM_BOT_TOKEN,
      TELEGRAM_CHAT_ID: segredos.TELEGRAM_CHAT_ID,
      // Sem COLETA_FORA_DA_NUVEM: aqui é justamente onde a coleta roda.
    }

    registrar('coleta_iniciada', { fonte: 'caixa', limiteDeDocumentos })
    const log = (evento: string, dados?: Record<string, unknown>) =>
      registrar(evento, { modulo: 'coleta', ...dados })
    const resultado = await executarColeta('caixa', { ambiente, log })
    if (resultado.situacao !== 'concluida' && resultado.situacao !== 'queda_de_volume') {
      registrar('coleta_terminou_sem_dados', resultado)
      return resultado.situacao === 'bloqueada' ? 2 : 0
    }
    const { idsParaCompatibilidade: _ids, ...resumo } = resultado.resumo
    registrar('coleta_gravada', {
      situacao: resultado.situacao,
      resumo,
      documentos: resultado.documentos,
    })

    const nestaExecucao = documentos.slice(0, limiteDeDocumentos)
    registrar('documentos_iniciados', {
      pedidos: documentos.length,
      nestaExecucao: nestaExecucao.length,
    })
    const contagem: Record<string, number> = {}
    for (const mensagem of nestaExecucao) {
      let situacao: string
      try {
        const r = await consumirDocumento(mensagem, { ambiente, log })
        situacao = r.situacao
      } catch (erro) {
        // Falha comum (rede, 5xx): o documento volta na próxima coleta.
        situacao = 'falhou'
        registrar('documento_falhou', {
          imovelId: mensagem.imovelId,
          erro: erro instanceof Error ? erro.message : String(erro),
        })
      }
      contagem[situacao] = (contagem[situacao] ?? 0) + 1
      if (situacao === 'bloqueada' || situacao === 'coletor_desligado') {
        registrar('documentos_parados', { motivo: situacao })
        break
      }
    }
    registrar('documentos_concluidos', {
      contagem,
      ficaramParaAmanha: documentos.length - nestaExecucao.length,
    })
    if (contagem.bloqueada) return 2

    // Imóveis com documentos e sem pedido de análise (ex.: o envio à fila falhou numa execução
    // anterior). `pedirAnaliseSeCompleta` é idempotente; o teto é o mesmo dos documentos.
    const pendentes = await plataforma.env.DB.prepare(
      `select distinct i.id from imovel i join imovel_documento d on d.imovel_id = i.id
       where i.fonte_id = 'caixa' and i.status = 'ativo' and i.analise_pedida_em is null
       limit ?`,
    )
      .bind(limiteDeDocumentos)
      .all<{ id: string }>()
    const analises: Record<string, number> = {}
    for (const { id } of pendentes.results) {
      const pedido = await pedirAnaliseSeCompleta(ambiente.DB, ambiente.FILA_ANALISE, id, {
        agora: new Date(),
      })
      analises[pedido] = (analises[pedido] ?? 0) + 1
    }
    registrar('analises_pendentes_pedidas', { analises })
    return 0
  } finally {
    await plataforma.dispose()
    rmSync(TRAVA, { force: true })
  }
}

principal().then(
  (codigo) => process.exit(codigo),
  (erro) => {
    registrar('erro', { erro: erro instanceof Error ? (erro.stack ?? erro.message) : String(erro) })
    rmSync(TRAVA, { force: true })
    process.exit(1)
  },
)
