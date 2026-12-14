import { READY_TO_ASSIGN, type Account, type Category } from '../types';
import {
  buildAdjustment, buildTransactions, DraftValidationError, draftFromTransaction, gmfFor, planReconciliation,
  validateDraft, type TransactionDraft,
} from './drafts';

const acc = (id: string, type: Account['type'], closed = false): Account => ({
  id, name: id, institution: 'otro', type, onBudget: true, closed, sortOrder: 0, createdAt: '', updatedAt: '',
});
const ctx = {
  accounts: [acc('nu', 'deposit'), acc('nequi', 'deposit'), acc('tc', 'credit_card'), acc('vieja', 'deposit', true)],
  categories: [
    { id: 'mercado', groupId: 'g', name: 'Mercado', kind: 'regular', hidden: false, sortOrder: 0 },
    { id: 'gmf', groupId: 'g', name: '4x1000', kind: 'regular', costType: 'gmf', hidden: false, sortOrder: 1 },
    { id: 'pago', groupId: 'p', name: 'Pago TC', kind: 'credit_payment', linkedAccountId: 'tc', hidden: false, sortOrder: 0 },
  ] satisfies Category[],
};
let n = 0;
const deps = { newId: () => `id${++n}`, now: 'T' };
const paths = (d: TransactionDraft) => validateDraft(d, ctx).map((i) => i.path);

describe('borradores de movimientos', () => {
  it('gasto: monto negativo, con categoría', () => {
    const [tx] = buildTransactions({ kind: 'expense', accountId: 'tc', categoryId: 'mercado', amount: 100_000, date: '2026-12-14', payee: '  Éxito ' }, ctx, deps);
    expect(tx).toMatchObject({ amount: -100_000, kind: 'expense', categoryId: 'mercado', payee: 'Éxito', cleared: 'cleared' });
  });

  it('una categoría de costo financiero marca el tipo de costo', () => {
    const [tx] = buildTransactions({ kind: 'expense', accountId: 'nu', categoryId: 'gmf', amount: 400, date: '2026-12-14' }, ctx, deps);
    expect(tx).toMatchObject({ kind: 'financial_cost', costType: 'gmf', amount: -400 });
  });

  it('ingreso a Por Asignar', () => {
    const [tx] = buildTransactions({ kind: 'income', accountId: 'nu', categoryId: READY_TO_ASSIGN, amount: 5_000_000, date: '2026-12-01', incomeType: 'salary', memo: '' }, ctx, deps);
    expect(tx).toMatchObject({ amount: 5_000_000, kind: 'income', incomeType: 'salary' });
    expect(tx).not.toHaveProperty('memo');
  });

  it('transferencia: dos patas enlazadas que suman cero', () => {
    const legs = buildTransactions({ kind: 'transfer', fromAccountId: 'nu', toAccountId: 'tc', amount: 300_000, date: '2026-12-14' }, ctx, deps);
    expect(legs).toHaveLength(2);
    expect(legs[0]!.amount + legs[1]!.amount).toBe(0);
    expect(legs[0]!.transferPairId).toBe(legs[1]!.transferPairId);
    expect(legs.every((l) => l.categoryId === undefined)).toBe(true);
  });

  it.each<[string, TransactionDraft, string[]]>([
    ['monto cero', { kind: 'expense', accountId: 'nu', categoryId: 'mercado', amount: 0, date: '2026-12-14' }, ['amount']],
    ['monto con decimales', { kind: 'expense', accountId: 'nu', categoryId: 'mercado', amount: 1.5, date: '2026-12-14' }, ['amount']],
    ['fecha inválida', { kind: 'expense', accountId: 'nu', categoryId: 'mercado', amount: 1, date: '2026-02-30' }, ['date']],
    ['gasto sin categoría', { kind: 'expense', accountId: 'nu', categoryId: '', amount: 1, date: '2026-12-14' }, ['categoryId']],
    ['gasto a la reserva de pago', { kind: 'expense', accountId: 'nu', categoryId: 'pago', amount: 1, date: '2026-12-14' }, ['categoryId']],
    ['cuenta cerrada', { kind: 'expense', accountId: 'vieja', categoryId: 'mercado', amount: 1, date: '2026-12-14' }, ['accountId']],
    ['ingreso a una tarjeta', { kind: 'income', accountId: 'tc', categoryId: READY_TO_ASSIGN, amount: 1, date: '2026-12-14', incomeType: 'extra' }, ['accountId']],
    ['ingreso a la reserva de pago', { kind: 'income', accountId: 'nu', categoryId: 'pago', amount: 1, date: '2026-12-14', incomeType: 'extra' }, ['categoryId']],
    ['transferencia a la misma cuenta', { kind: 'transfer', fromAccountId: 'nu', toAccountId: 'nu', amount: 1, date: '2026-12-14' }, ['toAccountId']],
    ['avance desde tarjeta', { kind: 'transfer', fromAccountId: 'tc', toAccountId: 'nu', amount: 1, date: '2026-12-14' }, ['fromAccountId']],
    ['transferencia sin destino', { kind: 'transfer', fromAccountId: 'nu', toAccountId: '', amount: 1, date: '2026-12-14' }, ['toAccountId']],
  ])('rechaza: %s', (_, draft, expected) => {
    expect(paths(draft)).toEqual(expected);
    expect(() => buildTransactions(draft, ctx, deps)).toThrow(DraftValidationError);
  });

  it('reconstruye el borrador para editar', () => {
    const legs = buildTransactions({ kind: 'transfer', fromAccountId: 'nu', toAccountId: 'nequi', amount: 5, date: '2026-12-14' }, ctx, deps);
    expect(draftFromTransaction(legs[1]!, legs)).toMatchObject({ kind: 'transfer', fromAccountId: 'nu', toAccountId: 'nequi', amount: 5 });
    expect(draftFromTransaction(legs[0]!, [legs[0]!])).toBeNull();
    const [exp] = buildTransactions({ kind: 'expense', accountId: 'nu', categoryId: 'gmf', amount: 9, date: '2026-12-14' }, ctx, deps);
    expect(draftFromTransaction(exp!, [])).toMatchObject({ kind: 'expense', amount: 9, categoryId: 'gmf' });
    const [inc] = buildTransactions({ kind: 'income', accountId: 'nu', categoryId: READY_TO_ASSIGN, amount: 7, date: '2026-12-14', incomeType: 'yield' }, ctx, deps);
    expect(draftFromTransaction(inc!, [])).toMatchObject({ kind: 'income', incomeType: 'yield', amount: 7 });
  });

  it('4x1000', () => {
    expect(gmfFor(1_000_000)).toBe(4_000);
    expect(gmfFor(125)).toBe(1); // 0,5 → 1
    expect(gmfFor(-250_000)).toBe(1_000);
  });

  it('conciliación', () => {
    expect(planReconciliation(1_000_000, 990_000).difference).toBe(-10_000);
    expect(planReconciliation(-500_000, -520_000).difference).toBe(-20_000);
    expect(buildAdjustment('nu', '2026-12-14', -10_000, deps)).toMatchObject({ amount: -10_000, kind: 'adjustment', categoryId: READY_TO_ASSIGN, cleared: 'reconciled' });
  });
});
