// Worker `leiloes-simulador`: só local (ver ./simulador.ts).
import { tratar, type AmbienteDoSimulador } from './simulador'

const simulador = {
  fetch(pedido: Request, env: AmbienteDoSimulador): Promise<Response> {
    return tratar(pedido, env)
  },
}

export default simulador
