// GET /api/imoveis/:id/documentos: documentos do catálogo que a análise leu (aba Documentos da ficha).
import { comUsuario } from '@/lib/sessao'
import type { ContextoComId } from '@/componentes/app/servidor/http'
import { documentosRota } from '@/componentes/app/servidor/rotas'

export const GET = comUsuario<ContextoComId>(documentosRota)
