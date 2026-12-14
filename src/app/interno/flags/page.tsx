// Flags (mockup fatia5 › Flags): só o fundador vê e muda; o especialista vê o cadeado.
import { resumoDosConvites } from '@shared/db/painel'
import { listarFlags } from '@shared/flags'
import { diaEHora } from '@/componentes/app/formato'
import { ListaDeFlags } from '@/componentes/interno/cliente/flags'
import { nomesDosUsuarios } from '@/componentes/interno/servidor/telas'
import { SoFundador } from '@/componentes/interno/so-fundador'
import { exigirPapel } from '@/lib/sessao'

export const metadata = { title: 'Flags' }
export const dynamic = 'force-dynamic'

export default async function Flags() {
  const sessao = await exigirPapel('especialista', '/interno/flags')
  const cabecalho = (
    <div className="int-cab">
      <div>
        <h2>Flags</h2>
        <p>Ligam e desligam partes do sistema na hora.</p>
      </div>
    </div>
  )
  if (sessao.usuario.papel !== 'fundador') {
    return (
      <>
        {cabecalho}
        <SoFundador
          titulo="Só o fundador mexe nas flags"
          texto="Você vê o painel como especialista. Para ligar ou desligar algo (um coletor, por exemplo), peça ao fundador."
        />
      </>
    )
  }
  const d1 = sessao.ambiente.DB
  const [flags, convites] = await Promise.all([listarFlags(d1), resumoDosConvites(d1)])
  const nomes = await nomesDosUsuarios(
    d1,
    flags.map((flag) => flag.atualizadoPor),
  )
  return (
    <>
      {cabecalho}
      <ListaDeFlags
        naLista={convites.aguardando}
        flags={flags.map((flag) => ({
          chave: flag.chave,
          ligada: flag.ligada,
          usuariosNoEscopo: flag.escopo?.usuarioIds?.length ?? 0,
          mudadaPor:
            flag.atualizadoPor && flag.atualizadoEm
              ? `${nomes.get(flag.atualizadoPor) ?? 'Equipe'} · ${diaEHora(flag.atualizadoEm)}`
              : null,
        }))}
      />
    </>
  )
}
