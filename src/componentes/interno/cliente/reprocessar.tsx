'use client'
// Reprocessar análises (mockup fatia5 › Reprocessar; só fundador, custa IA): escolhe o alvo, confirma
// e enfileira em páginas de 100 seguindo o cursor da rota até acabar.
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { PedidoDeReprocessar, ResultadoDoReprocessar } from '@shared/contratos/painel'
import { cx } from '@/componentes/app/classes'
import { Icone } from '@/componentes/app/icone'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/componentes/ui/dialog'
import { chamarPainel } from './api'

/** Enfileira todas as páginas do pedido; `aoAvancar` recebe o total enfileirado até agora. */
async function enfileirarTudo(
  pedido: PedidoDeReprocessar,
  aoAvancar: (total: number) => void,
): Promise<{ ok: true; total: number } | { ok: false; total: number; erro: string }> {
  let total = 0
  let depoisDe: string | null = null
  for (let pagina = 0; pagina < 500; pagina++) {
    const url: string = depoisDe
      ? `/api/interno/reprocessar?depoisDe=${encodeURIComponent(depoisDe)}`
      : '/api/interno/reprocessar'
    const resposta = await chamarPainel<ResultadoDoReprocessar>(url, 'POST', pedido)
    if (!resposta.ok) return { ok: false, total, erro: resposta.erro }
    total += resposta.dados.enfileirados
    aoAvancar(total)
    depoisDe = resposta.dados.proximo
    if (!depoisDe) break
  }
  return { ok: true, total }
}

type Alvo = PedidoDeReprocessar['alvo']

const ID_DE_IMOVEL = /^imv_[0-9A-HJKMNP-TV-Z]{26}$/

export function FormularioDeReprocessar({ versaoAtual }: { versaoAtual: string }) {
  const [alvo, setAlvo] = useState<Alvo>('falhas')
  const [dias, setDias] = useState(7)
  const [ids, setIds] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [rodando, setRodando] = useState(false)
  const [enfileirados, setEnfileirados] = useState<number | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  const listaDeIds = [...new Set(ids.split(/[\s,;]+/).filter(Boolean))]
  const idsInvalidos = listaDeIds.filter((id) => !ID_DE_IMOVEL.test(id))
  const pedido: PedidoDeReprocessar | null =
    alvo === 'falhas'
      ? { alvo, dias }
      : alvo === 'versao_antiga'
        ? { alvo }
        : listaDeIds.length > 0 && listaDeIds.length <= 90 && idsInvalidos.length === 0
          ? { alvo, imovelIds: listaDeIds }
          : null

  const descricao =
    alvo === 'falhas'
      ? `imóveis ativos cuja última análise falhou nos últimos ${dias} dias`
      : alvo === 'versao_antiga'
        ? `imóveis ativos com análise de outra versão do prompt (atual: ${versaoAtual})`
        : `${listaDeIds.length} ${listaDeIds.length === 1 ? 'imóvel escolhido' : 'imóveis escolhidos'}`

  async function reprocessar() {
    if (!pedido) return
    setConfirmando(false)
    setRodando(true)
    setErro(null)
    setEnfileirados(0)
    const resultado = await enfileirarTudo(pedido, setEnfileirados)
    setRodando(false)
    setEnfileirados(resultado.total)
    if (!resultado.ok) setErro(resultado.erro)
  }

  return (
    <div className="dois">
      <div className="int-bloco" style={{ display: 'grid', gap: 14 }}>
        <h3>O que reprocessar</h3>
        <div className="campo">
          <label id="rot-alvo">Análises</label>
          <div className="grade-chips" role="radiogroup" aria-labelledby="rot-alvo">
            {(
              [
                ['falhas', 'Que falharam'],
                ['versao_antiga', 'Feitas com prompt antigo'],
                ['imoveis', 'De imóveis escolhidos'],
              ] as const
            ).map(([valor, rotulo]) => (
              <button
                key={valor}
                type="button"
                role="radio"
                aria-checked={alvo === valor}
                className={cx('chip', alvo === valor && 'is-sel')}
                onClick={() => setAlvo(valor)}
              >
                {rotulo}
              </button>
            ))}
          </div>
        </div>
        {alvo === 'falhas' ? (
          <div className="campo">
            <label htmlFor="dias-falhas">Nos últimos</label>
            <div className="entrada">
              <select
                id="dias-falhas"
                value={dias}
                onChange={(evento) => setDias(Number(evento.target.value))}
              >
                {[1, 7, 30, 90].map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? '1 dia' : `${n} dias`}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}
        {alvo === 'versao_antiga' ? (
          <p className="small muted">
            Versão atual do prompt: <code>{versaoAtual}</code>. Entram os imóveis ativos cuja
            análise vigente é de outra versão.
          </p>
        ) : null}
        {alvo === 'imoveis' ? (
          <div className="campo">
            <label htmlFor="ids-imoveis">Ids dos imóveis (até 90, um por linha)</label>
            <div className={cx('entrada', idsInvalidos.length > 0 && 'is-erro')}>
              <textarea
                id="ids-imoveis"
                value={ids}
                onChange={(evento) => setIds(evento.target.value)}
                placeholder="imv_01K…"
                aria-describedby="ids-ajuda"
              />
            </div>
            <span className={idsInvalidos.length > 0 ? 'erro' : 'ajuda'} id="ids-ajuda">
              {idsInvalidos.length > 0
                ? `Id inválido: ${idsInvalidos[0]}`
                : listaDeIds.length > 90
                  ? 'No máximo 90 imóveis por vez.'
                  : `${listaDeIds.length} ${listaDeIds.length === 1 ? 'imóvel' : 'imóveis'}`}
            </span>
          </div>
        ) : null}
        <div className="aviso a-atencao">
          <Icone nome="alerta" />
          <div>
            <strong>Cada análise nova custa IA (Batch API)</strong>
            As fichas seguem com a análise antiga até a nova ficar pronta. Na mesma versão do
            prompt, análise já concluída não é refeita.
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!pedido || rodando}
            onClick={() => setConfirmando(true)}
          >
            Reprocessar
          </button>
        </div>
      </div>

      <div className="int-bloco" style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
        <h3>
          Andamento
          {rodando ? (
            <span className="estado ok">Enfileirando</span>
          ) : erro ? (
            <span className="estado erro">Parou</span>
          ) : enfileirados !== null ? (
            <span className="estado ok">Na fila</span>
          ) : (
            <span className="estado parado">Nada pedido</span>
          )}
        </h3>
        {enfileirados === null ? (
          <p className="small muted">
            Depois de pedir, as análises entram na fila e seguem nos lotes da Batch API (a cada 30
            min). O andamento de cada lote fica em Fila e lotes.
          </p>
        ) : (
          <>
            <p className="small" role="status">
              {enfileirados === 1
                ? '1 imóvel entrou na fila de análise'
                : `${enfileirados} imóveis entraram na fila de análise`}
              {rodando ? '…' : '.'}
            </p>
            {erro ? (
              <div className="aviso a-risco" role="alert">
                <Icone nome="alerta" />
                <div>
                  <strong>A fila parou no meio</strong>
                  {erro} Pedir de novo não repete o que já entrou.
                </div>
              </div>
            ) : null}
            <Link
              className="btn btn-secondary btn-sm"
              href="/interno/fila"
              style={{ justifySelf: 'start' }}
            >
              Ver Fila e lotes
            </Link>
          </>
        )}
      </div>

      <Dialog open={confirmando} onOpenChange={setConfirmando}>
        <DialogContent showCloseButton={false} className="app dialogo gap-0 border-0 p-6">
          <DialogTitle className="text-[20px] font-semibold">Reprocessar as análises?</DialogTitle>
          <DialogDescription className="small muted" style={{ marginTop: 8 }}>
            Entram na fila os {descricao}. Cada análise nova custa IA.
          </DialogDescription>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setConfirmando(false)}
            >
              Cancelar
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={reprocessar}>
              Reprocessar
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** "Tentar de novo" de uma análise que falhou (Fila e lotes; só fundador). */
export function TentarDeNovo({ imovelId }: { imovelId: string }) {
  const router = useRouter()
  const [estado, setEstado] = useState<'parado' | 'enviando' | 'feito' | 'erro'>('parado')
  const [erro, setErro] = useState('')
  if (estado === 'feito') return <span className="estado ok">Na fila</span>
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        disabled={estado === 'enviando'}
        onClick={async () => {
          setEstado('enviando')
          const resposta = await chamarPainel<ResultadoDoReprocessar>(
            '/api/interno/reprocessar',
            'POST',
            { alvo: 'imoveis', imovelIds: [imovelId] },
          )
          if (resposta.ok) {
            setEstado('feito')
            router.refresh()
          } else {
            setErro(resposta.erro)
            setEstado('erro')
          }
        }}
      >
        Tentar de novo
      </button>
      {estado === 'erro' ? (
        <span
          className="caption"
          style={{ color: 'var(--color-danger-text)', display: 'block' }}
          role="alert"
        >
          {erro}
        </span>
      ) : null}
    </>
  )
}
