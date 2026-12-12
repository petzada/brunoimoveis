// PDF sintético para os testes da extração de texto (B1): cada página com texto em Helvetica
// (WinAnsi, acentos do português), ou VAZIA, que faz o papel de página escaneada (só imagem). Sem
// dado real (D38). O arquivo é montado em memória com a tabela xref certa.

/** `null` = página sem texto (como uma página escaneada). */
export type PaginaSintetica = string | null

function latin1(texto: string): number[] {
  return [...texto].map((c) => {
    const codigo = c.charCodeAt(0)
    return codigo < 256 ? codigo : 63 // '?'
  })
}

function escapar(texto: string): string {
  return texto.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

/** Linhas com no máximo `largura` caracteres (quebra nos espaços): o pdf.js não lê o que passa da página. */
function quebrarLinhas(texto: string, largura = 95): string[] {
  return texto.split('\n').flatMap((linha) => {
    const partes: string[] = []
    let atual = ''
    for (const palavra of linha.split(' ')) {
      if (atual && atual.length + 1 + palavra.length > largura) {
        partes.push(atual)
        atual = palavra
      } else atual = atual ? `${atual} ${palavra}` : palavra
    }
    partes.push(atual)
    return partes
  })
}

function conteudoDaPagina(texto: string): string {
  const linhas = quebrarLinhas(texto)
  const comandos = ['BT', '/F1 10 Tf', '12 TL', '50 800 Td']
  linhas.forEach((linha, i) => {
    comandos.push(`${i === 0 ? '' : 'T* '}(${escapar(linha)}) Tj`)
  })
  comandos.push('ET')
  return comandos.join('\n')
}

export function pdfSintetico(paginas: PaginaSintetica[]): Uint8Array {
  const objetos: string[] = []
  // 1: catálogo, 2: páginas, 3: fonte; depois, para cada página: página + conteúdo.
  const idsDasPaginas = paginas.map((_, i) => 4 + i * 2)
  objetos[1] = '<< /Type /Catalog /Pages 2 0 R >>'
  objetos[2] = `<< /Type /Pages /Kids [${idsDasPaginas.map((id) => `${id} 0 R`).join(' ')}] /Count ${paginas.length} >>`
  objetos[3] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  paginas.forEach((pagina, i) => {
    const id = idsDasPaginas[i]!
    const conteudo = pagina === null ? '' : conteudoDaPagina(pagina)
    objetos[id] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${id + 1} 0 R >>`
    objetos[id + 1] =
      `<< /Length ${latin1(conteudo).length} >>\nstream\n${conteudo}\nendstream`
  })

  const bytes: number[] = latin1('%PDF-1.4\n')
  const deslocamentos: number[] = []
  for (let id = 1; id < objetos.length; id++) {
    deslocamentos[id] = bytes.length
    bytes.push(...latin1(`${id} 0 obj\n${objetos[id]}\nendobj\n`))
  }
  const inicioDoXref = bytes.length
  const linhas = [`xref`, `0 ${objetos.length}`, '0000000000 65535 f ']
  for (let id = 1; id < objetos.length; id++) {
    linhas.push(`${String(deslocamentos[id]).padStart(10, '0')} 00000 n `)
  }
  bytes.push(
    ...latin1(
      `${linhas.join('\n')}\ntrailer\n<< /Size ${objetos.length} /Root 1 0 R >>\nstartxref\n${inicioDoXref}\n%%EOF\n`,
    ),
  )
  return new Uint8Array(bytes)
}
