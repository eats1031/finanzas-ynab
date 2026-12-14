import { sampleAnswers, seqDeps } from '../../../tests/fixtures';
import { buildInitialState } from '../onboarding/initialState';
import { READY_TO_ASSIGN } from '../types';
import { buildNewAccount, NewAccountError, validateNewAccount, type NewAccountInput } from './newAccount';

const state = buildInitialState(sampleAnswers(), seqDeps('s'));
const ctx = { accounts: state.accounts, categories: state.categories, categoryGroups: state.categoryGroups };
const nu = state.accounts.find((a) => a.name === 'Cuenta Nu')!;
const tc = state.accounts.find((a) => a.name === 'TC Nu')!;
const build = (input: NewAccountInput) => buildNewAccount(input, ctx, '2026-12-14', seqDeps('n'));
const paths = (input: NewAccountInput) => validateNewAccount(input, ctx).map((i) => i.path);

const loan: NewAccountInput = {
  kind: 'loan', name: '', lender: 'Banco de Bogotá', lenderType: 'entity', monthlyRate: 0.0216,
  principal: 10_000_000, pendingBalance: 7_500_000, installmentAmount: 400_000, dueDay: 5,
};

describe('agregar productos financieros', () => {
  it('cuenta de ahorros con rendimiento: saldo inicial a Por Asignar', () => {
    const r = build({ kind: 'deposit', name: 'Bancolombia', institution: 'otro', balance: 250_000, rateEA: 0.01 });
    expect(r.account).toMatchObject({ type: 'deposit', rateEA: 0.01, onBudget: true, closed: false });
    expect(r.account.sortOrder).toBeGreaterThan(Math.max(...state.accounts.map((a) => a.sortOrder)) - 1);
    expect(r.transactions).toEqual([expect.objectContaining({ amount: 250_000, categoryId: READY_TO_ASSIGN, kind: 'opening' })]);
    expect(r.paymentCategory).toBeUndefined();
  });

  it('Cajita nueva hereda la tasa de su cuenta; saldo cero no crea movimiento', () => {
    const r = build({ kind: 'pocket', name: 'Viaje', parentAccountId: nu.id, balance: 0, rateEA: null });
    expect(r.account).toMatchObject({ type: 'pocket', parentAccountId: nu.id, rateEA: 0.0825, institution: 'nu' });
    expect(r.transactions).toEqual([]);
  });

  it('tarjeta: deuda negativa sin categoría y su reserva de pago', () => {
    const r = build({ kind: 'credit_card', name: 'TC Bancolombia', institution: 'otro', creditLimit: 2_000_000, debt: 300_000, statementDay: 20, dueDay: 5 });
    expect(r.transactions[0]).toMatchObject({ amount: -300_000 });
    expect(r.transactions[0]).not.toHaveProperty('categoryId');
    expect(r.paymentCategory).toMatchObject({ kind: 'credit_payment', linkedAccountId: r.account.id, name: 'Disponible para pagar TC Bancolombia' });
  });

  it('crédito: entidad, tasa mensual, capital y lo ya pagado', () => {
    const r = build(loan);
    expect(r.account).toMatchObject({
      type: 'loan', name: 'Crédito Banco de Bogotá', lender: 'Banco de Bogotá', lenderType: 'entity',
      monthlyRate: 0.0216, principal: 10_000_000, capitalPaidBefore: 2_500_000, installmentAmount: 400_000, dueDay: 5,
    });
    expect(r.transactions[0]!.amount).toBe(-7_500_000);
    expect(r.paymentCategory!.name).toBe('Disponible para pagar Crédito Banco de Bogotá');
  });

  it('crédito con una persona', () => {
    const r = build({ ...loan, lender: 'Carlos (socio)', lenderType: 'person', monthlyRate: 0, name: 'Préstamo Carlos' });
    expect(r.account).toMatchObject({ name: 'Préstamo Carlos', lenderType: 'person', monthlyRate: 0 });
  });

  it.each<[string, NewAccountInput, string[]]>([
    ['nombre repetido', { kind: 'deposit', name: 'nequi', institution: 'otro', balance: 0, rateEA: null }, ['name']],
    ['sin nombre', { kind: 'deposit', name: ' ', institution: 'otro', balance: 0, rateEA: null }, ['name']],
    ['saldo negativo y tasa inválida', { kind: 'deposit', name: 'X', institution: 'otro', balance: -1, rateEA: 2 }, ['balance', 'rateEA']],
    ['Cajita sin cuenta válida', { kind: 'pocket', name: 'X', parentAccountId: tc.id, balance: 0, rateEA: null }, ['parentAccountId']],
    ['tarjeta incompleta', { kind: 'credit_card', name: 'X', institution: 'otro', creditLimit: 0, debt: 0, statementDay: 0, dueDay: 32 }, ['creditLimit', 'statementDay', 'dueDay']],
    ['crédito sin entidad', { ...loan, lender: ' ', name: 'Algo' }, ['lender']],
    ['crédito sin entidad ni nombre', { ...loan, lender: '' }, ['name', 'lender']],
    ['tasa mensual absurda', { ...loan, monthlyRate: 0.2923 }, ['monthlyRate']],
    ['saldo mayor al monto', { ...loan, pendingBalance: 11_000_000 }, ['pendingBalance']],
    ['sin cuota ni día', { ...loan, installmentAmount: 0, dueDay: 0 }, ['installmentAmount', 'dueDay']],
    ['sin monto', { ...loan, principal: 0, pendingBalance: 0 }, ['principal']],
  ])('rechaza: %s', (_, input, expected) => {
    expect(paths(input)).toEqual(expected);
    expect(() => build(input)).toThrow(NewAccountError);
  });

  it('falla si no existe el grupo de pagos', () => {
    expect(() => buildNewAccount(loan, { ...ctx, categoryGroups: [] }, '2026-12-14', seqDeps('z'))).toThrow(NewAccountError);
  });
});
