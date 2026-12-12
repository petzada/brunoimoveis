// Camada de dados com dono obrigatório por construção (padrão do Garimpo, D20).
//
// Ninguém fora de `shared/db/` abre o banco direto (o lint barra `drizzle-orm/d1` e `.prepare`).
// Há três portas, e cada uma só aceita o tipo de tabela que lhe cabe:
//
// - `doUsuario(d1, usuarioId)`: tabelas por usuário (👤). Toda leitura, alteração e remoção sai com
//   `usuario_id = ?` embutido, e toda inserção grava o usuário do escopo. Nas tabelas mistas
//   (`documento`, `analise`, `rastreio_evento`) enxerga só as linhas do usuário. A `compatibilidade`
//   é filtrada pelos perfis do usuário. Não existe forma de ler dado de outro usuário por aqui.
// - `global(d1)`: catálogo e operação (🌐). Nas tabelas mistas enxerga só as linhas sem dono
//   (`usuario_id` nulo) e só grava linhas sem dono. Não aceita tabela por usuário.
// - `entreUsuarios(d1, motivo)`: rotinas da plataforma que atravessam usuários (recalcular a
//   compatibilidade de todos os perfis, alertas, exclusão de conta, painel interno). Nunca em rota
//   chamada pelo usuário com dados de outro. O motivo fica no código para quem revisa.
//
// Os métodos devolvem a consulta do Drizzle ainda não executada: dá para encadear `.orderBy()`,
// `.limit()`, `.returning()`, `.onConflictDoNothing()`, usar `await` ou juntar várias em `lote()`
// (atômico no D1). O filtro de dono já está aplicado.
import type { D1Database } from '@cloudflare/workers-types'
import {
  and,
  asc,
  between,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm'
import type { BatchItem } from 'drizzle-orm/batch'
import type { SelectedFields, SQLiteColumn } from 'drizzle-orm/sqlite-core'
import type { CaixaDoMapa, PinDoMapa } from '../contratos/mercado'
import type { ResultadoCompatibilidade } from '../contratos/regras'
import { abrirBanco, type Banco } from './banco'
import {
  compatibilidade,
  documento,
  imovel,
  perfilFinanceiro,
  TABELAS_DO_USUARIO,
  TABELAS_GLOBAIS,
  TABELAS_MISTAS,
  usuario,
} from './schema'

export type TabelaDoUsuario = (typeof TABELAS_DO_USUARIO)[keyof typeof TABELAS_DO_USUARIO]
export type TabelaMista = (typeof TABELAS_MISTAS)[keyof typeof TABELAS_MISTAS]
export type TabelaGlobal = (typeof TABELAS_GLOBAIS)[keyof typeof TABELAS_GLOBAIS]
/** Tabelas com coluna `usuario_id` (obrigatória ou não). */
export type TabelaComDono = TabelaDoUsuario | TabelaMista
type QualquerTabela = TabelaComDono | TabelaGlobal | typeof usuario | typeof compatibilidade

/** Linha lida de uma tabela. */
export type Linha<T extends QualquerTabela> = T['$inferSelect']
/** Valores para inserir numa tabela com dono: tudo menos o usuário, que vem do escopo. */
export type NovaLinhaDoUsuario<T extends TabelaComDono> = Omit<T['$inferInsert'], 'usuarioId'>
/** Valores para alterar numa tabela com dono: o usuário nunca muda. */
export type AlteracaoDoUsuario<T extends TabelaComDono> = Partial<NovaLinhaDoUsuario<T>>

type Lote = [BatchItem<'sqlite'>, ...BatchItem<'sqlite'>[]]

/** Consulta de linhas inteiras, ainda não executada. Aceita `.orderBy()`, `.limit()`, `.offset()`. */
export interface ConsultaDeLinhas<T extends QualquerTabela>
  extends PromiseLike<Linha<T>[]>, BatchItem<'sqlite'> {
  orderBy(...colunas: (SQL | SQLiteColumn)[]): ConsultaDeLinhas<T>
  limit(limite: number): ConsultaDeLinhas<T>
  offset(pular: number): ConsultaDeLinhas<T>
}

/** Inserção ainda não executada. */
export interface InsercaoEm<T extends QualquerTabela>
  extends PromiseLike<unknown>, BatchItem<'sqlite'> {
  onConflictDoNothing(): InsercaoEm<T>
  onConflictDoUpdate(conflito: {
    target: SQLiteColumn | SQLiteColumn[]
    /** `where` do índice único parcial que o upsert cita (ex.: `ALVO_DOCUMENTO_DO_USUARIO`). */
    targetWhere?: SQL
    set: Partial<T['$inferInsert']>
    setWhere?: SQL
  }): InsercaoEm<T>
  returning(): PromiseLike<Linha<T>[]> & BatchItem<'sqlite'>
}

/**
 * Alvos do upsert de `documento` (único por dono, pedido #16). O SQLite só aceita `on conflict` num
 * índice parcial se o alvo repetir o `where` dele; use estes em vez de montar à mão:
 *
 *   doUsuario(d1, id).inserir(documento, linha)
 *     .onConflictDoUpdate({ ...ALVO_DOCUMENTO_DO_USUARIO, set: { … } })
 *   global(d1).inserir(documento, linha)
 *     .onConflictDoNothing()   // ou .onConflictDoUpdate({ ...ALVO_DOCUMENTO_DO_CATALOGO, set })
 */
export const ALVO_DOCUMENTO_DO_USUARIO = {
  target: [documento.usuarioId, documento.sha256],
  targetWhere: sql`usuario_id is not null`,
}
export const ALVO_DOCUMENTO_DO_CATALOGO = {
  target: documento.sha256,
  targetWhere: sql`usuario_id is null`,
}

const MISTAS = new Set<unknown>(Object.values(TABELAS_MISTAS))
const DO_USUARIO = new Set<unknown>(Object.values(TABELAS_DO_USUARIO))
const GLOBAIS = new Set<unknown>(Object.values(TABELAS_GLOBAIS))

function comoLista<V>(valor: V | V[]): V[] {
  return Array.isArray(valor) ? valor : [valor]
}

function juntar(a: SQL, b?: SQL): SQL {
  return b ? (and(a, b) as SQL) : a
}

interface ConflitoDoUpdate {
  target: SQLiteColumn | SQLiteColumn[]
  targetWhere?: SQL
  set: Record<string, unknown>
  setWhere?: SQL
}

/**
 * Prende o `onConflictDoUpdate` da inserção ao dono: o `DO UPDATE` só altera a linha que já existe
 * se ela passar em `filtro` (no SQLite, o `WHERE` do upsert enxerga a linha existente), e nunca troca
 * o `usuario_id`. Hoje nenhum índice único das tabelas com dono atravessa donos (o `documento.sha256`
 * é único por dono desde o pedido #16), mas a trava fica: um índice novo que atravesse não pode deixar
 * um usuário sobrescrever a linha de outro, ou do catálogo, por upsert.
 */
function upsertComDono<Q>(consulta: Q, filtro: SQL): Q {
  const alvo = consulta as unknown as { onConflictDoUpdate(conflito: ConflitoDoUpdate): unknown }
  const original = alvo.onConflictDoUpdate.bind(alvo)
  alvo.onConflictDoUpdate = (conflito: ConflitoDoUpdate) => {
    const set = { ...conflito.set }
    delete set.usuarioId
    return original({ ...conflito, set, setWhere: juntar(filtro, conflito.setWhere) })
  }
  return consulta
}

/** Acesso às tabelas de UM usuário. */
export class EscopoDoUsuario {
  constructor(
    private readonly banco: Banco,
    readonly usuarioId: string,
  ) {}

  private doDono(tabela: TabelaComDono, onde?: SQL): SQL {
    if (!DO_USUARIO.has(tabela) && !MISTAS.has(tabela)) {
      throw new Error('Tabela sem dono de usuário: use global() ou entreUsuarios().')
    }
    return juntar(eq(tabela.usuarioId, this.usuarioId), onde)
  }

  selecionar<T extends TabelaComDono>(tabela: T, onde?: SQL) {
    return this.banco
      .select()
      .from(tabela as TabelaComDono)
      .where(this.doDono(tabela, onde))
      .$dynamic() as unknown as ConsultaDeLinhas<T>
  }

  selecionarCampos<C extends SelectedFields>(campos: C, tabela: TabelaComDono, onde?: SQL) {
    return this.banco.select(campos).from(tabela).where(this.doDono(tabela, onde))
  }

  async primeiro<T extends TabelaComDono>(tabela: T, onde?: SQL): Promise<Linha<T> | null> {
    const linhas = await this.banco
      .select()
      .from(tabela as TabelaComDono)
      .where(this.doDono(tabela, onde))
      .limit(1)
    return (linhas[0] as Linha<T> | undefined) ?? null
  }

  async contar(tabela: TabelaComDono, onde?: SQL): Promise<number> {
    return this.banco.$count(tabela, this.doDono(tabela, onde))
  }

  /** Insere uma ou mais linhas, sempre do usuário do escopo. */
  inserir<T extends TabelaComDono>(
    tabela: T,
    valores: NovaLinhaDoUsuario<T> | NovaLinhaDoUsuario<T>[],
  ) {
    const filtro = this.doDono(tabela)
    const linhas = comoLista(valores).map((valor) => ({ ...valor, usuarioId: this.usuarioId }))
    return upsertComDono(
      this.banco.insert(tabela as TabelaComDono).values(linhas as never),
      filtro,
    ) as unknown as InsercaoEm<T>
  }

  /** Altera linhas do usuário. Sem `onde`, altera todas as linhas dele naquela tabela. */
  atualizar<T extends TabelaComDono>(tabela: T, valores: AlteracaoDoUsuario<T>, onde?: SQL) {
    const semDono: Record<string, unknown> = { ...valores }
    delete semDono.usuarioId
    return this.banco
      .update(tabela as TabelaComDono)
      .set(semDono as never)
      .where(this.doDono(tabela, onde))
  }

  /** Remove linhas do usuário. Sem `onde`, remove todas as linhas dele naquela tabela. */
  apagar(tabela: TabelaComDono, onde?: SQL) {
    return this.banco.delete(tabela).where(this.doDono(tabela, onde))
  }

  /** A linha do próprio usuário (login), ou `null`. */
  async eu(): Promise<Linha<typeof usuario> | null> {
    const linhas = await this.banco
      .select()
      .from(usuario)
      .where(eq(usuario.id, this.usuarioId))
      .limit(1)
    return linhas[0] ?? null
  }

  /** Altera dados do próprio usuário. Papel e e-mail não mudam por aqui. */
  atualizarEu(valores: Pick<Partial<Linha<typeof usuario>>, 'nome' | 'imagem' | 'apagarEm'>) {
    const { nome, imagem, apagarEm } = valores
    return this.banco
      .update(usuario)
      .set({ nome, imagem, apagarEm, atualizadoEm: new Date().toISOString() })
      .where(eq(usuario.id, this.usuarioId))
  }

  /** Compatibilidades dos perfis do usuário. */
  compatibilidades(onde?: SQL) {
    return this.banco
      .select()
      .from(compatibilidade)
      .where(this.dosMeusPerfis(onde))
      .$dynamic() as unknown as ConsultaDeLinhas<typeof compatibilidade>
  }

  /** Filtro "compatibilidade de um perfil deste usuário" (+ `onde`). */
  private dosMeusPerfis(onde?: SQL): SQL {
    const meusPerfis = this.banco
      .select({ id: perfilFinanceiro.id })
      .from(perfilFinanceiro)
      .where(eq(perfilFinanceiro.usuarioId, this.usuarioId))
    return juntar(inArray(compatibilidade.perfilId, meusPerfis), onde)
  }

  /** Quantas compatibilidades dos perfis do usuário há em cada resultado (abas do feed). */
  async contarCompatibilidades(
    onde?: SQL,
  ): Promise<Record<'cabe' | 'apertado' | 'nao_cabe', number>> {
    const contagens = { cabe: 0, apertado: 0, nao_cabe: 0 }
    const linhas = await this.banco
      .select({ resultado: compatibilidade.resultado, total: count() })
      .from(compatibilidade)
      .where(this.dosMeusPerfis(onde))
      .groupBy(compatibilidade.resultado)
    for (const { resultado, total } of linhas) {
      if (resultado in contagens) contagens[resultado as keyof typeof contagens] = total
    }
    return contagens
  }

  /**
   * Uma página das compatibilidades do usuário, ordenada no SQL: `folga` = menor dinheiro necessário
   * primeiro (`financeiro.dinheiroNecessarioCentavos`), depois a maior nota; `nota` = maior nota
   * primeiro, depois o menor dinheiro necessário. O id do imóvel desempata (paginação estável).
   */
  paginaDeCompatibilidades(
    onde: SQL | undefined,
    pagina: { ordem: 'folga' | 'nota'; limite: number; deslocamento?: number },
  ) {
    const necessario = sql`json_extract(${compatibilidade.financeiro}, '$.dinheiroNecessarioCentavos')`
    const ordem =
      pagina.ordem === 'nota'
        ? [desc(compatibilidade.nota), asc(necessario), asc(compatibilidade.imovelId)]
        : [asc(necessario), desc(compatibilidade.nota), asc(compatibilidade.imovelId)]
    return this.compatibilidades(onde)
      .orderBy(...ordem)
      .limit(pagina.limite)
      .offset(pagina.deslocamento ?? 0)
  }

  /**
   * Pins do mapa (`/api/mapa`, fatia 3): as compatibilidades dos perfis do usuário que casam com
   * `onde` (o mesmo filtro do feed: `eq(compatibilidade.perfilId, perfil)`, o resultado da aba e a
   * subconsulta de imóveis), cruzadas com o catálogo para pegar a coordenada. Só imóveis com
   * coordenada; com `caixa`, só os dentro dela. Paginado no SQL por id do imóvel: passe o `id` do
   * último pin em `depoisDe` para a próxima página (`limite` até 2.000, padrão 1.000).
   *
   * Limite do D1: até 100 parâmetros por instrução. Esta consulta usa 8 além dos de `onde` (o feed
   * usa até 87 com a busca de 80 ids): `onde` deve ficar abaixo de 90.
   */
  pinsDoMapa(
    onde: SQL | undefined,
    opcoes: { caixa?: CaixaDoMapa; limite?: number; depoisDe?: string } = {},
  ): Promise<PinDoMapa[]> {
    const condicoes: SQL[] = [
      this.dosMeusPerfis(onde),
      isNotNull(imovel.lat),
      isNotNull(imovel.lng),
    ]
    if (opcoes.caixa) {
      const { oeste, sul, leste, norte } = opcoes.caixa
      condicoes.push(between(imovel.lat, sul, norte), between(imovel.lng, oeste, leste))
    }
    if (opcoes.depoisDe) condicoes.push(gt(compatibilidade.imovelId, opcoes.depoisDe))
    const limite = Math.min(Math.max(Math.trunc(opcoes.limite ?? 1000), 1), 2000)
    return this.banco
      .select({
        id: compatibilidade.imovelId,
        lat: sql<number>`${imovel.lat}`,
        lng: sql<number>`${imovel.lng}`,
        resultado: sql<ResultadoCompatibilidade>`${compatibilidade.resultado}`,
        nota: compatibilidade.nota,
        precoCentavos: imovel.precoCentavos,
        precisaTerCentavos: sql<
          number | null
        >`json_extract(${compatibilidade.financeiro}, '$.dinheiroNecessarioCentavos')`,
      })
      .from(compatibilidade)
      .innerJoin(imovel, eq(imovel.id, compatibilidade.imovelId))
      .where(and(...condicoes))
      .orderBy(asc(compatibilidade.imovelId))
      .limit(limite)
  }

  /**
   * Quantas compatibilidades do usuário que casam com `onde` ficam fora do mapa por falta de
   * coordenada (estado "imóvel sem coordenada" do feed, interface.md §2).
   */
  async contarSemCoordenada(onde?: SQL): Promise<number> {
    const [linha] = await this.banco
      .select({ total: count() })
      .from(compatibilidade)
      .innerJoin(imovel, eq(imovel.id, compatibilidade.imovelId))
      .where(and(this.dosMeusPerfis(onde), or(isNull(imovel.lat), isNull(imovel.lng))))
    return linha?.total ?? 0
  }

  lote(consultas: Lote) {
    return this.banco.batch(consultas)
  }
}

/** Acesso ao catálogo e às tabelas de operação. */
export class EscopoGlobal {
  constructor(private readonly banco: Banco) {}

  private filtro(tabela: TabelaGlobal | TabelaMista, onde?: SQL): SQL | undefined {
    if (MISTAS.has(tabela)) return juntar(isNull((tabela as TabelaMista).usuarioId), onde)
    if (!GLOBAIS.has(tabela)) throw new Error('Tabela por usuário: use doUsuario().')
    return onde
  }

  selecionar<T extends TabelaGlobal | TabelaMista>(tabela: T, onde?: SQL) {
    return this.banco
      .select()
      .from(tabela as TabelaGlobal)
      .where(this.filtro(tabela, onde))
      .$dynamic() as unknown as ConsultaDeLinhas<T>
  }

  selecionarCampos<C extends SelectedFields>(
    campos: C,
    tabela: TabelaGlobal | TabelaMista,
    onde?: SQL,
  ) {
    return this.banco.select(campos).from(tabela).where(this.filtro(tabela, onde))
  }

  async primeiro<T extends TabelaGlobal | TabelaMista>(
    tabela: T,
    onde?: SQL,
  ): Promise<Linha<T> | null> {
    const linhas = await this.banco
      .select()
      .from(tabela as TabelaGlobal)
      .where(this.filtro(tabela, onde))
      .limit(1)
    return (linhas[0] as Linha<T> | undefined) ?? null
  }

  async contar(tabela: TabelaGlobal | TabelaMista, onde?: SQL): Promise<number> {
    return this.banco.$count(tabela, this.filtro(tabela, onde))
  }

  /** Insere linhas. Nas tabelas mistas, sempre sem dono. */
  inserir<T extends TabelaGlobal | TabelaMista>(
    tabela: T,
    valores: T['$inferInsert'] | T['$inferInsert'][],
  ) {
    this.filtro(tabela)
    const mista = MISTAS.has(tabela)
    const linhas = comoLista(valores).map((valor) =>
      mista ? { ...valor, usuarioId: null } : valor,
    )
    const consulta = this.banco.insert(tabela as TabelaGlobal).values(linhas as never)
    // Nas mistas, o upsert do catálogo nunca alcança a linha de um usuário.
    return (mista
      ? upsertComDono(consulta, isNull((tabela as TabelaMista).usuarioId))
      : consulta) as unknown as InsercaoEm<T>
  }

  /** Altera linhas. O filtro é obrigatório: alterar a tabela inteira nunca é o que se quer. */
  atualizar<T extends TabelaGlobal | TabelaMista>(
    tabela: T,
    valores: Partial<T['$inferInsert']>,
    onde: SQL,
  ) {
    const semDono: Record<string, unknown> = { ...valores }
    if (MISTAS.has(tabela)) delete semDono.usuarioId
    return this.banco
      .update(tabela as TabelaGlobal)
      .set(semDono as never)
      .where(this.filtro(tabela, onde))
  }

  /** Remove linhas. O filtro é obrigatório. */
  apagar(tabela: TabelaGlobal | TabelaMista, onde: SQL) {
    return this.banco.delete(tabela).where(this.filtro(tabela, onde))
  }

  lote(consultas: Lote) {
    return this.banco.batch(consultas)
  }
}

/** Acesso a tabelas por usuário em todos os usuários. Só rotinas da plataforma (ver o topo). */
export class EscopoEntreUsuarios {
  constructor(
    private readonly banco: Banco,
    readonly motivo: string,
  ) {}

  selecionar<T extends TabelaComDono | typeof usuario | typeof compatibilidade>(
    tabela: T,
    onde?: SQL,
  ) {
    return this.banco
      .select()
      .from(tabela as TabelaComDono)
      .where(onde)
      .$dynamic() as unknown as ConsultaDeLinhas<T>
  }

  selecionarCampos<C extends SelectedFields>(
    campos: C,
    tabela: TabelaComDono | typeof usuario | typeof compatibilidade,
    onde?: SQL,
  ) {
    return this.banco.select(campos).from(tabela).where(onde)
  }

  async contar(
    tabela: TabelaComDono | typeof usuario | typeof compatibilidade,
    onde?: SQL,
  ): Promise<number> {
    return this.banco.$count(tabela, onde)
  }

  /** Cria a linha do usuário. Só para testes e importações: no produto, quem cria é o login. */
  inserirUsuario(linha: typeof usuario.$inferInsert) {
    return this.banco.insert(usuario).values(linha)
  }

  /**
   * Grava compatibilidades calculadas pelo motor (o dono vem do perfil). Quando o resultado muda,
   * guarda o anterior em `resultado_anterior` e o instante em `resultado_mudou_em`; no primeiro
   * cálculo, `resultado_anterior` fica nulo e `resultado_mudou_em` = `calculada_em`.
   *
   * `soSeMudou`: só reescreve a linha existente se o resultado, a nota, os motivos ou o financeiro
   * mudaram (notificacoes.md §1: evita escrita à toa). Comparar só resultado e nota deixaria o feed
   * com custos velhos quando o preço muda e a nota não (pedido serial #31). Motivos e financeiro são
   * JSON gerado pelas regras na mesma ordem de chaves, então a comparação do texto basta.
   */
  gravarCompatibilidades(linhas: CompatibilidadeCalculada[], opcoes: { soSeMudou?: boolean } = {}) {
    const agora = new Date().toISOString()
    const valores = linhas.map((linha) => {
      const calculadaEm = linha.calculadaEm ?? agora
      return { ...linha, calculadaEm, resultadoAnterior: null, resultadoMudouEm: calculadaEm }
    })
    const mudouResultado = sql.raw('compatibilidade.resultado is not excluded.resultado')
    return this.banco
      .insert(compatibilidade)
      .values(valores)
      .onConflictDoUpdate({
        target: [compatibilidade.perfilId, compatibilidade.imovelId],
        set: {
          resultado: compatibilidadeExcluida('resultado'),
          nota: compatibilidadeExcluida('nota'),
          motivos: compatibilidadeExcluida('motivos'),
          financeiro: compatibilidadeExcluida('financeiro'),
          calculadaEm: compatibilidadeExcluida('calculada_em'),
          resultadoAnterior: sql`case when ${mudouResultado} then compatibilidade.resultado else compatibilidade.resultado_anterior end`,
          resultadoMudouEm: sql`case when ${mudouResultado} then excluded.calculada_em else compatibilidade.resultado_mudou_em end`,
        } as never,
        setWhere: opcoes.soSeMudou
          ? sql`${mudouResultado} or compatibilidade.nota is not excluded.nota or compatibilidade.motivos is not excluded.motivos or compatibilidade.financeiro is not excluded.financeiro`
          : undefined,
      })
  }

  /** Altera linhas de vários usuários. O filtro é obrigatório. */
  atualizar<T extends TabelaComDono | typeof usuario>(
    tabela: T,
    valores: Partial<T['$inferInsert']>,
    onde: SQL,
  ) {
    const semDono: Record<string, unknown> = { ...valores }
    delete semDono.usuarioId
    return this.banco
      .update(tabela as TabelaComDono)
      .set(semDono as never)
      .where(onde)
  }

  /** Remove linhas de vários usuários (expurgo, exclusão de conta). O filtro é obrigatório. */
  apagar(tabela: TabelaComDono | typeof usuario | typeof compatibilidade, onde: SQL) {
    return this.banco.delete(tabela).where(onde)
  }

  lote(consultas: Lote) {
    return this.banco.batch(consultas)
  }
}

/** Compatibilidade calculada pelas regras, pronta para gravar (a transição é da camada de dados). */
export type CompatibilidadeCalculada = Omit<
  typeof compatibilidade.$inferInsert,
  'resultadoAnterior' | 'resultadoMudouEm'
>

/** Valor que a inserção tentou gravar (`excluded.coluna`), para o upsert. */
function compatibilidadeExcluida(coluna: string): SQL {
  return sql.raw(`excluded.${coluna}`)
}

export function doUsuario(d1: D1Database, usuarioId: string): EscopoDoUsuario {
  if (!usuarioId) throw new Error('Consulta a dado de usuário sem usuário.')
  return new EscopoDoUsuario(abrirBanco(d1), usuarioId)
}

export function global(d1: D1Database): EscopoGlobal {
  return new EscopoGlobal(abrirBanco(d1))
}

export function entreUsuarios(d1: D1Database, motivo: string): EscopoEntreUsuarios {
  if (!motivo.trim()) throw new Error('Informe por que a consulta atravessa usuários.')
  return new EscopoEntreUsuarios(abrirBanco(d1), motivo)
}
