// Fixtures de texto importadas com `?raw` nos testes da coleta (Vite devolve o conteúdo como string).
declare module '*.csv?raw' {
  const conteudo: string
  export default conteudo
}
declare module '*.txt?raw' {
  const conteudo: string
  export default conteudo
}
