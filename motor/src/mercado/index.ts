// Frente D (mercado.md). Sem job no M0: as bases (ITBI, FipeZAP) são carregadas por scripts em
// `ferramentas/`. O módulo existe para a frente D ligar uma rotina se precisar.
import type { ModuloDoMotor } from '../modulo'

export const modulo: ModuloDoMotor = {
  nome: 'mercado',
}
