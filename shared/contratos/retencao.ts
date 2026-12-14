// Prazos de retenção (operacao.md §4, LGPD; preparo da fatia 5, pedido #82). A manutenção diária
// (03:00, frente H) apaga o que venceu pelas consultas de `shared/db/manutencao.ts`. O upload (90 dias)
// fica em `./upload` (`DIAS_DE_RETENCAO_DO_UPLOAD`). Fonte única: mudar aqui é tarefa serial.

/** PDFs coletados: enquanto o imóvel estiver ativo + 1 ano (contado do último dia em que foi visto). */
export const DIAS_DE_RETENCAO_DO_PDF_COLETADO = 365
/** Fotos: 90 dias depois do fim do leilão (a última data de leilão do imóvel). */
export const DIAS_DE_RETENCAO_DA_FOTO = 90
/** Objetos do R2 apagados por execução da manutenção (a rotina tem 5 min de CPU). */
export const MAXIMO_DE_ITENS_POR_MANUTENCAO = 200

/**
 * Registros de acesso (`registro_acesso`: IP, data e hora de cada entrada) ficam 6 meses, o prazo do
 * Marco Civil da Internet (art. 15), e saem na manutenção das 03:00, mesmo com a conta já apagada
 * (decisão do fundador, 14/12/2026; pedido #86 b).
 */
export const DIAS_DE_RETENCAO_DO_REGISTRO_DE_ACESSO = 183
/**
 * Sessões vencidas (tabela `sessao`, com IP e navegador) saem na manutenção das 03:00 logo depois de
 * vencer (pedido #89 c): o registro de acesso de 6 meses fica em `registro_acesso`.
 */
export const DIAS_DE_RETENCAO_DA_SESSAO_VENCIDA = 0
/** Objeto do R2 sem nenhuma linha de `documento` só é apagado com esta idade mínima (pedido #89 b). */
export const DIAS_ATE_APAGAR_ORFAO_DO_R2 = 7
/** Objetos listados por prefixo (`pdfs/`, `textos/`) numa varredura de órfãos (1.000 por página). */
export const MAXIMO_DE_OBJETOS_NA_VARREDURA = 10_000
