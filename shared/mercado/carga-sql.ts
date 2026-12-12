// SQL de upsert de `preco_m2` e `aluguel_m2` para os scripts offline (mercado.md §1.8 e §2), com as
// mesmas chaves de `gravarPrecosM2`/`gravarAlugueisM2` (shared/db/mercado.ts): o script gera o
// arquivo e o aplica pelo wrangler (`d1 execute --local` ou `--remote`). Cada linha é validada pelos
// schemas do contrato antes de virar SQL.
import { novoId } from '../contratos/ids'
import {
  aluguelM2Schema,
  precoM2Schema,
  type AluguelM2,
  type PrecoM2,
} from '../contratos/mercado'

function texto(valor: string): string {
  return `'${valor.replace(/'/g, "''")}'`
}

function inteiro(valor: number): string {
  if (!Number.isSafeInteger(valor)) throw new Error(`inteiro inválido no SQL: ${valor}`)
  return String(valor)
}

/** Linhas por `INSERT` (o arquivo fica menor; o wrangler aplica tudo numa transação). */
const LINHAS_POR_INSERT = 50

function emPedacos<T>(itens: T[], tamanho: number): T[][] {
  const pedacos: T[][] = []
  for (let i = 0; i < itens.length; i += tamanho) pedacos.push(itens.slice(i, i + tamanho))
  return pedacos
}

export function sqlDosPrecosM2(linhas: PrecoM2[], agora: number = Date.now()): string {
  const validas = linhas.map((linha) => precoM2Schema.parse(linha))
  return emPedacos(validas, LINHAS_POR_INSERT)
    .map((pedaco) => {
      const valores = pedaco
        .map(
          (l) =>
            `(${[
              texto(novoId('pm2', agora)),
              texto(l.municipio),
              texto(l.distrito),
              texto(l.tipo),
              texto(l.natureza),
              inteiro(l.medianaCentavosM2),
              inteiro(l.n),
              texto(l.periodoInicio),
              texto(l.periodoFim),
              texto(l.fonte),
            ].join(', ')})`,
        )
        .join(',\n  ')
      return (
        'INSERT INTO preco_m2 (id, municipio, distrito, tipo, natureza, mediana_centavos_m2, n, ' +
        `periodo_inicio, periodo_fim, fonte) VALUES\n  ${valores}\n` +
        'ON CONFLICT (municipio, distrito, tipo, natureza, periodo_fim) DO UPDATE SET ' +
        'mediana_centavos_m2 = excluded.mediana_centavos_m2, n = excluded.n, ' +
        'periodo_inicio = excluded.periodo_inicio, fonte = excluded.fonte;'
      )
    })
    .join('\n')
}

export function sqlDosAlugueisM2(linhas: AluguelM2[]): string {
  const validas = linhas.map((linha) => aluguelM2Schema.parse(linha))
  return emPedacos(validas, LINHAS_POR_INSERT)
    .map((pedaco) => {
      const valores = pedaco
        .map(
          (l) =>
            `(${[
              texto(l.municipio),
              texto(l.uf),
              inteiro(l.dormitorios),
              inteiro(l.centavosM2),
              texto(l.referencia),
            ].join(', ')})`,
        )
        .join(',\n  ')
      return (
        `INSERT INTO aluguel_m2 (municipio, uf, dormitorios, centavos_m2, referencia) VALUES\n  ${valores}\n` +
        'ON CONFLICT (municipio, uf, dormitorios, referencia) DO UPDATE SET ' +
        'centavos_m2 = excluded.centavos_m2;'
      )
    })
    .join('\n')
}
