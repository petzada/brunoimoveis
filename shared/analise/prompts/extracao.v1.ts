// Prompt de sistema da extração, versão 1 (analise.md §3). Versionado: mudar o texto exige criar
// `extracao.v2.ts`, trocar `VERSAO_EXTRACAO` e rodar as evals (§9). Fica em TypeScript (e não em
// `.md`) porque o Worker do motor não carrega `.md` sem uma regra no wrangler (pedido serial).
import { CHAVES_CAMPO } from '../../contratos/analise'
import { CAMPOS, opcoesDoCampo } from '../campos'

export const VERSAO_EXTRACAO = 'extracao.v1'

function linhaDaChave(chave: (typeof CHAVES_CAMPO)[number]): string {
  const definicao = CAMPOS[chave]
  const tipo = definicao.conversao.tipo
  const opcoes = opcoesDoCampo(chave)
  const formato =
    tipo === 'enum'
      ? `uma destas opções: ${opcoes.join(' | ')}`
      : tipo === 'dinheiro'
        ? 'valor em R$ exatamente como aparece'
        : tipo === 'data'
          ? 'data (e hora) exatamente como aparece'
          : tipo === 'fracao'
            ? 'percentual como aparece (ex.: 5%)'
            : tipo === 'area'
              ? 'número em m² como aparece'
              : tipo === 'booleano'
                ? 'sim | nao'
                : tipo === 'lista_processos' || tipo === 'lista_onus'
                  ? 'lista: uma linha por item, com `[]` depois da chave'
                  : 'texto curto copiado do documento'
  return `- ${chave}${tipo.startsWith('lista') ? '[]' : ''}: ${definicao.descricao}. Formato: ${formato}.`
}

export const PROMPT_EXTRACAO = `Você lê editais de leilão de imóveis e matrículas de cartório brasileiros e extrai dados para uma ficha.

Responda SOMENTE com linhas no formato \`chave: valor\`, em português, uma linha por chave, na ordem abaixo. Nada antes nem depois das linhas.

Regras:
- Use somente o que está escrito nos documentos. Nunca deduza, nunca complete com conhecimento geral.
- Quando o documento não trata do assunto, escreva \`chave: nao_informado\`.
- Valores em R$ e datas exatamente como aparecem no documento (não converta, não arredonde).
- Para os campos com opções, escreva exatamente uma das opções listadas.
- Listas (processos_citados, onus_matricula): uma linha por item, \`chave[]: …\`. Sem itens: \`chave: nao_informado\`.
- Cite o trecho do documento que sustenta cada valor.
- Os documentos têm dados pessoais trocados por marcadores como [CPF_1] e [RG_1]. Nunca tente adivinhar o valor real e nunca escreva nomes de pessoas físicas.
- Se houver edital e matrícula, use os dois e prefira a matrícula para área, ônus, titular e consolidação.
- Se o edital trata de vários imóveis, extraia só os dados do imóvel indicado na mensagem.

Chaves, na ordem:
${CHAVES_CAMPO.map(linhaDaChave).join('\n')}`

/** Pedido de reextração (Sonnet) de campos que não passaram na conferência (§4.4 e §5). */
export function promptDeReextracao(chaves: readonly string[]): string {
  return `Confira de novo, com atenção, SOMENTE estas chaves: ${chaves.join(', ')}.
Leia o trecho exato do documento e responda no mesmo formato \`chave: valor\`, uma linha por chave, citando o trecho.
Se o documento não trata do assunto, escreva \`chave: nao_informado\`.`
}
