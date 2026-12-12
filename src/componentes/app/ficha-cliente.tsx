'use client'
// Ajustes do usuário na ficha (mockup "Custos · seu ajuste + desfazer"): folha de baixo para a
// reforma, o lance e o valor de mercado; "Desfazer" por item e "Voltar ao padrão". Cada ação troca o
// conjunto inteiro de ajustes (PUT /api/imoveis/:id/ajustes) e recarrega a ficha do servidor.
import { cx } from './classes'
import { useRouter } from 'next/navigation'
import { useId, useState, useTransition } from 'react'
import type { AjustesUsuario } from '@shared/contratos/regras'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/componentes/ui/sheet'
import { lerReais, moeda, reaisParaCampo } from './formato'
import { Icone } from './icone'

type Nivel = 'nenhuma' | 'leve' | 'media' | 'pesada'

interface Contexto {
  imovelId: string
  perfilId: string
  ajustes: AjustesUsuario
}

function useSalvar({ imovelId, perfilId }: Contexto) {
  const router = useRouter()
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [, iniciar] = useTransition()

  async function salvar(ajustes: AjustesUsuario): Promise<boolean> {
    setSalvando(true)
    setErro(null)
    try {
      const resposta = await fetch(`/api/imoveis/${imovelId}/ajustes?perfil=${perfilId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ajustes }),
      })
      if (!resposta.ok) {
        const corpo = (await resposta.json().catch(() => ({}))) as { erro?: string }
        setErro(corpo.erro ?? 'Não conseguimos recalcular. Tente de novo.')
        return false
      }
      iniciar(() => router.refresh())
      return true
    } catch {
      setErro('Parece que a conexão caiu. Tente de novo.')
      return false
    } finally {
      setSalvando(false)
    }
  }
  return { salvar, salvando, erro }
}

function sem(ajustes: AjustesUsuario, chave: keyof AjustesUsuario): AjustesUsuario {
  const { [chave]: _removido, ...resto } = ajustes
  return resto
}

const NIVEIS: { valor: Nivel; rotulo: string; texto: string }[] = [
  { valor: 'nenhuma', rotulo: 'Nenhuma', texto: 'O imóvel está pronto para usar' },
  { valor: 'leve', rotulo: 'Leve', texto: 'pintura e piso' },
  { valor: 'media', rotulo: 'Média', texto: 'padrão' },
  { valor: 'pesada', rotulo: 'Pesada', texto: 'elétrica e hidráulica' },
]

export function AjustarReforma({
  contexto,
  porM2,
  padrao,
}: {
  contexto: Contexto
  porM2: Record<'leve' | 'media' | 'pesada', number>
  padrao: 'leve' | 'media' | 'pesada'
}) {
  const [aberta, setAberta] = useState(false)
  const atual: Nivel = contexto.ajustes.nivelReforma ?? padrao
  const [escolha, setEscolha] = useState<Nivel>(atual)
  const { salvar, salvando, erro } = useSalvar(contexto)

  return (
    <Sheet
      open={aberta}
      onOpenChange={(abrir) => {
        setAberta(abrir)
        if (abrir) setEscolha(atual)
      }}
    >
      <button type="button" className="botao-link caption" onClick={() => setAberta(true)}>
        Ajustar
      </button>
      <SheetContent side="bottom" className="app folha mx-auto w-full max-w-[560px] gap-0 border-0">
        <SheetTitle className="mb-1 text-[17px] font-semibold">Ajustar reforma</SheetTitle>
        <SheetDescription className="caption muted mb-3">
          Vale só para você e só para este imóvel.
        </SheetDescription>
        <div role="radiogroup" aria-label="Nível de reforma">
          {NIVEIS.map((nivel) => (
            <button
              key={nivel.valor}
              type="button"
              role="radio"
              aria-checked={escolha === nivel.valor}
              className={cx('opcao', escolha === nivel.valor && 'is-sel')}
              onClick={() => setEscolha(nivel.valor)}
            >
              <div className="opcao-texto">
                <strong>
                  {nivel.rotulo}
                  {nivel.valor === padrao ? ' (padrão)' : ''}
                </strong>
                <span>
                  {nivel.valor === 'nenhuma'
                    ? nivel.texto
                    : `${moeda(porM2[nivel.valor])}/m² · ${nivel.texto}`}
                </span>
              </div>
              <i className="radio" aria-hidden="true" />
            </button>
          ))}
        </div>
        {erro && (
          <p className="erro mt-2" role="alert">
            {erro}
          </p>
        )}
        <button
          type="button"
          className={cx('btn btn-primary btn-block', salvando && 'is-loading')}
          style={{ marginTop: 16 }}
          disabled={salvando}
          aria-busy={salvando}
          onClick={async () => {
            const novos =
              escolha === padrao
                ? sem(contexto.ajustes, 'nivelReforma')
                : { ...contexto.ajustes, nivelReforma: escolha }
            if (await salvar(novos)) setAberta(false)
          }}
        >
          Recalcular
        </button>
      </SheetContent>
    </Sheet>
  )
}

export function AjustarValor({
  contexto,
  chave,
  titulo,
  explicacao,
  atualCentavos,
  rotuloDoBotao = 'Ajustar',
}: {
  contexto: Contexto
  chave: 'lanceCentavos' | 'valorMercadoCentavos'
  titulo: string
  explicacao: string
  atualCentavos: number | null
  rotuloDoBotao?: string
}) {
  const [aberta, setAberta] = useState(false)
  const [texto, setTexto] = useState('')
  const [tocou, setTocou] = useState(false)
  const { salvar, salvando, erro } = useSalvar(contexto)
  const id = useId()
  const centavos = lerReais(texto)
  const invalido = !centavos || centavos <= 0 ? 'Digite um valor acima de zero' : null

  return (
    <Sheet
      open={aberta}
      onOpenChange={(abrir) => {
        setAberta(abrir)
        if (abrir) {
          setTexto(atualCentavos ? reaisParaCampo(atualCentavos) : '')
          setTocou(false)
        }
      }}
    >
      <button type="button" className="botao-link caption" onClick={() => setAberta(true)}>
        {rotuloDoBotao}
      </button>
      <SheetContent side="bottom" className="app folha mx-auto w-full max-w-[560px] gap-0 border-0">
        <SheetTitle className="mb-1 text-[17px] font-semibold">{titulo}</SheetTitle>
        <SheetDescription className="caption muted mb-3">{explicacao}</SheetDescription>
        <form
          className="campo"
          onSubmit={async (evento) => {
            evento.preventDefault()
            setTocou(true)
            if (invalido || !centavos) return
            if (await salvar({ ...contexto.ajustes, [chave]: centavos })) setAberta(false)
          }}
        >
          <label htmlFor={id} className="sr-only">
            {titulo}
          </label>
          <div className={cx('entrada entrada-grande', tocou && invalido && 'is-erro')}>
            <span className="pref">R$</span>
            <input
              id={id}
              inputMode="numeric"
              autoComplete="off"
              value={texto}
              aria-invalid={tocou && !!invalido}
              onChange={(evento) => {
                const digitos = evento.target.value.replace(/\D/g, '').slice(0, 10)
                setTexto(digitos ? reaisParaCampo(Number(digitos) * 100) : '')
              }}
            />
          </div>
          {tocou && invalido && (
            <span className="erro" role="alert">
              <Icone nome="alerta" pequeno />
              {invalido}
            </span>
          )}
          {erro && (
            <span className="erro" role="alert">
              {erro}
            </span>
          )}
          <button
            type="submit"
            className={cx('btn btn-primary btn-block', salvando && 'is-loading')}
            style={{ marginTop: 16 }}
            disabled={salvando}
            aria-busy={salvando}
          >
            Recalcular
          </button>
        </form>
      </SheetContent>
    </Sheet>
  )
}

export function Desfazer({ contexto, chave }: { contexto: Contexto; chave: keyof AjustesUsuario }) {
  const { salvar, salvando, erro } = useSalvar(contexto)
  return (
    <>
      <button
        type="button"
        className="botao-link caption"
        disabled={salvando}
        aria-busy={salvando}
        onClick={() => salvar(sem(contexto.ajustes, chave))}
      >
        Desfazer
      </button>
      {erro && (
        <span className="erro" role="alert">
          {erro}
        </span>
      )}
    </>
  )
}

export function VoltarAoPadrao({ contexto }: { contexto: Contexto }) {
  const { salvar, salvando, erro } = useSalvar(contexto)
  return (
    <>
      <button
        type="button"
        className="botao-link"
        disabled={salvando}
        aria-busy={salvando}
        onClick={() => salvar({})}
      >
        Voltar ao padrão
      </button>
      {erro && (
        <span className="erro" role="alert">
          {' '}
          {erro}
        </span>
      )}
    </>
  )
}
