// Números ao vivo da landing (DESIGN.md, perguntas em aberto: "precisam vir do banco, ao vivo"):
// imóveis ativos na cidade de São Paulo, fontes acompanhadas e a última coleta. Só leitura, pela
// camada de dados (`global`), em tabelas globais do catálogo. Se o banco não responder, a landing
// mostra só o que não depende dele.
import 'server-only'
import { and, eq, inArray, max } from 'drizzle-orm'
import { global } from '@shared/db/dono'
import { fonte, imovel } from '@shared/db/schema'
import { ambiente } from '@/lib/ambiente'

export interface NumerosDaLanding {
  /** Imóveis ativos na cidade de São Paulo. */
  imoveisSp: number
  /** Fontes ativas (bancos e leiloeiros acompanhados). */
  fontes: number
  /** Fim da última coleta (ISO), se houver. */
  ultimaColetaEm: string | null
}

export async function numerosDaLanding(): Promise<NumerosDaLanding | null> {
  try {
    const banco = global(ambiente().DB)
    const [imoveisSp, fontes, ultima] = await Promise.all([
      banco.contar(
        imovel,
        and(
          eq(imovel.status, 'ativo'),
          eq(imovel.uf, 'SP'),
          // O CSV da Caixa grava "SAO PAULO" (sem acento, maiúsculas); aceita as duas grafias.
          inArray(imovel.cidade, ['São Paulo', 'SAO PAULO']),
        ),
      ),
      banco.contar(fonte, eq(fonte.ativa, true)),
      banco.selecionarCampos({ em: max(fonte.ultimaColetaEm) }, fonte, eq(fonte.ativa, true)),
    ])
    return { imoveisSp, fontes, ultimaColetaEm: ultima[0]?.em ?? null }
  } catch {
    return null
  }
}
