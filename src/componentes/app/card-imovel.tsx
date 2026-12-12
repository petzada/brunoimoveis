// Card de imóvel do feed (mockup fatia1-feed-ficha › Lista): lugar da foto com o selo, "Precisa ter",
// retorno (ou quanto falta), título, bairro, características e o motivo do resultado (F5). O
// coração (favoritar) fica sobre a foto, à direita, como no mockup; é irmão do link, e não filho,
// porque botão dentro de link não é HTML válido.
import Link from 'next/link'
import type { CardDoFeed } from './servidor/feed'
import { BotaoFavorito } from './favoritar'
import { area, moedaCurta, porcentagem } from './formato'
import { Icone, type NomeDoIcone } from './icone'
import { LugarDaFoto, SeloResultado } from './pecas'

/** "margem 27%", "faltam R$ 12 mil"… (também no card do pino do mapa). */
export function complementoDoCard(card: CardDoFeed): string {
  if (card.analisePendente) return 'sem o edital'
  if (card.faltaCentavos) return `faltam ${moedaCurta(card.faltaCentavos)}`
  if (!card.retorno) return ''
  if (card.retorno.tipo === 'margem') return `margem ${porcentagem(card.retorno.valor)}`
  if (card.retorno.tipo === 'yield') return `retorno ${porcentagem(card.retorno.valor, 1)} ao ano`
  return `economia ${moedaCurta(card.retorno.valor)}`
}

/** Motivo com o tom do resultado: risco em vermelho, folga em verde, o resto neutro. */
function tomDoMotivo(card: CardDoFeed): { classe: string; icone: NomeDoIcone } {
  const codigo = card.motivo?.codigo ?? ''
  if (/ocupad|risco|onus|divida|preferencia/.test(codigo)) {
    return { classe: 'risco', icone: 'triangulo' }
  }
  if (card.resultado === 'cabe') return { classe: 'ok', icone: 'check' }
  if (card.resultado === 'apertado') return { classe: '', icone: 'alerta' }
  return { classe: '', icone: 'info' }
}

export function CardImovel({ card, perfilId }: { card: CardDoFeed; perfilId?: string }) {
  const href = `/imovel/${card.id}${perfilId ? `?perfil=${perfilId}` : ''}`
  const extra = complementoDoCard(card)
  const tom = tomDoMotivo(card)
  const local = [card.bairro, card.cidade].filter(Boolean).join(', ')
  return (
    <div className="card-com-acao">
      <Link className="card imovel" href={href} data-testid="card-imovel">
        <LugarDaFoto bairro={card.bairro} semCoordenada={card.semCoordenada}>
          <div className="sobre-foto">
            <SeloResultado resultado={card.analisePendente ? 'pendente' : card.resultado} pequeno />
          </div>
        </LugarDaFoto>
        <div className="imovel-corpo">
          <div className="imovel-preco">
            <strong className="num">
              {card.analisePendente ? 'Precisa ter cerca de ' : 'Precisa ter '}
              {moedaCurta(card.precisaTerCentavos)}
            </strong>
            {extra && <span>{extra}</span>}
          </div>
          <p className="imovel-titulo">{card.titulo}</p>
          <p className="imovel-local">
            <Icone nome="pin" />
            {local}
          </p>
          <div className="imovel-meta">
            {card.quartos ? (
              <span>
                <Icone nome="cama" />
                <span className="sr-only">Quartos: </span>
                {card.quartos}
              </span>
            ) : null}
            {card.vagas ? (
              <span>
                <Icone nome="carro" />
                <span className="sr-only">Vagas: </span>
                {card.vagas}
              </span>
            ) : null}
            {card.areaM2 ? <span>{area(card.areaM2)}</span> : null}
            <span style={{ marginLeft: 'auto' }}>{card.etapa}</span>
          </div>
          {card.analisePendente ? (
            <p className="imovel-motivo">
              <Icone nome="relogio" />
              Lendo o edital. O valor usa custos médios até terminar.
            </p>
          ) : card.motivo ? (
            <p className={`imovel-motivo ${tom.classe}`}>
              <Icone nome={tom.icone} />
              {card.motivo.texto}
            </p>
          ) : null}
          {card.semCoordenada && (
            <p className="imovel-motivo">
              <Icone nome="pin" />
              Sem o número exato do endereço; fica fora do mapa.
            </p>
          )}
        </div>
      </Link>
      <BotaoFavorito imovelId={card.id} inicial={card.favorito} className="favoritar-no-card" />
    </div>
  )
}
