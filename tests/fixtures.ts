import type { OnboardingAnswers } from '../src/domain/onboarding/initialState';
import type { BuildDeps } from '../src/domain/onboarding/initialState';

/** Escenario de ejemplo (no son datos reales). */
export function sampleAnswers(overrides: Partial<OnboardingAnswers> = {}): OnboardingAnswers {
  return {
    date: '2026-12-14',
    nu: { balance: 1_500_000, rateEA: 0.0825, cajitas: [{ name: 'Emergencias', balance: 4_000_000, rateEA: null }] },
    nequi: { balance: 300_000, pockets: [{ name: 'Viajes', balance: 200_000, rateEA: null }] },
    davivienda: { balance: 800_000, rateEA: null },
    tcNu: { creditLimit: 5_000_000, debt: 1_200_000, statementDay: 25, dueDay: 5 },
    tcDavivienda: { creditLimit: 3_000_000, debt: 450_000, statementDay: 30, dueDay: 15 },
    addi: { debt: 600_000, installmentsRemaining: 3, installmentAmount: 200_000 },
    reservations: { tcNu: 1_200_000, tcDavivienda: 450_000, addi: 200_000 },
    ...overrides,
  };
}

export function seqDeps(prefix = 'id'): BuildDeps {
  let n = 0;
  return { newId: () => `${prefix}-${++n}`, now: '2026-12-14T12:00:00.000Z' };
}
