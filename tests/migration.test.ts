import Dexie from 'dexie';
import { FinanzasDB, SCHEMA_VERSION } from '../src/data/db';
import { getBalances } from '../src/data/repositories/accountsRepo';
import { buildInitialState } from '../src/domain/onboarding/initialState';
import { sampleAnswers, seqDeps } from './fixtures';

const V1_STORES = {
  accounts: 'id, type, institution, parentAccountId',
  categoryGroups: 'id, sortOrder',
  categories: 'id, groupId, kind, linkedAccountId',
  monthBudgets: '[month+categoryId], month, categoryId',
  transactions: 'id, accountId, date, categoryId, kind, transferPairId, [accountId+date]',
  reconciliations: 'id, accountId, date',
  statements: 'id, accountId, dueDate',
  settings: 'key',
};

describe('migración de la base v1 → v2', () => {
  it('conserva todos los datos y marca Addi como entidad', async () => {
    const name = `mig-${Date.now()}`;
    const v1 = new Dexie(name);
    v1.version(1).stores(V1_STORES);
    const state = buildInitialState(sampleAnswers(), seqDeps('s'));
    await v1.table('accounts').bulkAdd(state.accounts);
    await v1.table('categoryGroups').bulkAdd(state.categoryGroups);
    await v1.table('categories').bulkAdd(state.categories);
    await v1.table('transactions').bulkAdd(state.transactions);
    await v1.table('monthBudgets').bulkAdd(state.monthBudgets);
    await v1.table('settings').bulkAdd([{ key: 'onboardingCompleted', value: true }]);
    const balancesBefore = new Map<string, number>();
    for (const t of state.transactions) balancesBefore.set(t.accountId, (balancesBefore.get(t.accountId) ?? 0) + t.amount);
    v1.close();

    const db = new FinanzasDB(name);
    await db.open();
    expect(db.verno).toBe(SCHEMA_VERSION);
    expect(await db.accounts.count()).toBe(state.accounts.length);
    expect(await db.transactions.count()).toBe(state.transactions.length);
    expect(await db.monthBudgets.count()).toBe(state.monthBudgets.length);
    expect(await db.categories.count()).toBe(state.categories.length);
    expect((await db.settings.get('onboardingCompleted'))?.value).toBe(true);
    expect(await getBalances(db)).toEqual(balancesBefore);
    const addi = (await db.accounts.toArray()).find((a) => a.type === 'installment')!;
    expect(addi).toMatchObject({ lender: 'Addi', lenderType: 'entity' });
    // el índice nuevo funciona
    expect(await db.transactions.where('paymentGroupId').equals('x').count()).toBe(0);
    db.close();
    await Dexie.delete(name);
  });
});
