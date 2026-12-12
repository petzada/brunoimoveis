// Frente D — mercado (mercado.md). O que as outras frentes usam:
// - `dadosMercado(d1, imovel) → DadosMercado` e `fonteDeDadosMercado(d1)` (o formato que o
//   recálculo de compatibilidade e a ficha recebem: `(imovel) => Promise<DadosMercado>`).
// O resto (ITBI, FipeZAP, geometria, SQL da carga) serve aos scripts offline de `ferramentas/`.
export {
  dadosMercado,
  dormitoriosDoFipezap,
  fonteDeDadosMercado,
  TIPOS_COM_MERCADO,
  type ImovelParaMercado,
} from './dados-mercado'
