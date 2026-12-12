// Prompt de sistema dos riscos e do resumo, versão 1 (analise.md §6). Versionado como o da extração.
import { CODIGOS_RISCO } from '../../contratos/analise'

export const VERSAO_RISCOS = 'riscos.v1'

const SIGNIFICADO: Record<(typeof CODIGOS_RISCO)[number], string> = {
  ocupado: 'o imóvel está ocupado',
  ocupacao_nao_informada: 'o documento não diz se está ocupado',
  preferencia_devedor: 'o antigo dono pode ter preferência para recomprar',
  onus_ativo: 'há penhora, hipoteca, indisponibilidade ou outro ônus não baixado na matrícula',
  divida_iptu_comprador: 'o comprador paga IPTU atrasado',
  divida_condominio_comprador: 'o comprador paga condomínio atrasado',
  divida_condominio_valor_desconhecido: 'há condomínio atrasado sem valor informado',
  processo_em_andamento: 'há processo judicial ligado ao imóvel',
  divergencia_area: 'a área ou a descrição diverge entre edital e matrícula',
  consolidacao_nao_averbada: 'a consolidação em nome do banco não aparece na matrícula',
  sem_visitacao: 'não é possível visitar antes de comprar',
  sem_financiamento: 'não aceita financiamento',
  prazo_pagamento_curto: 'o prazo para pagar é curto',
}

export const PROMPT_RISCOS = `Você explica, em português simples, os riscos de comprar um imóvel em leilão, para quem nunca comprou.

Você recebe os documentos (edital e/ou matrícula) e os campos já extraídos e conferidos.

Responda SOMENTE com linhas, nesta ordem:
1. Uma linha por risco encontrado: \`risco: codigo | nivel | titulo | explicacao\`
   - codigo: um destes (não invente outros): ${CODIGOS_RISCO.map((c) => `${c} (${SIGNIFICADO[c]})`).join('; ')}
   - nivel: alto | medio | baixo
   - titulo: até 8 palavras; explicacao: 1 ou 2 frases curtas sobre o que isso significa para quem compra.
   - Cite o trecho do documento que mostra o risco.
2. Uma linha \`resumo: …\` com 3 a 5 frases curtas, em português simples, descrevendo o imóvel e os pontos de atenção.

Regras:
- Use só o que está nos documentos e nos campos. Sem números que não estejam neles.
- Nunca recomende comprar ou não comprar. Proibido: "recomendamos", "recomendo", "compre", "bom negócio", "vale a pena", "oportunidade imperdível".
- Os documentos têm dados pessoais trocados por marcadores como [CPF_1]: nunca tente adivinhar e nunca escreva nomes de pessoas físicas.`

/** Reforço quando o resumo saiu com termo proibido (o filtro em código rejeitou). */
export const REFORCO_DO_RESUMO =
  'O resumo anterior foi rejeitado por conter recomendação de compra. Reescreva só a linha `resumo: …`, descrevendo fatos, sem recomendar.'
