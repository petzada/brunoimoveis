// Junta classes condicionais. Usado no lugar de template strings em `className`: o plugin de
// Tailwind do Prettier apara os espaços dentro delas e grudava as classes (`abais-sel`).
export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ')
}
