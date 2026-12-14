// Camada de dados da manutenção diária (fatia 5, H5): retenção de uploads, PDFs coletados e fotos,
// sha256 compartilhado no R2 e exclusão das contas marcadas. Dados sintéticos.
import type { D1Database } from '@cloudflare/workers-types'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { apagarConta, cancelarExclusao } from '../conta'
import { novoId } from '../contratos/ids'
import { criarAnalise } from './analises'
import { gravarTrocaDoChat } from './chat'
import { gravarDocumento, ligarDocumentoAoImovel } from './documentos'
import { doUsuario, entreUsuarios, global } from './dono'
import {
  apagarContaMarcada,
  apagarDocumentosDoCatalogo,
  apagarRegistrosDeAcessoVencidos,
  apagarSessoesVencidas,
  apagarUploads,
  apagarVerificacoesVencidas,
  contasParaApagar,
  documentosDoCatalogoVencidos,
  fotosVencidas,
  liberarFotos,
  registrarAcesso,
  sha256sEmUso,
  uploadsVencidos,
} from './manutencao'
import { registrarItensDeAlerta, tokenDeDescadastro } from './notificacoes'
import {
  analise,
  chatMensagem,
  convite,
  documento,
  editalCaixa,
  favorito,
  imovel,
  imovelDocumento,
  imovelFoto,
  listaEspera,
  mensagemMorta,
  notificacao,
  perfilFinanceiro,
  registroAcesso,
  usuario,
} from './schema'
import { bancoDeTeste, criarUsuarioDeTeste } from './testes/isolamento'
import { registrarUpload } from './uploads'

let sequencia = 0
const shaUnico = () => (++sequencia).toString(16).padStart(64, 'c')

async function novoImovel(
  d1: D1Database,
  dados: { status?: string; vistoUltimoEm?: string; dataLeilao1?: string } = {},
) {
  const id = novoId('imv')
  await global(d1).inserir(imovel, {
    id,
    fonteId: 'caixa',
    chaveFonte: id,
    modalidade: 'leilao_sfi',
    status: dados.status ?? 'ativo',
    uf: 'SP',
    cidade: 'SAO PAULO',
    endereco: 'Rua Sintética, 100',
    tipo: 'apartamento',
    linkOficial: 'https://exemplo.invalid/imovel',
    ...(dados.vistoUltimoEm ? { vistoUltimoEm: dados.vistoUltimoEm } : {}),
    dataLeilao1: dados.dataLeilao1,
  })
  return id
}

const AGORA = new Date('2027-06-01T06:00:00.000Z')
const DIA = 86_400_000

describe('uploads vencidos', () => {
  it('lista e apaga só os vencidos, com análise e conversa; reenvio renova e escapa', async () => {
    const d1 = bancoDeTeste()
    const usuarioId = await criarUsuarioDeTeste(d1)
    const velho = new Date(AGORA.getTime() - 100 * DIA)
    const vencido = await registrarUpload(
      d1,
      usuarioId,
      { sha256: shaUnico(), versaoPrompt: 'v1' },
      velho,
    )
    const renovado = await registrarUpload(
      d1,
      usuarioId,
      { sha256: shaUnico(), versaoPrompt: 'v1' },
      velho,
    )
    const recente = await registrarUpload(
      d1,
      usuarioId,
      { sha256: shaUnico(), versaoPrompt: 'v1' },
      AGORA,
    )
    await gravarTrocaDoChat(
      d1,
      usuarioId,
      { tipo: 'analise', analiseId: vencido.analiseId },
      {
        pergunta: 'Tem dívida?',
        resposta: { texto: 'Não informa.', citacoes: [] },
      },
    )

    const lista = await uploadsVencidos(d1, AGORA)
    const ids = lista.map((u) => u.documentoId)
    expect(ids).toEqual(expect.arrayContaining([vencido.documentoId, renovado.documentoId]))
    expect(ids).not.toContain(recente.documentoId)
    expect(lista.find((u) => u.documentoId === vencido.documentoId)).toMatchObject({ usuarioId })

    // O usuário reenviou o mesmo PDF depois da lista: o prazo renova e a manutenção não apaga.
    const sha = (await doUsuario(d1, usuarioId).primeiro(
      documento,
      eq(documento.id, renovado.documentoId),
    ))!.sha256
    await registrarUpload(d1, usuarioId, { sha256: sha, versaoPrompt: 'v1' }, AGORA)

    const resultado = await apagarUploads(
      d1,
      [
        { usuarioId, documentoId: vencido.documentoId },
        { usuarioId, documentoId: renovado.documentoId },
      ],
      AGORA,
    )
    expect(resultado.documentos.map((d) => d.documentoId)).toEqual([vencido.documentoId])
    expect(resultado.analises).toBe(1)
    const escopo = doUsuario(d1, usuarioId)
    expect(await escopo.contar(analise, eq(analise.id, vencido.analiseId))).toBe(0)
    expect(await escopo.contar(chatMensagem)).toBe(0)
    expect(await escopo.contar(documento, eq(documento.id, renovado.documentoId))).toBe(1)
    expect(await escopo.contar(analise, eq(analise.id, renovado.analiseId))).toBe(1)
  })

  it('apagar com o usuário errado não alcança o upload de outro', async () => {
    const d1 = bancoDeTeste()
    const dono = await criarUsuarioDeTeste(d1, 'dono')
    const outro = await criarUsuarioDeTeste(d1, 'outro')
    const up = await registrarUpload(
      d1,
      dono,
      { sha256: shaUnico(), versaoPrompt: 'v1' },
      new Date(AGORA.getTime() - 100 * DIA),
    )
    const resultado = await apagarUploads(
      d1,
      [{ usuarioId: outro, documentoId: up.documentoId }],
      AGORA,
    )
    expect(resultado).toEqual({ documentos: [], analises: 0 })
    expect(await doUsuario(d1, dono).contar(analise)).toBe(1)
  })
})

describe('sha256 compartilhado no R2', () => {
  it('em uso por qualquer dono ou pelo catálogo; 150 de uma vez sem estourar o D1', async () => {
    const d1 = bancoDeTeste()
    const a = await criarUsuarioDeTeste(d1, 'a')
    const b = await criarUsuarioDeTeste(d1, 'b')
    const compartilhado = shaUnico()
    const doCatalogo = shaUnico()
    const solto = shaUnico()
    await registrarUpload(d1, a, { sha256: compartilhado, versaoPrompt: 'v1' })
    await registrarUpload(d1, b, { sha256: compartilhado, versaoPrompt: 'v1' })
    await gravarDocumento(d1, null, { tipo: 'edital', origem: 'coleta', sha256: doCatalogo })
    const muitos = Array.from({ length: 147 }, () => shaUnico())
    const emUso = await sha256sEmUso(d1, [compartilhado, doCatalogo, solto, ...muitos])
    expect([...emUso].sort()).toEqual([compartilhado, doCatalogo].sort())
  })
})

describe('PDFs coletados', () => {
  it('vence só sem imóvel vivo há 1 ano e sem edital recente; apagar desliga do edital', async () => {
    const d1 = bancoDeTeste()
    const antigo = new Date(AGORA.getTime() - 400 * DIA).toISOString()
    const recente = new Date(AGORA.getTime() - 100 * DIA).toISOString()
    const criar = async () => {
      const { documento: doc } = await gravarDocumento(d1, null, {
        tipo: 'matricula',
        origem: 'coleta',
        sha256: shaUnico(),
      })
      await global(d1).atualizar(documento, { criadoEm: antigo }, eq(documento.id, doc.id))
      return doc.id
    }
    const ligar = async (documentoId: string, imovelId: string) =>
      ligarDocumentoAoImovel(d1, { imovelId, documentoId, papel: 'matricula' })

    const deEncerradoVelho = await criar()
    await ligar(
      deEncerradoVelho,
      await novoImovel(d1, { status: 'encerrado', vistoUltimoEm: antigo }),
    )
    const deEncerradoRecente = await criar()
    await ligar(
      deEncerradoRecente,
      await novoImovel(d1, { status: 'encerrado', vistoUltimoEm: recente }),
    )
    const deAtivo = await criar()
    await ligar(deAtivo, await novoImovel(d1, { vistoUltimoEm: antigo }))
    const orfao = await criar()
    const deEditalRecente = await criar()
    await global(d1).inserir(editalCaixa, {
      numero: `ed-${sequencia}`,
      url: 'https://exemplo.invalid/edital.pdf',
      documentoId: deEditalRecente,
      dataLeilao2: recente,
    })
    const deEditalVelho = await criar()
    const numeroVelho = `ed-velho-${sequencia}`
    await global(d1).inserir(editalCaixa, {
      numero: numeroVelho,
      url: 'https://exemplo.invalid/edital-velho.pdf',
      documentoId: deEditalVelho,
      dataLeilao2: antigo,
    })
    const comPrazo = await criar()
    await global(d1).atualizar(
      documento,
      { apagarEm: new Date(AGORA.getTime() - DIA).toISOString(), criadoEm: recente },
      eq(documento.id, comPrazo),
    )
    // Upload de usuário nunca entra.
    const usuarioId = await criarUsuarioDeTeste(d1)
    await registrarUpload(
      d1,
      usuarioId,
      { sha256: shaUnico(), versaoPrompt: 'v1' },
      new Date(antigo),
    )

    const vencidos = (await documentosDoCatalogoVencidos(d1, AGORA)).map((d) => d.documentoId)
    expect(vencidos.sort()).toEqual([deEncerradoVelho, orfao, deEditalVelho, comPrazo].sort())

    const apagados = await apagarDocumentosDoCatalogo(d1, vencidos)
    expect(apagados).toHaveLength(4)
    expect(await global(d1).contar(documento, eq(documento.id, deEncerradoVelho))).toBe(0)
    expect(
      await global(d1).contar(imovelDocumento, eq(imovelDocumento.documentoId, deEncerradoVelho)),
    ).toBe(0)
    const edital = await global(d1).primeiro(editalCaixa, eq(editalCaixa.numero, numeroVelho))
    expect(edital?.documentoId).toBeNull()
    expect(await doUsuario(d1, usuarioId).contar(documento)).toBe(1)
  })
})

describe('fotos', () => {
  it('vencem 90 dias depois do último leilão (ou no apagar_em); liberar mantém o link', async () => {
    const d1 = bancoDeTeste()
    const velho = await novoImovel(d1, {
      dataLeilao1: new Date(AGORA.getTime() - 91 * DIA).toISOString(),
    })
    const novo = await novoImovel(d1, {
      dataLeilao1: new Date(AGORA.getTime() - 10 * DIA).toISOString(),
    })
    const ids = {
      velha: novoId('fto'),
      nova: novoId('fto'),
      soLink: novoId('fto'),
      comPrazo: novoId('fto'),
    }
    await global(d1).inserir(imovelFoto, [
      {
        id: ids.velha,
        imovelId: velho,
        r2Key: 'fotos/a/1.webp',
        urlOrigem: 'https://exemplo.invalid/1.jpg',
      },
      {
        id: ids.nova,
        imovelId: novo,
        r2Key: 'fotos/b/1.webp',
        urlOrigem: 'https://exemplo.invalid/2.jpg',
      },
      { id: ids.soLink, imovelId: velho, urlOrigem: 'https://exemplo.invalid/3.jpg' },
      {
        id: ids.comPrazo,
        imovelId: novo,
        r2Key: 'fotos/b/2.webp',
        urlOrigem: 'https://exemplo.invalid/4.jpg',
        apagarEm: new Date(AGORA.getTime() - DIA).toISOString(),
      },
    ])
    const vencidas = await fotosVencidas(d1, AGORA)
    expect(vencidas.map((f) => f.id).sort()).toEqual([ids.velha, ids.comPrazo].sort())
    expect(
      await liberarFotos(
        d1,
        vencidas.map((f) => f.id),
      ),
    ).toBe(2)
    expect(await fotosVencidas(d1, AGORA)).toEqual([])
    const foto = await global(d1).primeiro(imovelFoto, eq(imovelFoto.id, ids.velha))
    expect(foto).toMatchObject({ r2Key: null, urlOrigem: 'https://exemplo.invalid/1.jpg' })
  })
})

describe('contas marcadas para exclusão', () => {
  it('apaga tudo do usuário (cascata), as notificações dele, e devolve os uploads; os outros ficam', async () => {
    const d1 = bancoDeTeste()
    const sai = await criarUsuarioDeTeste(d1, 'sai')
    const fica = await criarUsuarioDeTeste(d1, 'fica')
    const imovelId = await novoImovel(d1)
    const compartilhado = shaUnico()
    for (const u of [sai, fica]) {
      await doUsuario(d1, u).inserir(favorito, { imovelId })
      await doUsuario(d1, u).inserir(perfilFinanceiro, {
        id: novoId('prf'),
        nome: 'P',
        dadosCifrados: 'x',
        objetivo: 'morar',
        cidades: [],
        tipos: [],
        margemAlvo: 0.2,
      })
      await registrarUpload(d1, u, { sha256: compartilhado, versaoPrompt: 'v1' })
      await registrarItensDeAlerta(d1, u, [{ imovelId, motivo: 'novo' }])
      await tokenDeDescadastro(d1, u)
      await global(d1).inserir(notificacao, {
        id: novoId('ntf'),
        destinoTipo: 'usuario',
        destinoId: u,
        canal: 'email',
        modelo: 'resumo_diario',
        chaveIdempotencia: `resumo_diario:${u}:2026-12-12`,
      })
      // DLQ da fila `notificar`: o corpo guarda o e-mail do destino.
      const eu = (await doUsuario(d1, u).eu())!
      await global(d1).inserir(mensagemMorta, {
        id: novoId('mrt'),
        fila: 'notificar',
        corpo: {
          destino: eu.email.toUpperCase(),
          modelo: 'analise_pronta',
          dados: { destinoTipo: 'usuario', destinoId: u },
          chaveIdempotencia: `analise_pronta:${u}`,
        },
        tentativas: 3,
      })
      await global(d1).inserir(mensagemMorta, {
        id: novoId('mrt'),
        fila: 'notificar',
        corpo: { destino: eu.email, modelo: 'convite', dados: { destinoTipo: 'convite' } },
        tentativas: 3,
      })
      // Convite e lista de espera com o e-mail (caixa diferente) e o registro de acesso.
      await global(d1).inserir(convite, { id: novoId('cnv'), email: eu.email.toUpperCase() })
      await global(d1).inserir(listaEspera, {
        id: novoId('lst'),
        email: eu.email,
        aceiteVersao: '2026-12-14',
        aceiteEm: AGORA.toISOString(),
      })
      await registrarAcesso(d1, u, '203.0.113.7', new Date(AGORA.getTime() - 3 * DIA))
    }
    await criarAnalise(d1, sai, { imovelId: null, documentoIds: [], versaoPrompt: 'v1' })

    const marcada = await apagarConta(d1, sai, new Date(AGORA.getTime() - 2 * DIA))
    expect(marcada.apagarEm < AGORA.toISOString()).toBe(true)
    expect((await contasParaApagar(d1, AGORA)).map((c) => c.usuarioId)).toEqual([sai])

    const resultado = await apagarContaMarcada(d1, sai, AGORA)
    expect(resultado.apagada).toBe(true)
    expect(resultado.documentos.map((d) => d.sha256)).toEqual([compartilhado])
    // O mesmo PDF segue em uso pelo outro usuário: a H não apaga o objeto do R2.
    expect((await sha256sEmUso(d1, [compartilhado])).has(compartilhado)).toBe(true)

    const retrato = entreUsuarios(d1, 'teste: conferir exclusão')
    expect(await retrato.contar(usuario, eq(usuario.id, sai))).toBe(0)
    for (const tabela of [favorito, perfilFinanceiro, documento, analise]) {
      expect(await retrato.contar(tabela, eq(tabela.usuarioId, sai))).toBe(0)
      expect(await retrato.contar(tabela, eq(tabela.usuarioId, fica))).toBeGreaterThan(0)
    }
    expect(await global(d1).contar(notificacao, eq(notificacao.destinoId, sai))).toBe(0)
    expect(await global(d1).contar(notificacao, eq(notificacao.destinoId, fica))).toBe(1)
    // As duas mensagens mortas de quem saiu (pelo id e pelo e-mail, sem diferenciar caixa) saem;
    // as de quem fica, não.
    const mortas = await global(d1).selecionar(mensagemMorta)
    const destinos = mortas.map((m) => (m.corpo as { destino: string }).destino.toLowerCase())
    expect(destinos.filter((d) => d.includes('sai'))).toEqual([])
    expect(destinos.filter((d) => d.includes('fica'))).toHaveLength(2)
    // O e-mail sai do convite e da lista de espera (decisão do fundador, 14/12/2026); o de quem fica, não.
    const emails = async (tabela: typeof convite | typeof listaEspera) =>
      (await global(d1).selecionar(tabela)).map((l) => (l.email ?? '').toLowerCase())
    for (const tabela of [convite, listaEspera]) {
      expect((await emails(tabela)).filter((e) => e.includes('sai'))).toEqual([])
      expect((await emails(tabela)).filter((e) => e.includes('fica'))).toHaveLength(1)
    }
    // O registro de acesso fica (Marco Civil, art. 15: 6 meses, mesmo sem a conta).
    expect(await global(d1).contar(registroAcesso, eq(registroAcesso.usuarioId, sai))).toBe(1)
    expect(await contasParaApagar(d1, AGORA)).toEqual([])
  })

  it('exclusão cancelada (entrou de novo) ou ainda no prazo não apaga nada', async () => {
    const d1 = bancoDeTeste()
    const cancelou = await criarUsuarioDeTeste(d1, 'cancelou')
    const noPrazo = await criarUsuarioDeTeste(d1, 'noprazo')
    await apagarConta(d1, cancelou, new Date(AGORA.getTime() - 2 * DIA))
    await cancelarExclusao(d1, cancelou)
    await apagarConta(d1, noPrazo, AGORA)
    await global(d1).inserir(notificacao, {
      id: novoId('ntf'),
      destinoTipo: 'usuario',
      destinoId: noPrazo,
      canal: 'email',
      modelo: 'resumo_diario',
      chaveIdempotencia: `resumo_diario:${noPrazo}:x`,
    })
    expect(await apagarContaMarcada(d1, cancelou, AGORA)).toEqual({
      apagada: false,
      documentos: [],
    })
    expect(await apagarContaMarcada(d1, noPrazo, AGORA)).toEqual({ apagada: false, documentos: [] })
    expect(await global(d1).contar(notificacao, eq(notificacao.destinoId, noPrazo))).toBe(1)
    const rotina = entreUsuarios(d1, 'teste')
    expect(await rotina.contar(usuario, eq(usuario.id, cancelou))).toBe(1)
    expect(await rotina.contar(usuario, eq(usuario.id, noPrazo))).toBe(1)
  })
})

describe('links mágicos e sessões vencidos (pedido #89 c)', () => {
  const AGORA = new Date('2027-06-01T06:00:00.000Z')
  const iso = (dias: number) => new Date(AGORA.getTime() + dias * 86_400_000).toISOString()

  it('link vencido sai; link vivo fica', async () => {
    const d1 = bancoDeTeste()
    const inserir = (id: string, expira: string) =>
      d1
        .prepare(
          'insert into verificacao (id, identificador, valor, expira_em, criado_em, atualizado_em) values (?, ?, ?, ?, ?, ?)',
        )
        .bind(id, `${id}@teste.invalid`, 'token', expira, iso(-1), iso(-1))
    await d1.batch([inserir('ver_vencido', iso(-0.01)), inserir('ver_vivo', iso(0.01))])
    expect(await apagarVerificacoesVencidas(d1, AGORA)).toBe(1)
    const sobra = await d1.prepare('select id from verificacao').all<{ id: string }>()
    expect(sobra.results.map((linha) => linha.id)).toEqual(['ver_vivo'])
  })

  it('registro de acesso fica 6 meses e sai depois, mesmo sem a conta', async () => {
    const d1 = bancoDeTeste()
    await registrarAcesso(d1, 'usr_apagado', ' 203.0.113.5 ', new Date(AGORA.getTime() - 200 * DIA))
    await registrarAcesso(d1, 'usr_apagado', null, new Date(AGORA.getTime() - 100 * DIA))
    expect(await apagarRegistrosDeAcessoVencidos(d1, AGORA)).toBe(1)
    // Outros testes do arquivo gravam acessos recentes no mesmo banco: só os deste usuário.
    const sobra = await global(d1).selecionar(
      registroAcesso,
      eq(registroAcesso.usuarioId, 'usr_apagado'),
    )
    expect(sobra).toHaveLength(1)
    expect(sobra[0]!.ip).toBeNull()
  })

  it('sessão vencida sai; viva fica', async () => {
    const d1 = bancoDeTeste()
    const dono = await criarUsuarioDeTeste(d1, 'sessoes')
    const inserir = (id: string, expira: string) =>
      d1
        .prepare(
          'insert into sessao (id, usuario_id, token, expira_em, ip, criado_em, atualizado_em) values (?, ?, ?, ?, ?, ?, ?)',
        )
        .bind(id, dono, `tok_${id}`, expira, '203.0.113.9', iso(-400), iso(-400))
    await d1.batch([
      inserir('ses_antiga', iso(-200)),
      inserir('ses_recente', iso(-10)),
      inserir('ses_viva', iso(5)),
    ])
    expect(await apagarSessoesVencidas(d1, AGORA)).toBe(2)
    const sobra = await d1
      .prepare('select id from sessao where usuario_id = ? order by id')
      .bind(dono)
      .all<{ id: string }>()
    expect(sobra.results.map((linha) => linha.id)).toEqual(['ses_viva'])
  })
})
