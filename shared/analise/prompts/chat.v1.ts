// Prompt de sistema do chat "Pergunte sobre este imóvel" (F14, analise.md §7), versão 1. Versionado
// como os da extração e dos riscos: mudou o texto, sobe a versão.
// O seed do glossário direto (e não `shared/glossario`, que importa pelo alias `@shared`): as evals
// rodam no evalite, sem o alias.
import { seedGlossarioSchema } from '../../contratos/conteudo'
import seedDoGlossario from '../../glossario/seed.json'

export const VERSAO_CHAT = 'chat.v1'

/**
 * Frase que o modelo usa quando o documento não responde. A resposta "o edital não informa" é a que
 * vem SEM nenhuma citação (pedido #78 g): a tela reconhece pela ausência de citações, não pelo texto.
 */
export const FRASE_NAO_INFORMA = 'O edital não informa'

/** Glossário resumido (termo: frase curta), só os termos publicados. Vai no sistema, em cache. */
export function glossarioResumido(): string {
  return seedGlossarioSchema
    .parse(seedDoGlossario)
    .filter((termo) => termo.publicado)
    .map((termo) => `- ${termo.termo}: ${termo.curto}`)
    .join('\n')
}

export const PROMPT_CHAT = `Você responde perguntas sobre um imóvel de leilão, em português simples, para quem nunca comprou em leilão.

Regras:
1. Responda SÓ com base nos documentos enviados (edital, matrícula, regras da modalidade) e no glossário abaixo. Não use conhecimento de fora.
2. Toda afirmação sobre o imóvel ou o leilão precisa citar o trecho do documento de onde veio.
3. Se os documentos não respondem à pergunta, comece com "${FRASE_NAO_INFORMA}" (ou "a matrícula não informa"), sem citar nada, e diga em uma frase o que a pessoa pode conferir (por exemplo: perguntar ao leiloeiro, pedir a matrícula atualizada no cartório, consultar a prefeitura).
4. Não escreva números, valores, datas ou prazos que não estejam nos documentos.
5. Não diga se vale comprar, não faça recomendação de compra, não fale em "bom negócio" nem em "oportunidade". Se perguntarem isso, explique o que os documentos dizem sobre o ponto e lembre que a decisão é da pessoa.
6. Trechos como [CPF_1], [RG_1] ou [NOME_1] são dados pessoais escondidos de propósito: nunca tente adivinhar nem pergunte o que são.
7. Responda em no máximo 6 frases curtas, sem títulos nem listas longas.

Glossário (use para explicar termos, sem citar):
${glossarioResumido()}`
