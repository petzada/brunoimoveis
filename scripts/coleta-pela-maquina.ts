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
// O wrangler precisa estar logado na conta da Cloudflare (`pnpm exec wrangler login`).
//
// Agendamento: `scripts/coleta-pela-maquina/agendar.ps1` cria a tarefa diária no Windows. Log de cada
// execução em `.dados-locais/coleta-pela-maquina/AAAA-MM-DD.log`.
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getPlatformProxy } from 'wrangler'
import { executarColeta, type AmbienteDaColeta } from '../motor/src/coleta/coleta'
import { consumirDocumento } from '../motor/src/coleta/documentos'
import type { MensagensDasFilas } from '../shared/contratos/filas'

const RAIZ = join(import.meta.dirname, '..')
const PASTA = join(RAIZ, '.dados-locais', 'coleta-pela-maquina')
const ARQUIVO_DE_SEGREDOS = join(RAIZ, '.dados-locais', 'coleta-producao.vars')
const TRAVA = join(PASTA, 'em-execucao.trava')
/** Trava mais velha que isso é de uma execução que morreu (PC desligado no meio). */
const TRAVA_VENCIDA_MS = 6 * 60 * 60 * 1000
const DOCUMENTOS_PADRAO = 400

type Documento = MensagensDasFilas['documentos']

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
    FILA_ANALISE: AmbienteDaColeta['FILA_ANALISE']
    FILA_COMPATIBILIDADE: AmbienteDaColeta['FILA_COMPATIBILIDADE']
  }>({ configPath: join(RAIZ, 'scripts', 'coleta-pela-maquina', 'wrangler.jsonc') })
  try {
    const segredos = lerSegredos()
    if (!segredos.TELEGRAM_BOT_TOKEN || !segredos.TELEGRAM_CHAT_ID) {
      registrar('aviso_sem_telegram', {
        efeito: 'bloqueio e queda de volume só aparecem neste log',
      })
    }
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
      FILA_ANALISE: plataforma.env.FILA_ANALISE,
      FILA_COMPATIBILIDADE: plataforma.env.FILA_COMPATIBILIDADE,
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

    const fila = documentos.slice(0, limiteDeDocumentos)
    registrar('documentos_iniciados', { pedidos: documentos.length, nestaExecucao: fila.length })
    const contagem: Record<string, number> = {}
    for (const mensagem of fila) {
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
      ficaramParaAmanha: documentos.length - fila.length,
    })
    return contagem.bloqueada ? 2 : 0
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
