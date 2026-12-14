import { completeOnboarding, canEditOnboarding } from '../src/application/onboarding';
import { addCategory, BudgetError, loadBudget, moveMoney, setAssigned } from '../src/application/budget';
import {
  categoryUsage, deleteTransaction, listTransactions, LockedTransactionError, reconcileAccount, saveDraft,
} from '../src/application/transactions';
import { FinanzasDB } from '../src/data/db';
import { getBalances } from '../src/data/repositories/accountsRepo';
import { DraftValidationError } from '../src/domain/transactions/drafts';
import { READY_TO_ASSIGN } from '../src/domain/types';
import { sampleAnswers, seqDeps } from './fixtures';

let db: FinanzasDB;
let n = 0;
const ids: Record<string, string> = {};

beforeEach(async () => {
  db = new FinanzasDB(`p2-${++n}-${Date.now()}`);
  await completeOnboarding(db, sampleAnswers(), seqDeps('s'));
  for (const a of await db.accounts.toArray()) ids[a.name] = a.id;
  for (const c of await db.categories.toArray()) ids[c.name] = c.id;
});
afterEach(async () => {
  db.close();
  await db.delete();
});

const deps = () => seqDeps(`x${Math.random()}`);
const month = '2026-12';
const available = async (name: string) => (await loadBudget(db, month)).result.categories.get(ids[name]!)!.available;
const rta = async () => (await loadBudget(db, month)).result.readyToAssign;

describe('Fase 2: flujo real con la base de datos', () => {
  it('asignar, gastar con TC Nu y pagar la tarjeta', async () => {
    expect(await rta()).toBe(4_950_000);
    await setAssigned(db, month, ids['Mercado']!, 600_000);
    expect(await rta()).toBe(4_350_000);

    await saveDraft(db, { kind: 'expense', accountId: ids['TC Nu']!, categoryId: ids['Mercado']!, amount: 100_000, date: '2026-12-14' }, {}, deps());
    expect(await available('Mercado')).toBe(500_000);
    expect(await available('Disponible para pagar TC Nu')).toBe(1_300_000);

    await saveDraft(db, { kind: 'transfer', fromAccountId: ids['Cuenta Nu']!, toAccountId: ids['TC Nu']!, amount: 1_300_000, date: '2026-12-15' }, {}, deps());
    expect(await available('Disponible para pagar TC Nu')).toBe(0);
    const b = await getBalances(db);
    expect(b.get(ids['TC Nu']!)).toBe(0);
    expect(b.get(ids['Cuenta Nu']!)).toBe(200_000);
    expect(await rta()).toBe(4_350_000);
    expect(await canEditOnboarding(db)).toBe(false);
  });

  it('4x1000 opcional en transferencias desde cuentas de ahorro', async () => {
    await saveDraft(db, { kind: 'transfer', fromAccountId: ids['Davivienda Ahorros']!, toAccountId: ids['Nequi']!, amount: 500_000, date: '2026-12-14' }, { withGmf: true }, deps());
    const b = await getBalances(db);
    expect(b.get(ids['Davivienda Ahorros']!)).toBe(800_000 - 500_000 - 2_000);
    const gmf = (await listTransactions(db, { kinds: ['financial_cost'] }))[0]!.tx;
    expect(gmf).toMatchObject({ amount: -2_000, costType: 'gmf', categoryId: ids['4x1000 (GMF)'] });
    expect(await available('4x1000 (GMF)')).toBe(-2_000);
  });

  it('pago de cuota de Addi descuenta una cuota', async () => {
    await saveDraft(db, { kind: 'transfer', fromAccountId: ids['Nequi']!, toAccountId: ids['Addi']!, amount: 200_000, date: '2026-12-14' }, { countsAsInstallment: true }, deps());
    const addi = await db.accounts.get(ids['Addi']!);
    expect(addi!.installmentsRemaining).toBe(2);
    expect((await getBalances(db)).get(ids['Addi']!)).toBe(-400_000);
    expect(await available('Disponible para pagar Addi')).toBe(0);
  });

  it('editar un movimiento lo reemplaza sin duplicarlo, incluso cambiando de tipo', async () => {
    const [tx] = await saveDraft(db, { kind: 'expense', accountId: ids['Nequi']!, categoryId: ids['Ocio']!, amount: 50_000, date: '2026-12-14' }, {}, deps());
    const edited = await saveDraft(db, { kind: 'transfer', fromAccountId: ids['Nequi']!, toAccountId: ids['Cuenta Nu']!, amount: 70_000, date: '2026-12-14' }, { editingId: tx!.id }, deps());
    expect(await db.transactions.get(tx!.id)).toBeUndefined();
    expect(edited).toHaveLength(2);
    expect(edited[0]!.createdAt).toBe(tx!.createdAt);
    expect(await available('Ocio')).toBe(0);
    expect((await listTransactions(db, { month: '2026-12', kinds: ['transfer'] }))).toHaveLength(1);
  });

  it('borrar una transferencia borra sus dos patas', async () => {
    const legs = await saveDraft(db, { kind: 'transfer', fromAccountId: ids['Nequi']!, toAccountId: ids['Cuenta Nu']!, amount: 10, date: '2026-12-14' }, {}, deps());
    await deleteTransaction(db, legs[1]!.id);
    expect(await db.transactions.where('transferPairId').equals(legs[0]!.transferPairId!).count()).toBe(0);
    await deleteTransaction(db, 'no-existe');
  });

  it('un movimiento inválido no se guarda', async () => {
    const before = await db.transactions.count();
    await expect(saveDraft(db, { kind: 'expense', accountId: ids['Nequi']!, categoryId: ids['Ocio']!, amount: 0, date: '2026-12-14' }, {}, deps()))
      .rejects.toBeInstanceOf(DraftValidationError);
    expect(await db.transactions.count()).toBe(before);
  });

  it('editar un movimiento que ya no existe falla sin efectos', async () => {
    const before = await db.transactions.count();
    await expect(saveDraft(db, { kind: 'expense', accountId: ids['Nequi']!, categoryId: ids['Ocio']!, amount: 5, date: '2026-12-14' }, { editingId: 'nada' }, deps())).rejects.toThrow();
    expect(await db.transactions.count()).toBe(before);
  });

  it('conciliar: crea ajuste, bloquea movimientos y los saldos coinciden con el banco', async () => {
    const [tx] = await saveDraft(db, { kind: 'expense', accountId: ids['Nequi']!, categoryId: ids['Ocio']!, amount: 20_000, date: '2026-12-14' }, {}, deps());
    const rtaBefore = await rta();
    const plan = await reconcileAccount(db, ids['Nequi']!, '2026-12-14', 275_000, deps());
    expect(plan).toEqual({ appBalance: 280_000, bankBalance: 275_000, difference: -5_000 });
    expect((await getBalances(db)).get(ids['Nequi']!)).toBe(275_000);
    expect(await rta()).toBe(rtaBefore - 5_000);
    await expect(deleteTransaction(db, tx!.id)).rejects.toBeInstanceOf(LockedTransactionError);
    await expect(saveDraft(db, { kind: 'expense', accountId: ids['Nequi']!, categoryId: ids['Ocio']!, amount: 1, date: '2026-12-14' }, { editingId: tx!.id }, deps()))
      .rejects.toBeInstanceOf(LockedTransactionError);
    expect(await db.reconciliations.count()).toBe(1);
  });

  it('conciliar sin diferencia no crea ajuste; los movimientos posteriores quedan libres', async () => {
    const [later] = await saveDraft(db, { kind: 'expense', accountId: ids['Nequi']!, categoryId: ids['Ocio']!, amount: 1, date: '2026-12-20' }, {}, deps());
    const plan = await reconcileAccount(db, ids['Nequi']!, '2026-12-14', 300_000, deps());
    expect(plan.difference).toBe(0);
    expect(await db.transactions.where('kind').equals('adjustment').count()).toBe(0);
    await deleteTransaction(db, later!.id);
  });

  it('conciliar una tarjeta usa la deuda en negativo', async () => {
    const plan = await reconcileAccount(db, ids['TC Davivienda']!, '2026-12-14', -470_000, deps());
    expect(plan.difference).toBe(-20_000);
    expect((await getBalances(db)).get(ids['TC Davivienda']!)).toBe(-470_000);
  });

  it('los saldos iniciales no se pueden borrar', async () => {
    const opening = await db.transactions.where('kind').equals('opening').first();
    await expect(deleteTransaction(db, opening!.id)).rejects.toBeInstanceOf(LockedTransactionError);
  });

  it('mover dinero entre categorías', async () => {
    await setAssigned(db, month, ids['Mercado']!, 300_000);
    await moveMoney(db, month, ids['Mercado']!, ids['Ocio']!, 100_000);
    expect(await available('Mercado')).toBe(200_000);
    expect(await available('Ocio')).toBe(100_000);
    await expect(moveMoney(db, month, ids['Mercado']!, ids['Ocio']!, 300_000)).rejects.toBeInstanceOf(BudgetError);
    await expect(moveMoney(db, month, ids['Mercado']!, ids['Mercado']!, 1)).rejects.toBeInstanceOf(BudgetError);
    await expect(moveMoney(db, month, ids['Mercado']!, ids['Ocio']!, 0)).rejects.toBeInstanceOf(BudgetError);
    await expect(moveMoney(db, month, 'x', ids['Ocio']!, 1)).rejects.toBeInstanceOf(BudgetError);
  });

  it('asignar 0 borra la asignación; categoría inexistente falla', async () => {
    await setAssigned(db, month, ids['Mercado']!, 5);
    await setAssigned(db, month, ids['Mercado']!, 0);
    expect(await db.monthBudgets.get([month, ids['Mercado']!])).toBeUndefined();
    await expect(setAssigned(db, month, 'nada', 5)).rejects.toBeInstanceOf(BudgetError);
    await expect(setAssigned(db, month, ids['Mercado']!, 1.5)).rejects.toBeInstanceOf(BudgetError);
  });

  it('agregar categorías', async () => {
    const group = (await db.categoryGroups.toArray()).find((g) => g.name === 'Día a día')!;
    const c = await addCategory(db, group.id, '  Mascotas ');
    expect(c).toMatchObject({ name: 'Mascotas', kind: 'regular' });
    await expect(addCategory(db, group.id, 'mascotas')).rejects.toBeInstanceOf(BudgetError);
    await expect(addCategory(db, group.id, ' ')).rejects.toBeInstanceOf(BudgetError);
    const payments = (await db.categoryGroups.toArray()).find((g) => g.system === 'credit_payments')!;
    await expect(addCategory(db, payments.id, 'X')).rejects.toBeInstanceOf(BudgetError);
  });

  it('lista con filtros y categorías más usadas', async () => {
    await saveDraft(db, { kind: 'expense', accountId: ids['Nequi']!, categoryId: ids['Ocio']!, amount: 1, date: '2026-12-10' }, {}, deps());
    await saveDraft(db, { kind: 'expense', accountId: ids['Nequi']!, categoryId: ids['Ocio']!, amount: 2, date: '2026-12-11' }, {}, deps());
    await saveDraft(db, { kind: 'income', accountId: ids['Cuenta Nu']!, categoryId: READY_TO_ASSIGN, amount: 3, date: '2027-01-01', incomeType: 'salary' }, {}, deps());
    await saveDraft(db, { kind: 'transfer', fromAccountId: ids['Nequi']!, toAccountId: ids['Cuenta Nu']!, amount: 4, date: '2026-12-12' }, {}, deps());

    const dec = await listTransactions(db, { month: '2026-12', kinds: ['expense', 'transfer'] });
    expect(dec.map((r) => r.tx.amount)).toEqual([-4, -2, -1]);
    expect(dec[0]!.counterpartAccountId).toBe(ids['Cuenta Nu']);
    const nu = await listTransactions(db, { accountId: ids['Cuenta Nu']!, kinds: ['transfer'] });
    expect(nu.map((r) => r.tx.amount)).toEqual([4]);
    expect(await listTransactions(db, { categoryId: ids['Ocio']! })).toHaveLength(2);
    expect((await categoryUsage(db, '2026-12-01')).get(ids['Ocio']!)).toBe(2);
  });
});
