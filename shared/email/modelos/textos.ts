// Textos dos e-mails e da página de descadastro (frente H, H3). PROVISÓRIOS: a frente G entrega os
// definitivos em `docs/conteudo/` (fatia 5, rodando em paralelo). Quando chegarem, troque só este
// arquivo: os modelos (`*.tsx`) não têm frase solta.
//
// Regras (DESIGN.md "Público e voz", AGENTS.md regra 6): português simples, voz de consultor calmo,
// nunca "recomendamos", "compre", "ótimo negócio" ou "oportunidade"; diz "cabe no seu perfil".
// Nenhum dado de outra pessoa; o próprio e-mail do destinatário não é repetido no corpo.
import type { MotivoDeAlerta } from '../../contratos/notificacoes'

/** Nome provisório do produto (D23: a marca sai depois). Logo só em texto. */
export const NOME_DO_PRODUTO = 'Leilões que cabem'

export const AVISO_LEGAL =
  'Análise automática; não substitui advogado. Confira o edital oficial antes de dar lance.'

export const RODAPE = {
  porQueRecebe: 'Você recebe este e-mail porque ligou os alertas na sua conta.',
  preferencias: 'Mudar a frequência',
  descadastro: 'Parar os alertas por e-mail',
}

/** Frase curta de por que o imóvel está no e-mail. */
export const MOTIVO: Record<MotivoDeAlerta, string> = {
  novo: 'Novo no leilão',
  passou_a_caber: 'Passou a caber no seu perfil',
  preco_caiu: 'Favorito: o preço caiu',
  segunda_praca: 'Favorito: foi para o 2º leilão',
  leilao_48h: 'Favorito: leilão em menos de 48 h',
  encerrado: 'Favorito: o leilão foi encerrado',
}

export const RESULTADO = {
  cabe: 'Cabe',
  apertado: 'Apertado',
  nao_cabe: 'Não cabe',
} as const

export const ALERTA = {
  imediato: {
    assunto: (n: number) =>
      n === 1 ? '1 imóvel novo para o seu perfil' : `${n} imóveis novos para o seu perfil`,
    titulo: 'Novidades nos leilões que você acompanha',
    abertura:
      'Estes imóveis entraram no leilão, passaram a caber no seu perfil ou mudaram nos seus favoritos.',
  },
  diario: {
    assunto: (n: number) =>
      n === 1 ? 'Seu resumo do dia: 1 imóvel' : `Seu resumo do dia: ${n} imóveis`,
    titulo: 'Resumo do dia',
    abertura: 'O que mudou desde ontem nos leilões do seu perfil e nos seus favoritos.',
  },
  semanal: {
    assunto: (n: number) =>
      n === 1 ? 'Seu resumo da semana: 1 imóvel' : `Seu resumo da semana: ${n} imóveis`,
    titulo: 'Resumo da semana',
    abertura: 'Os imóveis da semana que cabem no seu perfil e o que mudou nos seus favoritos.',
  },
  perfil: (nome: string) => `Perfil: ${nome}`,
  leilaoEm: (data: string) => `Leilão em ${data}`,
  semPreco: 'Preço não informado',
  verImovel: 'Ver custos e riscos',
  excedentes: (n: number) =>
    n === 1
      ? 'Mais 1 imóvel ficou de fora deste e-mail: veja no seu feed.'
      : `Mais ${n} imóveis ficaram de fora deste e-mail: veja no seu feed.`,
  abrirFeed: 'Abrir o feed',
}

export const LOGIN = {
  assunto: 'Seu link de acesso',
  titulo: 'Entre na sua conta',
  corpo: (minutos: number) =>
    `Toque no botão para entrar. O link vale por ${minutos} minutos e só funciona uma vez.`,
  botao: 'Entrar',
  copiar: 'Se o botão não abrir, copie este endereço no navegador:',
  naoPediu: 'Se você não pediu este acesso, ignore este e-mail. Ninguém entra sem o link.',
}

export const ANALISE_PRONTA = {
  assunto: 'A leitura do seu edital ficou pronta',
  titulo: 'Seu edital foi lido',
  corpo:
    'Terminamos de ler o documento que você enviou. Os custos, os riscos encontrados e o trecho de onde saiu cada informação estão na ficha.',
  botao: 'Ver a ficha',
  retencao: (dias: number) =>
    `Guardamos o arquivo por ${dias} dias e depois apagamos, junto com a análise.`,
}

export const CONTA_APAGADA = {
  assunto: 'Sua conta foi apagada',
  titulo: 'Sua conta foi apagada',
  corpo:
    'Apagamos sua conta como você pediu: perfis, valores do seu bolso, favoritos, ajustes, perguntas, editais enviados e preferências de alerta.',
  depois:
    'Você não vai receber mais nenhum alerta. Se quiser voltar, é só entrar de novo com este e-mail.',
  naoPediu: 'Não foi você que pediu? Responda a este e-mail para falar com a gente.',
}

export const LISTA_ESPERA = {
  assunto: 'Você está na lista de espera',
  titulo: 'Você está na lista de espera',
  recebemos: (desde: string | null) =>
    desde
      ? `Recebemos seu e-mail: você está na lista de espera desde ${desde}.`
      : 'Recebemos seu e-mail: você está na lista de espera.',
  aosPoucos:
    'Estamos abrindo o acesso aos poucos. Quando a sua vaga abrir, o convite chega neste mesmo endereço.',
  glossario: 'Enquanto isso, o glossário explica os termos de leilão em português simples.',
  botao: 'Abrir o glossário',
  naoPediu: 'Não pediu para entrar na lista? Ignore este e-mail ou responda pedindo para sair.',
}

export const CONVITE = {
  assunto: 'Sua vaga abriu: crie sua conta',
  titulo: 'Sua vaga no beta abriu',
  corpo: 'Crie sua conta com este e-mail pelo botão abaixo.',
  depois:
    'Depois de entrar, diga quanto você tem e para que quer o imóvel. Mostramos os leilões de São Paulo que cabem no seu bolso, com todos os custos somados.',
  botao: 'Criar minha conta',
  naoEsperava: 'Se você não esperava este convite, ignore este e-mail.',
}

/** Página pública do link de descadastro (`/api/descadastro`). Segue o mockup `fatia5-conta-…`. */
export const DESCADASTRO = {
  tituloDaAba: 'Alertas por e-mail',
  confirmar: {
    titulo: 'Parar os alertas por e-mail?',
    corpo:
      'Você deixa de receber os e-mails de imóveis novos, resumos e mudanças nos favoritos. Sua conta, seus perfis e seus favoritos continuam.',
    botao: 'Parar os alertas',
    semanal: 'Prefiro só o resumo semanal',
  },
  feito: {
    titulo: 'Pronto, você não recebe mais alertas',
    corpo: (email: string | null) =>
      email
        ? `Paramos os e-mails de imóveis para ${email}. Sua conta e seus favoritos continuam.`
        : 'Paramos os e-mails de imóveis. Sua conta e seus favoritos continuam.',
    desfazer: 'Desfazer',
    semanal: 'Escolher só o resumo semanal',
  },
  religado: {
    titulo: 'Alertas ligados de novo',
    corpo: 'Você volta a receber os alertas por e-mail na frequência que tinha escolhido.',
  },
  semanal: {
    titulo: 'Agora só o resumo semanal',
    corpo: 'Você recebe um e-mail por semana, na segunda às 8h, com até 5 imóveis que cabem.',
  },
  invalido: {
    titulo: 'Este link não vale mais',
    corpo: 'Entre na sua conta para mudar os alertas.',
    botao: 'Entrar',
  },
  conta: 'Mudar os alertas na sua conta',
}

/** Rótulo do tipo do imóvel no card do e-mail. */
export const TIPO: Record<string, string> = {
  apartamento: 'Apartamento',
  casa: 'Casa',
  terreno: 'Terreno',
  comercial: 'Comercial',
  rural: 'Rural',
  outro: 'Imóvel',
}
