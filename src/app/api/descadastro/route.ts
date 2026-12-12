// `GET`/`POST /api/descadastro?token=` (frente H, H2). A lógica e as respostas estão em `./tratar`.
import { ambiente } from '@/lib/ambiente'
import { tratarGetDoDescadastro, tratarPostDoDescadastro } from './tratar'

export async function GET(requisicao: Request): Promise<Response> {
  return tratarGetDoDescadastro(requisicao, ambiente())
}

export async function POST(requisicao: Request): Promise<Response> {
  return tratarPostDoDescadastro(requisicao, ambiente())
}
