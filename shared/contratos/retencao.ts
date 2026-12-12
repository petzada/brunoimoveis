// Prazos de retenção (operacao.md §4, LGPD; preparo da fatia 5, pedido #82). A manutenção diária
// (03:00, frente H) apaga o que venceu pelas consultas de `shared/db/manutencao.ts`. O upload (90 dias)
// fica em `./upload` (`DIAS_DE_RETENCAO_DO_UPLOAD`). Fonte única: mudar aqui é tarefa serial.

/** PDFs coletados: enquanto o imóvel estiver ativo + 1 ano (contado do último dia em que foi visto). */
export const DIAS_DE_RETENCAO_DO_PDF_COLETADO = 365
/** Fotos: 90 dias depois do fim do leilão (a última data de leilão do imóvel). */
export const DIAS_DE_RETENCAO_DA_FOTO = 90
/** Objetos do R2 apagados por execução da manutenção (a rotina tem 5 min de CPU). */
export const MAXIMO_DE_ITENS_POR_MANUTENCAO = 200
