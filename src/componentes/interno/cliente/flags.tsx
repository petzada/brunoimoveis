'use client'
// Flags (mockup fatia5 › Flags · fundador): ligam e desligam partes do sistema na hora. As que mudam o
// acesso ou mandam dado para fora pedem confirmação antes (ex.: "Desligar trava_convite?").
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import type { ChaveFlag } from '@shared/contratos/flags'
import { cx } from '@/componentes/app/classes'
import { Icone } from '@/componentes/app/icone'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/componentes/ui/dialog'
import { chamarPainel } from './api'

export interface FlagDaTela {
  chave: ChaveFlag
  ligada: boolean
  /** Só para alguns usuários (escopo). */
  usuariosNoEscopo: number
  /** "Fundador · 12/12 14h05" (ou null se nunca mudou). */
  mudadaPor: string | null
}

const NOME_DA_FONTE: Record<string, string> = {
  caixa: 'Caixa',
  mega: 'Mega Leilões',
  frazao: 'Frazão Leilões',
}

function descricao(chave: ChaveFlag): string {
  if (chave === 'beta_fechado') return 'Todo usuário com o plano Investidor; cobrança desligada'
  if (chave === 'trava_convite') return 'Só entra quem foi convidado'
  if (chave === 'jev_verificador') return 'Conferência dos campos categóricos pelo Jev'
  if (chave === 'whatsapp_alertas') return 'M1 · ainda sem provedor configurado'
  if (chave === 'transcricao_llm')
    return 'Páginas escaneadas transcritas pelo Claude Haiku. A imagem vai sem máscara (pedido #52)'
  const coletor = /^coletor_(.+)$/.exec(chave)
  if (coletor) return `Coleta diária de ${NOME_DA_FONTE[coletor[1]!] ?? coletor[1]}`
  const fotos = /^fotos_so_link_(.+)$/.exec(chave)
  if (fotos)
    return `Fotos de ${NOME_DA_FONTE[fotos[1]!] ?? fotos[1]} só com link para o site oficial (não copiamos a imagem)`
  return ''
}

/** Mudanças que pedem confirmação, com o que acontece. */
function confirmacao(chave: ChaveFlag, ligar: boolean, naLista: number): string | null {
  if (chave === 'trava_convite' && !ligar) {
    const lista =
      naLista === 0
        ? 'Ninguém está esperando na lista agora.'
        : naLista === 1
          ? 'A pessoa que espera na lista não é avisada.'
          : `As ${naLista} pessoas que esperam na lista não são avisadas.`
    return `Qualquer pessoa com o link poderá criar conta. ${lista}`
  }
  if (chave === 'beta_fechado' && !ligar)
    return 'Os planos e a cobrança passam a valer para todos. Só desligue com o pagamento pronto (M1).'
  if (chave === 'transcricao_llm' && ligar)
    return 'A imagem da página escaneada vai para a API do Claude sem a máscara de nome e CPF. O pedido #52 ainda espera a decisão do fundador.'
  if (chave.startsWith('coletor_') && ligar)
    return 'Religue só depois de conferir o site manualmente: se a fonte voltar a bloquear (403, captcha), a coleta para de novo.'
  return null
}

export function ListaDeFlags({ flags, naLista }: { flags: FlagDaTela[]; naLista: number }) {
  const router = useRouter()
  const [estado, setEstado] = useState<Record<string, boolean>>(
    Object.fromEntries(flags.map((flag) => [flag.chave, flag.ligada])),
  )
  const [pedido, setPedido] = useState<{ chave: ChaveFlag; ligar: boolean; texto: string } | null>(
    null,
  )
  const [mudando, setMudando] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)

  async function gravar(chave: ChaveFlag, ligar: boolean) {
    setPedido(null)
    setMudando(chave)
    setErro(null)
    const resposta = await chamarPainel(`/api/interno/flags/${chave}`, 'PUT', { ligada: ligar })
    setMudando(null)
    if (!resposta.ok) {
      setErro(`${chave}: ${resposta.erro}`)
      return
    }
    setEstado((atual) => ({ ...atual, [chave]: ligar }))
    router.refresh()
  }

  function alternar(chave: ChaveFlag) {
    const ligar = !estado[chave]
    const texto = confirmacao(chave, ligar, naLista)
    if (texto) setPedido({ chave, ligar, texto })
    else void gravar(chave, ligar)
  }

  return (
    <div className="int-bloco" style={{ display: 'grid', gap: 4 }}>
      {erro ? (
        <div className="aviso a-risco" role="alert" style={{ marginBottom: 8 }}>
          <Icone nome="alerta" />
          <div>{erro}</div>
        </div>
      ) : null}
      {flags.map((flag) => {
        const ligada = estado[flag.chave] ?? false
        const desativada = flag.chave === 'whatsapp_alertas' && !ligada
        return (
          <div className="linha-ajuste" key={flag.chave}>
            <div>
              <strong>
                <code>{flag.chave}</code>
              </strong>
              <span>
                {descricao(flag.chave)}
                {flag.usuariosNoEscopo > 0
                  ? ` · só para ${flag.usuariosNoEscopo} ${flag.usuariosNoEscopo === 1 ? 'usuário' : 'usuários'}`
                  : ''}
                {flag.mudadaPor ? ` · ${flag.mudadaPor}` : ''}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={ligada}
              aria-label={flag.chave}
              disabled={desativada || mudando === flag.chave}
              className={cx(
                'interruptor',
                ligada && 'is-on',
                (desativada || mudando === flag.chave) && 'is-disabled',
              )}
              onClick={() => alternar(flag.chave)}
            />
          </div>
        )
      })}
      <Dialog open={pedido !== null} onOpenChange={(aberto) => !aberto && setPedido(null)}>
        <DialogContent showCloseButton={false} className="app dialogo gap-0 border-0 p-6">
          <DialogTitle className="text-[20px] font-semibold">
            {pedido?.ligar ? 'Ligar' : 'Desligar'} <code>{pedido?.chave}</code>?
          </DialogTitle>
          <DialogDescription className="small muted" style={{ marginTop: 8 }}>
            {pedido?.texto}
          </DialogDescription>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 16 }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPedido(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className={cx('btn btn-sm', pedido?.ligar ? 'btn-primary' : 'btn-danger')}
              onClick={() => pedido && gravar(pedido.chave, pedido.ligar)}
            >
              {pedido?.ligar ? 'Ligar' : 'Desligar'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
