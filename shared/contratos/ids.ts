// IDs: `text` com prefixo + ULID (contratos.md, convenções): `imv_01J…`, `doc_…`, `ana_…`, `usr_…`,
// `prf_…`. Os prefixos das demais tabelas seguem a mesma regra.
import { ulid } from 'ulid'

export const PREFIXOS = {
  imovel: 'imv',
  documento: 'doc',
  analise: 'ana',
  usuario: 'usr',
  perfil: 'prf',
  sessao: 'ses',
  conta: 'cnt',
  verificacao: 'vrf',
  evento: 'evt',
  foto: 'fto',
  lote: 'lot',
  revisao: 'rev',
  processo: 'pcs',
  precoM2: 'pm2',
  chat: 'msg',
  pagamento: 'pag',
  assinatura: 'ass',
  convite: 'cnv',
  listaEspera: 'lst',
  lead: 'led',
  notificacao: 'ntf',
  rastreio: 'ras',
  mensagemMorta: 'mrt',
  custoIa: 'cia',
  registroAcesso: 'acs',
} as const
export type PrefixoId = (typeof PREFIXOS)[keyof typeof PREFIXOS]

/** Novo ID com o prefixo, ex. `novoId('imv')` → `imv_01J…`. */
export function novoId(prefixo: PrefixoId, agora: number = Date.now()): string {
  return `${prefixo}_${ulid(agora)}`
}

/** Um ID do formato de `novoId(prefixo)`: prefixo + `_` + ULID (26 caracteres Crockford). */
export function ehIdCom(prefixo: PrefixoId, valor: unknown): valor is string {
  return typeof valor === 'string' && new RegExp(`^${prefixo}_[0-9A-HJKMNP-TV-Z]{26}$`).test(valor)
}
