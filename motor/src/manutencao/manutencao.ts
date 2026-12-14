// Manutenção (frente H, H5; operacao.md §4, LGPD). Às 03:00, em ordem (a etapa 4 também roda a cada
// 15 min, `soContas`, para a exclusão sair em até 24 h do pedido):
// 1. Uploads vencidos (90 dias): análises, conversa e documento no D1; o PDF e o texto no R2.
// 2. PDFs do catálogo vencidos (imóvel encerrado há mais de 1 ano, sem edital recente).
// 3. Fotos 90 dias depois do último leilão: objeto do R2 apagado, a linha fica com o link de origem.
// 4. Contas marcadas por `apagarConta()` com o prazo vencido: o e-mail de confirmação entra na fila
//    `notificar` (antes de apagar, enquanto o endereço existe; o envio só sai depois de a conta sumir,
//    `destinoAtualDoAlerta`), tudo do usuário sai (cascata) e os arquivos dos uploads saem do R2.
// 5. Rastreio de abertura e clique da MillionSend conferido no domínio do remetente (só leitura;
//    ligado → alerta para a equipe desligar no painel; pedido #87).
// 6. Links mágicos vencidos e sessões vencidas há mais de 6 meses (com IP) saem do D1 (pedido #89 c).
// 7. Varredura de órfãos no R2: `pdfs/` e `textos/` sem nenhuma linha de `documento` com aquele
//    `sha256` e com mais de 7 dias (sobras de um `delete` do R2 que falhou depois de apagar as linhas
//    no D1; pedido #89 b).
//
// O R2 é endereçado pelo conteúdo (`pdfs/{sha256}.pdf`, `textos/{sha256}.json`) e o mesmo arquivo pode
// ser de vários donos (dois usuários, ou um upload que repete um edital do catálogo). Ordem segura:
// listar, apagar as linhas no D1, conferir `sha256sEmUso` e só então apagar no R2 o que ninguém mais
// usa, conferindo de novo cada `sha256` logo antes do `delete` (encolhe a janela de um upload novo
// do mesmo PDF; pedido #82f). As fotos são por imóvel (`fotos/{imovel}/{n}.webp`), sem conteúdo
// compartilhado.
//
// Cada etapa roda em páginas de `MAXIMO_DE_ITENS_POR_MANUTENCAO` até acabar ou chegar a
// `PAGINAS_POR_ETAPA` (o resto fica para o dia seguinte). Erro numa etapa é registrado e não impede
// as outras. Os logs nunca levam e-mail, nome ou chave de arquivo de usuário.
import { enderecoSoNoLocal, type AmbienteComum } from '../../../shared/contratos/ambiente'
import {
  DIAS_ATE_APAGAR_ORFAO_DO_R2,
  MAXIMO_DE_ITENS_POR_MANUTENCAO,
  MAXIMO_DE_OBJETOS_NA_VARREDURA,
} from '../../../shared/contratos/retencao'
import { DIA_MS } from '../../../shared/contratos/tempo'
import { doUsuario } from '../../../shared/db/dono'
import {
  apagarContaMarcada,
  apagarDocumentosDoCatalogo,
  apagarRegistrosDeAcessoVencidos,
  apagarSessoesVencidas,
  apagarUploads,
  apagarVerificacoesVencidas,
  contasParaApagar,
  documentosDoCatalogoVencidos,
  fotosVencidas,
  liberarFotos,
  sha256sEmUso,
  uploadsVencidos,
  type ArquivosDoDocumento,
} from '../../../shared/db/manutencao'
import type { Telegram } from '../../../shared/alertas-equipe'
import { conferirRastreioDaMillionSend } from '../../../shared/email/millionsend'
import { mensagemDeContaApagada } from '../../../shared/notificacoes/conta'

export type AmbienteDaManutencao = Pick<
  AmbienteComum,
  | 'DB'
  | 'ARQUIVOS'
  | 'FILA_NOTIFICAR'
  | 'MILLIONSEND_API_KEY'
  | 'EMAIL_REMETENTE'
  | 'MILLIONSEND_BASE_URL'
  | 'AMBIENTE'
  | 'TELEGRAM_BOT_TOKEN'
  | 'TELEGRAM_CHAT_ID'
  | 'TELEGRAM_BASE_URL'
>

/** Páginas por etapa numa execução (5 × 200 = 1.000 itens; a rotina tem 5 min de CPU). */
export const PAGINAS_POR_ETAPA = 5

export interface OpcoesDaManutencao {
  /** `fetch` da API da MillionSend (conferência do rastreio; testes usam o simulador). */
  fetch?: typeof fetch
  /** Itens por página (testes usam páginas pequenas). */
  porPagina?: number
  /** Canal dos alertas da equipe (testes observam; padrão: o Telegram do ambiente). */
  telegram?: Telegram
  /** Só a etapa das contas (a rotina de 15 em 15 min; a completa é às 03:00). */
  soContas?: boolean
}

export interface ResumoDaManutencao {
  uploads: { documentos: number; analises: number }
  documentosDoCatalogo: number
  fotos: number
  contas: number
  /** Objetos apagados do R2 (PDFs, textos e fotos). */
  objetosApagados: number
  /** Objetos que ficaram porque outro dono (ou o catálogo) ainda usa o mesmo conteúdo. */
  objetosMantidos: number
  /** E-mails de conta apagada que não entraram na fila (a fila falhou; a conta foi apagada assim mesmo). */
  emailsNaoEnviados: number
  /**
   * Rastreio da MillionSend no domínio do remetente (`conferirRastreioDaMillionSend`): `desligado`,
   * `ligado`, `dominio_ausente`, `erro` ou `sem_configuracao` (só registro, sem alerta).
   */
  rastreio: string
  /** Links mágicos vencidos apagados (`verificacao`). */
  linksVencidos: number
  /** Sessões vencidas apagadas. */
  sessoesVencidas: number
  /** Registros de acesso (IP, data e hora) com mais de 6 meses apagados (Marco Civil, art. 15). */
  acessosVencidos: number
  /** Objetos órfãos (`pdfs/`, `textos/` sem `documento`) apagados do R2 na varredura. */
  orfaosApagados: number
  /** Etapas que falharam (as outras rodaram). */
  falhas: string[]
}

function texto(erro: unknown): string {
  return (erro instanceof Error ? erro.message : String(erro)).slice(0, 300)
}

/**
 * Apaga do R2 o PDF e o texto dos documentos já apagados do D1, só para os `sha256` que nenhuma
 * linha restante usa (qualquer dono ou o catálogo).
 */
export async function apagarArquivosSemDono(
  ambiente: Pick<AmbienteComum, 'DB' | 'ARQUIVOS'>,
  documentos: ArquivosDoDocumento[],
  resumo: Pick<ResumoDaManutencao, 'objetosApagados' | 'objetosMantidos'>,
): Promise<void> {
  if (documentos.length === 0) return
  const porSha = new Map<string, Set<string>>()
  for (const doc of documentos) {
    const chaves = porSha.get(doc.sha256) ?? new Set<string>()
    chaves.add(doc.r2Key)
    if (doc.textoR2Key) chaves.add(doc.textoR2Key)
    porSha.set(doc.sha256, chaves)
  }
  const emUso = await sha256sEmUso(ambiente.DB, [...porSha.keys()])
  for (const [sha256, chaves] of porSha) {
    // Confere de novo logo antes de apagar: um upload do mesmo PDF pode ter chegado agora.
    if (emUso.has(sha256) || (await sha256sEmUso(ambiente.DB, [sha256])).has(sha256)) {
      resumo.objetosMantidos += chaves.size
      continue
    }
    await ambiente.ARQUIVOS.delete([...chaves])
    resumo.objetosApagados += chaves.size
  }
}

async function etapaUploads(
  ambiente: AmbienteDaManutencao,
  agora: Date,
  porPagina: number,
  resumo: ResumoDaManutencao,
): Promise<void> {
  for (let pagina = 0; pagina < PAGINAS_POR_ETAPA; pagina++) {
    const vencidos = await uploadsVencidos(ambiente.DB, agora, { limite: porPagina })
    if (vencidos.length === 0) return
    const { documentos, analises } = await apagarUploads(
      ambiente.DB,
      vencidos.map(({ usuarioId, documentoId }) => ({ usuarioId, documentoId })),
      agora,
    )
    resumo.uploads.documentos += documentos.length
    resumo.uploads.analises += analises
    await apagarArquivosSemDono(ambiente, documentos, resumo)
    // Nenhum apagado (todos renovados no meio): sair evita repetir a mesma página.
    if (vencidos.length < porPagina || documentos.length === 0) return
  }
}

async function etapaCatalogo(
  ambiente: AmbienteDaManutencao,
  agora: Date,
  porPagina: number,
  resumo: ResumoDaManutencao,
): Promise<void> {
  for (let pagina = 0; pagina < PAGINAS_POR_ETAPA; pagina++) {
    const vencidos = await documentosDoCatalogoVencidos(ambiente.DB, agora, { limite: porPagina })
    if (vencidos.length === 0) return
    const apagados = await apagarDocumentosDoCatalogo(
      ambiente.DB,
      vencidos.map((doc) => doc.documentoId),
    )
    resumo.documentosDoCatalogo += apagados.length
    await apagarArquivosSemDono(ambiente, apagados, resumo)
    if (vencidos.length < porPagina || apagados.length === 0) return
  }
}

async function etapaFotos(
  ambiente: AmbienteDaManutencao,
  agora: Date,
  porPagina: number,
  resumo: ResumoDaManutencao,
): Promise<void> {
  for (let pagina = 0; pagina < PAGINAS_POR_ETAPA; pagina++) {
    const vencidas = await fotosVencidas(ambiente.DB, agora, { limite: porPagina })
    if (vencidas.length === 0) return
    // Primeiro o R2, depois a linha: se a liberação falhar, amanhã o `delete` repete (idempotente).
    await ambiente.ARQUIVOS.delete(vencidas.map((foto) => foto.r2Key))
    resumo.objetosApagados += vencidas.length
    resumo.fotos += await liberarFotos(
      ambiente.DB,
      vencidas.map((foto) => foto.id),
    )
    if (vencidas.length < porPagina) return
  }
}

/** Põe o e-mail de conta apagada na fila. Falha não segura a exclusão (é LGPD; o aviso é cortesia). */
async function avisarContaApagada(
  ambiente: AmbienteDaManutencao,
  usuarioId: string,
  email: string,
): Promise<boolean> {
  try {
    const { mensagem, atrasoS } = mensagemDeContaApagada({ usuarioId, email })
    await ambiente.FILA_NOTIFICAR.send(mensagem, { delaySeconds: atrasoS })
    return true
  } catch (erro) {
    console.error('manutenção: e-mail de conta apagada não entrou na fila', { erro: texto(erro) })
    return false
  }
}

async function etapaContas(
  ambiente: AmbienteDaManutencao,
  agora: Date,
  porPagina: number,
  resumo: ResumoDaManutencao,
): Promise<void> {
  for (let pagina = 0; pagina < PAGINAS_POR_ETAPA; pagina++) {
    const contas = await contasParaApagar(ambiente.DB, agora, { limite: porPagina })
    if (contas.length === 0) return
    let apagadasNaPagina = 0
    for (const { usuarioId } of contas) {
      // O e-mail é lido antes (depois a linha não existe) e vai para a fila antes de apagar; o
      // consumidor só envia se a conta tiver sumido (entrar de novo no meio cancela o pedido).
      const email = (await doUsuario(ambiente.DB, usuarioId).eu())?.email ?? null
      const enfileirado = email ? await avisarContaApagada(ambiente, usuarioId, email) : false
      const { apagada, documentos } = await apagarContaMarcada(ambiente.DB, usuarioId, agora)
      if (!apagada) continue
      apagadasNaPagina += 1
      resumo.contas += 1
      if (email && !enfileirado) resumo.emailsNaoEnviados += 1
      await apagarArquivosSemDono(ambiente, documentos, resumo)
    }
    if (contas.length < porPagina || apagadasNaPagina === 0) return
  }
}

/**
 * Rastreio de abertura e clique no domínio do remetente. Decisão do fundador (14/12/2026): o
 * rastreio fica LIGADO no domínio `marct.co` (compartilhado com outro produto) e a política de
 * privacidade o declara (operacao.md §4). A manutenção só confere e registra a situação no resumo
 * (`desligado`, `ligado`, `dominio_ausente`, `erro`, `sem_configuracao`), sem alertar a equipe e
 * sem mudar a configuração externa.
 */
async function etapaRastreio(
  ambiente: AmbienteDaManutencao,
  resumo: ResumoDaManutencao,
  opcoes: OpcoesDaManutencao,
): Promise<void> {
  if (!ambiente.MILLIONSEND_API_KEY || !ambiente.EMAIL_REMETENTE) {
    resumo.rastreio = 'sem_configuracao'
    return
  }
  let conferido: Awaited<ReturnType<typeof conferirRastreioDaMillionSend>>
  try {
    conferido = await conferirRastreioDaMillionSend(
      {
        apiKey: ambiente.MILLIONSEND_API_KEY,
        baseUrl: enderecoSoNoLocal(ambiente, ambiente.MILLIONSEND_BASE_URL),
        fetch: opcoes.fetch,
      },
      ambiente.EMAIL_REMETENTE,
    )
  } catch (erro) {
    console.error('manutenção: rastreio da MillionSend não conferido', { erro: texto(erro) })
    resumo.rastreio = 'erro'
    return
  }
  resumo.rastreio = conferido.situacao
  console.log('manutenção: rastreio da MillionSend', {
    dominio: conferido.dominio,
    situacao: conferido.situacao,
    abertura: conferido.abertura,
    clique: conferido.clique,
  })
}

async function etapaAcessos(
  ambiente: AmbienteDaManutencao,
  agora: Date,
  resumo: ResumoDaManutencao,
): Promise<void> {
  resumo.linksVencidos = await apagarVerificacoesVencidas(ambiente.DB, agora)
  resumo.sessoesVencidas = await apagarSessoesVencidas(ambiente.DB, agora)
  resumo.acessosVencidos = await apagarRegistrosDeAcessoVencidos(ambiente.DB, agora)
}

/** `pdfs/{sha256}.pdf` ou `textos/{sha256}.json` → o `sha256`; outra chave → `null`. */
export function sha256DaChave(chave: string): string | null {
  const achou = /^(?:pdfs\/([0-9a-f]{64})\.pdf|textos\/([0-9a-f]{64})\.json)$/.exec(chave)
  return achou ? (achou[1] ?? achou[2] ?? null) : null
}

/**
 * Varre `pdfs/` e `textos/` e apaga o objeto cujo `sha256` nenhuma linha de `documento` usa (de
 * qualquer dono ou do catálogo) e que tem mais de `DIAS_ATE_APAGAR_ORFAO_DO_R2` dias: a idade mínima
 * protege o arquivo que acabou de subir e ainda não ganhou a linha. Confere de novo antes de apagar.
 */
async function etapaOrfaos(
  ambiente: AmbienteDaManutencao,
  agora: Date,
  resumo: ResumoDaManutencao,
): Promise<void> {
  const corte = agora.getTime() - DIAS_ATE_APAGAR_ORFAO_DO_R2 * DIA_MS
  for (const prefixo of ['pdfs/', 'textos/']) {
    let cursor: string | undefined
    let vistos = 0
    do {
      const pagina = await ambiente.ARQUIVOS.list({ prefix: prefixo, cursor, limit: 1000 })
      vistos += pagina.objects.length
      const porSha = new Map<string, string[]>()
      for (const objeto of pagina.objects) {
        const sha256 = sha256DaChave(objeto.key)
        if (!sha256 || objeto.uploaded.getTime() > corte) continue
        porSha.set(sha256, [...(porSha.get(sha256) ?? []), objeto.key])
      }
      const emUso = await sha256sEmUso(ambiente.DB, [...porSha.keys()])
      for (const [sha256, chaves] of porSha) {
        if (emUso.has(sha256) || (await sha256sEmUso(ambiente.DB, [sha256])).has(sha256)) continue
        await ambiente.ARQUIVOS.delete(chaves)
        resumo.orfaosApagados += chaves.length
      }
      cursor = pagina.truncated ? pagina.cursor : undefined
    } while (cursor && vistos < MAXIMO_DE_OBJETOS_NA_VARREDURA)
  }
}

/** Roda a manutenção inteira. Erro numa etapa vai para `falhas` e as outras seguem. */
export async function rodarManutencao(
  ambiente: AmbienteDaManutencao,
  agora: Date,
  opcoes: OpcoesDaManutencao = {},
): Promise<ResumoDaManutencao> {
  const porPagina = opcoes.porPagina ?? MAXIMO_DE_ITENS_POR_MANUTENCAO
  const resumo: ResumoDaManutencao = {
    uploads: { documentos: 0, analises: 0 },
    documentosDoCatalogo: 0,
    fotos: 0,
    contas: 0,
    objetosApagados: 0,
    objetosMantidos: 0,
    emailsNaoEnviados: 0,
    rastreio: 'nao_conferido',
    linksVencidos: 0,
    sessoesVencidas: 0,
    acessosVencidos: 0,
    orfaosApagados: 0,
    falhas: [],
  }
  const etapas: [string, () => Promise<void>][] = [
    ['uploads', () => etapaUploads(ambiente, agora, porPagina, resumo)],
    ['catalogo', () => etapaCatalogo(ambiente, agora, porPagina, resumo)],
    ['fotos', () => etapaFotos(ambiente, agora, porPagina, resumo)],
    ['contas', () => etapaContas(ambiente, agora, porPagina, resumo)],
    ['rastreio', () => etapaRastreio(ambiente, resumo, opcoes)],
    ['acessos', () => etapaAcessos(ambiente, agora, resumo)],
    // Por último: o que as etapas acima apagaram do D1 e não conseguiram tirar do R2 vira órfão.
    ['orfaos', () => etapaOrfaos(ambiente, agora, resumo)],
  ]
  for (const [nome, etapa] of etapas) {
    if (opcoes.soContas && nome !== 'contas') continue
    try {
      await etapa()
    } catch (erro) {
      console.error('manutenção: etapa falhou', { etapa: nome, erro: texto(erro) })
      resumo.falhas.push(nome)
    }
  }
  return resumo
}
