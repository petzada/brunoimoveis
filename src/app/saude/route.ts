// `/saude` da web (operacao.md §3): D1, R2, filas e a última coleta de cada fonte. Público, sem PII.
import { respostaDeSaude } from '@shared/db/saude'
import { ambiente } from '@/lib/ambiente'

export const dynamic = 'force-dynamic'

export async function GET() {
  return respostaDeSaude(ambiente())
}
