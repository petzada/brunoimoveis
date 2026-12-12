// `POST /api/lista-espera` (frente H, H4). A lógica e o contrato das respostas estão em `./tratar`.
import { ambiente } from '@/lib/ambiente'
import { tratarListaDeEspera } from './tratar'

export async function POST(requisicao: Request): Promise<Response> {
  return tratarListaDeEspera(requisicao, ambiente())
}
