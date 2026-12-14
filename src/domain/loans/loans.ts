import { isCOP, type COP } from '../money';
import type { Account, Transaction } from '../types';

/** Tasa mensual → efectiva anual: (1 + m)^12 − 1. Ej. 2,16 % NMV → 29,23 % E.A. */
export function monthlyToEA(monthly: number): number {
  if (!Number.isFinite(monthly) || monthly < 0) throw new RangeError('Tasa mensual inválida');
  return Math.pow(1 + monthly, 12) - 1;
}

export function eaToMonthly(ea: number): number {
  if (!Number.isFinite(ea) || ea < 0) throw new RangeError('Tasa E.A. inválida');
  return Math.pow(1 + ea, 1 / 12) - 1;
}

export interface PaymentSplit {
  capital: COP;
  interest: COP;
}

export class LoanPaymentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LoanPaymentError';
  }
}

/**
 * Divide un pago de crédito en capital e intereses.
 * Regla: el pago abona a capital hasta cubrir el saldo pendiente; lo que exceda cuenta como intereses.
 * Si el banco informó la división, se usa esa (`manual`), validando que cuadre.
 */
export function splitLoanPayment(amount: COP, outstanding: COP, manual?: PaymentSplit): PaymentSplit {
  if (!isCOP(amount) || amount <= 0) throw new LoanPaymentError('Escribe un monto mayor a $ 0');
  const debt = Math.max(0, outstanding);
  if (manual) {
    if (!isCOP(manual.capital) || !isCOP(manual.interest) || manual.capital < 0 || manual.interest < 0) {
      throw new LoanPaymentError('Capital e intereses deben ser montos válidos');
    }
    if (manual.capital + manual.interest !== amount) throw new LoanPaymentError('Capital + intereses debe ser igual al pago');
    if (manual.capital > debt) throw new LoanPaymentError('El capital no puede ser mayor que la deuda pendiente');
    return { ...manual };
  }
  const capital = Math.min(amount, debt);
  return { capital, interest: amount - capital };
}

/** Cuotas que faltan si el banco aplica la tasa sobre el saldo (sistema francés). null si la cuota no alcanza a cubrir los intereses. */
export function estimatedInstallmentsLeft(debt: COP, monthlyRate: number, installment: COP): number | null {
  if (debt <= 0) return 0;
  if (installment <= 0) return null;
  if (monthlyRate === 0) return Math.ceil(debt / installment);
  const ratio = (monthlyRate * debt) / installment;
  if (ratio >= 1) return null;
  return Math.ceil(-Math.log(1 - ratio) / Math.log(1 + monthlyRate) - 1e-9);
}

export interface LoanSummary {
  principal: COP;
  debt: COP;
  /** capital pagado (incluye lo pagado antes de usar la app) */
  capitalPaid: COP;
  /** intereses registrados en la app para este crédito */
  interestPaid: COP;
  /** todo lo pagado: capital + intereses */
  totalPaid: COP;
  /** ya se cubrió el monto original */
  capitalCovered: boolean;
  monthlyRate: number | null;
  ea: number | null;
  /** intereses de un mes sobre la deuda actual, según la tasa pactada */
  monthlyInterestEstimate: COP | null;
  installmentsLeft: number | null;
}

export function loanSummary(account: Account, balance: COP, transactions: readonly Transaction[]): LoanSummary {
  const debt = Math.max(0, -balance);
  const principal = account.principal ?? debt;
  const interestPaid = transactions
    .filter((t) => t.relatedAccountId === account.id && t.kind === 'financial_cost')
    .reduce((s, t) => s - t.amount, 0);
  const capitalPaid = Math.max(0, principal - debt);
  const rate = account.monthlyRate ?? null;
  return {
    principal,
    debt,
    capitalPaid,
    interestPaid,
    totalPaid: capitalPaid + interestPaid,
    capitalCovered: principal > 0 && debt === 0,
    monthlyRate: rate,
    ea: rate === null ? null : monthlyToEA(rate),
    monthlyInterestEstimate: rate === null ? null : Math.round(debt * rate),
    installmentsLeft: rate === null || !account.installmentAmount ? null : estimatedInstallmentsLeft(debt, rate, account.installmentAmount),
  };
}
