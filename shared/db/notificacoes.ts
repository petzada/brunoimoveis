// Alertas, resumos, preferências, descadastro e dados da conta (notificacoes.md §2; preparo da
// fatia 5, pedido #82). Quem usa: a frente H (rotina de alertas, H1 registrando itens, rota
// `/api/descadastro`) e a I2 (`/api/conta`).
//
// - `preferencia_notificacao` (👤): uma linha por usuário, criada com os padrões e o token de
//   descadastro na primeira leitura (`preferenciasDoUsuario`/`tokenDeDescadastro`).
// - `alerta_item` (👤): o que cada usuário deve receber. A PK é a chave de idempotência
//   `usuario:imovel:motivo:referencia`; `agruparItensDeAlerta` prende até 5 pendentes a uma mensagem
//   (`chave_mensagem`) e, repetido com a mesma chave, devolve os mesmos itens.
// - Rotinas que atravessam usuários (destinatários, leilão em 48 h, descadastro pelo token) usam
//   `entreUsuarios` ou SQL com o motivo no comentário.
import type { D1Database } from '@cloudflare/workers-types'
import { and, asc, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm'
import type { Papel } from '../contratos/conta'
import {
  MAXIMO_DE_IMOVEIS_POR_ALERTA,
  novoTokenDeDescadastro,
  PREFERENCIAS_PADRAO,
  type AlteracaoDePreferencias,
  type DadosDaConta,
  type FrequenciaDeAlerta,
  type ItemDeAlerta,
  type MotivoDeAlerta,
  type NovoItemDeAlerta,
  type PedidoDeConta,
  type PreferenciasDeAlerta,
} from '../contratos/notificacoes'
import type { ResultadoCompatibilidade } from '../contratos/regras'
import { abrirBanco } from './banco'
import { doUsuario, entreUsuarios, type Linha } from './dono'
import { alertaItem, compatibilidade, imovel, preferenciaNotificacao } from './schema'

type LinhaPreferencia = Linha<typeof preferenciaNotificacao>
type LinhaAlertaItem = Linha<typeof alertaItem>

function preferenciasDaLinha(linha: LinhaPreferencia): PreferenciasDeAlerta {
  return {
    emailLigado: linha.emailLigado,
    whatsappLigado: linha.whatsappLigado,
    frequencia: linha.frequencia as FrequenciaDeAlerta,
    whatsappE164: linha.whatsappE164,
    optinWhatsappEm: linha.optinWhatsappEm,
  }
}

/** A linha de preferências do usuário, criada com os padrões e um token novo se ainda não existe. */
async function garantirPreferencias(d1: D1Database, usuarioId: string): Promise<LinhaPreferencia> {
  const escopo = doUsuario(d1, usuarioId)
  const existente = await escopo.primeiro(preferenciaNotificacao)
  if (existente) return existente
  await escopo
    .inserir(preferenciaNotificacao, {
      emailLigado: PREFERENCIAS_PADRAO.emailLigado,
      whatsappLigado: PREFERENCIAS_PADRAO.whatsappLigado,
      frequencia: PREFERENCIAS_PADRAO.frequencia,
      descadastroToken: novoTokenDeDescadastro(),
    })
    .onConflictDoNothing()
  const criada = await escopo.primeiro(preferenciaNotificacao)
  if (!criada) throw new Error('preferências: linha sumiu durante a gravação')
  return criada
}

/** Preferências de alerta do usuário (cria a linha com os padrões na primeira vez). */
export async function preferenciasDoUsuario(
  d1: D1Database,
  usuarioId: string,
): Promise<PreferenciasDeAlerta> {
  return preferenciasDaLinha(await garantirPreferencias(d1, usuarioId))
}

/** Token de descadastro do usuário, para o link do rodapé (`urlDeDescadastro`). */
export async function tokenDeDescadastro(d1: D1Database, usuarioId: string): Promise<string> {
  return (await garantirPreferencias(d1, usuarioId)).descadastroToken
}

/**
 * Grava a mudança nas preferências e devolve como ficou. Ligar o WhatsApp marca o opt-in (D9) se
 * ainda não havia; desligar apaga o opt-in. Ligar o WhatsApp sem número gravado lança: a rota valida
 * antes (e confere a flag `whatsapp_alertas`, M1).
 */
export async function gravarPreferencias(
  d1: D1Database,
  usuarioId: string,
  mudanca: AlteracaoDePreferencias,
  agora: Date = new Date(),
): Promise<PreferenciasDeAlerta> {
  const atual = await garantirPreferencias(d1, usuarioId)
  const valores: Partial<LinhaPreferencia> = {}
  if (mudanca.emailLigado !== undefined) valores.emailLigado = mudanca.emailLigado
  if (mudanca.frequencia !== undefined) valores.frequencia = mudanca.frequencia
  if (mudanca.whatsappE164 !== undefined) valores.whatsappE164 = mudanca.whatsappE164
  if (mudanca.whatsappLigado !== undefined) {
    const numero = mudanca.whatsappE164 !== undefined ? mudanca.whatsappE164 : atual.whatsappE164
    if (mudanca.whatsappLigado && !numero) {
      throw new Error('preferências: ligar o WhatsApp exige o número')
    }
    valores.whatsappLigado = mudanca.whatsappLigado
    valores.optinWhatsappEm = mudanca.whatsappLigado
      ? (atual.optinWhatsappEm ?? agora.toISOString())
      : null
  }
  const escopo = doUsuario(d1, usuarioId)
  if (Object.keys(valores).length > 0) await escopo.atualizar(preferenciaNotificacao, valores)
  return preferenciasDaLinha((await escopo.primeiro(preferenciaNotificacao)) ?? atual)
}

/**
 * Descadastro de um clique (`/api/descadastro?token=`, rota pública): desliga os e-mails do dono do
 * token. Idempotente. Token que não existe devolve `null` (a rota responde 404 sem dizer mais nada).
 */
export async function descadastrarPorToken(
  d1: D1Database,
  token: string,
): Promise<{ usuarioId: string } | null> {
  // Atravessa usuários: quem chega pelo link não tem sessão; o token identifica o dono.
  const linhas = await entreUsuarios(d1, 'descadastro pelo token do e-mail')
    .atualizar(
      preferenciaNotificacao,
      { emailLigado: false },
      eq(preferenciaNotificacao.descadastroToken, token),
    )
    .returning({ usuarioId: preferenciaNotificacao.usuarioId })
  return linhas[0] ?? null
}

// Conta (`/api/conta`, I2) -----------------------------------------------------------------------

/** Dados da conta do usuário da sessão (`GET /api/conta`), ou `null` se a conta não existe. */
export async function dadosDaConta(
  d1: D1Database,
  usuarioId: string,
): Promise<DadosDaConta | null> {
  const eu = await doUsuario(d1, usuarioId).eu()
  if (!eu) return null
  return {
    id: eu.id,
    nome: eu.nome,
    email: eu.email,
    papel: eu.papel as Papel,
    criadoEm: eu.criadoEm,
    apagarEm: eu.apagarEm,
    preferencias: await preferenciasDoUsuario(d1, usuarioId),
  }
}

/** `PUT /api/conta`: nome e preferências. Devolve os dados como ficaram (`null` sem conta). */
export async function atualizarConta(
  d1: D1Database,
  usuarioId: string,
  pedido: PedidoDeConta,
  agora: Date = new Date(),
): Promise<DadosDaConta | null> {
  const escopo = doUsuario(d1, usuarioId)
  if (!(await escopo.eu())) return null
  if (pedido.nome !== undefined) await escopo.atualizarEu({ nome: pedido.nome })
  if (pedido.preferencias) await gravarPreferencias(d1, usuarioId, pedido.preferencias, agora)
  return dadosDaConta(d1, usuarioId)
}

// Itens de alerta --------------------------------------------------------------------------------

/** 6 variáveis por linha: 16 linhas por instrução ficam abaixo das 100 do D1. */
const ITENS_POR_INSERT = 16

function itemDaLinha(linha: LinhaAlertaItem): ItemDeAlerta {
  return {
    usuarioId: linha.usuarioId,
    imovelId: linha.imovelId,
    motivo: linha.motivo as MotivoDeAlerta,
    referencia: linha.referencia,
    perfilId: linha.perfilId,
    registradoEm: linha.registradoEm,
    chaveMensagem: linha.chaveMensagem,
  }
}

/**
 * Registra imóveis a avisar ao usuário. O que já foi registrado pelo mesmo motivo (e referência) é
 * ignorado: é a idempotência `usuario:imovel:motivo` (notificacoes.md §2). Devolve quantos entraram.
 * Imóvel inexistente lança (chave estrangeira).
 */
export async function registrarItensDeAlerta(
  d1: D1Database,
  usuarioId: string,
  itens: NovoItemDeAlerta[],
  agora: Date = new Date(),
): Promise<number> {
  if (itens.length === 0) return 0
  const escopo = doUsuario(d1, usuarioId)
  const registradoEm = agora.toISOString()
  const linhas = itens.map((item) => ({
    imovelId: item.imovelId,
    motivo: item.motivo,
    referencia: item.referencia ?? '',
    perfilId: item.perfilId ?? null,
    registradoEm,
  }))
  const consultas = []
  for (let i = 0; i < linhas.length; i += ITENS_POR_INSERT) {
    consultas.push(
      escopo
        .inserir(alertaItem, linhas.slice(i, i + ITENS_POR_INSERT))
        .onConflictDoNothing()
        .returning(),
    )
  }
  const resultados = (await escopo.lote(consultas as [never, ...never[]])) as unknown[][]
  return resultados.reduce((total, lista) => total + lista.length, 0)
}

/** Itens ainda pendentes do usuário (mais antigos primeiro). */
export async function itensPendentes(
  d1: D1Database,
  usuarioId: string,
  opcoes: { motivos?: MotivoDeAlerta[]; registradosAte?: string } = {},
): Promise<ItemDeAlerta[]> {
  const condicoes = [isNull(alertaItem.chaveMensagem)]
  if (opcoes.motivos?.length) condicoes.push(inArray(alertaItem.motivo, opcoes.motivos))
  if (opcoes.registradosAte) {
    condicoes.push(sql`${alertaItem.registradoEm} <= ${opcoes.registradosAte}`)
  }
  const linhas = await doUsuario(d1, usuarioId)
    .selecionar(alertaItem, and(...condicoes))
    .orderBy(asc(alertaItem.registradoEm), asc(alertaItem.imovelId))
  return linhas.map(itemDaLinha)
}

/** Itens já presos à mensagem `chaveMensagem` (para montar ou remontar o e-mail). */
export async function itensDaMensagem(
  d1: D1Database,
  usuarioId: string,
  chaveMensagem: string,
): Promise<ItemDeAlerta[]> {
  const linhas = await doUsuario(d1, usuarioId)
    .selecionar(alertaItem, eq(alertaItem.chaveMensagem, chaveMensagem))
    .orderBy(asc(alertaItem.registradoEm), asc(alertaItem.imovelId))
  return linhas.map(itemDaLinha)
}

/**
 * Prende à mensagem `chaveMensagem` até `limite` itens pendentes do usuário (os mais antigos; padrão
 * 5, notificacoes.md §2) e devolve os itens dela. Atômico (uma instrução). Repetido com a mesma
 * chave, não prende outros e devolve os mesmos: reprocessar a fila não duplica nem perde item. Lista
 * vazia = nada a enviar.
 */
export async function agruparItensDeAlerta(
  d1: D1Database,
  usuarioId: string,
  chaveMensagem: string,
  opcoes: { limite?: number; motivos?: MotivoDeAlerta[]; registradosAte?: string } = {},
  agora: Date = new Date(),
): Promise<ItemDeAlerta[]> {
  const ja = await itensDaMensagem(d1, usuarioId, chaveMensagem)
  if (ja.length > 0) return ja
  const limite = Math.max(1, Math.trunc(opcoes.limite ?? MAXIMO_DE_IMOVEIS_POR_ALERTA))
  const motivos = opcoes.motivos?.length
    ? sql` and motivo in (${sql.join(
        opcoes.motivos.map((m) => sql`${m}`),
        sql`, `,
      )})`
    : sql``
  const ate = opcoes.registradosAte ? sql` and registrado_em <= ${opcoes.registradosAte}` : sql``
  // Só dentro de shared/db: o dono vai como parâmetro nas duas pontas (linha e subconsulta). O
  // `not exists` faz a instrução não prender nada se a mensagem já tem itens: duas rotinas da mesma
  // janela ao mesmo tempo (as duas leram "vazio" acima) não somam 5 + 5 na mesma chave; a segunda
  // devolve os itens da primeira.
  await abrirBanco(d1).run(sql`
    update alerta_item set chave_mensagem = ${chaveMensagem}, agrupado_em = ${agora.toISOString()}
    where usuario_id = ${usuarioId} and chave_mensagem is null and rowid in (
      select rowid from alerta_item
      where usuario_id = ${usuarioId} and chave_mensagem is null${motivos}${ate}
        and not exists (
          select 1 from alerta_item j
          where j.usuario_id = ${usuarioId} and j.chave_mensagem = ${chaveMensagem})
      order by registrado_em, imovel_id
      limit ${limite}
    )`)
  return itensDaMensagem(d1, usuarioId, chaveMensagem)
}

/**
 * Solta os itens de uma mensagem que não chegou a sair (ex.: o envio foi suprimido e a H decidiu
 * tentar no próximo resumo). Devolve quantos voltaram a pendentes.
 */
export async function soltarItensDaMensagem(
  d1: D1Database,
  usuarioId: string,
  chaveMensagem: string,
): Promise<number> {
  const linhas = await doUsuario(d1, usuarioId)
    .atualizar(
      alertaItem,
      { chaveMensagem: null, agrupadoEm: null },
      eq(alertaItem.chaveMensagem, chaveMensagem),
    )
    .returning({ imovelId: alertaItem.imovelId })
  return linhas.length
}

// Destinatários (rotina dos alertas) ---------------------------------------------------------------

export interface DestinatarioDeAlerta {
  usuarioId: string
  email: string
  frequencia: FrequenciaDeAlerta
  /** Itens pendentes (até `pendentesAte`, se dado). */
  pendentes: number
}

/**
 * Usuários que recebem alertas por e-mail na `frequencia` dada (e-mail ligado, conta não marcada
 * para exclusão), por id, paginados (`depoisDe` = último id). Quem nunca abriu as preferências conta
 * com `frequenciaPadrao` (padrão: a da tabela, `diario`). Com `soComPendentes`, só quem tem item
 * pendente registrado até `pendentesAte`.
 */
export async function destinatariosDeAlerta(
  d1: D1Database,
  opcoes: {
    frequencia: FrequenciaDeAlerta
    frequenciaPadrao?: FrequenciaDeAlerta
    pendentesAte?: string
    soComPendentes?: boolean
    depoisDe?: string
    limite?: number
  },
): Promise<DestinatarioDeAlerta[]> {
  const padrao = opcoes.frequenciaPadrao ?? PREFERENCIAS_PADRAO.frequencia
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 100), 1), 500)
  const ate = opcoes.pendentesAte ? sql` and a.registrado_em <= ${opcoes.pendentesAte}` : sql``
  const depois = opcoes.depoisDe ? sql` and u.id > ${opcoes.depoisDe}` : sql``
  const pendentes = sql`(select count(*) from alerta_item a
    where a.usuario_id = u.id and a.chave_mensagem is null${ate})`
  // Rotina da plataforma (atravessa usuários): a lista de quem recebe o alerta.
  const linhas = await abrirBanco(d1).all<{
    usuarioId: string
    email: string
    frequencia: string
    pendentes: number
  }>(sql`
    select u.id as usuarioId, u.email as email,
      coalesce(p.frequencia, ${padrao}) as frequencia, ${pendentes} as pendentes
    from usuario u
    left join preferencia_notificacao p on p.usuario_id = u.id
    where u.apagar_em is null
      and coalesce(p.email_ligado, 1) = 1
      and coalesce(p.frequencia, ${padrao}) = ${opcoes.frequencia}${depois}
      ${opcoes.soComPendentes ? sql`and ${pendentes} > 0` : sql``}
    order by u.id
    limit ${limite}`)
  return linhas.map((linha) => ({
    ...linha,
    frequencia: linha.frequencia as FrequenciaDeAlerta,
    pendentes: Number(linha.pendentes),
  }))
}

// Conteúdo dos resumos ---------------------------------------------------------------------------

export interface NovidadeQueCabe {
  perfilId: string
  imovelId: string
  resultado: ResultadoCompatibilidade
  nota: number
  /** Quando o resultado passou a ser o atual (`resultado_mudou_em`). */
  desde: string
}

/**
 * Imóveis ativos que passaram a ter o `resultado` (padrão `cabe`) num perfil do usuário a partir de
 * `desde` (resumo diário: "novos que cabem"; semanal: "até 5 que cabem"). Maior nota primeiro.
 */
export async function novidadesQueCabem(
  d1: D1Database,
  usuarioId: string,
  opcoes: { desde: string; resultados?: ResultadoCompatibilidade[]; limite?: number },
): Promise<NovidadeQueCabe[]> {
  const ativos = abrirBanco(d1)
    .select({ id: imovel.id })
    .from(imovel)
    .where(eq(imovel.status, 'ativo'))
  const linhas = await doUsuario(d1, usuarioId)
    .compatibilidades(
      and(
        inArray(compatibilidade.resultado, opcoes.resultados ?? ['cabe']),
        gte(compatibilidade.resultadoMudouEm, opcoes.desde),
        inArray(compatibilidade.imovelId, ativos),
      ),
    )
    .orderBy(desc(compatibilidade.nota), asc(compatibilidade.imovelId))
    .limit(Math.min(Math.max(Math.trunc(opcoes.limite ?? MAXIMO_DE_IMOVEIS_POR_ALERTA), 1), 100))
  return linhas.map((linha) => ({
    perfilId: linha.perfilId,
    imovelId: linha.imovelId,
    resultado: linha.resultado as ResultadoCompatibilidade,
    nota: linha.nota,
    desde: linha.resultadoMudouEm ?? linha.calculadaEm,
  }))
}

export interface EventoDeFavorito {
  eventoId: string
  imovelId: string
  /** `preco` / `praca` / `status` / `documento` / `novo` (`imovel_evento.tipo`). */
  tipo: string
  antes: unknown
  depois: unknown
  em: string
}

/**
 * Mudanças (`imovel_evento`) nos favoritos do usuário a partir de `desde`, mais antigas primeiro (até
 * 200). A H decide quais viram item (`preco_caiu`, `segunda_praca`, `encerrado`), com o `eventoId`
 * como `referencia`.
 */
export async function eventosDosFavoritos(
  d1: D1Database,
  usuarioId: string,
  opcoes: { desde: string; tipos?: string[]; limite?: number },
): Promise<EventoDeFavorito[]> {
  const tipos = opcoes.tipos?.length
    ? sql` and e.tipo in (${sql.join(
        opcoes.tipos.map((t) => sql`${t}`),
        sql`, `,
      )})`
    : sql``
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 200), 1), 500)
  // Só dentro de shared/db: o dono (usuarioId) é o filtro dos favoritos.
  const linhas = await abrirBanco(d1).all<{
    eventoId: string
    imovelId: string
    tipo: string
    antes: string | null
    depois: string | null
    em: string
  }>(sql`
    select e.id as eventoId, e.imovel_id as imovelId, e.tipo as tipo, e.antes as antes,
      e.depois as depois, e.em as em
    from imovel_evento e
    join favorito f on f.imovel_id = e.imovel_id and f.usuario_id = ${usuarioId}
    where e.em >= ${opcoes.desde}${tipos}
    order by e.em, e.id
    limit ${limite}`)
  const ler = (texto: string | null) => (texto === null ? null : (JSON.parse(texto) as unknown))
  return linhas.map((linha) => ({ ...linha, antes: ler(linha.antes), depois: ler(linha.depois) }))
}

/**
 * Favoritos com leilão (1º ou 2º) entre `de` e `ate` (ISO), de todos os usuários com conta ativa
 * (motivo `leilao_48h`). Paginado por (usuário, imóvel).
 */
export async function favoritosComLeilaoEntre(
  d1: D1Database,
  opcoes: {
    de: string
    ate: string
    depoisDe?: { usuarioId: string; imovelId: string }
    limite?: number
  },
): Promise<{ usuarioId: string; imovelId: string; dataLeilao: string }[]> {
  const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 200), 1), 1000)
  const depois = opcoes.depoisDe
    ? sql` and (f.usuario_id, f.imovel_id) > (${opcoes.depoisDe.usuarioId}, ${opcoes.depoisDe.imovelId})`
    : sql``
  // Rotina da plataforma (atravessa usuários): aviso de leilão próximo nos favoritos.
  return abrirBanco(d1).all<{ usuarioId: string; imovelId: string; dataLeilao: string }>(sql`
    select f.usuario_id as usuarioId, f.imovel_id as imovelId,
      case when i.data_leilao_1 between ${opcoes.de} and ${opcoes.ate}
        then i.data_leilao_1 else i.data_leilao_2 end as dataLeilao
    from favorito f
    join imovel i on i.id = f.imovel_id
    join usuario u on u.id = f.usuario_id and u.apagar_em is null
    where i.status = 'ativo'
      and (i.data_leilao_1 between ${opcoes.de} and ${opcoes.ate}
        or i.data_leilao_2 between ${opcoes.de} and ${opcoes.ate})${depois}
    order by f.usuario_id, f.imovel_id
    limit ${limite}`)
}

/** E-mail do usuário (destino da mensagem), se a conta existe e não está marcada para exclusão. */
export async function emailParaAlerta(d1: D1Database, usuarioId: string): Promise<string | null> {
  const eu = await doUsuario(d1, usuarioId).eu()
  return eu && !eu.apagarEm ? eu.email : null
}
