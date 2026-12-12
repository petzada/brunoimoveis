// Versão dos prompts gravada em `analise.versao_prompt` (mudou → o painel permite reprocessar). Num
// módulo leve para a rota de upload (web) não puxar o núcleo da análise (e o pdf.js) para o bundle.
import { VERSAO_EXTRACAO } from './prompts/extracao.v1'
import { VERSAO_RISCOS } from './prompts/riscos.v1'

export const VERSAO_PROMPT = `${VERSAO_EXTRACAO}+${VERSAO_RISCOS}`
