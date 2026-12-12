// Nomes compartilhados entre o servidor e o navegador nas telas do app.

/** Perfil escolhido no feed (só o id; o servidor confere se é do usuário). */
export const COOKIE_PERFIL = 'perfil_ativo'

/** Até quando o aviso "sua conta não será mais apagada" já foi visto (ISO). */
export const COOKIE_AVISO_EXCLUSAO = 'aviso_exclusao_visto'

/** Grava um cookie do app (1 ano, SameSite=Lax, só HTTPS fora do localhost). */
export function gravarCookie(nome: string, valor: string): void {
  const seguro = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : ''
  document.cookie = `${nome}=${encodeURIComponent(valor)}; Path=/; Max-Age=31536000; SameSite=Lax${seguro}`
}
