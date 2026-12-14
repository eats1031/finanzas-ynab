import fc from 'fast-check';
import type { Account } from '../types';
import { eaToMonthly, estimatedInstallmentsLeft, LoanPaymentError, loanSummary, monthlyToEA, splitLoanPayment } from './loans';

describe('tasas de créditos', () => {
  it('2,16 % mensual = 29,23 % E.A. (crédito Banco de Bogotá)', () => {
    expect(monthlyToEA(0.0216)).toBeCloseTo(0.2923, 4);
    expect(eaToMonthly(0.2923)).toBeCloseTo(0.0216, 4);
    expect(monthlyToEA(0)).toBe(0);
    expect(() => monthlyToEA(-0.01)).toThrow();
    expect(() => eaToMonthly(Number.NaN)).toThrow();
  });
  it('ida y vuelta (propiedad)', () => {
    fc.assert(fc.property(fc.double({ min: 0, max: 0.1, noNaN: true }), (m) => {
      expect(eaToMonthly(monthlyToEA(m))).toBeCloseTo(m, 10);
    }));
  });
});

describe('división capital / intereses', () => {
  it('abona a capital mientras haya deuda', () => {
    expect(splitLoanPayment(500_000, 2_000_000)).toEqual({ capital: 500_000, interest: 0 });
  });
  it('cruce de umbral: el pago que cubre el capital y el excedente va a intereses', () => {
    expect(splitLoanPayment(500_000, 300_000)).toEqual({ capital: 300_000, interest: 200_000 });
  });
  it('con el capital cubierto, todo es interés (nunca saldo negativo)', () => {
    expect(splitLoanPayment(500_000, 0)).toEqual({ capital: 0, interest: 500_000 });
    expect(splitLoanPayment(500_000, -10)).toEqual({ capital: 0, interest: 500_000 });
  });
  it('división manual informada por el banco', () => {
    expect(splitLoanPayment(500_000, 2_000_000, { capital: 456_800, interest: 43_200 })).toEqual({ capital: 456_800, interest: 43_200 });
    expect(() => splitLoanPayment(500_000, 2_000_000, { capital: 400_000, interest: 1 })).toThrow('igual al pago');
    expect(() => splitLoanPayment(500_000, 100, { capital: 500_000, interest: 0 })).toThrow('mayor que la deuda');
    expect(() => splitLoanPayment(500_000, 900_000, { capital: -1, interest: 500_001 })).toThrow(LoanPaymentError);
  });
  it('rechaza montos inválidos', () => {
    expect(() => splitLoanPayment(0, 100)).toThrow(LoanPaymentError);
    expect(() => splitLoanPayment(1.5, 100)).toThrow(LoanPaymentError);
  });
  it('capital + intereses = pago, y el capital nunca supera la deuda (propiedad)', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 1e10 }), fc.integer({ min: -1e6, max: 1e10 }), (amount, debt) => {
      const s = splitLoanPayment(amount, debt);
      expect(s.capital + s.interest).toBe(amount);
      expect(s.capital).toBeLessThanOrEqual(Math.max(0, debt));
      expect(s.capital).toBeGreaterThanOrEqual(0);
      expect(s.interest).toBeGreaterThanOrEqual(0);
    }));
  });
});

describe('cuotas restantes estimadas', () => {
  it('sistema francés', () => {
    // 10.000.000 al 2,16 % mensual con cuota de 400.000 ≈ 39 cuotas
    expect(estimatedInstallmentsLeft(10_000_000, 0.0216, 400_000)).toBe(37);
    expect(estimatedInstallmentsLeft(1_000, 0, 300)).toBe(4);
    expect(estimatedInstallmentsLeft(0, 0.02, 100)).toBe(0);
    expect(estimatedInstallmentsLeft(10_000_000, 0.0216, 216_000)).toBeNull(); // la cuota solo cubre intereses
    expect(estimatedInstallmentsLeft(100, 0.01, 0)).toBeNull();
  });
});

describe('resumen del crédito', () => {
  const loan: Account = {
    id: 'bb', name: 'Crédito Banco de Bogotá', institution: 'otro', type: 'loan', onBudget: true, closed: false, sortOrder: 0,
    createdAt: '', updatedAt: '', lender: 'Banco de Bogotá', lenderType: 'entity', monthlyRate: 0.0216,
    principal: 10_000_000, capitalPaidBefore: 2_000_000, installmentAmount: 400_000, dueDay: 5,
  };
  it('capital vs intereses', () => {
    const txs = [
      { id: 'i1', accountId: 'nu', relatedAccountId: 'bb', kind: 'financial_cost', amount: -50_000, date: '2026-12-05', cleared: 'cleared', createdAt: '', updatedAt: '' },
      { id: 'otro', accountId: 'nu', kind: 'financial_cost', amount: -9, date: '2026-12-05', cleared: 'cleared', createdAt: '', updatedAt: '' },
    ] as const;
    const s = loanSummary(loan, -7_500_000, [...txs]);
    expect(s).toMatchObject({ principal: 10_000_000, debt: 7_500_000, capitalPaid: 2_500_000, interestPaid: 50_000, totalPaid: 2_550_000, capitalCovered: false });
    expect(s.ea).toBeCloseTo(0.2923, 4);
    expect(s.monthlyInterestEstimate).toBe(162_000);
    expect(s.installmentsLeft).toBe(25);
  });
  it('capital cubierto', () => {
    expect(loanSummary(loan, 0, []).capitalCovered).toBe(true);
    const noRate = loanSummary({ ...loan, monthlyRate: undefined, principal: undefined }, -100, []);
    expect(noRate).toMatchObject({ principal: 100, ea: null, installmentsLeft: null, monthlyInterestEstimate: null });
  });
});
