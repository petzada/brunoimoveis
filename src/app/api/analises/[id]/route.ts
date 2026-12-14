// /api/analises/:id (F8, frente B; contratos.md §7): GET = a situação do upload
// (`SituacaoDoUpload`), só para o dono (lógica em `shared/analise/http/upload.ts`); DELETE = "Apagar
// agora" da ficha do edital enviado (fatia 7, mockup fatia4 A1): apaga a análise, a conversa e os
// documentos do upload, como a manutenção faz no vencimento de 90 dias.
import { tratarSituacao } from '@shared/analise/http/upload'
import { ehIdCom } from '@shared/contratos/ids'
import { comUsuario } from '@/lib/sessao'
import { json, naoEncontrado, responder } from '@/componentes/app/servidor/http'
import { apagarAnaliseEnviada } from '@/componentes/app/servidor/upload-tela'

type Contexto = { params: Promise<{ id: string }> }

export const GET = comUsuario<Contexto>(async (requisicao, sessao, { params }) =>
  tratarSituacao(requisicao, sessao, (await params).id),
)

export const DELETE = comUsuario<Contexto>(async (_requisicao, sessao, { params }) =>
  responder(async () => {
    const { id } = await params
    if (!ehIdCom('ana', id)) throw naoEncontrado('Não encontramos essa análise.')
    await apagarAnaliseEnviada(sessao, id)
    return json({ apagada: true })
  }),
)
