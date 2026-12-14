// Login (D35, D30): Better Auth com Google e link mágico (e-mail pela MillionSend; no local, pelo
// simulador). Módulo serial do T0, sem `server-only` para poder ser testado no runtime de Workers:
// a web usa por `src/lib/auth.ts`.
//
// - Tabelas em português (`usuario`, `sessao`, `conta`, `verificacao`, contratos.md §4). A biblioteca
//   de login é a única que fala com o D1 fora da camada de dados (só nessas quatro tabelas).
// - Papéis (D35): `usuario` por padrão; e-mails de `EMAILS_FUNDADORES` nascem `fundador`. O papel
//   nunca vem do formulário (`input: false`); especialista é promovido pelo fundador no painel.
// - Trava de convite (D30): com a flag `trava_convite` ligada, só cria conta quem tem convite válido
//   (tabela `convite`) ou é fundador. Quem já tem conta entra normalmente. Vale para o link mágico
//   (nem envia o e-mail) e para o Google (recusa a criação).
// - Exclusão de conta (pedido #17): entrar de novo com a conta marcada para exclusão (`apagar_em`)
//   cancela o pedido, pelo gancho de criação de sessão.
import type { D1Database } from '@cloudflare/workers-types'
import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { magicLink } from 'better-auth/plugins/magic-link'
import { and, eq, isNull } from 'drizzle-orm'
import { ehPapel, type Papel } from '../contratos/conta'
import type { AmbienteDaWeb } from '../contratos/ambiente'
import { novoId } from '../contratos/ids'
import { entreUsuarios, global } from '../db/dono'
import { registrarAcesso } from '../db/manutencao'
import { convite, usuario } from '../db/schema'
import { provedorDeEmailDoAmbiente } from '../email'
import { VALIDADE_DO_LINK_MIN } from '../email/link-magico'
import { emailDeLogin } from '../email/modelos'
import { cancelarExclusaoAoEntrar } from '../conta'
import { flagLigada } from '../flags'
import { rastrear } from '../rastreio'

/** Código do erro quando falta convite (a tela de entrar mostra a lista de espera). */
export const ERRO_SEM_CONVITE = 'SEM_CONVITE'

export type AmbienteDoLogin = Pick<
  AmbienteDaWeb,
  | 'DB'
  | 'URL_BASE'
  | 'BETTER_AUTH_SECRET'
  | 'GOOGLE_CLIENT_ID'
  | 'GOOGLE_CLIENT_SECRET'
  | 'EMAILS_FUNDADORES'
  | 'MILLIONSEND_API_KEY'
  | 'MILLIONSEND_BASE_URL'
  | 'EMAIL_REMETENTE'
>

export interface OpcoesDoLogin {
  /** Troca o `fetch` do envio de e-mail (testes). */
  fetch?: typeof fetch
}

const normalizar = (email: string) => email.trim().toLowerCase()

export function emailsFundadores(ambiente: Pick<AmbienteDaWeb, 'EMAILS_FUNDADORES'>): Set<string> {
  return new Set((ambiente.EMAILS_FUNDADORES ?? '').split(',').map(normalizar).filter(Boolean))
}

export function papelInicial(
  email: string,
  ambiente: Pick<AmbienteDaWeb, 'EMAILS_FUNDADORES'>,
): Papel {
  return emailsFundadores(ambiente).has(normalizar(email)) ? 'fundador' : 'usuario'
}

async function conviteValido(d1: D1Database, email: string, agora: Date) {
  const linha = await global(d1).primeiro(
    convite,
    and(eq(convite.email, normalizar(email)), isNull(convite.usadoPor)),
  )
  if (!linha) return null
  if (linha.expiraEm && Date.parse(linha.expiraEm) <= agora.getTime()) return null
  return linha
}

/**
 * O e-mail pode criar conta agora? Fundador sempre; com a trava ligada, só com convite válido.
 * Não confere se a conta já existe (quem chama decide).
 */
export async function podeCriarConta(
  ambiente: Pick<AmbienteDaWeb, 'DB' | 'EMAILS_FUNDADORES'>,
  email: string,
  agora: Date = new Date(),
): Promise<boolean> {
  if (papelInicial(email, ambiente) === 'fundador') return true
  if (!(await flagLigada(ambiente.DB, 'trava_convite'))) return true
  return (await conviteValido(ambiente.DB, email, agora)) !== null
}

async function contaExiste(d1: D1Database, email: string): Promise<boolean> {
  const linhas = await entreUsuarios(d1, 'login: o e-mail já tem conta?').selecionarCampos(
    { id: usuario.id },
    usuario,
    eq(usuario.email, normalizar(email)),
  )
  return linhas.length > 0
}

/** Código do erro quando o provedor não confirmou o e-mail (Google com `email_verified` falso). */
export const ERRO_EMAIL_NAO_VERIFICADO = 'EMAIL_NAO_VERIFICADO'

function emailNaoVerificado(): APIError {
  return new APIError('FORBIDDEN', {
    message: 'Confirme o seu e-mail no Google ou entre pelo link enviado por e-mail.',
    code: ERRO_EMAIL_NAO_VERIFICADO,
  })
}

function semConvite(): APIError {
  return new APIError('FORBIDDEN', {
    message: 'Este e-mail ainda não tem convite. Entre na lista de espera.',
    code: ERRO_SEM_CONVITE,
  })
}

export function criarAuth(ambiente: AmbienteDoLogin, opcoes: OpcoesDoLogin = {}) {
  const d1 = ambiente.DB
  const google =
    ambiente.GOOGLE_CLIENT_ID && ambiente.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: ambiente.GOOGLE_CLIENT_ID,
            clientSecret: ambiente.GOOGLE_CLIENT_SECRET,
          },
        }
      : {}

  return betterAuth({
    appName: 'Leilões',
    baseURL: ambiente.URL_BASE,
    secret: ambiente.BETTER_AUTH_SECRET,
    database: d1,
    trustedOrigins: [new URL(ambiente.URL_BASE).origin],
    socialProviders: google,
    user: {
      modelName: 'usuario',
      fields: {
        name: 'nome',
        emailVerified: 'email_verificado',
        image: 'imagem',
        createdAt: 'criado_em',
        updatedAt: 'atualizado_em',
      },
      additionalFields: {
        papel: { type: 'string', required: false, defaultValue: 'usuario', input: false },
        apagarEm: { type: 'string', required: false, input: false, fieldName: 'apagar_em' },
      },
    },
    session: {
      modelName: 'sessao',
      fields: {
        userId: 'usuario_id',
        expiresAt: 'expira_em',
        ipAddress: 'ip',
        userAgent: 'agente_usuario',
        createdAt: 'criado_em',
        updatedAt: 'atualizado_em',
      },
    },
    account: {
      modelName: 'conta',
      fields: {
        accountId: 'id_no_provedor',
        providerId: 'provedor',
        userId: 'usuario_id',
        accessToken: 'token_acesso',
        refreshToken: 'token_renovacao',
        idToken: 'token_id',
        accessTokenExpiresAt: 'token_acesso_expira_em',
        refreshTokenExpiresAt: 'token_renovacao_expira_em',
        scope: 'escopo',
        password: 'senha',
        createdAt: 'criado_em',
        updatedAt: 'atualizado_em',
      },
    },
    verification: {
      modelName: 'verificacao',
      fields: {
        identifier: 'identificador',
        value: 'valor',
        expiresAt: 'expira_em',
        createdAt: 'criado_em',
        updatedAt: 'atualizado_em',
      },
    },
    advanced: {
      // IP do cliente pelo cabeçalho que a Cloudflare põe e o cliente não forja. O padrão
      // (`x-forwarded-for`) aceita o valor que o cliente manda: o limite por IP e o `ip` gravado na
      // sessão ficariam nas mãos de quem pede (revisão de segurança Z.4).
      ipAddress: { ipAddressHeaders: ['cf-connecting-ip'] },
      database: {
        // IDs com prefixo e ULID (contratos.md §2): `usr_`, `ses_`; o resto da biblioteca, `cnt_`/`vrf_`.
        generateId: ({ model }) => {
          if (model === 'user' || model === 'usuario') return novoId('usr')
          if (model === 'session' || model === 'sessao') return novoId('ses')
          if (model === 'account' || model === 'conta') return novoId('cnt')
          return novoId('vrf')
        },
      },
    },
    rateLimit: { enabled: true, window: 60, max: 30 },
    plugins: [
      magicLink({
        expiresIn: VALIDADE_DO_LINK_MIN * 60,
        rateLimit: { window: 60, max: 5 },
        async sendMagicLink({ email, url }) {
          if (!(await contaExiste(d1, email)) && !(await podeCriarConta(ambiente, email))) {
            throw semConvite()
          }
          const provedor = provedorDeEmailDoAmbiente(ambiente, { fetch: opcoes.fetch })
          // Modelo `login` definitivo (textos da G; pedido #87).
          await provedor.enviar(await emailDeLogin(normalizar(email), url))
        },
      }),
    ],
    databaseHooks: {
      session: {
        create: {
          async after(criada) {
            await cancelarExclusaoAoEntrar(d1, criada.userId)
            // Registro de acesso do Marco Civil (art. 15): IP, data e hora, guardados 6 meses.
            // Melhor esforço: o login não para se a gravação falhar.
            await registrarAcesso(d1, criada.userId, criada.ipAddress).catch((erro: unknown) =>
              console.error('auth: registro de acesso não gravado', {
                erro: erro instanceof Error ? erro.message : String(erro),
              }),
            )
          },
        },
      },
      user: {
        create: {
          async before(novo) {
            // Só cria conta com e-mail confirmado pelo provedor (o link mágico sempre confirma).
            // Sem isso, uma conta Google com o e-mail de outra pessoa ainda não confirmado criaria
            // a conta antes do dono (que depois entraria nela pelo link mágico), usaria o convite
            // dele ou nasceria `fundador` se o e-mail fosse de `EMAILS_FUNDADORES` (Z.4).
            if (novo.emailVerified !== true) throw emailNaoVerificado()
            if (!(await podeCriarConta(ambiente, novo.email))) throw semConvite()
            return {
              data: {
                ...novo,
                email: normalizar(novo.email),
                papel: papelInicial(novo.email, ambiente),
              },
            }
          },
          async after(criado) {
            const agora = new Date()
            const linha = await conviteValido(d1, criado.email, agora)
            if (linha) {
              await global(d1).atualizar(
                convite,
                { usadoPor: criado.id, usadoEm: agora.toISOString() },
                eq(convite.id, linha.id),
              )
              await rastrear(d1, 'convite_aceito', undefined, criado.id)
            }
            await rastrear(d1, 'cadastro_concluido', undefined, criado.id)
          },
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof criarAuth>

/** Papel guardado na sessão (campo adicional); valor estranho vira `usuario`. */
export function papelDaSessao(user: { papel?: unknown }): Papel {
  return ehPapel(user.papel) ? user.papel : 'usuario'
}
