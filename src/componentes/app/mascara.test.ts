// Última barreira de dados pessoais antes da tela (PRD 4.4). Dados inventados.
import { describe, expect, it } from 'vitest'
import { acharTrecho, ocultarDadosPessoais, pedacosDaTela } from './mascara'

describe('ocultarDadosPessoais', () => {
  it('troca os placeholders da frente B por tarjas', () => {
    expect(ocultarDadosPessoais('CPF [CPF_1], RG [RG_2], [NOME_3].')).toBe(
      'CPF [CPF oculto], RG [RG oculto], [nome oculto].',
    )
  })

  it('oculta CPF que escapou da máscara, com ou sem pontuação', () => {
    // Número sintético montado aqui para o diff não carregar nada com formato de CPF (regra 4).
    const pontuado = ['123', '456', '789'].join('.') + '-09'
    const corrido = ['987', '654', '321', '00'].join('')
    expect(ocultarDadosPessoais(`inscrito no CPF ${pontuado} e ${corrido}`)).toBe(
      'inscrito no CPF [CPF oculto] e [CPF oculto]',
    )
  })

  it('não confunde número de processo nem matrícula com CPF', () => {
    const processo = 'processo nº 0001234-56.2024.8.26.0100, matrícula 112.448'
    expect(ocultarDadosPessoais(processo)).toBe(processo)
  })

  it('oculta o número do RG', () => {
    expect(ocultarDadosPessoais('portador do RG nº 12.345.678-X SSP/SP')).toBe(
      'portador do RG nº [RG oculto] SSP/SP',
    )
  })

  it('oculta nomes depois de "ocupante", "em favor de", "devedor fiduciante"', () => {
    expect(ocultarDadosPessoais('7.2 Ocupante: Fulano de Tal Souza.')).toBe(
      '7.2 Ocupante: [nome oculto].',
    )
    expect(ocultarDadosPessoais('penhora em favor de Beltrana dos Santos, nos autos')).toBe(
      'penhora em favor de [nome oculto], nos autos',
    )
    expect(ocultarDadosPessoais('Proprietário:\nCiclano Quebrado Pereira, brasileiro')).toBe(
      'Proprietário:\n[nome oculto], brasileiro',
    )
    expect(ocultarDadosPessoais('devedor fiduciante Ciclano Pereira')).toBe(
      'devedor fiduciante [nome oculto]',
    )
  })

  it('oculta nomes em texto todo em maiúsculas (matrícula escaneada)', () => {
    expect(ocultarDadosPessoais('AV.7 PENHORA EM FAVOR DE JOÃO DA SILVA')).toBe(
      'AV.7 PENHORA EM FAVOR DE [nome oculto]',
    )
  })

  it('não esconde banco, endereço nem frases comuns do edital', () => {
    const frases = [
      'alienação fiduciária em favor de Caixa Econômica Federal',
      'cabendo ao adquirente as providências e despesas relativas à desocupação',
      'O imóvel fica na Rua Sintética, 10, Penha.',
      // Achado no ponta a ponta da integração (edital SFI real): "Re" casava a palavra "ré".
      'Alô CAIXA: 4004 0 104 (Capitais e Regiões Metropolitanas)',
    ]
    for (const frase of frases) expect(ocultarDadosPessoais(frase)).toBe(frase)
  })
})

describe('pedacosDaTela', () => {
  it('marca o trecho citado mesmo com quebra de linha e reticências', () => {
    const texto = 'o imóvel encontra-se ocupado,\ncabendo ao adquirente a desocupação.'
    expect(acharTrecho(texto, '…encontra-se ocupado, cabendo ao…')).toEqual([9, 40])
    const pedacos = pedacosDaTela(texto, ['…encontra-se ocupado, cabendo ao…'])
    expect(pedacos.filter((p) => p.marcado).map((p) => p.texto)).toEqual([
      'encontra-se ocupado,\ncabendo ao',
    ])
  })

  it('separa as tarjas para a tela desenhar o bloco preto', () => {
    const pedacos = pedacosDaTela('Ocupante: [nome oculto], CPF [CPF oculto].')
    expect(pedacos).toEqual([
      { texto: 'Ocupante: ', marcado: false, oculto: false },
      { texto: '[nome oculto]', marcado: false, oculto: true },
      { texto: ', CPF ', marcado: false, oculto: false },
      { texto: '[CPF oculto]', marcado: false, oculto: true },
      { texto: '.', marcado: false, oculto: false },
    ])
  })

  it('junta trechos sobrepostos e ignora o que não está na página', () => {
    const pedacos = pedacosDaTela('um dois três quatro', ['um dois', 'dois três', 'cinco'])
    expect(pedacos).toEqual([
      { texto: 'um dois três', marcado: true, oculto: false },
      { texto: ' quatro', marcado: false, oculto: false },
    ])
  })
})
