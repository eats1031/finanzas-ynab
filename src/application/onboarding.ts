import {
  buildInitialState, type BuildDeps, type OnboardingAnswers,
} from '../domain/onboarding/initialState';
import type { FinanzasDB } from '../data/db';
import { getSetting, setSetting } from '../data/repositories/settingsRepo';

export class OnboardingLockedError extends Error {
  constructor() {
    super('Ya registraste movimientos. Para corregir saldos usa la conciliación de cada cuenta.');
    this.name = 'OnboardingLockedError';
  }
}

function defaultDeps(): BuildDeps {
  return { newId: () => crypto.randomUUID(), now: new Date().toISOString() };
}

/** ¿Se puede (re)hacer el diagnóstico? Solo si aún no hay movimientos reales. */
export async function canEditOnboarding(db: FinanzasDB): Promise<boolean> {
  return (await db.transactions.where('kind').notEqual('opening').count()) === 0;
}

/**
 * Guarda el diagnóstico inicial en UNA transacción atómica:
 * si algo falla, la base queda exactamente como estaba.
 */
export async function completeOnboarding(
  db: FinanzasDB,
  answers: OnboardingAnswers,
  deps: BuildDeps = defaultDeps(),
): Promise<void> {
  const state = buildInitialState(answers, deps);
  await db.transaction('rw', [...db.dataTables, db.settings], async () => {
    if (!(await canEditOnboarding(db))) throw new OnboardingLockedError();
    await Promise.all(db.dataTables.map((t) => t.clear()));
    await db.accounts.bulkAdd(state.accounts);
    await db.categoryGroups.bulkAdd(state.categoryGroups);
    await db.categories.bulkAdd(state.categories);
    await db.transactions.bulkAdd(state.transactions);
    await db.monthBudgets.bulkAdd(state.monthBudgets);
    await setSetting(db, 'onboardingAnswers', answers);
    await setSetting(db, 'onboardingCompleted', true);
  });
}

export async function loadOnboardingAnswers(db: FinanzasDB): Promise<OnboardingAnswers | null> {
  return getSetting(db, 'onboardingAnswers');
}
