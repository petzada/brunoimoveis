// Simulador local dos serviços externos (AGENTS.md regra 8: nenhum teste nem dev local chama
// serviço real). Adaptado do simulador do Garimpo (D20), só com o que o M0 usa:
//
// - `/millionsend/emails` (POST): o formato da MillionSend (`shared/email/millionsend.ts`). O
//   e-mail não sai: fica guardado e aparece no painel, com os links clicáveis (é por aqui que se
//   entra com o link mágico no dev). `GET /millionsend/ultimo?para=` devolve o último e-mail de um
//   endereço (usado pelo teste e2e do login). Guarda também o HTML, os cabeçalhos extras (`headers`,
//   ex.: `List-Unsubscribe`) e a `Idempotency-Key`: a mesma chave devolve o mesmo id sem guardar outro
//   e-mail, como a API real. O roteiro `millionsend` simula supressão (422
//   `all_recipients_suppressed`), recusa (422) e falha passageira (503) por destinatário.
// - `/millionsend/domains` (GET, POST) e `/millionsend/domains/{id}` (GET, PATCH): os domínios da
//   conta com `open_tracking`/`click_tracking` (desligados por padrão, como na API real). O domínio do
//   remetente nasce no primeiro envio; cada e-mail guardado diz se saiu com rastreio (`rastreio`).
// - `/telegram/bot<token>/sendMessage`: os alertas da equipe (`shared/alertas-equipe`).
// - `/whatsmiau/v2/message/sendText/<instancia>`: envio de WhatsApp (M1).
// - `/anthropic/v1/messages` e `/anthropic/v1/messages/batches…`: a API da Anthropic (Messages com
//   Citations, streaming SSE do chat e Batch API), em `./anthropic.ts`. Chave em `x-api-key` (ou
//   `Authorization: Bearer`).
// - `/openrouter/api/v1/chat/completions`: o Jev pelo OpenRouter (`./openrouter.ts`).
// - `/datajud/api_publica_{tribunal}/_search` (POST): a API pública do DataJud (`./datajud.ts`), com
//   `Authorization: APIKey <chave>`. Roteiros: encontrado, não encontrado, tribunal fora do ar.
// - `/opencage/geocode/v1/json` (GET): o geocoder de fallback (`./opencage.ts`), chave em `key`.
// - `/roteiros` (GET/POST): as respostas roteirizadas
//   (`{ anthropic: [...], openrouter: [...], datajud: [...], opencage: [...] }`).
//   Nos testes, use `simuladorEmMemoria({ roteiros })` de `./memoria.ts`.
// - `/`: painel. `POST /limpar` apaga tudo.
//
// A Woovi (Pix, M1) entra com a cópia da integração de pagamento (pedido serial #11).
// A chave de cada provedor tem de ser igual a `CHAVE_DO_SIMULADOR` (padrão `simulador`), como no
// `.dev.vars.example`.
import { tratarAnthropic, type RoteiroAnthropic } from './anthropic'
import { tratarDatajud, type RoteiroDatajud } from './datajud'
import { tratarOpencage, type RoteiroOpencage } from './opencage'
import { tratarOpenRouter, type RoteiroOpenRouter } from './openrouter'

export interface KvSimples {
  get(chave: string): Promise<string | null>
  put(chave: string, valor: string): Promise<void>
}

export interface ChamadaDeIa {
  id: string
  provedor: 'anthropic' | 'openrouter'
  rota: string
  modelo: string
  tokensEntrada: number
  tokensSaida: number
  em: string
}

/**
 * Falha roteirizada da MillionSend para um destinatário (`para`, sem diferença de caixa). `vezes`:
 * quantas vezes falha antes de aceitar (padrão: sempre).
 */
export interface RoteiroMillionSend {
  para: string
  falha: 'suprimido' | 'recusado' | 'temporario'
  vezes?: number
}

/** Respostas roteirizadas (ver `./anthropic.ts`, `./openrouter.ts`, `./datajud.ts`, `./opencage.ts`). */
export interface Roteiros {
  anthropic: RoteiroAnthropic[]
  openrouter: RoteiroOpenRouter[]
  datajud: RoteiroDatajud[]
  opencage: RoteiroOpencage[]
  millionsend: RoteiroMillionSend[]
}

export const ROTEIROS_VAZIOS: Roteiros = {
  anthropic: [],
  openrouter: [],
  datajud: [],
  opencage: [],
  millionsend: [],
}

export interface AmbienteDoSimulador {
  ESTADO: KvSimples
  CHAVE_DO_SIMULADOR: string
}

export interface EmailRecebido {
  id: string
  de: string
  para: string
  assunto: string
  texto: string
  html: string
  /** Cabeçalhos extras pedidos no campo `headers` (ex.: `List-Unsubscribe`). */
  cabecalhos: Record<string, string>
  /** `Idempotency-Key` do pedido, se veio. */
  chaveDeIdempotencia: string | null
  /** Rastreio do domínio do remetente na hora do envio (pixel de abertura, links reescritos). */
  rastreio: { abertura: boolean; clique: boolean }
  em: string
}

/** Domínio da conta na MillionSend simulada (`GetDomainResponse`, só o que usamos). */
export interface DominioSimulado {
  id: string
  name: string
  status: 'verified'
  open_tracking: boolean
  click_tracking: boolean
  created_at: string
}

export interface MensagemRecebida {
  id: string
  canal: 'telegram' | 'whatsapp'
  para: string
  texto: string
  em: string
}

interface Estado {
  dominios: DominioSimulado[]
  emails: EmailRecebido[]
  mensagens: MensagemRecebida[]
  chamadasIa: ChamadaDeIa[]
}

const CHAVE_DO_ESTADO = 'estado'
const CHAVE_DOS_ROTEIROS = 'roteiros'
const CHAVE_DO_CONTADOR = 'contador'
const GUARDADOS = 100

async function lerEstado(kv: KvSimples): Promise<Estado> {
  const vazio: Estado = { dominios: [], emails: [], mensagens: [], chamadasIa: [] }
  const bruto = await kv.get(CHAVE_DO_ESTADO)
  if (!bruto) return vazio
  try {
    return { ...vazio, ...(JSON.parse(bruto) as Partial<Estado>) }
  } catch {
    return vazio
  }
}

async function gravarEstado(kv: KvSimples, estado: Estado): Promise<void> {
  estado.emails = estado.emails.slice(-GUARDADOS)
  estado.mensagens = estado.mensagens.slice(-GUARDADOS)
  estado.chamadasIa = estado.chamadasIa.slice(-GUARDADOS)
  await kv.put(CHAVE_DO_ESTADO, JSON.stringify(estado))
}

const json = (corpo: unknown, status = 200) => Response.json(corpo, { status })

async function corpoJson(pedido: Request): Promise<Record<string, unknown>> {
  try {
    const corpo = (await pedido.json()) as unknown
    return corpo && typeof corpo === 'object' ? (corpo as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/** Compara segredos sem atalho por posição. */
function mesmoSegredo(a: string | null | undefined, b: string): boolean {
  if (!a || a.length !== b.length) return false
  let diferenca = 0
  for (let i = 0; i < a.length; i++) diferenca |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diferenca === 0
}

const texto = (valor: unknown) => (typeof valor === 'string' ? valor : '')

function chaveDoSimulador(env: AmbienteDoSimulador): string {
  return env.CHAVE_DO_SIMULADOR || 'simulador'
}

/** Consome uma falha roteirizada para o destinatário, se houver. */
async function falhaRoteirizada(
  env: AmbienteDoSimulador,
  para: string,
): Promise<RoteiroMillionSend['falha'] | null> {
  const roteiros = await lerRoteiros(env.ESTADO)
  const indice = roteiros.millionsend.findIndex(
    (r) => r.para.toLowerCase() === para.toLowerCase() && (r.vezes === undefined || r.vezes > 0),
  )
  if (indice < 0) return null
  const roteiro = roteiros.millionsend[indice]
  if (roteiro.vezes !== undefined) {
    const millionsend = [...roteiros.millionsend]
    millionsend[indice] = { ...roteiro, vezes: roteiro.vezes - 1 }
    await gravarRoteiros(env.ESTADO, { ...roteiros, millionsend })
  }
  return roteiro.falha
}

function dominioDoRemetente(remetente: string): string {
  const endereco = (remetente.match(/<([^<>]+)>/)?.[1] ?? remetente).trim()
  return (endereco.split('@')[1] ?? 'desconhecido.invalid').toLowerCase()
}

/** O domínio no estado (criado, com rastreio desligado como na API real, se ainda não existe). */
function dominioDoEstado(estado: Estado, nome: string): DominioSimulado {
  const achado = estado.dominios.find((d) => d.name === nome)
  if (achado) return achado
  const novo: DominioSimulado = {
    id: crypto.randomUUID(),
    name: nome,
    status: 'verified',
    open_tracking: false,
    click_tracking: false,
    created_at: new Date().toISOString(),
  }
  estado.dominios.push(novo)
  return novo
}

/** `GET/POST /domains`, `GET/PATCH /domains/{id}` (`limit`/`after` como na API real). */
async function dominios(pedido: Request, caminho: string, env: AmbienteDoSimulador) {
  const estado = await lerEstado(env.ESTADO)
  const booleano = (valor: unknown) => (typeof valor === 'boolean' ? valor : undefined)
  if (caminho === '/domains') {
    if (pedido.method === 'POST') {
      const corpo = await corpoJson(pedido)
      const nome = texto(corpo.name).toLowerCase()
      if (!nome.includes('.')) {
        return json({ statusCode: 422, name: 'validation_error', message: 'name' }, 422)
      }
      const dominio = dominioDoEstado(estado, nome)
      dominio.open_tracking = booleano(corpo.open_tracking) ?? dominio.open_tracking
      dominio.click_tracking = booleano(corpo.click_tracking) ?? dominio.click_tracking
      await gravarEstado(env.ESTADO, estado)
      return json(dominio, 201)
    }
    const url = new URL(pedido.url)
    const limite = Math.min(100, Number(url.searchParams.get('limit') ?? 20) || 20)
    const depois = url.searchParams.get('after')
    const inicio = depois ? estado.dominios.findIndex((d) => d.id === depois) + 1 : 0
    const pagina = estado.dominios.slice(inicio, inicio + limite)
    return json({
      object: 'list',
      data: pagina,
      has_more: inicio + limite < estado.dominios.length,
    })
  }
  const id = decodeURIComponent(caminho.slice('/domains/'.length))
  const dominio = estado.dominios.find((d) => d.id === id)
  if (!dominio) return json({ statusCode: 404, name: 'not_found', message: 'domínio' }, 404)
  if (pedido.method === 'PATCH') {
    const corpo = await corpoJson(pedido)
    dominio.open_tracking = booleano(corpo.open_tracking) ?? dominio.open_tracking
    dominio.click_tracking = booleano(corpo.click_tracking) ?? dominio.click_tracking
    await gravarEstado(env.ESTADO, estado)
  }
  return json({ ...dominio, object: 'domain', records: [] })
}

async function millionsend(
  pedido: Request,
  caminho: string,
  env: AmbienteDoSimulador,
  url: URL,
): Promise<Response> {
  if (pedido.method === 'GET' && caminho === '/ultimo') {
    const para = (url.searchParams.get('para') ?? '').toLowerCase()
    const estado = await lerEstado(env.ESTADO)
    const ultimo = estado.emails.filter((e) => e.para.toLowerCase() === para).at(-1)
    return ultimo ? json(ultimo) : json({ statusCode: 404, name: 'not_found' }, 404)
  }
  if (pedido.method === 'GET' && caminho === '/emails') {
    return json({ data: (await lerEstado(env.ESTADO)).emails })
  }
  const autorizacao = pedido.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  const autorizado = mesmoSegredo(autorizacao, chaveDoSimulador(env))
  if (caminho === '/domains' || caminho.startsWith('/domains/')) {
    if (!autorizado) {
      return json({ statusCode: 403, name: 'invalid_api_key', message: 'chave inválida' }, 403)
    }
    return dominios(pedido, caminho, env)
  }
  if (pedido.method !== 'POST' || caminho !== '/emails') {
    return json({ statusCode: 404, name: 'not_found', message: 'rota não simulada' }, 404)
  }
  if (!autorizado) {
    return json({ statusCode: 403, name: 'invalid_api_key', message: 'chave inválida' }, 403)
  }
  const corpo = await corpoJson(pedido)
  const para = Array.isArray(corpo.to) ? texto(corpo.to[0]) : texto(corpo.to)
  if (!para.includes('@') || !texto(corpo.subject)) {
    return json({ statusCode: 422, name: 'validation_error', message: 'to e subject' }, 422)
  }
  const falha = await falhaRoteirizada(env, para)
  if (falha === 'suprimido') {
    return json(
      { statusCode: 422, name: 'all_recipients_suppressed', message: 'destinatário suprimido' },
      422,
    )
  }
  if (falha === 'recusado') {
    return json({ statusCode: 422, name: 'validation_error', message: 'recusado' }, 422)
  }
  if (falha === 'temporario') {
    return json({ statusCode: 503, name: 'internal_server_error', message: 'fora do ar' }, 503)
  }
  const chaveDeIdempotencia = pedido.headers.get('idempotency-key')
  const estado = await lerEstado(env.ESTADO)
  const repetido = chaveDeIdempotencia
    ? estado.emails.find((e) => e.chaveDeIdempotencia === chaveDeIdempotencia)
    : undefined
  if (repetido) return json({ id: repetido.id })
  const cabecalhos: Record<string, string> = {}
  if (corpo.headers && typeof corpo.headers === 'object') {
    for (const [nome, valor] of Object.entries(corpo.headers as Record<string, unknown>)) {
      if (typeof valor === 'string') cabecalhos[nome] = valor
    }
  }
  const dominio = dominioDoEstado(estado, dominioDoRemetente(texto(corpo.from)))
  const email: EmailRecebido = {
    id: crypto.randomUUID(),
    de: texto(corpo.from),
    para,
    assunto: texto(corpo.subject),
    texto: texto(corpo.text),
    html: texto(corpo.html),
    cabecalhos,
    chaveDeIdempotencia,
    rastreio: { abertura: dominio.open_tracking, clique: dominio.click_tracking },
    em: new Date().toISOString(),
  }
  estado.emails.push(email)
  await gravarEstado(env.ESTADO, estado)
  console.log(`[simulador] e-mail para ${email.para}: ${email.assunto}`)
  return json({ id: email.id })
}

async function guardarMensagem(
  env: AmbienteDoSimulador,
  canal: MensagemRecebida['canal'],
  para: string,
  conteudo: string,
): Promise<MensagemRecebida> {
  const mensagem: MensagemRecebida = {
    id: crypto.randomUUID(),
    canal,
    para,
    texto: conteudo,
    em: new Date().toISOString(),
  }
  const estado = await lerEstado(env.ESTADO)
  estado.mensagens.push(mensagem)
  await gravarEstado(env.ESTADO, estado)
  return mensagem
}

async function telegram(pedido: Request, caminho: string, env: AmbienteDoSimulador) {
  const achado = caminho.match(/^\/bot([^/]+)\/sendMessage$/)
  if (pedido.method !== 'POST' || !achado) {
    return json({ ok: false, description: 'rota não simulada' }, 404)
  }
  if (!mesmoSegredo(achado[1], chaveDoSimulador(env))) {
    return json({ ok: false, description: 'Unauthorized' }, 401)
  }
  const corpo = await corpoJson(pedido)
  const mensagem = await guardarMensagem(
    env,
    'telegram',
    String(corpo.chat_id ?? ''),
    texto(corpo.text),
  )
  return json({ ok: true, result: { message_id: mensagem.id } })
}

async function whatsmiau(pedido: Request, caminho: string, env: AmbienteDoSimulador) {
  if (!mesmoSegredo(pedido.headers.get('apikey'), chaveDoSimulador(env))) {
    return json({ status: 401, error: 'Unauthorized' }, 401)
  }
  const achado = caminho.match(/^\/v2\/message\/sendText\/([^/]+)$/)
  if (pedido.method !== 'POST' || !achado) {
    return json({ status: 404, error: 'rota não simulada' }, 404)
  }
  const corpo = await corpoJson(pedido)
  const mensagem = await guardarMensagem(env, 'whatsapp', texto(corpo.number), texto(corpo.text))
  return json({ key: { id: mensagem.id, fromMe: true }, status: 'sent' })
}

export async function lerRoteiros(kv: KvSimples): Promise<Roteiros> {
  const vazio: Roteiros = { ...ROTEIROS_VAZIOS }
  const bruto = await kv.get(CHAVE_DOS_ROTEIROS)
  if (!bruto) return vazio
  try {
    return { ...vazio, ...(JSON.parse(bruto) as Partial<Roteiros>) }
  } catch {
    return vazio
  }
}

export async function gravarRoteiros(kv: KvSimples, roteiros: Partial<Roteiros>): Promise<void> {
  await kv.put(
    CHAVE_DOS_ROTEIROS,
    JSON.stringify({
      anthropic: roteiros.anthropic ?? [],
      openrouter: roteiros.openrouter ?? [],
      datajud: roteiros.datajud ?? [],
      opencage: roteiros.opencage ?? [],
      millionsend: roteiros.millionsend ?? [],
    }),
  )
}

/** Número sequencial (ids determinísticos: `msg_sim_000001`, …). */
async function proximoNumero(kv: KvSimples): Promise<number> {
  const numero = Number((await kv.get(CHAVE_DO_CONTADOR)) ?? '0') + 1
  await kv.put(CHAVE_DO_CONTADOR, String(numero))
  return numero
}

async function registrarChamada(
  env: AmbienteDoSimulador,
  provedor: ChamadaDeIa['provedor'],
  rota: string,
  chamada: { modelo: string; entrada: number; saida: number } | undefined,
): Promise<void> {
  if (!chamada) return
  const estado = await lerEstado(env.ESTADO)
  estado.chamadasIa.push({
    id: crypto.randomUUID(),
    provedor,
    rota,
    modelo: chamada.modelo,
    tokensEntrada: chamada.entrada,
    tokensSaida: chamada.saida,
    em: new Date().toISOString(),
  })
  await gravarEstado(env.ESTADO, estado)
}

async function anthropic(pedido: Request, caminho: string, env: AmbienteDoSimulador) {
  const chave =
    pedido.headers.get('x-api-key') ??
    pedido.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!mesmoSegredo(chave, chaveDoSimulador(env))) {
    return json(
      {
        type: 'error',
        error: { type: 'authentication_error', message: 'chave inválida' },
        request_id: 'req_simulado',
      },
      401,
    )
  }
  const { resposta, chamada } = await tratarAnthropic(pedido, caminho, '/anthropic', {
    kv: env.ESTADO,
    roteiros: (await lerRoteiros(env.ESTADO)).anthropic,
    proximoNumero: () => proximoNumero(env.ESTADO),
  })
  await registrarChamada(env, 'anthropic', caminho, chamada)
  return resposta
}

async function openrouter(pedido: Request, caminho: string, env: AmbienteDoSimulador) {
  const chave = pedido.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!mesmoSegredo(chave, chaveDoSimulador(env))) {
    return json({ error: { code: 401, message: 'chave inválida' } }, 401)
  }
  const { resposta, chamada } = await tratarOpenRouter(
    pedido,
    caminho,
    (await lerRoteiros(env.ESTADO)).openrouter,
    () => proximoNumero(env.ESTADO),
  )
  await registrarChamada(env, 'openrouter', caminho, chamada)
  return resposta
}

async function datajud(pedido: Request, caminho: string, env: AmbienteDoSimulador) {
  const chave = pedido.headers.get('authorization')?.replace(/^APIKey\s+/i, '')
  if (!mesmoSegredo(chave, chaveDoSimulador(env))) {
    return json({ erro: 'Unauthorized', mensagem: 'APIKey inválida' }, 401)
  }
  return tratarDatajud(pedido, caminho, (await lerRoteiros(env.ESTADO)).datajud)
}

async function opencage(pedido: Request, caminho: string, env: AmbienteDoSimulador, url: URL) {
  return tratarOpencage(
    pedido,
    caminho,
    url,
    (await lerRoteiros(env.ESTADO)).opencage,
    chaveDoSimulador(env),
  )
}

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
const escapar = (valor: string) => valor.replace(/[&<>"']/g, (c) => ESCAPES[c])

/** Texto escapado com os endereços `http(s)://` clicáveis. */
function comLinks(valor: string): string {
  return escapar(valor).replace(
    /https?:\/\/[^\s<>"']+/g,
    (endereco) => `<a href="${endereco}">${endereco}</a>`,
  )
}

export function htmlDoPainel(estado: Estado): string {
  const emails = [...estado.emails]
    .reverse()
    .map(
      (e) =>
        `<article><h3>${escapar(e.assunto)}</h3><p class="meta">para ${escapar(e.para)} · ${escapar(e.em)}</p>` +
        `<pre>${comLinks(e.texto)}</pre></article>`,
    )
    .join('\n')
  const mensagens = [...estado.mensagens]
    .reverse()
    .map(
      (m) =>
        `<article><p class="meta">${m.canal} para ${escapar(m.para)} · ${escapar(m.em)}</p><pre>${comLinks(m.texto)}</pre></article>`,
    )
    .join('\n')
  const chamadasIa = [...estado.chamadasIa]
    .reverse()
    .map(
      (c) =>
        `<article><p class="meta">${c.provedor} ${escapar(c.rota)} · ${escapar(c.modelo)} · ${c.tokensEntrada} → ${c.tokensSaida} tokens · ${escapar(c.em)}</p></article>`,
    )
    .join('\n')
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Simulador local</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:860px;margin:24px auto;padding:0 16px;color:#1f2328}
article{border:1px solid #d0d7de;border-radius:8px;padding:12px 16px;margin:12px 0}h3{margin:0}
.meta{color:#57606a;margin:4px 0}pre{white-space:pre-wrap;margin:8px 0 0}form{display:inline}</style></head>
<body><h1>Simulador local</h1><p>Nada daqui sai para a internet. <form method="post" action="/limpar"><button>Limpar</button></form></p>
<h2>E-mails (MillionSend)</h2>${emails || '<p>Nenhum e-mail ainda.</p>'}
<h2>Mensagens (Telegram e WhatsApp)</h2>${mensagens || '<p>Nenhuma mensagem ainda.</p>'}
<h2>Chamadas de IA (Anthropic e OpenRouter, simuladas)</h2>${chamadasIa || '<p>Nenhuma chamada ainda.</p>'}
</body></html>`
}

export async function tratar(pedido: Request, env: AmbienteDoSimulador): Promise<Response> {
  const url = new URL(pedido.url)
  const { pathname } = url
  if (pathname.startsWith('/millionsend/')) {
    return millionsend(pedido, pathname.slice('/millionsend'.length), env, url)
  }
  if (pathname.startsWith('/telegram/'))
    return telegram(pedido, pathname.slice('/telegram'.length), env)
  if (pathname.startsWith('/whatsmiau/')) {
    return whatsmiau(pedido, pathname.slice('/whatsmiau'.length), env)
  }
  if (pathname.startsWith('/anthropic/')) {
    return anthropic(pedido, pathname.slice('/anthropic'.length), env)
  }
  if (pathname.startsWith('/openrouter/')) {
    return openrouter(pedido, pathname.slice('/openrouter'.length), env)
  }
  if (pathname.startsWith('/datajud/')) {
    return datajud(pedido, pathname.slice('/datajud'.length), env)
  }
  if (pathname.startsWith('/opencage/')) {
    return opencage(pedido, pathname.slice('/opencage'.length), env, url)
  }
  if (pathname === '/roteiros' && pedido.method === 'GET') {
    return json(await lerRoteiros(env.ESTADO))
  }
  if (pathname === '/roteiros' && pedido.method === 'POST') {
    const corpo = await corpoJson(pedido)
    await gravarRoteiros(env.ESTADO, corpo as Partial<Roteiros>)
    return json(await lerRoteiros(env.ESTADO))
  }
  if (pathname === '/limpar' && pedido.method === 'POST') {
    await gravarEstado(env.ESTADO, { dominios: [], emails: [], mensagens: [], chamadasIa: [] })
    await gravarRoteiros(env.ESTADO, {})
    return new Response(null, { status: 303, headers: { location: '/' } })
  }
  if (pathname === '/' && pedido.method === 'GET') {
    return new Response(htmlDoPainel(await lerEstado(env.ESTADO)), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    })
  }
  return json({ erro: 'não encontrado' }, 404)
}
