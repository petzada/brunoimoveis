// Revisão de segurança Z.4: variável de simulador nunca chega a um Worker de produção.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { proibidasEm, variavelProibida } from './variaveis-proibidas.mjs'

describe('variáveis do ambiente local fora da produção', () => {
  it('reconhece as do simulador, da IA simulada e do AMBIENTE', () => {
    for (const nome of [
      'AMBIENTE',
      'IA_REAL',
      'WOOVI_API_URL',
      'MILLIONSEND_BASE_URL',
      'TELEGRAM_BASE_URL',
      'WHATSMIAU_BASE_URL',
      'ANTHROPIC_BASE_URL',
      'OPENROUTER_BASE_URL',
      'DATAJUD_BASE_URL',
      'OPENCAGE_BASE_URL',
    ]) {
      expect(variavelProibida(nome), nome).toBe(true)
    }
    for (const nome of ['URL_BASE', 'MILLIONSEND_API_KEY', 'SENTRY_DSN', 'MAPA_ESTILO_URL']) {
      expect(variavelProibida(nome), nome).toBe(false)
    }
  })

  it('lê a saída do `wrangler secret list --format json`', () => {
    const lista = [
      { name: 'ANTHROPIC_API_KEY', type: 'secret_text' },
      { name: 'MILLIONSEND_BASE_URL', type: 'secret_text' },
    ]
    expect(proibidasEm(lista)).toEqual(['MILLIONSEND_BASE_URL'])
  })

  it('a linha de comando falha com os nomes e sem os valores', () => {
    const rodar = (entrada) =>
      execFileSync(process.execPath, ['scripts/variaveis-proibidas.mjs', 'leiloes-web'], {
        input: JSON.stringify(entrada),
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      })
    expect(rodar([{ name: 'SENTRY_DSN', type: 'secret_text' }])).toContain('nenhuma')
    let erro
    try {
      rodar([{ name: 'AMBIENTE', type: 'secret_text' }])
    } catch (e) {
      erro = e
    }
    expect(erro?.status).toBe(1)
    expect(String(erro?.stderr)).toContain('AMBIENTE')
  })

  it('os vars dos dois wrangler.jsonc não têm nenhuma', () => {
    for (const arquivo of ['wrangler.jsonc', 'motor/wrangler.jsonc']) {
      const texto = readFileSync(arquivo, 'utf8')
      const vars = texto.slice(texto.indexOf('"vars"'))
      const nomes = [...vars.slice(0, vars.indexOf('}')).matchAll(/"([A-Z_]+)"\s*:/g)].map(
        (m) => m[1],
      )
      expect(nomes.length, arquivo).toBeGreaterThan(0)
      expect(proibidasEm(nomes), arquivo).toEqual([])
    }
  })

  it('o deploy confere os segredos dos dois Workers antes de publicar', () => {
    const deploy = readFileSync('.github/workflows/deploy.yml', 'utf8')
    const conferencia = deploy.indexOf('variaveis-proibidas.mjs')
    expect(conferencia).toBeGreaterThan(-1)
    expect(conferencia).toBeLessThan(deploy.indexOf('name: Publicar o motor'))
    expect(deploy).toContain('leiloes-motor')
    expect(deploy).toContain('leiloes-web')
  })
})

describe('reverter.yml (Z.4)', () => {
  it('só aceita um id de versão no campo livre', () => {
    const reverter = readFileSync('.github/workflows/reverter.yml', 'utf8')
    const regra = reverter.match(/grep -qE '([^']+)'/)?.[1]
    expect(regra).toBeTruthy()
    const valida = new RegExp(regra)
    expect(valida.test('0a1b2c3d-0000-4000-8000-123456789abc')).toBe(true)
    expect(valida.test('--name leiloes-web')).toBe(false)
    expect(valida.test('0a1b2c3d-0000-4000-8000-123456789abc --name x')).toBe(false)
  })
})
