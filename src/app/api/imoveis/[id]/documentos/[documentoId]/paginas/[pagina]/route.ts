// GET /api/imoveis/:id/documentos/:documentoId/paginas/:pagina: a página do documento com o texto
// mascarado (sem nome nem CPF) e os trechos citados. Só documento do catálogo ligado ao imóvel.
import { comUsuario } from '@/lib/sessao'
import { paginaRota, type ContextoDaPagina } from '@/componentes/app/servidor/rotas'

export const GET = comUsuario<ContextoDaPagina>(paginaRota)
