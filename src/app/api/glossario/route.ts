// GET /api/glossario (contratos.md §7, público): termos publicados em ordem alfabética.
import { ambiente } from '@/lib/ambiente'
import { glossarioRota } from '@/componentes/app/servidor/glossario'

export async function GET(): Promise<Response> {
  return glossarioRota(ambiente().DB)
}
