// Dados pessoais fora da tela (PRD 4.4, AGENTS.md regra 4, interface.md §3). O texto dos documentos
// chega do R2 já mascarado pela frente B (`[CPF_1]`, `[RG_2]`, `[NOME_3]`, analise.md §2), mas a
// máscara de nomes de lá é heurística (pedido #67). Esta camada é a última barreira antes da tela: troca os placeholders
// por tarjas legíveis, oculta qualquer CPF ou RG que tenha escapado e esconde nomes que aparecem
// depois de palavras típicas de edital e matrícula ("ocupante", "em favor de", "devedor"…).
// Esconder demais é aceitável; mostrar um nome, não.

/** Tarjas que a tela desenha como bloco preto (`.pii`). */
export const TARJAS = ['[nome oculto]', '[CPF oculto]', '[RG oculto]'] as const

const LETRA_MAIUSCULA = '\\p{Lu}'
const LETRA = "[\\p{L}'’]"
const PALAVRA_DO_NOME = `${LETRA_MAIUSCULA}${LETRA}*`
const LIGACAO = '(?:d[aeo]s?|e|di|van|von|del)'
/** Duas ou mais palavras com inicial maiúscula (ou tudo maiúsculo), com "de", "da", "dos"… no meio. */
const NOME = `${PALAVRA_DO_NOME}(?:[ \\t]+(?:${LIGACAO}[ \\t]+)?${PALAVRA_DO_NOME})+`

/** Palavras depois das quais vem, em edital ou matrícula, o nome de uma pessoa. */
const ANTES_DO_NOME = [
  'ocupantes?',
  'ocupad[oa] por',
  'devedor(?:a|es|as)?',
  'fiduciantes?',
  'executad[oa]s?',
  'propriet[aá]ri[oa]s?',
  'mutu[aá]ri[oa]s?',
  'em favor de',
  'a favor de',
  'adquirid[oa] por',
  'adquirentes?',
  'transmitentes?',
  'outorgantes?',
  'outorgad[oa]s?',
  'c[oô]njuges?',
  'casad[oa] com',
  'herdeir[oa]s?',
  'esp[oó]li[oa] de',
  'inventariantes?',
  'requerid[oa]s?',
  'requerentes?',
  'r[ée]u',
  'r[ée]',
  'autor(?:a|es)?',
  'exequentes?',
  'vendedor(?:a|es)?',
  'comprador(?:a|es)?',
  'locat[aá]ri[oa]s?',
  'titular',
  'nome',
  's[rR]a?\\.',
]

// O nome é procurado sem distinguir maiúsculas só na palavra de antes: com a flag `i`, o `\p{Lu}`
// casaria qualquer letra e esconderia frases inteiras ("ao adquirente as providências…").
// `(?![\\p{L}])`: a palavra de antes termina ali ("r[ée]" não pode casar o "Re" de "Regiões").
const PALAVRA_ANTES = `(?:${ANTES_DO_NOME.join('|')})(?![\\p{L}])[ \\t]*[:,–-]?[ \\t]*(?:\\r?\\n[ \\t]*)?(?:(?:o|a|os|as|do|da|de|sr\\.?|sra\\.?)[ \\t]+)?`
const NOMES = new RegExp(NOME, 'gu')
/** A palavra de antes termina logo antes do nome (até 40 caracteres para trás). */
const TERMINA_NA_PALAVRA = new RegExp(`(?:^|[^\\p{L}])${PALAVRA_ANTES}$`, 'iu')
/** Em texto todo em maiúsculas, a palavra de antes fica dentro do próprio "nome" casado. */
const PALAVRA_DENTRO = new RegExp(`^(.*?(?:^|[^\\p{L}])${PALAVRA_ANTES})(${NOME})$`, 'iu')

/** CPF com ou sem pontuação, que não seja parte de um número maior (processo CNJ, matrícula). */
const CPF = /(?<![\d.\-/])\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?![\d\-/]|\.\d)/g
/** Número de RG logo depois de "RG", "R.G." ou "SSP". */
const RG = /\b(RG|R\.G\.|SSP(?:\/[A-Z]{2})?)([ \t]*(?:n[º°o.]*)?[ \t:]*)[\dxX][\dxX.\-]{4,13}/g
/** Placeholders da máscara da frente B: `[CPF_1]`, `[RG_2]`, `[NOME_3]`. */
const PLACEHOLDER = /\[(CPF|RG|NOME)_\d+\]/g

const TARJA_DO_PLACEHOLDER: Record<string, string> = {
  CPF: '[CPF oculto]',
  RG: '[RG oculto]',
  NOME: '[nome oculto]',
}

/** Palavras que vêm com maiúscula mas não são nomes de pessoa (evita esconder o "Rua Sintética"). */
function pareceNomeDePessoa(trecho: string): boolean {
  return !/^(Caixa|Banco|Rua|Avenida|Av\.|Matr[ií]cula|Edital|Lote|Im[oó]vel|Cart[oó]rio|Oficial|Prefeitura|Munic[ií]pio|Estado|Uni[aã]o|Fazenda|Condom[ií]nio|Empresa|Leil[aã]o|Leiloeir)/iu.test(
    trecho,
  )
}

/**
 * Oculta CPF, RG e nomes de pessoas. Os placeholders da frente B viram tarjas (`[CPF oculto]`);
 * nomes depois de palavras como "ocupante" ou "em favor de" viram `[nome oculto]`.
 */
export function ocultarDadosPessoais(texto: string): string {
  return texto
    .replace(PLACEHOLDER, (_, tipo: string) => TARJA_DO_PLACEHOLDER[tipo] ?? '[nome oculto]')
    .replace(CPF, '[CPF oculto]')
    .replace(RG, (_, rotulo: string, meio: string) => `${rotulo}${meio}[RG oculto]`)
    .replace(NOMES, (nome: string, posicao: number, inteiro: string) => {
      const antes = inteiro.slice(Math.max(0, posicao - 40), posicao)
      if (TERMINA_NA_PALAVRA.test(antes)) {
        return pareceNomeDePessoa(nome) ? '[nome oculto]' : nome
      }
      const dentro = PALAVRA_DENTRO.exec(nome)
      if (dentro && pareceNomeDePessoa(dentro[2]!)) return `${dentro[1]}[nome oculto]`
      return nome
    })
}

/** Um pedaço do texto na tela: texto comum, trecho citado (marcado) ou tarja. */
export interface Pedaco {
  texto: string
  marcado: boolean
  oculto: boolean
}

const escapar = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Onde o trecho citado aparece no texto: as palavras do trecho em ordem, com qualquer espaço ou
 * quebra de linha entre elas (o `cited_text` vem com o espaçamento normalizado). Sem as reticências
 * das pontas.
 */
export function acharTrecho(texto: string, trecho: string): [number, number] | null {
  const palavras = trecho
    .replace(/^[\s"“”'….]+|[\s"“”'….]+$/g, '')
    .split(/\s+/)
    .filter(Boolean)
  if (palavras.length === 0) return null
  const achado = new RegExp(palavras.map(escapar).join('\\s+'), 'iu').exec(texto)
  return achado ? [achado.index, achado.index + achado[0].length] : null
}

/**
 * Corta o texto (já ocultado) em pedaços para a tela: as tarjas e os trechos citados marcados.
 * Trechos que não aparecem no texto são ignorados aqui (a tela mostra o trecho à parte).
 */
export function pedacosDaTela(texto: string, marcar: string[] = []): Pedaco[] {
  const faixas = marcar
    .map((trecho) => acharTrecho(texto, trecho))
    .filter((faixa): faixa is [number, number] => faixa !== null)
    .sort((a, b) => a[0] - b[0])
  const juntas: [number, number][] = []
  for (const faixa of faixas) {
    const ultima = juntas.at(-1)
    if (ultima && faixa[0] <= ultima[1]) ultima[1] = Math.max(ultima[1], faixa[1])
    else juntas.push([...faixa])
  }

  const blocos: { texto: string; marcado: boolean }[] = []
  let cursor = 0
  for (const [inicio, fim] of juntas) {
    if (inicio > cursor) blocos.push({ texto: texto.slice(cursor, inicio), marcado: false })
    blocos.push({ texto: texto.slice(inicio, fim), marcado: true })
    cursor = fim
  }
  if (cursor < texto.length) blocos.push({ texto: texto.slice(cursor), marcado: false })

  const tarja = new RegExp(`(${TARJAS.map(escapar).join('|')})`, 'g')
  return blocos.flatMap((bloco) =>
    bloco.texto
      .split(tarja)
      .filter((parte) => parte !== '')
      .map((parte) => ({
        texto: parte,
        marcado: bloco.marcado,
        oculto: (TARJAS as readonly string[]).includes(parte),
      })),
  )
}
