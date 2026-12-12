// Textos dos e-mails e da página de descadastro (frente H, H3). Vêm da frente G em
// `docs/conteudo/emails.json` (G4, rascunho para o fundador revisar), validados na carga pelo
// `textosDosEmailsSchema` do contrato (`shared/contratos/conteudo.ts`): JSON fora do formato quebra o
// build e os testes, nunca um e-mail. Os modelos (`*.tsx`) não têm frase solta: o que não está no
// JSON fica em `COMPLEMENTOS`, abaixo, marcado como provisório (pedido #88).
//
// Regras (DESIGN.md "Público e voz", AGENTS.md regra 6): português simples, voz de consultor calmo,
// nunca "recomendamos", "compre", "ótimo negócio" ou "oportunidade"; diz "cabe no seu perfil".
// Nenhum dado de outra pessoa; o próprio e-mail do destinatário não é repetido no corpo.
import emails from '../../../docs/conteudo/emails.json'
import {
  textosDosEmailsSchema,
  type ModeloDeEmailComTexto,
  type TextoDeEmail,
} from '../../contratos/conteudo'

/** Os textos da G, validados. */
export const TEXTOS = textosDosEmailsSchema.parse(emails)

/** O texto de um modelo (o schema garante um para cada modelo de e-mail). */
export function textoDoModelo(modelo: ModeloDeEmailComTexto): TextoDeEmail {
  const texto = TEXTOS.modelos.find((t) => t.modelo === modelo)
  if (!texto) throw new Error(`sem texto para o modelo '${modelo}'`)
  return texto
}

export const AVISO_LEGAL = TEXTOS.avisoLegal

/** Nome provisório do produto (D23: a marca sai depois). Logo só em texto. */
export const NOME_DO_PRODUTO = 'Leilões que cabem'

/**
 * PROVISÓRIO (pedido #88, para a G): frases que o JSON da G ainda não tem. Saem daqui quando a G
 * acrescentar ao `emails.json` (e ao schema do contrato).
 */
export const COMPLEMENTOS = {
  /** Alerta com mais itens do que cabem (até 5 por e-mail). */
  excedentes: (n: number) =>
    n === 1
      ? 'Mais 1 imóvel ficou de fora deste e-mail: veja no seu feed.'
      : `Mais ${n} imóveis ficaram de fora deste e-mail: veja no seu feed.`,
  /** Estados e botões a mais da página de descadastro (mockup da fatia 5, não aprovado; D31). */
  descadastro: {
    tituloDaAba: 'Alertas por e-mail',
    soSemanal: 'Prefiro só o resumo semanal',
    desfazer: 'Desfazer',
    escolherSemanal: 'Escolher só o resumo semanal',
    religado: {
      titulo: 'Alertas ligados de novo',
      texto: 'Você volta a receber os alertas por e-mail na frequência que tinha escolhido.',
    },
    semanal: {
      titulo: 'Agora só o resumo semanal',
      texto: 'Você recebe um e-mail por semana, na segunda às 8h, com até 5 imóveis que cabem.',
    },
  },
}

/** Rótulo do tipo do imóvel (`imovel.tipo`), com inicial maiúscula, para `{{tipoImovel}}`. */
export const TIPO: Record<string, string> = {
  apartamento: 'Apartamento',
  casa: 'Casa',
  terreno: 'Terreno',
  comercial: 'Comercial',
  rural: 'Rural',
  outro: 'Imóvel',
}
