'use client'
// Premissas (mockup fatia5 › Premissas · editando uma linha): abas por assunto, busca, edição na
// própria linha com o efeito antes de salvar ("Era R$ 15.000. Recalcula 1.240 perfis"). A aba Técnicos
// aparece com cadeado e só leitura para o especialista.
import { useRouter } from 'next/navigation'
import { useMemo, useState } from 'react'
import type { ChaveEditavelDePremissa, PremissaEditavel } from '@shared/contratos/painel'
import { cx } from '@/componentes/app/classes'
import { Icone } from '@/componentes/app/icone'
import {
  ABAS_DE_PREMISSA,
  abaDaPremissa,
  ehPremissaTecnica,
  fonteAConfirmar,
  moldeDoCampo,
  NIVEIS_DA_PREMISSA,
  textoDaPremissa,
  valorDoCampo,
  valorParaCampo,
  type AbaDePremissa,
} from '../premissas-tela'
import { chamarPainel } from './api'

export interface PremissaDaTela extends PremissaEditavel {
  /** "Bruno · 10/12" (ou "Semente" quando ninguém mudou ainda). */
  atualizadaPor: string
}

const NOME_DO_NIVEL: Record<string, string> = { leve: 'Leve', media: 'Média', pesada: 'Pesada' }

function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

export function TabelaDePremissas({
  premissas,
  fundador,
  totalDePerfis,
}: {
  premissas: PremissaDaTela[]
  fundador: boolean
  totalDePerfis: number
}) {
  const router = useRouter()
  const [aba, setAba] = useState<AbaDePremissa>('Aquisição')
  const [busca, setBusca] = useState('')
  const [editando, setEditando] = useState<ChaveEditavelDePremissa | null>(null)
  const [valor, setValor] = useState('')
  const [fonte, setFonte] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [salva, setSalva] = useState<string | null>(null)

  const termo = semAcento(busca.trim())
  const visiveis = useMemo(
    () =>
      premissas.filter((premissa) =>
        termo
          ? semAcento(`${premissa.descricao} ${premissa.chave} ${premissa.fonte}`).includes(termo)
          : abaDaPremissa(premissa.chave) === aba,
      ),
    [premissas, termo, aba],
  )
  const somenteLeitura = (chave: ChaveEditavelDePremissa) => ehPremissaTecnica(chave) && !fundador

  function abrir(premissa: PremissaDaTela) {
    setEditando(premissa.chave)
    setValor(valorParaCampo(premissa.chave, premissa.valor))
    setFonte(premissa.fonte)
    setErro(null)
    setSalva(null)
  }

  async function salvar(premissa: PremissaDaTela) {
    const novo = valorDoCampo(premissa.chave, valor)
    if (novo === null) {
      setErro(
        premissa.chave === 'reforma_padrao'
          ? 'Escolha um nível de reforma.'
          : 'Informe um número (use vírgula para os decimais).',
      )
      return
    }
    if (!fonte.trim()) {
      setErro('Diga de onde veio o número (fonte).')
      return
    }
    setEnviando(true)
    setErro(null)
    const resposta = await chamarPainel<
      PremissaEditavel & { perfisEnfileirados: number; recalculoEnfileirado: boolean }
    >(`/api/interno/premissas/${premissa.chave}`, 'PUT', { valor: novo, fonte: fonte.trim() })
    setEnviando(false)
    if (!resposta.ok) {
      setErro(resposta.erro)
      return
    }
    setEditando(null)
    setSalva(
      `${premissa.descricao}: ${textoDaPremissa(premissa.chave, resposta.dados.valor)}. ${
        resposta.dados.perfisEnfileirados > 0
          ? `${resposta.dados.perfisEnfileirados} perfis entraram no recálculo.`
          : 'Nenhum número mudou, sem recálculo.'
      }${resposta.dados.recalculoEnfileirado ? '' : ' Parte do recálculo não entrou na fila: salve de novo em instantes.'}`,
    )
    router.refresh()
  }

  const editada = premissas.find((premissa) => premissa.chave === editando)
  const novoValor = editada ? valorDoCampo(editada.chave, valor) : null
  const mudou = editada && novoValor !== null && String(novoValor) !== editada.valor

  return (
    <>
      <div className="int-cab">
        <div>
          <h2>Premissas</h2>
          <p>Números usados quando o edital não informa. Mudar recalcula todos os perfis.</p>
        </div>
        <div className="busca" style={{ width: 280 }}>
          <Icone nome="busca" />
          <input
            type="search"
            aria-label="Buscar premissa"
            placeholder="Buscar premissa"
            value={busca}
            onChange={(evento) => setBusca(evento.target.value)}
          />
        </div>
      </div>

      {salva ? (
        <div className="aviso a-ok" role="status">
          <Icone nome="check" />
          <div>
            <strong>Premissa salva</strong>
            {salva}
          </div>
        </div>
      ) : null}

      {!termo ? (
        <div className="abas" role="tablist" aria-label="Assuntos">
          {ABAS_DE_PREMISSA.map((nome) => (
            <button
              key={nome}
              type="button"
              role="tab"
              aria-selected={aba === nome}
              className={cx('aba', aba === nome && 'is-sel')}
              onClick={() => {
                setAba(nome)
                setEditando(null)
              }}
            >
              {nome === 'Técnicos' && !fundador ? <Icone nome="cadeado" /> : null}
              {nome}
            </button>
          ))}
        </div>
      ) : (
        <p className="small muted" role="status">
          {visiveis.length === 0
            ? `Nenhuma premissa com "${busca.trim()}".`
            : `${visiveis.length} ${visiveis.length === 1 ? 'premissa' : 'premissas'} com "${busca.trim()}"`}
        </p>
      )}

      <div className="int-bloco rolagem">
        <table className="tabela densa">
          <thead>
            <tr>
              <th>Premissa</th>
              <th className="num">Valor</th>
              <th>Fonte</th>
              <th>Atualizada</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {visiveis.map((premissa) =>
              editando === premissa.chave ? (
                <tr key={premissa.chave} className="is-sel">
                  <td colSpan={5}>
                    <div className="edita-premissa">
                      <div>
                        <b>{premissa.descricao}</b>
                        <br />
                        <code>{premissa.chave}</code>
                      </div>
                      <div className="campo">
                        <label htmlFor={`valor-${premissa.chave}`}>Valor</label>
                        <div className={cx('entrada', erro && novoValor === null && 'is-erro')}>
                          {premissa.chave === 'reforma_padrao' ? (
                            <select
                              id={`valor-${premissa.chave}`}
                              value={valor}
                              onChange={(evento) => setValor(evento.target.value)}
                            >
                              {NIVEIS_DA_PREMISSA.map((nivel) => (
                                <option key={nivel} value={nivel}>
                                  {NOME_DO_NIVEL[nivel]}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <>
                              {moldeDoCampo(premissa.chave).pref ? (
                                <span className="pref">{moldeDoCampo(premissa.chave).pref}</span>
                              ) : null}
                              <input
                                id={`valor-${premissa.chave}`}
                                inputMode="decimal"
                                value={valor}
                                autoFocus
                                onChange={(evento) => setValor(evento.target.value)}
                                onKeyDown={(evento) => {
                                  if (evento.key === 'Escape') setEditando(null)
                                }}
                              />
                              {moldeDoCampo(premissa.chave).suf ? (
                                <span className="muted">{moldeDoCampo(premissa.chave).suf}</span>
                              ) : null}
                            </>
                          )}
                        </div>
                      </div>
                      <div className="campo">
                        <label htmlFor={`fonte-${premissa.chave}`}>Fonte</label>
                        <div className="entrada">
                          <input
                            id={`fonte-${premissa.chave}`}
                            value={fonte}
                            maxLength={500}
                            onChange={(evento) => setFonte(evento.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="edita-rodape">
                      {mudou ? (
                        <span className="aviso a-atencao">
                          <Icone nome="alerta" />
                          Era {textoDaPremissa(premissa.chave, premissa.valor)}. Recalcula{' '}
                          {totalDePerfis === 1 ? '1 perfil' : `${totalDePerfis} perfis`}.
                        </span>
                      ) : (
                        <span className="caption muted">
                          {novoValor === null
                            ? 'Digite o número na unidade mostrada.'
                            : 'Mesmo valor: só a fonte muda, sem recálculo.'}
                        </span>
                      )}
                      <span style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setEditando(null)}
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={enviando}
                          onClick={() => salvar(premissa)}
                        >
                          {enviando ? 'Salvando…' : mudou ? 'Salvar e recalcular' : 'Salvar'}
                        </button>
                      </span>
                    </div>
                    {erro ? (
                      <p
                        className="small"
                        role="alert"
                        style={{ color: 'var(--color-danger-text)', marginTop: 8 }}
                      >
                        {erro}
                      </p>
                    ) : null}
                  </td>
                </tr>
              ) : (
                <tr key={premissa.chave}>
                  <td>
                    <b>{premissa.descricao}</b>
                    <br />
                    <code>{premissa.chave}</code>
                  </td>
                  <td className="num sem-quebra">
                    {textoDaPremissa(premissa.chave, premissa.valor)}
                  </td>
                  <td>
                    {fonteAConfirmar(premissa.fonte) ? (
                      <>
                        <span className="estado atencao">A confirmar</span>
                        <span className="sub">{premissa.fonte}</span>
                      </>
                    ) : (
                      premissa.fonte
                    )}
                  </td>
                  <td className="sem-quebra">{premissa.atualizadaPor}</td>
                  <td className="acao">
                    {somenteLeitura(premissa.chave) ? (
                      <span className="caption muted" aria-label="Só o fundador edita">
                        <Icone nome="cadeado" pequeno />
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => abrir(premissa)}
                        aria-label={`Editar ${premissa.descricao}`}
                      >
                        Editar
                      </button>
                    )}
                  </td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>

      {!fundador ? (
        <div className="aviso a-neutro">
          <Icone nome="cadeado" />
          <div>
            <strong>Para o especialista</strong>A aba Técnicos (limiar do Jev, alerta de custo,
            pesos da nota) aparece com cadeado e só leitura; só o fundador edita.
          </div>
        </div>
      ) : null}
    </>
  )
}
