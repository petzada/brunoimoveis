// Suite de fumaça do T0: prova que `pnpm evals` roda (sem IA e sem rede). A frente B substitui por
// suas suites (extração, citações, Jev, riscos, chat; analise.md §9) e pode apagar esta.
import { evalite } from 'evalite'
import { exactMatch } from 'evalite/scorers/deterministic'
import { mascarar } from '../shared/sentry/opcoes'

evalite('fumaça: máscara de dado pessoal', {
  data: [{ input: 'Contato: fulano@exemplo.invalid', expected: 'Contato: [email]' }],
  task: async (entrada) => mascarar(entrada),
  scorers: [
    {
      name: 'igual',
      scorer: ({ output, expected }) => exactMatch({ actual: output, expected: expected ?? '' }),
    },
  ],
})
