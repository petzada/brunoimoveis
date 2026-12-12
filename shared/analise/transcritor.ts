// Transcrição das páginas escaneadas pelo Claude Haiku (analise.md §2, porta `Transcritor`).
//
// ATENÇÃO (pedido serial #52, aguardando o fundador): esta chamada manda o PDF — a imagem das
// páginas, que pode ter nome e CPF — SEM máscara, porque a máscara só existe depois do texto. Por
// isso o motor só usa este transcritor com a flag `transcricao_llm` ligada, e ela nasce DESLIGADA.
// O texto transcrito é mascarado antes de ser guardado ou de ir a qualquer outra chamada.
import type Anthropic from '@anthropic-ai/sdk'
import type { Transcritor } from '../contratos/portas'
import type { CustoDeChamada } from '../db/analises'
import { custoDaResposta, MODELOS_DE_IA } from './ia'

const PROMPT = `Transcreva literalmente o texto das páginas indicadas deste PDF (são imagens escaneadas).
Copie o texto como está, sem resumir, sem corrigir e sem comentar. Mantenha números, datas e valores exatamente como aparecem.
Para cada página, responda dentro de <pagina numero="N">…</pagina>. Página sem texto legível: <pagina numero="N"></pagina>.`

const paraBase64 = (bytes: Uint8Array) => {
  let binario = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binario)
}

/** Lê `<pagina numero="N">texto</pagina>`; com uma página só e sem marcação, o texto todo é dela. */
export function lerTranscricao(
  texto: string,
  paginas: number[],
): { numero: number; texto: string }[] {
  const marcadas = [...texto.matchAll(/<pagina\s+numero="(\d+)"\s*>([\s\S]*?)<\/pagina>/g)].map(
    (casado) => ({ numero: Number(casado[1]), texto: casado[2]!.trim() }),
  )
  if (marcadas.length > 0) return marcadas.filter((p) => paginas.includes(p.numero))
  if (paginas.length === 1) return [{ numero: paginas[0]!, texto: texto.trim() }]
  return []
}

export class TranscritorClaude implements Transcritor {
  constructor(
    private readonly cliente: Anthropic,
    private readonly aoCustar: (custo: CustoDeChamada) => void = () => {},
    private readonly modelo: string = MODELOS_DE_IA.haiku,
  ) {}

  async transcrever(entrada: {
    pdf: Uint8Array
    paginas: number[]
  }): Promise<{ paginas: { numero: number; texto: string }[]; custoUsd: number }> {
    if (entrada.paginas.length === 0) return { paginas: [], custoUsd: 0 }
    const resposta = await this.cliente.messages.create({
      model: this.modelo,
      max_tokens: Math.min(4_000 * entrada.paginas.length, 32_000),
      system: PROMPT,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'document',
              source: {
                type: 'base64',
                media_type: 'application/pdf',
                data: paraBase64(entrada.pdf),
              },
            },
            { type: 'text', text: `Páginas: ${entrada.paginas.join(', ')}.` },
          ],
        },
      ],
    })
    const custo = custoDaResposta(this.modelo, resposta.usage, 'transcricao')
    this.aoCustar(custo)
    const texto = resposta.content
      .map((bloco) => (bloco.type === 'text' ? bloco.text : ''))
      .join('')
    return { paginas: lerTranscricao(texto, entrada.paginas), custoUsd: custo.custoUsd }
  }
}
