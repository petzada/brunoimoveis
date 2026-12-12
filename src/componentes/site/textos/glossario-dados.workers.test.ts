// Glossário público no D1 de teste (fatia 5, I1): rascunho nunca aparece. Termos sintéticos.
import { afterEach, describe, expect, it } from 'vitest'
import type { TermoGlossario } from '@shared/contratos/conteudo'
import { apagarTermo, gravarTermo } from '@shared/db/painel'
import { bancoDeTeste } from '@shared/db/testes/isolamento'
import { glossarioPublico, termoPublico } from './glossario-dados'

const gravados: string[] = []

async function gravar(chave: string, nome: string, publicado: boolean): Promise<void> {
  const termo: TermoGlossario = {
    chave,
    termo: nome,
    curto: `Explicação curta de ${nome}.`,
    longoMd: `Explicação longa de ${nome}.`,
    publicado,
  }
  await gravarTermo(bancoDeTeste(), termo)
  gravados.push(chave)
}

afterEach(async () => {
  for (const chave of gravados.splice(0)) await apagarTermo(bancoDeTeste(), chave)
})

describe('glossário público (D1)', () => {
  it('só publicados, em ordem alfabética do português (acento e maiúscula não mudam a ordem)', async () => {
    await gravar('site_teste_zebra', 'zebra do teste', true)
    await gravar('site_teste_agio', 'Ágio do teste', true)
    await gravar('site_teste_rascunho', 'Bem rascunho do teste', false)
    await gravar('site_teste_bem', 'bem do teste', true)
    await gravar('site_teste_onus', 'Ônus do teste', true)
    const nossos = (await glossarioPublico(bancoDeTeste())).filter((t) =>
      t.chave.startsWith('site_teste_'),
    )
    // O `collate nocase` do SQLite poria "Ágio" e "Ônus" depois de "zebra".
    expect(nossos.map((t) => t.chave)).toEqual([
      'site_teste_agio',
      'site_teste_bem',
      'site_teste_onus',
      'site_teste_zebra',
    ])
    expect(nossos.every((t) => t.publicado)).toBe(true)
  })

  it('termo pela chave: publicado sim; rascunho, inexistente e chave inválida viram null', async () => {
    await gravar('site_teste_itbi', 'ITBI do teste', true)
    await gravar('site_teste_oculto', 'Oculto do teste', false)
    const d1 = bancoDeTeste()
    expect((await termoPublico(d1, 'site_teste_itbi'))?.termo).toBe('ITBI do teste')
    expect(await termoPublico(d1, 'site_teste_oculto')).toBeNull()
    expect(await termoPublico(d1, 'site_teste_nao_existe')).toBeNull()
    expect(await termoPublico(d1, "x' or 1=1 --")).toBeNull()
    expect(await termoPublico(d1, 'Site-Teste')).toBeNull()
  })
})
