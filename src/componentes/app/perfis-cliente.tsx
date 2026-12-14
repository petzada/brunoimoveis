'use client'
// Partes interativas de /perfis e /perfis/[id] (mockup aprovado fatia5 › Perfis): usar um perfil no
// feed, as "mais preferências" (tipos, ocupado, reforma, margem ou rendimento) e apagar o perfil.
// Falam com `PUT` e `DELETE /api/perfis/:id`; o dinheiro, o objetivo e o lugar continuam no /comecar.
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { TipoImovel } from '@shared/contratos/dominio'
import type { NivelReforma } from '@shared/contratos/regras'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/componentes/ui/dialog'
import { cx } from './classes'
import { COOKIE_PERFIL, gravarCookie } from './constantes'
import { Icone } from './icone'
import type { EntradaPerfil } from './perfil-entrada'
import type { PerfilNaTela } from './servidor/perfis'

async function lerErro(resposta: Response, padrao: string): Promise<string> {
  const corpo = (await resposta.json().catch(() => ({}))) as { erro?: string }
  return corpo.erro ?? padrao
}

function mensagemDeFalha(e: unknown): string {
  return e instanceof Error && e.message !== 'Failed to fetch'
    ? `${e.message} Tente de novo.`
    : 'Parece que a conexão caiu. Tente de novo.'
}

/** "Usar no feed": grava o perfil ativo e abre o feed com ele. */
export function UsarNoFeed({ perfilId }: { perfilId: string }) {
  const router = useRouter()
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      onClick={() => {
        gravarCookie(COOKIE_PERFIL, perfilId)
        router.push(`/inicio?perfil=${perfilId}`)
      }}
    >
      Usar no feed
    </button>
  )
}

/** Tipos que a pessoa escolhe (o contrato não tem "sobrado": casa cobre os dois). */
const TIPOS_DA_TELA: { valor: TipoImovel; rotulo: string }[] = [
  { valor: 'apartamento', rotulo: 'Apartamento' },
  { valor: 'casa', rotulo: 'Casa' },
  { valor: 'terreno', rotulo: 'Terreno' },
  { valor: 'comercial', rotulo: 'Comercial' },
  { valor: 'rural', rotulo: 'Rural' },
]

const NIVEIS: { valor: NivelReforma; rotulo: string }[] = [
  { valor: 'nenhuma', rotulo: 'Nenhuma' },
  { valor: 'leve', rotulo: 'Leve' },
  { valor: 'media', rotulo: 'Média' },
  { valor: 'pesada', rotulo: 'Pesada' },
]

/** A entrada completa do `PUT` a partir do perfil (o que a tela não mexe segue igual). */
export function entradaDoPerfil(perfil: PerfilNaTela): EntradaPerfil {
  return {
    nome: perfil.nome,
    objetivo: perfil.objetivo,
    dinheiroDisponivelCentavos: perfil.dinheiroDisponivelCentavos,
    financiamento: perfil.usaFinanciamento ? 'sim' : 'nao',
    rendaMensalCentavos: perfil.rendaMensalCentavos,
    fgtsCentavos: perfil.fgtsCentavos,
    bairros: perfil.cidades[0]?.bairros ?? [],
    tipos: perfil.tipos,
    aceitaOcupado: perfil.aceitaOcupado,
    aceitaReforma: perfil.aceitaReforma,
    margemAlvo: perfil.margemAlvo,
    yieldAlvo: perfil.yieldAlvo,
  }
}

function porcento(fracao: number): number {
  return Math.round(fracao * 100)
}

export function PreferenciasDoPerfil({
  perfil,
  textoOcupado,
  yieldPadrao,
}: {
  perfil: PerfilNaTela
  /** Ex.: "A desocupação entra no custo (R$ 10 mil e uns 6 meses)", das premissas atuais. */
  textoOcupado: string
  yieldPadrao: number
}) {
  const router = useRouter()
  const [tipos, setTipos] = useState<TipoImovel[]>(perfil.tipos)
  const [aceitaOcupado, setAceitaOcupado] = useState(perfil.aceitaOcupado)
  const [reforma, setReforma] = useState<NivelReforma>(perfil.aceitaReforma)
  const [margem, setMargem] = useState(porcento(perfil.margemAlvo))
  const [rendimento, setRendimento] = useState(porcento(perfil.yieldAlvo ?? yieldPadrao))
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const semTipo = tipos.length === 0

  function alternarTipo(tipo: TipoImovel) {
    setTipos((atuais) =>
      atuais.includes(tipo) ? atuais.filter((t) => t !== tipo) : [...atuais, tipo],
    )
  }

  async function salvar() {
    if (semTipo) return
    setSalvando(true)
    setErro(null)
    try {
      const entrada: EntradaPerfil = {
        ...entradaDoPerfil(perfil),
        tipos,
        aceitaOcupado,
        aceitaReforma: reforma,
        margemAlvo: margem / 100,
        ...(perfil.objetivo === 'alugar' ? { yieldAlvo: rendimento / 100 } : {}),
      }
      const resposta = await fetch(`/api/perfis/${perfil.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entrada),
      })
      if (!resposta.ok) throw new Error(await lerErro(resposta, 'Não conseguimos salvar.'))
      router.push('/perfis?salvo=1')
      router.refresh()
    } catch (e) {
      setErro(mensagemDeFalha(e))
      setSalvando(false)
    }
  }

  return (
    <>
      <div className="grupo-form">
        <h3>Mais preferências</h3>
        <p className="small" style={{ fontWeight: 600, marginTop: 4 }} id="tipos-do-perfil">
          Tipos de imóvel
        </p>
        <div className="grade-chips" role="group" aria-labelledby="tipos-do-perfil">
          {TIPOS_DA_TELA.map((t) => (
            <button
              key={t.valor}
              type="button"
              className={cx('chip', tipos.includes(t.valor) && 'is-sel')}
              aria-pressed={tipos.includes(t.valor)}
              onClick={() => alternarTipo(t.valor)}
            >
              {t.rotulo}
            </button>
          ))}
        </div>
        {semTipo ? (
          <p className="erro" role="alert">
            <Icone nome="alerta" />
            Escolha pelo menos um tipo.
          </p>
        ) : null}
        <div className="linha-ajuste">
          <div>
            <strong>Aceito imóvel ocupado</strong>
            <span>{textoOcupado}</span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={aceitaOcupado}
            aria-label="Aceito imóvel ocupado"
            className={cx('interruptor', aceitaOcupado && 'is-on')}
            onClick={() => setAceitaOcupado(!aceitaOcupado)}
          />
        </div>
        <p className="small" style={{ fontWeight: 600, marginTop: 4 }} id="reforma-do-perfil">
          Reforma que topo fazer
        </p>
        <div className="niveis" role="radiogroup" aria-labelledby="reforma-do-perfil">
          {NIVEIS.map((n) => (
            <button
              key={n.valor}
              type="button"
              role="radio"
              aria-checked={reforma === n.valor}
              className={cx('chip', reforma === n.valor && 'is-sel')}
              onClick={() => setReforma(n.valor)}
            >
              {n.rotulo}
            </button>
          ))}
        </div>
        {perfil.objetivo === 'revender' ? (
          <Regua
            titulo="Margem que eu quero"
            texto="Usada no lance máximo de cada ficha"
            valor={margem}
            minimo={5}
            maximo={50}
            aoMudar={setMargem}
          />
        ) : null}
        {perfil.objetivo === 'alugar' ? (
          <Regua
            titulo="Rendimento que eu quero"
            texto="Aluguel líquido por ano sobre o custo total; usado no lance máximo"
            valor={rendimento}
            minimo={2}
            maximo={15}
            aoMudar={setRendimento}
          />
        ) : null}
      </div>
      {erro ? (
        <p className="erro" role="alert">
          <Icone nome="alerta" />
          {erro}
        </p>
      ) : null}
      <div className="rodape-fixo">
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={semTipo || salvando}
          onClick={salvar}
        >
          {salvando ? 'Salvando…' : 'Salvar perfil'}
        </button>
      </div>
    </>
  )
}

function Regua({
  titulo,
  texto,
  valor,
  minimo,
  maximo,
  aoMudar,
}: {
  titulo: string
  texto: string
  valor: number
  minimo: number
  maximo: number
  aoMudar: (valor: number) => void
}) {
  return (
    <div className="regua-margem" style={{ marginTop: 12 }}>
      <div className="linha-ajuste" style={{ padding: 0 }}>
        <div>
          <strong>{titulo}</strong>
          <span>{texto}</span>
        </div>
        <span className="valor num" style={{ fontSize: 20 }} aria-hidden="true">
          {valor}%
        </span>
      </div>
      <input
        type="range"
        min={minimo}
        max={maximo}
        step={1}
        value={valor}
        aria-label={titulo}
        aria-valuetext={`${valor}%`}
        onChange={(e) => aoMudar(Number(e.target.value))}
      />
      <div className="marcas" aria-hidden="true">
        <span>{minimo}%</span>
        <span>{maximo}%</span>
      </div>
    </div>
  )
}

/** Botão de lixeira do topo e o diálogo "Apagar o perfil?". O último perfil não pode ser apagado. */
export function ApagarPerfil({
  perfilId,
  nome,
  unico,
}: {
  perfilId: string
  nome: string
  unico: boolean
}) {
  const router = useRouter()
  const [aberto, setAberto] = useState(false)
  const [apagando, setApagando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function apagar() {
    setApagando(true)
    setErro(null)
    try {
      const resposta = await fetch(`/api/perfis/${perfilId}`, { method: 'DELETE' })
      if (!resposta.ok) throw new Error(await lerErro(resposta, 'Não conseguimos apagar.'))
      router.push('/perfis')
      router.refresh()
    } catch (e) {
      setErro(mensagemDeFalha(e))
      setApagando(false)
    }
  }

  return (
    <Dialog open={aberto} onOpenChange={setAberto}>
      <button
        type="button"
        className="redondo cinza"
        aria-label={`Apagar o perfil ${nome}`}
        onClick={() => setAberto(true)}
      >
        <Icone nome="lixo" />
      </button>
      <DialogContent showCloseButton={false} className="app dialogo gap-0 border-0 p-6">
        <DialogTitle className="text-[20px] font-semibold">
          {unico ? 'Este é o seu único perfil' : `Apagar o perfil "${nome}"?`}
        </DialogTitle>
        <DialogDescription className="small muted" style={{ marginTop: 8 }}>
          {unico
            ? 'O feed precisa de um perfil. Edite este em vez de apagar, ou crie outro antes.'
            : 'Os resultados dele somem do feed. Seus favoritos e ajustes nos imóveis continuam. Não dá para desfazer.'}
        </DialogDescription>
        {erro ? (
          <p className="erro" role="alert" style={{ marginTop: 12 }}>
            <Icone nome="alerta" />
            {erro}
          </p>
        ) : null}
        <div style={{ display: 'grid', gap: 8, marginTop: 20 }}>
          {unico ? null : (
            <button
              type="button"
              className="btn btn-danger btn-block"
              disabled={apagando}
              onClick={apagar}
            >
              {apagando ? 'Apagando…' : 'Apagar perfil'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => setAberto(false)}
          >
            {unico ? 'Entendi' : 'Cancelar'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
