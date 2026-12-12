// Ficha carregando: o lugar da foto e os blocos de números em esqueleto.
export default function CarregandoFicha() {
  return (
    <main className="dficha" style={{ flex: 1 }} aria-busy="true" aria-label="Carregando o imóvel">
      <div className="grid gap-5">
        <div className="esq" style={{ height: 300, borderRadius: 0 }} />
        <div className="pad">
          <div className="esq" style={{ height: 28, width: '70%' }} />
          <div className="esq" style={{ height: 14, width: '45%' }} />
          <div className="nums">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="esq" style={{ height: 72, borderRadius: 12 }} />
            ))}
          </div>
        </div>
      </div>
      <span className="sr-only" role="status">
        Carregando o imóvel
      </span>
    </main>
  )
}
