'use client'
// Decisão da revisão (mockup fatia2 › 4): "Qual é o valor certo?". O editor segue o tipo do campo
// (opções do enum, sim/não, R$, %, m², data, texto, listas de ônus e processos); "Não informado" grava
// `null` (o documento não diz). Salvar corrige a ficha para todos e pede o recálculo dos perfis.
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { CAMPOS } from '@shared/analise/campos'
import { TIPOS_ONUS, type ChaveCampo } from '@shared/contratos/analise'
import { cx } from '@/componentes/app/classes'
import { Icone } from '@/componentes/app/icone'
import { textoDoValor } from '@/componentes/app/leitura'
import { chamarPainel } from './api'

type Onus = { tipo: (typeof TIPOS_ONUS)[number]; descricao: string; baixado: boolean }
type Processo = { numero: string; descricao: string }

const NOME_DO_ONUS: Record<(typeof TIPOS_ONUS)[number], string> = {
  penhora: 'Penhora',
  hipoteca: 'Hipoteca',
  indisponibilidade: 'Indisponibilidade',
  arresto: 'Arresto',
  usufruto: 'Usufruto',
  outro: 'Outro',
}

/** Texto do campo de edição a partir do valor guardado. */
function textoInicial(chave: ChaveCampo, valor: unknown): string {
  if (valor === null || valor === undefined) return ''
  const tipo = CAMPOS[chave].conversao.tipo
  if (tipo === 'dinheiro' && typeof valor === 'number') return String(valor / 100).replace('.', ',')
  if (tipo === 'fracao' && typeof valor === 'number')
    return String(Number((valor * 100).toFixed(4))).replace('.', ',')
  if (tipo === 'area' && typeof valor === 'number') return String(valor).replace('.', ',')
  if (tipo === 'data' && typeof valor === 'string') return valor.slice(0, 10)
  if (typeof valor === 'string') return valor
  return ''
}

function numeroDoTexto(texto: string): number | null {
  const limpo = texto.trim().replace(/\s/g, '').replace(/^R\$/, '')
  if (!limpo) return null
  const n = Number(limpo.includes(',') ? limpo.replace(/\./g, '').replace(',', '.') : limpo)
  return Number.isFinite(n) && n >= 0 ? n : null
}

export interface PropsDaCorrecao {
  revisaoId: string
  campo: ChaveCampo
  valorAtual: unknown
  valorSugerido: unknown
  /** Próxima revisão da fila (para "Pular" e "Salvar e ir para a próxima"). */
  proxima: { id: string; rotulo: string } | null
  perfisAfetados: number
}

export function CorrecaoDoCampo({
  revisaoId,
  campo,
  valorAtual,
  valorSugerido,
  proxima,
  perfisAfetados,
}: PropsDaCorrecao) {
  const router = useRouter()
  const conversao = CAMPOS[campo].conversao
  const inicial = valorSugerido ?? valorAtual
  const [escolha, setEscolha] = useState<string | null>(
    conversao.tipo === 'enum' || conversao.tipo === 'booleano'
      ? inicial === null || inicial === undefined
        ? null
        : String(inicial)
      : null,
  )
  const [naoInformado, setNaoInformado] = useState(false)
  const [texto, setTexto] = useState(textoInicial(campo, inicial))
  const [hora, setHora] = useState(
    conversao.tipo === 'data' && typeof inicial === 'string' && inicial.length > 10
      ? inicial.slice(11, 16)
      : '',
  )
  const [onus, setOnus] = useState<Onus[]>(
    conversao.tipo === 'lista_onus' && Array.isArray(inicial) ? (inicial as Onus[]) : [],
  )
  const [processos, setProcessos] = useState<Processo[]>(
    conversao.tipo === 'lista_processos' && Array.isArray(inicial) ? (inicial as Processo[]) : [],
  )
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  /** O valor a gravar, ou `undefined` se o que foi digitado não serve. */
  function valor(): unknown {
    if (naoInformado) return null
    switch (conversao.tipo) {
      case 'enum':
        return escolha ?? undefined
      case 'booleano':
        return escolha === null ? undefined : escolha === 'true'
      case 'dinheiro': {
        const n = numeroDoTexto(texto)
        return n === null ? undefined : Math.round(n * 100)
      }
      case 'fracao': {
        const n = numeroDoTexto(texto)
        return n === null || n > 100 ? undefined : Number((n / 100).toFixed(6))
      }
      case 'area': {
        const n = numeroDoTexto(texto)
        return n === null || n === 0 ? undefined : n
      }
      case 'data':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return undefined
        // Com hora, o leilão é em São Paulo (UTC−3, sem horário de verão desde 2019).
        return /^\d{2}:\d{2}$/.test(hora) ? `${texto}T${hora}:00-03:00` : texto
      case 'lista_onus':
        return onus.every((item) => item.descricao.trim()) ? onus : undefined
      case 'lista_processos':
        return processos.every((item) => item.numero.trim()) ? processos : undefined
      default:
        return texto.trim() ? texto.trim() : undefined
    }
  }

  async function salvar() {
    const v = valor()
    if (v === undefined) {
      setErro('Escolha ou preencha o valor certo (ou marque "Não informado").')
      return
    }
    setEnviando(true)
    setErro(null)
    const resposta = await chamarPainel(
      `/api/interno/revisoes/${encodeURIComponent(revisaoId)}/correcao`,
      'POST',
      { valor: v },
    )
    if (!resposta.ok) {
      setEnviando(false)
      setErro(resposta.erro)
      return
    }
    const destino = proxima
      ? `/interno/revisoes/${proxima.id}?salvo=${encodeURIComponent(campo)}`
      : `/interno/revisoes?salvo=${encodeURIComponent(campo)}`
    router.push(destino)
    router.refresh()
  }

  const opcoes =
    conversao.tipo === 'enum'
      ? conversao.opcoes.filter((opcao) => opcao !== 'nao_informado')
      : conversao.tipo === 'booleano'
        ? ['true', 'false']
        : []

  return (
    <div className="decisao">
      <p className="small" style={{ fontWeight: 600 }} id="rot-valor-certo">
        Qual é o valor certo?
      </p>
      {opcoes.length > 0 ? (
        <div className="grade-chips" role="radiogroup" aria-labelledby="rot-valor-certo">
          {opcoes.map((opcao) => {
            const rotulo =
              conversao.tipo === 'booleano'
                ? opcao === 'true'
                  ? 'Sim'
                  : 'Não'
                : (textoDoValor(campo, opcao as never) ?? opcao)
            const sel = !naoInformado && escolha === opcao
            return (
              <button
                key={opcao}
                type="button"
                role="radio"
                aria-checked={sel}
                className={cx('chip', sel && 'is-sel')}
                onClick={() => {
                  setEscolha(opcao)
                  setNaoInformado(false)
                }}
              >
                {rotulo}
              </button>
            )
          })}
        </div>
      ) : null}

      {conversao.tipo === 'dinheiro' ||
      conversao.tipo === 'fracao' ||
      conversao.tipo === 'area' ||
      conversao.tipo === 'texto' ? (
        <div className="campo">
          <label htmlFor="valor-certo" className="sr-only">
            Valor certo
          </label>
          <div className={cx('entrada', naoInformado && 'is-disabled')}>
            {conversao.tipo === 'dinheiro' ? <span className="pref">R$</span> : null}
            {conversao.tipo === 'texto' ? (
              <textarea
                id="valor-certo"
                value={texto}
                disabled={naoInformado}
                onChange={(evento) => setTexto(evento.target.value)}
              />
            ) : (
              <input
                id="valor-certo"
                inputMode="decimal"
                value={texto}
                disabled={naoInformado}
                onChange={(evento) => setTexto(evento.target.value)}
              />
            )}
            {conversao.tipo === 'fracao' ? <span className="muted">%</span> : null}
            {conversao.tipo === 'area' ? <span className="muted">m²</span> : null}
          </div>
        </div>
      ) : null}

      {conversao.tipo === 'data' ? (
        <div className="dois" style={{ gap: 12 }}>
          <div className="campo">
            <label htmlFor="data-certa">Data</label>
            <div className={cx('entrada', naoInformado && 'is-disabled')}>
              <input
                id="data-certa"
                type="date"
                value={texto}
                disabled={naoInformado}
                onChange={(evento) => setTexto(evento.target.value)}
              />
            </div>
          </div>
          <div className="campo">
            <label htmlFor="hora-certa">
              Hora <span className="muted">(opcional, de Brasília)</span>
            </label>
            <div className={cx('entrada', naoInformado && 'is-disabled')}>
              <input
                id="hora-certa"
                type="time"
                value={hora}
                disabled={naoInformado}
                onChange={(evento) => setHora(evento.target.value)}
              />
            </div>
          </div>
        </div>
      ) : null}

      {conversao.tipo === 'lista_onus' && !naoInformado ? (
        <div style={{ display: 'grid', gap: 8 }}>
          {onus.length === 0 ? <p className="small muted">Nenhum ônus na matrícula.</p> : null}
          {onus.map((item, i) => (
            <div className="linha-onus" key={i}>
              <div className="entrada">
                <select
                  aria-label={`Tipo do ônus ${i + 1}`}
                  value={item.tipo}
                  onChange={(evento) =>
                    setOnus(
                      onus.map((o, j) =>
                        j === i ? { ...o, tipo: evento.target.value as Onus['tipo'] } : o,
                      ),
                    )
                  }
                >
                  {TIPOS_ONUS.map((tipo) => (
                    <option key={tipo} value={tipo}>
                      {NOME_DO_ONUS[tipo] ?? tipo}
                    </option>
                  ))}
                </select>
              </div>
              <div className="entrada">
                <input
                  aria-label={`Descrição do ônus ${i + 1}`}
                  value={item.descricao}
                  placeholder="Ex.: AV.7, penhora do processo…"
                  onChange={(evento) =>
                    setOnus(
                      onus.map((o, j) => (j === i ? { ...o, descricao: evento.target.value } : o)),
                    )
                  }
                />
              </div>
              <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={item.baixado}
                  onChange={(evento) =>
                    setOnus(
                      onus.map((o, j) => (j === i ? { ...o, baixado: evento.target.checked } : o)),
                    )
                  }
                />
                Cancelado
              </label>
              <button
                type="button"
                className="redondo cinza"
                aria-label={`Tirar o ônus ${i + 1}`}
                onClick={() => setOnus(onus.filter((_, j) => j !== i))}
              >
                <Icone nome="x" />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ justifySelf: 'start' }}
            onClick={() => setOnus([...onus, { tipo: 'penhora', descricao: '', baixado: false }])}
          >
            <Icone nome="mais" />
            Acrescentar ônus
          </button>
        </div>
      ) : null}

      {conversao.tipo === 'lista_processos' && !naoInformado ? (
        <div style={{ display: 'grid', gap: 8 }}>
          {processos.length === 0 ? <p className="small muted">Nenhum processo citado.</p> : null}
          {processos.map((item, i) => (
            <div className="linha-onus" key={i} style={{ gridTemplateColumns: '220px 1fr auto' }}>
              <div className="entrada">
                <input
                  aria-label={`Número do processo ${i + 1}`}
                  value={item.numero}
                  placeholder="0000000-00.0000.8.26.0000"
                  onChange={(evento) =>
                    setProcessos(
                      processos.map((p, j) =>
                        j === i ? { ...p, numero: evento.target.value } : p,
                      ),
                    )
                  }
                />
              </div>
              <div className="entrada">
                <input
                  aria-label={`Do que trata o processo ${i + 1}`}
                  value={item.descricao}
                  onChange={(evento) =>
                    setProcessos(
                      processos.map((p, j) =>
                        j === i ? { ...p, descricao: evento.target.value } : p,
                      ),
                    )
                  }
                />
              </div>
              <button
                type="button"
                className="redondo cinza"
                aria-label={`Tirar o processo ${i + 1}`}
                onClick={() => setProcessos(processos.filter((_, j) => j !== i))}
              >
                <Icone nome="x" />
              </button>
            </div>
          ))}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            style={{ justifySelf: 'start' }}
            onClick={() => setProcessos([...processos, { numero: '', descricao: '' }])}
          >
            <Icone nome="mais" />
            Acrescentar processo
          </button>
        </div>
      ) : null}

      <div className="grade-chips">
        <button
          type="button"
          role="checkbox"
          aria-checked={naoInformado}
          className={cx('chip', naoInformado && 'is-sel')}
          onClick={() => setNaoInformado(!naoInformado)}
        >
          Não informado (o documento não diz)
        </button>
      </div>

      {erro ? (
        <p className="small" role="alert" style={{ color: 'var(--color-danger-text)' }}>
          {erro}
        </p>
      ) : null}

      <div
        style={{
          display: 'flex',
          gap: 8,
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <span className="caption muted">
          Salvar corrige a ficha para todos
          {perfisAfetados > 0
            ? ` e recalcula ${perfisAfetados === 1 ? '1 perfil que vê' : `${perfisAfetados} perfis que veem`} este imóvel.`
            : '.'}
        </span>
        <span style={{ display: 'flex', gap: 8 }}>
          {proxima ? (
            <Link className="btn btn-ghost btn-sm" href={`/interno/revisoes/${proxima.id}`}>
              Pular
            </Link>
          ) : null}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={enviando}
            onClick={salvar}
          >
            {enviando ? 'Salvando…' : proxima ? 'Salvar e ir para a próxima' : 'Salvar'}
          </button>
        </span>
      </div>
    </div>
  )
}
