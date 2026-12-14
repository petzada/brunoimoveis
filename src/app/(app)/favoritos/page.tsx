// Favoritos (F10; mockup aprovado docs/telas/fatia4-pergunte-upload-comparar.html, F1 a F3): os
// imóveis salvos como cards do feed (números do perfil ativo) e o que mudou desde que a pessoa
// salvou. Marcar de 2 a 4 abre a comparação. Encerrados ficam no fim, em cinza, fora da comparação.
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { CardImovel } from '@/componentes/app/card-imovel'
import { ListaDeFavoritos } from '@/componentes/app/favoritos-cliente'
import { dataCompleta, inteiro } from '@/componentes/app/formato'
import { Icone } from '@/componentes/app/icone'
import { LugarDaFoto, NavegacaoInferior, TopoDoApp } from '@/componentes/app/pecas'
import { carregarFavoritos, type FavoritoNaTela } from '@/componentes/app/servidor/favoritos-tela'
import { contextoDaPagina } from '@/componentes/app/servidor/pagina'

export const metadata = { title: 'Favoritos' }
export const dynamic = 'force-dynamic'

function Mudancas({ item }: { item: FavoritoNaTela }) {
  if (item.mudancas.length === 0) return null
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      {item.mudancas.map((m) => (
        <span
          key={m.tipo}
          className="mudou"
          style={
            m.tipo === 'preco_caiu' || m.tipo === 'voltou'
              ? { background: 'var(--color-cabe-bg)', color: 'var(--color-cabe-text)' }
              : { background: 'var(--color-fill-1)' }
          }
        >
          <Icone nome={m.tipo === 'preco_caiu' || m.tipo === 'voltou' ? 'check' : 'relogio'} />
          {m.texto}
        </span>
      ))}
    </div>
  )
}

function CardEncerradoOuSemConta({ item, perfilId }: { item: FavoritoNaTela; perfilId: string }) {
  const local = [item.bairro, item.cidade].filter(Boolean).join(', ')
  return (
    <Link
      className="card imovel"
      href={`/imovel/${item.imovelId}?perfil=${perfilId}`}
      data-testid="card-imovel"
    >
      <LugarDaFoto
        bairro={item.bairro}
        semCoordenada={item.semCoordenada}
        encerrado={item.encerrado}
      >
        <div className="sobre-foto">
          <span className="selo selo-sm s-neutro">
            <Icone nome={item.encerrado ? 'x' : 'relogio'} />
            {item.encerrado ? 'Encerrado' : 'Calculando'}
          </span>
        </div>
      </LugarDaFoto>
      <div className="imovel-corpo">
        <div className="imovel-preco">
          <span className="muted">
            {item.encerrado
              ? item.encerradoEm
                ? `encerrado ${dataCompleta(item.encerradoEm)}`
                : 'encerrado'
              : 'Ainda calculando para este perfil'}
          </span>
        </div>
        <p className="imovel-titulo">{item.titulo}</p>
        <p className="imovel-local">
          <Icone nome="pin" />
          {local}
        </p>
      </div>
    </Link>
  )
}

export default async function Favoritos() {
  const { sessao, perfis } = await contextoDaPagina('/favoritos')
  if (!perfis) redirect('/comecar')
  const perfil = perfis.ativo
  const dados = await carregarFavoritos(sessao, perfil)
  const vazio = dados.itens.length === 0

  return (
    <>
      <div className="so-desktop" style={{ display: 'contents' }}>
        <TopoDoApp titulo="Favoritos" atual="/favoritos" />
      </div>
      <div className="so-celular" style={{ display: 'contents' }}>
        <header className="topo" style={{ position: 'static' }}>
          <span className="titulo-tela" style={{ fontSize: 22, fontWeight: 500 }}>
            Favoritos
          </span>
          {!vazio ? (
            <span className="caption muted">
              {inteiro(dados.total)} {dados.total === 1 ? 'salvo' : 'salvos'}
            </span>
          ) : null}
        </header>
      </div>
      <main className="pad coluna-estreita flex-1" id="conteudo" style={{ paddingTop: 0 }}>
        <h1 className="sr-only">Favoritos</h1>
        {vazio ? (
          <div
            className="centro"
            style={{ display: 'grid', gap: 12, justifyItems: 'center', marginTop: 96 }}
          >
            <div className="vazio-ilu">
              <Icone nome="coracao" />
            </div>
            <h2 style={{ fontSize: 22 }}>Nenhum favorito ainda</h2>
            <p className="small muted" style={{ maxWidth: 280 }}>
              Toque no coração de um imóvel para salvar. Avisamos se o preço cair, se for para o 2º
              leilão ou se encerrar.
            </p>
            <Link className="btn btn-primary" href={`/inicio?perfil=${perfil.id}`}>
              {dados.cabemNoPerfil > 0
                ? `Ver os ${inteiro(dados.cabemNoPerfil)} que cabem`
                : 'Ver os imóveis'}
            </Link>
          </div>
        ) : (
          <>
            {dados.itens.filter((i) => !i.encerrado).length >= 2 ? (
              <div className="aviso a-neutro">
                <Icone nome="colunas" />
                <div>Marque de 2 a 4 para comparar.</div>
              </div>
            ) : null}
            {dados.limite !== null ? (
              <p className="caption muted">
                {inteiro(dados.total)} de {inteiro(dados.limite)} favoritos do seu plano
              </p>
            ) : null}
            <ListaDeFavoritos
              perfilId={perfil.id}
              itens={dados.itens.map((item) => ({
                imovelId: item.imovelId,
                titulo: item.titulo,
                encerrado: item.encerrado,
                conteudo: (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {item.card ? (
                      <CardImovel card={item.card} perfilId={perfil.id} />
                    ) : (
                      <CardEncerradoOuSemConta item={item} perfilId={perfil.id} />
                    )}
                    <Mudancas item={item} />
                  </div>
                ),
              }))}
            />
          </>
        )}
      </main>
      <NavegacaoInferior atual="/favoritos" />
    </>
  )
}
