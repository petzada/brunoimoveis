// Fotos da landing: fotos livres da Unsplash (Unsplash License; créditos em
// docs/telas/fotos/CREDITOS.md), as mesmas dos mockups aprovados, reduzidas para o tamanho em que
// aparecem (WebP leve, para o 4G fraco). São ilustração da proposta, não anúncios reais.
// Ficam aqui (import estático, servidas pelo Next em /_next/static) porque `public/` é serial.
import casaCard from './fotos/casa-telhado-card.webp'
import casaPalavra from './fotos/casa-telhado-palavra.webp'
import casaPin from './fotos/casa-telhado-pin.webp'
import mapaSp from './fotos/mapa-sp.svg'
import predioAltoPin from './fotos/predio-alto-pin.webp'
import predioLaranjaPin from './fotos/predio-laranja-pin.webp'
import predioTijoloMini from './fotos/predio-tijolo-mini.webp'
import predioTijoloPin from './fotos/predio-tijolo-pin.webp'
import predioVidroPin from './fotos/predio-vidro-pin.webp'
import ruaCasasPin from './fotos/rua-casas-pin.webp'
import sobradosMini from './fotos/sobrados-mini.webp'
import sobradosPin from './fotos/sobrados-pin.webp'

type Importada = string | { src: string }

/** URL da imagem importada (o Next dá um objeto; o Vite dos testes, o texto). */
function url(imagem: Importada): string {
  return typeof imagem === 'string' ? imagem : imagem.src
}

/** `background-image` pronto para o `style`. */
export function fundo(imagem: Importada): { backgroundImage: string } {
  return { backgroundImage: `url("${url(imagem)}")` }
}

export const FOTOS = {
  casaCard,
  casaPalavra,
  casaPin,
  mapaSp,
  predioAltoPin,
  predioLaranjaPin,
  predioTijoloMini,
  predioTijoloPin,
  predioVidroPin,
  ruaCasasPin,
  sobradosMini,
  sobradosPin,
} satisfies Record<string, Importada>
