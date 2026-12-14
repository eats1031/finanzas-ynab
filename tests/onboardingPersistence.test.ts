import { canEditOnboarding, completeOnboarding, loadOnboardingAnswers, OnboardingLockedError } from '../src/application/onboarding';
import { FinanzasDB } from '../src/data/db';
import { loadAccountsOverview } from '../src/data/repositories/accountsRepo';
import { getAllSettings, getSetting, setSetting } from '../src/data/repositories/settingsRepo';
import { OnboardingValidationError } from '../src/domain/onboarding/initialState';
import { sampleAnswers, seqDeps } from './fixtures';

let dbName: string;
let db: FinanzasDB;
let counter = 0;

beforeEach(() => {
  dbName = `test-${++counter}-${Date.now()}`;
  db = new FinanzasDB(dbName);
});
afterEach(async () => {
  db.close();
  await FinanzasDB.delete(dbName);
});

describe('persistencia del diagnóstico', () => {
  it('guarda todo y sobrevive a cerrar y volver a abrir la base (como reiniciar el iPhone)', async () => {
    await completeOnboarding(db, sampleAnswers(), seqDeps());
    db.close();

    const reopened = new FinanzasDB(dbName);
    expect(await reopened.accounts.count()).toBe(8);
    expect(await getSetting(reopened, 'onboardingCompleted')).toBe(true);
    expect(await loadOnboardingAnswers(reopened)).toEqual(sampleAnswers());
    const overview = await loadAccountsOverview(reopened, '2026-12-14');
    expect(overview.totals).toEqual({ cash: 6_800_000, debt: 2_250_000, netWorth: 4_550_000 });
    expect(await reopened.monthBudgets.where('month').equals('2026-12').count()).toBe(3);
    reopened.close();
  });

  it('rehacer el diagnóstico reemplaza el anterior sin duplicar', async () => {
    await completeOnboarding(db, sampleAnswers(), seqDeps('a'));
    const changed = sampleAnswers();
    changed.nu.balance = 2_000_000;
    changed.nu.cajitas = [];
    await completeOnboarding(db, changed, seqDeps('b'));
    expect(await db.accounts.count()).toBe(7);
    const overview = await loadAccountsOverview(db, '2026-12-14');
    expect(overview.totals.cash).toBe(3_300_000);
  });

  it('se bloquea cuando ya hay movimientos reales', async () => {
    await completeOnboarding(db, sampleAnswers(), seqDeps('a'));
    const account = (await db.accounts.toArray())[0]!;
    await db.transactions.add({
      id: 'gasto-1', accountId: account.id, date: '2026-12-15', amount: -10_000, kind: 'expense',
      cleared: 'pending', createdAt: '', updatedAt: '',
    });
    expect(await canEditOnboarding(db)).toBe(false);
    await expect(completeOnboarding(db, sampleAnswers(), seqDeps('b'))).rejects.toBeInstanceOf(OnboardingLockedError);
    expect(await db.accounts.count()).toBe(8);
  });

  it('un diagnóstico inválido no toca la base', async () => {
    await completeOnboarding(db, sampleAnswers(), seqDeps('a'));
    const bad = sampleAnswers();
    bad.nu.balance = -1;
    await expect(completeOnboarding(db, bad, seqDeps('b'))).rejects.toBeInstanceOf(OnboardingValidationError);
    expect(await db.accounts.count()).toBe(8);
  });

  it('es atómico: si falla a mitad de camino, no queda nada a medias', async () => {
    await completeOnboarding(db, sampleAnswers(), seqDeps('a'));
    // ids repetidos hacen fallar el bulkAdd de cuentas después de haber borrado todo
    const brokenDeps = { newId: () => 'mismo-id', now: '' };
    await expect(completeOnboarding(db, sampleAnswers(), brokenDeps)).rejects.toThrow();
    expect(await db.accounts.count()).toBe(8);
    expect((await db.accounts.toArray()).every((a) => a.id.startsWith('a-'))).toBe(true);
  });
});

describe('ajustes', () => {
  it('devuelve valores por defecto y guarda cambios', async () => {
    expect(await getAllSettings(db)).toMatchObject({ theme: 'system', backupReminderDays: 7, onboardingCompleted: false });
    await setSetting(db, 'theme', 'dark');
    expect(await getSetting(db, 'theme')).toBe('dark');
    await db.settings.put({ key: 'claveDesconocida', value: 1 });
    expect(await getAllSettings(db)).not.toHaveProperty('claveDesconocida');
  });
});
