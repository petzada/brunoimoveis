// GET/POST/DELETE /api/favoritos (contratos.md §7, F10): lista, favorita e tira dos favoritos.
import { comUsuario } from '@/lib/sessao'
import {
  desfavoritarRota,
  favoritarRota,
  listarFavoritosRota,
} from '@/componentes/app/servidor/favoritos'

export const GET = comUsuario(listarFavoritosRota)
export const POST = comUsuario(favoritarRota)
export const DELETE = comUsuario(desfavoritarRota)
