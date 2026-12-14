// Manutenção diária (03:00, frente H, H5; operacao.md §4; preparo da fatia 5, pedido #82): retenção
// de uploads, PDFs coletados e fotos, e exclusão das contas marcadas por `apagarConta()`.
//
// O R2 é endereçado pelo conteúdo (`pdfs/{sha256}.pdf`, `textos/{sha256}.json`) e o mesmo arquivo pode
// estar em várias linhas de `documento` (donos diferentes, ou um upload que repete um edital do
// catálogo). Por isso as funções que apagam linhas devolvem os `sha256` envolvidos, e a H só apaga o
// objeto do R2 depois de `sha256sEmUso` dizer que nenhuma linha restante usa aquele conteúdo.
// Sobra uma janela pequena: um upload do mesmo PDF registrado entre a conferência e o `delete` no R2
// perde o arquivo (a análise dele falha com `documento_ausente`); a H confere de novo logo antes de
// apagar cada objeto para encolher a janela.
//
// Tudo aqui atravessa donos por definição (rotina da plataforma): as consultas dizem o motivo.
import type { D1Database } from '@cloudflare/workers-types'
import { and, eq, inArray, isNotNull, lte, sql, type SQL } from 'drizzle-orm'
import {
  DIAS_DE_RETENCAO_DA_FOTO,
  DIAS_DE_RETENCAO_DA_SESSAO_VENCIDA,
  DIAS_DE_RETENCAO_DO_PDF_COLETADO,
  DIAS_DE_RETENCAO_DO_REGISTRO_DE_ACESSO,
  MAXIMO_DE_ITENS_POR_MANUTENCAO,
} from '../contratos/retencao'
import { novoId } from '../contratos/ids'
import { DIA_MS } from '../contratos/tempo'
import { abrirBanco } from './banco'
import { doUsuario, entreUsuarios, global } from './dono'
import {
  analise,
  convite,
  documento,
  editalCaixa,
  imovelFoto,
  listaEspera,
  mensagemMorta,
  notificacao,
  registroAcesso,
  usuario,
} from './schema'

/** Ids por `IN (...)`: o D1 aceita no máximo 100 variáveis por instrução. */
const POR_INSTRUCAO = 90

function limiteDe(limite: number | undefined): number {
  return Math.min(Math.max(Math.trunc(limite ?? MAXIMO_DE_ITENS_POR_MANUTENCAO), 1), 1000)
}

function emBlocos<T>(lista: T[], tamanho = POR_INSTRUCAO): T[][] {
  const blocos: T[][] = []
  for (let i = 0; i < lista.length; i += tamanho) blocos.push(lista.slice(i, i + tamanho))
  return blocos
}

/** Objeto do R2 de um documento (o PDF e, se houver, o texto). */
export interface ArquivosDoDocumento {
  documentoId: string
  sha256: string
  r2Key: string
  textoR2Key: string | null
}

// Uploads (F8): 90 dias -----------------------------------------------------------------------------

export interface UploadVencido extends ArquivosDoDocumento {
  usuarioId: string
  apagarEm: string
}

/** Documentos de upload com `apagar_em` vencido (mais antigos primeiro). */
export async function uploadsVencidos(
  d1: D1Database,
  agora: Date = new Date(),
  opcoes: { limite?: number } = {},
): Promise<UploadVencido[]> {
  const linhas = await entreUsuarios(d1, 'manutenção: uploads vencidos')
    .selecionar(
      documento,
      and(
        isNotNull(documento.usuarioId),
        eq(documento.origem, 'upload'),
        lte(documento.apagarEm, agora.toISOString()),
      ),
    )
    .orderBy(documento.apagarEm, documento.id)
    .limit(limiteDe(opcoes.limite))
  return linhas.map((linha) => ({
    documentoId: linha.id,
    usuarioId: linha.usuarioId as string,
    sha256: linha.sha256,
    r2Key: linha.r2Key,
    textoR2Key: linha.textoR2Key,
    apagarEm: linha.apagarEm as string,
  }))
}

/**
 * Apaga os uploads vencidos: as análises de upload que usam o documento (a conversa do chat vai junto
 * pela cascata) e o próprio documento, num lote atômico por upload. Só apaga se o documento ainda
 * estiver vencido em `agora` (o usuário pode ter reenviado o PDF, o que renova o prazo). Devolve os
 * documentos apagados, com os `sha256` para conferir no R2.
 */
export async function apagarUploads(
  d1: D1Database,
  itens: { usuarioId: string; documentoId: string }[],
  agora: Date = new Date(),
): Promise<{ documentos: ArquivosDoDocumento[]; analises: number }> {
  const instante = agora.toISOString()
  const documentos: ArquivosDoDocumento[] = []
  let analises = 0
  for (const { usuarioId, documentoId } of itens) {
    const escopo = doUsuario(d1, usuarioId)
    const aindaVencido = sql`exists (select 1 from documento d where d.id = ${documentoId}
      and d.usuario_id = ${usuarioId} and d.origem = 'upload' and d.apagar_em <= ${instante})`
    const [apagadas, apagados] = (await escopo.lote([
      escopo
        .apagar(
          analise,
          sql`${analise.imovelId} is null and ${aindaVencido} and exists (
            select 1 from json_each(${analise.documentoIds}) where value = ${documentoId})`,
        )
        .returning({ id: analise.id }),
      escopo
        .apagar(
          documento,
          and(
            eq(documento.id, documentoId),
            eq(documento.origem, 'upload'),
            lte(documento.apagarEm, instante),
          ),
        )
        .returning({
          documentoId: documento.id,
          sha256: documento.sha256,
          r2Key: documento.r2Key,
          textoR2Key: documento.textoR2Key,
        }),
    ])) as [{ id: string }[], ArquivosDoDocumento[]]
    analises += apagadas.length
    documentos.push(...apagados)
  }
  return { documentos, analises }
}

/**
 * Quais destes `sha256` ainda são usados por alguma linha de `documento` (de qualquer dono, ou do
 * catálogo). Só apague do R2 o que NÃO estiver no conjunto.
 */
export async function sha256sEmUso(d1: D1Database, sha256s: string[]): Promise<Set<string>> {
  const unicos = [...new Set(sha256s)]
  const emUso = new Set<string>()
  // Atravessa donos de propósito: o objeto do R2 é compartilhado por conteúdo.
  const banco = abrirBanco(d1)
  for (const bloco of emBlocos(unicos)) {
    const linhas = await banco
      .selectDistinct({ sha256: documento.sha256 })
      .from(documento)
      .where(inArray(documento.sha256, bloco))
    for (const linha of linhas) emUso.add(linha.sha256)
  }
  return emUso
}

// PDFs coletados: imóvel ativo + 1 ano ------------------------------------------------------------

/**
 * Documentos do catálogo vencidos: com `apagar_em` vencido, ou (sem `apagar_em`) criados há mais de
 * um ano, sem nenhum imóvel ligado que ainda não esteja encerrado ou que tenha sido visto no último
 * ano, e sem edital da Caixa (`edital_caixa.documento_id`) com leilão no último ano.
 */
export async function documentosDoCatalogoVencidos(
  d1: D1Database,
  agora: Date = new Date(),
  opcoes: { limite?: number } = {},
): Promise<ArquivosDoDocumento[]> {
  const instante = agora.toISOString()
  const corte = new Date(agora.getTime() - DIAS_DE_RETENCAO_DO_PDF_COLETADO * DIA_MS).toISOString()
  return abrirBanco(d1).all<ArquivosDoDocumento>(sql`
    select d.id as documentoId, d.sha256 as sha256, d.r2_key as r2Key, d.texto_r2_key as textoR2Key
    from documento d
    where d.usuario_id is null and (
      (d.apagar_em is not null and d.apagar_em <= ${instante})
      or (d.apagar_em is null and d.criado_em <= ${corte}
        and not exists (
          select 1 from imovel_documento l join imovel i on i.id = l.imovel_id
          where l.documento_id = d.id
            and (i.status <> 'encerrado' or i.visto_ultimo_em is null or i.visto_ultimo_em > ${corte}))
        and not exists (
          select 1 from edital_caixa e
          where e.documento_id = d.id
            and coalesce(e.data_leilao_2, e.data_leilao_1, e.indexado_em, ${instante}) > ${corte})))
    order by d.id
    limit ${limiteDe(opcoes.limite)}`)
}

/**
 * Apaga documentos do catálogo (a ligação com o imóvel vai pela cascata; o edital da Caixa perde o
 * `documento_id`). Nunca alcança documento de usuário (porta `global`). Devolve os apagados.
 */
export async function apagarDocumentosDoCatalogo(
  d1: D1Database,
  ids: string[],
): Promise<ArquivosDoDocumento[]> {
  const banco = global(d1)
  const apagados: ArquivosDoDocumento[] = []
  for (const bloco of emBlocos([...new Set(ids)])) {
    const [, linhas] = (await banco.lote([
      banco.atualizar(editalCaixa, { documentoId: null }, inArray(editalCaixa.documentoId, bloco)),
      banco.apagar(documento, inArray(documento.id, bloco)).returning({
        documentoId: documento.id,
        sha256: documento.sha256,
        r2Key: documento.r2Key,
        textoR2Key: documento.textoR2Key,
      }),
    ])) as [unknown, ArquivosDoDocumento[]]
    apagados.push(...linhas)
  }
  return apagados
}

// Fotos: 90 dias depois do fim do leilão ---------------------------------------------------------

export interface FotoVencida {
  id: string
  imovelId: string
  r2Key: string
}

/**
 * Fotos guardadas no R2 (`r2_key`) vencidas: `apagar_em` vencido, ou (sem `apagar_em`) a última data
 * de leilão do imóvel há mais de 90 dias. Fotos só com link de origem (D11) não entram.
 */
export async function fotosVencidas(
  d1: D1Database,
  agora: Date = new Date(),
  opcoes: { limite?: number } = {},
): Promise<FotoVencida[]> {
  const instante = agora.toISOString()
  const corte = new Date(agora.getTime() - DIAS_DE_RETENCAO_DA_FOTO * DIA_MS).toISOString()
  return abrirBanco(d1).all<FotoVencida>(sql`
    select f.id as id, f.imovel_id as imovelId, f.r2_key as r2Key
    from imovel_foto f join imovel i on i.id = f.imovel_id
    where f.r2_key is not null and (
      (f.apagar_em is not null and f.apagar_em <= ${instante})
      or (f.apagar_em is null and coalesce(i.data_leilao_2, i.data_leilao_1) <= ${corte}))
    order by f.id
    limit ${limiteDe(opcoes.limite)}`)
}

/**
 * Marca as fotos como fora do R2 (`r2_key` e `apagar_em` nulos). A linha fica com o link de origem e
 * o crédito (D11). Chame depois de apagar os objetos. Devolve quantas mudaram.
 */
export async function liberarFotos(d1: D1Database, ids: string[]): Promise<number> {
  let total = 0
  for (const bloco of emBlocos([...new Set(ids)])) {
    const linhas = await global(d1)
      .atualizar(imovelFoto, { r2Key: null, apagarEm: null }, inArray(imovelFoto.id, bloco))
      .returning({ id: imovelFoto.id })
    total += linhas.length
  }
  return total
}

// Contas marcadas para exclusão (LGPD, até 24 h) ------------------------------------------------

/** Contas com `apagar_em` vencido (mais antigas primeiro). */
export async function contasParaApagar(
  d1: D1Database,
  agora: Date = new Date(),
  opcoes: { limite?: number } = {},
): Promise<{ usuarioId: string; apagarEm: string }[]> {
  const linhas = await entreUsuarios(d1, 'manutenção: contas marcadas para exclusão')
    .selecionarCampos(
      { usuarioId: usuario.id, apagarEm: usuario.apagarEm },
      usuario,
      and(isNotNull(usuario.apagarEm), lte(usuario.apagarEm, agora.toISOString())),
    )
    .orderBy(usuario.apagarEm, usuario.id)
    .limit(limiteDe(opcoes.limite))
  return linhas.map((linha) => ({ usuarioId: linha.usuarioId, apagarEm: linha.apagarEm as string }))
}

/**
 * Apaga a conta de vez, se ainda estiver marcada e vencida em `agora` (entrar de novo cancela a
 * exclusão): a linha do usuário e, pela cascata, perfis, compatibilidades, ajustes, favoritos, chats,
 * cotas, preferências, itens de alerta, sessões, uploads (documentos e análises) e eventos de
 * rastreio; as notificações endereçadas a ele e as mensagens mortas da fila `notificar` com o e-mail
 * ou o id dele (DLQ, `mensagem_morta.corpo`) também saem, e o e-mail sai do convite e da lista de
 * espera (pedidos #82 d e #90 a). Só o registro de acesso fica, por 6 meses (Marco Civil, art. 15).
 * Devolve se apagou e os arquivos dos uploads, para conferir no R2.
 */
export async function apagarContaMarcada(
  d1: D1Database,
  usuarioId: string,
  agora: Date = new Date(),
): Promise<{ apagada: boolean; documentos: ArquivosDoDocumento[] }> {
  const instante = agora.toISOString()
  const escopo = entreUsuarios(d1, 'manutenção: exclusão de conta (LGPD)')
  const vencida = sql`exists (select 1 from usuario u where u.id = ${usuarioId}
    and u.apagar_em is not null and u.apagar_em <= ${instante})`
  const documentos = await escopo.selecionarCampos(
    {
      documentoId: documento.id,
      sha256: documento.sha256,
      r2Key: documento.r2Key,
      textoR2Key: documento.textoR2Key,
    },
    documento,
    eq(documento.usuarioId, usuarioId),
  )
  // A notificação não tem chave estrangeira (o destino pode ser lead, lista de espera ou convite).
  // A mensagem morta guarda o corpo inteiro (com o e-mail do destino); antes de a linha do usuário
  // sumir, enquanto o e-mail ainda pode ser comparado.
  // O e-mail sai também do convite e da lista de espera (decisão do fundador, 14/12/2026; pedidos
  // #82 d e #90 a): nada da pessoa fica depois da exclusão, salvo o registro de acesso (6 meses).
  const doEmail = (coluna: typeof convite.email | typeof listaEspera.email) =>
    sql`${vencida} and lower(${coluna}) =
      (select lower(u.email) from usuario u where u.id = ${usuarioId})`
  const [, , , , apagados] = (await escopo.lote([
    global(d1).apagar(convite, doEmail(convite.email)),
    global(d1).apagar(listaEspera, doEmail(listaEspera.email)),
    global(d1).apagar(
      notificacao,
      sql`${notificacao.destinoTipo} = 'usuario' and ${notificacao.destinoId} = ${usuarioId} and ${vencida}`,
    ),
    global(d1).apagar(
      mensagemMorta,
      sql`${mensagemMorta.fila} = 'notificar' and ${vencida} and (
        json_extract(${mensagemMorta.corpo}, '$.dados.destinoId') = ${usuarioId}
        or lower(json_extract(${mensagemMorta.corpo}, '$.destino')) =
          (select lower(u.email) from usuario u where u.id = ${usuarioId}))`,
    ),
    escopo
      .apagar(
        usuario,
        and(
          eq(usuario.id, usuarioId),
          isNotNull(usuario.apagarEm),
          lte(usuario.apagarEm, instante),
        ) as SQL,
      )
      .returning({ id: usuario.id }),
  ])) as [unknown, unknown, unknown, unknown, { id: string }[]]
  return apagados.length > 0 ? { apagada: true, documentos } : { apagada: false, documentos: [] }
}

// Links mágicos e sessões vencidos (pedido #89 c) ------------------------------------------------

/**
 * Apaga os links mágicos (`verificacao`, com o e-mail no identificador) já vencidos. Um link vencido
 * não serve para nada; o Better Auth só apaga o que é usado. Devolve quantos saíram.
 */
export async function apagarVerificacoesVencidas(
  d1: D1Database,
  agora: Date = new Date(),
): Promise<number> {
  // Tabela do login, sem dono: atravessa usuários por definição (rotina da plataforma).
  const resultado = await d1
    .prepare('delete from verificacao where expira_em <= ?')
    .bind(agora.toISOString())
    .run()
  return resultado.meta.changes ?? 0
}

/**
 * Apaga as sessões vencidas há mais de `DIAS_DE_RETENCAO_DA_SESSAO_VENCIDA` dias (hoje 0: a linha tem
 * IP e navegador, e o registro de acesso de 6 meses fica em `registro_acesso`). Sessão viva fica.
 * Devolve quantas saíram.
 */
export async function apagarSessoesVencidas(
  d1: D1Database,
  agora: Date = new Date(),
): Promise<number> {
  const corte = new Date(agora.getTime() - DIAS_DE_RETENCAO_DA_SESSAO_VENCIDA * DIA_MS)
  const resultado = await d1
    .prepare('delete from sessao where expira_em <= ?')
    .bind(corte.toISOString())
    .run()
  return resultado.meta.changes ?? 0
}

// Registro de acesso (Marco Civil da Internet, art. 15) -----------------------------------------

/**
 * Grava o IP, a data e a hora de uma entrada (sessão criada). Melhor esforço do lado de quem chama:
 * o login não para se a gravação falhar.
 */
export async function registrarAcesso(
  d1: D1Database,
  usuarioId: string,
  ip: string | null | undefined,
  agora: Date = new Date(),
): Promise<void> {
  // Tabela global da plataforma (sobrevive à exclusão da conta, por obrigação legal).
  await global(d1).inserir(registroAcesso, {
    id: novoId('acs', agora.getTime()),
    usuarioId,
    ip: ip?.trim() ? ip.trim().slice(0, 64) : null,
    criadoEm: agora.toISOString(),
  })
}

/**
 * Apaga os registros de acesso com mais de `DIAS_DE_RETENCAO_DO_REGISTRO_DE_ACESSO` dias (6 meses).
 * Devolve quantos saíram.
 */
export async function apagarRegistrosDeAcessoVencidos(
  d1: D1Database,
  agora: Date = new Date(),
): Promise<number> {
  const corte = new Date(agora.getTime() - DIAS_DE_RETENCAO_DO_REGISTRO_DE_ACESSO * DIA_MS)
  const resultado = await d1
    .prepare('delete from registro_acesso where criado_em <= ?')
    .bind(corte.toISOString())
    .run()
  return resultado.meta.changes ?? 0
}
