// Validação do e-mail no navegador (lista de espera e /entrar), com mensagens que apontam a saída
// (DESIGN.md: "erro explica o que houve e aponta a saída"). O servidor valida de novo.

export type ResultadoEmail = { ok: true; email: string } | { ok: false; mensagem: string }

/** E-mail como o servidor guarda: sem espaços nas pontas e minúsculo. */
export function normalizarEmail(texto: string): string {
  return texto.trim().toLowerCase()
}

export function validarEmail(texto: string): ResultadoEmail {
  const email = normalizarEmail(texto)
  if (!email) return { ok: false, mensagem: 'Digite seu e-mail' }
  if (/\s/.test(email)) return { ok: false, mensagem: 'Tire os espaços do e-mail' }
  const partes = email.split('@')
  if (partes.length !== 2) {
    return {
      ok: false,
      mensagem:
        partes.length < 2 ? 'Falta o @, como em ana@gmail.com' : 'O e-mail tem mais de um @',
    }
  }
  const [usuario, dominio] = partes as [string, string]
  if (!usuario) return { ok: false, mensagem: 'Falta o começo, antes do @' }
  if (!dominio) return { ok: false, mensagem: 'Falta o final, como gmail.com' }
  if (!/\.[a-z]{2,}$/.test(dominio)) {
    return { ok: false, mensagem: 'Parece que falta o final, como .com' }
  }
  if (
    !/^[^@]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email)
  ) {
    return { ok: false, mensagem: 'Confira o e-mail; ele parece incompleto' }
  }
  return { ok: true, email }
}

/** Atalho para a caixa de entrada dos provedores mais comuns (tela "link enviado"). */
export function caixaDeEntrada(email: string): { nome: string; url: string } | null {
  const dominio = email.split('@')[1] ?? ''
  if (dominio === 'gmail.com' || dominio === 'googlemail.com') {
    return { nome: 'Gmail', url: 'https://mail.google.com/mail/u/0/#inbox' }
  }
  if (/^(outlook|hotmail|live|msn)\.com(\.br)?$/.test(dominio)) {
    return { nome: 'Outlook', url: 'https://outlook.live.com/mail/0/' }
  }
  if (/^(yahoo|ymail)\.com(\.br)?$/.test(dominio)) {
    return { nome: 'Yahoo Mail', url: 'https://mail.yahoo.com/' }
  }
  return null
}
