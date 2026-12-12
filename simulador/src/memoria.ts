// Simulador em memória, para os testes (AGENTS.md regra 8): o mesmo `tratar` do Worker local, com o
// estado num `Map`, sem rede. Serve a qualquer cliente que aceite um `fetch` (SDK da Anthropic, SDK
// da OpenAI apontado para o OpenRouter, nossos clientes de e-mail e Telegram, e os clientes do
// DataJud e do OpenCage da fatia 3: `simuladorEmMemoria({ roteiros: { datajud: [...] } })`).
//
//   const sim = simuladorEmMemoria({
//     roteiros: { anthropic: [{ quando: { contem: 'matrícula' }, resposta: { blocos: [
//       linhaCitada('ocupacao: ocupado', 0, 2),
//     ] } }] },
//   })
//   const cliente = new Anthropic({
//     apiKey: 'simulador',
//     baseURL: 'https://simulador.teste/anthropic',   // ou enderecoDaIa(env, 'anthropic') nos testes
//     fetch: sim.fetch,
//     maxRetries: 0,
//   })
//   …
//   expect(sim.pedidos().at(-1)?.corpo).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/)   // nada de CPF
//
// `pedidos()` guarda tudo o que chegou (rota e corpo), para o teste conferir o que foi enviado ao
// modelo (ex.: só texto mascarado, `cache_control` no lugar certo, `citations.enabled`).
import {
  gravarRoteiros,
  lerRoteiros,
  ROTEIROS_VAZIOS,
  tratar,
  type AmbienteDoSimulador,
  type KvSimples,
  type Roteiros,
} from './simulador'

export interface PedidoRecebido {
  metodo: string
  url: string
  /** Corpo como texto (JSON, no caso das APIs de IA). */
  corpo: string
}

export interface SimuladorEmMemoria {
  /** `fetch` que responde pelo simulador, sem sair para a rede. */
  fetch: typeof fetch
  env: AmbienteDoSimulador
  pedidos(): PedidoRecebido[]
  /** Troca os roteiros (os que não vierem ficam vazios). */
  roteirizar(roteiros: Partial<Roteiros>): Promise<void>
  roteiros(): Promise<Roteiros>
}

export function simuladorEmMemoria(
  opcoes: { roteiros?: Partial<Roteiros>; chave?: string } = {},
): SimuladorEmMemoria {
  const dados = new Map<string, string>()
  const kv: KvSimples = {
    get: async (chave) => dados.get(chave) ?? null,
    put: async (chave, valor) => void dados.set(chave, valor),
  }
  const env: AmbienteDoSimulador = { ESTADO: kv, CHAVE_DO_SIMULADOR: opcoes.chave ?? 'simulador' }
  if (opcoes.roteiros) {
    dados.set('roteiros', JSON.stringify({ ...ROTEIROS_VAZIOS, ...opcoes.roteiros }))
  }
  const recebidos: PedidoRecebido[] = []

  const buscar = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const pedido = new Request(entrada instanceof Request ? entrada : String(entrada), init)
    recebidos.push({
      metodo: pedido.method,
      url: pedido.url,
      corpo: pedido.body ? await pedido.clone().text() : '',
    })
    return tratar(pedido, env)
  }) as typeof fetch

  return {
    fetch: buscar,
    env,
    pedidos: () => [...recebidos],
    roteirizar: (roteiros) => gravarRoteiros(kv, roteiros),
    roteiros: () => lerRoteiros(kv),
  }
}
