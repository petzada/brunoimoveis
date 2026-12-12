// GET/PUT/DELETE /api/conta (contratos.md §7): dados, preferências de alerta e apagar a conta (LGPD).
import { comUsuario } from '@/lib/sessao'
import {
  apagarContaRota,
  atualizarContaRota,
  obterContaRota,
} from '@/componentes/app/servidor/conta'

export const GET = comUsuario(obterContaRota)
export const PUT = comUsuario(atualizarContaRota)
export const DELETE = comUsuario(apagarContaRota)
