// Feed carregando (mockup "Carregando"): esqueleto do cabeçalho, das abas e de dois cards.
import { NavegacaoInferior, TopoDoApp } from '@/componentes/app/pecas'

export default function CarregandoFeed() {
  return (
    <>
      <TopoDoApp />
      <main
        className="dfeed pad"
        style={{ flex: 1 }}
        aria-busy="true"
        aria-label="Carregando o feed"
      >
        <div className="feed-cab">
          <div className="esq" style={{ height: 26, width: '80%', maxWidth: 420 }} />
          <div className="esq" style={{ height: 26, width: '55%', maxWidth: 300, marginTop: 8 }} />
          <div className="esq" style={{ height: 14, width: '70%', maxWidth: 360, marginTop: 12 }} />
        </div>
        <div className="esq" style={{ height: 48, borderRadius: 999 }} />
        <div className="abas" aria-hidden="true">
          <span className="aba is-sel">Cabe</span>
          <span className="aba">Apertado</span>
          <span className="aba">Não cabe</span>
        </div>
        <div className="lista">
          {[0, 1, 2].map((i) => (
            <div key={i} className="card" style={{ padding: 12 }}>
              <div className="esq" style={{ height: 168, borderRadius: 12 }} />
              <div className="esq" style={{ height: 18, width: '60%', marginTop: 14 }} />
              <div className="esq" style={{ height: 14, width: '45%', marginTop: 8 }} />
              <div className="esq" style={{ height: 12, width: '80%', marginTop: 14 }} />
            </div>
          ))}
        </div>
        <span className="sr-only" role="status">
          Carregando os imóveis
        </span>
      </main>
      <NavegacaoInferior />
    </>
  )
}
