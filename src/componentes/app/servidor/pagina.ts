// O que toda página do app precisa no servidor: a sessão (com redirecionamento para o login) e o
// perfil ativo (cookie ou `?perfil=`), sempre conferido como do usuário pela camada com dono.
import 'server-only'
import { cookies } from 'next/headers'
import { exigirUsuario, type Sessao } from '@/lib/sessao'
import { COOKIE_PERFIL } from '../constantes'
import { perfilAtivo } from './perfis'

export async function contextoDaPagina(volta: string, perfilPedido?: string | null) {
  const sessao: Sessao = await exigirUsuario(volta)
  const cookie = (await cookies()).get(COOKIE_PERFIL)?.value
  const perfis = await perfilAtivo(sessao, perfilPedido || cookie)
  return { sessao, perfis }
}
