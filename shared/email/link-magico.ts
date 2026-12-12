// E-mail do link mágico (login), modelo PROVISÓRIO em texto do T0. A frente H troca pelo modelo
// `login` definitivo em `shared/email/modelos/` (notificacoes.md). Sem dado além do link.
import type { EmailParaEnviar } from '../contratos/email'

/** Validade do link (minutos), a mesma configurada no Better Auth (`src/lib/auth.ts`). */
export const VALIDADE_DO_LINK_MIN = 15

export function emailDoLinkMagico(para: string, link: string): EmailParaEnviar {
  return {
    para,
    assunto: 'Seu link de acesso',
    texto: [
      'Olá,',
      '',
      `Use este link para entrar. Ele vale por ${VALIDADE_DO_LINK_MIN} minutos e só funciona uma vez:`,
      link,
      '',
      'Se você não pediu este acesso, ignore este e-mail.',
    ].join('\n'),
  }
}
