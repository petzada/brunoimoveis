// GET/POST /api/interno/convites (F13, D30): convites com o resumo / convida e-mails pela `convidar()`
// da frente H. Especialista e fundador (D35); mais de um e-mail por pedido só o fundador (403).
import { comPapel } from '@/lib/sessao'
import { convidarRota, listarConvitesRota } from '@/componentes/interno/servidor/rotas-painel'

export const GET = comPapel('especialista', listarConvitesRota)
export const POST = comPapel('especialista', convidarRota)
