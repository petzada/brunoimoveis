'use client'
// Barra "quanto você tem / para / onde" do topo da landing (estilo Brickwise). No beta fechado ela
// não abre o feed: leva à lista de espera com o valor que a pessoa digitou no título.
import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import { lerReais, reais } from './formatos'
import {
  irParaLista,
  OBJETIVOS,
  REGIOES,
  useSimulacao,
  VALOR_INICIAL,
  VALOR_MAXIMO,
} from './simulacao'
import s from './site.module.css'

function erroDoValor(valor: number | null): string | null {
  if (valor === null || valor <= 0) return 'Digite um valor acima de zero'
  if (valor > VALOR_MAXIMO) return 'Por enquanto calculamos até R$ 2 milhões'
  return null
}

export function BarraConta() {
  const { confirmar } = useSimulacao()
  const id = useId()
  const [texto, setTexto] = useState(reais(VALOR_INICIAL))
  const [erro, setErro] = useState<string | null>(null)

  function digitar(evento: React.ChangeEvent<HTMLInputElement>) {
    const valor = lerReais(evento.target.value)
    setTexto(valor === null ? '' : reais(valor))
    if (erro) setErro(erroDoValor(valor))
  }

  function enviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const valor = lerReais(texto)
    const problema = erroDoValor(valor)
    setErro(problema)
    if (problema || valor === null) return
    confirmar(valor)
    irParaLista()
  }

  return (
    <form className={s.barra} onSubmit={enviar} aria-label="Ver o que cabe no seu bolso" noValidate>
      <div className={s.barraCampo}>
        <label htmlFor={`${id}-valor`}>Quanto você tem</label>
        <div className={s.barraValor}>
          <input
            id={`${id}-valor`}
            inputMode="numeric"
            autoComplete="off"
            value={texto}
            onChange={digitar}
            placeholder="R$ 50.000"
            aria-invalid={erro ? true : undefined}
            aria-describedby={erro ? `${id}-erro` : undefined}
          />
        </div>
        {erro ? (
          <span id={`${id}-erro`} className={s.barraErro} role="alert">
            {erro}
          </span>
        ) : null}
      </div>
      <div className={s.barraCampo}>
        <label htmlFor={`${id}-objetivo`}>Para</label>
        <div className={s.barraValor}>
          <select id={`${id}-objetivo`} defaultValue="revenda">
            {OBJETIVOS.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.rotulo}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden strokeWidth={1.75} />
        </div>
      </div>
      <div className={`${s.barraCampo} ${s.barraOnde}`}>
        <label htmlFor={`${id}-onde`}>Onde</label>
        <div className={s.barraValor}>
          <select id={`${id}-onde`} defaultValue="toda">
            {REGIOES.map((r) => (
              <option key={r.valor} value={r.valor}>
                {r.rotulo}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden strokeWidth={1.75} />
        </div>
      </div>
      <button type="submit" className={`${s.btn} ${s.btnPrimario} ${s.btnBloco}`}>
        Ver o que cabe
      </button>
    </form>
  )
}
