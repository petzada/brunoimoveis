// C5 (regras.md §8): exclusões duras, faixa de dinheiro (Cabe/Apertado/Não cabe), nota 0–100 e
// até 3 motivos curtos. Sem recomendação de compra: os textos só descrevem números e fatos.
import type { NivelRisco } from '../contratos/analise'
import type { TipoImovel } from '../contratos/dominio'
import type { Compatibilidade, EntradaRegras, ResultadoFinanceiro } from '../contratos/regras'
import { normalizar, num, reformaAcima } from './entradas'
import { calcular, type Calculo } from './financeiro'
import { porcento, reaisCurto } from './formato'
import { buscarLanceMaximo } from './lance-maximo'

type Motivo = Compatibilidade['motivos'][number]

const PESO_EXCLUSAO = 100

const NOME_TIPO: Record<TipoImovel, string> = {
  apartamento: 'apartamento',
  casa: 'casa',
  terreno: 'terreno',
  comercial: 'comercial',
  rural: 'rural',
  outro: 'outro tipo',
}

const limitar = (valor: number, minimo = 0, maximo = 100) =>
  Math.min(maximo, Math.max(minimo, valor))

/** Faixa do dinheiro e pontos do componente (0–100). 50 = exatamente no limite da reserva. */
export function faixaDinheiro(
  e: EntradaRegras,
  necessario: number,
): { resultado: Compatibilidade['resultado']; pontos: number; limite: number; teto: number } {
  const disponivel = e.perfil.dinheiroDisponivelCentavos
  const limite = disponivel * (1 - num(e, 'reserva_seguranca'))
  const teto = disponivel * (1 + num(e, 'faixa_apertado'))
  if (necessario <= limite) {
    const pontos = limite > 0 ? 50 + (50 * (limite - necessario)) / limite : 100
    return { resultado: 'cabe', pontos, limite, teto }
  }
  if (necessario <= teto) {
    // Aqui teto > limite (senão `necessario` já teria caído no "cabe").
    return {
      resultado: 'apertado',
      pontos: (50 * (teto - necessario)) / (teto - limite),
      limite,
      teto,
    }
  }
  return { resultado: 'nao_cabe', pontos: 0, limite, teto }
}

/** Pontos do retorno: 0 = sem ganho, 50 = no alvo, 100 = o dobro do alvo ou mais. */
function pontosRetorno(e: EntradaRegras, f: ResultadoFinanceiro): number | undefined {
  const escala = (valor: number, alvo: number) =>
    alvo > 0 ? limitar((100 * valor) / (2 * alvo)) : valor > 0 ? 100 : 0
  if (e.perfil.objetivo === 'revender') {
    return f.margemLiquida === undefined ? undefined : escala(f.margemLiquida, e.perfil.margemAlvo)
  }
  if (e.perfil.objetivo === 'alugar') {
    const alvo = e.perfil.yieldAlvo ?? num(e, 'yield_alvo_padrao')
    return f.yieldLiquidoAnual === undefined ? undefined : escala(f.yieldLiquidoAnual, alvo)
  }
  if (f.economiaCentavos === undefined || f.custoTotalCentavos <= 0) return undefined
  return escala(f.economiaCentavos / f.custoTotalCentavos, e.perfil.margemAlvo)
}

function motivoRetorno(e: EntradaRegras, f: ResultadoFinanceiro): string | undefined {
  if (e.perfil.objetivo === 'revender' && f.margemLiquida !== undefined) {
    return f.margemLiquida >= 0
      ? `Margem estimada de ${porcento(f.margemLiquida)}`
      : `Margem estimada negativa (${porcento(f.margemLiquida)})`
  }
  if (e.perfil.objetivo === 'alugar' && f.yieldLiquidoAnual !== undefined) {
    return `Rendimento estimado de ${porcento(f.yieldLiquidoAnual)} ao ano`
  }
  if (e.perfil.objetivo === 'morar' && f.economiaCentavos !== undefined) {
    return f.economiaCentavos >= 0
      ? `Custa ${reaisCurto(f.economiaCentavos)} abaixo do valor de mercado`
      : `Custa ${reaisCurto(-f.economiaCentavos)} acima do valor de mercado`
  }
  return undefined
}

interface RiscoContado {
  codigo: string
  nivel: Exclude<NivelRisco, 'baixo'>
  texto: string
}

/** Riscos alto/médio da análise + os que a regra deriva (sem repetir código). */
function riscos(e: EntradaRegras, c: Calculo): RiscoContado[] {
  const lista: RiscoContado[] = []
  const textoOcupado = `Ocupado: desocupação pode levar ${c.mesesDesocupacao} meses`
  const textoProprio = (codigo: string) => (codigo === 'ocupado' ? textoOcupado : undefined)
  // A ocupação que vale (ajuste > campo) desmente o risco de ocupação da análise: com o ajuste
  // "desocupado", o risco `ocupado` do edital não conta nem vira motivo (regras.md §1, precedência).
  const contradito = (codigo: string) =>
    (codigo === 'ocupado' && c.ocupacao.valor !== 'ocupado') ||
    (codigo === 'ocupacao_nao_informada' && c.ocupacao.valor !== 'nao_informado')
  for (const r of e.analise?.riscos ?? []) {
    if (r.nivel === 'baixo' || contradito(r.codigo) || lista.some((x) => x.codigo === r.codigo)) {
      continue
    }
    lista.push({ codigo: r.codigo, nivel: r.nivel, texto: textoProprio(r.codigo) ?? r.titulo })
  }
  const derivados: RiscoContado[] = [...c.riscosDerivados]
  if (c.ocupacao.valor === 'ocupado') {
    derivados.push({ codigo: 'ocupado', nivel: 'alto', texto: textoOcupado })
  }
  if (reformaAcima(c.nivelReforma, e.perfil.aceitaReforma)) {
    derivados.push({
      codigo: 'reforma_acima_do_aceito',
      nivel: 'medio',
      texto: 'Reforma estimada acima do que você aceita',
    })
  }
  for (const d of derivados) {
    const mesmo =
      d.codigo === 'divida_condominio_valor_desconhecido'
        ? ['divida_condominio_valor_desconhecido', 'divida_condominio_comprador']
        : [d.codigo]
    if (!lista.some((x) => mesmo.includes(x.codigo))) lista.push(d)
  }
  return lista
}

export function avaliar(e: EntradaRegras): Compatibilidade {
  const calc = calcular(e)
  const lanceMax = buscarLanceMaximo(e, calc)
  const financeiro: ResultadoFinanceiro = { ...calc.resultado }
  if (lanceMax.lanceCentavos !== null) financeiro.lanceMaximoCentavos = lanceMax.lanceCentavos
  else if (lanceMax.motivo) financeiro.lanceMaximoMotivo = lanceMax.motivo
  const { perfil, imovel } = e
  const motivos: Motivo[] = []

  // 1. Exclusões duras.
  const cidade = perfil.cidades.find(
    (c) => c.uf === imovel.uf && normalizar(c.cidade) === normalizar(imovel.cidade),
  )
  const bairros = (cidade?.bairros ?? []).map(normalizar)
  const confere = (nome: string | undefined) =>
    nome !== undefined && bairros.includes(normalizar(nome))
  // Os atalhos de zona do onboarding gravam nomes de DISTRITO, e o imóvel da Caixa traz o bairro do
  // anúncio. Sem o distrito do imóvel (geocodificação, A5 na fatia 3), um bairro que não bate não
  // prova que o imóvel está fora: ele não é excluído, só perde pontos de região e ganha um motivo
  // (pedido serial #43). Com o distrito preenchido, não bater exclui.
  const regiao: 'dentro' | 'fora' | 'sem_confirmacao' =
    bairros.length === 0 || confere(imovel.bairro) || confere(imovel.distrito)
      ? 'dentro'
      : imovel.distrito !== undefined
        ? 'fora'
        : 'sem_confirmacao'
  const noBairro = regiao !== 'fora'
  const tipoOk = perfil.tipos.includes(imovel.tipo)
  if (!cidade) {
    motivos.push({
      codigo: 'fora_da_cidade',
      texto: `Fora das cidades do seu perfil (${imovel.cidade})`,
      peso: PESO_EXCLUSAO,
    })
  } else if (!noBairro) {
    motivos.push({
      codigo: 'fora_dos_bairros',
      texto: `Fora dos bairros que você escolheu (${imovel.bairro ?? imovel.distrito})`,
      peso: PESO_EXCLUSAO,
    })
  }
  if (!tipoOk) {
    motivos.push({
      codigo: 'tipo_fora',
      texto: `Tipo fora do seu perfil (${NOME_TIPO[imovel.tipo]})`,
      peso: PESO_EXCLUSAO,
    })
  }
  if (calc.ocupacao.valor === 'ocupado' && calc.ocupacao.firme && !perfil.aceitaOcupado) {
    motivos.push({
      codigo: 'ocupado_nao_aceito',
      texto: 'Ocupado, e você não aceita imóvel ocupado',
      peso: PESO_EXCLUSAO,
    })
  }
  if (imovel.status === 'encerrado') {
    motivos.push({ codigo: 'encerrado', texto: 'Leilão encerrado', peso: PESO_EXCLUSAO })
  }
  const excluido = motivos.length > 0

  // 2. Dinheiro.
  const necessario = financeiro.dinheiroNecessarioCentavos
  const faixa = faixaDinheiro(e, necessario)
  const pesoDinheiro = num(e, 'peso_dinheiro')
  const disponivel = perfil.dinheiroDisponivelCentavos
  // Imóvel excluído: "Cabe com R$ X de folga" contradiria o `nao_cabe` na tela.
  if (!excluido || faixa.resultado !== 'cabe')
    motivos.push({
      codigo: `dinheiro_${faixa.resultado}`,
      texto:
        faixa.resultado === 'cabe'
          ? `Cabe com ${reaisCurto(faixa.limite - necessario)} de folga`
          : faixa.resultado === 'apertado'
            ? necessario <= disponivel
              ? `Apertado: usa ${reaisCurto(necessario - faixa.limite)} da sua reserva`
              : `Apertado: passa ${reaisCurto(necessario - disponivel)} do seu dinheiro`
            : `Faltam ${reaisCurto(necessario - faixa.limite)} para caber`,
      peso: pesoDinheiro,
    })

  // 3. Nota.
  const lista = riscos(e, calc)
  const altos = lista.filter((r) => r.nivel === 'alto').length
  const medios = lista.filter((r) => r.nivel === 'medio').length
  const pontosRisco = limitar(
    100 -
      altos * num(e, 'penalidade_risco_alto') -
      medios * num(e, 'penalidade_risco_medio') -
      calc.naoVerificados.length * num(e, 'penalidade_nao_verificado'),
  )
  const retorno = pontosRetorno(e, financeiro)
  // Sem dado de retorno (sem valor de mercado ou aluguel): neutro, para não premiar nem punir.
  const pontosRetornoFinal = retorno ?? 50
  // Região/tipo: cidade (e bairro) do perfil + tipo do perfil. A proximidade do centroide das
  // cidades fica pendente (não há coordenada das cidades do perfil; pedido serial).
  // Bairro sem confirmação (sem distrito, pedido serial #43) vale metade.
  const pontosBairro = regiao === 'dentro' ? 50 : regiao === 'sem_confirmacao' ? 25 : 0
  const pontosRegiao = (cidade ? pontosBairro : 0) + (tipoOk ? 50 : 0)
  const componentes: [number, number][] = [
    [pesoDinheiro, faixa.pontos],
    [num(e, 'peso_retorno'), pontosRetornoFinal],
    [num(e, 'peso_risco'), pontosRisco],
    [num(e, 'peso_regiao'), pontosRegiao],
  ]
  const somaPesos = componentes.reduce((s, [peso]) => s + Math.max(0, peso), 0)
  const nota =
    somaPesos > 0
      ? Math.round(
          limitar(componentes.reduce((s, [peso, p]) => s + Math.max(0, peso) * p, 0) / somaPesos),
        )
      : 0

  // 4. Motivos: riscos, retorno e ocupação desconhecida, ordenados por peso.
  for (const r of lista) {
    motivos.push({
      codigo: r.codigo,
      texto: r.texto,
      peso: num(e, r.nivel === 'alto' ? 'penalidade_risco_alto' : 'penalidade_risco_medio'),
    })
  }
  const textoRetorno = motivoRetorno(e, financeiro)
  if (textoRetorno) {
    motivos.push({ codigo: 'retorno', texto: textoRetorno, peso: num(e, 'peso_retorno') })
  }
  if (cidade && regiao === 'sem_confirmacao') {
    motivos.push({
      codigo: 'bairro_sem_confirmacao',
      texto: imovel.bairro
        ? `Bairro ${imovel.bairro}: ainda não confirmamos se fica na região escolhida`
        : 'Bairro não informado: ainda não confirmamos se fica na região escolhida',
      peso: num(e, 'penalidade_risco_medio'),
    })
  }
  if (
    calc.ocupacao.valor === 'nao_informado' &&
    calc.mesesDesocupacao > 0 &&
    !lista.some((r) => r.codigo === 'ocupacao_nao_informada')
  ) {
    motivos.push({
      codigo: 'ocupacao_nao_informada',
      texto: `Ocupação não informada: contamos ${calc.mesesDesocupacao} meses de desocupação`,
      peso: num(e, 'penalidade_risco_medio'),
    })
  }
  const ordenados = motivos
    .map((m, i) => ({ m, i }))
    .sort((a, b) => b.m.peso - a.m.peso || a.i - b.i)
    .slice(0, 3)
    .map(({ m }) => m)

  return {
    perfilId: perfil.id,
    imovelId: imovel.id,
    resultado: excluido ? 'nao_cabe' : faixa.resultado,
    nota,
    motivos: ordenados,
    financeiro,
    calculadaEm: e.agora.toISOString(),
  }
}
